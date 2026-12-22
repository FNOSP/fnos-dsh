/**
 * 可信访问地址的多行编辑与「对外访问地址」联动检查纯函数（FNOS-076-12）。
 *
 * - 界面按行编辑可信访问地址，提交时按行拆成英文逗号串；
 * - 对外访问地址解析出浏览器实际发送的 Host authority（域名 + 非默认端口）；
 * - 覆盖判断与 DSH `client-connection` 的 `isTrustedAuthority` 口径一致：
 *   不带端口的条目匹配该域名的任意端口；带端口的条目按精确 authority 匹配。
 *   上游按**监听协议**（HTTP/HTTPS）解析默认端口，因此这里按当前 TLS 开关对应
 *   的监听协议判断，例如 TLS 监听下 `foo:443` 覆盖 `https://foo`，而 HTTP 监听下
 *   带 `:443` 的条目只匹配 `Host: foo:443`，不会覆盖默认端口的 `Host: foo`。
 *
 * 不依赖 React 或浏览器，便于直接单测。
 */

/** 把快照里的英文逗号串整理成多行文本（一行一个）。 */
export function trustedTextFromComma(raw: string): string {
  return raw
    .split(',')
    .map(entry => entry.trim())
    .filter(entry => entry !== '')
    .join('\n')
}

/** 把多行文本（兼容粘贴的英文逗号）拆成去空行、去重后的条目列表。 */
export function trustedEntriesFromText(text: string): string[] {
  const result: string[] = []
  for (const part of text.split(/[\r\n,]+/u)) {
    const entry = part.trim()
    if (entry !== '' && !result.includes(entry)) result.push(entry)
  }
  return result
}

/** 把界面多行文本拼成接口提交用的英文逗号串。 */
export function trustedCommaFromText(text: string): string {
  return trustedEntriesFromText(text).join(',')
}

/** 在可信访问地址文本末尾追加一个条目（已存在时原样返回，不重复添加）。 */
export function appendTrustedEntry(text: string, entry: string): string {
  const next = entry.trim()
  const entries = trustedEntriesFromText(text)
  if (next === '' || entries.some(existing => existing.toLowerCase() === next.toLowerCase())) {
    return entries.join('\n')
  }
  return [...entries, next].join('\n')
}

/**
 * 解析对外访问地址（与网关 `parseDshWebPublicUrl` 相同的格式限制），
 * 返回 WHATWG URL；空串、非法值或非 http(s) 返回 undefined。
 */
function parsePublicUrl(value: string): URL | undefined {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x20 || code === 0x7F) return undefined
  }
  if (!/^https?:\/\//iu.test(value)) return undefined
  if (value.includes('?') || value.includes('#')) return undefined
  const colon = value.indexOf('://')
  const [authority = ''] = value.slice(colon + 3).split(/[/\\]/, 1)
  if (authority === '' || authority.includes('@')) return undefined
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return undefined
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.hostname === '') return undefined
  return url
}

/** 与上游 `parseAuthority` 相同：按给定协议解析裸 authority。 */
function parseAuthority(authority: string, scheme: 'http:' | 'https:'): URL | undefined {
  try {
    return new URL(`${scheme}//${authority}`)
  } catch {
    return undefined
  }
}

/** 与上游 `canonicalAuthority` 相同：没有写端口返回 hostname，否则返回 hostname:port。 */
function canonicalAuthority(entry: string, entryUrl: URL): string {
  const opposite = entryUrl.protocol === 'http:' ? 'https:' : 'http:'
  const port = entryUrl.port !== '' ? entryUrl.port : new URL(`${opposite}//${entry}`).port
  return port === '' ? entryUrl.hostname : `${entryUrl.hostname}:${port}`
}

/** 与上游 `isTrustedAuthority` 相同：单个条目在指定协议下是否命中请求 Host。 */
function coversUnder(entry: string, host: string, protocol: 'http:' | 'https:'): boolean {
  const entryUrl = parseAuthority(entry, protocol)
  if (entryUrl === undefined) return false
  const hostUrl = parseAuthority(host, protocol)
  if (hostUrl === undefined) return false
  return canonicalAuthority(entry, entryUrl) === entryUrl.hostname
    ? entryUrl.hostname === hostUrl.hostname
    : entryUrl.host === hostUrl.host
}

/** 对外访问地址与其在可信访问地址中的覆盖检查结果。 */
export interface PublicUrlTrustCheck {
  /** 对外访问地址对应的浏览器 Host authority（小写，默认端口已省略），也是建议补充的可信条目。 */
  readonly authority: string
  /** 对外访问地址的主机名（小写，IPv6 保留方括号）。 */
  readonly hostname: string
  /** 现有可信访问地址是否已包含该域名与端口。 */
  readonly covered: boolean
}

/** 检查时采用的监听协议：DSH Web 启用 TLS 时为 https，否则为 http。 */
export type ListenerScheme = 'http:' | 'https:'

/** 把 TLS 开关映射为上游解析 Host 使用的监听协议。 */
export function listenerSchemeForTls(tlsEnabled: boolean): ListenerScheme {
  return tlsEnabled ? 'https:' : 'http:'
}

/**
 * 检查对外访问地址的域名与端口是否已包含在可信访问地址中。
 *
 * `listenerScheme` 是当前 DSH Web 的监听协议（TLS 开为 https，否则 http），
 * 决定上游如何解析 Host 的默认端口。
 *
 * 对外访问地址为空或格式非法时返回 undefined（不在保存前弹补充提示，
 * 格式问题仍由保存接口返回字段错误）；空的可信列表不会覆盖任何对外地址。
 */
export function checkPublicUrlTrusted(
  publicUrl: string,
  trustedHostsText: string,
  listenerScheme: ListenerScheme = 'http:',
): PublicUrlTrustCheck | undefined {
  const trimmed = publicUrl.trim()
  if (trimmed === '') return undefined
  const url = parsePublicUrl(trimmed)
  if (url === undefined) return undefined
  const authority = url.host
  const entries = trustedEntriesFromText(trustedHostsText)
  const covered = entries.some(entry => coversUnder(entry, authority, listenerScheme))
  return { authority, hostname: url.hostname, covered }
}
