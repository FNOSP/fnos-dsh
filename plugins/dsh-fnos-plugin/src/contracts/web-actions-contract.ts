/**
 * 全 Web 环境应用级动作契约（FNOS-076）。
 *
 * 浏览器只调用同源、已登录的插件宿主路由；由宿主决定：
 * - 由 fnOS 应用网关托管的 DSH Web（包括直连 NAS 的 DSH Web 端口）经本机网关
 *   Unix socket 请求 `web/restart`（不再需要浏览器持有管理员标记）；
 * - 本地独立 `dsh web` 拉起替代进程，等旧进程退出、端口释放后新进程接管同一端口。
 *
 * 页面不直接调用网关控制接口：网关重启会先停止当前 DSH Web，同步等待响应在真实
 * 环境下会断流。宿主路由立即返回 `202`，页面轮询 `runtime/info` 直到 PID 变化或
 * 确认进程状态已稳定，再刷新页面。
 *
 * @module dsh-fnos/contracts/web-actions-contract
 */

/** 宿主侧「重启当前 DSH Web 并恢复页面」的动作路由（仅同源已登录 POST）。 */
export const FNOS_WEB_RESTART_ROUTE = '/plugins/dsh-fnos/web-actions/restart'

/**
 * `POST /web-actions/restart` 的响应。
 *
 * `accepted` 表示重启已经开始（异步执行）；`pid` 是发起时的当前进程号，客户端据此
 * 判断新实例是否上线。失败时 HTTP 状态非 2xx，并带可读 `error` / `message`。
 */
export interface FnosWebRestartResponse {
  readonly ok?: boolean
  readonly accepted?: boolean
  readonly pid?: number
  readonly action?: 'gateway-restart' | 'local-spawn'
  readonly error?: string
  readonly message?: string
}
