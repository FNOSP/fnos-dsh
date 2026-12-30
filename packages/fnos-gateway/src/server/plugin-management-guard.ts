/**
 * 网关层的插件管理写接口统一保护（TASK-103）。
 *
 * fnOS 网关核心统一负责“经统一网关访问时的管理权限”，所有插件路由（包括
 * 本仓库插件和第三方插件）都不需要各自实现平台管理员判断。策略：
 * - 安全方法（GET/HEAD/OPTIONS）直接放行；
 * - 非 `/plugins` 命名空间且不在网关代理前缀白名单内的请求放行（核心 DSH `/api` 等）；
 * - 属于插件路由（`/plugins/...` 或网关自动发现/手填的插件前缀）的非安全方法：
 *   必须携带完整合法的平台身份且为平台管理员；
 * - 已知只读语义的 POST 路由（路径转换/校验、列表、文件读取、翻译等）按白名单放行，
 *   普通平台用户仍可使用。
 *
 * 该策略只作用于经 fnOS 统一网关的请求；反向代理、直连 DSH Web 与本地独立 dsh web
 * 不经过网关，由 DSH WebServer 登录态作为实例所有者，不受这里限制。
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { PathAllowlistStore } from './path-allowlist.js'
import { isPlatformAdministrator, readPlatformIdentity } from './platform-identity.js'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * 只读语义但使用 POST 的插件路由白名单。
 *
 * 新增只读 POST 接口时在此登记；未登记的插件写接口默认按管理操作要求平台管理员。
 * 业务插件不需要读取或实现这份白名单。
 */
export const READ_ONLY_POST_PATHS: ReadonlySet<string> = new Set([
  // fnOS 插件：路径转换/打开校验、授权目录列表/文件读取、依赖诊断、登录状态查询
  '/plugins/dsh-fnos/paths/convert',
  '/plugins/dsh-fnos/paths/open/validate',
  '/plugins/dsh-fnos/authorized-directories/entries',
  '/plugins/dsh-fnos/authorized-directories/read-file',
  '/plugins/dsh-fnos/dependency-repair/diagnose',
  '/plugins/dsh-fnos/account/login-state',
  '/fnos-plugins/present/resolve',
  // 连接器：文本翻译、MCP OAuth 状态查询、缓存刷新
  '/dsh-connector/translate',
  '/dsh-connector/connector/mcp-oauth/status',
  '/dsh-connector/refresh',
])

export interface PluginManagementGuardOptions {
  readonly pathAllowlist?: PathAllowlistStore | undefined
}

function requestPath(url: string | undefined): string {
  const raw = url ?? '/'
  const query = raw.indexOf('?')
  return query === -1 ? raw : raw.slice(0, query)
}

function matchesPrefix(path: string, prefix: string): boolean {
  if (prefix === '' || prefix === '/') return false
  return path === prefix || path.startsWith(`${prefix}/`)
}

/**
 * 判断请求是否命中插件路由（与网关代理前缀共用同一份自动/手动前缀快照）。
 * `/plugins` 是 DSH 插件宿主路由命名空间；客户端资源仅使用 GET，非安全方法
 * 属于插件宿主接口，因此整体纳入保护。
 */
export function isPluginRoutePath(path: string, prefixes: readonly string[]): boolean {
  if (path === '/plugins' || path.startsWith('/plugins/')) return true
  return prefixes.some(prefix => matchesPrefix(path, prefix))
}

/** 返回 `{ error }` 拒绝响应；只负责网关层插件管理权限，不改变业务插件实现。 */
export function pluginManagementGuard(options: PluginManagementGuardOptions) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const method = (req.method ?? 'GET').toUpperCase()
    if (SAFE_METHODS.has(method)) {
      next()
      return
    }
    const path = requestPath(req.url)
    if (method === 'POST' && READ_ONLY_POST_PATHS.has(path)) {
      next()
      return
    }
    const prefixes = options.pathAllowlist?.snapshot().paths ?? []
    if (!isPluginRoutePath(path, prefixes)) {
      next()
      return
    }
    const identity = readPlatformIdentity(req.headers)
    if (identity === undefined) {
      res.statusCode = 403
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: 'platform-session-required' }))
      return
    }
    if (!isPlatformAdministrator(identity)) {
      res.statusCode = 403
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: 'administrator-required' }))
      return
    }
    next()
  }
}
