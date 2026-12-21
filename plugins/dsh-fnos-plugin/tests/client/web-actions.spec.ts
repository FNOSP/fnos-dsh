import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  FNOS_WEB_RESTART_ROUTE,
  type FnosWebRestartResponse,
} from '../../src/contracts/web-actions-contract.ts'
import { getFnosWebActions, restartFnosWeb } from '../../src/client/services/web-actions.ts'

/**
 * FNOS-076 浏览器端应用级动作：
 * - 刷新与重启不再按网关环境裁剪，所有 DSH Web 页面都可用；
 * - 重启 POST 到受登录态保护的宿主同源路由（不直打网关控制地址），随后轮询
 *   `runtime/info` 直到看到新 PID 才 reload；
 * - 超时、拒绝、网络抖动都有确定结果，不无限轮询、不盲 reload。
 */
const INFO_ROUTE = '/plugins/dsh-fnos/runtime/info'

function accepted(pid: number, action: FnosWebRestartResponse['action'] = 'gateway-restart'): Response {
  return Response.json({ ok: true, accepted: true, pid, action } satisfies FnosWebRestartResponse, { status: 202 })
}

function fastClock() {
  let clock = 0
  return {
    sleep: vi.fn(async (ms: number) => { clock += ms }),
    now: vi.fn(() => clock),
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('FNOS-076 全环境刷新与重启', () => {
  it('刷新与重启在非网关与网关环境都可用，刷新直接重载当前页面', () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { reload })

    const nonGateway = getFnosWebActions()
    expect(typeof nonGateway.refresh).toBe('function')
    expect(typeof nonGateway.restart).toBe('function')
    nonGateway.refresh()
    expect(reload).toHaveBeenCalledTimes(1)

    vi.stubGlobal('document', {
      querySelector: (selector: string) => selector === 'base'
        ? { href: 'http://nas.local:5666/app/fn-deepseek-harness/' }
        : null,
    })
    const gateway = getFnosWebActions()
    expect(typeof gateway.refresh).toBe('function')
    expect(typeof gateway.restart).toBe('function')
    gateway.refresh()
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('重启 POST 带同源凭据与 JSON Accept，不带任何管理员标记；轮询到新 PID 后才 reload', async () => {
    const reload = vi.fn()
    const polls = [1001, 1001, 1002]
    const fetch = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
      const url = String(input)
      if (url === INFO_ROUTE) {
        const pid = polls.shift()
        if (pid === undefined) throw new Error('unexpected extra poll')
        return Response.json({ pid })
      }
      if (url === FNOS_WEB_RESTART_ROUTE) return accepted(1001)
      throw new Error(`unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetch)
    const clock = fastClock()

    await restartFnosWeb({
      pollIntervalMs: 7,
      timeoutMs: 1000,
      requestTimeoutMs: 100,
      sleep: clock.sleep,
      now: clock.now,
      reload,
    })

    const submitCall = fetch.mock.calls.find(([url]) => String(url) === FNOS_WEB_RESTART_ROUTE)
    expect(submitCall?.[1]).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { accept: 'application/json', 'x-requested-with': 'fetch' },
    })
    expect(submitCall?.[1]?.headers).not.toHaveProperty('x-trim-isadmin')
    expect(submitCall?.[1]?.body).toBeUndefined()
    // 预取当前 PID → POST → 轮询到同 PID 继续 → 轮询到新 PID 结束。
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
      INFO_ROUTE,
      FNOS_WEB_RESTART_ROUTE,
      INFO_ROUTE,
      INFO_ROUTE,
    ])
    expect(clock.sleep).toHaveBeenCalledTimes(2)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('预取失败时仍提交，并用响应里的 PID 作为旧 PID 继续轮询', async () => {
    const reload = vi.fn()
    const fetch = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
      const url = String(input)
      if (url === INFO_ROUTE) return Response.json({ pid: 7777 })
      if (url === FNOS_WEB_RESTART_ROUTE) return accepted(4242, 'local-spawn')
      throw new Error(`unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetch)
    const clock = fastClock()
    // 第一次 runtime/info 走注入的失败预取；之后走默认轮询实现。
    let first = true
    await restartFnosWeb({
      pollIntervalMs: 5,
      timeoutMs: 1000,
      requestTimeoutMs: 50,
      fetchInfo: async () => {
        if (first) { first = false; throw new TypeError('network down') }
        return { pid: 7777 }
      },
      submit: async () => {
        const response = await fetch(FNOS_WEB_RESTART_ROUTE)
        return response
      },
      sleep: clock.sleep,
      now: clock.now,
      reload,
    })
    expect(clock.sleep).toHaveBeenCalledTimes(1)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('非 2xx 优先抛出响应里的 message，其次 error，再退到状态码', async () => {
    const base = { pollIntervalMs: 1, timeoutMs: 100, requestTimeoutMs: 50, fetchInfo: async () => ({ pid: 1 }), sleep: fastClock().sleep, now: () => 0 }
    await expect(restartFnosWeb({
      ...base,
      submit: async () => Response.json({ error: 'web-restart-unsupported', message: '当前运行环境没有可用的 DSH Web 重启机制' }, { status: 409 }),
    })).rejects.toThrow('当前运行环境没有可用的 DSH Web 重启机制')
    await expect(restartFnosWeb({
      ...base,
      submit: async () => Response.json({ error: 'web-restart-unavailable' }, { status: 503 }),
    })).rejects.toThrow('web-restart-unavailable')
    await expect(restartFnosWeb({
      ...base,
      submit: async () => new Response('bad gate', { status: 502 }),
    })).rejects.toThrow('web-restart HTTP 502')
  })

  it('提交成功却无法确认旧 PID 时立即报错，不开始无意义轮询', async () => {
    const sleep = vi.fn(async () => undefined)
    await expect(restartFnosWeb({
      pollIntervalMs: 1,
      timeoutMs: 1000,
      requestTimeoutMs: 50,
      fetchInfo: async () => { throw new Error('runtime/info down') },
      submit: async () => new Response(null, { status: 202 }),
      sleep,
      now: () => 0,
    })).rejects.toThrow('web-restart: unable to determine current pid')
    expect(sleep).not.toHaveBeenCalled()
  })

  it('过渡期网络错误与同 PID 继续轮询，新实例上线后只 reload 一次', async () => {
    const reload = vi.fn()
    const fetchInfo = vi.fn()
      .mockResolvedValueOnce({ pid: 100 })
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce({ pid: 100 })
      .mockResolvedValueOnce({ pid: 200 })
    const clock = fastClock()
    await restartFnosWeb({
      pollIntervalMs: 3,
      timeoutMs: 1000,
      requestTimeoutMs: 50,
      fetchInfo,
      submit: async () => accepted(100),
      sleep: clock.sleep,
      now: clock.now,
      reload,
    })
    expect(fetchInfo).toHaveBeenCalledTimes(4)
    expect(clock.sleep).toHaveBeenCalledTimes(3)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('超时抛出可读原因并带上最后一次轮询错误，不 reload', async () => {
    const reload = vi.fn()
    const clock = fastClock()
    await expect(restartFnosWeb({
      pollIntervalMs: 5,
      timeoutMs: 15,
      requestTimeoutMs: 50,
      fetchInfo: async () => { throw new Error('still restarting') },
      submit: async () => accepted(100),
      sleep: clock.sleep,
      now: clock.now,
      reload,
    })).rejects.toThrow('new instance did not become ready within 15ms (still restarting)')
    expect(reload).not.toHaveBeenCalled()
    expect(clock.sleep).toHaveBeenCalledTimes(3)
  })

  it('提交请求超时抛错，不轮询、不 reload', async () => {
    const reload = vi.fn()
    const sleep = vi.fn(async () => undefined)
    await expect(restartFnosWeb({
      pollIntervalMs: 1,
      timeoutMs: 100,
      requestTimeoutMs: 10,
      fetchInfo: async () => ({ pid: 100 }),
      submit: () => new Promise<Response>(() => undefined),
      sleep,
      now: () => 0,
      reload,
    })).rejects.toThrow('web-restart: timeout')
    expect(sleep).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })
})
