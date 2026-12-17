import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchSessionLogZip } from '../../src/host/authorized-directories.ts'

/**
 * 「导出到 NAS」的上游取数。
 *
 * 这里守的是一条具体的回归：早期实现走 `ctx.get('apiProxy').downloads.sessionLog()`，
 * 但全仓与上游 DSH 都没有任何插件提供 `apiProxy`，取值恒为 `undefined`，于是
 * 每次导出都必然 503。修法是回源请求 DSH 自己注册的 `/api/session.export`。
 *
 * 因此断言三件事：请求确实打到那条 route（而不是某个注入服务），地址是本机
 * loopback（绑定 0.0.0.0 时不能真的往 0.0.0.0 发请求），并且当前浏览器的
 * `dsh-auth-*` Cookie 被转发给 DSH browser-session 认证。
 */

interface FetchCall {
  url: string
  init: RequestInit | undefined
}

function context(host: string, port: number, protocol?: 'http:' | 'https:'): { webServer: { host: string, port: number, protocol?: 'http:' | 'https:' } } {
  return { webServer: protocol === undefined ? { host, port } : { host, port, protocol } }
}

function stubFetch(response: Response): FetchCall[] {
  const calls: FetchCall[] = []
  vi.stubGlobal('fetch', ((url: URL | string, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    return Promise.resolve(response)
  }) as typeof fetch)
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('「导出到 NAS」的上游取数', () => {
  it('请求 DSH 自己的 /api/session.export 而不是注入服务', async () => {
    const calls = stubFetch(new Response('zip', { status: 200 }))
    await fetchSessionLogZip(context('127.0.0.1', 3080) as never, 'session-1', new AbortController().signal, 'dsh-auth-test=session-cookie')

    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toContain('/api/session.export')
    expect(calls[0]!.url).toContain('sessionId=session-1')
    expect(calls[0]!.url).toContain('includeDescendants=true')
    expect(calls[0]!.init?.headers).toEqual({ cookie: 'dsh-auth-test=session-cookie' })
  })

  it('绑定 0.0.0.0 时回落到 loopback', async () => {
    const calls = stubFetch(new Response('zip', { status: 200 }))
    await fetchSessionLogZip(context('0.0.0.0', 3080) as never, 'session-1', new AbortController().signal, undefined)

    expect(calls[0]!.url).toContain('127.0.0.1:3080')
    expect(calls[0]!.url).not.toContain('0.0.0.0')
  })

  it('用实际监听端口，而不是猜一个固定值', async () => {
    const calls = stubFetch(new Response('zip', { status: 200 }))
    // 端口 0 表示由系统分配，webServer.port 拿到的才是真实值。
    await fetchSessionLogZip(context('127.0.0.1', 51999) as never, 'session-2', new AbortController().signal, undefined)

    expect(calls[0]!.url).toContain('127.0.0.1:51999')
  })

  it('把中止信号透传给上游，客户端断开时一并取消', async () => {
    const calls = stubFetch(new Response('zip', { status: 200 }))
    const controller = new AbortController()
    await fetchSessionLogZip(context('127.0.0.1', 3080) as never, 'session-1', controller.signal, undefined)

    expect(calls[0]!.init?.signal).toBe(controller.signal)
  })

  it('上游非 2xx 时原样返回，由调用方决定对外状态码', async () => {
    stubFetch(new Response('session not found', { status: 404 }))
    const response = await fetchSessionLogZip(context('127.0.0.1', 3080) as never, 'missing', new AbortController().signal, undefined)

    // 不能吞掉 404：会话不存在与导出失败要能区分开。
    expect(response.ok).toBe(false)
    expect(response.status).toBe(404)
  })
})

describe('FNOS-071 非回环监听与 TLS 下的上游取数', () => {
  it('监听内网 IP 时直接连接实际监听地址（不能连不存在的 127.0.0.1）', async () => {
    const calls = stubFetch(new Response('zip', { status: 200 }))
    await fetchSessionLogZip(context('192.168.124.181', 38903) as never, 'session-1', new AbortController().signal, 'dsh-auth-x=1')
    expect(calls[0]!.url).toContain('http://192.168.124.181:38903/api/session.export')
    expect(calls[0]!.url).not.toContain('127.0.0.1')
    expect(calls[0]!.init?.headers).toEqual({ cookie: 'dsh-auth-x=1' })
  })

  it('IPv6 监听地址按 URL 方括号形式连接', async () => {
    const calls = stubFetch(new Response('zip', { status: 200 }))
    await fetchSessionLogZip(context('fd00::1', 38903) as never, 'session-1', new AbortController().signal, undefined)
    expect(calls[0]!.url).toContain('http://[fd00::1]:38903/api/session.export')
  })

  it('TLS 监听时走 HTTPS 并接受自签证书', async () => {
    const { createServer } = await import('node:https')
    const { readFile } = await import('node:fs/promises')
    const cert = await readFile(new URL('../../../../packages/fnos-gateway/tests/fixtures/tls/server-cert.pem', import.meta.url))
    const key = await readFile(new URL('../../../../packages/fnos-gateway/tests/fixtures/tls/server-key.pem', import.meta.url))
    const seen: Array<{ host: string | undefined, url: string | undefined, cookie: string | undefined }> = []
    const server = createServer({ cert, key }, (req, res) => {
      seen.push({ host: req.headers.host, url: req.url, cookie: req.headers.cookie })
      if (req.url?.includes('missing')) { res.writeHead(404).end('session not found'); return }
      res.writeHead(200, { 'content-type': 'application/zip' }).end(Buffer.from('PKzip'))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no port')
    // 不拦截 fetch：本用例实际走 node:https 连接自签服务。
    const originalFetch = globalThis.fetch
    let fetchCalled = false
    vi.stubGlobal('fetch', (...args: unknown[]) => { fetchCalled = true; return (originalFetch as (...a: unknown[]) => unknown)(...args) })
    try {
      const response = await fetchSessionLogZip(context('127.0.0.1', address.port, 'https:') as never, 'session-2', new AbortController().signal, 'dsh-auth-x=1')
      expect(response.status).toBe(200)
      expect(await response.text()).toBe('PKzip')
      expect(fetchCalled).toBe(false)
      expect(seen[0]!.url).toContain('/api/session.export')
      expect(seen[0]!.host).toBe(`127.0.0.1:${String(address.port)}`)
      expect(seen[0]!.cookie).toBe('dsh-auth-x=1')
      const missing = await fetchSessionLogZip(context('127.0.0.1', address.port, 'https:') as never, 'missing', new AbortController().signal, undefined)
      expect(missing.status).toBe(404)
    } finally {
      vi.unstubAllGlobals()
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  })
})
