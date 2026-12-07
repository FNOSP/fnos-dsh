import { describe, expect, it } from 'vitest'
import { EventEmitter } from 'node:events'
import { trustedRequest } from '../../src/host/auth-routes.ts'

function request(headers: Record<string, string>, remoteAddress = '192.0.2.10') {
  const socket = Object.assign(new EventEmitter(), { remoteAddress, encrypted: false })
  return { headers, socket } as never
}

describe('Codex auth request boundary', () => {
  it('allows same-origin requests through the NAS proxy', () => {
    expect(trustedRequest(request({ host: 'nas.example.test', origin: 'https://nas.example.test', 'x-forwarded-proto': 'https' }))).toBe(true)
  })

  it('allows the local DSH reverse proxy even when it preserves the external host', () => {
    expect(trustedRequest(request({ host: 'nas.example.test' }, '127.0.0.1'))).toBe(true)
  })

  it('rejects cross-site requests', () => {
    expect(trustedRequest(request({ host: 'nas.example.test', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }, '127.0.0.1'))).toBe(false)
  })

  it('does not let a local proxy bypass a mismatched browser origin', () => {
    expect(trustedRequest(request({ host: 'nas.example.test', origin: 'https://evil.example' }, '127.0.0.1'))).toBe(false)
  })

  /**
   * fnOS 网关把 host 与 origin 一起改写成回环权威，平台反代另行注入
   * `x-forwarded-host`。判定必须按改写后的 host，否则远程访问下恒 403。
   */
  it('allows gateway-rewritten same-origin requests that still carry x-forwarded-*', () => {
    expect(trustedRequest(request({
      host: '127.0.0.1:8787',
      origin: 'http://127.0.0.1:8787',
      'x-forwarded-host': 'nas-abc123.fnos.net',
      'x-forwarded-proto': 'https',
      'sec-fetch-site': 'same-origin',
    }))).toBe(true)
  })

  it('does not let x-forwarded-* launder an external origin', () => {
    expect(trustedRequest(request({
      host: '127.0.0.1:8787',
      origin: 'https://evil.example',
      'x-forwarded-host': '127.0.0.1:8787',
      'x-forwarded-proto': 'https',
    }))).toBe(false)
  })
})
