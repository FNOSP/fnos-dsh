/**
 * 账号登录：把回调改道到本机 loopback，并在服务端完成换码。
 *
 * 背景与完整链路见 `contracts/account-login-contract.ts`。这里只做两件事：
 *
 * 1. **改写 callbackOrigin**：`deepseekAccount.startSignIn` 收到非 loopback 的
 *    回调地址（fnOS 网关地址）时，替换成 `http://127.0.0.1:<DSH 实际端口>`。
 *    本机访问（已是 loopback）原样透传，行为不变。
 * 2. **中继换码**：接收用户粘贴回来的 `code`/`state`，在服务端请求本机
 *    `/oauth/callback`，让官方完成 PKCE 交换。
 *
 * ## 端口为什么不能写死
 *
 * `webServer.port` 是运行时真实端口。写死 `3080` 会在 `--port` 改过之后让改写值
 * 与实际监听端口对不上，回调落到一个没人监听的地址上。
 *
 * ## 修改监听地址/端口后为什么仍能中继（FNOS-071）
 *
 * 回调 origin 必须保持回环（官方协议限制），但 DSH Web 现在默认只监听内网 IP，
 * 不再监听 127.0.0.1；因此服务端中继不能连 127.0.0.1，而要连**实际监听地址**，
 * 并在请求头里把 `Host` 写成 `127.0.0.1:<webServer.port>`，让官方已登记的
 * `webserver/request` 回调监听器认领它（它按 Host 匹配 callbackOrigin）。
 * TLS 启用时这一跳走 HTTPS（接受自签证书）；浏览器侧的回调 URL 仍是回环地址，
 * 用户粘贴后由这里完成服务端投递。
 *
 * ## 安全边界
 *
 * 中继只接受 `code`/`state` 两个具名参数，目标 URL 固定为本机回调路由。
 * **不接受调用方给 URL**——那会变成 SSRF 入口（可以让 NAS 去请求任意内网地址）。
 *
 * @module dsh-fnos/account-login-relay
 */

import { isTrustedPluginRequest } from '@tnnevol/dsh-plugin-kit'
import { managementDenial } from './platform-session.ts'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { getDshRuntimeVersion } from '@deepseek-ai/dsh-app-boot'
import {
  FNOS_ACCOUNT_LOGIN_CANCEL_ROUTE,
  FNOS_ACCOUNT_LOGIN_RELAY_ROUTE,
  FNOS_ACCOUNT_LOGIN_START_ROUTE,
  FNOS_ACCOUNT_LOGIN_STATE_ROUTE,
} from '../contracts/account-login-contract.ts'

/** 只接受 http + loopback 的回调地址。 */
const LOOPBACK_ORIGIN = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+$/

/** 宿主 Web 监听器的只读事实（来自 webServer 服务，不来自请求头）。 */
export interface AccountLoginListener {
  readonly host?: string | undefined
  readonly port?: number | undefined
  readonly protocol?: 'http:' | 'https:' | undefined
}

/** 服务端回调中继的目标：连接实际监听地址，Host 仍用回环权威。 */
export interface AccountCallbackRelayTarget {
  readonly host: string
  readonly port: number
  readonly secure: boolean
  readonly hostHeader: string
}

/**
 * 由宿主监听器事实计算回调中继目标（纯函数，便于测试）。
 *
 * - 连接地址取 `webServer.host`（实际绑定地址），端口取 `webServer.port`；
 * - `Host` 固定为 `127.0.0.1:<port>`，与官方回调监听器登记的 callbackOrigin 一致；
 * - `webServer.protocol === 'https:'` 时走 HTTPS，且接受用户自签证书。
 * @param listener - 宿主 Web 监听器事实。
 * @returns 目标；端口尚未就绪时返回 undefined。
 */
export function accountCallbackRelayTarget(listener: AccountLoginListener): AccountCallbackRelayTarget | undefined {
  const port = listener.port
  if (port === undefined || !Number.isSafeInteger(port) || port <= 0) return undefined
  const raw = (listener.host ?? '').trim()
  const unbracketed = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw
  let host: string
  if (unbracketed === '' || unbracketed === '0.0.0.0') host = '127.0.0.1'
  else if (unbracketed === '::') host = '::1'
  else host = unbracketed
  return {
    host,
    port,
    secure: listener.protocol === 'https:',
    hostHeader: `127.0.0.1:${port}`,
  }
}

/**
 * 把用户粘贴回来的 code/state 投递给官方已登记的回调监听器。
 *
 * 不跟随重定向：官方完成换码后的 302 是给浏览器的，服务端中继只读取状态码。
 * `callbackAuthority` 是本次登录尝试登记的 callbackOrigin 的权威（`host:port`）。
 * 官方回调监听器按 Host 精确匹配它；通过 SSH 端口转发以本机其他端口访问时，
 * 该权威的端口与 DSH 实际监听端口不同，所以需要传回来。缺省回退到
 * `127.0.0.1:<webServer.port>`。
 * @param listener - 宿主 Web 监听器事实。
 * @param code - 平台回调里的授权码。
 * @param state - 本次登录尝试的 state。
 * @param callbackAuthority - 本次尝试登记的 callbackOrigin 权威（可选）。
 * @returns 上游 `/oauth/callback` 的 HTTP 状态码。
 */
export function deliverAccountCallback(
  listener: AccountLoginListener,
  code: string,
  state: string,
  callbackAuthority?: string | undefined,
): Promise<number> {
  const target = accountCallbackRelayTarget(listener)
  if (target === undefined) return Promise.reject(new Error('web-port-unavailable'))
  const authority = callbackAuthority !== undefined && /^[^\s/\\?#@]+$/u.test(callbackAuthority) ? callbackAuthority : target.hostHeader
  const query = new URLSearchParams({ code, state }).toString()
  return new Promise<number>((resolve, reject) => {
    const request = (target.secure ? httpsRequest : httpRequest)({
      host: target.host,
      port: target.port,
      method: 'GET',
      path: `/oauth/callback?${query}`,
      headers: { host: authority },
      ...(target.secure ? { rejectUnauthorized: false } : {}),
      timeout: 15_000,
    }, (response) => {
      const status = response.statusCode ?? 0
      response.resume()
      resolve(status)
    })
    request.once('timeout', () => { request.destroy(new Error('account callback relay timed out')) })
    request.once('error', reject)
    request.end()
  })
}

/**
 * 账号服务实例上本模块用到的成员。
 *
 * 显式声明而不是直接用官方类型：这些是 `deepseekAccount` 服务在运行时的真实
 * 形状，官方没有导出对应的公开类型，用结构描述可以让「接口变了」在编译期暴露。
 */
export interface AccountServiceLike {
  startSignIn: (client: unknown, callbackOrigin: string, source: string) => Promise<unknown>
  getState: () => Promise<unknown>
  /** 官方按 attemptId 取消指定登录尝试（`cancelSignIn(attemptId)`）。 */
  cancelSignIn?: (attemptId: string) => Promise<unknown>
  /** 仅用于兼容旧版/测试替身的无参取消方法。 */
  cancel?: () => Promise<unknown>
}

/**
 * 取消当前进行中的官方登录尝试。
 *
 * 官方服务只暴露 `cancelSignIn(attemptId)`：要先从 `getState()` 读到当前 attempt 的 id，
 * 再按 id 取消。旧实现直接调用不存在的 `service.cancel?.()`，可选链让调用静默成功，
 * 残留尝试让下一次「登录」复用已取消/将过期的授权链接。没有进行中尝试时视为已取消。
 * @param account - 账号服务实例。
 */
export async function cancelCurrentAccountAttempt(account: AccountServiceLike): Promise<void> {
  if (typeof account.cancelSignIn === 'function') {
    const state = await account.getState() as { attempt?: { id?: unknown } } | undefined
    const id = state?.attempt?.id
    if (typeof id === 'string' && id !== '') await account.cancelSignIn(id)
    return
  }
  await account.cancel?.()
}

/**
 * 解析某次尝试里的授权页地址。
 *
 * 官方 `startSignIn` 返回时 `phase` 还是 `initializing`、`authorizeUrl` 尚未生成，
 * 所以要先等状态推进到 `waiting-browser`。这里用轮询，不猜内部事件。
 *
 * @param account - 账号服务实例。
 * @param timeoutMs - 最长等待时间。
 * @returns 授权页地址；超时返回 `undefined`。
 */
async function waitForAuthorizeUrl(
  account: AccountServiceLike,
  timeoutMs = 15_000,
): Promise<string | undefined> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const state = await account.getState() as { attempt?: { phase?: string, authorizeUrl?: string } } | undefined
      const attempt = state?.attempt
      if (attempt?.phase === 'waiting-browser' && typeof attempt.authorizeUrl === 'string' && attempt.authorizeUrl !== '') {
        return attempt.authorizeUrl
      }
      // 已经失败或取消：不再等，交给调用方报错。
      if (attempt?.phase === 'failed' || attempt?.phase === 'cancelled') return undefined
    } catch {
      // 状态读取失败不是致命错误，继续重试到超时即可。
    }
    await new Promise(resolve => setTimeout(resolve, 300))
  }
  return undefined
}

/**
 * 给账号服务装上 origin 改写。
 *
 * @param account - 账号服务实例。
 * @param resolveOrigin - 由传入 origin 决定实际使用的回调 origin。
 * @returns 卸载函数。
 */
export function patchCallbackOrigin(
  account: AccountServiceLike,
  resolveOrigin: (origin: string) => string,
  onUsed?: (origin: string, result: unknown) => void,
): () => void {
  const original = account.startSignIn.bind(account)
  account.startSignIn = async (client, callbackOrigin, loginSource) => {
    const used = resolveOrigin(callbackOrigin)
    const result = await original(client, used, loginSource)
    onUsed?.(used, result)
    return result
  }
  return () => { account.startSignIn = original }
}

/**
 * 同源判定：只比 `host`，与插件其它路由保持同一口径。
 * @param req - 请求。
 * @returns 是否可信。
 */
function trusted(req: IncomingMessage): boolean { return isTrustedPluginRequest(req) }

/**
 * 读请求体。体积上限很小——这里只接受两条短字符串。
 * @param req - 请求。
 * @returns 解析后的 JSON；失败返回 undefined。
 */
async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk as Buffer
    size += buffer.length
    // 中继只需要 code/state，超过 8KB 一定是异常请求。
    if (size > 8 * 1024) return undefined
    chunks.push(buffer)
  }
  if (size === 0) return undefined
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
}

function send(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

/**
 * 注册账号登录相关路由，并安装回调地址改写。
 *
 * @param ctx - 宿主上下文（需已注入 `webServer`）。
 */
export function registerAccountLoginRelay(ctx: Context): void {
  /** 当前官方回调 origin；端口在宿主重启后由注入的 ctx 读新值，不写死。 */
  const loopbackOrigin = (): string | undefined => {
    const port = ctx.webServer.port
    return port !== undefined && Number.isSafeInteger(port) && port > 0 ? `http://127.0.0.1:${port}` : undefined
  }
  /** 本次登录尝试实际登记的 callbackOrigin 权威（用于中继请求的 Host 头，兼容 SSH 本地端口）。 */
  let attemptCallbackAuthority: string | undefined
  let lastAttemptId: string | undefined
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_ACCOUNT_LOGIN_START_ROUTE,
    handler: async (req, res) => {
      if (!trusted(req)) return send(res, 403, { error: 'remote-web-origin-not-trusted' })
      if (req.method !== 'POST') return send(res, 405, { error: 'method-not-allowed' })
      const denial = managementDenial(req, process.env)
      if (denial !== undefined) return send(res, 403, { error: denial })
      const service = readAccountService()
      if (service === undefined) return send(res, 503, { error: 'account-service-unavailable' })
      try {
        /*
          由宿主发起，而不是等客户端点官方按钮。原因：客户端要「拦截官方登录」，
          而官方两个渲染点的显示条件互相牵制（`loginVisible && !onboarding`），
          从外部改不到。走这条路，官方界面可以完全不参与登录流程。
          第一个参数是官方 AccountClientMetadata（version/locale/timezoneOffsetSeconds），
          不是客户端来源字符串——传错会让平台客户端头拼装抛错。
        */
        const origin = loopbackOrigin()
        if (origin === undefined) return send(res, 503, { error: 'web-port-unavailable' })
        const acceptLanguage = typeof req.headers['accept-language'] === 'string' ? req.headers['accept-language'] : ''
        await service.startSignIn({
          version: getDshRuntimeVersion(),
          locale: /^zh/iu.test(acceptLanguage) || acceptLanguage === '' ? 'zh-CN' : 'en-US',
          timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
        }, origin, 'web')
        const authorizeUrl = await waitForAuthorizeUrl(service)
        send(res, 200, authorizeUrl === undefined ? { error: 'authorize-url-unavailable' } : { authorizeUrl })
      } catch (error) {
        send(res, 500, { error: 'start-sign-in-failed', message: error instanceof Error ? error.message : String(error) })
      }
    },
  }), 'dsh-fnos: account login start')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_ACCOUNT_LOGIN_RELAY_ROUTE,
    handler: async (req, res) => {
      if (!trusted(req)) return send(res, 403, { error: 'remote-web-origin-not-trusted' })
      if (req.method !== 'POST') return send(res, 405, { error: 'method-not-allowed' })
      const denial = managementDenial(req, process.env)
      if (denial !== undefined) return send(res, 403, { error: denial })
      const payload = await readJson(req) as { code?: unknown, state?: unknown } | undefined
      const code = typeof payload?.code === 'string' ? payload.code : ''
      const state = typeof payload?.state === 'string' ? payload.state : ''
      if (code === '' || state === '') return send(res, 400, { error: 'missing-code-or-state' })
      /*
        用户电脑上的 127.0.0.1 是打不开的，只有 NAS 自己把码交回账号服务。
        注意 DSH Web 可能只监听内网 IP（或已启用 TLS）：连接**实际监听地址**，
        但 Host 仍写回环权威 `127.0.0.1:<port>`，官方回调监听器按 Host 匹配
        callbackOrigin；连 127.0.0.1 在非回环监听下会 ECONNREFUSED。
      */
      const listener: AccountLoginListener = {
        host: ctx.webServer.host,
        port: ctx.webServer.port,
        protocol: ctx.webServer.protocol,
      }
      if (accountCallbackRelayTarget(listener) === undefined) return send(res, 503, { error: 'web-port-unavailable' })
      try {
        const upstreamStatus = await deliverAccountCallback(listener, code, state, attemptCallbackAuthority)
        send(res, 200, { ok: upstreamStatus >= 200 && upstreamStatus < 400, upstreamStatus })
      } catch (error) {
        send(res, 502, { error: 'callback-unreachable', message: error instanceof Error ? error.message : String(error) })
      }
    },
  }), 'dsh-fnos: account login relay')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_ACCOUNT_LOGIN_STATE_ROUTE,
    handler: async (req, res) => {
      if (!trusted(req)) return send(res, 403, { error: 'remote-web-origin-not-trusted' })
      const service = readAccountService()
      if (service === undefined) return send(res, 503, { error: 'account-service-unavailable' })
      try {
        const state = await service.getState() as { attempt?: { phase?: string, authorizeUrl?: string, id?: string } } | undefined
        const attempt = state?.attempt
        send(res, 200, {
          phase: attempt?.phase,
          authorizeUrl: attempt?.authorizeUrl,
          attemptId: attempt?.id,
        })
      } catch (error) {
        send(res, 500, { error: 'state-read-failed', message: error instanceof Error ? error.message : String(error) })
      }
    },
  }), 'dsh-fnos: account login state')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: FNOS_ACCOUNT_LOGIN_CANCEL_ROUTE,
    handler: async (req, res) => {
      if (!trusted(req)) return send(res, 403, { error: 'remote-web-origin-not-trusted' })
      if (req.method !== 'POST') return send(res, 405, { error: 'method-not-allowed' })
      const denial = managementDenial(req, process.env)
      if (denial !== undefined) return send(res, 403, { error: denial })
      const service = readAccountService()
      if (service === undefined) return send(res, 503, { error: 'account-service-unavailable' })
      try {
        await cancelCurrentAccountAttempt(service)
        lastAttemptId = undefined
        attemptCallbackAuthority = undefined
        send(res, 200, { ok: true })
      } catch (error) {
        send(res, 500, { error: 'cancel-failed', message: error instanceof Error ? error.message : String(error) })
      }
    },
  }), 'dsh-fnos: account login cancel')

  /*
    安装 origin 改写。

    `deepseekAccount` 不一定在插件加载时就绪（它由 DSH 自己的账号插件提供），
    所以用 `ctx.inject` 等到它出现再装，并在 effect 里登记卸载。
  */
  ctx.inject(['deepseekAccount'], child => {
    const service = (child as unknown as { deepseekAccount?: AccountServiceLike }).deepseekAccount
    if (service === undefined || typeof service.startSignIn !== 'function') return
    accountService = service
    child.effect(() => () => { accountService = undefined })
    // 端口不在此处捕获：每次发起登录时实时读取 webServer.port，避免监听端口变化后用过期的回环地址。
    const restore = patchCallbackOrigin(service, origin => (
      LOOPBACK_ORIGIN.test(origin) ? origin : loopbackOrigin() ?? origin
    ), (used, result) => {
      // 官方 startSignIn 在已有进行中尝试时会直接复用该尝试（不改 callbackOrigin）；
      // 只有确实开启了新尝试才更新权威，避免第二次调用来自 SSH 转发等不同来源时记错 Host。
      const attempt = (result as { attempt?: { id?: unknown } } | null | undefined)?.attempt
      const id = typeof attempt?.id === 'string' ? attempt.id : undefined
      if (id !== undefined && id === lastAttemptId && attemptCallbackAuthority !== undefined) return
      lastAttemptId = id
      try { attemptCallbackAuthority = new URL(used).host } catch { attemptCallbackAuthority = undefined }
    })
    child.effect(() => restore)
  })
}

/**
 * 当前可用的账号服务实例。
 *
 * **不能从路由 handler 里直接读 `ctx.deepseekAccount`**：那个属性只在
 * `ctx.inject(['deepseekAccount'], …)` 的子上下文里存在，根上下文的 `ctx` 上没有。
 * 第一版就是这么写的，结果路由一律回 400（DSH webserver 在 handler 抛错时的
 * 表现是空 body 的 400，不带任何错误信息）。
 *
 * 改为在注入回调里登记、在这里读取。
 */
let accountService: AccountServiceLike | undefined

/**
 * 读账号服务实例。
 *
 * @returns 服务实例；不可用时为 undefined。
 */
function readAccountService(): AccountServiceLike | undefined {
  return accountService !== undefined && typeof accountService.startSignIn === 'function'
    ? accountService
    : undefined
}
