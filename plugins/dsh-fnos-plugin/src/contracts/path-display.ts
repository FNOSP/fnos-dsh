/**
 * fnOS 内部路径的可读展示（纯函数，宿主与客户端共用）。
 *
 * 已存在的路径可由 fnOS 的路径转换接口给出精确的语义化路径；新上传但尚未保存的
 * 托管目标（`dsh-web-tls/server-cert.pem`）还不在磁盘上，转换接口会拒绝，因此
 * 需要与宿主回退规则一致的 `/volN` → `存储空间N` / `Storage N` 转换作兜底。
 */

/** 把 fnOS 内部 `/volN/...` 路径转为语义化路径；无法识别时原样返回。 */
export function readableFallbackPath(path: string, language: string): string {
  const volume = /^\/vol(\d+)(?:\/(.*))?$/u.exec(path)
  if (volume !== null) {
    const prefix = language.toLowerCase().startsWith('zh') ? `存储空间${volume[1]}` : `Storage ${volume[1]}`
    return volume[2] === undefined || volume[2].length === 0 ? prefix : `${prefix}/${volume[2]}`
  }
  if (path === '/') return language.toLowerCase().startsWith('zh') ? '根目录' : 'Root'
  return path
}

/** 托管 TLS 文件的固定位置（与网关 `dshWebTlsPaths` 结构一致）。 */
export interface TlsManagedPathsView {
  directory: string
  certPath: string
  keyPath: string
}

/** 两行展示用的语义化托管路径。 */
export interface TlsManagedDisplayPaths {
  cert: string
  key: string
}

/** 把快照里的托管 TLS 路径转为语义化展示；缺失时返回 undefined。 */
export function tlsManagedDisplayPaths(
  managed: TlsManagedPathsView | undefined,
  language: string,
): TlsManagedDisplayPaths | undefined {
  if (managed === undefined) return undefined
  return {
    cert: readableFallbackPath(managed.certPath, language),
    key: readableFallbackPath(managed.keyPath, language),
  }
}
