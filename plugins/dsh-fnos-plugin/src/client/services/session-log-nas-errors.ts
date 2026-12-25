/** Session 日志导出弹框的错误分类文案（FNOS-086）。 */

import { DirectoryRequestError } from './authorized-directories-client.ts'
import { SessionLogExportRequestError } from './session-log-export-client.ts'

type NasErrorKey = 'sessionLogNasLoadFailed' | 'sessionLogNasExportFailed' | 'unavailable' | 'permissionDenied' | 'originNotTrusted'
type TranslateNasError = (key: NasErrorKey) => string

/**
 * 目录列举/读取失败时的用户可读原因。
 *
 * 环境无 fnOS 宿主权限、权限被拒或来源不可信时改用带说明的文案；保留未知错误
 * 的原始 message 便于诊断，无法得到消息时退回加载失败文案。
 */
export function describeSessionLogDirectoryLoadError(error: unknown, t: TranslateNasError): string {
  if (error instanceof DirectoryRequestError) {
    if (error.code === 'fnos-authorized-directory-request-failed'
      || error.code === 'fnos-user-permission-unavailable') return t('unavailable')
    if (error.code === 'fnos-authorized-directory-permission-denied'
      || error.code === 'fnos-user-permission-denied'
      || error.code === 'fnos-path-not-authorized') return t('permissionDenied')
    if (error.code === 'remote-web-origin-not-trusted') return t('originNotTrusted')
  }
  if (error instanceof Error && error.message.trim() !== '') return error.message
  if (typeof error === 'string' && error.trim() !== '') return error
  return t('sessionLogNasLoadFailed')
}

/**
 * 确认导出失败时的用户可读原因；不把权限/环境问题伪装成通用失败或成功。
 */
export function describeSessionLogNasExportError(error: unknown, t: TranslateNasError): string {
  if (error instanceof SessionLogExportRequestError) {
    if (error.code === 'fnos-path-not-authorized'
      || error.code === 'fnos-user-permission-denied'
      || error.code === 'fnos-authorized-directory-permission-denied') return t('permissionDenied')
    if (error.code === 'fnos-authorized-directory-request-failed'
      || error.code === 'fnos-user-permission-unavailable') return t('unavailable')
    if (error.code === 'remote-web-origin-not-trusted') return t('originNotTrusted')
  }
  return t('sessionLogNasExportFailed')
}
