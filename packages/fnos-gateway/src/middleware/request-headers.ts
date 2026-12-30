import type { ClientRequest, IncomingMessage } from 'node:http'
import { HOP_BY_HOP_HEADERS } from '../constants/index.js'
import { formatHostPort } from '../config/dsh-web-config.ts'
import { GATEWAY_CONTROL_TOKEN_HEADER, GATEWAY_TRUST_HEADER } from '../server/platform-identity.js'

const LOOPBACK_ORIGIN_SCHEMES = new Set(['http:', 'https:'])

export interface LoopbackContext {
  host: string
  port: number
  /** 网关到上游这一跳的协议；TLS 上游时为 https（FNOS-070）。缺省 http。 */
  scheme?: 'http' | 'https'
  /** 与 DSH Web 插件共享的内部信任令牌；写入身份信任标记（TASK-101）。 */
  internalToken?: string
}

export function applyLoopbackHeaders(headers: Record<string, string | string[] | undefined>, ctx: LoopbackContext): Record<string, string | string[] | undefined> {
  // IPv6 监听地址必须写成 `[addr]:port`，否则 Host/Origin 不合法（FNOS-069 支持内网 IPv6）。
  headers.host = formatHostPort(ctx.host, ctx.port)
  // DSH and plugin routes see the loopback authority on the second hop. Keep
  // the browser's same-site marker, but translate a normal Origin to the same
  // authority so strict same-origin plugin endpoints remain valid. Opaque or
  // malformed origins are intentionally retained and rejected by DSH.
  const origin = headers.origin
  if (typeof origin === 'string') {
    try {
      const parsed = new URL(origin)
      if (LOOPBACK_ORIGIN_SCHEMES.has(parsed.protocol)) headers.origin = `${ctx.scheme === 'https' ? 'https' : 'http'}://${headers.host}`
    } catch {}
  }
  return headers
}

export function copyRequestHeaders(req: IncomingMessage, ctx: LoopbackContext): Record<string, string | string[] | undefined> {
  const headers: Record<string, string | string[] | undefined> = { ...req.headers }
  for (const header of HOP_BY_HOP_HEADERS) delete headers[header]
  // TASK-101：永远剥离客户端自带的信任标记，再由网关写入自己的令牌，
  // 防止直连 DSH Web 端口的请求伪造平台身份。
  delete headers[GATEWAY_TRUST_HEADER]
  // 控制面内部令牌只用于网关控制端点，不随代理请求转发给上游插件。
  delete headers[GATEWAY_CONTROL_TOKEN_HEADER]
  const trustToken = ctx.internalToken?.trim()
  if (trustToken !== undefined && trustToken !== '') headers[GATEWAY_TRUST_HEADER] = trustToken
  headers['accept-encoding'] = 'identity'
  return applyLoopbackHeaders(headers, ctx)
}

/** Apply the sanitized request headers to a request already initialized by http-proxy. */
export function applyProxyRequestHeaders(proxyReq: ClientRequest, req: IncomingMessage, ctx: LoopbackContext): void {
  const headers = copyRequestHeaders(req, ctx)
  proxyReq.removeHeader('origin')
  proxyReq.removeHeader('sec-fetch-site')
  proxyReq.removeHeader(GATEWAY_TRUST_HEADER)
  proxyReq.removeHeader(GATEWAY_CONTROL_TOKEN_HEADER)
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue
    if (Array.isArray(value)) {
      proxyReq.setHeader(name, value)
    } else {
      proxyReq.setHeader(name, value)
    }
  }
}
