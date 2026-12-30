import type { ClientRequest, IncomingMessage } from 'node:http'
import { describe, expect, it, vi } from 'vitest'
import { applyProxyRequestHeaders } from '../src/middleware/request-headers.ts'

describe('proxy request headers', () => {
  it('normalizes browser trust headers for the loopback hop', () => {
    const setHeader = vi.fn()
    const removeHeader = vi.fn()
    const proxyRequest = { setHeader, removeHeader } as unknown as ClientRequest
    const request = {
      headers: {
        host: '192.0.2.119:5666',
        origin: 'http://192.0.2.119:5666',
        'sec-fetch-site': 'same-origin',
        cookie: 'dsh-session=test',
      },
    } as IncomingMessage

    applyProxyRequestHeaders(proxyRequest, request, { host: '127.0.0.1', port: 3080 })

    expect(removeHeader).toHaveBeenCalledWith('origin')
    expect(removeHeader).toHaveBeenCalledWith('sec-fetch-site')
    expect(setHeader).toHaveBeenCalledWith('host', '127.0.0.1:3080')
    expect(setHeader).toHaveBeenCalledWith('cookie', 'dsh-session=test')
    expect(setHeader).toHaveBeenCalledWith('origin', 'http://127.0.0.1:3080')
    expect(setHeader).toHaveBeenCalledWith('sec-fetch-site', 'same-origin')
  })

  it('keeps cross-site markers so the DSH trust fence can reject them', () => {
    const setHeader = vi.fn()
    const removeHeader = vi.fn()
    const proxyRequest = { setHeader, removeHeader } as unknown as ClientRequest
    const request = { headers: { host: '192.0.2.119:5666', origin: 'http://evil.example', 'sec-fetch-site': 'cross-site' } } as IncomingMessage

    applyProxyRequestHeaders(proxyRequest, request, { host: '127.0.0.1', port: 3080 })

    expect(setHeader).toHaveBeenCalledWith('origin', 'http://127.0.0.1:3080')
    expect(setHeader).toHaveBeenCalledWith('sec-fetch-site', 'cross-site')
  })
})

describe('proxy trust header (TASK-101)', () => {
  it('strips a client-supplied trust header and stamps the gateway internal token', () => {
    const setHeader = vi.fn()
    const removeHeader = vi.fn()
    const proxyRequest = { setHeader, removeHeader } as unknown as ClientRequest
    const request = {
      headers: {
        host: '192.0.2.119:5666',
        'x-fnos-gateway-trust': 'forged-by-client',
        'x-fnos-control-token': 'forged-by-client',
        'x-trim-userid': '1000',
        'x-trim-username': 'admin',
        'x-trim-isadmin': 'true',
      },
    } as IncomingMessage

    applyProxyRequestHeaders(proxyRequest, request, { host: '127.0.0.1', port: 3080, internalToken: 'gateway-token' })

    expect(removeHeader).toHaveBeenCalledWith('x-fnos-gateway-trust')
    expect(removeHeader).toHaveBeenCalledWith('x-fnos-control-token')
    expect(setHeader).toHaveBeenCalledWith('x-fnos-gateway-trust', 'gateway-token')
    expect(setHeader).not.toHaveBeenCalledWith('x-fnos-gateway-trust', 'forged-by-client')
    expect(setHeader).not.toHaveBeenCalledWith('x-fnos-control-token', expect.anything())
    // 平台身份头原样转发给 DSH Web，由插件结合信任标记验证。
    expect(setHeader).toHaveBeenCalledWith('x-trim-userid', '1000')
    expect(setHeader).toHaveBeenCalledWith('x-trim-username', 'admin')
    expect(setHeader).toHaveBeenCalledWith('x-trim-isadmin', 'true')
  })

  it('removes the trust header entirely when the gateway has no internal token', () => {
    const setHeader = vi.fn()
    const removeHeader = vi.fn()
    const proxyRequest = { setHeader, removeHeader } as unknown as ClientRequest
    const request = { headers: { host: '192.0.2.119:5666', 'x-fnos-gateway-trust': 'forged-by-client' } } as IncomingMessage

    applyProxyRequestHeaders(proxyRequest, request, { host: '127.0.0.1', port: 3080 })

    expect(removeHeader).toHaveBeenCalledWith('x-fnos-gateway-trust')
    expect(setHeader).not.toHaveBeenCalledWith('x-fnos-gateway-trust', expect.anything())
  })
})
