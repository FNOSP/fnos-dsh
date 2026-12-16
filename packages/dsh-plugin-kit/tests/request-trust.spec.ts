import { describe, expect, it } from 'vitest'
import { isTrustedPluginRequest } from '../src/request-trust.ts'

function req(headers: Record<string, string>) {
  return { headers } as never
}

describe('isTrustedPluginRequest', () => {
  it('无 Origin、非回环来源但对端能看到内网监听权威：放行', () => {
    expect(isTrustedPluginRequest(req({ host: '192.168.124.181:33771' }))).toBe(true)
  })

  it('sec-fetch-site: cross-site 最先拒绝', () => {
    expect(isTrustedPluginRequest(req({ host: '192.168.124.181:33771', 'sec-fetch-site': 'cross-site' }))).toBe(false)
    expect(isTrustedPluginRequest(req({ host: '127.0.0.1:33771', origin: 'http://127.0.0.1:33771', 'sec-fetch-site': 'cross-site' }))).toBe(false)
  })

  it('外部 Origin 拒绝，即便 Host 可信', () => {
    expect(isTrustedPluginRequest(req({ host: '192.168.1.10:33771', origin: 'https://evil.example' }))).toBe(false)
    expect(isTrustedPluginRequest(req({ host: '192.168.1.10:33771', origin: 'null' }))).toBe(false)
  })

  it('同源 Origin 接受（按 Origin 协议归一默认端口）', () => {
    expect(isTrustedPluginRequest(req({ host: '127.0.0.1:33771', origin: 'http://127.0.0.1:33771' }))).toBe(true)
    expect(isTrustedPluginRequest(req({ host: 'nas.example.test', origin: 'https://nas.example.test' }))).toBe(true)
    expect(isTrustedPluginRequest(req({ host: 'nas.example.test:443', origin: 'https://nas.example.test' }))).toBe(true)
    expect(isTrustedPluginRequest(req({ host: 'nas.example.test', origin: 'https://nas.example.test:444' }))).toBe(false)
  })

  it('协议不是 http(s) 的 Origin 拒绝', () => {
    expect(isTrustedPluginRequest(req({ host: 'nas.example.test', origin: 'ws://nas.example.test' }))).toBe(false)
  })

  it('转发头不参与判定，无法洗白外部 Origin', () => {
    expect(isTrustedPluginRequest(req({
      host: '127.0.0.1:33771',
      origin: 'https://evil.example',
      'x-forwarded-host': '127.0.0.1:33771',
      'x-forwarded-proto': 'https',
    }))).toBe(false)
    expect(isTrustedPluginRequest(req({
      host: '127.0.0.1:33771',
      origin: 'http://127.0.0.1:33771',
      'x-forwarded-host': 'nas-abc123.fnos.net',
      'x-forwarded-proto': 'https',
    }))).toBe(true)
  })

  it('缺失或无法解析的 Host 拒绝', () => {
    expect(isTrustedPluginRequest(req({}))).toBe(false)
    expect(isTrustedPluginRequest(req({ host: '   ' }))).toBe(false)
    expect(isTrustedPluginRequest(req({ host: 'user@nas.example.test' }))).toBe(false)
    expect(isTrustedPluginRequest(req({ host: 'nas.example.test/path' }))).toBe(false)
  })
})
