/**
 * 「高级设置 → 代理」的同源客户端（FNOS-077）。
 *
 * 走宿主同源路由 `/plugins/dsh-fnos/outbound-proxy`：GET 读取当前托管配置与
 * 与当前进程环境冲突的代理变量名；PUT 保存代理地址与绕过列表。宿主把配置写进
 * `$DSH_HOME/.env` 的托管块，重启 DSH Web 后由上游启动读取并生效。
 *
 * 保存与重启在界面动作中合并：卡片保存成功即调用既有 `restartFnosWeb()`
 * （宿主 web-actions/restart + 新 PID 轮询并重载页面）；本模块只负责同源读写，
 * 不自行重启。
 *
 * @module dsh-fnos/client/outbound-proxy-client
 */

import {
  FNOS_OUTBOUND_PROXY_ROUTE,
  noProxyListFromText,
  type OutboundProxyConfig,
  type OutboundProxySnapshot,
} from '../../contracts/outbound-proxy-contract.ts'

function toStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function toConfig(value: unknown): OutboundProxyConfig {
  const record = typeof value === 'object' && value !== null ? value as { proxyUrl?: unknown, noProxy?: unknown } : {}
  return {
    proxyUrl: typeof record.proxyUrl === 'string' ? record.proxyUrl : '',
    noProxy: toStringList(record.noProxy),
  }
}

function toSnapshot(value: unknown): OutboundProxySnapshot {
  const record = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
  return {
    available: record.available === true,
    config: toConfig(record.config),
    overridden: toStringList(record.overridden),
    pendingRestart: record.pendingRestart === true,
  }
}

/** 读取当前出向代理配置。 */
export async function fetchOutboundProxy(): Promise<OutboundProxySnapshot> {
  const response = await fetch(FNOS_OUTBOUND_PROXY_ROUTE, {
    method: 'GET',
    headers: { accept: 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`)
  return toSnapshot(await response.json())
}

/** 保存失败：带 HTTP 状态、错误码与字段名。 */
export class OutboundProxySaveError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly fields: readonly string[] = [],
  ) {
    super(code)
    this.name = 'OutboundProxySaveError'
  }
}

/**
 * 保存出向代理配置。
 *
 * 提交前在客户端先做同一套拆分（按行/空白/逗号）与基本校验，服务端仍完整校验；
 * 若服务端返回 `invalid-outbound-proxy`，带出字段名供卡片显示具体提示。
 * @param proxyUrl - 代理地址；空串表示移除托管配置。
 * @param noProxyText - 不走代理的列表文本（多行或逗号分隔）。
 * @returns 保存后的快照。
 */
export async function saveOutboundProxy(proxyUrl: string, noProxyText: string): Promise<OutboundProxySnapshot> {
  const body = {
    proxyUrl: proxyUrl.trim(),
    noProxy: noProxyText.trim() === '' ? [] : noProxyListFromText(noProxyText),
  }
  const response = await fetch(FNOS_OUTBOUND_PROXY_ROUTE, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const value: unknown = await response.json().catch(() => undefined)
    const record = typeof value === 'object' && value !== null ? value as { error?: unknown, fields?: unknown } : {}
    const code = typeof record.error === 'string' ? record.error : `HTTP ${String(response.status)}`
    const fields = Array.isArray(record.fields)
      ? record.fields.filter((item): item is { field: string } => typeof item === 'object' && item !== null && typeof (item as { field?: unknown }).field === 'string').map(item => item.field)
      : []
    throw new OutboundProxySaveError(response.status, code, fields)
  }
  return toSnapshot(await response.json())
}
