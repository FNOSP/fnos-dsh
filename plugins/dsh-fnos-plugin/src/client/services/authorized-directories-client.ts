/** Browser-side API helpers for the fnOS authorized-directory route. */

import {
  FNOS_AUTHORIZED_CREATE_PATH,
  FNOS_AUTHORIZED_DELETE_ENTRY_PATH,
  FNOS_AUTHORIZED_DIRECTORIES_PATH,
  FNOS_AUTHORIZED_DIRECTORIES_PERSIST_PATH,
  FNOS_AUTHORIZED_ENTRIES_PATH,
  FNOS_AUTHORIZED_FILE_READ_PATH,
  FNOS_AUTHORIZED_FILE_READ_MAX_BYTES,
  FNOS_AUTHORIZED_RENAME_ENTRY_PATH,
  FNOS_PATH_CONVERSION_PATH,
  FNOS_PATH_OPEN_VALIDATION_PATH,
  type AuthorizedCreateKind,
  type AuthorizedDirectory,
  type AuthorizedEntry,
  type AuthorizedEntriesResponse,
  type AuthorizedFileReadResponse,
  type ReadablePath,
} from '../../contracts/authorized-directories-contract.ts'
import { log } from '../logger.ts'
import { resolveFnosRouteUrl } from './fnos-route-url.ts'

export interface AuthorizedDirectoriesResponse {
  directories?: unknown
  paths?: unknown
}

export interface ReadablePathsResponse {
  paths?: unknown
}

export interface AuthorizedEntriesResult {
  directory?: ReadablePath
  entries: AuthorizedEntry[]
  truncated: boolean
}

export class DirectoryRequestError extends Error {
  constructor(readonly code: string, message = code) {
    super(message)
    this.name = 'DirectoryRequestError'
  }
}

function requestHeaders(): HeadersInit {
  const headers: HeadersInit = { accept: 'application/json' }
  if (typeof navigator === 'object' && typeof navigator.language === 'string' && navigator.language.length > 0) {
    headers['accept-language'] = navigator.language
  }
  return headers
}

/** De-duplicate paths while keeping the Host response order. */
export function directoriesFromResponse(value: AuthorizedDirectoriesResponse): AuthorizedDirectory[] {
  const entries = Array.isArray(value.directories)
    ? value.directories
    : Array.isArray(value.paths) ? value.paths : []
  const seen = new Set<string>()
  return entries.flatMap(entry => {
    if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
      const path = typeof entry.path === 'string' ? entry.path : ''
      const semanticPath = typeof entry.semanticPath === 'string' ? entry.semanticPath : path
      const removable = entry.removable !== false
      if (path.length === 0 || semanticPath.length === 0 || seen.has(path)) return []
      seen.add(path)
      // `valid` 必须一起带上：Host 用它标注该目录是否仍在 fnOS 授权范围内。
      // 丢了这个字段，客户端会把每条目录都看成「无法判定」而永久降级。
      const valid = typeof entry.valid === 'boolean' ? entry.valid : undefined
      return [{ path, semanticPath, removable, ...(valid === undefined ? {} : { valid }) }]
    }
    if (typeof entry !== 'string' || entry.length === 0 || seen.has(entry)) return []
    seen.add(entry)
    return [{ path: entry, semanticPath: entry, removable: true }]
  })
}

export async function requestAuthorizedDirectories(): Promise<AuthorizedDirectory[]> {
  const response = await fetch(resolveFnosRouteUrl(FNOS_AUTHORIZED_DIRECTORIES_PATH), {
    headers: requestHeaders(),
    credentials: 'same-origin',
  })
  const value: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const code = typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
      ? value.error
      : `HTTP ${response.status}`
    throw new DirectoryRequestError(code)
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return []
  return directoriesFromResponse(value as AuthorizedDirectoriesResponse)
}

function entriesFromResponse(value: AuthorizedEntriesResponse): AuthorizedEntriesResult {  const seen = new Set<string>()
  const entries = Array.isArray(value.entries)
    ? value.entries.flatMap(entry => {
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return []
      const path = typeof entry.path === 'string' ? entry.path : ''
      const semanticPath = typeof entry.semanticPath === 'string' ? entry.semanticPath : path
      const kind = entry.kind === 'directory' || entry.kind === 'file' ? entry.kind : undefined
      if (path.length === 0 || semanticPath.length === 0 || kind === undefined || seen.has(path)) return []
      seen.add(path)
      return [{
        path,
        semanticPath,
        kind,
        /*
          **`removable` 必须透传。**

          宿主对应用共享目录（`@appshare` / `@apphome` / `@appdata` / `@appconf`）
          返回 `removable: false`，界面据此隐藏「删除」「重命名」。这里漏掉它，前端
          就只能按「可删」处理——实测右键菜单里那两项照常出现，点下去才拿到 409。

          缺省按 `true`（旧版宿主不带这个字段）。
        */
        ...(entry.removable === false ? { removable: false } : {}),
        ...(typeof entry.size === 'number' && Number.isFinite(entry.size) ? { size: entry.size } : {}),
        ...(typeof entry.modifiedAt === 'number' && Number.isFinite(entry.modifiedAt) ? { modifiedAt: entry.modifiedAt } : {}),
      }]
    })
    : []
  const directory = value.directory?.path !== undefined && value.directory.semanticPath !== undefined
    ? { path: value.directory.path, semanticPath: value.directory.semanticPath }
    : undefined
  return {
    ...(directory === undefined ? {} : { directory }),
    entries,
    truncated: value.truncated === true,
  }
}

/** List authorized roots or one authorized directory level without using the fnOS SDK picker. */
export async function requestAuthorizedEntries(path?: string): Promise<AuthorizedEntriesResult> {
  const response = await fetch(resolveFnosRouteUrl(FNOS_AUTHORIZED_ENTRIES_PATH), {
    method: 'POST',
    headers: { ...requestHeaders(), 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(path === undefined ? {} : { path }),
  })
  const value: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const code = typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
      ? value.error
      : `HTTP ${response.status}`
    throw new DirectoryRequestError(code)
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { entries: [], truncated: false }
  }
  return entriesFromResponse(value as AuthorizedEntriesResponse)
}

/**
 * 从 NAS 已授权目录读取一份小型文本文件（TLS 证书 / 私钥 PEM，FNOS-070）。
 *
 * 权限校验全部在 Host 侧（授权根 + 当前 NAS 用户 ACL + 大小上限 128 KiB）；
 * 这里只负责发请求并原样抛出错误码（`fnos-path-not-authorized`、
 * `fnos-path-not-found`、`fnos-file-too-large`、`fnos-file-not-authorized` 等）。
 * 返回内容仅用于交给本应用网关的 Web 参数保存接口或留在组件状态里，不写日志、
 * 不落本地存储、不回显在界面上。
 *
 * @param path - 授权目录内文件的内部路径。
 * @returns 文件路径、名称、大小与文本内容。
 */
export async function requestAuthorizedFileRead(path: string): Promise<AuthorizedFileReadResponse> {
  const response = await fetch(resolveFnosRouteUrl(FNOS_AUTHORIZED_FILE_READ_PATH), {
    method: 'POST',
    headers: { ...requestHeaders(), 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ path }),
  })
  const value: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const code = typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
      ? value.error
      : `HTTP ${response.status}`
    throw new DirectoryRequestError(code)
  }
  const record = typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
  const content = typeof record?.content === 'string' ? record.content : undefined
  const resultPath = typeof record?.path === 'string' ? record.path : ''
  const name = typeof record?.name === 'string' ? record.name : ''
  const size = typeof record?.size === 'number' && Number.isFinite(record.size) ? record.size : undefined
  if (content === undefined || resultPath.length === 0 || name.length === 0 || size === undefined || size > FNOS_AUTHORIZED_FILE_READ_MAX_BYTES) {
    throw new DirectoryRequestError('invalid-file-read-response')
  }
  return { path: resultPath, name, size, content }
}

/**
 * 在已授权目录内新建一个空目录或空文件。
 *
 * 与列举走同一条授权校验；这里只负责发请求并把宿主返回的错误码原样抛给 UI，
 * 让弹框能显示「已存在 / 权限不足 / 空间不足」这类可操作的原因，而不是
 * 统一的「失败」。
 */
export async function createAuthorizedEntry(
  parent: string,
  name: string,
  kind: AuthorizedCreateKind,
): Promise<AuthorizedEntry> {
  const response = await fetch(resolveFnosRouteUrl(FNOS_AUTHORIZED_CREATE_PATH), {
    method: 'POST',
    headers: { ...requestHeaders(), 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ parent, name, kind }),
  })
  const value: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const code = typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
      ? value.error
      : `HTTP ${response.status}`
    throw new DirectoryRequestError(code)
  }
  const entry = typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as { entry?: unknown }).entry
    : undefined
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    throw new DirectoryRequestError('invalid-create-response')
  }
  const record = entry as Record<string, unknown>
  const path = typeof record.path === 'string' ? record.path : ''
  const semanticPath = typeof record.semanticPath === 'string' ? record.semanticPath : path
  if (path.length === 0 || semanticPath.length === 0) throw new DirectoryRequestError('invalid-create-response')
  return { path, semanticPath, kind }
}

/**
 * 删除授权目录内的一个条目。
 *
 * 与新建对称：只把宿主返回的错误码原样抛给 UI，由弹框翻成可操作的原因。
 */
export async function deleteAuthorizedEntry(path: string): Promise<void> {
  log.info('[dsh-fnos][delete] request', { path })
  const response = await fetch(resolveFnosRouteUrl(FNOS_AUTHORIZED_DELETE_ENTRY_PATH), {
    method: 'POST',
    headers: { ...requestHeaders(), 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ path }),
  })
  log.info('[dsh-fnos][delete] response', { path, status: response.status })
  if (response.ok) return
  const value: unknown = await response.json().catch(() => undefined)
  const code = typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
    ? value.error
    : `HTTP ${response.status}`
  throw new DirectoryRequestError(code)
}

/**
 * 重命名授权目录内的一个条目。
 *
 * 与新建同一条授权校验；宿主返回的错误码原样抛给 UI，让弹框能显示
 * 「重名 / 权限不足 / 只读」这类可操作的原因。
 */
export async function renameAuthorizedEntry(path: string, name: string): Promise<AuthorizedEntry> {
  const response = await fetch(resolveFnosRouteUrl(FNOS_AUTHORIZED_RENAME_ENTRY_PATH), {
    method: 'POST',
    headers: { ...requestHeaders(), 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ path, name }),
  })
  const value: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const code = typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
      ? value.error
      : `HTTP ${response.status}`
    throw new DirectoryRequestError(code)
  }
  const entry = typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as { entry?: unknown }).entry
    : undefined
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    throw new DirectoryRequestError('invalid-rename-response')
  }
  const record = entry as Record<string, unknown>
  const nextPath = typeof record.path === 'string' ? record.path : ''
  const semanticPath = typeof record.semanticPath === 'string' ? record.semanticPath : nextPath
  const kind = record.kind === 'directory' || record.kind === 'file' ? record.kind : undefined
  if (nextPath.length === 0 || semanticPath.length === 0 || kind === undefined) {
    throw new DirectoryRequestError('invalid-rename-response')
  }
  return { path: nextPath, semanticPath, kind }
}

export function readablePathsFromResponse(value: ReadablePathsResponse): ReadablePath[] {
  if (!Array.isArray(value.paths)) return []
  const seen = new Set<string>()
  return value.paths.flatMap(entry => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return []
    const path = typeof entry.path === 'string' ? entry.path : ''
    const semanticPath = typeof entry.semanticPath === 'string' ? entry.semanticPath : path
    if (path.length === 0 || semanticPath.length === 0 || seen.has(path)) return []
    seen.add(path)
    return [{ path, semanticPath }]
  })
}

export async function requestReadablePaths(paths: readonly string[]): Promise<ReadablePath[]> {
  const response = await fetch(resolveFnosRouteUrl(FNOS_PATH_CONVERSION_PATH), {
    method: 'POST',
    headers: { ...requestHeaders(), 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ paths }),
  })
  const value: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const code = typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
      ? value.error
      : `HTTP ${response.status}`
    throw new DirectoryRequestError(code)
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return []
  return readablePathsFromResponse(value as ReadablePathsResponse)
}

/** Validate a path against the current fnOS ACL before opening it. */
export async function requestPathOpenAuthorization(path: string): Promise<void> {
  const response = await fetch(resolveFnosRouteUrl(FNOS_PATH_OPEN_VALIDATION_PATH), {
    method: 'POST',
    headers: { ...requestHeaders(), 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ path }),
  })
  const value: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const code = typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
      ? value.error
      : `HTTP ${response.status}`
    throw new DirectoryRequestError(code)
  }
}

/**
 * 持久化用户授权目录列表（FNOS-009-09）。
 *
 * 只在用户确实增删目录或校验剔除后调用；读取路径不写盘，避免一次加载就把
 * 实时查询到的共享路径误写进持久化记录。
 */
export async function requestPersistAuthorizedDirectories(paths: readonly string[]): Promise<string[]> {
  const response = await fetch(resolveFnosRouteUrl(FNOS_AUTHORIZED_DIRECTORIES_PERSIST_PATH), {
    method: 'POST',
    headers: { ...requestHeaders(), 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ paths }),
  })
  const value: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const code = typeof value === 'object' && value !== null && 'error' in value && typeof value.error === 'string'
      ? value.error
      : `HTTP ${response.status}`
    throw new DirectoryRequestError(code)
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return []
  const stored = (value as { paths?: unknown }).paths
  return Array.isArray(stored) ? stored.filter((item): item is string => typeof item === 'string') : []
}
