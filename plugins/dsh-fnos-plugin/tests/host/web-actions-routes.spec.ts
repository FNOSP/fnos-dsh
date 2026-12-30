import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createHttpServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FNOS_WEB_RESTART_ROUTE, type FnosWebRestartResponse } from '../../src/contracts/web-actions-contract.ts'
import { registerWebActionsRoutes, type WebActionsRouteOptions } from '../../src/host/web-actions-routes.ts'
import type { LocalRestartSpec } from '../../src/host/local-web-restart.ts'

const CONTROL_TOKEN = 'test-control-token'
/** 网关代理转发到 DSH Web 时写入的信任标记 + 平台身份头。 */
const PLATFORM_ADMIN_TRUST = {
  'x-fnos-gateway-trust': CONTROL_TOKEN,
  'x-trim-userid': '1000',
  'x-trim-username': 'admin',
  'x-trim-isadmin': 'true',
}
const PLATFORM_USER_TRUST = {
  ...PLATFORM_ADMIN_TRUST,
  'x-trim-userid': '1001',
  'x-trim-username': 'alice',
  'x-trim-isadmin': 'false',
}
function gatewayEnv(socketPath: string, prefix = '/app/fn-deepseek-harness'): NodeJS.ProcessEnv {
  return { GATEWAY_SOCKET: socketPath, GATEWAY_PREFIX: prefix, FNOS_GATEWAY_INTERNAL_TOKEN: CONTROL_TOKEN }
}

/**
 * FNOS-076 / TASK-101 宿主重启路由：
 * - 路由默认要求 DSH 登录态（WebServer 鉴权先于处理器）并校验同源；
 * - 网关托管：要求经平台可信会话验证的管理员身份（插件只信任网关代理标记过的
 *   X-Trim-* 头），经本机套接字预检后立即 202，响应发出后带平台身份头请求网关
 *   重启；普通用户与伪造身份头 403；
 * - 本地独立 dsh web：拉起等待助手后 202，响应发出后请求 appExit(0)，并发不重复拉起；
 * - 不支持的运行形态、缺失退出接口/端口、助手启动失败都返回可读 JSON，不误杀进程。
 */
interface CapturedRoute {
  readonly kind: string
  readonly path: string
  readonly auth?: unknown
  readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
}

interface Registered {
  readonly route: CapturedRoute
  readonly routes: Map<string, CapturedRoute>
  readonly exit: ReturnType<typeof vi.fn>
}

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function listenServer(server: Server): Promise<number> {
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

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'fnos-web-actions-'))
  cleanups.push(async () => rm(directory, { recursive: true, force: true }))
  return directory
}

/** 注册路由到最小宿主上下文；默认提供可断言的 appExit 桩，`withExit=false` 时缺失。 */
function register(options: WebActionsRouteOptions = {}, withExit = true): Registered {
  const routes = new Map<string, CapturedRoute>()
  const exit = vi.fn()
  const ctx = {
    effect: (factory: () => unknown) => factory(),
    get: (name: string) => name === 'appExit' && withExit ? exit : undefined,
    webServer: {
      register: (route: CapturedRoute) => {
        routes.set(route.path, route)
        return () => { routes.delete(route.path) }
      },
    },
  }
  const effective: WebActionsRouteOptions = options.requestExit === undefined && withExit
    ? { ...options, requestExit: exit }
    : options
  registerWebActionsRoutes(ctx as never, effective)
  const route = routes.get(FNOS_WEB_RESTART_ROUTE)
  if (route === undefined) throw new Error('restart route was not registered')
  return { route, routes, exit }
}

async function serve(route: CapturedRoute): Promise<number> {
  const server = createHttpServer((req, res) => {
    void Promise.resolve(route.handler(req, res)).catch((error: unknown) => {
      console.error('unexpected route error', error)
      if (!res.headersSent) { res.statusCode = 500; res.end() } else res.destroy()
    })
  })
  return await listenServer(server)
}

interface Reply {
  readonly status: number
  readonly headers: Record<string, string | string[] | undefined>
  readonly body: string
  readonly json: Record<string, unknown>
}

interface RequestInitLike {
  readonly host?: string
  readonly headers?: Record<string, string>
  readonly body?: string
}

function request(port: number, method: string, path: string, init: RequestInitLike = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      host: '127.0.0.1',
      port,
      method,
      path,
      headers: { host: init.host ?? 'nas.local:5666', ...init.headers },
    }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', chunk => chunks.push(Buffer.from(chunk)))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json: Record<string, unknown> = {}
        try { json = text === '' ? {} : JSON.parse(text) as Record<string, unknown> } catch { /* not JSON */ }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text, json })
      })
      res.on('error', reject)
    })
    req.on('error', reject)
    if (init.body !== undefined) req.write(init.body)
    req.end()
  })
}

const STANDALONE_ARGV = ['node', '/opt/node_modules/@deepseek-ai/dsh/lib/bin.js', 'web', '--no-open', '--port', '8070']

interface GatewayRecord {
  readonly method: string | undefined
  readonly url: string | undefined
  readonly headers: IncomingMessage['headers']
  readonly body: string
}

/** 真实本机网关控制套接字：记录请求并按场景回应状态/重启。 */
async function startGateway(options: { readonly status?: number, readonly closeOnRestart?: boolean } = {}) {
  const socketPath = join(await tempDir(), 'gateway.sock')
  const requests: GatewayRecord[] = []
  let notifyRestart: ((record: GatewayRecord) => void) | undefined
  let notifyClose: (() => void) | undefined
  const restarted = new Promise<GatewayRecord>(resolve => { notifyRestart = resolve })
  const closedAfterRestart = new Promise<void>(resolve => { notifyClose = resolve })
  const server = createHttpServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', chunk => chunks.push(Buffer.from(chunk)))
    req.on('end', () => {
      const record: GatewayRecord = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') }
      requests.push(record)
      if ((req.url ?? '').endsWith('/__fnos-gateway/control/web/status')) {
        res.statusCode = options.status ?? 200
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ state: 'running', pid: 500 }))
        return
      }
      if (options.closeOnRestart === true) {
        notifyRestart?.(record)
        res.destroy()
        notifyClose?.()
        return
      }
      res.statusCode = 202
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ accepted: true }))
      notifyRestart?.(record)
    })
  })
  server.listen(socketPath)
  await once(server, 'listening')
  cleanups.push(async () => {
    server.closeAllConnections?.()
    await new Promise<void>(resolve => server.close(() => resolve()))
  })
  return { socketPath, requests, restarted, closedAfterRestart }
}

describe('FNOS-076 restart route registration and trust', () => {
  it('注册精确路由且不显式放开鉴权，交由 WebServer 默认的 required 策略', () => {
    const { route, routes } = register({ isStandalone: () => false })
    expect(routes.get(FNOS_WEB_RESTART_ROUTE)).toBe(route)
    expect(route.kind).toBe('exact')
    expect(route.auth).toBeUndefined()
  })

  it('同源判定先于方法判定：不可信 Origin 403，缺 Host 由 HTTP 解析器 400；可信 GET/PUT 405；响应带 JSON 与 no-store', async () => {
    const spawnHelper = vi.fn(async () => undefined)
    const reg = register({
      env: {},
      argv: STANDALONE_ARGV,
      server: { host: '127.0.0.1', port: 3080 },
      spawnHelper,
    })
    const port = await serve(reg.route)
    const forbidden = await request(port, 'POST', FNOS_WEB_RESTART_ROUTE, { headers: { origin: 'https://evil.example' } })
    expect(forbidden.status).toBe(403)
    expect(forbidden.json.error).toBe('remote-web-origin-not-trusted')
    expect(forbidden.headers['cache-control']).toBe('no-store')
    expect(forbidden.headers['content-type']).toContain('application/json')

    // 缺 Host 的 HTTP/1.1 请求由 Node HTTP 解析器直接拒绝 400，不进入处理器。
    const noHost = await new Promise<number>((resolve, reject) => {
      const socket = createConnection({ host: '127.0.0.1', port })
      let text = ''
      socket.once('connect', () => {
        socket.write(`POST ${FNOS_WEB_RESTART_ROUTE} HTTP/1.1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`)
      })
      socket.on('data', chunk => { text += chunk.toString('utf8') })
      socket.once('error', reject)
      socket.on('end', () => { resolve(Number(/^HTTP\/1\.1 (\d+)/u.exec(text)?.[1] ?? 0)) })
    })
    expect(noHost).toBe(400)

    const wrongMethod = await request(port, 'GET', FNOS_WEB_RESTART_ROUTE)
    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.json.error).toBe('method-not-allowed')
    expect(wrongMethod.headers['cache-control']).toBe('no-store')

    const wrongPut = await request(port, 'PUT', FNOS_WEB_RESTART_ROUTE)
    expect(wrongPut.status).toBe(405)
    expect(spawnHelper).not.toHaveBeenCalled()
    expect(reg.exit).not.toHaveBeenCalled()
  })
})

describe('FNOS-076 restart through fnOS gateway control socket', () => {
  it('平台管理员预检成功后立即 202；响应发出后带前缀与平台身份头请求网关重启，不带请求体', async () => {
    const gateway = await startGateway()
    const reg = register({
      env: gatewayEnv(gateway.socketPath, '/app/fn-deepseek-harness/'),
      pid: 6100,
      spawnHelper: vi.fn(),
    })
    const started = Date.now()
    const reply = await request(await serve(reg.route), 'POST', FNOS_WEB_RESTART_ROUTE, {
      headers: { origin: 'http://nas.local:5666', 'sec-fetch-site': 'same-origin', ...PLATFORM_ADMIN_TRUST },
    })
    expect(reply.status).toBe(202)
    expect(reply.headers['cache-control']).toBe('no-store')
    expect(reply.json).toEqual({ ok: true, accepted: true, pid: 6100, action: 'gateway-restart' } satisfies FnosWebRestartResponse)
    expect(Date.now() - started).toBeLessThan(1000)

    const restartRequest = await gateway.restarted
    // 先预检状态，再触发重启；两次都带应用前缀，尾部斜杠归一到单斜杠。
    expect(gateway.requests.map(item => `${item.method ?? ''} ${item.url ?? ''}`)).toEqual([
      'GET /app/fn-deepseek-harness/__fnos-gateway/control/web/status',
      'POST /app/fn-deepseek-harness/__fnos-gateway/control/web/restart',
    ])
    expect(restartRequest.headers['x-requested-with']).toBe('fetch')
    expect(restartRequest.headers.accept).toBe('application/json')
    expect(restartRequest.headers['x-trim-userid']).toBe('1000')
    expect(restartRequest.headers['x-trim-username']).toBe('admin')
    expect(restartRequest.headers['x-trim-isadmin']).toBe('true')
    expect(restartRequest.headers.cookie).toBeUndefined()
    expect(JSON.stringify(restartRequest.headers)).not.toContain('x-fnos-control-token')
    const statusRequest = gateway.requests[0]
    expect(statusRequest?.headers['x-trim-userid']).toBe('1000')
    expect(statusRequest?.headers['x-trim-isadmin']).toBe('true')
    expect(restartRequest.body).toBe('')
    expect(restartRequest.headers['content-length']).toBe('0')
    expect(reg.exit).not.toHaveBeenCalled()
  })

  it('GATEWAY_PREFIX 缺省时使用默认应用前缀，空前缀/根前缀直接请求根路径', async () => {
    for (const [prefix, expected] of [
      [undefined, '/app/fn-deepseek-harness/__fnos-gateway/control/web/status'],
      ['/', '/__fnos-gateway/control/web/status'],
      ['  ', '/__fnos-gateway/control/web/status'],
    ] as const) {
      const gateway = await startGateway()
      const env: NodeJS.ProcessEnv = gatewayEnv(gateway.socketPath)
      if (prefix !== undefined) env.GATEWAY_PREFIX = prefix
      const reg = register({ env, pid: 6101, spawnHelper: vi.fn() })
      const reply = await request(await serve(reg.route), 'POST', FNOS_WEB_RESTART_ROUTE, { headers: PLATFORM_ADMIN_TRUST })
      expect(reply.status).toBe(202)
      await gateway.restarted
      expect(gateway.requests[0]?.url).toBe(expected)
      expect(gateway.requests[1]?.url).toBe(expected.replace('/status', '/restart'))
      expect(reg.exit).not.toHaveBeenCalled()
    }
  })

  it('网关状态预检非 200 或套接字不可用时返回 503，不发送重启请求', async () => {
    const failed = await startGateway({ status: 503 })
    const unavailable = await request(await serve(register({
      env: gatewayEnv(failed.socketPath),
      pid: 6102,
      spawnHelper: vi.fn(),
    }).route), 'POST', FNOS_WEB_RESTART_ROUTE, { headers: PLATFORM_ADMIN_TRUST })
    expect(unavailable.status).toBe(503)
    expect(unavailable.json.error).toBe('web-restart-unavailable')
    expect(String(unavailable.json.message)).toContain('gateway-control-status-503')
    await new Promise(resolve => setTimeout(resolve, 180))
    expect(failed.requests).toHaveLength(1)

    const missingSocket = join(await tempDir(), 'missing.sock')
    const missing = await request(await serve(register({
      env: gatewayEnv(missingSocket),
      pid: 6103,
      spawnHelper: vi.fn(),
    }).route), 'POST', FNOS_WEB_RESTART_ROUTE, { headers: PLATFORM_ADMIN_TRUST })
    expect(missing.status).toBe(503)
    expect(missing.json.error).toBe('web-restart-unavailable')
    expect(String(missing.json.message)).toContain('fnOS 网关控制接口不可用')
  })

  it('后台网关响应断开只记录错误，不影响已发出的 202，也不触发本地退出', async () => {
    const gateway = await startGateway({ closeOnRestart: true })
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const reg = register({
        env: gatewayEnv(gateway.socketPath),
        pid: 6104,
        spawnHelper: vi.fn(),
      })
      const reply = await request(await serve(reg.route), 'POST', FNOS_WEB_RESTART_ROUTE, { headers: PLATFORM_ADMIN_TRUST })
      expect(reply.status).toBe(202)
      await gateway.closedAfterRestart
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(reg.exit).not.toHaveBeenCalled()
    } finally {
      errorLog.mockRestore()
    }
  })
  it('经 fnOS 网关的请求拒绝普通用户与缺少完整平台身份的请求（403，不探测/不重启）', async () => {
    const gateway = await startGateway()
    const reg = register({ env: gatewayEnv(gateway.socketPath), pid: 6105, spawnHelper: vi.fn() })
    const port = await serve(reg.route)
    const cases = [
      // 普通用户（带网关代理信任标记）
      [PLATFORM_USER_TRUST, 'administrator-required'],
      // 有有效信任标记但平台身份头不全
      [{ 'x-fnos-gateway-trust': CONTROL_TOKEN, 'x-trim-isadmin': 'true', 'x-trim-userid': '1000' }, 'platform-session-required'],
      // 有有效信任标记但只有 x-trim-isadmin
      [{ 'x-fnos-gateway-trust': CONTROL_TOKEN, 'x-trim-isadmin': 'true' }, 'platform-session-required'],
    ] as const
    for (const [headers, error] of cases) {
      const reply = await request(port, 'POST', FNOS_WEB_RESTART_ROUTE, { headers })
      expect(reply.status).toBe(403)
      expect(reply.json.error).toBe(error)
    }
    await new Promise(resolve => setTimeout(resolve, 180))
    expect(gateway.requests).toHaveLength(0)
    expect(reg.exit).not.toHaveBeenCalled()
  })

  it('非网关反向代理/直连 DSH Web/本地独立 dsh web 以 DSH 登录态为实例所有者：忽略伪造平台头，仅带内部令牌请求网关控制面', async () => {
    for (const headers of [
      // 反向代理 / 直连 DSH Web：没有网关信任标记
      {},
      // 客户端伪造管理员头：无有效信任标记，不能成为平台管理员，只按所有者的内部令牌通道执行
      { 'x-trim-userid': '1000', 'x-trim-username': 'admin', 'x-trim-isadmin': 'true' },
      // 伪造信任标记
      { ...PLATFORM_ADMIN_TRUST, 'x-fnos-gateway-trust': 'wrong-token' },
    ]) {
      const gateway = await startGateway()
      const reg = register({ env: gatewayEnv(gateway.socketPath), pid: 6106, spawnHelper: vi.fn() })
      const reply = await request(await serve(reg.route), 'POST', FNOS_WEB_RESTART_ROUTE, { headers })
      expect(reply.status).toBe(202)
      expect(reply.json.action).toBe('gateway-restart')
      const restartRequest = await gateway.restarted
      expect(gateway.requests.map(item => `${item.method ?? ''} ${item.url ?? ''}`)).toEqual([
        'GET /app/fn-deepseek-harness/__fnos-gateway/control/web/status',
        'POST /app/fn-deepseek-harness/__fnos-gateway/control/web/restart',
      ])
      for (const forwarded of [gateway.requests[0], restartRequest]) {
        expect(forwarded?.headers['x-fnos-control-token']).toBe(CONTROL_TOKEN)
        expect(forwarded?.headers['x-trim-userid']).toBeUndefined()
        expect(forwarded?.headers['x-trim-username']).toBeUndefined()
        expect(forwarded?.headers['x-trim-isadmin']).toBeUndefined()
      }
      expect(reg.exit).not.toHaveBeenCalled()
    }
  })
})

describe('FNOS-076 local standalone dsh web restart', () => {
  it('拉起等待助手后 202，响应发出后请求 appExit(0)；规格保留原命令参数与端口', async () => {
    const calls: unknown[] = []
    let resolveSpawn: (() => void) | undefined
    const spawnHelper = vi.fn(async (spec: LocalRestartSpec) => {
      calls.push(spec)
      await new Promise<void>(resolve => { resolveSpawn = resolve })
    })
    const reg = register({
      env: {},
      argv: STANDALONE_ARGV,
      pid: 6200,
      server: { host: '0.0.0.0', port: 8070 },
      spawnHelper,
    })
    const port = await serve(reg.route)
    const pending = request(port, 'POST', FNOS_WEB_RESTART_ROUTE, {
      host: '127.0.0.1:8070',
      headers: { origin: 'http://127.0.0.1:8070', accept: 'application/json', 'x-requested-with': 'fetch' },
    })
    await vi.waitFor(() => { expect(spawnHelper).toHaveBeenCalledTimes(1) })
    // 助手启动未完成时不抢先回包或退出。
    expect(reg.exit).not.toHaveBeenCalled()
    resolveSpawn?.()
    const reply = await pending
    expect(reply.status).toBe(202)
    expect(reply.headers['cache-control']).toBe('no-store')
    expect(reply.json).toEqual({ ok: true, accepted: true, pid: 6200, action: 'local-spawn' } satisfies FnosWebRestartResponse)
    await vi.waitFor(() => { expect(reg.exit).toHaveBeenCalledWith(0) })
    expect(reg.exit).toHaveBeenCalledTimes(1)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      pid: 6200,
      command: process.execPath,
      args: expect.arrayContaining(['web', '--no-open', '--port', '8070']),
      cwd: process.cwd(),
      host: '127.0.0.1',
      port: 8070,
    })
  })

  it('并发重启只拉起一次助手，其余请求同样返回已受理', async () => {
    let release: (() => void) | undefined
    const spawnHelper = vi.fn(async () => { await new Promise<void>(resolve => { release = resolve }) })
    const reg = register({
      argv: STANDALONE_ARGV,
      server: { host: '127.0.0.1', port: 3080 },
      pid: 6201,
      spawnHelper,
    })
    const port = await serve(reg.route)
    const first = request(port, 'POST', FNOS_WEB_RESTART_ROUTE)
    await vi.waitFor(() => { expect(spawnHelper).toHaveBeenCalledTimes(1) })
    // 第二次在占位期间直接返回，不会等第一次的助手结果，也不会另起助手。
    const secondReply = await request(port, 'POST', FNOS_WEB_RESTART_ROUTE)
    expect(secondReply.status).toBe(202)
    expect(spawnHelper).toHaveBeenCalledTimes(1)
    release?.()
    const firstReply = await first
    expect(firstReply.status).toBe(202)
    expect(firstReply.json.action).toBe('local-spawn')
    await vi.waitFor(() => { expect(reg.exit).toHaveBeenCalledTimes(1) })
    // 接受过重启之后不再重复拉起或重复退出。
    const afterAccepted = await request(port, 'POST', FNOS_WEB_RESTART_ROUTE)
    expect(afterAccepted.status).toBe(202)
    expect(spawnHelper).toHaveBeenCalledTimes(1)
    expect(reg.exit).toHaveBeenCalledTimes(1)
  })

  it('助手启动失败返回 503 并允许再次尝试', async () => {
    const spawnHelper = vi.fn()
      .mockRejectedValueOnce(new Error('spawn EACCES'))
      .mockResolvedValueOnce(undefined)
    const reg = register({
      argv: STANDALONE_ARGV,
      server: { host: '127.0.0.1', port: 3080 },
      pid: 6202,
      spawnHelper,
    })
    const port = await serve(reg.route)
    const failed = await request(port, 'POST', FNOS_WEB_RESTART_ROUTE)
    expect(failed.status).toBe(503)
    expect(failed.json.error).toBe('web-restart-failed')
    expect(String(failed.json.message)).toContain('spawn EACCES')
    expect(reg.exit).not.toHaveBeenCalled()

    const retried = await request(port, 'POST', FNOS_WEB_RESTART_ROUTE)
    expect(retried.status).toBe(202)
    await vi.waitFor(() => { expect(reg.exit).toHaveBeenCalledWith(0) })
    expect(spawnHelper).toHaveBeenCalledTimes(2)
    expect(reg.exit).toHaveBeenCalledTimes(1)
  })

  it('不是独立 dsh web（例如 DSH Desktop Host）返回 409，不拉起助手也不请求退出', async () => {
    const spawnHelper = vi.fn(async () => undefined)
    const reg = register({
      argv: [
        '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness',
        '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js',
      ],
      server: { host: '127.0.0.1', port: 3080 },
      pid: 6203,
      spawnHelper,
    })
    const reply = await request(await serve(reg.route), 'POST', FNOS_WEB_RESTART_ROUTE)
    expect(reply.status).toBe(409)
    expect(reply.json).toEqual({
      error: 'web-restart-unsupported',
      message: '当前运行环境没有可用的 DSH Web 重启机制',
    })
    await new Promise(resolve => setTimeout(resolve, 40))
    expect(spawnHelper).not.toHaveBeenCalled()
    expect(reg.exit).not.toHaveBeenCalled()
  })

  it('缺少 appExit 或监听端口时返回 503 并说明原因，不拉起助手', async () => {
    const spawnHelper = vi.fn(async () => undefined)
    const withoutExit = register({
      argv: STANDALONE_ARGV,
      server: { host: '127.0.0.1', port: 3080 },
      pid: 6204,
      spawnHelper,
    }, false)
    const noExitReply = await request(await serve(withoutExit.route), 'POST', FNOS_WEB_RESTART_ROUTE)
    expect(noExitReply.status).toBe(503)
    expect(noExitReply.json.error).toBe('web-restart-unavailable')
    expect(noExitReply.json.message).toBe('宿主未提供可用的退出接口')

    const noPort = register({
      argv: STANDALONE_ARGV,
      server: { host: '127.0.0.1' },
      pid: 6205,
      spawnHelper,
    })
    const noPortReply = await request(await serve(noPort.route), 'POST', FNOS_WEB_RESTART_ROUTE)
    expect(noPortReply.status).toBe(503)
    expect(noPortReply.json.error).toBe('web-restart-unavailable')
    expect(noPortReply.json.message).toBe('无法确认本地 DSH Web 的监听端口或启动命令')
    expect(spawnHelper).not.toHaveBeenCalled()
  })

  it('请求体不会被读取或回显，成功响应仍为 JSON', async () => {
    const reg = register({
      argv: STANDALONE_ARGV,
      server: { host: '127.0.0.1', port: 3080 },
      pid: 6206,
      spawnHelper: vi.fn(async () => undefined),
    })
    const reply = await request(await serve(reg.route), 'POST', FNOS_WEB_RESTART_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: '{"drop":"tables"}',
    })
    expect(reply.status).toBe(202)
    expect(reply.body).not.toContain('drop')
    expect(reply.json).toEqual({ ok: true, accepted: true, pid: 6206, action: 'local-spawn' })
    await vi.waitFor(() => { expect(reg.exit).toHaveBeenCalledWith(0) })
  })

  it('助手抛出非 Error 值也转成可读 JSON 503，不逃逸成空响应', async () => {
    const reg = register({
      argv: STANDALONE_ARGV,
      server: { host: '127.0.0.1', port: 3080 },
      pid: 6207,
      // eslint-disable-next-line no-throw-literal -- 验证非 Error 抛出值的兜底行为
      spawnHelper: vi.fn(async () => { throw 'helper exploded' as unknown as Error }),
    })
    const reply = await request(await serve(reg.route), 'POST', FNOS_WEB_RESTART_ROUTE)
    expect(reply.status).toBe(503)
    expect(reply.json.error).toBe('web-restart-failed')
    expect(String(reply.json.message)).toContain('helper exploded')
    expect(reg.exit).not.toHaveBeenCalled()
  })
})

describe('FNOS-076 real WebServer default authentication', () => {
  it('缺少登录态时 WebServer 在处理器之前拒绝，放行后才进入重启路由', async () => {
    const root = new Context()
    const policies: string[] = []
    let allow = false
    root.on('webserver/authorize', (_request: unknown, policy: string) => {
      policies.push(policy)
      return allow
        ? { kind: 'allow' as const, peer: { signal: new AbortController().signal } as never }
        : { kind: 'deny' as const, status: 401 as const }
    })
    const webserver = new WebServer(root, { host: '127.0.0.1', port: 0, compression: 'none' })
    await webserver[Service.init]()
    const rawServer = (webserver as unknown as { server: Server }).server
    cleanups.push(async () => {
      rawServer.closeAllConnections?.()
      await new Promise<void>(resolve => rawServer.close(() => resolve()))
    })
    const spawnHelper = vi.fn(async () => undefined)
    const exit = vi.fn()
    registerWebActionsRoutes(root, {
      env: {},
      argv: STANDALONE_ARGV,
      server: { host: '127.0.0.1', port: 3080 },
      pid: 6300,
      requestExit: exit,
      spawnHelper,
    })
    const port = webserver.port
    if (port === undefined) throw new Error('WebServer did not bind')
    const denied = await request(port, 'POST', FNOS_WEB_RESTART_ROUTE)
    expect(denied.status).toBe(401)
    expect(denied.headers['cache-control']).toBe('no-store')
    expect(denied.body).toBe('unauthorized')
    expect(policies.at(-1)).toBe('required')
    expect(spawnHelper).not.toHaveBeenCalled()
    expect(exit).not.toHaveBeenCalled()

    allow = true
    const accepted = await request(port, 'POST', FNOS_WEB_RESTART_ROUTE)
    expect(accepted.status).toBe(202)
    expect(accepted.json).toEqual({ ok: true, accepted: true, pid: 6300, action: 'local-spawn' })
    await vi.waitFor(() => { expect(exit).toHaveBeenCalledWith(0) })
    expect(spawnHelper).toHaveBeenCalledTimes(1)
  })
})
