/**
 * 「高级设置 → 出向反向代理」的契约与纯校验（FNOS-077）。
 *
 * 出向代理保存在 DSH 主目录的 `.env` 文件（`$DSH_HOME/.env`，缺省 `~/.dsh/.env`）
 * 的托管块中。上游 DSH 启动时由 `loadLayeredEnv` 读取该文件，并允许在该层设置
 * 代理变量；`@deepseek-ai/dsh-http-proxy` 据此安装全局 dispatcher，模型请求、
 * web 搜索、HTTP MCP 等 `fetch` 以及插件安装子进程都会走该代理。因此保存后必须
 * 重启 DSH Web 才生效。
 *
 * 本模块同时被宿主路由与浏览器端卡片引用，**不得导入 Node 专用模块**。
 *
 * @module dsh-fnos/contracts/outbound-proxy-contract
 */

/** 读取/保存出向代理配置的同源宿主路由。 */
export const FNOS_OUTBOUND_PROXY_ROUTE = '/plugins/dsh-fnos/outbound-proxy'

/** `.env` 托管块的起止标记（逐行精确匹配，不含缩进）。 */
export const FNOS_OUTBOUND_PROXY_BLOCK_START = '# >>> dsh-fnos outbound proxy >>>'
export const FNOS_OUTBOUND_PROXY_BLOCK_END = '# <<< dsh-fnos outbound proxy <<<'

/** 当前保存的出向代理配置。`proxyUrl` 为空表示未启用（托管块不存在）。 */
export interface OutboundProxyConfig {
  /** 代理地址，仅 `http://` 或 `https://`，可含 `user:password@`。 */
  readonly proxyUrl: string
  /** 不走代理的条目（主机名、域名后缀、`host:port` 或 `*`）。 */
  readonly noProxy: readonly string[]
}

/** 路由 GET/PUT 返回的快照。 */
export interface OutboundProxySnapshot {
  /** 是否成功确定 `.env` 路径并读到配置。 */
  readonly available: boolean
  /** 当前托管配置；未配置时 `proxyUrl` 为空、`noProxy` 为空数组。 */
  readonly config: OutboundProxyConfig
  /**
   * 当前 DSH Web 进程环境里与托管配置不同（或托管配置为空时仍存在）的代理变量名。
   * 仅返回变量名、不回传值——继承环境优先于 `.env`，或上次保存尚未重启生效时
   * 这些变量仍取自旧环境；界面据此提示用户。
   */
  readonly overridden: readonly string[]
  /**
   * 已保存的代理配置尚未被当前 DSH Web 进程环境采用（需要重启才生效）。
   * 托管配置为空时恒为 false：清除不需要等待进程环境变化，重启只用于让旧进程
   * 不再继续走已删除的代理；继承环境造成的差异由 `overridden` 单独提示。
   */
  readonly pendingRestart: boolean
}

/** 校验失败的字段。 */
export type OutboundProxyField = 'proxyUrl' | 'noProxy'

/** 字段级错误。 */
export interface OutboundProxyFieldError {
  readonly field: OutboundProxyField
  readonly code: 'invalid-proxy-url' | 'invalid-no-proxy'
}

/** 校验结果：合法时附归一化后的配置。 */
export type OutboundProxyValidation =
  | { readonly ok: true, readonly value: OutboundProxyConfig }
  | { readonly ok: false, readonly fields: readonly OutboundProxyFieldError[] }

/** 路由错误响应体。 */
export interface OutboundProxyErrorBody {
  readonly error: string
  readonly fields?: readonly OutboundProxyFieldError[]
  /** 可读错误说明（只描述规则，不回显提交的代理地址）。 */
  readonly message?: string
}

/** 控制字符（含 NUL、换行、DEL）不允许出现在代理 URL 或绕过条目里。 */
function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1F || code === 0x7F) return true
  }
  return false
}

const MAX_PROXY_URL_LENGTH = 2048
const MAX_NO_PROXY_ENTRY_LENGTH = 255
const MAX_NO_PROXY_ENTRIES = 256

/** 代理地址合法性：`http:`/`https:` 且必须带主机名；不允许空白、片段（`#`）、引号或反斜杠。 */
export function isValidOutboundProxyUrl(value: string): boolean {
  const candidate = value.trim()
  if (candidate === '' || candidate.length > MAX_PROXY_URL_LENGTH) return false
  // 空白会被 `.env` 拆词，`#` 会被当作注释起始；`"`、`'`、`\` 在 Node 的 `.env`
  // 引号规则里无法保证原样往返——这些字符一律拒绝，避免保存值与请求地址漂移。
  if (/[\s#"'\\]/u.test(candidate) || hasControlCharacter(candidate)) return false
  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
  if (parsed.hostname === '') return false
  return true
}

/**
 * 校验单个不走代理条目。
 *
 * 与上游 `dsh-http-proxy` 的 `bypassesProxy` 支持范围对齐：主机名（连同其子域名）、
 * 前导 `.` 或 `*.`、`:port`、`*`。CIDR 不生效，这里直接拒绝而不是静默保存。
 */
export function isValidNoProxyEntry(entry: string): boolean {
  const value = entry.trim()
  if (value === '') return false
  if (value.length > MAX_NO_PROXY_ENTRY_LENGTH) return false
  if (value === '*') return true
  if (/\s/u.test(value) || hasControlCharacter(value)) return false
  // 明确拒绝 CIDR、URL 与路径类写法。
  if (value.includes('/') || value.includes('\\') || value.includes('@')) return false
  let host = value
  let port: string | undefined
  if (value.startsWith('[')) {
    // 方括号 IPv6 字面量，可带 :port。
    const match = /^\[([0-9a-fA-F:.]+)\](?::(\d{1,5}))?$/u.exec(value)
    if (match === null) return false
    const hostPart = match[1] ?? ''
    if (hostPart === '') return false
    port = match[2]
  } else {
    const colon = value.indexOf(':')
    if (colon !== -1) {
      // 未加方括号的 IPv6 含多个冒号，不支持带端口写法。
      if (value.includes(':', colon + 1)) return false
      host = value.slice(0, colon)
      port = value.slice(colon + 1)
    }
    const stripped = host.replace(/^\*\./u, '').replace(/^\./u, '')
    if (stripped === '') return false
    // 主机名/域名：点分标签，每段字母数字开头结尾（含连字符/下划线）；允许 IPv4。
    if (!/^[A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?(?:\.[A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?)*$/u.test(stripped)) return false
  }
  if (port !== undefined) {
    if (!/^\d{1,5}$/u.test(port)) return false
    const number = Number(port)
    if (!Number.isInteger(number) || number < 1 || number > 65535) return false
  }
  return true
}

/** 把多行/逗号混合的绕过列表文本拆成条目数组（去空、去重、保持顺序）。 */
export function noProxyListFromText(text: string): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  for (const raw of text.split(/[,\s]+/u)) {
    const entry = raw.trim()
    if (entry === '') continue
    const key = entry.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(entry)
  }
  return result
}

/** 把绕过条目数组格式化为一行一个的编辑文本。 */
export function noProxyTextFromList(list: readonly string[]): string {
  return list.join('\n')
}

/**
 * 归一化并校验出向代理输入。
 *
 * 接受的输入是 `{ proxyUrl?: unknown, noProxy?: unknown }`：
 * - `proxyUrl` 字符串，可为空（表示清除托管配置）；否则必须是合法 http(s) 代理 URL。
 * - `noProxy` 可以是字符串数组，也兼容直接提交多行/逗号文本（按同一规则拆分）。
 * @param value - 提交的原始输入。
 * @returns 校验结果；非法时带字段级错误。
 */
export function validateOutboundProxyInput(value: unknown): OutboundProxyValidation {
  const record = typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as { proxyUrl?: unknown, noProxy?: unknown }
    : {}
  const fields: OutboundProxyFieldError[] = []
  const rawUrl = typeof record.proxyUrl === 'string' ? record.proxyUrl.trim() : ''
  if (typeof record.proxyUrl !== 'undefined' && typeof record.proxyUrl !== 'string') {
    fields.push({ field: 'proxyUrl', code: 'invalid-proxy-url' })
  } else if (rawUrl !== '' && !isValidOutboundProxyUrl(rawUrl)) {
    fields.push({ field: 'proxyUrl', code: 'invalid-proxy-url' })
  }

  // 清空代理地址即关闭/清除：绕过列表一并清空，不再校验。
  if (rawUrl === '' && fields.length === 0) {
    return { ok: true, value: { proxyUrl: '', noProxy: [] } }
  }

  let list: string[] = []
  if (Array.isArray(record.noProxy)) {
    const seen = new Set<string>()
    for (const item of record.noProxy) {
      if (typeof item !== 'string') {
        fields.push({ field: 'noProxy', code: 'invalid-no-proxy' })
        break
      }
      const entry = item.trim()
      if (entry === '') continue
      if (!isValidNoProxyEntry(entry)) {
        fields.push({ field: 'noProxy', code: 'invalid-no-proxy' })
        break
      }
      const key = entry.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      list.push(entry)
    }
  } else if (typeof record.noProxy === 'string') {
    list = noProxyListFromText(record.noProxy)
    if (list.some(entry => !isValidNoProxyEntry(entry))) {
      fields.push({ field: 'noProxy', code: 'invalid-no-proxy' })
      list = []
    }
  } else if (typeof record.noProxy !== 'undefined') {
    fields.push({ field: 'noProxy', code: 'invalid-no-proxy' })
  }

  if (list.length > MAX_NO_PROXY_ENTRIES) {
    fields.push({ field: 'noProxy', code: 'invalid-no-proxy' })
  }
  if (fields.length > 0) return { ok: false, fields }
  return { ok: true, value: { proxyUrl: rawUrl, noProxy: list } }
}
