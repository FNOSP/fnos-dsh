/**
 * 「Web 参数」菜单的客户端调用（FNOS-069）。
 *
 * 网关环境继续走应用网关控制路径 `/__fnos-gateway/control/web/config`；
 * 非网关页面走插件宿主同源代理 `/plugins/dsh-fnos/web-config`：
 * - GET 读取当前生效值、每项来源与默认值（网关不可达时为本地运行值只读快照）；
 * - POST 在网关可达时由宿主转发保存并重启 DSH Web，失败时带着字段错误与
 *   回退后的快照返回；无网关时为只读，返回可读错误而不写盘。
 *
 * 与「重启 Web 服务」一样从 `<base>` 解出真实地址，保证在网关环境（NAS iframe、
 * NAS App 与 NAS Web 独立页）中可达。
 *
 * @module dsh-fnos/client/web-config-client
 */

import {
  FNOS_DSH_WEB_CONFIG_PROXY_ROUTE,
  FNOS_DSH_WEB_CONFIG_ROUTE,
  type DshWebConfigFieldError,
  type DshWebConfigSaveFailure,
  type DshWebConfigSaveInput,
  type DshWebConfigSnapshotResponse,
} from '../../contracts/dsh-web-contract.ts'
import { isFnosGatewayEnvironment } from './environment.ts'
import { gatewayControlUrl } from './web-actions.ts'

/** 保存失败时抛出的错误：带 HTTP 状态、错误码与字段级原因。 */
export class DshWebConfigSaveError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: DshWebConfigFieldError[] = [],
    readonly snapshot?: DshWebConfigSnapshotResponse,
  ) {
    super(message)
    this.name = 'DshWebConfigSaveError'
  }
}

function isSnapshot(value: unknown): value is DshWebConfigSnapshotResponse {
  return typeof value === 'object' && value !== null && typeof (value as { resolved?: unknown }).resolved === 'object'
}

function requestHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { accept: 'application/json', ...extra }
}

/** 当前页面读取/保存 Web 参数应使用的地址。 */
export function dshWebConfigRequestUrl(gateway = isFnosGatewayEnvironment()): string {
  return gateway ? gatewayControlUrl(FNOS_DSH_WEB_CONFIG_ROUTE) : FNOS_DSH_WEB_CONFIG_PROXY_ROUTE
}

/**
 * 请求地址候选：网关控制接口在非网关/旧网关页面可能返回 404，
 * 此时回退到插件宿主同源代理；代理会再按 GATEWAY_SOCKET 选择网关或本地保存。
 */
function dshWebConfigRequestUrls(gateway = isFnosGatewayEnvironment()): string[] {
  const primary = dshWebConfigRequestUrl(gateway)
  if (!gateway) return [primary]
  const fallback = gatewayControlUrl(FNOS_DSH_WEB_CONFIG_PROXY_ROUTE)
  return primary === fallback ? [primary] : [primary, fallback]
}

/** 带 404 回退的配置请求。 */
async function requestConfig(method: 'GET' | 'POST', init: RequestInit): Promise<Response> {
  const urls = dshWebConfigRequestUrls()
  let response = await fetch(urls[0]!, { ...init, method })
  for (const url of urls.slice(1)) {
    if (response.status !== 404) break
    response = await fetch(url, { ...init, method })
  }
  return response
}

/** 读取当前 DSH Web 运行参数。 */
export async function fetchDshWebConfig(): Promise<DshWebConfigSnapshotResponse> {
  const response = await requestConfig('GET', {
    headers: requestHeaders(),
    credentials: 'same-origin',
    cache: 'no-store',
  })
  if (!response.ok) {
    throw new Error(`HTTP ${String(response.status)}`)
  }
  const value: unknown = await response.json()
  if (!isSnapshot(value)) throw new Error('invalid-web-config-response')
  return value
}

/**
 * 保存菜单输入。空字符串表示删除该字段的菜单值，回退到环境变量默认。
 * @param input - 表单输入。
 * @returns 保存后的配置快照。
 */
export async function saveDshWebConfig(input: DshWebConfigSaveInput): Promise<DshWebConfigSnapshotResponse> {
  const response = await requestConfig('POST', {
    headers: requestHeaders({ 'content-type': 'application/json', 'x-requested-with': 'fetch' }),
    credentials: 'same-origin',
    body: JSON.stringify(input),
  })
  const value: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const failure = (typeof value === 'object' && value !== null ? value : {}) as DshWebConfigSaveFailure
    throw new DshWebConfigSaveError(
      response.status,
      typeof failure.error === 'string' ? failure.error : `HTTP ${String(response.status)}`,
      typeof failure.message === 'string' ? failure.message : typeof failure.error === 'string' ? failure.error : `HTTP ${String(response.status)}`,
      Array.isArray(failure.fields) ? failure.fields : [],
      isSnapshot(failure.snapshot) ? failure.snapshot : undefined,
    )
  }
  if (!isSnapshot(value)) throw new Error('invalid-web-config-response')
  return value
}
