/**
 * 授权选择器的纯选择规则（FNOS-072）。
 *
 * 从组件中抽出，便于在不依赖浏览器组件库的单测环境中直接验证：
 * 选择类型（文件夹 / 文件 / 两者）与允许后缀决定某个条目是否可选。
 */

/** 可选择的条目类型：文件夹 / 文件 / 两者。 */
export type FnosAuthorizedPickerSelectionType = 'folder' | 'file' | 'both'

/** 把后缀列表规范化为小写且带前导点的形式；空项被忽略。 */
export function normalizeAllowedExtensions(extensions: readonly string[] | undefined): string[] {
  if (extensions === undefined) return []
  return extensions
    .map(item => item.trim().toLowerCase())
    .filter(item => item.length > 0)
    .map(item => (item.startsWith('.') ? item : `.${item}`))
}

/** 判断某个条目在当前选择类型与后缀约束下是否可选。 */
export function isPickerEntrySelectable(
  entry: { readonly kind: 'file' | 'directory', readonly path: string },
  selectionType: FnosAuthorizedPickerSelectionType,
  allowedExtensions: readonly string[],
): boolean {
  if (entry.kind === 'directory') return selectionType === 'folder' || selectionType === 'both'
  if (selectionType === 'folder') return false
  if (allowedExtensions.length === 0) return true
  const lower = entry.path.toLowerCase()
  return allowedExtensions.some(ext => lower.endsWith(ext))
}
