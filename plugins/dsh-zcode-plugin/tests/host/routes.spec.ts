import { describe, expect, it } from 'vitest'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { trustedRequest } from '../../src/host/routes.ts'

function request(overrides: {
  headers?: Record<string, string | undefined>
  remoteAddress?: string | undefined
} = {}): IncomingMessage {
  const headers: Record<string, string | undefined> = { host: '127.0.0.1:8080', ...overrides.headers }
  return {
    headers,
    socket: { remoteAddress: overrides.remoteAddress ?? '127.0.0.1', encrypted: false },
  } as unknown as IncomingMessage
}

void ({} as ServerResponse)

describe('同源信任边界', () => {
  it('跨站请求一律拒绝', () => {
    expect(trustedRequest(request({ headers: { 'sec-fetch-site': 'cross-site' } }))).toBe(false)
  })

  it('同源 Origin 放行', () => {
    expect(trustedRequest(request({
      headers: { origin: 'http://127.0.0.1:8080', 'sec-fetch-site': 'same-origin' },
    }))).toBe(true)
  })

  it('不同 Origin 拒绝', () => {
    expect(trustedRequest(request({ headers: { origin: 'https://evil.example' } }))).toBe(false)
  })

  /**
   * fnOS 网关把 `host` 与 `origin` 一起改写成回环权威，平台反代另行注入的
   * `x-forwarded-host` 仍指向公网域名。判定必须以改写后的 `host` 为准，
   * 否则经远程域名访问时每个写请求都 403。
   */
  it('经网关代理时按改写后的 host 判定同源，忽略 x-forwarded-*', () => {
    expect(trustedRequest(request({
      headers: {
        'x-forwarded-host': 'dsm.example.com',
        'x-forwarded-proto': 'https',
        origin: 'http://127.0.0.1:8080',
      },
    }))).toBe(true)
  })

  it('转发头不能把外部 Origin 洗成同源', () => {
    expect(trustedRequest(request({
      headers: {
        'x-forwarded-host': '127.0.0.1:8080',
        origin: 'https://evil.example',
      },
    }))).toBe(false)
  })

  it('直接以公网域名访问（host 未被改写）时同源仍放行', () => {
    expect(trustedRequest(request({
      headers: { host: 'dsm.example.com', origin: 'https://dsm.example.com' },
      remoteAddress: '10.0.0.5',
    }))).toBe(true)
  })

  it('没有 Origin 时以 Host 栅栏为准：内网监听下网关的非回环源地址也放行', () => {
    expect(trustedRequest(request())).toBe(true)
    expect(trustedRequest(request({ remoteAddress: '::1' }))).toBe(true)
    expect(trustedRequest(request({
      headers: { host: '192.168.124.181:33771' },
      remoteAddress: '192.168.0.19',
    }))).toBe(true)
    expect(trustedRequest({ headers: {}, socket: { remoteAddress: '10.0.0.5' } } as unknown as IncomingMessage)).toBe(false)
  })
})
