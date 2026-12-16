/**
 * 插件路由的浏览器信任判定（FNOS-069 反馈迭代）。
 *
 * 与上游 `@deepseek-ai/dsh-client-connection` 的 `isTrustedApiRequest` 同一口径，
 * 供在 DSH WebServer 上自行注册路由、并在 handler 内做最后一道同源校验的插件使用：
 *
 * 1. `sec-fetch-site: cross-site` 一律拒绝（浏览器明确标记的跨站请求）；
 * 2. 带 `Origin` 时，要求其与请求携带的 `Host` 同权威（http/https，只比较 host 与
 *    规范化后的端口，不比较 scheme——网关到 DSH 的网络跳可能是明文回环，而浏览器
 *    看到的是 HTTPS，或反向：TLS 上游时网关改写的是 `https://` 权威）；
 * 3. 不带 `Origin` 的请求：浏览器对普通 GET、图片与导航往往不携带 Origin，因此不能
 *    依赖对端地址是回环。真正的安全边界是 Host 栅栏：请求必须带有合法的 `Host`，
 *    且本插件路由只在 DSH WebServer 上对外，由宿主 `webserver/authorize` 先按
 *    监听地址、`bindHost` 与 `trustedHosts` 校验 Host。这里只拒绝缺失或无法解析的
 *    Host，避免非浏览器客户端或旧版本直连时把请求当成同源。
 *
 * 刻意不读取 `x-forwarded-host` / `x-forwarded-proto`：转发头是平台或中间人可注入的
 * 外部输入，不能作为权威来源（见 FNOS-017、FNOS-065）。
 *
 * 为什么不能再用 `localPeer(req)` 作为无 Origin 的门槛：DSH Web 允许绑定到内网网卡
 * 地址（`--host 192.168.x.x`），此时网关经该地址连接 DSH，源地址是内网 IP 而不是
 * 127.0.0.1，但请求经网关改写 Host/Origin 后与 DSH 自身 `/api` 看到的完全相同。
 * DSH 自身信任该请求，插件却因对端不是回环而 403，于是出现「配置了可信访问地址
 * 仍 403、自动反代接口没问题」的现象。
 */

import type { IncomingMessage } from 'node:http'

function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name]
  if (Array.isArray(value)) return value[0]
  return typeof value === 'string' ? value : undefined
}

/** Host 必须是可解析的权威；返回规范化后的 `host`（小写主机名 + 显式端口）。 */
function parsedAuthority(host: string): string | undefined {
  try {
    const url = new URL(`http://${host}`)
    if (url.username !== '' || url.password !== '' || url.pathname !== '/' || url.search !== '' || url.hash !== '') return undefined
    return url.host
  } catch {
    return undefined
  }
}

/**
 * 判断一次请求是否应被插件路由接受。
 * @param req - Node HTTP 请求（只需 headers）。
 * @returns true 表示可交给路由处理；false 表示应返回 403。
 */
export function isTrustedPluginRequest(req: Pick<IncomingMessage, 'headers'>): boolean {
  const fetchSite = header(req as IncomingMessage, 'sec-fetch-site')?.trim().toLowerCase()
  if (fetchSite === 'cross-site') return false
  const hostText = header(req as IncomingMessage, 'host')
  if (hostText === undefined || hostText.trim() === '') return false
  const host = parsedAuthority(hostText)
  if (host === undefined) return false
  const origin = header(req as IncomingMessage, 'origin')
  if (origin === undefined) return true
  let originUrl: URL
  try {
    originUrl = new URL(origin)
  } catch {
    return false
  }
  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false
  // 用 Origin 的协议解析 Host，让默认端口（http 的 80 / https 的 443）按同一规则归一。
  // 网关改写的 Host 不含默认端口，而浏览器 Origin 可能显式写出或无；按协议归一后只比权威。
  try {
    const normalized = new URL(`${originUrl.protocol}//${hostText}`).host
    return normalized === originUrl.host
  } catch {
    return false
  }
}
