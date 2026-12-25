/**
 * fnOS 原生目录选择器的共享侧栏分组。
 *
 * `team` 只让宿主在当前用户有权限时展示「团队文件」入口，不授予任何访问权。
 * SDK 要求可变 `string[]`，每次返回新数组，避免调用方改写其它入口的请求参数。
 */
const FNOS_SIDEBAR_GROUPS = [
  'myFiles',
  'team',
  'otherShare',
  'external',
  'remote',
  'favorites',
] as const

/** 供选择器直调与授权页共用的分组清单；顺序即宿主侧栏展示顺序。 */
export function createFnosSidebarGroups(): string[] {
  return [...FNOS_SIDEBAR_GROUPS]
}
