/**
 * 插件宿主路由的平台会话判定（TASK-101）。
 *
 * 管理员权限只来自飞牛统一网关完成会话校验后转发的平台身份
 * （`X-Trim-Userid` / `X-Trim-Username` / `X-Trim-Isadmin`）。这些头本身
 * 是 HTTP 头，直连 DSH Web 端口的请求也能伪造，因此插件只接受同时带有
 * 「网关代理信任标记」的请求：网关代理在转发到 DSH Web 时用内部令牌覆盖写入
 * 该标记，令牌只通过环境变量交给本机 DSH Web 子进程，浏览器无法获得。
 *
 * 网关控制端点的特权操作同样由本机插件使用内部令牌调用，并把已经验证过的
 * 平台身份头原样带给网关再次校验；插件不再自行补 `x-trim-isadmin`。
 */
import type { IncomingMessage } from 'node:http'
import {
  GATEWAY_CONTROL_TOKEN_HEADER,
  GATEWAY_INTERNAL_TOKEN_ENV,
  GATEWAY_TRUST_HEADER,
  PLATFORM_ISADMIN_HEADER,
  PLATFORM_USERID_HEADER,
  PLATFORM_USERNAME_HEADER,
  headerMatchesToken,
  readPlatformIdentity,
  type PlatformIdentity,
} from '../../../../packages/fnos-gateway/src/server/platform-identity.ts'

/** 当前网关进程注入 DSH Web 子进程的内部令牌；非网关环境没有该变量。 */
export function gatewayInternalToken(env: NodeJS.ProcessEnv): string | undefined {
  const token = env[GATEWAY_INTERNAL_TOKEN_ENV]?.trim()
  return token === undefined || token === '' ? undefined : token
}

/**
 * 只信任经网关代理转发的平台身份：请求必须带有与内部令牌一致的信任标记，
 * 并同时携带完整合法的 `X-Trim-*` 身份上下文；否则返回 `undefined`。
 */
export function trustedPlatformIdentity(
  req: Pick<IncomingMessage, 'headers'>,
  env: NodeJS.ProcessEnv,
): PlatformIdentity | undefined {
  const token = gatewayInternalToken(env)
  if (token === undefined) return undefined
  if (!headerMatchesToken(req.headers[GATEWAY_TRUST_HEADER], token)) return undefined
  return readPlatformIdentity(req.headers)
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
