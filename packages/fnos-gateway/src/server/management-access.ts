/**
 * 插件宿主路由的请求通道与管理权限（TASK-103 / decision-016）。
 *
 * 权限按“当前请求实际经过哪条通道”解析，而不是按进程是否带 `GATEWAY_SOCKET`：
 * - 带有效 `x-fnos-gateway-trust`：请求来自 fnOS 统一网关，必须携带完整合法的
 *   `X-Trim-*` 平台身份；管理写操作要求平台管理员。
 * - 不带有效信任标记：请求来自反向代理、直连 DSH Web 或本地独立 dsh web，
 *   以 DSH WebServer 已完成的服务端登录态作为该 DSH 实例所有者；忽略客户端
 *   自设的任何 `X-Trim-*`。
 *
 * 该模块属于 fnOS 网关/插件核心，仅由 fnOS 插件宿主路由使用；业务插件不需要
 * 也不应该各自实现平台管理员判断。
 */
import type { IncomingMessage } from 'node:http'
import {
  GATEWAY_TRUST_HEADER,
  gatewayInternalToken,
  headerMatchesToken,
  readPlatformIdentity,
  type PlatformIdentity,
} from './platform-identity.js'

/** 请求通道：fnOS 统一网关，或非网关 DSH 实例所有者。 */
export type PluginRequestChannel = 'gateway' | 'owner'

/** 一次请求的访问上下文。 */
export interface PluginRequestAccess {
  readonly channel: PluginRequestChannel
  /** 仅网关通道且身份完整合法时存在。 */
  readonly identity?: PlatformIdentity
  readonly platformAdmin: boolean
}

/** 管理写操作被拒绝时的稳定错误码。 */
export type ManagementAccessError = 'platform-session-required' | 'administrator-required'

export type ManagementAccess =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly error: ManagementAccessError }

/**
 * 解析当前请求的通道与平台身份。没有有效网关信任标记时一律回落为 DSH 实例所有者，
 * 客户端自设的 `X-Trim-*` 与伪造的信任标记都被忽略。
 */
export function resolvePluginRequestAccess(
  req: Pick<IncomingMessage, 'headers'>,
  env: NodeJS.ProcessEnv,
): PluginRequestAccess {
  const token = gatewayInternalToken(env)
  const trustedGateway = token !== undefined && headerMatchesToken(req.headers[GATEWAY_TRUST_HEADER], token)
  if (!trustedGateway) return { channel: 'owner', platformAdmin: false }
  const identity = readPlatformIdentity(req.headers)
  return {
    channel: 'gateway',
    ...(identity === undefined ? {} : { identity }),
    platformAdmin: identity?.isAdmin === true,
  }
}

/**
 * 管理写操作的统一授权：
 * - 非网关 DSH 实例所有者：允许；
 * - 网关通道缺少/不完整平台身份：拒绝（platform-session-required）；
 * - 网关通道平台普通用户：拒绝（administrator-required）；
 * - 网关通道平台管理员：允许。
 */
export function managementAccess(req: Pick<IncomingMessage, 'headers'>, env: NodeJS.ProcessEnv): ManagementAccess {
  const access = resolvePluginRequestAccess(req, env)
  if (access.channel === 'owner') return { allowed: true }
  if (access.identity === undefined) return { allowed: false, error: 'platform-session-required' }
  if (!access.platformAdmin) return { allowed: false, error: 'administrator-required' }
  return { allowed: true }
}

/** 管理写操作拒绝码；允许时返回 `undefined`。 */
export function managementDenial(req: Pick<IncomingMessage, 'headers'>, env: NodeJS.ProcessEnv): ManagementAccessError | undefined {
  const access = managementAccess(req, env)
  return access.allowed ? undefined : access.error
}

/**
 * 仅从带有效网关信任标记的请求解析当前平台用户 uid；非网关请求返回 `undefined`。
 */
export function pluginGatewayUserId(req: Pick<IncomingMessage, 'headers'>, env: NodeJS.ProcessEnv): number | undefined {
  return resolvePluginRequestAccess(req, env).identity?.userId
}
