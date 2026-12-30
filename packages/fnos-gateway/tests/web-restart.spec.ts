import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, request as httpRequest, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createGateway } from '../src/server/gateway-server.ts'
import type { WebProcessSnapshot } from '../src/server/web-process.ts'

/**
 * FNOS-076 / TASK-101 网关重启控制：
 * - POST `web/restart` 要求经平台可信会话验证的管理员身份（X-Trim-* 三头齐全且
 *   x-trim-isadmin=true），后台执行并立即返回 202；
 * - 特权配置/启动还要求本机插件内部令牌；普通用户与伪造头一律 403；
 * - 重启成功后丢弃旧会话并按新启动 Token 预热新会话；
 * - 失败/拒绝只记日志，不造成未处理拒绝。
 */
const GATEWAY_PREFIX = '/app/fn-deepseek-harness'
const RESTART_PATH = `${GATEWAY_PREFIX}/__fnos-gateway/control/web/restart`
const STATUS_PATH = `${GATEWAY_PREFIX}/__fnos-gateway/control/web/status`
const START_PATH = `${GATEWAY_PREFIX}/__fnos-gateway/control/web/start`
const CONFIG_PATH = `${GATEWAY_PREFIX}/__fnos-gateway/control/web/config`
const CONTROL_TOKEN = 'test-control-token'
const PLATFORM_ADMIN = {
  'x-requested-with': 'fetch',
  'x-trim-userid': '1000',
  'x-trim-username': 'admin',
  'x-trim-isadmin': 'true',
}
const PLATFORM_ADMIN_INTERNAL = { ...PLATFORM_ADMIN, 'x-fnos-control-token': CONTROL_TOKEN }
const PLATFORM_USER = {
  'x-requested-with': 'fetch',
  'x-trim-userid': '1001',
  'x-trim-username': 'alice',
  'x-trim-isadmin': 'false',
}

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function tempDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'fnos-gateway-restart-'))
  cleanups.push(async () => rm(directory, { recursive: true, force: true }))
  return directory
}

async function listen(server: Server): Promise<number> {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('server did not bind to TCP')
  cleanups.push(async () => {
    server.closeAllConnections?.()
    await new Promise<void>(resolve => server.close(() => resolve()))
  })
  return address.port
}

interface GatewayReply {
  readonly status: number
  readonly json: Record<string, unknown>
  readonly headers: Record<string, string | string[] | undefined>
}

function call(socketPath: string, method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<GatewayReply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ socketPath, method, path, headers }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', chunk => chunks.push(Buffer.from(chunk)))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json: Record<string, unknown> = {}
        try { json = text === '' ? {} : JSON.parse(text) as Record<string, unknown> } catch { /* not JSON */ }
        resolve({ status: res.statusCode ?? 0, json, headers: res.headers })
      })
      res.on('error', reject)
    })
    req.on('error', reject)
    if (body !== undefined) req.write(body)
    req.end()
  })
}

function within<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => { setTimeout(() => { reject(new Error(`${label} did not settle within ${String(ms)}ms`)) }, ms) }),
  ])
}

interface UpstreamFixture {
  readonly port: number
  readonly cookieName: string
  readonly tokens: string[]
  readonly requests: Array<{ path: string, cookie: string | undefined }>
  readonly setCurrentToken: (token: string) => void
}

async function startUpstream(): Promise<UpstreamFixture> {
  let currentToken = 'token-old'
  const tokens: string[] = []
  const requests: Array<{ path: string, cookie: string | undefined }> = []
  let cookieName = ''
  const upstream = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://upstream.invalid')
    requests.push({ path: req.url ?? '', cookie: req.headers.cookie })
    const token = url.searchParams.get('token')
    if (token !== null) {
      tokens.push(token)
      if (token !== currentToken) {
        res.writeHead(401)
        res.end('stale token')
        return
      }
      res.writeHead(303, {
        location: '/',
        'set-cookie': `${cookieName}=session-${token}; Path=/; HttpOnly; SameSite=Strict`,
      })
      res.end()
      return
    }
    if (!String(req.headers.cookie ?? '').includes(`${cookieName}=session-${currentToken}`)) {
      res.writeHead(401, { 'content-type': 'text/plain' })
      res.end('unauthorized')
      return
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end('<!doctype html>')
  })
  const port = await listen(upstream)
  cookieName = `dsh-auth-${createHash('sha256').update(`127.0.0.1:${String(port)}`).digest('base64url')}`
  return {
    port,
    cookieName,
    tokens,
    requests,
    setCurrentToken: token => { currentToken = token },
  }
}

describe('FNOS-076 gateway web restart control', () => {
  it('平台管理员立即 202，后台重启一次；成功后按新启动 Token 重新换取会话', async () => {
    const upstream = await startUpstream()
    const socketPath = join(await tempDirectory(), 'gateway.sock')
    let currentToken = 'token-old'
    let releaseRestart: (() => void) | undefined
    const restartGate = new Promise<void>(resolve => { releaseRestart = resolve })
    let restartCalls = 0
    const gateway = createGateway({
      socketPath,
      gatewayPrefix: GATEWAY_PREFIX,
      upstreamHost: '127.0.0.1',
      upstreamPort: upstream.port,
      internalToken: CONTROL_TOKEN,
      webProcess: {
        getLaunchToken: () => currentToken,
        snapshot: async () => ({ state: 'running' as const, pid: 100 }),
        start: async () => ({ state: 'running' as const, pid: 100 }),
        restart: async () => {
          restartCalls += 1
          await restartGate
          currentToken = 'token-new'
          return { state: 'running' as const, pid: 101 }
        },
        stop: async () => undefined,
      } as never,
    })
    await once(gateway.server, 'listening')
    cleanups.push(async () => gateway.close())
    await gateway.warmSession()
    expect(upstream.tokens).toEqual(['token-old'])

    const reply = await within(
      call(socketPath, 'POST', RESTART_PATH, { ...PLATFORM_ADMIN, accept: 'application/json' }),
      1000,
      'gateway restart response',
    )
    expect(reply.status).toBe(202)
    expect(reply.headers['content-type']).toContain('application/json')
    expect(reply.json).toEqual({ accepted: true })
    expect(restartCalls).toBe(1)
    // 响应发出时后台重启尚未完成，说明没有同步等待重启结果。
    expect(upstream.tokens).toEqual(['token-old'])

    releaseRestart?.()
    await vi.waitFor(() => { expect(upstream.tokens).toEqual(['token-old', 'token-new']) }, { timeout: 3000 })

    upstream.setCurrentToken('token-new')
    const page = await call(socketPath, 'GET', `${GATEWAY_PREFIX}/`, {
      host: `nas.local:5666`,
      cookie: `${upstream.cookieName}=legacy`,
    })
    expect(page.status).toBe(200)
    const lastRoot = upstream.requests.filter(item => item.path === '/').at(-1)
    expect(lastRoot?.cookie).toBe(`${upstream.cookieName}=session-token-new`)
    expect(restartCalls).toBe(1)
  })

  it('重启返回 error/停止或抛出异常都不造成未处理拒绝，也不换成新会话', async () => {
    const upstream = await startUpstream()
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      for (const outcome of ['error', 'reject'] as const) {
        const socketPath = join(await tempDirectory(), `gateway-${outcome}.sock`)
        const gateway = createGateway({
          socketPath,
          gatewayPrefix: GATEWAY_PREFIX,
          upstreamHost: '127.0.0.1',
          upstreamPort: upstream.port,
          internalToken: CONTROL_TOKEN,
          webProcess: {
            getLaunchToken: () => 'token-old',
            snapshot: async () => ({ state: 'running' as const, pid: 100 }),
            start: async () => ({ state: 'running' as const, pid: 100 }),
            restart: async (): Promise<WebProcessSnapshot> => {
              if (outcome === 'error') {
                return { state: 'error', error: 'DSH Web health check timed out' }
              }
              throw new Error('restart failed')
            },
            stop: async () => undefined,
          } as never,
        })
        await once(gateway.server, 'listening')
        cleanups.push(async () => gateway.close())
        const beforeTokens = upstream.tokens.length
        const reply = await call(socketPath, 'POST', RESTART_PATH, PLATFORM_ADMIN)
        expect(reply.status).toBe(202)
        expect(reply.json).toEqual({ accepted: true })
        await vi.waitFor(() => {
          expect(errorLog.mock.calls.some(args => args.some(arg => String(arg).includes('web restart failed')))).toBe(true)
        })
        await new Promise(resolve => setTimeout(resolve, 40))
        expect(upstream.tokens.length).toBe(beforeTokens)
      }
    } finally {
      errorLog.mockRestore()
    }
  })

  it('start/config 要求平台管理员 + 内部令牌，普通用户与伪造头 403；status 只读需平台登录身份', async () => {
    const upstream = await startUpstream()
    const socketPath = join(await tempDirectory(), 'gateway.sock')
    const start = vi.fn(async () => ({ state: 'running' as const, pid: 100 }))
    const apply = vi.fn(async () => ({ restarted: true }))
    const gateway = createGateway({
      socketPath,
      gatewayPrefix: GATEWAY_PREFIX,
      upstreamHost: '127.0.0.1',
      upstreamPort: upstream.port,
      internalToken: CONTROL_TOKEN,
      webProcess: {
        getLaunchToken: () => 'token-old',
        snapshot: async () => ({ state: 'running' as const, pid: 100 }),
        start,
        restart: async () => ({ state: 'running' as const, pid: 100 }),
        stop: async () => undefined,
      } as never,
      webConfig: { read: async () => ({}), apply } as never,
    })
    await once(gateway.server, 'listening')
    cleanups.push(async () => gateway.close())

    const anonymousStatus = await call(socketPath, 'GET', STATUS_PATH)
    expect(anonymousStatus.status).toBe(403)
    expect(anonymousStatus.json).toEqual({ error: 'same-origin-required' })
    const status = await call(socketPath, 'GET', STATUS_PATH, PLATFORM_USER)
    expect(status.status).toBe(200)

    const refusedCases = [
      [{}, 'same-origin-required'],
      [{ 'x-requested-with': 'fetch' }, 'platform-session-required'],
      [{ 'x-requested-with': 'fetch', 'x-trim-isadmin': 'false' }, 'platform-session-required'],
      [{ 'x-requested-with': 'fetch', 'x-trim-isadmin': 'true' }, 'platform-session-required'],
      [{ ...PLATFORM_USER, 'x-fnos-control-token': CONTROL_TOKEN }, 'administrator-required'],
      [PLATFORM_ADMIN, 'administrator-required'],
      [{ ...PLATFORM_ADMIN, 'x-fnos-control-token': 'wrong-token' }, 'administrator-required'],
    ] as const
    for (const [headers, error] of refusedCases) {
      const refusedStart = await call(socketPath, 'POST', START_PATH, headers)
      expect(refusedStart.status).toBe(403)
      expect(refusedStart.json).toEqual({ error })
      const refusedConfig = await call(socketPath, 'POST', CONFIG_PATH, { ...headers, 'content-type': 'application/json' }, '{}')
      expect(refusedConfig.status).toBe(403)
      expect(refusedConfig.json).toEqual({ error })
    }
    expect(start).not.toHaveBeenCalled()
    expect(apply).not.toHaveBeenCalled()

    const started = await call(socketPath, 'POST', START_PATH, PLATFORM_ADMIN_INTERNAL)
    expect(started.status).toBe(200)
    expect(start).toHaveBeenCalledTimes(1)
    const saved = await call(socketPath, 'POST', CONFIG_PATH, { ...PLATFORM_ADMIN_INTERNAL, 'content-type': 'application/json' }, '{}')
    expect(saved.status).toBe(200)
    expect(apply).toHaveBeenCalledTimes(1)

    // 普通用户不能重启；平台管理员无需内部令牌即可触发恢复页重启。
    const refusedRestart = await call(socketPath, 'POST', RESTART_PATH, PLATFORM_USER)
    expect(refusedRestart.status).toBe(403)
    expect(refusedRestart.json).toEqual({ error: 'administrator-required' })
    const restarted = await call(socketPath, 'POST', RESTART_PATH, PLATFORM_ADMIN)
    expect(restarted.status).toBe(202)
  })

  it('本机插件内部令牌作为 DSH 实例所有者可调用 status/start/config/restart；带平台普通用户身份仍拒绝', async () => {
    const upstream = await startUpstream()
    const socketPath = join(await tempDirectory(), 'gateway.sock')
    const start = vi.fn(async () => ({ state: 'running' as const, pid: 100 }))
    const restart = vi.fn(async () => ({ state: 'running' as const, pid: 100 }))
    const apply = vi.fn(async () => ({ restarted: true }))
    const gateway = createGateway({
      socketPath,
      gatewayPrefix: GATEWAY_PREFIX,
      upstreamHost: '127.0.0.1',
      upstreamPort: upstream.port,
      internalToken: CONTROL_TOKEN,
      webProcess: {
        getLaunchToken: () => 'token-old',
        snapshot: async () => ({ state: 'running' as const, pid: 100 }),
        start,
        restart,
        stop: async () => undefined,
      } as never,
      webConfig: { read: async () => ({}), apply } as never,
    })
    await once(gateway.server, 'listening')
    cleanups.push(async () => gateway.close())
    const owner = { 'x-requested-with': 'fetch', 'x-fnos-control-token': CONTROL_TOKEN }

    const status = await call(socketPath, 'GET', STATUS_PATH, owner)
    expect(status.status).toBe(200)
    const started = await call(socketPath, 'POST', START_PATH, owner)
    expect(started.status).toBe(200)
    expect(start).toHaveBeenCalledTimes(1)
    const saved = await call(socketPath, 'POST', CONFIG_PATH, { ...owner, 'content-type': 'application/json' }, '{}')
    expect(saved.status).toBe(200)
    expect(apply).toHaveBeenCalledTimes(1)
    const restarted = await call(socketPath, 'POST', RESTART_PATH, owner)
    expect(restarted.status).toBe(202)
    expect(restart).toHaveBeenCalledTimes(1)

    const normalWithToken = await call(socketPath, 'POST', START_PATH, { ...PLATFORM_USER, 'x-fnos-control-token': CONTROL_TOKEN })
    expect(normalWithToken.status).toBe(403)
    expect(normalWithToken.json).toEqual({ error: 'administrator-required' })
  })

  it('restart 只接受 POST；其他方法由网关控制入口返回 405', async () => {
    const upstream = await startUpstream()
    const socketPath = join(await tempDirectory(), 'gateway.sock')
    const restart = vi.fn(async () => ({ state: 'running' as const, pid: 100 }))
    const gateway = createGateway({
      socketPath,
      gatewayPrefix: GATEWAY_PREFIX,
      upstreamHost: '127.0.0.1',
      upstreamPort: upstream.port,
      webProcess: {
        getLaunchToken: () => 'token-old',
        snapshot: async () => ({ state: 'running' as const, pid: 100 }),
        start: async () => ({ state: 'running' as const, pid: 100 }),
        restart,
        stop: async () => undefined,
      } as never,
    })
    await once(gateway.server, 'listening')
    cleanups.push(async () => gateway.close())
    const reply = await call(socketPath, 'GET', RESTART_PATH)
    expect(reply.status).toBe(405)
    expect(reply.json).toEqual({ error: 'method-not-allowed' })
    expect(restart).not.toHaveBeenCalled()
  })
})
