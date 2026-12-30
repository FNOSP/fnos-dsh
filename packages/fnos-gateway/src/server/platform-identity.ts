/**
 * fnOS 平台身份上下文与内部信任通道校验（TASK-101）。
 *
 * 信任边界：
 * - 平台身份只认飞牛统一网关完成会话校验后转发的 `X-Trim-Userid` /
 *   `X-Trim-Username` / `X-Trim-Isadmin`；三项必须齐全，任意缺失、重复或格式
 *   不合法都视为无身份。不能仅凭 `x-trim-isadmin` 或 `x-requested-with` 判定管理员。
 * - `X-Trim-*` 是 HTTP 头，本机进程和直连请求也能伪造；因此这里只负责解析
 *   「平台转发的身份」，是否可信由调用方按通道判断：
 *   - 网关控制端点：本机 DSH Web 插件调用特权操作时必须同时携带内部令牌；
 *   - 插件宿主路由：只信任网关代理写入的信任标记（覆盖客户端同名头）。
 * - 内部令牌由网关进程随机生成，只通过环境变量交给本机 DSH Web 子进程，
 *   浏览器无法获得。
 */
import { timingSafeEqual } from 'node:crypto'

export const PLATFORM_USERID_HEADER = 'x-trim-userid'
export const PLATFORM_USERNAME_HEADER = 'x-trim-username'
export const PLATFORM_ISADMIN_HEADER = 'x-trim-isadmin'
/** 网关代理转发到 DSH Web 时写入的身份信任标记（覆盖客户端同名头）。 */
export const GATEWAY_TRUST_HEADER = 'x-fnos-gateway-trust'
/** DSH Web 插件调用网关控制端点时携带的内部令牌。 */
export const GATEWAY_CONTROL_TOKEN_HEADER = 'x-fnos-control-token'
/** 网关传给 DSH Web 子进程、与插件共享的内部令牌环境变量。 */
export const GATEWAY_INTERNAL_TOKEN_ENV = 'FNOS_GATEWAY_INTERNAL_TOKEN'

/** 平台转发的身份上下文。 */
export interface PlatformIdentity {
  readonly userId: number
  readonly username: string
  readonly isAdmin: boolean
}

/**
 * 读取单个 HTTP 头的文本值；数组或空值视为未提供。
 */
export function headerText(headers: Record<string, string | string[] | undefined>, name: string): string | undefined {
  const value = headers[name]
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/**
 * 读取平台身份上下文。三个头必须同时存在且格式合法，否则返回 `undefined`。
 * `X-Trim-Isadmin` 只接受 `true` / `false`；重复头会被 Node 合并成带逗号的
 * 字符串，在这里被拒绝。
 */
export function readPlatformIdentity(headers: Record<string, string | string[] | undefined>): PlatformIdentity | undefined {
  const userIdText = headerText(headers, PLATFORM_USERID_HEADER)
  const username = headerText(headers, PLATFORM_USERNAME_HEADER)
  const isAdminText = headerText(headers, PLATFORM_ISADMIN_HEADER)?.toLowerCase()
  if (userIdText === undefined || username === undefined || isAdminText === undefined) return undefined
  if (!/^\d+$/u.test(userIdText)) return undefined
  const userId = Number(userIdText)
  if (!Number.isSafeInteger(userId) || userId < 0) return undefined
  if (isAdminText !== 'true' && isAdminText !== 'false') return undefined
  return { userId, username, isAdmin: isAdminText === 'true' }
}

/** 是否为平台管理员身份上下文；普通用户与缺失身份都返回 `false`。 */
export function isPlatformAdministrator(identity: PlatformIdentity | undefined): boolean {
  return identity?.isAdmin === true
}

/** 常量时间比较请求头值与期望令牌；任一方为空或不匹配都返回 `false`。 */
export function headerMatchesToken(value: string | string[] | undefined, expected: string | undefined): boolean {
  const token = expected?.trim()
  if (token === undefined || token === '') return false
  if (typeof value !== 'string') return false
  const supplied = value.trim()
  if (supplied === '') return false
  const expectedBuffer = Buffer.from(token, 'utf8')
  const suppliedBuffer = Buffer.from(supplied, 'utf8')
  return suppliedBuffer.length === expectedBuffer.length && timingSafeEqual(suppliedBuffer, expectedBuffer)
}

/** 当前进程由 fnOS 网关注入的内部令牌；本地独立运行时返回 `undefined`。 */
export function gatewayInternalToken(env: NodeJS.ProcessEnv): string | undefined {
  const token = env[GATEWAY_INTERNAL_TOKEN_ENV]?.trim()
  return token === undefined || token === '' ? undefined : token
}
