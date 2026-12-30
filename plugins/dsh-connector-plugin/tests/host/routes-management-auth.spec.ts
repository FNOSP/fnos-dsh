import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerConnectorRoutes } from '../../src/host/routes.ts'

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

function request(method: string, url: string, headers: Record<string, string> = {}) {
  return {
    method,
    url,
    headers: { host: 'nas.local:5666', ...headers },
    async *[Symbol.asyncIterator]() { /* 管理拒绝路径不需要请求体。 */ },
  }
}

function setup() {
  let captured: CapturedRoute | undefined
  const unbind = vi.fn(async () => undefined)
  const hub = {
    store: { snapshot: () => ({ bindings: [{ targetName: 'ghost' }] }), unbind },
    listMembers: () => [],
  }
  const ctx = {
    webServer: {
      register: (route: CapturedRoute) => {
        captured = route
        return () => undefined
      },
    },
  }
  const dispose = registerConnectorRoutes(ctx as never, hub as never, {} as never, {} as never)
  dispose()
  if (captured === undefined) throw new Error('connector route was not registered')
  const invoke = async (method: string, url: string, headers: Record<string, string> = {}) => {
    const res = response()
    await captured!.handler(request(method, url, headers), res)
    let body: { ok?: boolean, error?: { code?: string } } = {}
    try { body = JSON.parse(String(res.body)) as { ok?: boolean, error?: { code?: string } } } catch { /* 非 JSON 响应 */ }
    return { status: res.statusCode, body }
  }
  return { invoke, unbind }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('连接器管理写接口的通道授权（TASK-103）', () => {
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

  it('网关普通用户与缺少完整身份的写请求被拒绝，管理员与非网关实例所有者允许', async () => {
    vi.stubEnv('FNOS_GATEWAY_INTERNAL_TOKEN', TOKEN)
    const { invoke, unbind } = setup()
    const url = '/dsh-connector/bindings/prune'

    const normal = await invoke('POST', url, trust)
    expect(normal.status).toBe(403)
    expect(normal.body.error?.code).toBe('administrator-required')

    const missing = await invoke('POST', url, { 'x-fnos-gateway-trust': TOKEN, 'x-trim-isadmin': 'true' })
    expect(missing.status).toBe(403)
    expect(missing.body.error?.code).toBe('platform-session-required')
    expect(unbind).not.toHaveBeenCalled()

    const allowed = await invoke('POST', url, admin)
    expect(allowed.status).toBe(200)
    expect(allowed.body.ok).toBe(true)

    // 反向代理/直连 DSH Web：无有效网关信任标记，伪造管理员头不产生平台管理员身份，
    // 但以 DSH 登录态作为实例所有者可执行管理操作。
    const owner = await invoke('POST', url, {
      'x-trim-userid': '1000',
      'x-trim-username': 'admin',
      'x-trim-isadmin': 'true',
    })
    expect(owner.status).toBe(200)
    expect(unbind).toHaveBeenCalledTimes(2)
  })

  it('只读接口在网关通道对普通用户开放', async () => {
    vi.stubEnv('FNOS_GATEWAY_INTERNAL_TOKEN', TOKEN)
    const { invoke } = setup()
    const read = await invoke('GET', '/dsh-connector/members', trust)
    expect(read.status).toBe(200)
    expect(read.body.ok).toBe(true)
  })
})
