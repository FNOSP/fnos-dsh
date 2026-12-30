import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MIDSCENE_SETTINGS_UPDATE_PATH } from '../../src/contracts/settings-rpc.ts'
import { registerMidsceneSettingsRoutes } from '../../src/host/settings-routes.ts'

const TOKEN = 'test-control-token'
const config = {
  port: 8787,
  apiKey: 'k'.repeat(32),
  family: 'glm-v',
  model: '',
  locateModel: '',
  planningModel: '',
  insightModel: '',
  requestTimeoutMs: 1000,
  logRequests: false,
}

interface CapturedRoute {
  handler: (req: unknown, res: FakeResponse) => void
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

function request(headers: Record<string, string>, body?: string) {
  const base = body === undefined
    ? { setEncoding: () => undefined, on: () => undefined }
    : Readable.from([Buffer.from(body)])
  return Object.assign(base, {
    method: 'POST',
    headers: { host: 'nas.local:5666', ...headers },
  })
}

function setup() {
  const routes = new Map<string, CapturedRoute>()
  const update = vi.fn(async () => undefined)
  const ctx = {
    effect: (factory: () => unknown) => { factory() },
    webServer: {
      register: (route: CapturedRoute & { path: string }) => {
        routes.set(route.path, route)
        return () => undefined
      },
    },
  }
  registerMidsceneSettingsRoutes(ctx as never, {
    readConfig: () => config as never,
    listModels: async () => [],
    update,
    log: () => undefined,
  })
  const route = routes.get(MIDSCENE_SETTINGS_UPDATE_PATH)
  if (route === undefined) throw new Error('midscene settings update route not registered')
  return { route, update }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('Midscene 接入设置写接口的通道授权（TASK-103）', () => {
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

  it('更新接口在网关通道拒绝普通用户/缺少完整身份，管理员与非网关实例所有者允许', async () => {
    vi.stubEnv('FNOS_GATEWAY_INTERNAL_TOKEN', TOKEN)
    const { route, update } = setup()
    const body = JSON.stringify({ action: 'regenerate' })
    const invoke = async (headers: Record<string, string>) => {
      const res = response()
      await Promise.resolve(route.handler(request(headers, body), res))
      // handler 内部是异步 IIFE，等待微任务与短计时器落定。
      await new Promise(resolve => setTimeout(resolve, 20))
      return { status: res.statusCode, body: JSON.parse(String(res.body)) as { error?: string } }
    }
    const normal = await invoke(trust)
    expect(normal.status).toBe(403)
    expect(normal.body.error).toBe('administrator-required')
    const missing = await invoke({ 'x-fnos-gateway-trust': TOKEN, 'x-trim-isadmin': 'true' })
    expect(missing.status).toBe(403)
    expect(missing.body.error).toBe('platform-session-required')
    expect(update).not.toHaveBeenCalled()

    const allowed = await invoke(admin)
    expect(allowed.status).toBe(200)
    expect(update).toHaveBeenCalledTimes(1)
    const owner = await invoke({
      'x-trim-userid': '1000',
      'x-trim-username': 'admin',
      'x-trim-isadmin': 'true',
    })
    expect(owner.status).toBe(200)
    expect(update).toHaveBeenCalledTimes(2)
  })
})
