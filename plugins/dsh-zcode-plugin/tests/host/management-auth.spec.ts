import { afterEach, describe, expect, it, vi } from 'vitest'
import { ZCODE_ROUTES } from '../../src/contracts/routes.ts'
import { registerZCodeRoutes } from '../../src/host/routes.ts'

const TOKEN = 'test-control-token'

interface CapturedRoute {
  handler: (req: unknown, res: FakeResponse) => Promise<void>
}

interface FakeResponse {
  statusCode?: number
  body?: unknown
  writeHead: (status: number, headers?: Record<string, string>) => void
  end: (value?: unknown) => void
}

function response(): FakeResponse {
  const res: FakeResponse = {
    writeHead(status) { res.statusCode = status },
    end(value) { res.body = value },
  }
  return res
}

function setup() {
  const routes = new Map<string, CapturedRoute>()
  const refresh = vi.fn(async () => undefined)
  const ctx = {
    effect: (factory: () => unknown) => { factory() },
    webServer: {
      register: (route: CapturedRoute & { path: string }) => {
        routes.set(route.path, route)
        return () => undefined
      },
    },
  }
  registerZCodeRoutes(ctx as never, {
    auth: { status: async () => ({ status: 'signed-out' }), dispose: () => undefined } as never,
    usage: { invalidate: () => undefined } as never,
    catalog: { snapshot: () => undefined } as never,
    preferences: {} as never,
    refresh,
    preferencesChanged: async () => undefined,
    routes: () => [],
  })
  const route = routes.get(ZCODE_ROUTES.catalogRefresh)
  if (route === undefined) throw new Error('catalog refresh route not registered')
  return { route, refresh }
}

function request(method: string, headers: Record<string, string> = {}) {
  return {
    method,
    headers: { host: 'nas.local:5666', ...headers },
    socket: { remoteAddress: '127.0.0.1' },
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('ZCode 管理写接口的通道授权（TASK-103）', () => {
  const trust = {
    'x-fnos-gateway-trust': TOKEN,
    'x-trim-userid': '1001',
    'x-trim-username': 'alice',
    'x-trim-isadmin': 'false',
  }
  const admin = {
    ...trust,
    'x-trim-userid': '1000',
    'x-trim-username': 'admin',
    'x-trim-isadmin': 'true',
  }

  it('目录刷新写接口在网关通道拒绝普通用户/缺少完整身份，管理员与非网关实例所有者允许', async () => {
    vi.stubEnv('FNOS_GATEWAY_INTERNAL_TOKEN', TOKEN)
    const { route, refresh } = setup()
    const invoke = async (headers: Record<string, string>) => {
      const res = response()
      await route.handler(request('POST', headers), res)
      return { status: res.statusCode, body: JSON.parse(String(res.body)) as { error?: string } }
    }
    const normal = await invoke(trust)
    expect(normal.status).toBe(403)
    expect(normal.body.error).toBe('administrator-required')
    const missing = await invoke({ 'x-fnos-gateway-trust': TOKEN, 'x-trim-isadmin': 'true' })
    expect(missing.status).toBe(403)
    expect(missing.body.error).toBe('platform-session-required')
    expect(refresh).not.toHaveBeenCalled()

    const allowed = await invoke(admin)
    expect(allowed.status).toBe(200)
    expect(refresh).toHaveBeenCalledTimes(1)
    const owner = await invoke({
      'x-trim-userid': '1000',
      'x-trim-username': 'admin',
      'x-trim-isadmin': 'true',
    })
    expect(owner.status).toBe(200)
    expect(refresh).toHaveBeenCalledTimes(2)
  })
})
