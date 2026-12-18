/**
 * fnOS 运行环境识别（唯一判据）。
 *
 * 判定分两层，顺序不可颠倒：
 *
 * 1. **是否网关环境**：页面里存在应用网关注入的 `<base href="/app/<应用名>/">`。
 *    不是网关环境就是 `non-gateway`，不再按 SDK、UA 或 iframe 细分。
 * 2. **网关环境内的子环境**：以 `@trimjs/web-app` 初始化后的 SDK 标志为准：
 *
 * | 子环境 | isWeb | isStandaloneWeb |
 * | --- | --- | --- |
 * | `nas-iframe`（NAS iframe） | `true` | `false` |
 * | `nas-app`（NAS App） | `false` | `false` |
 * | `nas-web`（NAS Web 网关独立页） | `true` | `true` |
 *
 * SDK 的标志在 `init()`（异步）完成后才反映真实环境，因此 `classify*` 必须在
 * `await sdk.ready()` 之后调用。模块加载时同步读取只会得到初始值
 * （`isWeb=true`、`isStandaloneWeb=false`），那是错误的输入。
 *
 * @module dsh-fnos/services/environment
 */

/** 网关环境内的子环境。 */
export type FnosGatewayEnvironment = 'nas-iframe' | 'nas-app' | 'nas-web'

/** 全部运行环境：非网关环境或三种网关子环境。 */
export type FnosEnvironment = 'non-gateway' | FnosGatewayEnvironment

/** 供环境分类使用的最小 SDK 标志面。 */
export interface FnosEnvironmentFlags {
  /** web carrier 是否就绪；`false` 表示 SDK 走了 mobile / 原生宿主分支。 */
  readonly isWeb: boolean
  /** 是否不在宿主容器内（`window.parent === window`）。 */
  readonly isStandaloneWeb: boolean
}

/**
 * 是否网关环境：页面由 fnOS 应用网关托管。
 *
 * 应用网关会给 HTML 注入 `<base href="/app/<应用名>/">`；非网关页面（直连 DSH
 * Web 端口或本地 `dsh web`）没有这条注入。这是宏观两类的唯一判据。
 *
 * @returns 是否处于网关环境。
 */
export function isFnosGatewayEnvironment(): boolean {
  if (typeof document === 'undefined') return false
  const base = document.querySelector('base')?.href
  if (base === undefined) return false
  try {
    return new URL(base).pathname.startsWith('/app/')
  } catch {
    return false
  }
}

/**
 * 按 SDK 标志判定网关环境内的子环境。
 *
 * 调用方必须已确认页面是网关环境（或使用 {@link classifyFnosEnvironment}），
 * 并且已 `await sdk.ready()`。SDK 在 mobile / 原生宿主分支设置 `isWeb=false`
 * 且保持 `isStandaloneWeb=false`；此时属于 NAS App。
 *
 * @param flags - `await sdk.ready()` 之后的 `isWeb` / `isStandaloneWeb`。
 * @returns 网关环境内的子环境。
 */
export function classifyGatewayEnvironment(flags: FnosEnvironmentFlags): FnosGatewayEnvironment {
  if (!flags.isWeb) return 'nas-app'
  return flags.isStandaloneWeb ? 'nas-web' : 'nas-iframe'
}

/**
 * 结合网关判据与 SDK 标志给出最终环境。
 *
 * 非网关环境只返回 `non-gateway`，不读取 SDK 标志、也不继续细分。
 *
 * @param flags - `await sdk.ready()` 之后的 SDK 标志。
 * @returns 最终运行环境。
 */
export function classifyFnosEnvironment(flags: FnosEnvironmentFlags): FnosEnvironment {
  if (!isFnosGatewayEnvironment()) return 'non-gateway'
  return classifyGatewayEnvironment(flags)
}

/**
 * 宿主桥是否可用：仅 NAS iframe 与 NAS App 可用，NAS Web 独立页不可用。
 *
 * 非网关环境没有 fnOS 宿主能力。
 *
 * @param environment - 已解析的运行环境。
 * @returns 宿主桥是否可用。
 */
export function hasFnosHostBridge(environment: FnosEnvironment | undefined): boolean {
  return environment === 'nas-iframe' || environment === 'nas-app'
}

/**
 * 是否走 fnOS 授权页（`openAppAuth`）而不是宿主直调。
 *
 * 只有 NAS Web 网关独立页（`isWeb && isStandaloneWeb`）没有宿主桥，必须走授权页。
 *
 * @param environment - 已解析的运行环境。
 * @returns 是否走授权页路径。
 */
export function usesAppAuthFlow(environment: FnosEnvironment | undefined): boolean {
  return environment === 'nas-web'
}

/**
 * 是否显示文件管理器 / 打开目录入口。
 *
 * 入口跟随宿主桥：NAS iframe 与 NAS App 的宿主 API 可用，均显示并交由 SDK 的
 * `openFileManager` / `openFile` 执行；NAS Web 独立页没有宿主桥，非网关环境不是
 * fnOS，二者都不显示。
 *
 * @param environment - 已解析的运行环境。
 * @returns 是否显示入口。
 */
export function showsFnosFileManagerEntry(environment: FnosEnvironment | undefined): boolean {
  return hasFnosHostBridge(environment)
}
