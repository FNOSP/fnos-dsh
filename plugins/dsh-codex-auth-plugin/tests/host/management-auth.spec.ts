import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerCodexGlobalModelRoute } from '../../src/host/auth-routes.ts'
import { CODEX_PROVIDER } from '../../src/host/store.ts'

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

function putRequest(headers: Record<string, string>, body: string) {
  const req = Readable.from([Buffer.from(body)]) as unknown as {
    method: string
    headers: Record<string, string>
  }
  req.method = 'PUT'
  req.headers = { host: 'nas.local:5666', ...headers }
  return req
}

function setup() {
  let captured: CapturedRoute | undefined
  const saveSelection = vi.fn(async () => undefined)
  const resolveCallConfig = vi.fn(async (options: { provider: string, model: string, reasoningEffort?: string }) => options)
  const ctx = {
    effect: (factory: () => unknown) => { factory() },
    webServer: {
      register: (route: CapturedRoute) => {
        captured = route
        return () => undefined
      },
    },
  }
  registerCodexGlobalModelRoute(
    ctx as never,
    {
      currentSelection: () => ({ provider: CODEX_PROVIDER, model: 'gpt-6', reasoningEffort: 'low' }),
      saveSelection,
    } as never,
    { resolveCallConfig } as never,
  )
  if (captured === undefined) throw new Error('global model route was not registered')
  return { captured, saveSelection }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('Codex 模型偏好写接口的通道授权（TASK-103）', () => {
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
  const body = JSON.stringify({ model: 'gpt-6', reasoningEffort: 'high' })

  it('网关普通用户与缺少完整身份的 PUT 被拒绝，管理员与非网关实例所有者允许', async () => {
    vi.stubEnv('FNOS_GATEWAY_INTERNAL_TOKEN', TOKEN)
    const { captured, saveSelection } = setup()
    const invoke = async (headers: Record<string, string>) => {
      const res = response()
      let responseBody: { error?: string } = {}
      await captured.handler(putRequest(headers, body), res)
      try { responseBody = JSON.parse(String(res.body)) as { error?: string } } catch { /* 非 JSON 响应 */ }
      return { status: res.statusCode, body: responseBody }
    }

    const normal = await invoke(trust)
    expect(normal.status).toBe(403)
    expect(normal.body.error).toBe('administrator-required')
    const missing = await invoke({ 'x-fnos-gateway-trust': TOKEN, 'x-trim-isadmin': 'true' })
    expect(missing.status).toBe(403)
    expect(missing.body.error).toBe('platform-session-required')
    expect(saveSelection).not.toHaveBeenCalled()

    const allowed = await invoke(admin)
    expect(allowed.status).toBe(200)
    expect(saveSelection).toHaveBeenCalledTimes(1)

    const owner = await invoke({
      'x-trim-userid': '1000',
      'x-trim-username': 'admin',
      'x-trim-isadmin': 'true',
    })
    expect(owner.status).toBe(200)
    expect(saveSelection).toHaveBeenCalledTimes(2)
  })
})
