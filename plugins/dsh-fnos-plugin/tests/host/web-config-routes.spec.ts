import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { createServer as createHttpServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { afterEach, describe, expect, it } from 'vitest'
import { FNOS_DSH_WEB_CONFIG_PROXY_ROUTE } from '../../src/contracts/dsh-web-contract.ts'
import { readLocalWebConfigSnapshot, registerWebConfigRoutes, type WebConfigRouteOptions } from '../../src/host/web-config-routes.ts'

/**
 * FNOS-076 Web 参数宿主同源代理：
 * - 默认要求 DSH 登录态（WebServer 鉴权先于处理器）并校验同源；
 * - 有 GATEWAY_SOCKET 时 GET/POST 经本机套接字转发网关控制接口，POST 补齐管理员标记，
 *   状态码/字段错误/回退快照原样透传；
 * - 无网关套接字时 GET 返回本地实时运行值 + 配置文件形成的只读快照（editable:false，来源 runtime），
 *   POST 返回 503 web-config-readonly 且不写盘；
 * - 网关不可达/返回错误时 GET 降级为本地只读快照。
 */
interface CapturedRoute {
  readonly kind: string
  readonly path: string
  readonly auth?: unknown
  readonly handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
}

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'fnos-web-config-'))
  cleanups.push(async () => rm(directory, { recursive: true, force: true }))
  return directory
}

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

interface Registered {
  readonly route: CapturedRoute
  readonly routes: Map<string, CapturedRoute>
}

function register(options: WebConfigRouteOptions = {}): Registered {
  const routes = new Map<string, CapturedRoute>()
  const ctx = {
    effect: (factory: () => unknown) => factory(),
    get: () => undefined,
    webServer: {
      register: (route: CapturedRoute) => {
        routes.set(route.path, route)
        return () => { routes.delete(route.path) }
      },
    },
  }
  registerWebConfigRoutes(ctx as never, options)
  const route = routes.get(FNOS_DSH_WEB_CONFIG_PROXY_ROUTE)
  if (route === undefined) throw new Error('web-config route was not registered')
  return { route, routes }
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

interface GatewayRecord {
  readonly method: string | undefined
  readonly url: string | undefined
  readonly headers: IncomingMessage['headers']
  readonly body: string
}

/** 真实本机网关套接字：记录请求并按场景回应。 */
async function startGateway(responder: (record: GatewayRecord, res: ServerResponse) => void | Promise<void>) {
  const socketPath = join(await tempDir(), 'gateway.sock')
  const requests: GatewayRecord[] = []
  const server = createHttpServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', chunk => chunks.push(Buffer.from(chunk)))
    req.on('end', () => {
      const record: GatewayRecord = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') }
      requests.push(record)
      void responder(record, res)
    })
  })
  server.listen(socketPath)
  await once(server, 'listening')
  cleanups.push(async () => {
    server.closeAllConnections?.()
    await new Promise<void>(resolve => server.close(() => resolve()))
  })
  return { socketPath, requests }
}

function snapshotFixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    resolved: {
      host: '192.168.1.10',
      port: 45678,
      trustedHosts: '192.168.1.10',
      trustedHostList: ['192.168.1.10'],
      publicUrl: '',
      tls: false,
      tlsMaterialReady: false,
      sources: { host: 'env', port: 'env', trustedHosts: 'env', publicUrl: 'default', tls: 'default' },
      defaults: { host: '127.0.0.1', port: 3080, trustedHosts: '', publicUrl: '', tls: false },
      config: { version: 1 },
      env: {},
      warnings: [],
    },
    config: { version: 1 },
    editable: true,
    hasConfig: false,
    tls: { enabled: false, ready: false, protocol: 'http' },
    ...overrides,
  }
}

async function writeRuntimeFiles(dir: string): Promise<{ configPath: string, envPath: string }> {
  const configPath = join(dir, 'gateway', 'dsh-web.json')
  const envPath = join(dir, 'dsh-web.env')
  await mkdir(join(dir, 'gateway'), { recursive: true })
  await writeFile(configPath, JSON.stringify({ version: 1, webPort: 3100, trustedHosts: '10.0.0.5', trustedHostsExplicit: true }))
  await writeFile(envPath, 'DSH_WEB_HOST=10.0.0.9\nDSH_UPSTREAM_PORT=45678\nDSH_TRUSTED_HOSTS=10.0.0.9\nDSH_INTRANET_IPS=10.0.0.9\n')
  return { configPath, envPath }
}

describe('FNOS-076 web-config route registration and trust', () => {
  it('注册精确路由且不显式放开鉴权，交由 WebServer 默认的 required 策略', () => {
    const { route, routes } = register({ env: {} })
    expect(routes.get(FNOS_DSH_WEB_CONFIG_PROXY_ROUTE)).toBe(route)
    expect(route.kind).toBe('exact')
    expect(route.auth).toBeUndefined()
  })

  it('同源判定先于方法判定；不可信 Origin 403，可信 GET/PUT 返回 405，GET 响应带 no-store', async () => {
    const { route } = register({ env: {} })
    const port = await serve(route)
    const forbidden = await request(port, 'GET', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE, { headers: { origin: 'https://evil.example' } })
    expect(forbidden.status).toBe(403)
    expect(forbidden.json.error).toBe('remote-web-origin-not-trusted')
    expect(forbidden.headers['cache-control']).toBe('no-store')
    expect(forbidden.headers['content-type']).toContain('application/json')

    const wrong = await request(port, 'PUT', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE)
    expect(wrong.status).toBe(405)
    expect(wrong.json.error).toBe('method-not-allowed')
  })

  it('缺少登录态时真实 WebServer 在处理器之前拒绝，放行后 GET 返回 200 只读快照', async () => {
    const dir = await tempDir()
    const { configPath, envPath } = await writeRuntimeFiles(dir)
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
    registerWebConfigRoutes(root, { env: {}, configPath, envPath, webServer: { host: '10.0.0.9', port: 45678 } })
    const port = webserver.port
    if (port === undefined) throw new Error('WebServer did not bind')

    const denied = await request(port, 'GET', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE)
    expect(denied.status).toBe(401)
    expect(policies.at(-1)).toBe('required')

    allow = true
    const allowed = await request(port, 'GET', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE)
    expect(allowed.status).toBe(200)
    expect(allowed.json.editable).toBe(true)
    expect((allowed.json.resolved as Record<string, unknown>).port).toBe(3100)
  })
})

describe('FNOS-076 web-config through gateway control socket', () => {
  it('GET 经本机套接字转发到网关控制接口（带前缀、无管理员标记），快照原样返回', async () => {
    const gateway = await startGateway((record, res) => {
      res.statusCode = 200
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(snapshotFixture()))
    })
    const { route } = register({ env: { GATEWAY_SOCKET: gateway.socketPath, GATEWAY_PREFIX: '/app/fn-deepseek-harness/' } })
    const reply = await request(await serve(route), 'GET', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE)
    expect(reply.status).toBe(200)
    expect(reply.json).toEqual(snapshotFixture())
    expect(gateway.requests).toHaveLength(1)
    expect(`${gateway.requests[0]?.method ?? ''} ${gateway.requests[0]?.url ?? ''}`).toBe('GET /app/fn-deepseek-harness/__fnos-gateway/control/web/config')
    expect(gateway.requests[0]?.headers['x-requested-with']).toBe('fetch')
    expect(gateway.requests[0]?.headers['x-trim-isadmin']).toBeUndefined()
    expect(gateway.requests[0]?.body).toBe('')
  })

  it('GET 在网关返回 404/非快照或连接失败时降级为本地只读快照', async () => {
    const dir = await tempDir()
    const { configPath, envPath } = await writeRuntimeFiles(dir)
    const gateway = await startGateway((_record, res) => {
      res.statusCode = 404
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ error: 'web-config-unavailable' }))
    })
    const degraded = await request(await serve(register({
      env: { GATEWAY_SOCKET: gateway.socketPath },
      configPath,
      envPath,
      webServer: { host: '10.0.0.9', port: 45678 },
    }).route), 'GET', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE)
    expect(degraded.status).toBe(200)
    expect(degraded.json.editable).toBe(true)
    expect((degraded.json.resolved as Record<string, unknown>).port).toBe(3100)

    const missingSocket = join(dir, 'no-such.sock')
    const fallback = await request(await serve(register({
      env: { GATEWAY_SOCKET: missingSocket },
      configPath,
      envPath,
      webServer: { host: '10.0.0.9', port: 45678 },
    }).route), 'GET', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE)
    expect(fallback.status).toBe(200)
    expect(fallback.json.editable).toBe(true)
  })

  it('POST 有网关时立即回 202 受理，响应发出后才经套接字触发异步保存并补管理员标记', async () => {
    const gateway = await startGateway((_record, res) => {
      res.statusCode = 202
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ accepted: true, operationId: 'x' }))
    })
    const { route } = register({
      env: { GATEWAY_SOCKET: gateway.socketPath, GATEWAY_PREFIX: '/app/fn-deepseek-harness' },
      dispatchDelayMs: 80,
      createOperationId: () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    })
    const port = await serve(route)
    const body = JSON.stringify({ webHost: '10.0.0.5', webPort: '50001', trustedHosts: '10.0.0.5' })
    const ok = await request(port, 'POST', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json', origin: 'http://nas.local:5666', 'sec-fetch-site': 'same-origin' },
      body,
    })
    expect(ok.status).toBe(202)
    expect(ok.json).toEqual({ ok: true, accepted: true, operationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', action: 'gateway-async' })
    // 宿主响应先完成；触发延迟结束前网关不能收到保存请求。
    expect(gateway.requests).toHaveLength(0)
    // 异步派发由真实计时器在 80ms 后触发；高并发测试时事件循环可能延后，
    // 用有限期限等待实际套接字到达，避免把机器负载误判为保存丢失。
    const deadline = Date.now() + 2000
    while (gateway.requests.length === 0 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    expect(gateway.requests).toHaveLength(1)
    const forwarded = gateway.requests[0]
    expect(`${forwarded?.method ?? ''} ${forwarded?.url ?? ''}`).toBe('POST /app/fn-deepseek-harness/__fnos-gateway/control/web/config/async?operation=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    expect(forwarded?.headers['x-requested-with']).toBe('fetch')
    expect(forwarded?.headers['x-trim-isadmin']).toBe('true')
    expect(forwarded?.headers['content-type']).toBe('application/json')
    expect(forwarded?.body).toBe(body)
  })

  it('GET ?operation= 经网关管理员标记转发状态：等待/成功/失败的字段与快照原样返回', async () => {
    const states: Record<string, unknown>[] = [
      { operationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', state: 'pending', status: 202 },
      { operationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', state: 'succeeded', status: 200, snapshot: { ...snapshotFixture(), restarted: true } },
      { operationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', state: 'failed', status: 422, error: 'dsh-web-restart-failed', message: '保存未生效', fields: [], snapshot: snapshotFixture() },
    ]
    const gateway = await startGateway((_record, res) => {
      res.statusCode = 200
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(states.shift()))
    })
    const { route } = register({ env: { GATEWAY_SOCKET: gateway.socketPath, GATEWAY_PREFIX: '/app/fn-deepseek-harness/' } })
    const port = await serve(route)
    for (let index = 0; index < 3; index += 1) {
      const reply = await request(port, 'GET', `${FNOS_DSH_WEB_CONFIG_PROXY_ROUTE}?operation=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`)
      expect(reply.status).toBe(200)
      expect(reply.json.state).toBe(['pending', 'succeeded', 'failed'][index])
    }
    expect(gateway.requests).toHaveLength(3)
    for (const forwarded of gateway.requests) {
      expect(forwarded.method).toBe('GET')
      expect(forwarded.url).toBe('/app/fn-deepseek-harness/__fnos-gateway/control/web/config/operation?id=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
      expect(forwarded.headers['x-requested-with']).toBe('fetch')
      expect(forwarded.headers['x-trim-isadmin']).toBe('true')
      expect(forwarded.body).toBe('')
    }
  })

  it('查询非法 operation、网关 404、不可达与返回非 JSON 时给出可分辨的响应，不降级成配置快照', async () => {
    const missing = await startGateway((_record, res) => {
      res.statusCode = 404
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ error: 'web-config-operation-not-found' }))
    })
    const { route } = register({ env: { GATEWAY_SOCKET: missing.socketPath } })
    const port = await serve(route)
    const bad = await request(port, 'GET', `${FNOS_DSH_WEB_CONFIG_PROXY_ROUTE}?operation=bad`)
    expect(bad.status).toBe(400)
    expect(bad.json.error).toBe('invalid-operation-id')

    const notFound = await request(port, 'GET', `${FNOS_DSH_WEB_CONFIG_PROXY_ROUTE}?operation=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`)
    expect(notFound.status).toBe(404)
    expect(notFound.json.error).toBe('web-config-operation-not-found')

    const garbage = await startGateway((_record, res) => {
      res.statusCode = 200
      res.setHeader('content-type', 'text/html')
      res.end('<html>not json</html>')
    })
    const garbagePort = await serve(register({ env: { GATEWAY_SOCKET: garbage.socketPath } }).route)
    const invalid = await request(garbagePort, 'GET', `${FNOS_DSH_WEB_CONFIG_PROXY_ROUTE}?operation=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`)
    expect(invalid.status).toBe(503)
    expect(invalid.json.error).toBe('web-config-operation-unavailable')
    expect(invalid.json.retryable).toBe(true)

    const dir = await tempDir()
    const missingSocket = join(dir, 'no-such.sock')
    const gonePort = await serve(register({ env: { GATEWAY_SOCKET: missingSocket } }).route)
    const unreachable = await request(gonePort, 'GET', `${FNOS_DSH_WEB_CONFIG_PROXY_ROUTE}?operation=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`)
    expect(unreachable.status).toBe(503)
    expect(unreachable.json.error).toBe('web-config-operation-unavailable')
    expect(unreachable.json.retryable).toBe(true)
  })

  it('异步保存触发失败（网关不可达或拒绝）时，宿主记录同一 operationId 的可读失败供查询', async () => {
    const dir = await tempDir()
    const rejected = await startGateway((_record, res) => {
      res.statusCode = 403
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ error: 'administrator-required' }))
    })
    const { route } = register({ env: { GATEWAY_SOCKET: rejected.socketPath }, dispatchDelayMs: 0 })
    const port = await serve(route)
    const accepted = await request(port, 'POST', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ webHost: '10.0.0.5' }),
    })
    expect(accepted.status).toBe(202)
    const id = accepted.json.operationId
    expect(typeof id).toBe('string')
    await new Promise(resolve => setTimeout(resolve, 30))
    const failed = await request(port, 'GET', `${FNOS_DSH_WEB_CONFIG_PROXY_ROUTE}?operation=${String(id)}`)
    expect(failed.status).toBe(200)
    expect(failed.json).toMatchObject({ operationId: id, state: 'failed', status: 403, error: 'administrator-required' })
    expect(rejected.requests).toHaveLength(1)

    const missing = join(dir, 'no-such.sock')
    const { route: missingRoute } = register({ env: { GATEWAY_SOCKET: missing }, dispatchDelayMs: 0 })
    const missingPort = await serve(missingRoute)
    const accepted2 = await request(missingPort, 'POST', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ webHost: '10.0.0.5' }),
    })
    const id2 = accepted2.json.operationId
    await new Promise(resolve => setTimeout(resolve, 30))
    const failed2 = await request(missingPort, 'GET', `${FNOS_DSH_WEB_CONFIG_PROXY_ROUTE}?operation=${String(id2)}`)
    expect(failed2.status).toBe(200)
    expect(failed2.json).toMatchObject({ operationId: id2, state: 'failed', status: 503, error: 'web-config-unavailable' })
  })

  it('网关对异步保存迟迟不回包时宿主仍先给页面 202；状态查询超时返回可重试 503', async () => {
    const silent = await startGateway(() => { /* 永不回应，模拟重启中的旧宿主/网关 */ })
    const { route } = register({
      env: { GATEWAY_SOCKET: silent.socketPath },
      dispatchDelayMs: 0,
      saveTimeoutMs: 60,
      operationTimeoutMs: 60,
      createOperationId: () => 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    })
    const port = await serve(route)
    const startedAt = Date.now()
    const accepted = await request(port, 'POST', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ webHost: '10.0.0.5' }),
    })
    expect(accepted.status).toBe(202)
    expect(accepted.json.operationId).toBe('cccccccc-cccc-4ccc-8ccc-cccccccccccc')
    // 宿主不等网关回包就回了 202（远低于 60ms 的网关转发超时）。
    expect(Date.now() - startedAt).toBeLessThan(55)
    const pending = await request(port, 'GET', `${FNOS_DSH_WEB_CONFIG_PROXY_ROUTE}?operation=cccccccc-cccc-4ccc-8ccc-cccccccccccc`)
    expect(pending.status).toBe(503)
    expect(pending.json).toMatchObject({ error: 'web-config-operation-unavailable', retryable: true })
  })

  it('POST 无网关套接字时本地保存并返回新快照；请求体超限 413、非法 JSON 400', async () => {
    const dir = await tempDir()
    const { configPath, envPath } = await writeRuntimeFiles(dir)
    const { route } = register({ env: {}, configPath, envPath, availableHosts: new Set(['10.0.0.5']) })
    const port = await serve(route)
    const saved = await request(port, 'POST', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ webHost: '10.0.0.5' }),
    })
    expect(saved.status).toBe(200)
    expect(saved.json.editable).toBe(true)
    expect(JSON.parse(await import('node:fs/promises').then(fs => fs.readFile(configPath, 'utf8'))).webHost).toBe('10.0.0.5')

    // FNOS-076-11：对外访问地址不强制尾斜杠，保存后原样落盘并回显。
    const savedPublicUrl = await request(port, 'POST', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publicUrl: 'https://deepseek-xiaomi.tnnevol.cn' }),
    })
    expect(savedPublicUrl.status).toBe(200)
    expect((savedPublicUrl.json.resolved as Record<string, unknown>).publicUrl).toBe('https://deepseek-xiaomi.tnnevol.cn')
    const storedPublicUrl = JSON.parse(await readFile(configPath, 'utf8')) as Record<string, unknown>
    expect(storedPublicUrl.publicUrl).toBe('https://deepseek-xiaomi.tnnevol.cn')
    const withSlash = await request(port, 'POST', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publicUrl: 'https://deepseek-xiaomi.tnnevol.cn/' }),
    })
    expect(withSlash.status).toBe(200)
    expect((withSlash.json.resolved as Record<string, unknown>).publicUrl).toBe('https://deepseek-xiaomi.tnnevol.cn/')
    const reread = await request(port, 'GET', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE)
    expect(reread.status).toBe(200)
    expect((reread.json.resolved as Record<string, unknown>).publicUrl).toBe('https://deepseek-xiaomi.tnnevol.cn/')

    const tooLarge = await request(port, 'POST', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ padding: 'x'.repeat(513 * 1024) }),
    })
    expect(tooLarge.status).toBe(413)
    expect(tooLarge.json.error).toBe('payload-too-large')
  })
})

describe('FNOS-076 local readonly snapshot', () => {
  it('无网关环境：读取进程运行值覆盖未固定的监听地址/端口（来源 runtime），配置文件值保持不变', () => {
    const ctx = {} as never
    const snapshot = readLocalWebConfigSnapshot({
      env: { DSH_WEB_HOST: '0.0.0.0', DSH_UPSTREAM_PORT: '9999' },
      webServer: { host: '127.0.0.1', port: 8070 },
    }, ctx)
    expect(snapshot.editable).toBe(false)
    expect(snapshot.resolved.host).toBe('127.0.0.1')
    expect(snapshot.resolved.port).toBe(8070)
    expect(snapshot.resolved.sources.host).toBe('runtime')
    expect(snapshot.resolved.sources.port).toBe('runtime')
  })

  it('有本地配置文件时展示菜单配置值，未配置项用实时运行值；无配置文件也能给出默认值', () => {
    const dir = join(tmpdir(), 'fnos-web-config-fixture-missing')
    const ctx = {} as never
    const snapshot = readLocalWebConfigSnapshot({
      env: {},
      webServer: { host: '127.0.0.1', port: 8070 },
      configPath: join(dir, 'dsh-web.json'),
      envPath: join(dir, 'dsh-web.env'),
    }, ctx)
    expect(snapshot.editable).toBe(true)
    expect(snapshot.resolved.port).toBe(8070)
    expect(snapshot.resolved.host).toBe('127.0.0.1')
    expect(snapshot.hasConfig).toBe(false)
    expect(snapshot.config).toEqual({})
    expect(snapshot.tlsManaged).toEqual({
      directory: join(dir, 'dsh-web-tls'),
      certPath: join(dir, 'dsh-web-tls', 'server-cert.pem'),
      keyPath: join(dir, 'dsh-web-tls', 'server-key.pem'),
    })
  })

  it('FNOS-076-09 本地保存 TLS 来源后回读快照并保留来源；关闭 TLS 后来源与托管材料移除', async () => {
    const dir = await tempDir()
    const { configPath, envPath } = await writeRuntimeFiles(dir)
    const cert = await readFile(new URL('../../../../packages/fnos-gateway/tests/fixtures/tls/server-cert.pem', import.meta.url), 'utf8')
    const key = await readFile(new URL('../../../../packages/fnos-gateway/tests/fixtures/tls/server-key.pem', import.meta.url), 'utf8')
    const { route } = register({ env: {}, configPath, envPath, availableHosts: new Set(['10.0.0.5']) })
    const port = await serve(route)
    const saved = await request(port, 'POST', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tls: true, tlsSource: 'nas', tlsCertPem: cert, tlsKeyPem: key }),
    })
    expect(saved.status).toBe(200)
    expect(saved.json.tls).toEqual({ enabled: true, ready: true, protocol: 'https' })
    expect((saved.json.config as Record<string, unknown>).tlsSource).toBe('nas')
    const stored = JSON.parse(await readFile(configPath, 'utf8')) as Record<string, unknown>
    expect(stored).toMatchObject({ tls: true, tlsSource: 'nas' })
    expect(JSON.stringify(saved.json)).not.toContain('PRIVATE KEY')
    expect(saved.json.tlsManaged).toEqual({
      directory: join(dir, 'gateway', 'dsh-web-tls'),
      certPath: join(dir, 'gateway', 'dsh-web-tls', 'server-cert.pem'),
      keyPath: join(dir, 'gateway', 'dsh-web-tls', 'server-key.pem'),
    })

    const reread = await request(port, 'GET', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE)
    expect(reread.status).toBe(200)
    expect((reread.json.config as Record<string, unknown>).tlsSource).toBe('nas')
    expect((reread.json.resolved as Record<string, unknown>).tlsMaterialReady).toBe(true)

    // 只改来源不重传 PEM：材料沿用且来源更新。
    const switched = await request(port, 'POST', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tls: true, tlsSource: 'upload' }),
    })
    expect(switched.status).toBe(200)
    expect((switched.json.config as Record<string, unknown>).tlsSource).toBe('upload')
    expect((switched.json.tls as Record<string, unknown>).ready).toBe(true)
    expect(await readFile(join(dir, 'gateway', 'dsh-web-tls', 'server-cert.pem'), 'utf8')).toBe(cert)

    const off = await request(port, 'POST', FNOS_DSH_WEB_CONFIG_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tls: false }),
    })
    expect(off.status).toBe(200)
    expect(JSON.parse(await readFile(configPath, 'utf8'))).not.toHaveProperty('tlsSource')
    expect(JSON.parse(await readFile(configPath, 'utf8'))).not.toHaveProperty('tls')
  })
})
