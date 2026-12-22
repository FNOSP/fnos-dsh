import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FNOS_OUTBOUND_PROXY_ROUTE } from '../../src/contracts/outbound-proxy-contract.ts'
import { registerOutboundProxyRoutes, type OutboundProxyRouteOptions } from '../../src/host/outbound-proxy-routes.ts'

/**
 * FNOS-077 出向反向代理宿主路由：
 * - 默认要求 DSH 登录态（不显式放开 auth），处理器内校验同源；
 * - GET 返回当前托管配置与冲突的进程环境变量名（不回传值、不泄漏 .env 其它内容）；
 * - PUT 校验 http(s) URL 与绕过条目，写入 $DSH_HOME/.env 托管块并保留其它行；
 * - 非法输入 400 invalid-outbound-proxy 且不写盘；清空代理地址只移除托管块；
 * - 读/写失败返回可读错误码且错误消息不包含代理 URL。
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
  vi.restoreAllMocks()
})

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'fnos-outbound-proxy-route-'))
  cleanups.push(async () => rm(directory, { recursive: true, force: true }))
  return directory
}

async function listenServer(server: ReturnType<typeof createHttpServer>): Promise<number> {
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

function register(options: OutboundProxyRouteOptions = {}): { readonly route: CapturedRoute, readonly routes: Map<string, CapturedRoute> } {
  const routes = new Map<string, CapturedRoute>()
  const ctx = {
    effect: (factory: () => unknown) => factory(),
    webServer: {
      register: (route: CapturedRoute) => {
        routes.set(route.path, route)
        return () => { routes.delete(route.path) }
      },
    },
  }
  registerOutboundProxyRoutes(ctx as never, options)
  const route = routes.get(FNOS_OUTBOUND_PROXY_ROUTE)
  if (route === undefined) throw new Error('outbound proxy route was not registered')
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
  readonly headers?: Record<string, string>
  readonly body?: string
  readonly host?: string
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

const BASE_ENV = '# keep me\nDEEPSEEK_API_KEY=sk-secret\nDEEPSEEK_BASE_URL=https://api.example.com/v1\n'

describe('FNOS-077 outbound proxy host route', () => {
  it('注册精确同源路由且不显式放开鉴权（默认要求 DSH 登录态）', () => {
    const { route, routes } = register({ env: { DSH_HOME: '/srv/dsh' } as NodeJS.ProcessEnv })
    expect(routes.get(FNOS_OUTBOUND_PROXY_ROUTE)).toBe(route)
    expect(route.kind).toBe('exact')
    expect(route.auth).toBeUndefined()
  })

  it('同源校验：不可信 Origin 403，不进入读写；响应 JSON 且 no-store', async () => {
    const directory = await tempDir()
    const file = join(directory, '.env')
    await writeFile(file, BASE_ENV, 'utf8')
    const { route } = register({ env: {} as NodeJS.ProcessEnv, envFile: file })
    const port = await serve(route)
    const forbidden = await request(port, 'GET', FNOS_OUTBOUND_PROXY_ROUTE, { headers: { origin: 'https://evil.example' } })
    expect(forbidden.status).toBe(403)
    expect(forbidden.json.error).toBe('remote-web-origin-not-trusted')
    expect(forbidden.headers['cache-control']).toBe('no-store')
    expect(forbidden.headers['content-type']).toContain('application/json')
    const forbiddenPut = await request(port, 'PUT', FNOS_OUTBOUND_PROXY_ROUTE, {
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
      body: JSON.stringify({ proxyUrl: 'http://127.0.0.1:7890', noProxy: [] }),
    })
    expect(forbiddenPut.status).toBe(403)
    expect(await readFile(file, 'utf8')).toBe(BASE_ENV)
  })

  it('方法边界：GET/PUT 之外返回 405 且不改配置', async () => {
    const directory = await tempDir()
    const file = join(directory, '.env')
    await writeFile(file, BASE_ENV, 'utf8')
    const { route } = register({ env: {} as NodeJS.ProcessEnv, envFile: file })
    const port = await serve(route)
    for (const method of ['POST', 'DELETE', 'PATCH']) {
      const reply = await request(port, method, FNOS_OUTBOUND_PROXY_ROUTE)
      expect(reply.status, method).toBe(405)
      expect(reply.json.error).toBe('method-not-allowed')
    }
    expect(await readFile(file, 'utf8')).toBe(BASE_ENV)
  })

  it('GET 空配置 → PUT 保存 → GET 读回：保留 .env 其它行、权限 0600、不泄漏值或其它内容', async () => {
    const directory = await tempDir()
    const file = join(directory, '.env')
    await writeFile(file, BASE_ENV, 'utf8')
    const { route } = register({
      env: { HTTP_PROXY: 'http://inherited.example:3128' } as NodeJS.ProcessEnv,
      envFile: file,
    })
    const port = await serve(route)

    const empty = await request(port, 'GET', FNOS_OUTBOUND_PROXY_ROUTE)
    expect(empty.status).toBe(200)
    expect(empty.json).toEqual({
      available: true,
      config: { proxyUrl: '', noProxy: [] },
      overridden: ['HTTP_PROXY'],
      pendingRestart: false,
    })
    expect(empty.body).not.toContain('sk-secret')
    expect(empty.body).not.toContain('DEEPSEEK_BASE_URL')

    const saved = await request(port, 'PUT', FNOS_OUTBOUND_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ proxyUrl: 'http://user:password@proxy.example.com:8080', noProxy: ['*.corp.example.com', '192.168.1.10:8080'] }),
    })
    expect(saved.status).toBe(200)
    expect(saved.json).toEqual({
      available: true,
      config: { proxyUrl: 'http://user:password@proxy.example.com:8080', noProxy: ['*.corp.example.com', '192.168.1.10:8080'] },
      overridden: ['HTTP_PROXY'],
      pendingRestart: true,
    })
    const content = await readFile(file, 'utf8')
    expect(content).toContain('DEEPSEEK_API_KEY=sk-secret')
    expect(content).toContain('# keep me')
    expect(content).toContain('http_proxy="http://user:password@proxy.example.com:8080"')
    expect(content).toContain('no_proxy="*.corp.example.com,192.168.1.10:8080"')
    expect((await stat(file)).mode & 0o777).toBe(0o600)

    // 读回后回显相同配置；再次 GET 不再泄漏其它 .env 内容。
    const reread = await request(port, 'GET', FNOS_OUTBOUND_PROXY_ROUTE)
    expect(reread.status).toBe(200)
    expect((reread.json.config as { proxyUrl: string }).proxyUrl).toBe('http://user:password@proxy.example.com:8080')
    expect(reread.body).not.toContain('sk-secret')
  })

  it('非法输入：SOCKS/非法绕过条目返回 400 与字段名，且原文件不变；响应不回显代理凭据', async () => {
    const directory = await tempDir()
    const file = join(directory, '.env')
    await writeFile(file, BASE_ENV, 'utf8')
    const { route } = register({ env: {} as NodeJS.ProcessEnv, envFile: file })
    const port = await serve(route)
    const sockCredential = 'socks5://user:verysecret@127.0.0.1:1080'
    const badUrl = await request(port, 'PUT', FNOS_OUTBOUND_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ proxyUrl: sockCredential, noProxy: [] }),
    })
    expect(badUrl.status).toBe(400)
    expect(badUrl.json.error).toBe('invalid-outbound-proxy')
    expect(badUrl.json.fields).toEqual([{ field: 'proxyUrl', code: 'invalid-proxy-url' }])
    expect(badUrl.body).not.toContain('verysecret')
    expect(badUrl.body).not.toContain('127.0.0.1:1080')

    const badNoProxy = await request(port, 'PUT', FNOS_OUTBOUND_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ proxyUrl: 'http://127.0.0.1:7890', noProxy: ['10.0.0.0/8'] }),
    })
    expect(badNoProxy.status).toBe(400)
    expect(badNoProxy.json.fields).toEqual([{ field: 'noProxy', code: 'invalid-no-proxy' }])

    const brokenJson = await request(port, 'PUT', FNOS_OUTBOUND_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: '{not json',
    })
    expect(brokenJson.status).toBe(400)
    expect(await readFile(file, 'utf8')).toBe(BASE_ENV)
  })

  it('重启后进程环境已采用保存值则 pendingRestart=false；仍为旧值则 true', async () => {
    const directory = await tempDir()
    const file = join(directory, '.env')
    await writeFile(file, BASE_ENV, 'utf8')
    const first = { DSH_HOME: directory } as NodeJS.ProcessEnv
    const running = register({ env: first, envFile: file })
    const firstPort = await serve(running.route)
    await request(firstPort, 'PUT', FNOS_OUTBOUND_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ proxyUrl: 'http://127.0.0.1:7890', noProxy: ['internal.local'] }),
    })
    const stale = await request(firstPort, 'GET', FNOS_OUTBOUND_PROXY_ROUTE)
    expect(stale.json.pendingRestart).toBe(true)

    // 模拟重启后的新进程：环境变量由上游读取 .env 后写入。
    const restarted = register({
      env: {
        DSH_HOME: directory,
        http_proxy: 'http://127.0.0.1:7890',
        https_proxy: 'http://127.0.0.1:7890',
        no_proxy: 'internal.local',
      } as NodeJS.ProcessEnv,
      envFile: file,
    })
    const restartedPort = await serve(restarted.route)
    const applied = await request(restartedPort, 'GET', FNOS_OUTBOUND_PROXY_ROUTE)
    expect(applied.json.pendingRestart).toBe(false)
    expect(applied.json.overridden).toEqual([])
  })

  it('清空代理地址保存只移除托管块并返回空配置；绕过列表一并清空', async () => {
    const directory = await tempDir()
    const file = join(directory, '.env')
    await writeFile(file, BASE_ENV, 'utf8')
    const { route } = register({ env: {} as NodeJS.ProcessEnv, envFile: file })
    const port = await serve(route)
    await request(port, 'PUT', FNOS_OUTBOUND_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ proxyUrl: 'http://127.0.0.1:7890', noProxy: ['internal.local'] }),
    })
    const cleared = await request(port, 'PUT', FNOS_OUTBOUND_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ proxyUrl: '', noProxy: ['irrelevant/entry'] }),
    })
    expect(cleared.status).toBe(200)
    expect(cleared.json).toEqual({
      available: true,
      config: { proxyUrl: '', noProxy: [] },
      overridden: [],
      pendingRestart: false,
    })
    expect(await readFile(file, 'utf8')).toBe(BASE_ENV)
  })

  it('请求体超过上限返回 413 且不写盘', async () => {
    const directory = await tempDir()
    const file = join(directory, '.env')
    await writeFile(file, BASE_ENV, 'utf8')
    const { route } = register({ env: {} as NodeJS.ProcessEnv, envFile: file })
    const port = await serve(route)
    const oversized = await request(port, 'PUT', FNOS_OUTBOUND_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ proxyUrl: `http://host:8080/${'a'.repeat(70 * 1024)}` }),
    })
    expect(oversized.status).toBe(413)
    expect(await readFile(file, 'utf8')).toBe(BASE_ENV)
  })

  it('读失败返回 500 outbound-proxy-read-failed；写失败返回 500 write-failed 且不泄漏凭据', async () => {
    const directory = await tempDir()
    // 把 .env 做成目录：读取 EISDIR；写入前的读取也失败。
    const file = join(directory, '.env')
    await mkdir(file)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { route } = register({ env: {} as NodeJS.ProcessEnv, envFile: file })
    const port = await serve(route)
    const get = await request(port, 'GET', FNOS_OUTBOUND_PROXY_ROUTE)
    expect(get.status).toBe(500)
    expect(get.json.error).toBe('outbound-proxy-read-failed')
    const put = await request(port, 'PUT', FNOS_OUTBOUND_PROXY_ROUTE, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ proxyUrl: 'http://user:topsecret@proxy.example.com:8080', noProxy: [] }),
    })
    expect(put.status).toBe(500)
    expect(put.json.error).toBe('outbound-proxy-write-failed')
    expect(put.body).not.toContain('topsecret')
    for (const call of errors.mock.calls) expect(JSON.stringify(call)).not.toContain('topsecret')
  })
})

describe('FNOS-077 real WebServer default authentication', () => {
  it('缺少登录态时 WebServer 在处理器之前 401 拒绝，放行后才允许同源 GET', async () => {
    const directory = await tempDir()
    const file = join(directory, '.env')
    await writeFile(file, BASE_ENV, 'utf8')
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
    registerOutboundProxyRoutes(root, { env: {} as NodeJS.ProcessEnv, envFile: file })
    const port = webserver.port
    if (port === undefined) throw new Error('WebServer did not bind')
    const denied = await request(port, 'GET', FNOS_OUTBOUND_PROXY_ROUTE)
    expect(denied.status).toBe(401)
    expect(denied.body).toBe('unauthorized')
    expect(policies.at(-1)).toBe('required')

    allow = true
    const allowed = await request(port, 'GET', FNOS_OUTBOUND_PROXY_ROUTE)
    expect(allowed.status).toBe(200)
    expect(allowed.json.available).toBe(true)
    expect(allowed.body).not.toContain('sk-secret')
  })
})
