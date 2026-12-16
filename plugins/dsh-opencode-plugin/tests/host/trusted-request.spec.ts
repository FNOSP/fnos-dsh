import { describe, expect, it } from 'vitest'
import { trustedRequest } from '../../src/host/routes.ts'

/**
 * 同源判定：经 fnOS 网关远程访问时，网关把 `host` 与 `origin` 一起改写成回环权威，
 * 同时平台反代会注入 `x-forwarded-host` 指向公网域名。
 *
 * 缺陷形态（与 FNOS-017 同形）：判定拿 `x-forwarded-host` 与已被改写的 `origin`
 * 比较，两者来源不同、永远不等，于是所有写操作（退出登录、登录、刷新目录）都
 * 403 `remote-web-origin-not-trusted`，界面显示「当前浏览器来源未被 DSH Web 服务信任」。
 */

/** 构造请求桩：只有 `headers` 与 `socket.remoteAddress` 参与判定。 */
function request(headers: Record<string, string>, remoteAddress = '127.0.0.1') {
  return { headers, socket: { remoteAddress } } as unknown as Parameters<typeof trustedRequest>[0]
}

/** 网关改写后的常态：host 与 origin 都是回环权威。 */
const loopbackAuthority = '127.0.0.1:8787'
const loopbackOrigin = `http://${loopbackAuthority}`

describe('插件路由同源判定', () => {
  it('放行网关改写后的同源请求', () => {
    expect(trustedRequest(request({
      host: loopbackAuthority,
      origin: loopbackOrigin,
      'sec-fetch-site': 'same-origin',
    }))).toBe(true)
  })

  /** 缺陷复现：远程域名访问时平台反代注入 `x-forwarded-host`。 */
  it('放行带转发头但 origin 已被网关改写的同源请求', () => {
    expect(trustedRequest(request({
      host: loopbackAuthority,
      origin: loopbackOrigin,
      'sec-fetch-site': 'same-origin',
      'x-forwarded-host': 'nas-abc123.fnos.net',
      'x-forwarded-proto': 'https',
    }))).toBe(true)
  })

  it('转发头是逗号列表时同样放行', () => {
    expect(trustedRequest(request({
      host: loopbackAuthority,
      origin: loopbackOrigin,
      'sec-fetch-site': 'same-origin',
      'x-forwarded-host': 'cdn.example, nas-abc123.fnos.net',
      'x-forwarded-proto': 'https, http',
    }))).toBe(true)
  })

  it('拒绝外部 Origin', () => {
    expect(trustedRequest(request({
      host: loopbackAuthority,
      origin: 'https://evil.example',
      'sec-fetch-site': 'same-origin',
    }))).toBe(false)
  })

  it('拒绝 cross-site，即使 Origin 看似同源', () => {
    expect(trustedRequest(request({
      host: loopbackAuthority,
      origin: loopbackOrigin,
      'sec-fetch-site': 'cross-site',
    }))).toBe(false)
  })

  it('非回环对端、无 Origin、Host 可信时放行（内网监听下网关的源地址不是回环）', () => {
    expect(trustedRequest(request({
      host: '192.168.124.181:33771',
      'sec-fetch-site': 'same-origin',
    }, '192.168.0.19'))).toBe(true)
  })

  it('回环直连且无 Origin 时放行', () => {
    expect(trustedRequest(request({ host: '127.0.0.1:8787' }))).toBe(true)
  })

  /** 对外是 https、到 DSH 这一跳是明文回环：只比权威，不比 scheme。 */
  it('https 公网域名直连（host 未被改写）时同源放行', () => {
    expect(trustedRequest(request({
      host: 'dsh.example.com',
      origin: 'https://dsh.example.com',
    }, '10.0.0.5'))).toBe(true)
  })

  /** 转发头不能把外部 Origin 洗成同源。 */
  it('转发头不能把外部 Origin 洗成同源', () => {
    expect(trustedRequest(request({
      host: loopbackAuthority,
      origin: 'https://evil.example',
      'x-forwarded-host': loopbackAuthority,
      'x-forwarded-proto': 'https',
    }))).toBe(false)
  })
})
