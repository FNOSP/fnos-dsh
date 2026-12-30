/**
 * 插件宿主路由的平台会话判定（TASK-101 / TASK-103）。
 *
 * 平台身份与请求通道判定统一收敛在 fnOS 网关核心：
 * 只有携带有效网关代理信任标记的请求才采信 `X-Trim-*` 平台身份；反向代理、
 * 直连 DSH Web 与本地独立 dsh web 以 DSH WebServer 已认证会话作为实例所有者。
 * 网关控制端点的特权操作由本机插件使用内部令牌调用，插件不自行补管理员头。
 * 业务插件（含三方插件）不需要各自实现这套判断，网关层会对所有插件路由统一兜底。
 */
import type { IncomingMessage } from 'node:http'
import {
  GATEWAY_CONTROL_TOKEN_HEADER,
  PLATFORM_ISADMIN_HEADER,
  PLATFORM_USERID_HEADER,
  PLATFORM_USERNAME_HEADER,
  gatewayInternalToken,
  type PlatformIdentity,
} from '../../../../packages/fnos-gateway/src/server/platform-identity.ts'
import {
  managementAccess,
  managementDenial,
  pluginGatewayUserId,
  resolvePluginRequestAccess,
  type ManagementAccess,
  type ManagementAccessError,
  type PluginRequestAccess,
  type PluginRequestChannel,
} from '../../../../packages/fnos-gateway/src/server/management-access.ts'

export {
  gatewayInternalToken,
  managementAccess,
  managementDenial,
  pluginGatewayUserId,
  resolvePluginRequestAccess,
  type ManagementAccess,
  type ManagementAccessError,
  type PluginRequestAccess,
  type PluginRequestChannel,
}

/**
 * 只信任经网关代理转发的平台身份：请求必须带有与内部令牌一致的信任标记，
 * 并同时携带完整合法的 `X-Trim-*` 身份上下文；否则返回 `undefined`。
 */
export function trustedPlatformIdentity(
  req: Pick<IncomingMessage, 'headers'>,
  env: NodeJS.ProcessEnv,
): PlatformIdentity | undefined {
  return resolvePluginRequestAccess(req, env).identity
}

/** 将已验证的平台身份转换为转发给网关控制端点的平台请求头。 */
export function platformIdentityHeaders(identity: PlatformIdentity): Record<string, string> {
  return {
    [PLATFORM_USERID_HEADER]: String(identity.userId),
    [PLATFORM_USERNAME_HEADER]: identity.username,
    [PLATFORM_ISADMIN_HEADER]: identity.isAdmin ? 'true' : 'false',
  }
}

/** 本机插件调用网关控制端点特权操作时附带的内部令牌头。 */
export function controlTokenHeaders(env: NodeJS.ProcessEnv): Record<string, string> {
  const token = gatewayInternalToken(env)
  return token === undefined ? {} : { [GATEWAY_CONTROL_TOKEN_HEADER]: token }
}
