/**
 * 应用级动作（刷新页面、重启 Web 服务）的共享实现。
 *
 * ## 为什么抽成服务而不是各自实现
 *
 * 这两个动作原先分别写在「更多」菜单的两个菜单项组件里。入口搬到侧栏底部后
 * 由同一份实现供下拉菜单使用——如果两处各写一遍，「是否提供」的判断迟早会
 * 出现「一处有入口、一处没有」。
 *
 * ## 可用性判据（FNOS-076）
 *
 * 刷新与重启对所有 DSH Web 运行形态提供，不再以 `<base href="/app/...">`
 * 是否存在为前提：
 *
 * - 刷新直接重载当前页面；
 * - 重启统一 POST 到 DSH 宿主插件的同源路由 `FNOS_WEB_RESTART_ROUTE`。该路由
 *   默认要求 DSH 登录态（DSH WebServer 鉴权先于处理器），并在宿主侧区分网关
 *   托管与本地独立 `dsh web`；页面不直接访问 `/__fnos-gateway/...`。
 *   - 网关托管：宿主经本机套接字在后台重启 DSH Web 子进程（不经网关管理员鉴权）；
 *   - 本地独立 `dsh web`：宿主拉起替代进程并优雅退出，等端口释放由新实例接管。
 *
 * 宿主先回 `202`，页面轮询 `runtime/info` 直到 PID 变化（或换新实例后仍失败则
 * 超时报错），确认新实例可访问后再 `location.reload()`。固定延迟重载会撞上尚未
 * 就绪的端口，显示白屏或旧进程。
 *
 * @module dsh-fnos/services/web-actions
 */

import { FNOS_WEB_RESTART_ROUTE, type FnosWebRestartResponse } from '../../contracts/web-actions-contract.ts'
import { fetchRuntimeInfo } from './runtime-status-client.ts'

/** 重启动作的定时参数（测试可覆盖；生产用默认值）。 */
export interface FnosWebRestartTiming {
  /** 轮询新 PID 的间隔（毫秒）。 */
  readonly pollIntervalMs?: number
  /** 等待新实例上线的总时限（毫秒）。 */
  readonly timeoutMs?: number
  /** 单个请求的时限（毫秒）。 */
  readonly requestTimeoutMs?: number
  /** 轮询函数（测试注入）。 */
  readonly fetchInfo?: () => Promise<{ readonly pid: number }>
  /** 提交重启请求（测试注入）。 */
  readonly submit?: () => Promise<Response>
  /** 重载页面（测试注入）。 */
  readonly reload?: () => void
  /** 定时器（测试注入）。 */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  readonly now?: () => number
}

/** 下拉菜单里「刷新」「重启」两个动作。全环境都可用。 */
export interface FnosWebActions {
  /** 刷新整页。 */
  readonly refresh: () => void
  /** 重启 Web 服务并重载页面；失败时抛错以便菜单显示原因。 */
  readonly restart: () => Promise<void>
}

/**
 * 网关控制地址。
 *
 * 网关环境页面 `<base>` 指向 `/app/fn-deepseek-harness/`，
 * 直接用绝对路径 `/__fnos-gateway/...` 会打到宿主根而不是应用网关，因此要
 * 从 `<base>` 解出真实地址。
 * @param path - 以 `/` 开头的路径。
 * @returns 可直接 fetch 的地址。
 */
export function gatewayControlUrl(path: string): string {
  if (typeof document === 'undefined') return path
  const base = document.querySelector('base')?.href
  if (base !== undefined) {
    try { return new URL(path.slice(1), base).toString() } catch { /* 落到下面用原路径 */ }
  }
  return path
}

/**
 * 当前可用的应用级动作。
 * @returns 供下拉菜单消费的动作集合。
 */
export function getFnosWebActions(timing: FnosWebRestartTiming = {}): FnosWebActions {
  return {
    refresh: () => { globalThis.location.reload() },
    restart: () => restartFnosWeb(timing),
  }
}

const DEFAULT_POLL_INTERVAL_MS = 400
const DEFAULT_RESTART_TIMEOUT_MS = 90_000
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) { reject(new DOMException('aborted', 'AbortError')); return }
    const timer = setTimeout(() => { cleanup(); resolve() }, ms)
    const onAbort = (): void => { cleanup(); reject(new DOMException('aborted', 'AbortError')) }
    const cleanup = (): void => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort) }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { reject(new Error(`${label}: timeout`)) }, ms)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * 触发并等待 DSH Web 重启完成。
 *
 * 1. POST 宿主重启路由：2xx 表示已接受，旧 PID 从 `runtime/info` 读取；非 2xx 或
 *    不可解析响应直接抛错，菜单显示失败原因。
 * 2. 周期性 GET `runtime/info`（同源、no-store）。启动过渡期网络错误/非 2xx
 *    继续重试，直到拿到不同于旧 PID 的 `pid`。
 * 3. 超时抛错而非无限等待或盲目 reload；成功就调用 `location.reload()`。
 */
export async function restartFnosWeb(timing: FnosWebRestartTiming = {}): Promise<void> {
  const pollIntervalMs = timing.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
  const timeoutMs = timing.timeoutMs ?? DEFAULT_RESTART_TIMEOUT_MS
  const requestTimeoutMs = timing.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
  const fetchInfo = timing.fetchInfo ?? fetchRuntimeInfo
  const reload = timing.reload ?? (() => { globalThis.location.reload() })
  const sleep = timing.sleep ?? abortableSleep
  const now = timing.now ?? (() => Date.now())

  let oldPid: number | undefined
  try {
    oldPid = (await withTimeout(fetchInfo(), requestTimeoutMs, 'runtime-info')).pid
  } catch {
    // 读不到当前 PID 时仍尝试提交：宿主会告诉页面它的当前 PID 或拒绝。
    oldPid = undefined
  }

  const submit = timing.submit ?? (async (): Promise<Response> => await fetch(FNOS_WEB_RESTART_ROUTE, {
    method: 'POST',
    headers: { accept: 'application/json', 'x-requested-with': 'fetch' },
    credentials: 'same-origin',
    cache: 'no-store',
  }))
  const response = await withTimeout(submit(), requestTimeoutMs, 'web-restart')
  const value: unknown = await withTimeout(response.json().catch(() => undefined), requestTimeoutMs, 'web-restart-body')
  if (!response.ok) {
    const reason = typeof value === 'object' && value !== null
      ? (value as FnosWebRestartResponse).message ?? (value as FnosWebRestartResponse).error
      : undefined
    throw new Error(typeof reason === 'string' && reason.length > 0 ? reason : `web-restart HTTP ${String(response.status)}`)
  }
  const accepted = value as FnosWebRestartResponse | undefined
  if (typeof accepted?.pid === 'number' && accepted.pid > 0) oldPid = accepted.pid
  if (oldPid === undefined) throw new Error('web-restart: unable to determine current pid')

  const deadline = now() + timeoutMs
  let lastError: string | undefined
  while (now() < deadline) {
    await sleep(pollIntervalMs)
    try {
      const info = await withTimeout(fetchInfo(), Math.min(requestTimeoutMs, Math.max(1, deadline - now())), 'runtime-info')
      if (typeof info.pid === 'number' && Number.isFinite(info.pid) && info.pid !== oldPid) {
        reload()
        return
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
  }
  throw new Error(`web-restart: new instance did not become ready within ${String(timeoutMs)}ms${lastError === undefined ? '' : ` (${lastError})`}`)
}
