/**
 * 「自定义插件索引」：检测官方插件市场是否启用，并一键写入两个推荐索引源。
 *
 * ## 依赖边界
 *
 * 索引源存在**官方插件市场自己的** settings 里（`@deepseek-ai/dsh-plugin-market`
 * 的 `indexes: string[]`，字段名与默认值见其 `Config`）。因此：
 *
 * - 市场没装 → 索引功能本身不存在，界面必须置灰并说明，而不是写一份没人读的配置；
 * - 市场装了 → 用 `ctx.settings.update('plugin-market', { indexes })` 写入。
 *
 * entry id `plugin-market` 由官方 bundle 的 `cordis.patch.yml` 固定（见
 * `dsh-experimental-plugin-market-bundle`），不是猜出来的。
 *
 * @module dsh-fnos/plugin-index-sources
 */

import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { resolveRepairEnvironment } from './dependency-repair.ts'
import { pluginManagerOf } from './plugin-manager.ts'
import type { PluginIndexSourceInfo } from '../contracts/gateway-proxy-contract.ts'

/** 官方插件市场的 settings entry id（由官方 bundle 固定）。 */
export const MARKET_ENTRY_ID = 'plugin-market'

/**
 * 提供「自定义插件索引」能力的官方 **bundle** 包名。
 *
 * 索引功能由它贡献（`plugin-market` 只是其中一条 entry）。因此「索引是否启用」
 * 等价于「这个 bundle 是否在 profile 的 `dsh.profile.bundles` 里」——与官方
 * `setBundleEnabled` 的判据一致，而不是看某个本地开关。
 */
export const MARKET_BUNDLE_NAME = '@deepseek-ai/dsh-experimental-plugin-market-bundle'

/**
 * 本插件推荐的两个索引源。
 *
 * 一个自有站点（跟随项目发布，可离线自建），一个 jsDelivr 上的 npm 包
 * （全球 CDN，不依赖自有域名）。两者内容同源，互为备份。
 */

export const RECOMMENDED_INDEXES: readonly string[] = [
  'https://fndsh-doc.tnnevol.cn/plugins/market/index.json',
  'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json',
]

/**
 * 索引标题读取超时（毫秒）。
 *
 * 标题只是展示优化，读不到就退回 URL——不该让一个慢索引把整页卡住。
 */
const TITLE_TIMEOUT_MS = 4000

/**
 * 从索引文件里读标题。
 *
 * 索引格式 1 的 `title` 可以是字符串，也可以是按语言的表（`{ zh, en }`）。
 * 两种都接受，按当前语言优先。
 *
 * **不在代码里硬编码标题**：索引自己改名时（比如从「dsh 插件目录」变成
 * 「Awesome DSH Plugin 插件精选」）这里自动跟上。
 *
 * @param url - 索引 URL。
 * @param locale - 当前语言（如 `zh`）。
 * @returns 标题；读不到时 undefined。
 */
async function fetchIndexTitle(url: string, locale: string): Promise<string | undefined> {
  const controller = new AbortController()
  const timer = setTimeout(() => { controller.abort() }, TITLE_TIMEOUT_MS)
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { accept: 'application/json' } })
    if (!response.ok) return undefined
    const value = await response.json() as { title?: unknown }
    const title = value.title
    if (typeof title === 'string') return title.trim() === '' ? undefined : title
    if (typeof title === 'object' && title !== null) {
      const table = title as Record<string, unknown>
      // 先精确语言，再退化到其主语言（zh-CN → zh），最后 en。
      const exact = table[locale]
      if (typeof exact === 'string') return exact
      const base = locale.split('-')[0] ?? locale
      const byBase = table[base]
      if (typeof byBase === 'string') return byBase
      if (typeof table.en === 'string') return table.en
    }
    return undefined
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 取推荐源的展示信息（含标题）。
 * @param locale - 当前语言。
 * @returns 每个源一条；标题读不到时只给 URL。
 */
async function describeSources(locale: string): Promise<PluginIndexSourceInfo[]> {
  return Promise.all(RECOMMENDED_INDEXES.map(async url => {
    const label = await fetchIndexTitle(url, locale)
    return label === undefined ? { url } : { url, label }
  }))
}

/** 索引状态。 */
export interface PluginIndexStatus {
  /** 插件市场是否可用（已装且已启用）；false 时两键不可用。 */
  readonly marketAvailable: boolean
  /**
   * 插件市场 bundle 是否**已启用**。
   *
   * 与 `marketAvailable` 的区别：bundle 装了但未选中时，`marketEnabled` 为 false
   * 而 `marketAvailable` 也为 false——但界面要能表达「装了、只是关着」，好让用户
   * 把开关打开。仅看 `marketAvailable` 会把这两种情况混为一谈。
   */
  readonly marketEnabled: boolean
  /** 不可用原因。 */
  readonly reason?: string
  /** 当前已配置的索引源。 */
  readonly configured: readonly string[]
  /** 推荐源里当前**缺失**的部分。 */
  readonly missing: readonly string[]
  /** 推荐的源（原样返回，界面据此展示「应该配哪些」）。 */
  readonly recommended: readonly string[]
  /** 推荐源的展示信息（含从索引里读到的标题）。 */
  readonly sources: readonly PluginIndexSourceInfo[]
}

/**
 * 读 profile 选中的 bundle 列表。
 *
 * **优先问官方 `listBundles()`**：它给的是运行期的真实选择状态（`enabled`），
 * 且已经处理了「装在内置目录 / profile 依赖 / 只在目录里」这几种来源的差异。
 * 自读 `package.json` 只是它的一个子集，且会漏掉宿主自己装配的那部分。
 *
 * 官方不可用时退回自读——老宿主、测试环境下仍要能工作。
 *
 * @param ctx - 宿主上下文。
 * @returns 包名列表；读不到时空数组。
 */
async function readSelectedBundles(ctx: Context | undefined): Promise<readonly string[]> {
  const manager = pluginManagerOf(ctx)
  if (typeof manager?.listBundles === 'function') {
    try {
      const bundles = await manager.listBundles()
      /* `enabled` 即「被 profile 选中」；`installed` 单独存在，两者不是一回事。 */
      return bundles.filter(bundle => bundle.enabled).map(bundle => bundle.name)
    } catch {
      /* 读不到官方状态时退回自读，不让整个状态面板失效。 */
    }
  }
  const environment = resolveRepairEnvironment()
  if (environment === undefined) return []
  try {
    const manifest = JSON.parse(await readFile(join(environment.profileDirectory, 'package.json'), 'utf8')) as {
      dsh?: { profile?: { bundles?: string[] } }
    }
    return manifest.dsh?.profile?.bundles ?? []
  } catch {
    return []
  }
}

/**
 * 读当前已配置的索引源。
 *
 * 优先读 settings 文档（那是持久化的权威值）；市场服务未挂载时返回 undefined。
 * @param ctx - 宿主上下文。
 * @returns 索引源数组；不可用时 undefined。
 */
function readConfigured(ctx: Context): readonly string[] | undefined {
  try {
    /*
      **先看服务是否真的挂载**（`ctx.get('pluginMarket')`），再读配置。

      只查 settings.describe 是不够的：那份文档在插件被禁用时也可能残留，
      从而把「已卸载/已停用」误报成「可用」，接着一键设置会写进一份没人读的配置。
      服务名 `pluginMarket` 取自其构造函数（`super(ctx, 'pluginMarket')`）。
    */
    if (ctx.get('pluginMarket') === undefined) return undefined

    const descriptor = ctx.settings.describe().find(row => row.ns === MARKET_ENTRY_ID)
    const value = descriptor?.value as { indexes?: unknown } | undefined
    if (value === undefined) return []
    return Array.isArray(value.indexes) ? value.indexes.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return undefined
  }
}

/**
 * 官方 `pluginMarket.setIndexes` 的最小形状。
 *
 * 它有本模块自己 `settings.update` 不做的两件事：
 *
 * - **URL 规范化**（`normalizeIndexUrl`）：补齐协议、去尾部斜杠，写进去的就是
 *   之后读得到的规范形式；
 * - **重复校验**：同一地址的两种写法（`http://x` 与 `http://x/`）会被判成重复并
 *   拒绝，而不是静默写两条进去。
 */
interface PluginMarketLike {
  readonly setIndexes?: (urls: string[]) => Promise<void>
}

/**
 * 写入索引源列表。
 *
 * 优先走官方 `pluginMarket.setIndexes`——它在服务端做规范化与去重；服务不可用时
 * 退回直接写 settings（老宿主、测试环境仍要能工作）。
 *
 * @param ctx - 宿主上下文。
 * @param urls - 完整的索引源列表。
 */
async function writeIndexes(ctx: Context, urls: readonly string[]): Promise<void> {
  const market = ctx.get('pluginMarket') as PluginMarketLike | undefined
  if (typeof market?.setIndexes === 'function') {
    await market.setIndexes([...urls])
    return
  }
  await ctx.settings.update(MARKET_ENTRY_ID, { indexes: [...urls] })
}

/**
 * 读索引状态。
 * @param ctx - 宿主上下文。
 * @returns 状态。
 */
export async function readIndexStatus(ctx: Context, locale = 'zh'): Promise<PluginIndexStatus> {
  const sources = await describeSources(locale)
  const configured = readConfigured(ctx)

  /*
    **「启用」= 这个 bundle 是否被 profile 选中**，与官方 `setBundleEnabled` 同判据。

    早前只看服务是否挂载（`ctx.get('pluginMarket')`），那是「模块在不在内存里」，
    不是「用户是否启用它」——于是 bundle 明明在 `bundles` 数组里、界面却可以因为
    一个本地开关显示「未开启」，与实际状态相反。

    现在 `enabled` 由 bundle 选择状态决定，开关也随之变成真正的启用/禁用。
  */
  const selected = await readSelectedBundles(ctx)
  const bundleEnabled = selected.includes(MARKET_BUNDLE_NAME)

  return {
    marketAvailable: bundleEnabled && configured !== undefined,
    marketEnabled: bundleEnabled,
    configured: configured ?? [],
    missing: configured === undefined
      ? [...RECOMMENDED_INDEXES]
      : RECOMMENDED_INDEXES.filter(url => {
          const present = new Set(configured.map(item => item.trim().replace(/\/+$/u, '')))
          return !present.has(url.trim().replace(/\/+$/u, ''))
        }),
    recommended: [...RECOMMENDED_INDEXES],
    sources,
  }
}

/**
 * 设置：把缺失的推荐源补进去。
 *
 * **只追加、不覆盖**：用户可能自己配了别的源，整份替换会把它删掉。
 * 已存在的（含尾斜杠差异）不重复添加。
 *
 * @param ctx - 宿主上下文。
 * @returns 写入后的状态。
 */
export async function applyRecommendedIndexes(ctx: Context, locale = 'zh'): Promise<PluginIndexStatus> {
  const status = await readIndexStatus(ctx, locale)
  if (!status.marketAvailable) return status

  const merged = [...status.configured]
  const present = new Set(merged.map(url => url.trim().replace(/\/+$/u, '')))
  for (const url of RECOMMENDED_INDEXES) {
    if (!present.has(url.trim().replace(/\/+$/u, ''))) merged.push(url)
  }
  await writeIndexes(ctx, merged)
  return readIndexStatus(ctx, locale)
}

/**
 * 从已配置列表中移除一个索引源。
 *
 * ## 为什么需要
 *
 * 界面只提供了「一键设置」把推荐源写进去，却没有去掉的入口。用户想撤掉某个源
 * （源失效、或不想它出现在「发现」页）只能去改设置文件——而这界面已经能写。
 *
 * ## 为什么按规范化后的 URL 比对
 *
 * 写入时可能带/不带结尾斜杠，读回来的形式未必与传入字符串逐字相同。用同一个
 * 规范化（trim + 去尾部斜杠）比对，避免「点了移除但没删掉」。
 *
 * @param ctx - 宿主上下文。
 * @param url - 要移除的索引源地址。
 * @param locale - 语言，用于生成状态里的标题。
 * @returns 移除后的状态。
 */
export async function removeIndexSource(ctx: Context, url: string, locale = 'zh'): Promise<PluginIndexStatus> {
  const status = await readIndexStatus(ctx, locale)
  if (!status.marketAvailable) return status

  const normalize = (value: string): string => value.trim().replace(/\/+$/u, '')
  const target = normalize(url)
  const kept = status.configured.filter(item => normalize(item) !== target)
  /* 没变就不写：避免无意义地刷新设置文件与时间戳。 */
  if (kept.length === status.configured.length) return status
  await writeIndexes(ctx, kept)
  return readIndexStatus(ctx, locale)
}

/**
 * 把单个索引源加回列表。
 *
 * 与「一键设置」分开：那个是全部补齐，这里是针对某一条。列表里每一行按当前
 * 状态显示「添加」或「移除」，两者互为逆操作。
 *
 * @param ctx - 宿主上下文。
 * @param url - 要添加的索引地址。
 * @param locale - 语言。
 * @returns 添加后的状态。
 */
export async function addIndexSource(ctx: Context, url: string, locale = 'zh'): Promise<PluginIndexStatus> {
  const status = await readIndexStatus(ctx, locale)
  if (!status.marketAvailable) return status

  const normalize = (value: string): string => value.trim().replace(/\/+$/u, '')
  const target = normalize(url)
  if (status.configured.some(item => normalize(item) === target)) return status
  await writeIndexes(ctx, [...status.configured, url])
  return readIndexStatus(ctx, locale)
}

/**
 * 启用/禁用「自定义插件索引」能力。
 *
 * 复用 `plugin-toggle` 的 bundle 逻辑（官方 `setBundleEnabled` 的同构实现），
 * 因此开关背后是**真正在增删 `dsh.profile.bundles`**，而不是记一个本地偏好。
 *
 * @param ctx - 宿主上下文（此处不用，保留签名一致性）。
 * @param enabled - 目标状态。
 * @returns 是否成功；`needRestart` 表示需重启 Web 才生效（仅**启用**时）。
 */
export async function setMarketEnabled(
  ctx: Context,
  enabled: boolean,
): Promise<{ ok: boolean, error?: string, needRestart?: boolean }> {
  /*
    **优先走官方 `setBundleEnabled`。**

    自己改 `dsh.profile.bundles` 数组只是「把名字塞进去/拿掉」，而官方 `selectBundle`
    还做四件我们没做的事：

    - **平台检查**（`assertBundlePlatform`）：bundle 声明了 platforms 时，装错平台
      要在这里就拒绝；
    - **兼容性检查**（`evaluatePluginCompatibility`）：与已装版本 / 豁免表一起判；
    - **自保护**（`protectsManager`）：管理类 bundle 不允许把自己关掉；
    - **reload 编排**：谁该重新加载、何时生效，由它统一处理。

    这些判断散到本模块重写一遍，迟早与官方漂移。
  */
  const manager = pluginManagerOf(ctx)
  if (typeof manager?.setBundleEnabled === 'function') {
    try {
      const result = await manager.setBundleEnabled(MARKET_BUNDLE_NAME, enabled)
      if (result.application === 'failed' || result.application === 'cancelled') {
        return { ok: false, error: result.error?.diagnostic ?? result.error?.code ?? 'bundle-toggle-failed' }
      }
      /*
        **只有启用需要重启。**

        启用要往组合里加一层 bundle，而组合是进程启动时装配的——不重启，那层代码
        根本不在内存里。禁用则把索引这条路摘掉，用户看到的行为就是「立刻关掉了」。
      */
      return { ok: true, needRestart: result.application === 'restart-required' || enabled }
    } catch (error) {
      /* 官方抛错时退回自写：宁可多一条退路，也不要让开关直接失灵。 */
      const message = error instanceof Error ? error.message : String(error)
      if (!enabled) return { ok: false, error: message }
    }
  }

  const environment = resolveRepairEnvironment()
  if (environment === undefined) return { ok: false, error: 'profile-unavailable' }

  const manifestPath = join(environment.profileDirectory, 'package.json')
  try {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
      dsh?: { profile?: { bundles?: string[] } }
    }
    const previous = manifest.dsh?.profile?.bundles ?? []
    const next = enabled
      ? (previous.includes(MARKET_BUNDLE_NAME) ? previous : [...previous, MARKET_BUNDLE_NAME])
      : previous.filter(item => item !== MARKET_BUNDLE_NAME)
    if (JSON.stringify(previous) === JSON.stringify(next)) return { ok: true, needRestart: false }

    manifest.dsh = { ...manifest.dsh, profile: { ...manifest.dsh?.profile, bundles: next } }
    const temporary = `${manifestPath}.dsh-market-toggle-${String(process.pid)}`
    await writeFile(temporary, `${JSON.stringify(manifest, undefined, 2)}\n`, { mode: 0o600 })
    await rename(temporary, manifestPath)
    /*
      **只有启用需要重启，禁用立即生效。** 理由同上：启用要加一层进组合，禁用只是
      把索引这条路摘掉。

      为此提示「重启生效」属于过度要求，反而让用户以为没生效。
    */
    return { ok: true, needRestart: enabled }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
