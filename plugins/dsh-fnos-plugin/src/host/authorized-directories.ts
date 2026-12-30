/** Host routes for fnOS application shared-directory ACLs. */

import { isTrustedPluginRequest } from '@tnnevol/dsh-plugin-kit'
import { managementDenial, pluginGatewayUserId, resolvePluginRequestAccess } from './platform-session.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { constants as fsConstants, createWriteStream, type Stats } from 'node:fs'
import { access, mkdir, readdir, readFile, realpath, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { posix } from 'node:path'
import { Writable } from 'node:stream'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { callFnOsApi, FnOsApiError } from '../api/fnos-api.ts'
import {
  FNOS_AUTHORIZED_CREATE_PATH,
  FNOS_AUTHORIZED_FILE_READ_MAX_BYTES,
  FNOS_AUTHORIZED_FILE_READ_PATH,
  FNOS_AUTHORIZED_DELETE_ENTRY_PATH,
  FNOS_AUTHORIZED_DIRECTORIES_DELETE_PATH,
  FNOS_AUTHORIZED_DIRECTORIES_PERSIST_PATH,
  FNOS_AUTHORIZED_ENTRIES_PATH,
  FNOS_AUTHORIZED_DIRECTORIES_PATH,
  FNOS_AUTHORIZED_RENAME_ENTRY_PATH,
  FNOS_PATH_CONVERSION_PATH,
  FNOS_PATH_OPEN_VALIDATION_PATH,
  type AuthorizedCreateKind,
  type AuthorizedCreateRequest,
  type AuthorizedCreateResponse,
  type AuthorizedDeleteRequest,
  type AuthorizedDirectory,
  type AuthorizedEntry,
  type AuthorizedEntriesResponse,
  type AuthorizedRenameRequest,
  type AuthorizedRenameResponse,
  type ReadablePath,
} from '../contracts/authorized-directories-contract.ts'
import { FNOS_SETTINGS_DOCUMENT_PATH } from '../contracts/settings-document-contract.ts'
import { FNOS_AUTHORIZED_DIRECTORIES_FIELD, type FnosSettings } from '../contracts/theme-contract.ts'
import { FNOS_SESSION_LOG_EXPORT_PATH, type FnosSessionLogExportRequest } from '../contracts/session-log-export-contract.ts'
import { readableFallbackPath } from '../contracts/path-display.ts'

export { readableFallbackPath } from '../contracts/path-display.ts'

const BODY_LIMIT = 64 * 1024

/**
 * DSH 自己导出 Session 日志的宿主路由。
 *
 * 官方 `session-log-export` 插件在 `/api` 上注册这条 route，返回 ZIP 流。
 * 这里**不能**改用某个注入服务：本插件早期版本走的是
 * `ctx.get('apiProxy').downloads.sessionLog(...)`，但全仓与上游 DSH 都没有
 * 任何插件提供 `apiProxy`，取值恒为 `undefined`，于是每次「导出到 NAS」都
 * 必然 503。改成回源请求这条真实存在的路由。
 */
const DSH_SESSION_LOG_EXPORT_PATH = '/api/session.export'

/** Paths removed during this process must not be reintroduced from a stale env snapshot. */
const removedAccessiblePaths = new Set<string>()

/** fnOS supplies user-authorized application paths through this variable. */
export const FNOS_ACCESSIBLE_PATHS_ENV = 'TRIM_DATA_ACCESSIBLE_PATHS'

/** fnOS supplies the application's declared shared data paths through this variable. */
export const FNOS_DATA_SHARE_PATHS_ENV = 'TRIM_DATA_SHARE_PATHS'

interface SharedAccessibleFolders {
  paths?: unknown
}

interface SharedAccessibleFolderDeleteResult {
  suc?: unknown
}

interface UserAclEntry {
  path?: unknown
  readable?: unknown
}

export interface UserAclResult {
  /** Whether fnOS returned a usable ACL response for the current user. */
  available: boolean
  /** Paths that fnOS says the current user can read. */
  readable: Set<string>
}

/** Injectable ACL checker used by the path validation tests. */
export type UserAclChecker = (
  req: IncomingMessage | undefined,
  paths: readonly string[],
  fallbackRoots?: readonly string[],
) => Promise<UserAclResult>

export interface PathValidationOptions {
  /** Override the application roots when validating in isolation. */
  roots?: readonly string[]
  /** Override the current-user ACL lookup when validating in isolation. */
  checkUserAcl?: UserAclChecker
}

export type PathValidationFailure =
  | 'fnos-path-not-authorized'
  | 'fnos-path-not-found'
  | 'fnos-path-not-readable'
  | 'fnos-user-permission-denied'
  | 'fnos-user-permission-unavailable'

export interface PathValidationResult {
  ok: boolean
  failure?: PathValidationFailure
}

interface ConvertedPath {
  path?: unknown
  semanticPath?: unknown
}

interface ConvertedPaths {
  status?: unknown
  result?: unknown
}

interface ConvertedPathsEnvelope {
  data?: unknown
  result?: unknown
}

const AUTHORIZED_ENTRIES_LIMIT = 500

class AuthorizedEntriesError extends Error {
  constructor(readonly code: string, readonly status: number, message = code) {
    super(message)
    this.name = 'AuthorizedEntriesError'
  }
}

function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name]
  return Array.isArray(value) ? value[0] : value
}

/**
 * 读取经 fnOS 统一网关可信转发的平台用户 uid（TASK-103）。
 *
 * 只有带有效网关信任标记且平台身份完整的请求才返回 uid；反向代理、直连 DSH Web
 * 与本地独立 dsh web 返回 `undefined`。客户端自设的 `X-Trim-Userid` 不再被采信。
 */
export function gatewayUserId(req: IncomingMessage | undefined, env: NodeJS.ProcessEnv = process.env): number | undefined {
  return req === undefined ? undefined : pluginGatewayUserId(req, env)
}

/**
 * 插件路由的同源/可信请求判定（FNOS-069 反馈迭代）。
 *
 * 委托 `@tnnevol/dsh-plugin-kit` 的 `isTrustedPluginRequest`，与 DSH 自身
 * `/api` 的信任栅栏（上游 `isTrustedApiRequest`）同一口径：拒绝 cross-site、
 * 带 Origin 时比较同权威、无 Origin 时由 Host 栅栏约束而不再要求回环对端。
 * 历史缺陷与安全边界见共享模块注释。
 */
export function isTrustedFnosRequest(req: IncomingMessage): boolean {
  // FNOS-069 反馈迭代：统一走 @tnnevol/dsh-plugin-kit 的上游同口径判定。
  // 旧实现在无 Origin 时要求对端回环；当监听地址为内网 IP 时网关到 DSH 的源地址是内网 IP，
  // 授权目录等路由于是 403，而自动反代接口走 DSH 自身栅栏正常。委托共享判定后两边对齐。
  return isTrustedPluginRequest(req)
}

function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(JSON.stringify(value))
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let body = ''
    let size = 0
    let finished = false
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => {
      if (finished) return
      size += Buffer.byteLength(chunk)
      if (size > BODY_LIMIT) {
        finished = true
        reject(new Error('request body is too large'))
        return
      }
      body += chunk
    })
    req.on('end', () => {
      if (finished) return
      finished = true
      try {
        resolve(JSON.parse(body) as unknown)
      } catch {
        reject(new Error('request body is not valid JSON'))
      }
    })
    req.on('error', error => {
      if (finished) return
      finished = true
      reject(error)
    })
  })
}

/** Normalize one fnOS volume path for display and exact delete matching. */
export function normalizeAuthorizedPath(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const path = value.trim()
  if (path.length === 0 || !path.startsWith('/') || path.includes('\0')) return undefined
  if (path === '/') return path
  return path.replace(/\/+$/u, '')
}

/** Normalize a path used for the open authorization boundary. */
export function normalizePathForAuthorization(value: unknown): string | undefined {
  const path = normalizeAuthorizedPath(value)
  if (path === undefined) return undefined
  return normalizeAuthorizedPath(posix.normalize(path))
}

/** Check a target path against authorized roots without confusing path prefixes. */
export function isPathWithinAuthorizedDirectory(pathValue: unknown, rootsValue: unknown): boolean {
  const path = normalizePathForAuthorization(pathValue)
  if (path === undefined) return false
  const roots = normalizeAuthorizedPaths(rootsValue).map(normalizePathForAuthorization).filter(
    (root): root is string => root !== undefined,
  )
  return roots.some(root => root === '/' || path === root || path.startsWith(`${root}/`))
}

/** Keep API order while removing malformed and duplicate paths. */
export function normalizeAuthorizedPaths(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const paths: string[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    const path = normalizeAuthorizedPath(entry)
    if (path === undefined || seen.has(path)) continue
    seen.add(path)
    paths.push(path)
  }
  return paths
}

function userAclEntries(value: unknown): UserAclEntry[] {
  if (Array.isArray(value)) return value.filter(
    (entry): entry is UserAclEntry => typeof entry === 'object' && entry !== null && !Array.isArray(entry),
  )
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return []
  const record = value as Record<string, unknown>
  for (const key of ['result', 'paths', 'data']) {
    const entries = userAclEntries(record[key])
    if (entries.length > 0) return entries
  }
  return []
}

function userAclResult(value: unknown): UserAclResult {
  const readable = new Set<string>()
  for (const entry of userAclEntries(value)) {
    if (entry.readable !== true) continue
    const path = normalizePathForAuthorization(entry.path)
    if (path !== undefined) readable.add(path)
  }
  return { available: true, readable }
}

/**
 * Check the current gateway user instead of treating an application ACL root
 * as proof that every user can read every child path.
 *
 * Direct localhost development requests do not carry a NAS user header. In
 * that case the real process-level fs check remains the only meaningful check
 * and the fnOS `openFile()` bridge is still the final host-side operation.
 */
export const checkCurrentUserAcl: UserAclChecker = async (req, paths, fallbackRoots = []) => {
  const access = req === undefined
    ? { channel: 'owner' as const, platformAdmin: false }
    : resolvePluginRequestAccess(req, process.env)
  const uid = access.identity?.userId
  const normalizedPaths = normalizeAuthorizedPaths(paths)
  if (normalizedPaths.length === 0) {
    return { available: true, readable: new Set(normalizedPaths) }
  }
  if (uid === undefined) {
    // 网关通道缺少/非法平台身份时失败关闭；非网关通道以 DSH 登录态作为实例所有者，
    // 仍由真实进程文件权限与 fnOS openFile 桥接做最终约束。
    if (access.channel === 'gateway') return { available: false, readable: new Set() }
    return { available: true, readable: new Set(normalizedPaths) }
  }
  try {
    const data = await callFnOsApi<unknown>('trim.file.checkUserACL', {
      uid,
      path: normalizedPaths.length === 1 ? normalizedPaths[0] : normalizedPaths,
    })
    return userAclResult(data)
  } catch (error: unknown) {
    console.warn('[dsh-fnos] unable to check current fnOS user ACL', error)
    // The fnOS runtime already supplies the paths visible to the application
    // through its environment. This is also the source used by the workspace
    // card when the shared-access API is unavailable. Keep the picker usable
    // during that same degraded state, but retain the application root and
    // filesystem checks instead of treating every path as readable.
    const declaredRoots = mergeAuthorizedPaths(
      fallbackRoots,
      accessiblePathsFromEnvironment(),
      dataSharePathsFromEnvironment(),
      defaultApplicationPathsFromEnvironment(),
    )
    if (declaredRoots.length > 0) {
      const readable = normalizedPaths.filter(path => isPathWithinAuthorizedDirectory(path, declaredRoots))
      console.warn('[dsh-fnos] using fnOS declared paths because the current-user ACL query failed')
      return { available: true, readable: new Set(readable) }
    }
    return { available: false, readable: new Set() }
  }
}

/** Parse a fnOS colon-separated path environment variable. */
export function splitPathEnvironment(value: unknown): string[] {
  if (typeof value !== 'string') return []
  return value.split(':').map(value => value.trim()).filter(value => value.length > 0)
}

/** Read user-authorized paths from the lifecycle environment and de-duplicate them. */
export function accessiblePathsFromEnvironment(env: NodeJS.ProcessEnv = process.env): string[] {
  return normalizeAuthorizedPaths(splitPathEnvironment(env[FNOS_ACCESSIBLE_PATHS_ENV]))
}

/** Read declared application data shares for display and de-duplicate them. */
export function dataSharePathsFromEnvironment(env: NodeJS.ProcessEnv = process.env): string[] {
  return normalizeAuthorizedPaths(splitPathEnvironment(env[FNOS_DATA_SHARE_PATHS_ENV]))
}

/**
 * Resolve the fnOS application-owned data paths for this app. The @app
 * installation directory is intentionally excluded: it is an application
 * implementation path, not a user-facing authorization root. The remaining
 * app-managed data paths are read-only defaults, just like @appshare, and do
 * not depend on a user selecting them through the ACL management card first.
 */
export function defaultApplicationPathsFromEnvironment(env: NodeJS.ProcessEnv = process.env): string[] {
  const appName = (env.TRIM_APPNAME ?? env.APPNAME ?? 'fn-deepseek-harness').trim() || 'fn-deepseek-harness'
  const candidates: string[] = [env.TRIM_PKGHOME].filter((value): value is string => typeof value === 'string')
  let volume = typeof env.TRIM_APPDEST_VOL === 'string' ? env.TRIM_APPDEST_VOL.trim().replace(/\/+$/u, '') : ''
  const knownPath = [env.TRIM_APPDEST, ...candidates]
    .filter((value): value is string => typeof value === 'string')
    .find(value => /^\/[^/]+\/@app(?:center|home|share|data|conf)?\/[^/]+$/u.test(value))
  if (volume.length === 0 && knownPath !== undefined) volume = knownPath.slice(0, knownPath.indexOf('/@app'))
  if (volume.length > 0) {
    for (const prefix of ['@apphome', '@appshare', '@appdata', '@appconf']) {
      candidates.push(`${volume}/${prefix}/${appName}`)
    }
  }
  return normalizeAuthorizedPaths(candidates)
}

/** Combine path sources without changing the first-seen order. */
export function mergeAuthorizedPaths(...values: unknown[]): string[] {
  return normalizeAuthorizedPaths(values.flatMap(value => Array.isArray(value) ? value : splitPathEnvironment(value)))
}

/** Keep a just-removed ACL out of the process-local merged configuration. */
export function markAuthorizedPathRemoved(value: unknown): void {
  const path = normalizeAuthorizedPath(value)
  if (path !== undefined) removedAccessiblePaths.add(path)
}

function requestLanguage(req: IncomingMessage): string {
  const value = header(req, 'accept-language')?.split(',')[0]?.trim().replace(/_/gu, '-')
  if (value !== undefined && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/u.test(value)) return value
  return 'en-US'
}

function convertedPathMap(value: unknown): Map<string, string> {
  const result = new Map<string, string>()
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return result
  const envelope = value as ConvertedPathsEnvelope
  const nested = typeof envelope.data === 'object' && envelope.data !== null && !Array.isArray(envelope.data)
    ? envelope.data as ConvertedPaths
    : undefined
  const entries = Array.isArray(envelope.result) ? envelope.result : nested?.result
  if (!Array.isArray(entries)) return result
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const path = normalizeAuthorizedPath((entry as ConvertedPath).path)
    const rawSemanticPath = (entry as ConvertedPath).semanticPath
    const semanticPath = typeof rawSemanticPath === 'string' ? rawSemanticPath.trim() : ''
    // A few older fnOS builds echo the internal path when the path scope is
    // missing. Do not treat that echo as a successful human-readable value.
    if (path !== undefined && semanticPath.length > 0 && semanticPath !== path) result.set(path, semanticPath)
  }
  return result
}

/** Pair internal paths with fnOS semantic paths, falling back per entry. */
export async function convertPathsForDisplay(pathsValue: unknown, language = 'en-US'): Promise<ReadablePath[]> {
  const paths = normalizeAuthorizedPaths(pathsValue)
  if (paths.length === 0) return []

  let convertedValue: unknown
  try {
    convertedValue = await callFnOsApi<ConvertedPaths>('trim.file.convertPath', {
      path: paths,
      language,
    })
  } catch (error: unknown) {
    // Keep file/dir insertion usable on older fnOS versions that do not expose
    // path conversion. The client can still retain the internal path safely.
    console.warn('[dsh-fnos] unable to convert selected fnOS paths', error)
  }

  const converted = convertedPathMap(convertedValue)
  return paths.map(path => ({
    path,
    semanticPath: converted.get(path) ?? readableFallbackPath(path, language),
  }))
}

/** Pair normalized internal paths with their fnOS user-facing semantic paths. */
export function buildAuthorizedDirectories(
  pathsValue: unknown,
  convertedValue: unknown,
  language = 'en-US',
  readOnlyPathsValue: unknown = [],
): AuthorizedDirectory[] {
  const paths = normalizeAuthorizedPaths(pathsValue)
  const readOnlyPaths = new Set(normalizeAuthorizedPaths(readOnlyPathsValue))
  const converted = convertedPathMap(convertedValue)
  return paths.map(path => ({
    path,
    semanticPath: converted.get(path) ?? readableFallbackPath(path, language),
    removable: !readOnlyPaths.has(path),
  }))
}

/**
 * Query the current ACL. The environment is a fallback for hosts that expose
 * the ACL to the app process but temporarily reject the read API; a successful
 * API response remains authoritative so a just-removed path is not resurrected
 * from a stale process environment.
 */
export async function loadAuthorizedDirectoryPaths(): Promise<string[]> {
  const environmentPaths = accessiblePathsFromEnvironment()
  try {
    const data = await callFnOsApi<SharedAccessibleFolders>('trim.file.getSharedAccessibleFolders')
    const apiPaths = normalizeAuthorizedPaths(data?.paths)
    for (const path of apiPaths) removedAccessiblePaths.delete(path)
    return mergeAuthorizedPaths(apiPaths, environmentPaths).filter(path => !removedAccessiblePaths.has(path))
  } catch (error: unknown) {
    if (environmentPaths.length === 0) throw error
    console.warn('[dsh-fnos] using TRIM_DATA_ACCESSIBLE_PATHS because the fnOS ACL query failed')
    return environmentPaths.filter(path => !removedAccessiblePaths.has(path))
  }
}

/**
 * 查询**当前用户**授权给本应用的目录（FNOS-009-10）。
 *
 * 与 `authorizeUserFile` 的关键区别：这是后端查询接口，**不弹确认框、不等
 * 用户操作**。官方文档把 `authorizeUserFile` 定义为「按已知路径重新申请
 * 授权」，调用会给用户弹出「申请访问以下文件」；用它做校验会让每次刷新
 * 列表都弹框，且返回值表达的是「这次申请的结果」而不是「当前是否仍有权限」。
 *
 * `uid` 是该接口的**必填**参数，指当前使用用户（浏览器用户），取自 fnOS 统一
 * 网关注入的 `X-Trim-Userid`。不要用 `TRIM_UID`——那是应用服务账号。
 *
 * @param uid - 当前用户 UID；缺失时无法查询。
 * @returns 用户授权目录；uid 缺失或查询失败时返回 `undefined`——表示**无法判定**，
 * 调用方必须保留目录而不是判为失效。
 */
export async function loadUserAuthorizedDirectoryPaths(uid: number | undefined): Promise<string[] | undefined> {
  if (uid === undefined) {
    console.warn('[dsh-fnos] no gateway user id; keeping every persisted entry')
    return undefined
  }
  try {
    const data = await callFnOsApi<SharedAccessibleFolders>('trim.file.getUserAccessibleFolders', { uid })
    return normalizeAuthorizedPaths(data?.paths)
  } catch (error: unknown) {
    console.warn('[dsh-fnos] unable to query user-authorized directories; keeping every persisted entry', error)
    return undefined
  }
}

async function readablePathStat(path: string): Promise<Stats | undefined> {
  try {
    const pathStat = await stat(path)
    const mode = pathStat.isDirectory() ? fsConstants.R_OK | fsConstants.X_OK : fsConstants.R_OK
    await access(path, mode)
    return pathStat
  } catch {
    return undefined
  }
}

async function existingAuthorizedRoots(rootsValue: unknown): Promise<string[]> {
  const roots = normalizeAuthorizedPaths(rootsValue)
  const resolved = await Promise.all(roots.map(async root => {
    try {
      const resolvedRoot = normalizePathForAuthorization(await realpath(root))
      if (resolvedRoot === undefined) return undefined
      const rootStat = await readablePathStat(resolvedRoot)
      return rootStat?.isDirectory() === true ? resolvedRoot : undefined
    } catch {
      return undefined
    }
  }))
  return resolved.filter((root): root is string => root !== undefined)
}

async function currentAuthorizedRoots(options: PathValidationOptions = {}): Promise<string[]> {
  if (options.roots !== undefined) return existingAuthorizedRoots(options.roots)
  return resolvedAuthorizedRoots()
}

async function validateReadableAuthorizedPath(
  req: IncomingMessage | undefined,
  path: string,
  roots: readonly string[],
  checkUserAcl: UserAclChecker,
): Promise<PathValidationResult> {
  let pathStat: Stats
  try {
    pathStat = await stat(path)
  } catch {
    return { ok: false, failure: 'fnos-path-not-found' }
  }
  try {
    const mode = pathStat.isDirectory() ? fsConstants.R_OK | fsConstants.X_OK : fsConstants.R_OK
    await access(path, mode)
  } catch {
    return { ok: false, failure: 'fnos-path-not-readable' }
  }
  if (!await isResolvedPathWithinAuthorizedRoots(path, roots)) {
    return { ok: false, failure: 'fnos-path-not-authorized' }
  }

  const userAcl = await checkUserAcl(req, [path], roots)
  if (!userAcl.available) return { ok: false, failure: 'fnos-user-permission-unavailable' }
  if (!userAcl.readable.has(path)) return { ok: false, failure: 'fnos-user-permission-denied' }
  return { ok: true }
}

/**
 * Validate a DSH file/directory target using all applicable permission layers:
 * the app's real shared roots, the process's actual fs access, and the
 * current NAS user ACL supplied by the unified gateway.
 */
export async function validatePathForOpen(
  pathValue: unknown,
  req?: IncomingMessage,
  options: PathValidationOptions = {},
): Promise<PathValidationResult> {
  const path = normalizePathForAuthorization(pathValue)
  if (path === undefined) return { ok: false, failure: 'fnos-path-not-authorized' }
  const roots = await currentAuthorizedRoots(options)
  return validateReadableAuthorizedPath(req, path, roots, options.checkUserAcl ?? checkCurrentUserAcl)
}

/** Backward-compatible boolean helper for callers that only need a verdict. */
export async function isAuthorizedPathForOpen(
  pathValue: unknown,
  req?: IncomingMessage,
): Promise<boolean> {
  return (await validatePathForOpen(pathValue, req)).ok
}

async function convertDirectories(paths: string[], language: string, readOnlyPaths: string[] = []): Promise<AuthorizedDirectory[]> {
  const readOnly = new Set(normalizeAuthorizedPaths(readOnlyPaths))
  const converted = await convertPathsForDisplay(paths, language)
  return converted.map(entry => ({ ...entry, removable: !readOnly.has(entry.path) }))
}

/**
 * 给每个**可移除**目录标注它是否仍在 fnOS 的授权范围内（FNOS-009-10）。
 *
 * 判定依据是两个**无交互**查询接口的返回集合：
 *
 * - `trim.file.getSharedAccessibleFolders`（管理员授权给应用的路径）
 * - `trim.file.getUserAccessibleFolders`（当前用户授权给应用的路径）
 *
 * 只读的应用共享路径不参与判定：它们由 fnOS 声明，不属于用户授权，标注
 * `valid` 没有意义。
 *
 * 集合来源不可用时（查询接口抛错）该目录的 `valid` 保持 `undefined`，表示
 * 「无法判定」。调用方必须保留这类目录——把「问不到」当成「没权限」会删掉
 * 用户的有效授权记录。
 *
 * @param directories - 已组装好的展示列表。
 * @param knownPaths - 两个查询接口合并出的有效路径集合；`undefined` 表示无法判定。
 * @returns 标注了 `valid` 的新列表。
 */
export function markAuthorizedDirectoryValidity(
  directories: AuthorizedDirectory[],
  knownPaths: readonly string[] | undefined,
): AuthorizedDirectory[] {
  if (knownPaths === undefined) return directories
  const known = new Set(knownPaths)
  return directories.map(directory => directory.removable
    ? { ...directory, valid: known.has(directory.path) }
    : directory)
}

/**
 * 持久化列表的读写入口。
 *
 * settings 是权威来源：这里的三个函数只负责在它与列表展示之间搬运数据，
 * 不建立第二份镜像文件——目录列表是纯插件侧数据，settings 已经提供原子写与
 * 升级保留，再加一层镜像只会多一个可能与权威源不一致的地方。
 */
export interface AuthorizedDirectoriesSettings {
  describe(): { ns: string, value: unknown }[]
  update(ns: string, patch: Record<string, unknown>): Promise<void>
}

/** 读取持久化的授权目录列表；字段缺失或非法时返回空列表。 */
export function readPersistedAuthorizedDirectories(settings: AuthorizedDirectoriesSettings, namespace: string): string[] {
  const descriptor = settings.describe().find(row => row.ns === namespace)
  const value = descriptor?.value as FnosSettings | undefined
  return normalizeAuthorizedPaths(value?.[FNOS_AUTHORIZED_DIRECTORIES_FIELD])
}

/** 写入持久化列表；保持首次出现顺序并去重。 */
export async function writePersistedAuthorizedDirectories(
  settings: AuthorizedDirectoriesSettings,
  namespace: string,
  pathsValue: unknown,
): Promise<string[]> {
  const paths = normalizeAuthorizedPaths(pathsValue)
  await settings.update(namespace, { [FNOS_AUTHORIZED_DIRECTORIES_FIELD]: paths })
  return paths
}

/**
 * 合并持久化列表与实时来源。
 *
 * 持久化项优先展示：实时查询失败时它们仍要出现在列表里（FNOS-009-09-AC-02）。
 * 实时来源里新增的路径照常合入展示，但不自动写入持久化——共享应用路径等
 * 只读项由 `readOnlyPaths` 承载。
 */
export function mergePersistedWithLive(
  persistedValue: unknown,
  liveValue: unknown,
  readOnlyValue: unknown = [],
): string[] {
  return mergeAuthorizedPaths(persistedValue, liveValue, readOnlyValue)
}

export async function loadAuthorizedDirectories(req: IncomingMessage): Promise<AuthorizedDirectory[]> {
  const readOnlyPaths = mergeAuthorizedPaths(dataSharePathsFromEnvironment(), defaultApplicationPathsFromEnvironment())
  let accessiblePaths: string[] = []
  try {
    accessiblePaths = await loadAuthorizedDirectoryPaths()
  } catch (error: unknown) {
    // The declared app share remains useful even when an older host does not
    // expose the live ACL query. Keep that display-only source available.
    if (readOnlyPaths.length === 0) throw error
    console.warn('[dsh-fnos] using TRIM_DATA_SHARE_PATHS because the fnOS ACL query failed', error)
  }
  // Keep configured shared paths visible in the management card even when a
  // volume is temporarily offline. Functional browsing/opening below still
  // requires the path to exist and be readable at the time of use.
  const paths = mergeAuthorizedPaths(accessiblePaths, readOnlyPaths)
  return convertDirectories(paths, requestLanguage(req), readOnlyPaths)
}

/**
 * 列表展示的合并入口：持久化列表优先，其次实时查询与只读共享路径。
 *
 * 与 `loadAuthorizedDirectories` 的区别是它接收已取到的实时结果，便于在
 * 实时查询失败时只回退到持久化列表，而不是让整页报错（FNOS-009-09-AC-02）。
 */
export async function loadAuthorizedDirectoriesWithPersisted(
  req: IncomingMessage,
  persistedValue: unknown,
  livePathsValue?: unknown,
): Promise<AuthorizedDirectory[]> {
  const readOnlyPaths = mergeAuthorizedPaths(dataSharePathsFromEnvironment(), defaultApplicationPathsFromEnvironment())
  const persisted = normalizeAuthorizedPaths(persistedValue)
  let livePaths: string[]
  if (livePathsValue === undefined) {
    try {
      livePaths = await loadAuthorizedDirectoryPaths()
    } catch (error: unknown) {
      if (persisted.length === 0 && readOnlyPaths.length === 0) throw error
      console.warn('[dsh-fnos] showing the persisted authorized directories because the fnOS ACL query failed', error)
      livePaths = []
    }
  } else {
    livePaths = normalizeAuthorizedPaths(livePathsValue)
  }
  const paths = mergePersistedWithLive(persisted, livePaths, readOnlyPaths)
  return convertDirectories(paths, requestLanguage(req), readOnlyPaths)
}

/**
 * 合并两个无交互查询接口的结果，得到「当前有效路径」集合。
 *
 * 任一接口失败时整体返回 `undefined`：此时无法区分「没权限」与「问不到」，
 * 调用方必须跳过剔除。
 */
async function knownAuthorizedPaths(req: IncomingMessage): Promise<string[] | undefined> {
  const [shared, user] = await Promise.all([
    loadAuthorizedDirectoryPaths(),
    loadUserAuthorizedDirectoryPaths(gatewayUserId(req)),
  ])
  if (user === undefined) return undefined
  return mergeAuthorizedPaths(shared, user)
}

function errorResponse(res: ServerResponse, error: unknown): void {
  if (error instanceof FnOsApiError && error.apiCode === 1) {
    json(res, 403, { error: 'fnos-authorized-directory-permission-denied' })
    return
  }
  json(res, 502, { error: 'fnos-authorized-directory-request-failed' })
}

function deletePath(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return normalizeAuthorizedPath((value as Record<string, unknown>).path)
}

function conversionPaths(value: unknown): string[] | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const valuePaths = (value as Record<string, unknown>).paths
  if (!Array.isArray(valuePaths)) return undefined
  return normalizeAuthorizedPaths(valuePaths)
}

function openPathValue(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return normalizePathForAuthorization((value as Record<string, unknown>).path)
}

function sessionLogExportRequest(value: unknown): FnosSessionLogExportRequest | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const sessionId = typeof record.sessionId === 'string' && record.sessionId.length > 0 && record.sessionId.length <= 256
    ? record.sessionId
    : undefined
  const directory = normalizePathForAuthorization(record.directory)
  return sessionId === undefined || directory === undefined ? undefined : { sessionId, directory }
}

function sessionLogExportFilename(sessionId: string): string {
  const safeId = sessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'session'
  return `dsh-session-${safeId}-${Date.now()}.zip`
}

/**
 * 回源拉取 DSH 自己导出的 Session 日志 ZIP。
 *
 * 请求打到本机 webServer 的 loopback 地址：官方 `session-log-export` 通过
 * `connection.fetch.register('/api/session.export')` 把 route 挂在 DSH 自己的
 * `/api` 上，宿主直接请求它比在本插件里重做 flush/打包/附件收集安全得多。
 *
 * 鉴权：`/api` 的信任判定放行 loopback（`isTrustedApiRequest` 对 loopback
 * Host 直接返回 true），但 browser-session 认证仍然需要 `dsh-auth-*` Cookie。
 * 因此把当前浏览器请求的 Cookie 原样转发给 loopback 上的 DSH；不能误以为
 * loopback 同时绕过了 browser-session 校验。
 *
 * @param ctx - 提供 webServer 的宿主上下文，用于取本机监听地址。
 * @param sessionId - 目标会话。
 * @param signal - 调用方中止信号，客户端断开时一并取消上游请求。
 * @param cookie - 当前浏览器请求的 Cookie，供 DSH browser-session 认证。
 */
export async function fetchSessionLogZip(
  ctx: Context,
  sessionId: string,
  signal: AbortSignal,
  cookie: string | undefined,
): Promise<Response> {
  const { host, port, protocol } = ctx.webServer as { host?: string, port?: number, protocol?: 'http:' | 'https:' }
  // 绑定通配地址时仍走 loopback：本机请求不需要经过对外网卡；绑定内网 IP 时直接连它。
  const address = host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host ?? '127.0.0.1'
  const scheme = protocol === 'https:' ? 'https' : 'http'
  const formatted = address.includes(':') && !address.startsWith('[') ? `[${address}]` : address
  const url = new URL(DSH_SESSION_LOG_EXPORT_PATH, `${scheme}://${formatted}:${String(port)}`)
  url.searchParams.set('sessionId', sessionId)
  url.searchParams.set('includeDescendants', 'true')
  const headers = cookie === undefined ? undefined : { cookie }
  // TLS 监听（FNOS-070）：内网/回环自签证书不做 CA 校验，这一跳只在本机内完成。
  if (scheme === 'https') {
    const { request: httpsRequest } = await import('node:https')
    return await new Promise<Response>((resolve, reject) => {
      const request = httpsRequest({
        host: address,
        port,
        method: 'GET',
        path: url.pathname + url.search,
        headers: { host: url.host, ...(headers ?? {}) },
        rejectUnauthorized: false,
        signal,
      }, (response) => {
        const chunks: Buffer[] = []
        response.on('data', chunk => { chunks.push(Buffer.from(chunk)) })
        response.on('end', () => {
          resolve(new Response(Buffer.concat(chunks), { status: response.statusCode ?? 0, headers: response.headers as HeadersInit }))
        })
      })
      request.on('error', reject)
      request.end()
    })
  }
  return fetch(url, { method: 'GET', ...(headers === undefined ? {} : { headers }), signal })
}

async function writeSessionLogResponse(response: Response, target: string, signal: AbortSignal): Promise<void> {
  if (!response.ok || response.body === null) {
    throw new Error(`session log export returned HTTP ${response.status}`)
  }
  const stream = createWriteStream(target, { flags: 'wx', mode: 0o600 })
  let completed = false
  try {
    await response.body.pipeTo(Writable.toWeb(stream), { signal })
    completed = true
  } finally {
    if (!completed) {
      stream.destroy()
      await unlink(target).catch(() => undefined)
    }
  }
}

/** Read the optional directory field used by the authorized-entry listing. */
function listingPathValue(value: unknown): string | undefined | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const raw = (value as Record<string, unknown>).path
  if (raw === undefined) return undefined
  return normalizePathForAuthorization(raw) ?? null
}

/**
 * 校验「新建条目」的请求体（FNOS-034）。
 *
 * 命名规则刻意保守：只允许**单段**名字，不接受任何路径分隔符，因此客户端
 * 无法用 `../` 或绝对路径把条目写到父目录之外。Host 侧随后还会独立校验父
 * 目录是否落在授权根内，两层互不依赖。
 *
 * 拒绝的字符是 Windows 与 fnOS 共享目录共有的禁名（`:` `*` `?` `"` `<` `>`
 * `|` 与控制字符）：NAS 上的共享目录常被 SMB 客户端访问，允许这些字符会造出
 * 在其它协议下打不开的条目。
 */
export function parseCreateRequest(value: unknown): AuthorizedCreateRequest | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const parent = normalizePathForAuthorization(record.parent)
  if (parent === undefined) return null
  const kind = record.kind
  if (kind !== 'directory' && kind !== 'file') return null
  const name = parseEntryName(record.name)
  return name === null ? null : { parent, name, kind }
}

/**
 * 校验单段条目名（新建与重命名共用）。
 *
 * 规则刻意保守：只允许**单段**名字，不接受任何路径分隔符，因此客户端无法用
 * `../` 或绝对路径把条目挪到父目录之外。Host 侧随后还会独立校验落点是否在
 * 授权根内，两层互不依赖。
 *
 * 拒绝的字符是 Windows 与 fnOS 共享目录共有的禁名（`:` `*` `?` `"` `<` `>`
 * `|` 与控制字符）：NAS 上的共享目录常被 SMB 客户端访问，允许这些字符会造出
 * 在其它协议下打不开的条目。
 */
function parseEntryName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  if (name.length === 0 || name.length > 255) return null
  // 单段名字：不含分隔符与控制字符，也不是 . 或 ..
  if (name === '.' || name === '..') return null
  if (/[/\\:*?"<>|]/u.test(name)) return null
  // 控制字符单独判定：直接把它写进字符类会触发 `no-control-regex`，
  // 而这里的目的恰恰是拒绝它们，用码点比较更直白也不会误伤可打印字符。
  for (const character of name) {
    if (character.codePointAt(0)! < 0x20) return null
  }
  return name
}

/**
 * 校验「删除条目」的请求体。
 *
 * 只接受绝对路径；真正的边界判定交给路由里的授权校验。这里不猜路径含义，
 * 避免把「相对路径」这类输入误当成合法目标。
 */
export function parseDeleteRequest(value: unknown): AuthorizedDeleteRequest | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const path = normalizePathForAuthorization((value as Record<string, unknown>).path)
  return path === undefined ? null : { path }
}

/**
 * 校验「重命名条目」的请求体。
 *
 * 路径与名字分别校验：路径只负责指向目标（边界由路由判定），名字必须是合法
 * 单段名。两者都不在此处猜测语义，避免把越权输入当成合法目标放行。
 */
export function parseRenameRequest(value: unknown): AuthorizedRenameRequest | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const path = normalizePathForAuthorization(record.path)
  if (path === undefined) return null
  const name = parseEntryName(record.name)
  return name === null ? null : { path, name }
}

async function resolvedAuthorizedRoots(): Promise<string[]> {
  let roots: string[]
  try {
    roots = mergeAuthorizedPaths(await loadAuthorizedDirectoryPaths(), dataSharePathsFromEnvironment(), defaultApplicationPathsFromEnvironment())
  } catch (error: unknown) {
    const shares = mergeAuthorizedPaths(dataSharePathsFromEnvironment(), defaultApplicationPathsFromEnvironment())
    if (shares.length === 0) throw error
    roots = shares
  }
  return existingAuthorizedRoots(roots)
}

async function isResolvedPathWithinAuthorizedRoots(path: string, roots: readonly string[]): Promise<boolean> {
  try {
    const resolvedPath = normalizePathForAuthorization(await realpath(path))
    if (resolvedPath === undefined) return false
    return roots.some(root => root === '/' || resolvedPath === root || resolvedPath.startsWith(`${root}/`))
  } catch {
    return false
  }
}

function authorizedEntriesErrorForValidation(result: PathValidationResult): AuthorizedEntriesError {
  switch (result.failure) {
    case 'fnos-path-not-found':
      return new AuthorizedEntriesError('authorized-directory-not-found', 404)
    case 'fnos-path-not-readable':
    case 'fnos-user-permission-denied':
      return new AuthorizedEntriesError('authorized-directory-not-readable', 403)
    case 'fnos-user-permission-unavailable':
      return new AuthorizedEntriesError('fnos-user-permission-check-unavailable', 503)
    default:
      return new AuthorizedEntriesError('fnos-path-not-authorized', 403)
  }
}

function sortAuthorizedEntries(entries: AuthorizedEntry[]): AuthorizedEntry[] {
  return entries.sort((left, right) => {
    if (left.kind !== right.kind) return left.kind === 'directory' ? -1 : 1
    return left.semanticPath.localeCompare(right.semanticPath, undefined, { numeric: true, sensitivity: 'base' })
  })
}

/**
 * List only existing, readable authorized roots or one authorized directory
 * level. The app ACL root is only the first boundary: every returned entry is
 * also checked with the real filesystem and, when the request came through
 * the fnOS gateway, the current user's ACL.
 */
export async function loadAuthorizedEntries(
  req: IncomingMessage,
  pathValue?: string,
): Promise<AuthorizedEntriesResponse> {
  const roots = await resolvedAuthorizedRoots()
  if (pathValue === undefined) {
    const userAcl = await checkCurrentUserAcl(req, roots, roots)
    if (!userAcl.available) {
      throw new AuthorizedEntriesError('fnos-user-permission-check-unavailable', 503)
    }
    const readableRoots = roots.filter(root => userAcl.readable.has(root))
    const readable = await convertPathsForDisplay(readableRoots, requestLanguage(req))
    /*
      标出哪些根目录是**只读**的。

      应用共享目录（`@appshare` / `@apphome` / `@appdata` / `@appconf`）由 fnOS
      框架管理，删不得也改不得名字。界面据 `removable` 隐藏「删除」「重命名」——
      不标的话用户点了只会拿到一条 409 失败提示。

      与 `convertDirectories` 用同一套来源，口径不分叉。
    */
    const readOnly = new Set(normalizeAuthorizedPaths(
      mergeAuthorizedPaths(dataSharePathsFromEnvironment(), defaultApplicationPathsFromEnvironment()),
    ))
    return {
      entries: readable.map(entry => ({
        ...entry,
        kind: 'directory' as const,
        removable: !readOnly.has(normalizePathForAuthorization(entry.path) ?? entry.path),
      })),
    }
  }

  const pathValidation = await validateReadableAuthorizedPath(req, pathValue, roots, checkCurrentUserAcl)
  if (!pathValidation.ok) throw authorizedEntriesErrorForValidation(pathValidation)
  const directoryStat = await stat(pathValue)
  if (!directoryStat.isDirectory()) {
    throw new AuthorizedEntriesError('authorized-path-not-directory', 400)
  }

  let children
  try {
    children = await readdir(pathValue, { withFileTypes: true })
  } catch {
    throw new AuthorizedEntriesError('authorized-directory-not-readable', 403)
  }

  const candidates: { path: string; kind: 'file' | 'directory'; size?: number; modifiedAt?: number }[] = []
  for (const child of children) {
    const childPath = normalizePathForAuthorization(posix.join(pathValue, child.name))
    if (childPath === undefined) continue
    try {
      const childStat = await readablePathStat(childPath)
      if (childStat === undefined) continue
      if (!await isResolvedPathWithinAuthorizedRoots(childPath, roots)) continue
      const candidate: { path: string; kind: 'file' | 'directory'; size?: number; modifiedAt?: number } = {
        path: childPath,
        kind: childStat.isDirectory() ? 'directory' : 'file',
        modifiedAt: childStat.mtimeMs,
      }
      if (childStat.isFile()) candidate.size = childStat.size
      candidates.push(candidate)
    } catch {
      // A disappearing or unreadable child should not make the whole picker
      // unusable; the next refresh will reconcile it.
    }
  }

  const userAcl = await checkCurrentUserAcl(req, candidates.map(entry => entry.path), roots)
  if (!userAcl.available) {
    throw new AuthorizedEntriesError('fnos-user-permission-check-unavailable', 503)
  }
  const readableCandidates = candidates.filter(entry => userAcl.readable.has(entry.path))
  const truncated = readableCandidates.length > AUTHORIZED_ENTRIES_LIMIT
  const selected = readableCandidates.slice(0, AUTHORIZED_ENTRIES_LIMIT)
  const readable = await convertPathsForDisplay([pathValue, ...selected.map(entry => entry.path)], requestLanguage(req))
  const readableByPath = new Map(readable.map(entry => [entry.path, entry.semanticPath]))
  return {
    directory: {
      path: pathValue,
      semanticPath: readableByPath.get(pathValue) ?? readableFallbackPath(pathValue, requestLanguage(req)),
    },
    entries: sortAuthorizedEntries(selected.map(entry => ({
      ...entry,
      semanticPath: readableByPath.get(entry.path) ?? readableFallbackPath(entry.path, requestLanguage(req)),
    }))),
    truncated,
  }
}

/**
 * Path conversion is a display helper, not an authorization bypass. Reject
 * arbitrary or stale paths before returning their semantic names.
 */
async function validatePathsForConversion(req: IncomingMessage, paths: readonly string[]): Promise<string[]> {
  const roots = await resolvedAuthorizedRoots()
  const userAcl = await checkCurrentUserAcl(req, paths, roots)
  if (!userAcl.available) {
    throw new AuthorizedEntriesError('fnos-user-permission-check-unavailable', 503)
  }
  let failure: PathValidationFailure | undefined
  for (const path of paths) {
    let pathStat: Stats
    try {
      pathStat = await stat(path)
    } catch {
      failure ??= 'fnos-path-not-found'
      continue
    }
    try {
      const mode = pathStat.isDirectory() ? fsConstants.R_OK | fsConstants.X_OK : fsConstants.R_OK
      await access(path, mode)
    } catch {
      failure ??= 'fnos-path-not-readable'
      continue
    }
    if (!await isResolvedPathWithinAuthorizedRoots(path, roots)) {
      failure ??= 'fnos-path-not-authorized'
      continue
    }
    if (!userAcl.readable.has(path)) {
      failure ??= 'fnos-user-permission-denied'
    }
  }
  if (failure !== undefined) throw authorizedEntriesErrorForValidation({ ok: false, failure })
  return [...paths]
}

/** Register fnOS settings/document and authorized-directory routes on the DSH Web profile. */
export function registerAuthorizedDirectoryRoutes(ctx: Context, options: { settingsNamespace?: string } = {}): void {
  const settingsNamespace = options.settingsNamespace
  ctx.effect(() => {
    const authorize = (req: IncomingMessage, res: ServerResponse): boolean => {
      if (isTrustedFnosRequest(req)) return true
      json(res, 403, { error: 'remote-web-origin-not-trusted' })
      return false
    }
    /** 管理写操作统一门槛：网关通道要求平台管理员，非网关通道为 DSH 实例所有者。 */
    const authorizeManagement = (req: IncomingMessage, res: ServerResponse): boolean => {
      const denial = managementDenial(req, process.env)
      if (denial === undefined) return true
      json(res, 403, { error: denial })
      return false
    }
    /**
     * Register one fnOS route behind a last-resort rejection guard.
     *
     * The DSH webserver answers any rejection escaping a route handler with a
     * bare empty `400`, which hides the cause from the browser and from the NAS
     * log. Each handler below still reports its own precise status; this wrapper
     * only makes a genuinely unexpected rejection diagnosable instead of blank.
     */
    const register = (route: {
      kind: 'exact'
      path: string
      handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
    }): (() => void) => ctx.webServer.register({
      ...route,
      handler: (req, res) => Promise.resolve(route.handler(req, res)).catch((error: unknown) => {
        console.error(`[dsh-fnos] route ${route.path} failed`, error)
        if (res.headersSent || res.writableEnded || res.destroyed) return
        json(res, 500, { error: 'fnos-route-failed' })
      }),
    })
    const routes = [
      register({
        kind: 'exact',
        path: FNOS_AUTHORIZED_DIRECTORIES_PATH,
        handler: async (req, res) => {
          if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' })
          if (!authorize(req, res)) return
          try {
            // 持久化列表优先：实时查询失败时仍要展示已保存的目录
            // （FNOS-009-09-AC-02），所以这里带着持久化项一起加载。
            const persisted = settingsNamespace === undefined
              ? []
              : readPersistedAuthorizedDirectories(
                ctx.settings as unknown as AuthorizedDirectoriesSettings,
                settingsNamespace,
              )
            const directories = await loadAuthorizedDirectoriesWithPersisted(req, persisted)
            // 权限校验用无交互的查询接口，不逐个路径申请授权（FNOS-009-10）：
            // 后者会给用户弹确认框，且返回值只说明「这次申请」的结果。
            json(res, 200, { directories: markAuthorizedDirectoryValidity(directories, await knownAuthorizedPaths(req)) })
          } catch (error: unknown) {
            errorResponse(res, error)
          }
        },
      }),
      register({
        kind: 'exact',
        path: FNOS_SETTINGS_DOCUMENT_PATH,
        handler: async (req, res) => {
          if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' })
          if (!authorize(req, res)) return
          try {
            const path = await ctx.settings.prepareDocument()
            if (path === undefined) return json(res, 404, { error: 'fnos-settings-document-unavailable' })
            json(res, 200, { path })
          } catch (error: unknown) {
            errorResponse(res, error)
          }
        },
      }),
      register({
        kind: 'exact',
        path: FNOS_SESSION_LOG_EXPORT_PATH,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!authorize(req, res)) return
          if (!authorizeManagement(req, res)) return
          // Everything from here on is inside one try: `readJsonBody` rejects on
          // a malformed or oversized body and `validatePathForOpen` can reject
          // while resolving authorized roots. Letting either escape would make
          // the webserver answer a bare empty 400 instead of the JSON error the
          // browser needs to explain the failure.
          let request: FnosSessionLogExportRequest | undefined
          try {
            request = sessionLogExportRequest(await readJsonBody(req))
          } catch {
            return json(res, 400, { error: 'invalid-session-log-export-request' })
          }
          if (request === undefined) return json(res, 400, { error: 'invalid-session-log-export-request' })

          let validation
          try {
            validation = await validatePathForOpen(request.directory, req)
          } catch (error: unknown) {
            errorResponse(res, error)
            return
          }
          if (!validation.ok) {
            const status = validation.failure === 'fnos-path-not-found' ? 404
              : validation.failure === 'fnos-user-permission-unavailable' ? 503
                : 403
            return json(res, status, { error: validation.failure })
          }
          try {
            const directoryStat = await stat(request.directory)
            if (!directoryStat.isDirectory()) return json(res, 409, { error: 'fnos-session-log-target-not-directory' })
            await access(request.directory, fsConstants.W_OK | fsConstants.X_OK)
          } catch {
            return json(res, 403, { error: 'fnos-session-log-target-not-writable' })
          }

          const abortController = new AbortController()
          const abort = (): void => { abortController.abort() }
          req.once('close', abort)
          const target = posix.join(request.directory, sessionLogExportFilename(request.sessionId))
          try {
            const response = await fetchSessionLogZip(ctx, request.sessionId, abortController.signal, req.headers.cookie)
            if (!response.ok) {
              return json(res, response.status >= 400 && response.status < 500 ? response.status : 500, {
                error: 'fnos-session-log-export-unavailable',
              })
            }
            await writeSessionLogResponse(response, target, abortController.signal)
            json(res, 201, { path: target })
          } catch (error: unknown) {
            if (!abortController.signal.aborted) {
              console.error('[dsh-fnos] session log NAS export failed', error)
              if (!res.writableEnded) json(res, 500, { error: 'fnos-session-log-export-failed' })
            }
          } finally {
            req.off('close', abort)
          }
        },
      }),
      register({
        kind: 'exact',
        path: FNOS_AUTHORIZED_DIRECTORIES_DELETE_PATH,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!authorize(req, res)) return
          if (!authorizeManagement(req, res)) return
          try {
            const path = deletePath(await readJsonBody(req))
            if (path === undefined) return json(res, 400, { error: 'invalid-authorized-directory-path' })
            // 与 GET 用同一条合并逻辑：持久化项也在可移除范围内，否则用户
            // 无法取消一个只存在于持久化记录里的目录。
            const persisted = settingsNamespace === undefined
              ? []
              : readPersistedAuthorizedDirectories(
                ctx.settings as unknown as AuthorizedDirectoriesSettings,
                settingsNamespace,
              )
            const current = await loadAuthorizedDirectoriesWithPersisted(req, persisted)
            const directory = current.find(candidate => candidate.path === path)
            if (directory === undefined) {
              return json(res, 409, { error: 'authorized-directory-not-found' })
            }
            if (!directory.removable) return json(res, 409, { error: 'authorized-directory-not-removable' })
            const result = await callFnOsApi<SharedAccessibleFolderDeleteResult>(
              'trim.file.delSharedAccessibleFolder',
              { path },
            )
            if (result?.suc === false) return json(res, 502, { error: 'fnos-authorized-directory-request-failed' })
            markAuthorizedPathRemoved(path)
            json(res, 200, { ok: true })
          } catch (error: unknown) {
            errorResponse(res, error)
          }
        },
      }),
      /**
       * 持久化授权目录列表（FNOS-009-09）。
       *
       * 客户端在校验剔除后回写剩余项；这里只接受合法绝对路径，写入失败时
       * 返回错误但**不清空**既有记录——遗留数据比丢数据安全（09-AC-03）。
       */
      register({
        kind: 'exact',
        path: FNOS_AUTHORIZED_DIRECTORIES_PERSIST_PATH,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!authorize(req, res)) return
          if (!authorizeManagement(req, res)) return
          if (settingsNamespace === undefined) return json(res, 503, { error: 'fnos-authorized-directories-unavailable' })
          try {
            const paths = conversionPaths(await readJsonBody(req))
            if (paths === undefined) return json(res, 400, { error: 'invalid-fnos-paths' })
            const stored = await writePersistedAuthorizedDirectories(
              ctx.settings as unknown as AuthorizedDirectoriesSettings,
              settingsNamespace,
              paths,
            )
            json(res, 200, { paths: stored })
          } catch (error: unknown) {
            errorResponse(res, error)
          }
        },
      }),
      register({
        kind: 'exact',
        path: FNOS_PATH_CONVERSION_PATH,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!authorize(req, res)) return
          try {
            const paths = conversionPaths(await readJsonBody(req))
            if (paths === undefined) return json(res, 400, { error: 'invalid-fnos-paths' })
            const validPaths = await validatePathsForConversion(req, paths)
            json(res, 200, { paths: await convertPathsForDisplay(validPaths, requestLanguage(req)) })
          } catch (error: unknown) {
            if (error instanceof AuthorizedEntriesError) {
              json(res, error.status, { error: error.code })
              return
            }
            errorResponse(res, error)
          }
        },
      }),
      register({
        kind: 'exact',
        path: FNOS_PATH_OPEN_VALIDATION_PATH,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!authorize(req, res)) return
          try {
            const path = openPathValue(await readJsonBody(req))
            if (path === undefined) return json(res, 400, { error: 'invalid-fnos-path' })
            const validation = await validatePathForOpen(path, req)
            if (!validation.ok) {
              const status = validation.failure === 'fnos-path-not-found' ? 404
                : validation.failure === 'fnos-user-permission-unavailable' ? 503
                  : 403
              return json(res, status, { error: validation.failure })
            }
            json(res, 200, { ok: true })
          } catch (error: unknown) {
            errorResponse(res, error)
          }
        },
      }),
      register({
        kind: 'exact',
        path: FNOS_AUTHORIZED_ENTRIES_PATH,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!authorize(req, res)) return
          try {
            const path = listingPathValue(await readJsonBody(req))
            if (path === null) return json(res, 400, { error: 'invalid-fnos-path' })
            json(res, 200, await loadAuthorizedEntries(req, path))
          } catch (error: unknown) {
            if (error instanceof AuthorizedEntriesError) {
              json(res, error.status, { error: error.code })
              return
            }
            errorResponse(res, error)
          }
        },
      }),
      /**
       * 从 NAS 已授权目录读取一份小型 PEM 文本文件（FNOS-070 反馈 2：TLS 证书来源选择）。
       *
       * 权限与已有读取路径同一套：真实路径落在授权根内、可读、当前 NAS 用户 ACL 通过；
       * 只接收普通文件且大小不超过 128 KiB。返回内容只经同源请求交给本应用网关的
       * Web 参数保存接口，不落日志、不写入插件配置。
       */
      register({
        kind: 'exact',
        path: FNOS_AUTHORIZED_FILE_READ_PATH,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!authorize(req, res)) return
          try {
            const body = await readJsonBody(req)
            const raw = typeof body === 'object' && body !== null && typeof (body as { path?: unknown }).path === 'string'
              ? (body as { path: string }).path
              : undefined
            const path = normalizePathForAuthorization(raw)
            if (path === undefined) return json(res, 400, { error: 'invalid-fnos-path' })
            const validation = await validatePathForOpen(path, req)
            if (!validation.ok) {
              const status = validation.failure === 'fnos-path-not-found' ? 404
                : validation.failure === 'fnos-user-permission-unavailable' ? 503
                  : 403
              return json(res, status, { error: validation.failure })
            }
            let fileStat
            try {
              fileStat = await stat(path)
            } catch {
              return json(res, 404, { error: 'fnos-path-not-found' })
            }
            if (!fileStat.isFile()) return json(res, 400, { error: 'fnos-path-not-file' })
            if (fileStat.size > FNOS_AUTHORIZED_FILE_READ_MAX_BYTES) return json(res, 413, { error: 'fnos-file-too-large' })
            let content: string
            try {
              content = await readFile(path, 'utf8')
            } catch {
              return json(res, 403, { error: 'fnos-path-not-readable' })
            }
            if (content.includes('\u0000')) return json(res, 400, { error: 'fnos-file-not-text' })
            json(res, 200, { path, name: posix.basename(path), size: fileStat.size, content })
          } catch (error: unknown) {
            if (error instanceof AuthorizedEntriesError) {
              json(res, error.status, { error: error.code })
              return
            }
            errorResponse(res, error)
          }
        },
      }),
      /**
       * 在已授权目录内新建空目录或空文件（FNOS-034）。
       *
       * 授权校验与读取列表**共用**同一条路径：父目录必须真实存在、可读可进入、
       * 落在授权根内，且当前 NAS 用户有权限。因此这条路由不会成为绕过授权的
       * 写入缝隙。
       *
       * 不覆盖已存在条目：`wx` / `mkdir` 的排他语义保证并发下也只有一个成功，
       * 已存在时返回 409 而不是静默覆盖用户数据。
       */
      register({
        kind: 'exact',
        path: FNOS_AUTHORIZED_CREATE_PATH,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!authorize(req, res)) return
          if (!authorizeManagement(req, res)) return
          try {
            const request = parseCreateRequest(await readJsonBody(req))
            if (request === null) return json(res, 400, { error: 'invalid-fnos-create-request' })
            const roots = await resolvedAuthorizedRoots()
            const parentValidation = await validateReadableAuthorizedPath(req, request.parent, roots, checkCurrentUserAcl)
            if (!parentValidation.ok) {
              return json(res, authorizedEntriesErrorForValidation(parentValidation).status, {
                error: authorizedEntriesErrorForValidation(parentValidation).code,
              })
            }
            const target = normalizePathForAuthorization(posix.join(request.parent, request.name))
            // 名字是单段且已排除分隔符，这里再确认一次落点仍在授权根内。
            if (target === undefined || !isPathWithinAuthorizedDirectory(target, roots)) {
              return json(res, 403, { error: 'fnos-path-not-authorized' })
            }
            try {
              if (request.kind === 'directory') await mkdir(target)
              else await writeFile(target, '', { flag: 'wx' })
            } catch (error: unknown) {
              const code = (error as { code?: unknown }).code
              if (code === 'EEXIST') return json(res, 409, { error: 'fnos-entry-exists' })
              if (code === 'EACCES' || code === 'EPERM') return json(res, 403, { error: 'fnos-create-permission-denied' })
              if (code === 'ENOSPC' || code === 'EDQUOT') return json(res, 507, { error: 'fnos-create-no-space' })
              if (code === 'EROFS') return json(res, 403, { error: 'fnos-create-read-only' })
              throw error
            }
            const entry: AuthorizedEntry = {
              path: target,
              semanticPath: (await convertPathsForDisplay([target], requestLanguage(req)))[0]?.semanticPath ?? target,
              kind: request.kind,
            }
            json(res, 200, { entry } satisfies AuthorizedCreateResponse)
          } catch (error: unknown) {
            errorResponse(res, error)
          }
        },
      }),
      /**
       * 删除授权目录内的一个条目（FNOS-034）。
       *
       * 破坏性操作，但边界与读取、新建一致：目标必须落在授权根内。额外加一条
       * **硬约束**：授权根本身不允许删除——用户删掉根等于把应用的数据目录整个
       * 抹掉，那不该由这个面板触发。
       */
      register({
        kind: 'exact',
        path: FNOS_AUTHORIZED_DELETE_ENTRY_PATH,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!authorize(req, res)) return
          if (!authorizeManagement(req, res)) return
          try {
            const request = parseDeleteRequest(await readJsonBody(req))
            if (request === null) return json(res, 400, { error: 'invalid-fnos-delete-request' })
            const roots = await resolvedAuthorizedRoots()
            if (!isPathWithinAuthorizedDirectory(request.path, roots)) {
              return json(res, 403, { error: 'fnos-path-not-authorized' })
            }
            // 授权根本身不可删：比对规范化后的根集合，避免用 `..` 或尾斜杠绕过。
            if (roots.some(root => normalizePathForAuthorization(root) === request.path)) {
              return json(res, 403, { error: 'fnos-delete-root-forbidden' })
            }
            const entryStat = await stat(request.path).catch(() => undefined)
            if (entryStat === undefined) return json(res, 404, { error: 'fnos-entry-not-found' })
            try {
              // 目录递归删除；文件只需 unlink 语义，`recursive` 对文件同样成立。
              await rm(request.path, { recursive: entryStat.isDirectory(), force: false })
            } catch (error: unknown) {
              const code = (error as { code?: unknown }).code
              if (code === 'EACCES' || code === 'EPERM') return json(res, 403, { error: 'fnos-delete-permission-denied' })
              if (code === 'ENOTEMPTY') return json(res, 409, { error: 'fnos-delete-not-empty' })
              if (code === 'EROFS') return json(res, 403, { error: 'fnos-delete-read-only' })
              if (code === 'EBUSY') return json(res, 409, { error: 'fnos-delete-busy' })
              throw error
            }
            json(res, 200, { ok: true })
          } catch (error: unknown) {
            errorResponse(res, error)
          }
        },
      }),
      /**
       * 重命名授权目录内的一个条目（文件或目录）。
       *
       * 边界与新建/删除一致：目标必须落在授权根内。额外两条：
       *
       * 1. 授权根本身不可改名——授权记录按路径登记，改名会让已持久化的记录
       *    指向一个不存在的路径。
       * 2. 目标名已存在时直接报错，不覆盖。POSIX 的 `rename` 会静默覆盖同名
       *    文件，那等于用一个改名动作销毁了另一份用户数据。
       */
      register({
        kind: 'exact',
        path: FNOS_AUTHORIZED_RENAME_ENTRY_PATH,
        handler: async (req, res) => {
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })
          if (!authorize(req, res)) return
          if (!authorizeManagement(req, res)) return
          try {
            const request = parseRenameRequest(await readJsonBody(req))
            if (request === null) return json(res, 400, { error: 'invalid-fnos-rename-request' })
            const roots = await resolvedAuthorizedRoots()
            if (!isPathWithinAuthorizedDirectory(request.path, roots)) {
              return json(res, 403, { error: 'fnos-path-not-authorized' })
            }
            if (roots.some(root => normalizePathForAuthorization(root) === request.path)) {
              return json(res, 403, { error: 'fnos-rename-root-forbidden' })
            }
            const entryStat = await stat(request.path).catch(() => undefined)
            if (entryStat === undefined) return json(res, 404, { error: 'fnos-entry-not-found' })
            const kind: AuthorizedCreateKind = entryStat.isDirectory() ? 'directory' : 'file'
            const target = normalizePathForAuthorization(posix.join(posix.dirname(request.path), request.name))
            if (target === undefined || !isPathWithinAuthorizedDirectory(target, roots)) {
              return json(res, 403, { error: 'fnos-path-not-authorized' })
            }
            const semanticPathFor = async (path: string): Promise<string> =>
              (await convertPathsForDisplay([path], requestLanguage(req)))[0]?.semanticPath ?? path
            // 名字没变：不调用文件系统，直接把当前条目回给调用方。
            if (target === request.path) {
              json(res, 200, { entry: { path: target, semanticPath: await semanticPathFor(target), kind } } satisfies AuthorizedRenameResponse)
              return
            }
            const existing = await stat(target).catch(() => undefined)
            if (existing !== undefined) return json(res, 409, { error: 'fnos-entry-exists' })
            try {
              await rename(request.path, target)
            } catch (error: unknown) {
              const code = (error as { code?: unknown }).code
              if (code === 'EACCES' || code === 'EPERM') return json(res, 403, { error: 'fnos-rename-permission-denied' })
              if (code === 'EROFS') return json(res, 403, { error: 'fnos-rename-read-only' })
              if (code === 'ENOENT') return json(res, 404, { error: 'fnos-entry-not-found' })
              if (code === 'EEXIST' || code === 'ENOTEMPTY') return json(res, 409, { error: 'fnos-entry-exists' })
              if (code === 'EBUSY') return json(res, 409, { error: 'fnos-rename-busy' })
              throw error
            }
            json(res, 200, { entry: { path: target, semanticPath: await semanticPathFor(target), kind } } satisfies AuthorizedRenameResponse)
          } catch (error: unknown) {
            errorResponse(res, error)
          }
        },
      }),
    ]
    return () => {
      for (const dispose of routes) dispose()
    }
  }, 'dsh-fnos: authorized directory routes')
}
