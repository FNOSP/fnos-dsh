/**
 * 全 Web 环境应用级动作的宿主路由（FNOS-076 / TASK-101）。
 *
 * 浏览器菜单只调用同源 POST `/plugins/dsh-fnos/web-actions/restart`，由本路由校验
 * 同源与 DSH 登录态后触发真正的重启。两种运行形态共用同一个入口：
 *
 * 1. **fnOS 应用网关托管 / 直连 NAS 的 DSH Web 端口**：DSH Web 是网关子进程，继承
 *    `GATEWAY_SOCKET` 与 `GATEWAY_PREFIX`。网关模式下重启需要经 fnOS 统一网关验证
 *    的平台管理员会话（插件只信任网关代理标记过的 `X-Trim-*` 身份头），普通用户
 *    和直连 DSH Web 的伪造身份头都被拒绝。管理员请求先经本机套接字确认网关控制
 *    接口可达，再立即给页面返回 `202`，等响应发出后才带平台身份头请求网关
 *    `web/restart`（网关服务端会再次校验管理员）。网关会停止旧 DSH Web 并重新
 *    拉起；页面轮询 `runtime/info` 看到新 PID 后再重载。
 * 2. **本地独立 `dsh web`**：没有网关父进程与上游重启接口。宿主先创建脱离会话的
 *    等待助手（`local-web-restart.ts`），返回 `202` 后通过 `appExit(0)` 优雅退出；
 *    助手等旧 PID 结束、端口释放，再用原 Node、原参数、原工作目录与环境启动替代
 *    进程。新实例的启动失败不会波及仍在运行的旧进程（助手只在旧进程退出后启动）。
 *
 * ## 为什么浏览器不直接请求网关控制接口
 *
 * 网关 `web/restart` 需要平台管理员会话；浏览器恢复页之外的所有关闭/刷新入口都
 * 走 DSH Web 自身的同源插件路由——只有已登录用户能触发，宿主进程完成平台管理员
 * 校验后再经本机 Unix socket 在后台请求重启。网关重启会先停止当前 DSH Web，
 * 同步等待响应在进程被替换时必然断流，所以网关立即回 `202` 再后台执行。
 *
 * @module dsh-fnos/host/web-actions-routes
 */

import { request as httpRequest } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { isTrustedPluginRequest } from '@tnnevol/dsh-plugin-kit'
import { FNOS_WEB_RESTART_ROUTE, type FnosWebRestartResponse } from '../contracts/web-actions-contract.ts'
import { isStandaloneDshWebProcess, localRestartSpecFrom, spawnLocalRestartHelper, type LocalRestartSpec } from './local-web-restart.ts'
import { resolvePluginRequestAccess } from '@tnnevol/dsh-plugin-kit'
import { controlTokenHeaders, platformIdentityHeaders } from './platform-session.ts'

const DEFAULT_GATEWAY_PREFIX = '/app/fn-deepseek-harness'
const WEB_CONTROL_STATUS_PATH = '/__fnos-gateway/control/web/status'
const WEB_CONTROL_RESTART_PATH = '/__fnos-gateway/control/web/restart'
/** 宿主给页面 `202` 发出后再触发网关重启，给浏览器留出发送/读取响应的时间。 */
const GATEWAY_DISPATCH_DELAY_MS = 120
/** 网关状态预检超时；套接字不可用要尽快让点击失败，而不是让页面空等轮询。 */
const GATEWAY_PROBE_TIMEOUT_MS = 3000

/** 路由可注入的进程事实与环境（测试用）；生产走真实进程与 `process.env`。 */
export interface WebActionsRouteOptions {
  readonly env?: NodeJS.ProcessEnv
  readonly argv?: readonly string[]
  readonly server?: { readonly host?: string | undefined; readonly port?: number | undefined }
  readonly pid?: number
  readonly isStandalone?: (argv: readonly string[]) => boolean
  readonly spawnHelper?: (spec: LocalRestartSpec) => Promise<void>
  readonly requestExit?: (code: number) => void
}

function sendJson(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** 与网关 CLI 的 `normalizePrefix` 口径一致：空或 `/` 表示无前缀。 */
function normalizeGatewayPrefix(value: string | undefined): string {
  const trimmed = (value ?? '').trim()
  if (trimmed === '' || trimmed === '/') return ''
  return '/' + trimmed.replace(/^\/+|\/+$/gu, '')
}

function gatewayPath(prefix: string, path: string): string {
  return prefix === '' ? path : `${prefix}${path}`
}

/**
 * 预检本机网关控制状态：只发 GET，不触发任何变更。
 * @returns 网关控制接口可达且报告状态时为 true；失败抛错并带可读原因。
 */
function probeGatewayControl(socketPath: string, path: string, identityHeaders: Readonly<Record<string, string>>): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (error?: Error): void => {
      if (settled) return
      settled = true
      if (error === undefined) resolve()
      else reject(error)
    }
    const request = httpRequest({
      socketPath,
      path,
      method: 'GET',
      headers: { accept: 'application/json', 'x-requested-with': 'fetch', ...identityHeaders },
    }, (response) => {
      const status = response.statusCode ?? 0
      response.resume()
      response.on('error', () => { finish(new Error('gateway-control-response-error')) })
      response.on('end', () => {
        if (status === 200) finish()
        else finish(new Error(`gateway-control-status-${String(status)}`))
      })
    })
    request.setTimeout(GATEWAY_PROBE_TIMEOUT_MS, () => {
      request.destroy()
      finish(new Error('gateway-control-timeout'))
    })
    request.on('error', error => finish(error))
    request.end()
  })
}

/**
 * 向本机网关发出受管重启请求。
 *
 * 请求发出后旧 DSH Web 会被网关停止，本宿主到网关的连接可能随之断开，因此只
 * 关心请求是否已送出（error 在已送出后忽略）。任何网关侧失败由页面轮询超时反映。
 */
function triggerGatewayRestart(socketPath: string, path: string, identityHeaders: Readonly<Record<string, string>>): void {
  try {
    const request = httpRequest({
      socketPath,
      path,
      method: 'POST',
      headers: {
        'x-requested-with': 'fetch',
        'accept': 'application/json',
        'content-length': '0',
        ...identityHeaders,
      },
    }, (response) => {
      response.resume()
      response.on('error', () => undefined)
    })
    request.on('error', (error: unknown) => {
      console.error('[dsh-fnos] gateway restart request failed', error)
    })
    request.setTimeout(150_000, () => { request.destroy() })
    request.end()
  } catch (error) {
    console.error('[dsh-fnos] unable to request gateway restart', error)
  }
}

/**
 * 注册应用级重启路由（默认要求 DSH 登录态）。
 * @param ctx - 宿主上下文，需要 webServer；本地路径还需要 appExit 服务。
 * @param options - 测试注入。
 */
export function registerWebActionsRoutes(ctx: Context, options: WebActionsRouteOptions = {}): void {
  const env = options.env ?? process.env
  const argv = options.argv ?? process.argv
  let localRestarting = false

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_WEB_RESTART_ROUTE,
    handler: async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
      try {
        if (!isTrustedPluginRequest(req)) {
          sendJson(res, 403, { error: 'remote-web-origin-not-trusted' })
          return
        }
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method-not-allowed' })
          return
        }

        // TASK-103：按请求通道授权。经 fnOS 网关的请求要求平台管理员；
        // 反向代理/直连 DSH Web/本地独立 dsh web 以 DSH 登录态作为实例所有者。
        const access = resolvePluginRequestAccess(req, env)
        if (access.channel === 'gateway') {
          if (access.identity === undefined) {
            sendJson(res, 403, { error: 'platform-session-required', message: '需要经 fnOS 统一网关验证的完整平台身份' })
            return
          }
          if (!access.platformAdmin) {
            sendJson(res, 403, { error: 'administrator-required', message: '需要经 fnOS 统一网关验证的管理员会话' })
            return
          }
        }
        const gatewaySocket = env.GATEWAY_SOCKET?.trim() ?? ''
        if (gatewaySocket !== '') {
          // 网关通道转发已验证的平台身份，由网关控制面再次按平台管理员校验；
          // 所有者通道只带内部令牌，经受保护 Unix socket 走 DSH 实例所有者通道。
          const identity = access.identity
          const identityHeaders = access.channel === 'gateway' && identity !== undefined
            ? platformIdentityHeaders(identity)
            : controlTokenHeaders(env)
          const prefix = normalizeGatewayPrefix(env.GATEWAY_PREFIX ?? DEFAULT_GATEWAY_PREFIX)
          const statusPath = gatewayPath(prefix, WEB_CONTROL_STATUS_PATH)
          try {
            await probeGatewayControl(gatewaySocket, statusPath, identityHeaders)
          } catch (error) {
            sendJson(res, 503, {
              error: 'web-restart-unavailable',
              message: `fnOS 网关控制接口不可用：${errorMessage(error)}`,
            })
            return
          }
          const pid = options.pid ?? process.pid
          res.once('finish', () => {
            const timer = setTimeout(() => {
              triggerGatewayRestart(gatewaySocket, gatewayPath(prefix, WEB_CONTROL_RESTART_PATH), identityHeaders)
            }, GATEWAY_DISPATCH_DELAY_MS)
            timer.unref?.()
          })
          sendJson(res, 202, { ok: true, accepted: true, pid, action: 'gateway-restart' } satisfies FnosWebRestartResponse)
          return
        }

        const standalone = options.isStandalone ?? ((args: readonly string[]) => isStandaloneDshWebProcess({ argv: args }))
        if (!standalone(argv)) {
          sendJson(res, 409, {
            error: 'web-restart-unsupported',
            message: '当前运行环境没有可用的 DSH Web 重启机制',
          })
          return
        }
        const exit = options.requestExit ?? ctx.get('appExit') as ((code: number) => void) | undefined
        if (typeof exit !== 'function') {
          sendJson(res, 503, { error: 'web-restart-unavailable', message: '宿主未提供可用的退出接口' })
          return
        }
        const pid = options.pid ?? process.pid
        if (localRestarting) {
          sendJson(res, 202, { ok: true, accepted: true, pid, action: 'local-spawn' } satisfies FnosWebRestartResponse)
          return
        }
        const server = options.server ?? (ctx.webServer as unknown as { host?: string, port?: number })
        const spec = localRestartSpecFrom(server, { pid, argv })
        if (spec === undefined) {
          sendJson(res, 503, { error: 'web-restart-unavailable', message: '无法确认本地 DSH Web 的监听端口或启动命令' })
          return
        }
        const spawnHelper = options.spawnHelper ?? spawnLocalRestartHelper
        // 先占位再 await：并发的两个 POST 不能各自拉起一个助手。
        localRestarting = true
        try {
          await spawnHelper(spec)
        } catch (error) {
          localRestarting = false
          sendJson(res, 503, { error: 'web-restart-failed', message: `无法启动重启助手：${errorMessage(error)}` })
          return
        }
        res.once('finish', () => {
          setTimeout(() => {
            try { exit(0) } catch (error) { console.error('[dsh-fnos] appExit request failed', error) }
          }, 20)
        })
        sendJson(res, 202, { ok: true, accepted: true, pid, action: 'local-spawn' } satisfies FnosWebRestartResponse)
      } catch (error) {
        if (!res.writableEnded) {
          sendJson(res, 500, { error: 'web-restart-failed', message: errorMessage(error) })
        }
      }
    },
  }), 'dsh-fnos: web actions restart')
}
