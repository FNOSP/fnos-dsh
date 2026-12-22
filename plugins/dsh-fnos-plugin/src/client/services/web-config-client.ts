/**
 * 「Web 参数」菜单的客户端调用（FNOS-069）。
 *
 * 网关环境继续走应用网关控制路径 `/__fnos-gateway/control/web/config`；
 * 非网关页面走插件宿主同源代理 `/plugins/dsh-fnos/web-config`：
 * - GET 读取当前生效值、每项来源与默认值（网关不可达时为本地运行值只读快照）；
 * - POST 在网关可达时宿主先回 202 + operationId，再触发网关后台保存并重启；
 *   客户端轮询保存结果，成功后返回最终快照，明确失败时带字段错误与回退快照，
 *   重启期 404/502/503/断网只按未就绪继续；无网关时为本地保存。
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

/** 异步保存轮询参数（测试可覆盖；生产用默认值）。 */
export interface DshWebConfigSaveTiming {
  /** 轮询保存结果的间隔（毫秒）。 */
  readonly pollIntervalMs?: number
  /** 等待最终保存结果的总时限（毫秒）；覆盖网关 120 秒启动健康检查。 */
  readonly timeoutMs?: number
  /** 单次状态查询请求的时限（毫秒）。 */
  readonly requestTimeoutMs?: number
  /** 定时器（测试注入）。 */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  readonly now?: () => number
}

const DEFAULT_POLL_INTERVAL_MS = 600
const DEFAULT_SAVE_TIMEOUT_MS = 150_000
const DEFAULT_POLL_REQUEST_TIMEOUT_MS = 10_000

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) { reject(new DOMException('aborted', 'AbortError')); return }
    const timer = setTimeout(() => { cleanup(); resolve() }, ms)
    const onAbort = (): void => { cleanup(); reject(new DOMException('aborted', 'AbortError')) }
    const cleanup = (): void => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort) }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function timedFetch(url: string, init: RequestInit, ms: number, label: string): Promise<Response> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      fetch(url, { ...init, signal: controller.signal }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort()
          reject(new Error(`${label}: timeout`))
        }, ms)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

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

function failureFrom(value: unknown, status: number, code: string): DshWebConfigSaveError {
  const failure = (typeof value === 'object' && value !== null ? value : {}) as DshWebConfigSaveFailure & { status?: unknown }
  const errorCode = typeof failure.error === 'string' ? failure.error : code
  const message = typeof failure.message === 'string'
    ? failure.message
    : typeof failure.error === 'string' ? failure.error : code
  return new DshWebConfigSaveError(
    typeof failure.status === 'number' ? failure.status : status,
    errorCode,
    message,
    Array.isArray(failure.fields) ? failure.fields : [],
    isSnapshot(failure.snapshot) ? failure.snapshot : undefined,
  )
}

interface AcceptedSaveOperation {
  readonly accepted: true
  readonly operationId: string
}

function acceptedOperation(value: unknown): AcceptedSaveOperation | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const accepted = value as { accepted?: unknown, operationId?: unknown }
  return accepted.accepted === true && typeof accepted.operationId === 'string' && accepted.operationId !== ''
    ? { accepted: true, operationId: accepted.operationId }
    : undefined
}

/** 轮询网关后台保存直到成功、明确失败或超时；重启期 404/502/503/断网均按未就绪继续。 */
async function awaitSavedConfig(operationId: string, timing: DshWebConfigSaveTiming): Promise<DshWebConfigSnapshotResponse> {
  const pollIntervalMs = timing.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
  const timeoutMs = timing.timeoutMs ?? DEFAULT_SAVE_TIMEOUT_MS
  const requestTimeoutMs = timing.requestTimeoutMs ?? DEFAULT_POLL_REQUEST_TIMEOUT_MS
  const sleep = timing.sleep ?? abortableSleep
  const now = timing.now ?? (() => Date.now())
  const url = gatewayControlUrl(`${FNOS_DSH_WEB_CONFIG_PROXY_ROUTE}?operation=${encodeURIComponent(operationId)}`)
  const deadline = now() + timeoutMs
  let lastProblem: string | undefined
  while (now() < deadline) {
    await sleep(pollIntervalMs)
    if (now() >= deadline) break
    try {
      const response = await timedFetch(url, {
        method: 'GET',
        headers: requestHeaders({ 'x-requested-with': 'fetch' }),
        credentials: 'same-origin',
        cache: 'no-store',
      }, Math.min(requestTimeoutMs, Math.max(1, deadline - now())), 'web-config-operation')
      // 旧宿主正在退出/新实例尚未接管时，外部反代可能返回 404、502、503 或 HTML。
      if (!response.ok) { lastProblem = `HTTP ${String(response.status)}`; continue }
      const record: unknown = await response.json().catch(() => undefined)
      if (typeof record !== 'object' || record === null || Array.isArray(record)) { lastProblem = 'invalid-operation-response'; continue }
      const state = (record as { state?: unknown }).state
      if (state === 'pending') { lastProblem = 'pending'; continue }
      if (state === 'succeeded') {
        const snapshot = (record as { snapshot?: unknown }).snapshot
        if (isSnapshot(snapshot)) return snapshot
        throw new DshWebConfigSaveError(502, 'invalid-web-config-response', '保存操作已完成但响应缺少有效快照，请刷新页面确认结果')
      }
      if (state === 'failed') throw failureFrom(record, 500, 'web-config-save-failed')
      lastProblem = 'invalid-operation-response'
    } catch (error) {
      if (error instanceof DshWebConfigSaveError) throw error
      lastProblem = error instanceof Error ? error.message : String(error)
    }
  }
  throw new DshWebConfigSaveError(
    504,
    'web-config-save-timeout',
    `确认保存结果超时，保存可能仍在进行，请稍后刷新页面查看当前参数${lastProblem === undefined ? '' : `（${lastProblem}）`}`,
  )
}

/**
 * 保存菜单输入。空字符串表示删除该字段的菜单值，回退到环境变量默认。
 * 非网关宿主受理后返回 202 + operationId，此时轮询结果直到保存成功或失败；
 * 网关环境与本地独立 dsh web 仍返回同步结果。
 * @param input - 表单输入。
 * @param timing - 轮询参数（测试用）。
 * @returns 保存后的配置快照。
 */
export async function saveDshWebConfig(input: DshWebConfigSaveInput, timing: DshWebConfigSaveTiming = {}): Promise<DshWebConfigSnapshotResponse> {
  const response = await requestConfig('POST', {
    headers: requestHeaders({ 'content-type': 'application/json', 'x-requested-with': 'fetch' }),
    credentials: 'same-origin',
    body: JSON.stringify(input),
  })
  const value: unknown = await response.json().catch(() => undefined)
  if (!response.ok) throw failureFrom(value, response.status, `HTTP ${String(response.status)}`)
  const accepted = acceptedOperation(value)
  if (accepted !== undefined) return await awaitSavedConfig(accepted.operationId, timing)
  if (!isSnapshot(value)) throw new Error('invalid-web-config-response')
  return value
}
