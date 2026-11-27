/**
 * 官方 `pluginManager` 服务的最小形状与取用方式。
 *
 * ## 为什么集中在这里
 *
 * 这个接口原先在四个模块里各写一份最小形状（`installed-plugins` 要 `listBundles`、
 * `plugin-install` 要 `updateBundle`/`removeBundle`、`plugin-toggle` 要
 * `setBundleEnabled`、`plugin-updates` 要 `listVersions`），取服务的那句
 * `ctx.get('pluginManager')` 也抄了两遍。
 *
 * 同一件事散在四处，改一处就会漂到另一处——这正是本仓库反复吃过的亏。
 *
 * ## 为什么方法都是可选的
 *
 * 宿主版本不同，暴露的方法也不同（`listBundles` 与 `updateBundle` 就是分批进的）。
 * 写成必需会逼调用方假设「一定存在」，而在老宿主上直接 `TypeError`；写成可选则
 * 让调用方显式判一下 `typeof manager.xxx === 'function'`，缺能力时退回本地实现。
 *
 * @module dsh-fnos/host/plugin-manager
 */

import type { Context } from '@deepseek-ai/cordis'

/** 一条 bundle 的安装状态（`listBundles` 的行）。 */
export interface BundleInfoLike {
  readonly name: string
  readonly installed: boolean
  readonly enabled: boolean
  readonly version?: string
  readonly official: boolean
  /**
   * 本地化的展示信息。
   *
   * 关键点：官方对**未安装但可发现**的 bundle（on-demand catalog entry）也会返回
   * 它——所以「还没装」的常驻卡片不必靠硬编码的标题与描述撑场面。
   */
  readonly meta?: PluginLocalizedMetaLike
  /** 未经翻译的 `description`；`meta` 缺失时的兜底。 */
  readonly description?: string
  /** 未安装时官方给出的可安装目标（`spec` 可直接交给 pnpm）。 */
  readonly installTarget?: { readonly spec: string, readonly version: string }
}

/** 可以是纯字符串，也可以是多语言映射（`en` 必有）。 */
export type LocalizedTextLike = string | { readonly en: string, readonly [locale: string]: string }

/** 官方给出的插件展示信息。 */
export interface PluginLocalizedMetaLike {
  readonly title?: LocalizedTextLike
  readonly description?: LocalizedTextLike
  /** 以 base64 data URL 给出的图标。 */
  readonly icon?: string
  /** 元数据解析失败的诊断；此时其余字段可能缺失，插件仍可管理。 */
  readonly error?: string
}

/**
 * 从本地化文本里取指定语言。
 *
 * 媒体语言标签可能是 `zh-CN`；官方映射里既有 `en` 也有 `zh-CN` 这类键，所以先试
 * 完整标签，再退到主语言（`zh`），最后退 `en`。
 *
 * @param text - 纯字符串或多语言映射。
 * @param locale - 期望语言。
 * @returns 文本；都没有时 `undefined`。
 */
export function localizedText(text: LocalizedTextLike | undefined, locale: string): string | undefined {
  if (text === undefined) return undefined
  if (typeof text === 'string') return text
  const exact = text[locale]
  if (typeof exact === 'string' && exact !== '') return exact
  const primary = locale.split('-')[0]
  if (primary !== undefined) {
    const loose = text[primary]
    if (typeof loose === 'string' && loose !== '') return loose
  }
  return text.en === '' ? undefined : text.en
}

/** 一个可安装版本（`listVersions` 的行）。 */
export interface PluginVersionLike {
  readonly version: string
  readonly prerelease: boolean
  readonly deprecated?: string
  readonly bundle: boolean
  /** 存在即表示运行中的 DSH 拒绝该版本（`engines.dsh` 或 peer 不满足）。 */
  readonly incompatible?: unknown
}

/** `listVersions` 的结果。 */
export type PluginVersionListLike =
  | { readonly status: 'listed', readonly versions: readonly PluginVersionLike[] }
  /** `not-updatable`：不是从 registry 解析的 profile 依赖（内置包、本地链接）。 */
  | { readonly status: 'refused', readonly problem: 'not-updatable' | 'not-found' | 'network' | 'unknown' }

/** 一次改动（`updateBundle` / `removeBundle` / `setBundleEnabled`）的结果。 */
export interface ChangeResultLike {
  readonly application: string
  /** `restart-required` 时的原因，如 `no-hmr`。 */
  readonly restartReason?: string
  readonly error?: { readonly code: string, readonly diagnostic?: string }
  /** pnpm 的输出；官方把它放在这里，是排障时唯一的真实材料。 */
  readonly packageResult?: { readonly output?: string, readonly exitCode?: number }
}

/** `updateBundle` 的结果：从哪个版本换到哪个，改动结论嵌在 `result` 里。 */
export interface PluginUpdateResultLike {
  readonly from: string
  readonly to: string
  readonly result: ChangeResultLike
  readonly restore?: ChangeResultLike
}

/** 官方插件管理服务的最小形状。 */
export interface PluginManagerLike {
  readonly listBundles?: () => Promise<BundleInfoLike[]>
  readonly listVersions?: (name: string) => Promise<PluginVersionListLike>
  readonly updateBundle?: (
    name: string,
    version: string,
    options?: { readonly requestId?: string },
  ) => Promise<PluginUpdateResultLike>
  /** 取消一次正在进行的安装；`not-running` 表示它已经结束了。 */
  readonly cancelInstall?: (requestId: string) => Promise<{ readonly status: string }>
  readonly removeBundle?: (name: string) => Promise<ChangeResultLike>
  readonly setBundleEnabled?: (name: string, enabled: boolean) => Promise<ChangeResultLike>
}

/**
 * 从上下文取官方插件管理服务。
 * @param ctx - 插件上下文。
 * @returns 服务或 `undefined`（老宿主、测试环境）。
 */
export function pluginManagerOf(ctx: Context | undefined): PluginManagerLike | undefined {
  if (ctx === undefined) return undefined
  return ctx.get('pluginManager') as PluginManagerLike | undefined
}