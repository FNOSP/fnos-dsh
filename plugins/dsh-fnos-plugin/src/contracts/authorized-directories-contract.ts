/** Browser/Host contract for fnOS shared-directory management. */

/** Settings namespace used to pair the Host namespace with the Client card. */
export const FNOS_AUTHORIZED_DIRECTORIES_SETTINGS_NAMESPACE = 'dsh-fnos-authorized-directories'

/** Same-origin route that lists the directories currently authorized for the app. */
export const FNOS_AUTHORIZED_DIRECTORIES_PATH = '/plugins/dsh-fnos/authorized-directories'

/** Same-origin route that removes one application directory ACL. */
export const FNOS_AUTHORIZED_DIRECTORIES_DELETE_PATH = '/plugins/dsh-fnos/authorized-directories/delete'

/** Same-origin route that persists the user-authorised directory list. */
export const FNOS_AUTHORIZED_DIRECTORIES_PERSIST_PATH = '/plugins/dsh-fnos/authorized-directories/persist'

/** Same-origin route that converts internal fnOS paths to readable paths. */
export const FNOS_PATH_CONVERSION_PATH = '/plugins/dsh-fnos/paths/convert'

/** Same-origin route that validates a DSH path before fnOS opens it. */
export const FNOS_PATH_OPEN_VALIDATION_PATH = '/plugins/dsh-fnos/paths/open/validate'

/** Same-origin route that lists one level below an authorized NAS directory. */
export const FNOS_AUTHORIZED_ENTRIES_PATH = '/plugins/dsh-fnos/authorized-directories/entries'

/**
 * Same-origin route that creates one new empty entry (folder or file) inside an
 * already-authorized directory.
 *
 * 这是本插件**唯一的新增类写操作**：删除授权目录走的是 fnOS 的 ACL 接口，
 * 而这里只是在用户已授权的目录内建条目，因此沿用同一套授权校验
 * （授权根包含 + 真实路径解析 + 当前 NAS 用户可读），不新增权限模型。
 */
export const FNOS_AUTHORIZED_CREATE_PATH = '/plugins/dsh-fnos/authorized-directories/create'

/**
 * Same-origin route that reads one small text file (TLS certificate / private key
 * PEM) from an authorized NAS directory for upload to the local gateway control
 * API. The file must be a regular file, readable by the current NAS user, inside
 * an authorized root, and no larger than {@link FNOS_AUTHORIZED_FILE_READ_MAX_BYTES}.
 */
export const FNOS_AUTHORIZED_FILE_READ_PATH = '/plugins/dsh-fnos/authorized-directories/read-file'

/** Maximum size of one file read through the authorized-file route (128 KiB). */
export const FNOS_AUTHORIZED_FILE_READ_MAX_BYTES = 128 * 1024

/** Request body of the authorized-file read route. */
export interface AuthorizedFileReadRequest {
  path: string
}

/** Response body of the authorized-file read route. */
export interface AuthorizedFileReadResponse {
  path: string
  name: string
  size: number
  content: string
}

/** Kind of entry the create route may add. */
export type AuthorizedCreateKind = 'directory' | 'file'

/** Request body of the create route. */
export interface AuthorizedCreateRequest {
  /** Authorized directory that will hold the new entry. */
  parent: string
  /** Single path segment; validated on the Host. */
  name: string
  kind: AuthorizedCreateKind
}

/** Successful create response. */
export interface AuthorizedCreateResponse {
  entry: AuthorizedEntry
}

/**
 * Same-origin route that deletes one entry (file or folder) inside an
 * already-authorized directory.
 *
 * 与新建同属「在已授权目录内改动条目」，因此复用同一套授权校验。区别在于这是
 * **破坏性**操作：只允许删除范围内的条目，且授权根本身不可删——否则用户一次
 * 误操作就可能把应用自己的数据目录删掉。
 */
export const FNOS_AUTHORIZED_DELETE_ENTRY_PATH = '/plugins/dsh-fnos/authorized-directories/delete-entry'

/** Request body of the delete-entry route. */
export interface AuthorizedDeleteRequest {
  /** Absolute path of the entry to remove. */
  path: string
}

/**
 * Same-origin route that renames one entry inside an already-authorized directory.
 *
 * 与新建/删除同属「在已授权目录内改动条目」，复用同一套授权校验。两条额外约束：
 *
 * 1. 授权根本身不可改名——授权记录按路径登记，改了名会让已持久化的授权指向
 *    一个不存在的路径。
 * 2. 目标名已存在时直接报错，不覆盖：`rename` 在 POSIX 下会静默覆盖同名文件，
 *    那等于用一个改名动作销毁了另一份用户数据。
 */
export const FNOS_AUTHORIZED_RENAME_ENTRY_PATH = '/plugins/dsh-fnos/authorized-directories/rename-entry'

/** Request body of the rename-entry route. */
export interface AuthorizedRenameRequest {
  /** Absolute path of the entry to rename. */
  path: string
  /** New single-segment name; validated on the Host. */
  name: string
}

/** Successful rename response carries the entry under its new path. */
export interface AuthorizedRenameResponse {
  entry: AuthorizedEntry
}

export interface AuthorizedDirectory {
  /** Internal fnOS path used by the Host side when removing the ACL. */
  path: string
  /** User-facing path returned by trim.file.convertPath. */
  semanticPath: string
  /** Shared application paths are display-only and cannot be removed here. */
  removable: boolean
  /**
   * 该目录是否仍在 fnOS 的授权范围内（FNOS-009-10）。
   *
   * 由 Host 侧用**无交互**的查询接口（`trim.file.getSharedAccessibleFolders`
   * 与 `trim.file.getUserAccessibleFolders`）比对得出，而不是逐个路径去
   * 「申请授权」——后者会弹出确认框并等待用户操作。
   *
   * `undefined` 表示**无法判定**（查询接口不可用）。此时必须保留目录，不能
   * 当成失效剔除：把「问不到」误判成「没权限」会删掉用户的有效授权。
   */
  valid?: boolean
}

export interface AuthorizedDirectoriesResponse {
  directories: AuthorizedDirectory[]
}

export interface ReadablePath {
  /** Internal fnOS path used by the Host and DSH reference codec. */
  path: string
  /** User-facing path returned by trim.file.convertPath. */
  semanticPath: string
}

export interface ReadablePathsResponse {
  paths: ReadablePath[]
}

export type AuthorizedEntryKind = 'file' | 'directory'

export interface AuthorizedEntry {
  /** Internal fnOS path used by DSH's reference codec. */
  path: string
  /** User-facing path returned by trim.file.convertPath. */
  semanticPath: string
  /** Whether the entry can be opened as a directory in the picker. */
  kind: AuthorizedEntryKind
  /** Optional file size supplied by the Host for a lightweight listing. */
  size?: number
  /** Optional modification timestamp in milliseconds. */
  modifiedAt?: number
  /**
   * 该项是否可删 / 可改名。缺省按**可删**处理（向后兼容旧版宿主）。
   *
   * 应用共享目录（`@appshare`、`@apphome`、`@appdata`、`@appconf`）由 fnOS 框架
   * 管理，属于只读路径：删不得、也改不得名字。界面对这些项要隐藏「删除」「重命名」，
   * 否则点下去只会得到一条失败提示。
   */
  removable?: boolean
}

export interface AuthorizedEntriesResponse {
  /** Directory represented by this listing; omitted for the authorized roots. */
  directory?: ReadablePath
  entries: AuthorizedEntry[]
  truncated?: boolean
}
