/**
 * 「运行」状态的同源调用与 SSE 订阅。
 *
 * FNOS-074：运行信息（一次性 JSON）、实时指标、进程列表、日志分别独立；
 * 读取类实时通道全部走 SSE（原生 `EventSource`），写操作保持独立 POST / 转交。
 *
 * @module dsh-fnos/client/runtime-status-client
 */

import {
  FNOS_RUNTIME_INFO_ROUTE,
  FNOS_RUNTIME_KILL_ROUTE,
  FNOS_RUNTIME_LOGS_STREAM_ROUTE,
  FNOS_RUNTIME_METRICS_STREAM_ROUTE,
  FNOS_RUNTIME_PROCESSES_STREAM_ROUTE,
  FNOS_RUNTIME_TASK_LOG_ROUTE,
} from '../../contracts/runtime-status-contract.ts'
import type {
  RuntimeInfo,
  RuntimeLogEntry,
  RuntimeLogSnapshot,
  RuntimeMetrics,
  RuntimeProcessesSnapshot,
} from '../../contracts/runtime-status-contract.ts'

/** 一次 SSE 订阅的收尾句柄。 */
export interface RuntimeStreamHandle {
  close(): void
}

/**
 * 取一次运行信息（不含指标与进程列表）。
 * @returns 运行信息；网络或 HTTP 失败时抛可读错误。
 */
export async function fetchRuntimeInfo(): Promise<RuntimeInfo> {
  const response = await fetch(FNOS_RUNTIME_INFO_ROUTE, {
    method: 'GET',
    headers: { accept: 'application/json' },
    credentials: 'same-origin',
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`)
  return await response.json() as RuntimeInfo
}

/**
 * 统一的命名 SSE 事件解析：只接收合法 JSON，失败时走 `onInvalid` 或忽略。
 */
function parseEvent<T>(event: Event): T | undefined {
  try {
    return JSON.parse((event as MessageEvent<string>).data) as T
  } catch {
    return undefined
  }
}

/**
 * 订阅实时指标。
 *
 * 浏览器 `EventSource` 自动重连；每次重新连上会重新收到首帧和新采样序列。
 *
 * @param handlers - 帧、错误回调。
 * @param handlers.onMetrics - 收到一帧指标时调用。
 * @param handlers.onError - 连接中断时调用（已关闭不再回调）。
 * @param handlers.onOpen - 连接建立或重连成功时调用。
 * @returns 关闭句柄。
 */
export function subscribeRuntimeMetrics(handlers: {
  onMetrics: (metrics: RuntimeMetrics) => void
  onError?: (message: string) => void
  onOpen?: () => void
}): RuntimeStreamHandle {
  const source = new EventSource(FNOS_RUNTIME_METRICS_STREAM_ROUTE)
  source.addEventListener('open', () => { handlers.onOpen?.() })
  source.addEventListener('metrics', (event) => {
    const frame = parseEvent<RuntimeMetrics>(event)
    if (frame !== undefined) handlers.onMetrics(frame)
  })
  source.addEventListener('error', () => {
    if (source.readyState !== EventSource.CLOSED) handlers.onError?.('runtime-metrics-stream-interrupted')
  })
  return { close() { source.close() } }
}

/**
 * 订阅进程列表与可枚举标志。
 * @param handlers - 进程帧与错误回调。
 * @param handlers.onProcesses - 收到一帧进程快照时调用。
 * @param handlers.onError - 连接中断时调用（已关闭不再回调）。
 * @param handlers.onOpen - 连接建立或重连成功时调用。
 * @returns 关闭句柄。
 */
export function subscribeRuntimeProcesses(handlers: {
  onProcesses: (snapshot: RuntimeProcessesSnapshot) => void
  onError?: (message: string) => void
  onOpen?: () => void
}): RuntimeStreamHandle {
  const source = new EventSource(FNOS_RUNTIME_PROCESSES_STREAM_ROUTE)
  source.addEventListener('open', () => { handlers.onOpen?.() })
  source.addEventListener('processes', (event) => {
    const frame = parseEvent<RuntimeProcessesSnapshot>(event)
    if (frame !== undefined) handlers.onProcesses(frame)
  })
  source.addEventListener('error', () => {
    if (source.readyState !== EventSource.CLOSED) handlers.onError?.('runtime-processes-stream-interrupted')
  })
  return { close() { source.close() } }
}

/** 日志流订阅参数；与旧日志查询的筛选语义一致。 */
export interface RuntimeLogStreamOptions {
  limit?: number
  level?: string
  query?: string
  /** `files` 时连磁盘上按大小轮转的历史一起查。 */
  scope?: 'memory' | 'files'
}

/**
 * 订阅日志 SSE。
 *
 * 建立连接后先收到 `snapshot`（当前筛选条件下的完整快照，含日志目录），
 * 随后每条新日志由 `entry` 实时推来；筛选/条数变化时调用方只需关闭旧句柄、
 * 用新参数重新订阅。
 *
 * @param options - 筛选与条数。
 * @param handlers - 快照、增量、错误回调。
 * @param handlers.onSnapshot - 收到最新快照时调用。
 * @param handlers.onEntry - 收到一条新日志时调用。
 * @param handlers.onError - 连接中断时调用（已关闭不再回调）。
 * @param handlers.onOpen - 连接建立或重连成功时调用。
 * @returns 关闭句柄。
 */
export function subscribeRuntimeLogs(
  options: RuntimeLogStreamOptions,
  handlers: {
    onSnapshot: (snapshot: RuntimeLogSnapshot) => void
    onEntry: (entry: RuntimeLogEntry) => void
    onError?: (message: string) => void
    onOpen?: () => void
  },
): RuntimeStreamHandle {
  const params = new URLSearchParams()
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  if (options.level !== undefined && options.level !== 'all') params.set('level', options.level)
  if (options.query !== undefined && options.query.length > 0) params.set('q', options.query)
  if (options.scope !== undefined) params.set('scope', options.scope)
  const suffix = params.toString()
  const source = new EventSource(`${FNOS_RUNTIME_LOGS_STREAM_ROUTE}${suffix.length > 0 ? `?${suffix}` : ''}`)
  source.addEventListener('open', () => { handlers.onOpen?.() })
  source.addEventListener('snapshot', (event) => {
    const snapshot = parseEvent<RuntimeLogSnapshot>(event)
    if (snapshot !== undefined) handlers.onSnapshot(snapshot)
  })
  source.addEventListener('entry', (event) => {
    const entry = parseEvent<RuntimeLogEntry>(event)
    if (entry !== undefined) handlers.onEntry(entry)
  })
  source.addEventListener('error', () => {
    if (source.readyState !== EventSource.CLOSED) handlers.onError?.('runtime-logs-stream-interrupted')
  })
  return { close() { source.close() } }
}

/**
 * 结束一个进程。
 *
 * 只发 POST：这条路由会杀进程，GET 有被预取或缓存意外触发的风险。
 * @param pid - 目标进程号。
 * @param signal - `SIGTERM`（请它退出）或 `SIGKILL`（强制）。
 * @returns 路由结果；被拒绝时抛错并带原因。
 */
export async function killRuntimeProcess(pid: number, signal: 'SIGTERM' | 'SIGKILL'): Promise<void> {
  const response = await fetch(FNOS_RUNTIME_KILL_ROUTE, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ pid, signal }),
  })
  if (!response.ok) {
    const value: unknown = await response.json().catch(() => undefined)
    const reason = typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
      ? value.error
      : `HTTP ${String(response.status)}`
    throw new Error(reason)
  }
}

/**
 * 把一行任务日志转交宿主，由宿主写进运行日志中心。
 *
 * `ctx.logger` 是宿主服务（Node 进程内），浏览器侧没有它。任务执行链跑在
 * 浏览器里，日志要出现在「日志」页只能经 HTTP 交给宿主。日志是旁路：失败静默，
 * 不重试，避免在宿主不可用时堆积失败请求。
 * @param level - 级别，与宿主日志服务的三个方法对应。
 * @param text - 正文。
 */
export async function postTaskLog(level: 'info' | 'warn' | 'error', text: string): Promise<void> {
  try {
    /* GET + 查询串：宿主 webServer 对非 GET/HEAD 统一回 405，见路由侧注释。 */
    const url = `${FNOS_RUNTIME_TASK_LOG_ROUTE}?level=${level}&text=${encodeURIComponent(text)}`
    await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
  } catch {
    // 旁路失败不影响业务，见上方说明。
  }
}
