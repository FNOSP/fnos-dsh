import { createServer, request as httpRequest, type ClientRequest, type Server, type ServerResponse } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import { createGateway } from '../src/server/gateway-server.ts'

const GATEWAY_PREFIX = '/app/fn-deepseek-harness'
const STREAM_ROUTE = '/plugins/dsh-fnos/runtime/metrics/stream'

interface UpstreamState {
  headers: Record<string, string | string[] | undefined>
  rawChunks: string[]
  closed: boolean
  closedAt: number
  upstreamCloseResolve?: () => void
}

/** 上游 SSE 服务：按测试需要发送事件、拆包或保持连接，并记录断开时间。 */
function sseUpstream(script: (res: ServerResponse, state: UpstreamState) => void) {
  const state: UpstreamState = { headers: {}, rawChunks: [], closed: false, closedAt: 0 }
  const closed = new Promise<void>((resolve) => { state.upstreamCloseResolve = () => { state.closed = true; state.closedAt = Date.now(); resolve() } })
  const server = createServer((req, res) => {
    state.headers = req.headers
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'content-length': '9999',
      connection: 'keep-alive',
    })
    res.flushHeaders()
    req.on('close', () => { if (!res.writableEnded) state.upstreamCloseResolve?.() })
    res.on('close', () => { state.upstreamCloseResolve?.() })
    script(res, state)
  })
  return { server, state, upstreamClosed: closed }
}

const cleanup: Array<() => Promise<void>> = []

afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

async function connected(upstream: Server) {
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  cleanup.push(() => new Promise<void>(resolve => { upstream.closeAllConnections?.(); upstream.close(() => resolve()) }))
  const address = upstream.address()
  if (address === null || typeof address === 'string') throw new Error('upstream did not bind')
  const directory = await mkdtemp(join(tmpdir(), 'fnos-gateway-sse-'))
  cleanup.push(async () => rm(directory, { recursive: true, force: true }))
  const socketPath = join(directory, 'gateway.sock')
  const gateway = createGateway({
    socketPath,
    gatewayPrefix: GATEWAY_PREFIX,
    upstreamHost: '127.0.0.1',
    upstreamPort: address.port,
    sseKeepaliveInterval: 30,
  })
  await once(gateway.server, 'listening')
  cleanup.push(async () => gateway.close())
  return { socketPath }
}

/** 发一个经网关的 SSE GET；返回响应头、可增量读取的正文与关闭句柄。 */
function openStream(socketPath: string, path: string) {
  const chunks: string[] = []
  const timings: Array<{ at: number, text: string }> = []
  const started = Date.now()
  let response: import('node:http').IncomingMessage | undefined
  let req: ClientRequest | undefined
  const first = new Promise<{ status?: number, headers: Record<string, string | string[] | undefined> }>((resolve, reject) => {
    req = httpRequest({
      socketPath, method: 'GET', path: `${GATEWAY_PREFIX}${path}`,
      headers: { host: 'nas.local:5666', connection: 'keep-alive' },
    }, (res) => {
      response = res
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => {
        chunks.push(chunk)
        timings.push({ at: Date.now() - started, text: chunk })
      })
      resolve({ status: res.statusCode, headers: res.headers })
    })
    req.on('error', reject)
    req.end()
  })
  const ended = new Promise<void>((resolve) => {
    req?.once('response', (res) => { res.once('end', resolve); res.once('close', resolve) })
  })
  return {
    first, ended, chunks, timings,
    body: () => chunks.join(''),
    close: () => { response?.destroy(); req?.destroy() },
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

describe('FNOS-074 网关反代 SSE', () => {
  it('下游断开后释放上游连接（不泄漏长连接）', async () => {
    const { server, state, upstreamClosed } = sseUpstream((res) => {
      res.write('event: metrics\ndata: {"rssBytes":1}\n\n')
    })
    const { socketPath } = await connected(server)
    const stream = openStream(socketPath, STREAM_ROUTE)
    const { status, headers } = await stream.first
    expect(status).toBe(200)
    expect(String(headers['content-type'])).toContain('text/event-stream')
    await waitFor(() => stream.body().includes('"rssBytes":1'))
    stream.close()
    const before = Date.now()
    await Promise.race([
      upstreamClosed,
      new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error('upstream not closed')), 2000)),
    ])
    expect(state.closed).toBe(true)
    expect(state.closedAt).toBeGreaterThanOrEqual(before - 5)
  })

  it('不注入网关心跳且事件帧逐字节透传；原始事件分两次写也不会被插入注释', async () => {
    const firstFrame = 'event: metrics\ndata: {"rssBytes":111,'
    const secondHalf = '"cpuPercent":3.5}\n\n'
    const { server } = sseUpstream((res) => {
      // 先写半个帧，等跨过网关配置的 30ms 保活周期后再写另一半。
      res.write(firstFrame)
      setTimeout(() => {
        res.write(secondHalf)
        setTimeout(() => res.write('event: metrics\ndata: {"rssBytes":222}\n\n'), 80)
      }, 70)
    })
    const { socketPath } = await connected(server)
    const stream = openStream(socketPath, STREAM_ROUTE)
    await stream.first
    await waitFor(() => stream.body().includes('"rssBytes":222'))
    const body = stream.body()
    // 上游发来的两个半帧必须相邻拼回一个完整事件，中间不能有 `:\n\n`。
    expect(body).toContain(`${firstFrame}${secondHalf}`)
    expect(body).not.toContain('keep-alive')
    expect(body).not.toMatch(/:\n\n/)
    // 事件数量与顺序正确。
    expect(body.match(/^event: metrics$/gm)).toHaveLength(2)
    expect(body.indexOf('111')).toBeLessThan(body.indexOf('222'))
    stream.close()
  })

  it('首包及时透出：上游只发首事件并保持连接，客户端立即读到', async () => {
    const { server } = sseUpstream((res) => {
      res.write('event: metrics\ndata: {"first":true}\n\n')
      // 之后不结束响应。
    })
    const { socketPath } = await connected(server)
    const stream = openStream(socketPath, STREAM_ROUTE)
    const response = await stream.first
    expect(response.headers['content-length']).toBeUndefined()
    expect(String(response.headers['cache-control'])).toContain('no-transform')
    expect(response.headers['x-accel-buffering']).toBe('no')
    await waitFor(() => stream.body().includes('"first":true'))
    const firstTiming = stream.timings.find(item => item.text.includes('"first":true'))
    expect(firstTiming).toBeDefined()
    expect(firstTiming!.at).toBeLessThan(1000)
    stream.close()
  })

  it('上游在响应结束前断开时也结束下游，不留下悬挂 SSE', async () => {
    const { server } = sseUpstream((res) => {
      res.write('event: log\ndata: {"line":"before"}\n\n')
      setTimeout(() => { res.destroy() }, 40)
    })
    const { socketPath } = await connected(server)
    const stream = openStream(socketPath, '/plugins/dsh-fnos/runtime/logs/stream')
    await stream.first
    await Promise.race([
      stream.ended,
      new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error('downstream not ended')), 2000)),
    ])
    expect(stream.body()).toContain('"line":"before"')
    stream.close()
  })
})
