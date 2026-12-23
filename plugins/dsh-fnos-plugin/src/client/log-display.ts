/**
 * 运行日志的展示归一化。
 *
 * 网关代理请求曾由本插件 logger 上报，正文自带 `[proxy] ` 固定前缀，来源列则显示
 * 本插件包名。现在网关改用独立来源 `gateway-proxy` 且正文不再带前缀，面板把该
 * 来源渲染为空；磁盘上的历史记录仍保留旧形态，因此展示层兜底转换，不回头改历史文件。
 *
 * @module dsh-fnos/client/log-display
 */

/** 本插件在宿主日志里的来源名。 */
export const FNOS_LOG_SOURCE = '@tnnevol/dsh-fnos'

/** 网关请求日志来源名（存储/搜索短标识；面板不展示，避免每行重复前缀）。 */
export const GATEWAY_LOG_SOURCE = 'gateway-proxy'

/** 旧网关请求日志正文的固定前缀。 */
export const LEGACY_PROXY_PREFIX = '[proxy] '

/** 日志的展示归一化输入。 */
export interface PresentableLogEntry {
  readonly name: string
  readonly text: string
}

/**
 * 归一一条日志的来源与正文。
 * @param entry - 原始日志条目。
 * @returns 展示用来源与正文；来源为空字符串时界面不渲染来源列。
 */
export function presentLogEntry(entry: PresentableLogEntry): PresentableLogEntry {
  if (entry.name === GATEWAY_LOG_SOURCE) return { name: '', text: entry.text }
  if (entry.name === FNOS_LOG_SOURCE && entry.text.startsWith(LEGACY_PROXY_PREFIX)) {
    return { name: '', text: entry.text.slice(LEGACY_PROXY_PREFIX.length) }
  }
  return { name: entry.name, text: entry.text }
}
