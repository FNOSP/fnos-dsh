import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createGateway } from '../src/server/gateway-server.ts'
import { pluginManagementGuard } from '../src/server/plugin-management-guard.ts'
import type { PathAllowlistStore } from '../src/server/path-allowlist.ts'

const ADMIN = {
  'x-trim-userid': '1000',
  'x-trim-username': 'admin',
  'x-trim-isadmin': 'true',
}
const NORMAL = {
  'x-trim-userid': '1001',
  'x-trim-username': 'alice',
  'x-trim-isadmin': 'false',
}

interface FakeResponse {
  statusCode?: number
  body?: string
  setHeader: (name: string, value: string) => void
  end: (value?: string) => void
}

function response(): FakeResponse {
  const res: FakeResponse = {
    setHeader() {},
    end(value) { res.body = value },
  }
  return res
}

function guard(paths: readonly string[] = ['/dsh-connector', '/plugin-api', '/fnos-plugins']) {
  const allowlist = {
    snapshot: () => ({ paths: [...paths], auto: [] }),
  } as unknown as PathAllowlistStore
  return pluginManagementGuard({ pathAllowlist: allowlist })
}

function invoke(method: string, url: string, headers: Record<string, string> = {}) {
  const res = response()
  let passed = false
  guard()({ method, url, headers } as IncomingMessage, res as unknown as ServerResponse, () => { passed = true })
  return { status: res.statusCode, body: res.body === undefined ? undefined : JSON.parse(res.body) as { error?: string }, passed }
}

describe('网关层插件管理写接口守卫（TASK-103）', () => {
  afterEach(() => {
    // 守卫是纯函数，不修改进程环境；这里保留钩子便于未来扩展。
  })

  it('经统一网关的插件非安全方法：普通平台用户拒绝，管理员放行，缺少身份拒绝', () => {
    for (const [url, adminAllowed] of [
      ['/plugins/dsh-fnos/web-config', true],
      ['/plugins/dsh-fnos/web-actions/restart', true],
      ['/plugins/dsh-fnos/dependency-repair/run', true],
      ['/dsh-connector/install', true],
      ['/plugin-api/items', true],
      ['/plugins/dsh-codex-auth/auth/login', true],
      ['/plugins/dsh-opencode/auth/login', true],
      ['/plugins/dsh-zcode/auth/login', true],
      ['/plugins/dsh-midscene-plugin/settings/update', true],
    ] as const) {
      const normal = invoke('POST', url, NORMAL)
      expect(normal.status, url).toBe(403)
      expect(normal.body?.error, url).toBe('administrator-required')
      expect(normal.passed, url).toBe(false)

      const anonymous = invoke('POST', url)
      expect(anonymous.status, url).toBe(403)
      expect(anonymous.body?.error, url).toBe('platform-session-required')
      expect(anonymous.passed, url).toBe(false)

      const admin = invoke('POST', url, ADMIN)
      expect(admin.passed, url).toBe(adminAllowed)
    }
  })

  it('安全方法与核心 DSH API 不受守卫影响；前缀边界不误伤其他路径', () => {
    for (const headers of [NORMAL, {}]) {
      expect(invoke('GET', '/plugins/dsh-fnos/web-config', headers).passed).toBe(true)
      expect(invoke('HEAD', '/plugins/dsh-fnos/web-config', headers).passed).toBe(true)
      expect(invoke('OPTIONS', '/plugins/dsh-fnos/web-config', headers).passed).toBe(true)
      expect(invoke('POST', '/api/session/create', headers).passed).toBe(true)
      expect(invoke('POST', '/dsh-connector-evil/install', headers).passed).toBe(true)
    }
  })

  it('不设只读 POST 例外：原白名单路径的 POST 对普通平台用户同样拒绝，管理员放行，GET 仍可读', () => {
    const formerAllowlist = [
      '/plugins/dsh-fnos/paths/convert',
      '/plugins/dsh-fnos/paths/open/validate',
      '/plugins/dsh-fnos/authorized-directories/entries',
      '/plugins/dsh-fnos/authorized-directories/read-file',
      '/plugins/dsh-fnos/dependency-repair/diagnose',
      '/plugins/dsh-fnos/account/login-state',
      '/fnos-plugins/present/resolve',
      '/dsh-connector/translate',
      '/dsh-connector/connector/mcp-oauth/status',
      '/dsh-connector/refresh',
    ]
    for (const path of formerAllowlist) {
      const normal = invoke('POST', path, NORMAL)
      expect(normal.passed, path).toBe(false)
      expect(normal.status, path).toBe(403)
      expect(normal.body?.error, path).toBe('administrator-required')
      const admin = invoke('POST', path, ADMIN)
      expect(admin.passed, path).toBe(true)
      // 安全方法仍放行（例如各读取接口的 GET 版本或预检请求）。
      expect(invoke('GET', path, NORMAL).passed, path).toBe(true)
    }
  })
})

interface UpstreamRequest { method?: string, url?: string }

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()?.()
})

async function listen(server: Server): Promise<number> {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('server did not bind')
  return address.port
}

describe('网关代理链路中的统一守卫', () => {
  it('普通平台用户 POST /plugins/... 在网关层被拦截，管理员与只读 POST 到达上游', async () => {
    const upstreamRequests: UpstreamRequest[] = []
    const upstream = createServer((req, res) => {
      upstreamRequests.push({ method: req.method, url: req.url })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"ok":true}')
    })
    const upstreamPort = await listen(upstream)
    cleanups.push(async () => new Promise<void>(resolve => upstream.close(() => resolve())))

    const directory = await mkdtemp(join(tmpdir(), 'fnos-gateway-guard-'))
    cleanups.push(async () => rm(directory, { recursive: true, force: true }))
    const socketPath = join(directory, 'gateway.sock')
    const gateway = createGateway({
      socketPath,
      gatewayPrefix: '/app/fn-deepseek-harness',
      upstreamHost: '127.0.0.1',
      upstreamPort,
    })
    await once(gateway.server, 'listening')
    cleanups.push(async () => gateway.close())

    const send = (method: string, path: string, headers: Record<string, string> = {}) => new Promise<number | undefined>((resolve, reject) => {
      const req = httpRequest({ socketPath, method, path, headers: { host: 'nas.local:5666', ...headers } }, response => {
        response.resume()
        response.on('end', () => resolve(response.statusCode))
      })
      req.on('error', reject)
      req.end()
    })
    const prefix = '/app/fn-deepseek-harness'

    expect(await send('POST', `${prefix}/plugins/dsh-fnos/web-config`, NORMAL)).toBe(403)
    expect(upstreamRequests).toHaveLength(0)
    expect(await send('POST', `${prefix}/plugins/dsh-fnos/web-config`, ADMIN)).toBe(200)
    expect(upstreamRequests.at(-1)).toEqual({ method: 'POST', url: '/plugins/dsh-fnos/web-config' })
    expect(await send('POST', `${prefix}/plugins/dsh-fnos/paths/convert`, NORMAL)).toBe(403)
    expect(upstreamRequests.at(-1)).toEqual({ method: 'POST', url: '/plugins/dsh-fnos/web-config' })
    expect(await send('POST', `${prefix}/plugins/dsh-fnos/paths/convert`, ADMIN)).toBe(200)
    expect(upstreamRequests.at(-1)).toEqual({ method: 'POST', url: '/plugins/dsh-fnos/paths/convert' })
    expect(await send('GET', `${prefix}/plugins/dsh-fnos/web-config`, NORMAL)).toBe(200)
    expect(await send('POST', `${prefix}/api/session/create`, NORMAL)).toBe(200)
  })
})
