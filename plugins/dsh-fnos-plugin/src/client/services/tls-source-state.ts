/**
 * TLS 证书来源与保存完整性的纯函数（FNOS-076-09）。
 *
 * 不依赖 React 或浏览器，便于直接单测：去掉「沿用已安装的证书」后，
 * 来源只有 upload/nas/off，旧配置没有 `tlsSource` 时按上传处理并保留已有托管材料。
 */
import type { DshWebTlsSource } from '../../contracts/dsh-web-contract.ts'

/** TLS 证书来源：关闭、从电脑上传、从 NAS 授权目录选择。 */
export type TlsSource = 'off' | DshWebTlsSource

/** 从快照恢复上次保存的来源；旧配置缺省按上传处理。 */
export function restoredTlsSource(resolvedTls: boolean, storedSource?: DshWebTlsSource): TlsSource {
  if (!resolvedTls) return 'off'
  return storedSource === 'nas' ? 'nas' : 'upload'
}

/** 当前选择是否还不能保存：新选文件必须成对，未选新文件时要求已有托管材料就绪。 */
export function tlsSelectionIncomplete(input: {
  enabled: boolean
  hasExisting: boolean
  hasCert: boolean
  hasKey: boolean
}): boolean {
  if (!input.enabled) return false
  if (input.hasCert || input.hasKey) return !(input.hasCert && input.hasKey)
  return !input.hasExisting
}

/** 保存请求要携带的来源；关闭 TLS 时不携带，由服务端清除旧来源。 */
export function tlsSourceForSave(enabled: boolean, source: TlsSource): DshWebTlsSource | undefined {
  if (!enabled || source === 'off') return undefined
  return source
}
