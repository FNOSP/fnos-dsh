import { afterEach, describe, expect, it } from 'vitest'
import { createServer, request as httpRequest, type ClientRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { createParser } from 'eventsource-parser'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerRuntimeStatusRoutes } from '../../src/host/runtime-status-routes.ts'
import { detachRuntimeLogFile } from '../../src/host/runtime-log-file.ts'
import { registerLogCollector, resetLogsForTest, runtimeLogSubscriberCountForTest, subscribeRuntimeLogs } from '../../src/host/runtime-logs.ts'
import {
  FNOS_RUNTIME_INFO_ROUTE,
  FNOS_RUNTIME_KILL_ROUTE,
  FNOS_RUNTIME_LOGS_STREAM_ROUTE,
  FNOS_RUNTIME_METRICS_STREAM_ROUTE,
  FNOS_RUNTIME_PROCESSES_STREAM_ROUTE,
  FNOS_RUNTIME_TASK_LOG_ROUTE,
} from '../../src/contracts/runtime-status-contract.ts'

/** 用真实 Node HTTP 服务驱动插件注册的路由，验证 better-sse 线协议与 EventSource 语义。 */
interface TestRoute {
  kind: string
  path: string
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
}

interface ExportedMessage {
  ts: number
  name: string
  level: number
  args: unknown[]
}

const servers: Server[] = []
const openRequests: ClientRequest[] = []

interface LoggerCall { name: string | undefined, level: 'info' | 'warn' | 'error', text: string }

/** 建一套隔离的路由表和日志 exporter；`emitLog` 模拟宿主日志服务投递。 */
function createHarness(options: Parameters<typeof registerRuntimeStatusRoutes>[1] = {}, profileDirectory?: string) {
  const routes = new Map<string, TestRoute>()
  const loggerCalls: LoggerCall[] = []
  let deliver: ((message: ExportedMessage) => void) | undefined
  const makeLogger = (name?: string) => ({
    info: (text: string) => { loggerCalls.push({ name, level: 'info', text }) },
    warn: (text: string) => { loggerCalls.push({ name, level: 'warn', text }) },
    error: (text: string) => { loggerCalls.push({ name, level: 'error', text }) },
  })
  const logger = Object.assign((name?: string) => makeLogger(name), {
    ...makeLogger(),
    exporter: (receiver: { export: (message: ExportedMessage) => void }) => {
      deliver = message => receiver.export(message)
      return () => { deliver = undefined }
    },
  })
  const ctx = {
    effect: (factory: () => unknown) => { factory() },
    get: () => undefined,
    webServer: {
      register: (route: TestRoute) => { routes.set(route.path, route); return () => undefined },
    },
    logger,
  }
  resetLogsForTest()
  registerLogCollector(ctx as never, 100, profileDirectory)
  registerRuntimeStatusRoutes(ctx as never, options)
  return {
    routes,
    loggerCalls,
    emitLog: (name: string, level: number, ...args: unknown[]): void => {
      deliver?.({ ts: Date.now(), name, level, args })
    },
  }
}

async function listen(routes: Map<string, TestRoute>): Promise<number> {
  const server = createServer((req, res) => {
    const pathname = (req.url ?? '/').split('?', 1)[0] ?? '/'
    const route = routes.get(pathname)
    if (route === undefined) { res.statusCode = 404; res.end(); return }
    void Promise.resolve(route.handler(req, res)).catch((error: unknown) => {
      console.error('SSE HANDLER ERROR', error)
      if (!res.headersSent) { res.statusCode = 500; res.end() } else res.destroy()
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  servers.push(server)
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no port')
  return address.port
}

afterEach(async () => {
  for (const request of openRequests.splice(0)) request.destroy()
  for (const server of servers.splice(0)) {
    server.closeAllConnections?.()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
  resetLogsForTest()
})

interface SseEvent { event?: string, data: string }

/** 打开一条 SSE GET 请求，用 eventsource-parser 按规范解析事件。 */
function openSse(port: number, path: string, headers: Record<string, string> = {}) {
  const events: SseEvent[] = []
  let pendingReq: ClientRequest | undefined
  const headersPromise = new Promise<{ status: number | undefined, headers: Record<string, string | string[] | undefined>, body?: string }>((resolve) => {
    const req = httpRequest({
      host: '127.0.0.1', port, path,
      headers: { host: `127.0.0.1:${port}`, ...headers },
    }, (res) => {
      if (!String(res.headers['content-type'] ?? '').includes('text/event-stream')) {
        const chunks: Buffer[] = []
        res.on('data', chunk => chunks.push(Buffer.from(chunk)))
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
        return
      }
      resolve({ status: res.statusCode, headers: res.headers })
      const parser = createParser({ onEvent: event => events.push({ ...(event.event === undefined ? {} : { event: event.event }), data: event.data }) })
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => { parser.feed(chunk) })
    })
    req.on('error', () => undefined)
    pendingReq = req
    req.end()
    openRequests.push(req)
  })
  return { headers: headersPromise, events, close: () => { pendingReq?.destroy() } }
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

describe('FNOS-074 运行路由拆分与 SSE', () => {
  it('注册独立路由，移除聚合 status 与旧 logs 路由', () => {
    const { routes } = createHarness()
    const keys = [...routes.keys()]
    expect(keys).toContain(FNOS_RUNTIME_INFO_ROUTE)
    expect(keys).toContain(FNOS_RUNTIME_METRICS_STREAM_ROUTE)
    expect(keys).toContain(FNOS_RUNTIME_PROCESSES_STREAM_ROUTE)
    expect(keys).toContain(FNOS_RUNTIME_LOGS_STREAM_ROUTE)
    expect(keys).toContain(FNOS_RUNTIME_KILL_ROUTE)
    expect(keys).not.toContain('/plugins/dsh-fnos/runtime/status')
    expect(keys).not.toContain('/plugins/dsh-fnos/runtime/logs')
    expect(routes.get(FNOS_RUNTIME_INFO_ROUTE)?.kind).toBe('exact')
  })

  it('runtime/info 返回独立 JSON，不含指标与进程列表且禁止缓存', async () => {
    const { routes } = createHarness()
    const port = await listen(routes)
    const body = await new Promise<string>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path: FNOS_RUNTIME_INFO_ROUTE, headers: { host: `127.0.0.1:${port}` } }, res => {
        const chunks: Buffer[] = []
        res.on('data', chunk => chunks.push(Buffer.from(chunk)))
        res.on('end', () => {
          expect(res.statusCode).toBe(200)
          expect(res.headers['cache-control']).toBe('no-store')
          resolve(Buffer.concat(chunks).toString('utf8'))
        })
      })
      req.on('error', reject)
      req.end()
    })
    const value = JSON.parse(body) as { pid: number, platform: string, ports: Record<string, number>, processScope: string }
    expect(value.pid).toBe(process.pid)
    expect(value.processScope).toBe('user')
    expect(value).not.toHaveProperty('metrics')
    expect(value).not.toHaveProperty('processes')
  })

  it('跨站请求被拒绝（SSE 与 info 同一同源口径）', async () => {
    const { routes } = createHarness()
    const port = await listen(routes)
    const stream = await openSse(port, FNOS_RUNTIME_METRICS_STREAM_ROUTE, { 'sec-fetch-site': 'cross-site' })
    const response = await stream.headers
    expect(response.status).toBe(403)
    expect(response.body).toContain('remote-web-origin-not-trusted')
  })

  it('metrics SSE：首帧无 CPU 百分比，后续帧带 CPU；断连后停止推送', async () => {
    const { routes } = createHarness({ metricsIntervalMs: 20, sseKeepAliveMs: null })
    const port = await listen(routes)
    const stream = await openSse(port, FNOS_RUNTIME_METRICS_STREAM_ROUTE)
    const response = await stream.headers
    expect(response.status).toBe(200)
    expect(String(response.headers['content-type'])).toContain('text/event-stream')
    expect(String(response.headers['cache-control'])).toContain('no-transform')
    await waitFor(() => stream.events.filter(event => event.event === 'metrics').length >= 3)
    const frames = stream.events.filter(event => event.event === 'metrics')
      .map(event => JSON.parse(event.data) as { cpuPercent?: number, rssBytes: number, diskReadBytes: number | null })
    expect(frames[0]?.cpuPercent).toBeUndefined()
    expect(frames[1]?.cpuPercent).toBeGreaterThanOrEqual(0)
    expect(frames[1]?.cpuPercent).toBeLessThanOrEqual(100)
    expect(frames[0]?.rssBytes).toBeGreaterThan(0)
    expect(frames[0]?.diskReadBytes === null || typeof frames[0]?.diskReadBytes === 'number').toBe(true)
    stream.close()
    await new Promise(resolve => setTimeout(resolve, 80))
    const countAfterClose = stream.events.length
    await new Promise(resolve => setTimeout(resolve, 80))
    expect(stream.events.length).toBe(countAfterClose)
  })

  it('processes SSE 推送列表与可枚举标志；非 GET 的 kill 返回 405', async () => {
    const { routes } = createHarness({ processesIntervalMs: 20, sseKeepAliveMs: null })
    const port = await listen(routes)
    const stream = await openSse(port, FNOS_RUNTIME_PROCESSES_STREAM_ROUTE)
    await waitFor(() => stream.events.filter(event => event.event === 'processes').length >= 2)
    const first = JSON.parse(stream.events.find(event => event.event === 'processes')?.data ?? '{}') as {
      processes: unknown[], processTreeAvailable: boolean, processScope: string, uid?: number,
    }
    expect(Array.isArray(first.processes)).toBe(true)
    expect(typeof first.processTreeAvailable).toBe('boolean')
    expect(first.processScope).toBe('user')
    if (typeof process.getuid === 'function') expect(first.uid).toBe(process.getuid())
    stream.close()
    const status = await new Promise<number | undefined>((resolve) => {
      const req = httpRequest({ host: '127.0.0.1', port, path: FNOS_RUNTIME_KILL_ROUTE, headers: { host: `127.0.0.1:${port}` } }, res => {
        res.resume()
        resolve(res.statusCode)
      })
      req.end()
    })
    expect(status).toBe(405)
  })

  it('logs SSE：先发 snapshot 再实时推 entry，按级别与搜索过滤且不重复', async () => {
    const { routes, emitLog } = createHarness({ sseKeepAliveMs: null })
    await waitFor(() => runtimeLogSubscriberCountForTest() === 0)
    emitLog('seed', 0, 'initial needle message')
    emitLog('seed', 1, 'initial warning only')
    emitLog('seed', 2, 'initial info needle message')
    const port = await listen(routes)
    const query = new URLSearchParams({ level: 'error', q: 'needle', limit: '50' })
    const stream = await openSse(port, `${FNOS_RUNTIME_LOGS_STREAM_ROUTE}?${query.toString()}`)
    const response = await stream.headers
    expect(response.status).toBe(200)
    await waitFor(() => stream.events.some(event => event.event === 'snapshot'))
    const snapshot = JSON.parse(stream.events.find(event => event.event === 'snapshot')?.data ?? '{}') as {
      entries: Array<{ seq: number, text: string, level: string }>,
      limit: number, scope?: string,
    }
    // 内存里只有一条 error 且含 needle；info 与 warn 不匹配。
    expect(snapshot.entries).toHaveLength(1)
    expect(snapshot.entries[0]?.level).toBe('error')
    expect(snapshot.scope).toBe('memory')
    // 后续日志：不匹配级别的、error 但无搜索词的、匹配的 error+needle。
    emitLog('live', 2, 'live needle info')
    emitLog('live', 0, 'live error without keyword')
    emitLog('live', 0, 'live error needle')
    await waitFor(() => stream.events.some(event => event.event === 'entry'))
    await new Promise(resolve => setTimeout(resolve, 60))
    const entries = stream.events.filter(event => event.event === 'entry').map(event => JSON.parse(event.data) as { seq: number, text: string, level: string })
    expect(entries).toHaveLength(1)
    expect(entries[0]?.text).toContain('live error needle')
    expect(entries[0]?.level).toBe('error')
    stream.close()
    await waitFor(() => runtimeLogSubscriberCountForTest() === 0)
  })

  it('日志订阅者异常不影响采集与其它订阅者；连接断开后订阅数归零', async () => {
    const { routes, emitLog } = createHarness({ sseKeepAliveMs: null })
    await waitFor(() => runtimeLogSubscriberCountForTest() === 0)
    const before = runtimeLogSubscriberCountForTest()
    const seen: number[] = []
    const unsubscribeThrowing = subscribeRuntimeLogs(() => { throw new Error('broken sink') })
    const unsubscribeCounting = subscribeRuntimeLogs(entry => { seen.push(entry.seq) })
    emitLog('isolated', 2, 'still collected')
    expect(seen).toHaveLength(1)
    expect(runtimeLogSubscriberCountForTest()).toBe(before + 2)
    unsubscribeThrowing()
    unsubscribeCounting()
    const port = await listen(routes)
    const stream = await openSse(port, FNOS_RUNTIME_LOGS_STREAM_ROUTE)
    await stream.headers
    await waitFor(() => stream.events.some(event => event.event === 'snapshot'))
    expect(runtimeLogSubscriberCountForTest()).toBe(before + 1)
    stream.close()
    await waitFor(() => runtimeLogSubscriberCountForTest() === before)
  })

  it('logs SSE 支持 scope=files 快照参数透传', async () => {
    const { routes, emitLog } = createHarness({ sseKeepAliveMs: null })
    await waitFor(() => runtimeLogSubscriberCountForTest() === 0)
    emitLog('seed', 2, 'scope test')
    const port = await listen(routes)
    const stream = await openSse(port, `${FNOS_RUNTIME_LOGS_STREAM_ROUTE}?scope=files&limit=10`)
    await waitFor(() => stream.events.some(event => event.event === 'snapshot'))
    const snapshot = JSON.parse(stream.events.find(event => event.event === 'snapshot')?.data ?? '{}') as { scope?: string, limit?: number }
    expect(snapshot.scope).toBe('files')
    expect(snapshot.limit).toBe(10)
    stream.close()
    await waitFor(() => runtimeLogSubscriberCountForTest() === 0)
  })

  it('task-log：代理上报走独立短来源，普通任务日志仍用本插件 logger', async () => {
    const { routes, loggerCalls } = createHarness()
    const port = await listen(routes)
    const get = (query: string): Promise<number> => new Promise((resolve, reject) => {
      const req = httpRequest({
        host: '127.0.0.1',
        port,
        path: `${FNOS_RUNTIME_TASK_LOG_ROUTE}?${query}`,
        headers: { host: `127.0.0.1:${port}` },
      }, res => {
        res.resume()
        res.on('end', () => resolve(res.statusCode ?? 0))
      })
      req.on('error', reject)
      req.end()
    })
    expect(await get('level=info&text=GET%20%2Fx%20%E2%86%92%20200%20(1ms)&source=proxy')).toBe(200)
    expect(await get('level=warn&text=install%20warning')).toBe(200)
    expect(loggerCalls).toEqual([
      { name: 'gateway-proxy', level: 'info', text: 'GET /x → 200 (1ms)' },
      { name: undefined, level: 'warn', text: 'install warning' },
    ])
  })

  it('logs SSE 快照带日志落盘目录 logDirectory（宿主接上落盘时）', async () => {
    const profileDirectory = await mkdtemp(join(tmpdir(), 'fnos-074-logs-'))
    try {
      const { routes, emitLog } = createHarness({ sseKeepAliveMs: null }, profileDirectory)
      await waitFor(() => runtimeLogSubscriberCountForTest() === 0)
      emitLog('seed', 2, 'directory test')
      const port = await listen(routes)
      const stream = await openSse(port, FNOS_RUNTIME_LOGS_STREAM_ROUTE)
      await stream.headers
      await waitFor(() => stream.events.some(event => event.event === 'snapshot'))
      const snapshot = JSON.parse(stream.events.find(event => event.event === 'snapshot')?.data ?? '{}') as { logDirectory?: string, entries: Array<{ text: string }> }
      expect(snapshot.logDirectory).toBe(join(profileDirectory, 'gateway'))
      expect(snapshot.entries.some(entry => entry.text === 'directory test')).toBe(true)
      stream.close()
      await waitFor(() => runtimeLogSubscriberCountForTest() === 0)
    } finally {
      detachRuntimeLogFile()
      await new Promise(resolve => setTimeout(resolve, 30))
      await rm(profileDirectory, { recursive: true, force: true })
    }
  })
})
