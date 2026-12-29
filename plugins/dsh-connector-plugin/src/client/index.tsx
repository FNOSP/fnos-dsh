import * as React from 'react'
// Type-only: 拉入官方客户端座位契约，供 TypeScript 检查侧校验座位注册形状。
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import {
  DshButton,
  DshEmpty,
  DshIconArrowLeft,
  DshIconExternalOpen,
  DshIconFolderOpen,
  DshIconList,
  DshIconMore,
  DshModal,
  DshDropdown,
  DshIconPlus,
  DshIconSearch,
  DshInput,
  DshSideSheet,
  DshSpin,
  DshToast,
  DshTooltip,
  DshTypography,
  DshTag,
  installSemiDshTheme,
} from '@tnnevol/dsh-semi-ui'
import ColorHash from 'color-hash/dist/esm.js'
import { connectorApi, InstallConflictError } from './api.ts'
import { renderFrontmatterBlocks, renderMarkdown, translateMarkdown } from './markdown.ts'
import { EmptyIllustration } from './EmptyIllustration.tsx'
import { translate } from './i18n.ts'
import '../styles/index.scss'
import type {
  ConnectorState,
  InstalledArtifact,
  ResourceCard,
  ResourceDetail,
  ResourceKind,
  ResourceRef,
  SourceCategory,
  SourceSort,
} from '../shared/types.ts'

/** 模块级客户端上下文：面板组件定义在模块作用域，创建会话需要从这里取服务。 */
let clientContext: ClientContextFace | undefined

type TabKey = 'expert' | 'skill' | 'connector'
type ExpertTabKey = 'expert' | 'team'
type ViewKey = 'market' | 'installed'
type SortKey = 'default' | 'popular' | 'latest'

// Semi 组件与当前 React 类型边界存在 propTypes 名义类型差异，运行时组件不变；
// 这里用宽类型别名隔离编译期差异，避免 createElement 重载误判。
const Button: React.ComponentType<any> = DshButton as unknown as React.ComponentType<any>
const Input: React.ComponentType<any> = DshInput as unknown as React.ComponentType<any>
const Empty: React.ComponentType<any> = DshEmpty as unknown as React.ComponentType<any>

const SideSheet: React.ComponentType<any> = DshSideSheet as unknown as React.ComponentType<any>
const Spin: React.ComponentType<any> = DshSpin as unknown as React.ComponentType<any>
const Toast: any = DshToast
const Tooltip: any = DshTooltip
const Typography: any = DshTypography
const Tag: React.ComponentType<any> = DshTag as unknown as React.ComponentType<any>
const IconSearch: React.ComponentType<any> = DshIconSearch as unknown as React.ComponentType<any>
const IconPlus: React.ComponentType<any> = DshIconPlus as unknown as React.ComponentType<any>
const IconFolder: React.ComponentType<any> = DshIconFolderOpen as unknown as React.ComponentType<any>
const IconExternal: React.ComponentType<any> = DshIconExternalOpen as unknown as React.ComponentType<any>
const IconBack: React.ComponentType<any> = DshIconArrowLeft as unknown as React.ComponentType<any>
const IconList: React.ComponentType<any> = DshIconList as unknown as React.ComponentType<any>
const Modal: React.ComponentType<any> = DshModal as unknown as React.ComponentType<any>
const IconMore: React.ComponentType<any> = DshIconMore as unknown as React.ComponentType<any>
const Dropdown: any = DshDropdown as unknown as any

/**
 * 可见页签。
 *
 * 专家 / 专家团暂时隐藏：包格式、成员绑定与维护体验还没收敛，先不对外暴露
 * 半成品入口。相关实现（ExpertBinder、专家源、安装器、connector_dispatch 工具）
 * 全部保留，恢复时只需把 'expert' 放回这个数组。
 */
const TAB_ORDER: TabKey[] = ['skill', 'connector']

/** 列表分页大小：首屏与每次滚动加载都按这个数量取。 */
const PAGE_SIZE = 30
/** 精选区一次展示的张数。 */
const FEATURED_COUNT = 6

/** 每个页签的默认来源（页签与来源一一对应）。 */
const DEFAULT_SOURCE: Record<TabKey, string> = {
  skill: 'skillhub',
  connector: 'workbuddy',
  expert: 'local-experts',
}

function refKey(ref: ResourceRef): string {
  return `${ref.sourceId}|${ref.kind}|${ref.id}`
}

/**
 * 下拉菜单关闭后，同一次 click 可能落到菜单下方的卡片上并打开详情。
 * 菜单动作期间短暂抑制卡片点击，避免“点停用却打开抽屉”。
 */
let cardOpenSuppressedUntil = 0
function suppressCardOpen(): void {
  cardOpenSuppressedUntil = Date.now() + 400
}

function uninstallConfirmMessage(name: string, kind: ResourceKind): React.ReactNode {
  const [before, after = ''] = translate('confirmUninstall').split('{name}')
  return React.createElement(
    React.Fragment,
    null,
    before,
    React.createElement('strong', { className: 'dsh-connector-confirm-name' }, name),
    after.replace('{kind}', kindLabelOf(kind)),
  )
}

function kindLabelOf(kind: ResourceKind): string {
  if (kind === 'skill') return translate('resourceKindSkill')
  if (kind === 'mcp') return translate('resourceKindConnector')
  if (kind === 'expert') return translate('resourceKindExpert')
  return translate('resourceKindTeam')
}

function kindOf(tab: TabKey, expertTab: ExpertTabKey): ResourceKind {
  if (tab === 'expert') return expertTab
  return tab === 'skill' ? 'skill' : 'mcp'
}

function formatCount(value: number | undefined): string | undefined {
  if (value === undefined) return undefined
  if (value >= 10_000) return `${(value / 10_000).toFixed(2)} 万`
  // 千分位：详情参考图显示 4,113 而不是 4113。
  return value.toLocaleString('en-US')
}

/** 按 sort 排序；无对应字段时保持原顺序。 */
function sortCards(cards: ResourceCard[], sort: SortKey): ResourceCard[] {
  if (sort === 'default') return cards
  const copy = [...cards]
  if (sort === 'popular') return copy.sort((a, b) => (b.downloads ?? 0) - (a.downloads ?? 0))
  // latest：没有时间字段时按版本号字符串倒序，再退回原顺序，避免出现随机跳动。
  return copy.sort((a, b) => String(b.version ?? '').localeCompare(String(a.version ?? '')))
}

/** 页签图标：只用内联 SVG，不引入图库。 */
function TabIcon(props: { kind: TabKey }): React.ReactElement {
  const paths: Record<TabKey, React.ReactNode> = {
    // 专家：人头像
    expert: React.createElement(React.Fragment, null,
      React.createElement('circle', { cx: 8, cy: 5.4, r: 2.6 }),
      React.createElement('path', { d: 'M2.8 13.4c0-2.4 2.3-4.2 5.2-4.2s5.2 1.8 5.2 4.2' }),
    ),
    // 技能：闪光
    skill: React.createElement('path', { d: 'M8 1.8l1.6 3.9 3.9 1.6-3.9 1.6L8 12.8 6.4 8.9 2.5 7.3l3.9-1.6L8 1.8z' }),
    // 连接器：连线节点
    connector: React.createElement(React.Fragment, null,
      React.createElement('circle', { cx: 3.6, cy: 4.4, r: 1.7 }),
      React.createElement('circle', { cx: 12.4, cy: 4.4, r: 1.7 }),
      React.createElement('circle', { cx: 8, cy: 12, r: 1.7 }),
      React.createElement('path', { d: 'M5.1 5.4l2.2 4.9M10.9 5.4l-2.2 4.9M5.3 4.4h5.4' }),
    ),
  }
  return React.createElement(
    'svg',
    { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
    paths[props.kind],
  )
}

/**
 * 市场结果的会话级缓存。
 *
 * 放在组件外部（模块作用域），因此**跨面板挂载/卸载存活**：用户切到会话再切
 * 回来，看到的还是上次结果，而不是又走一遍骨架 + 网络请求。
 *
 * 只有两个动作会让它失效：
 *   - 用户点「刷新」/来源开关（显式要求完整更新）；
 *   - 安装、卸载、导入等改动已安装状态的操作。
 *
 * 不做 TTL：市场目录的变化频率远低于用户来回切换的频率，按时间过期反而会让
 * 「几分钟后回来又要等一次」。
 */
interface MarketCacheEntry {
  cards: ResourceCard[]
  errors: Array<{ sourceId: string; message: string }>
  /** 缓存的是第一页，游标要一起存，回切时才接得上滚动加载。 */
  cursor?: string
}

const marketCache = new Map<string, MarketCacheEntry>()

function marketKey(kind: ResourceKind, sourceId: string, category: string, query: string): string {
  return `${kind}|${sourceId}|${category}|${query.trim()}`
}

/** 读取缓存；未命中返回 undefined。 */
function readMarketCache(kind: ResourceKind, sourceId: string, category: string, query: string): MarketCacheEntry | undefined {
  return marketCache.get(marketKey(kind, sourceId, category, query))
}

function writeMarketCache(kind: ResourceKind, sourceId: string, category: string, query: string, entry: MarketCacheEntry): void {
  marketCache.set(marketKey(kind, sourceId, category, query), entry)
}

/**
 * 连接器整体状态（来源、已安装列表）的会话缓存。
 *
 * 已安装列表要按目录哈希判断「用户是否改过」，是全量扫描，比搜索更贵；
 * 面板重新挂载时不该再扫一遍。
 */
let stateCache: ConnectorState | undefined

/** 清空全部市场缓存与状态缓存（批量更新语义，如点「刷新」）。 */
function clearMarketCache(): void {
  marketCache.clear()
  stateCache = undefined
}

/** 连接器主页。 */
function ConnectorPage(): React.ReactElement {
  const [tab, setTab] = React.useState<TabKey>('skill')
  const [expertTab, setExpertTab] = React.useState<ExpertTabKey>('expert')
  const [view, setView] = React.useState<ViewKey>('market')
  const [query, setQuery] = React.useState('')
  const [state, setState] = React.useState<ConnectorState | undefined>(undefined)
  const [cards, setCards] = React.useState<ResourceCard[]>([])
  const [searchErrors, setSearchErrors] = React.useState<Array<{ sourceId: string; message: string }>>([])
  // 首屏先骨架，避免 220ms 防抖窗口/状态请求期间闪缺省组件。
  const [loading, setLoading] = React.useState(true)
  const [stateLoading, setStateLoading] = React.useState(true)
  /** 下一页游标：滚动到底时用它继续取，未定义表示没有更多。 */
  const [nextCursor, setNextCursor] = React.useState<string | undefined>(undefined)
  const [loadingMore, setLoadingMore] = React.useState(false)
  const bodyRef = React.useRef<HTMLElement | null>(null)
  const marketSentinelRef = React.useRef<HTMLDivElement | null>(null)
  /** 搜索请求序号：切 tab/来源时作废在途请求，避免旧数据写进新列表。 */
  const searchRequestRef = React.useRef(0)

  /**
   * 统一错误出口。
   *
   * 错误是**瞬时事件**，不是页面内容：早前把 `${'加载失败'}: ${message}` 直接塞进
   * 列表上方，挤掉了本该显示的详情与卡片（截图反馈）。改用 Toast 通知，
   * 页面内容不再被错误文案占位。
   */
  const notifyError = React.useCallback((message: string) => {
    Toast.error({ content: message, duration: 4, showClose: true })
  }, [])
  /*
    操作反馈一律走通知组件，不再往页面里塞状态条。
    文案条会占据页面空间、和内容抢注意力，而且用户滚动后会一直挂在那；
    Toast 自带出现/消失节奏，不干扰布局。
  */
  const notifySuccess = React.useCallback((message: string) => {
    Toast.success({ content: message, duration: 3, showClose: true })
  }, [])

  /** 授权中的 toast 按连接器保存；成功时关闭，用户也可以手动关闭。 */
  const authToasts = React.useRef(new Map<string, number>())
  const closeAuthToast = React.useCallback((key: string): void => {
    const toastId = authToasts.current.get(key)
    if (toastId === undefined) return
    Toast.close(toastId)
    authToasts.current.delete(key)
  }, [])
  const [detail, setDetail] = React.useState<ResourceDetail | undefined>(undefined)
  /** 当前详情对应的类型：详情骨架据此渲染 MCP 工具/概述占位。 */
  const [detailKind, setDetailKind] = React.useState<ResourceKind | undefined>(undefined)
  /** 当前详情对应的安装路径：同名技能靠它区分，刷新详情时继续带上。 */
  const [detailPath, setDetailPath] = React.useState<string | undefined>(undefined)
  /** 精选区的轮换起点：点「换一批」时往后挪一批。 */
  const [featuredOffset, setFeaturedOffset] = React.useState(0)

  /** 详情描述默认收起（长描述只露两行，与参考图一致）。 */
  const [descCollapsed, setDescCollapsed] = React.useState(true)

  /**
   * 详情的中文翻译。
   *
   * 翻译来自可选的 `@deepseek-ai/dsh-experimental-translator` 服务：
   * 插件启用才翻译，未启用时这里始终是 undefined，界面不出现任何翻译痕迹。
   */
  const [summaryTranslation, setSummaryTranslation] = React.useState<TranslationState>({ status: 'idle' })
  const [readmeTranslation, setReadmeTranslation] = React.useState<TranslationState>({ status: 'idle' })
  /** MCP 工具描述翻译：按工具名缓存，默认显示译文。 */
  const [mcpToolTranslations, setMcpToolTranslations] = React.useState<Record<string, TranslationState>>({})
  const [mcpToolsShowOriginal, setMcpToolsShowOriginal] = React.useState(false)
  /** 详情正文当前显示原文还是译文：默认译文，可来回切换（两者不同时出现）。 */
  const [descShowOriginal, setDescShowOriginal] = React.useState(false)
  /** 连接器详情里的凭据输入草稿（只保存在内存，提交后立即清空）。 */
  const [connectorDraft, setConnectorDraft] = React.useState<Record<string, string>>({})
  const [connectorAuthOpen, setConnectorAuthOpen] = React.useState(false)
  const [connectorSaving, setConnectorSaving] = React.useState(false)
  /** 概述同理。 */
  const [readmeShowOriginal, setReadmeShowOriginal] = React.useState(false)

  /*
    统一确认/输入弹窗。

    原生 `window.confirm` / `window.prompt` 是浏览器级对话框：样貌由浏览器决定、
    与主题无关，且会阻塞整个页面（截图里那个黑框就是它）。这里用 Semi Modal
    承载，Promise 化的接口让原有调用点保持线性写法。
  */
  interface ConfirmRequest {
    title: string
    message: React.ReactNode
    detail?: string
    confirmText?: string
    danger?: boolean
    resolve: (ok: boolean) => void
  }
  const [confirmRequest, setConfirmRequest] = React.useState<ConfirmRequest | undefined>(undefined)
  const askConfirm = React.useCallback(
    (options: Omit<ConfirmRequest, 'resolve'>) =>
      new Promise<boolean>(resolve => setConfirmRequest({ ...options, resolve })),
    [],
  )

  interface PromptRequest {
    title: string
    message: string
    placeholder?: string
    resolve: (value: string | undefined) => void
  }
  const [promptRequest, setPromptRequest] = React.useState<PromptRequest | undefined>(undefined)
  const [promptValue, setPromptValue] = React.useState('')
  const askPrompt = React.useCallback(
    (options: Omit<PromptRequest, 'resolve'>) =>
      new Promise<string | undefined>(resolve => {
        setPromptValue('')
        setPromptRequest({ ...options, resolve })
      }),
    [],
  )
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [busy, setBusy] = React.useState<string | undefined>(undefined)
  const [reloadToken, setReloadToken] = React.useState(0)
  const [category, setCategory] = React.useState<string>('')
  /**
   * 当前来源。技能页默认 SkillHub，连接器页默认内置连接器目录。
   * 不再提供「推荐」聚合页签：每个页签就是它自己的来源，语义更直接。
   */
  const [sourceId, setSourceId] = React.useState<string>(DEFAULT_SOURCE.skill)
  /** 本轮是否需要绕过缓存（点「刷新」或来源启停后）。 */
  const [forceReload, setForceReload] = React.useState(false)
  /** 已安装视图：批量管理模式与选中集合。 */
  const [batchMode, setBatchMode] = React.useState(false)
  const [selectedSkills, setSelectedSkills] = React.useState<string[]>([])
  /** 已安装视图内搜索。 */
  const [installedQuery, setInstalledQuery] = React.useState('')
  /** 绑定弹窗：待绑定的专家/团队，以及可选的成员列表。 */
  const [bindTarget, setBindTarget] = React.useState<InstalledArtifact | undefined>(undefined)
  const [members, setMembers] = React.useState<Array<{ name: string; id: string; kind: 'root' | 'child'; boundExpertId?: string }>>([])
  const [selectedMember, setSelectedMember] = React.useState<string>('')
  const [membersLoading, setMembersLoading] = React.useState(false)
  const [sort, setSort] = React.useState<SortKey>('default')
  const activeKind = kindOf(tab, expertTab)

  const refreshState = React.useCallback(async (options: { force?: boolean } = {}) => {
    setStateLoading(true)
    try {
      // 命中状态缓存时直接用，避免重新挂载后再扫一遍已安装目录。
      if (options.force !== true && stateCache !== undefined) {
        setState(stateCache)
        return stateCache
      }
      const next = await connectorApi.state()
      stateCache = next
      setState(next)
      return next
    } finally {
      setStateLoading(false)
    }
  }, [])

  React.useEffect(() => {
    let cancelled = false
    refreshState().catch(reason => {
      if (!cancelled) notifyError(reason instanceof Error ? reason.message : String(reason))
    })
    return () => { cancelled = true }
  }, [refreshState])

  React.useEffect(() => {
    if (view !== 'market') return
    const requestId = searchRequestRef.current + 1
    searchRequestRef.current = requestId
    // 条件（分类/搜索词/来源）一变，旧游标立即失效。
    setNextCursor(undefined)

    /*
      先看会话缓存：命中就直接呈现，不再进入骨架与网络请求。
      这样切换页签、切换来源、甚至关掉面板再进来，都是瞬时的。
    */
    const cached = readMarketCache(activeKind, sourceId, category, query)
    if (cached !== undefined && !forceReload) {
      setCards(cached.cards)
      setSearchErrors(cached.errors)
      setNextCursor(cached.cursor)
      setLoading(false)
      return
    }

    setLoading(true)
    const timer = window.setTimeout(() => {
      let cancelled = false
      connectorApi.list({
        kind: activeKind,
        query,
        limit: PAGE_SIZE,
        ...(category !== '' ? { category } : {}),
        ...(sourceId !== '' ? { sourceId } : {}),
      })
        .then(result => {
          if (cancelled || requestId !== searchRequestRef.current) return
          writeMarketCache(activeKind, sourceId, category, query, {
            cards: result.cards,
            errors: result.errors,
            ...(result.cursor !== undefined ? { cursor: result.cursor } : {}),
          })
          setCards(result.cards)
          setSearchErrors(result.errors)
          setNextCursor(result.cursor)
        })
        .catch(reason => {
          if (!cancelled && requestId === searchRequestRef.current) notifyError(reason instanceof Error ? reason.message : String(reason))
        })
        .finally(() => {
          if (!cancelled && requestId === searchRequestRef.current) {
            setLoading(false)
            // 只有强制刷新才复位标记，避免下一轮 effect 又绕过缓存。
            setForceReload(false)
          }
        })
      return () => { cancelled = true }
    }, 220)
    return () => window.clearTimeout(timer)
  }, [activeKind, category, query, view, reloadToken, sourceId, forceReload])

  /** 卡片去重键：来源 + 类型 + id。分页可能把同一条目重复返回。 */
  const cardKey = React.useCallback((card: ResourceCard): string => refKey(card.ref), [])

  /**
   * 滚动加载下一页。
   * 用页签/来源/分类/搜索词作为隐式上下文——它们一变，search effect 会重置游标。
   */
  const loadMore = React.useCallback(async () => {
    if (view !== 'market' || loading || loadingMore || nextCursor === undefined) return
    setLoadingMore(true)
    const requestId = searchRequestRef.current
    try {
      const result = await connectorApi.list({
        kind: activeKind,
        query,
        limit: PAGE_SIZE,
        cursor: nextCursor,
        ...(category !== '' ? { category } : {}),
        ...(sourceId !== '' ? { sourceId } : {}),
      })
      if (requestId !== searchRequestRef.current) return
      setCards(previous => {
        const seen = new Set(previous.map(cardKey))
        return [...previous, ...result.cards.filter(card => !seen.has(cardKey(card)))]
      })
      setNextCursor(result.cursor)
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setLoadingMore(false)
    }
  }, [activeKind, category, loading, loadingMore, nextCursor, query, sourceId, view, cardKey, notifyError])

  /** 距底部 320px 时预取下一页，避免用户真的看到空白。 */
  const handleBodyScroll = React.useCallback((event: React.UIEvent<HTMLElement>) => {
    const element = event.currentTarget
    if (element.scrollHeight - element.scrollTop - element.clientHeight < 320) void loadMore()
  }, [loadMore])

  /** 除 onScroll 外再用 IntersectionObserver 兜底：滚动容器/窗口布局变化也能触发预取。 */
  React.useEffect(() => {
    if (view !== 'market' || nextCursor === undefined) return
    const element = marketSentinelRef.current
    if (element === null) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some(entry => entry.isIntersecting)) void loadMore()
    }, { root: bodyRef.current, rootMargin: '320px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [loadMore, nextCursor, view])

  const installedRows = React.useMemo(() => {
    if (state === undefined) return []
    const list = state.installed.filter(item => item.kind === activeKind)
    const q = installedQuery.trim().toLowerCase()
    if (q === '') return list
    return list.filter(item => `${item.name} ${item.sourceName ?? ''}`.toLowerCase().includes(q))
  }, [state, activeKind, installedQuery])

  /** 批量操作只覆盖可写技能：只读目录无法改名，启停/卸载都会失败。 */
  const selectableRows = React.useMemo(
    () => installedRows.filter(row => row.kind === 'skill' && row.extra?.writable !== false),
    [installedRows],
  )

  /**
   * 已安装按**来源**分成两组：用户自定义（本地扫描到的）与来自市场。
   *
   * 判断依据是 `ref.sourceId`，不是 `extra.managed`——后者只表示「连接器是否负责
   * 更新/卸载」，和「这条从哪来」是两个维度。早前用 managed 分组，把市场安装的
   * 技能也归进「本地发现」，与参考图不符。
   *
   * 顺序固定：用户自定义在前（数量少、通常是用户自己写的），市场在后。
   */
  const installedGroups = React.useMemo(() => {
    const groups = new Map<string, { label: string; rows: InstalledArtifact[] }>()
    for (const row of installedRows) {
      const custom = row.ref.sourceId === 'local-scan'
      const dsh = row.ref.sourceId === 'dsh-config'
      const key = dsh ? 'dsh' : custom ? 'custom' : 'market'
      const label = dsh ? translate('groupDsh') : custom ? translate('groupCustom') : translate('groupMarket')
      const group = groups.get(key) ?? { label, rows: [] }
      group.rows.push(row)
      groups.set(key, group)
    }
    const rank: Record<string, number> = { custom: 0, dsh: 1, market: 2 }
    return [...groups.entries()]
      .sort(([a], [b]) => (rank[a] ?? 9) - (rank[b] ?? 9))
      .map(([key, value]) => ({ key, ...value }))
  }, [installedRows])

  /** 已安装页文案随入口切换：技能 / 连接器 / 专家，不能写死「技能」。 */
  const installedTitleText = activeKind === 'mcp'
    ? translate('installedConnectors')
    : activeKind === 'skill' ? translate('installedTitle') : translate('installedExperts')
  const installedSearchPlaceholder = activeKind === 'mcp'
    ? translate('searchInstalledConnectors')
    : activeKind === 'skill' ? translate('searchInstalled') : translate('searchInstalledExperts')

  const sourcesForKind = React.useMemo(
    () => (state?.sources ?? []).filter(source => source.kinds.includes(activeKind)),
    [state, activeKind],
  )

  /** 当前选中的来源；未选（空串）表示「推荐」，即聚合全部已启用来源。 */
  const activeSource = React.useMemo(
    () => sourcesForKind.find(source => source.id === sourceId),
    [sourcesForKind, sourceId],
  )

  /*
    分类与排序都取自**当前来源自己声明的能力**，不再从本次结果里臆测。

    早前用「本次搜索结果里出现过的 category」当分类，换个关键词就变一套，用户
    看到分类时多时少（截图反馈）。同理，排序也不是每个来源都支持：SkillHub 的
    sortBy 实测无效、MCP Registry 根本没有排序参数，因此不声明能力的来源就
    不展示排序控件。
  */
  const categories = React.useMemo<SourceCategory[]>(() => {
    if (activeSource?.categories !== undefined) return activeSource.categories
    // 「推荐」视图聚合多个来源，分类取并集并去重。
    const seen = new Set<string>()
    const merged: SourceCategory[] = []
    for (const source of sourcesForKind) {
      for (const item of source.categories ?? []) {
        if (seen.has(item.key)) continue
        seen.add(item.key)
        merged.push(item)
      }
    }
    return merged
  }, [activeSource, sourcesForKind])

  const sorts = React.useMemo<SourceSort[]>(() => activeSource?.sorts ?? [], [activeSource])

  const visibleCards = React.useMemo(() => {
    // 双重防护：即使旧请求晚到，也不把其它 kind 的卡片渲染到当前 tab。
    const kindFiltered = cards.filter(card => card.kind === activeKind)
    const filtered = category === '' ? kindFiltered : kindFiltered.filter(card => card.category === category)
    return sortCards(filtered, sort)
  }, [cards, category, sort, activeKind])

  /** 技能页顶部的精选条：取下载量最高的几条。 */
  /*
    精选独立于分类与搜索：固定取该来源的热门榜。
    早前从 `cards` 里取，切换分类时上方精选会跟着换，用户会觉得「我只想筛下面的列表」。
  */
  const [featuredPool, setFeaturedPool] = React.useState<ResourceCard[]>([])
  const [featuredLoading, setFeaturedLoading] = React.useState(false)
  React.useEffect(() => {
    if (view !== 'market' || activeKind !== 'skill') return
    let cancelled = false
    // 切来源/切页签时清空，避免短暂显示上一个来源的精选；分类切换不会走到这里。
    setFeaturedPool([])
    setFeaturedLoading(true)
    void connectorApi.list({
      kind: 'skill',
      limit: 30,
      ...(sourceId !== '' ? { sourceId } : {}),
    }).then(result => {
      if (!cancelled) setFeaturedPool(sortCards(result.cards, 'popular'))
    }).catch(() => { /* 精选失败不影响主列表 */ })
      .finally(() => { if (!cancelled) setFeaturedLoading(false) })
    return () => { cancelled = true }
  }, [view, activeKind, sourceId, reloadToken])

  const featured = React.useMemo(() => {
    if (activeKind !== 'skill') return []
    const sorted = featuredPool
    if (sorted.length <= FEATURED_COUNT) return sorted
    /*
      「换一批」要真的换内容：早前它只是把排序重置成 popular（本来就是默认值），
      点下去毫无变化。这里按 offset 轮换，取完一轮自动回到开头。
    */
    const start = featuredOffset % sorted.length
    const slice = sorted.slice(start, start + FEATURED_COUNT)
    return slice.length === FEATURED_COUNT ? slice : [...slice, ...sorted.slice(0, FEATURED_COUNT - slice.length)]
  }, [featuredPool, activeKind, featuredOffset])

  // 换一批：每次前进一批；结果集变化时重置，避免停在越界位置。
  React.useEffect(() => { setFeaturedOffset(0) }, [activeKind, sourceId, query])

  /*
    详情翻译：只对「看起来是英文」的文本发起，避免把中文内容再翻一遍。
    翻译失败时状态为 error，界面显示「重试」；服务未启用时保持 idle（不显示任何按钮）。
  */
  /** 详情对应的当前安装记录：技能详情不携带 enabled，需回查已安装列表。 */
  const detailInstalled = React.useMemo(() => {
    if (detail === undefined) return undefined
    return state?.installed.find(item => refKey(item.ref) === refKey(detail.ref) && (detail.location === undefined || item.path === detail.location || item.ref.id === detail.ref.id))
  }, [detail, state])
  const detailDisabled = detail?.extra?.enabled === false || detailInstalled?.extra?.enabled === false
  const detailKey = detail?.ref === undefined ? '' : `${detail.ref.sourceId}|${detail.ref.kind}|${detail.ref.id}|${detailOpen ? 'open' : 'closed'}`
  const detailKeyRef = React.useRef(detailKey)
  detailKeyRef.current = detailKey

  const runTranslation = React.useCallback(async (
    text: string,
    apply: (state: TranslationState) => void,
    onSuccess?: () => void,
  ) => {
    apply({ status: 'loading' })
    try {
      const result = await connectorApi.translate(text)
      if (!result.available) {
        // 翻译插件未启用：不是失败，不提供重试。
        apply({ status: 'idle' })
        return
      }
      if (result.translated.trim() !== '') {
        apply({ status: 'ready', text: result.translated })
        onSuccess?.()
        return
      }
      apply({ status: 'error' })
    } catch {
      apply({ status: 'error' })
    }
  }, [])

  /** 概述是 Markdown：先翻译 token 再渲染 HTML，代码块只翻注释。 */
  const runReadmeTranslation = React.useCallback(async (
    markdown: string,
    apply: (state: TranslationState) => void,
    onSuccess?: () => void,
  ) => {
    apply({ status: 'loading' })
    try {
      const status = await connectorApi.translateStatus()
      if (!status.available) {
        apply({ status: 'idle' })
        return
      }
      let attempted = 0
      let translated = 0
      const html = await translateMarkdown(markdown, async (text) => {
        attempted += 1
        const result = await connectorApi.translate(text)
        if (!result.available || result.translated.trim() === '') return undefined
        translated += 1
        return result.translated
      })
      // 个别片段失败按原文保留；全部失败才算翻译失败，提供重试。
      if (attempted > 0 && translated === 0) {
        apply({ status: 'error' })
        return
      }
      apply({ status: 'ready', text: html })
      onSuccess?.()
    } catch {
      apply({ status: 'error' })
    }
  }, [])

  React.useEffect(() => {
    if (!detailOpen || detail === undefined) {
      setSummaryTranslation({ status: 'idle' })
      setReadmeTranslation({ status: 'idle' })
      setMcpToolTranslations({})
      setMcpToolsShowOriginal(false)
      return
    }
    const key = detailKey
    const summary = looksEnglish(detail.summary) ? detail.summary : ''
    const readme = detail.readme !== undefined && looksEnglish(detail.readme) ? detail.readme : ''
    setSummaryTranslation(summary === '' ? { status: 'idle' } : { status: 'loading' })
    setReadmeTranslation(readme === '' ? { status: 'idle' } : { status: 'loading' })
    const toolTexts = (detail.mcpTools ?? []).filter(tool => tool.description !== '' && looksEnglish(tool.description))
    setMcpToolTranslations(Object.fromEntries(toolTexts.map(tool => [tool.name, { status: 'loading' } as TranslationState])))

    void (async () => {
      const status = await connectorApi.translateStatus().catch(() => undefined)
      if (detailKeyRef.current !== key) return
      if (status?.available !== true) {
        setSummaryTranslation({ status: 'idle' })
        setReadmeTranslation({ status: 'idle' })
        setMcpToolTranslations({})
        return
      }
      const translateSummary = async (text: string): Promise<TranslationState> => {
        if (text === '') return { status: 'idle' }
        try {
          const result = await connectorApi.translate(text)
          return result.translated.trim() !== ''
            ? { status: 'ready', text: result.translated }
            : { status: 'error' }
        } catch {
          return { status: 'error' }
        }
      }
      const translateReadmeHtml = async (markdown: string): Promise<TranslationState> => {
        if (markdown === '') return { status: 'idle' }
        try {
          let attempted = 0
          let translated = 0
          const html = await translateMarkdown(markdown, async (text) => {
            attempted += 1
            const result = await connectorApi.translate(text)
            if (result.translated.trim() === '') return undefined
            translated += 1
            return result.translated
          })
          return attempted > 0 && translated === 0
            ? { status: 'error' }
            : { status: 'ready', text: html }
        } catch {
          return { status: 'error' }
        }
      }
      const translateTools = async (): Promise<Record<string, TranslationState>> => {
        if (toolTexts.length === 0) return {}
        const entries = await Promise.all(toolTexts.map(async tool => [
          tool.name,
          await translateSummary(tool.description),
        ] as const))
        return Object.fromEntries(entries)
      }
      const [nextSummary, nextReadme, nextTools] = await Promise.all([
        translateSummary(summary),
        translateReadmeHtml(readme),
        translateTools(),
      ])
      // 详情已切换则丢弃这次结果。
      if (detailKeyRef.current !== key) return
      setSummaryTranslation(nextSummary)
      setReadmeTranslation(nextReadme)
      setMcpToolTranslations(nextTools)
    })()
  }, [detailOpen, detail, detailKey])

  /**
   * MCP 安装/启动后连接是异步的：详情打开时若仍在 connecting/reconnecting，
   * 定时刷新详情，直到 connected/failed 或超时，避免一直显示旧状态。
   */
  React.useEffect(() => {
    if (!detailOpen || detail?.kind !== 'mcp' || detail.installed !== true) return
    if (detail.extra?.enabled === false) return
    const connector = detail.connector
    if (connector?.connected === true || connector?.state === 'failed' || connector?.state === 'waiting-credentials') return
    const ref = detail.ref
    const key = refKey(ref)
    const path = detailPath
    const startedAt = Date.now()
    const timer = window.setInterval(async () => {
      if (Date.now() - startedAt > 20_000) {
        window.clearInterval(timer)
        return
      }
      const next = await connectorApi.detail(ref, path).catch(() => undefined)
      if (next === undefined || detailKeyRef.current !== `${key}|open`) {
        window.clearInterval(timer)
        return
      }
      setDetail(next)
      const status = next.connector
      if (status?.connected === true || status?.state === 'failed' || status?.state === 'waiting-credentials' || next.extra?.enabled === false) {
        window.clearInterval(timer)
      }
    }, 1500)
    return () => window.clearInterval(timer)
  }, [detailOpen, detail, detailPath])

  /** frontmatter 占位符在 React 写入 innerHTML 后转成树表。 */
  React.useEffect(() => {
    if (!detailOpen || detail?.readme === undefined) return
    const frame = window.requestAnimationFrame(() => renderFrontmatterBlocks())
    return () => window.cancelAnimationFrame(frame)
  }, [detailOpen, detail, readmeTranslation, readmeShowOriginal])

  /**
   * 「使用」：新建会话，并在输入框里预置 `/技能名 `。
   *
   * DSH 的技能引用走输入框的 `/` 触发（host 端识别前导 /name 后注入技能正文），
   * 所以这里只需要让 uiWorkspace.startSession 打开新会话并带上这段 prompt。
   */
  /**
   * 「使用」分两类：
   * - 技能：/技能名 触发技能注入；
   * - MCP/CLI 连接器：读取意图示例，随机一条作为新会话提示词。
   */
  const startResourceUse = React.useCallback((detail: ResourceDetail) => {
    const uiWorkspace = clientContext?.get?.('uiWorkspace') as
      | { startSession?: (workspaceId?: string, options?: { prompt?: string }) => void }
      | undefined
    if (uiWorkspace?.startSession === undefined) {
      notifyError('当前环境不支持新建会话')
      return
    }
    try {
      if (detail.kind === 'mcp') {
        const examples = (detail.examples ?? []).map(item => item.trim()).filter(Boolean)
        const prompt = examples.length > 0
          ? examples[Math.floor(Math.random() * examples.length)]!
          : translate('connectorUsePrompt').replace('{name}', detail.name)
        uiWorkspace.startSession(undefined, { prompt })
        return
      }
      const rawName = detail.location === undefined || detail.location === ''
        ? detail.name
        : detail.location.split('/').filter(Boolean).pop() ?? detail.name
      // 停用目录形如 `.name.disabled`；即使后续允许从停用态使用，也不能把该后缀带进 / 命令。
      const skillName = rawName.replace(/^\./u, '').replace(/\.disabled$/u, '')
      uiWorkspace.startSession(undefined, { prompt: `/${skillName} ` })
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    }
  }, [notifyError])

  /** 打开 CLI OAuth 授权页，并用 opener=null 保持 noopener 语义。 */
  const openCliAuthUrl = React.useCallback((url: string): void => {
    // 不能把 noopener 放进 features：浏览器会因此返回 null，误判为弹窗被拦截。
    const opened = window.open(url, '_blank')
    if (opened === null) {
      notifyError(translate('cliAuthPopupBlocked'))
      return
    }
    opened.opener = null
  }, [notifyError])

  /** 轮询 CLI 授权结果；成功后刷新卡片与当前详情。 */
  const awaitCliAuthorization = React.useCallback(async (ref: ResourceRef, initialUrl?: string): Promise<void> => {
    const key = refKey(ref)
    let lastAuthUrl = initialUrl
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 2_000))
      const status = await connectorApi.cliAuthStatus(ref).catch(() => undefined)
      if (status?.authUrl !== undefined && status.authUrl !== lastAuthUrl) {
        lastAuthUrl = status.authUrl
        openCliAuthUrl(status.authUrl)
      }
      if (status?.authorized !== true) continue
      closeAuthToast(key)
      await refreshState({ force: true })
      const next = await connectorApi.detail(ref, detailPath).catch(() => undefined)
      if (next !== undefined) {
        setDetail(previous => previous !== undefined && refKey(previous.ref) === key ? next : previous)
      }
      notifySuccess(translate('cliAuthSuccess'))
      return
    }
  }, [closeAuthToast, detailPath, notifySuccess, openCliAuthUrl, refreshState])

  const awaitMcpOAuthAuthorization = React.useCallback(async (ref: ResourceRef): Promise<void> => {
    const key = refKey(ref)
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 2_000))
      const status = await connectorApi.mcpOAuthStatus(ref).catch(() => undefined)
      if (status?.authorized !== true) continue
      closeAuthToast(key)
      await refreshState({ force: true })
      const next = await connectorApi.detail(ref, detailPath).catch(() => undefined)
      if (next !== undefined) {
        setDetail(previous => previous !== undefined && refKey(previous.ref) === key ? next : previous)
      }
      notifySuccess(translate('cliAuthSuccess'))
      return
    }
  }, [closeAuthToast, detailPath, notifySuccess, refreshState])

  const runMcpOAuthAuthorize = React.useCallback(async (ref: ResourceRef, name?: string) => {
    const key = refKey(ref)
    setBusy(`mcp-oauth:${key}`)
    closeAuthToast(key)
    const toastId = Toast.info({
      content: translate('cliAuthorizing').replace('{name}', name ?? ref.id),
      duration: 0,
      showClose: true,
      icon: React.createElement(Spin, { size: 'small' }),
    })
    authToasts.current.set(key, toastId)
    try {
      const result = await connectorApi.mcpOAuthAuthorize(ref)
      if (result.url !== undefined) openCliAuthUrl(result.url)
      void awaitMcpOAuthAuthorization(ref)
    } catch (reason) {
      closeAuthToast(key)
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }, [awaitMcpOAuthAuthorization, closeAuthToast, notifyError, openCliAuthUrl])

  const runCliAuthorize = React.useCallback(async (ref: ResourceRef, name?: string) => {
    const key = refKey(ref)
    setBusy(`cli-auth:${key}`)
    closeAuthToast(key)
    const toastId = Toast.info({
      content: translate('cliAuthorizing').replace('{name}', name ?? ref.id),
      duration: 0,
      showClose: true,
      icon: React.createElement(Spin, { size: 'small' }),
    })
    authToasts.current.set(key, toastId)
    try {
      const result = await connectorApi.cliAuthorize(ref)
      if (result.url !== undefined) openCliAuthUrl(result.url)
      void awaitCliAuthorization(ref, result.url)
    } catch (reason) {
      closeAuthToast(key)
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }, [awaitCliAuthorization, closeAuthToast, notifyError, openCliAuthUrl])

  const runCliLogout = React.useCallback(async (ref: ResourceRef): Promise<void> => {
    const key = refKey(ref)
    setBusy(`cli-logout:${key}`)
    try {
      await connectorApi.cliLogout(ref)
      await refreshState({ force: true })
      const next = await connectorApi.detail(ref, detailPath).catch(() => undefined)
      if (next !== undefined) {
        setDetail(previous => previous !== undefined && refKey(previous.ref) === key ? next : previous)
      }
      notifySuccess(translate('cliLogoutSuccess'))
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }, [detailPath, notifyError, notifySuccess, refreshState])

  /** 保存连接器凭据后刷新详情，让「安装」按钮从禁用变为可用。 */
  const saveConnectorCredentials = React.useCallback(async () => {
    const connector = detail?.connector
    if (connector === undefined || detail === undefined) return
    const missing = connector.fields.filter(field => field.required && field.configured !== true && (connectorDraft[field.key] ?? '').trim() === '')
    if (missing.length > 0) {
      notifyError(`请填写：${missing.map(field => field.label).join('、')}`)
      return
    }
    setConnectorSaving(true)
    try {
      for (const field of connector.fields) {
        const value = connectorDraft[field.key]
        if (value !== undefined && value.trim() !== '') {
          await connectorApi.setConnectorCredential(connector.id, field.key, value, detail.ref.sourceId)
        }
      }
      notifySuccess('凭据已保存')
      setConnectorDraft({})
      setConnectorAuthOpen(false)
      const next = await connectorApi.detail(detail.ref, detailPath).catch(() => undefined)
      if (next !== undefined) setDetail(next)
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setConnectorSaving(false)
    }
  }, [connectorDraft, detail, notifyError])

  const openDetail = React.useCallback(async (ref: ResourceRef, path?: string) => {
    setDetailOpen(true)
    setDetail(undefined)
    setDetailKind(ref.kind)
    setDetailPath(path)
    /*
      详情每次打开都从默认态开始：描述展开是**这次查看**的局部状态，
      不能沿用上一次（实测展开后关闭再打开，长描述仍然是展开的）。
    */
    setDescCollapsed(true)
    setDescShowOriginal(false)
    setReadmeShowOriginal(false)
    setConnectorDraft({})
    setConnectorAuthOpen(false)
    try {
      const next = await connectorApi.detail(ref, path)
      setDetail(next)
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    }
  }, [])

  /**
   * 安装/卸载/更新之后的统一同步。
   *
   * 之前只做 `refreshState()`，导致三处状态滞后（实测）：
   *   - 市场卡片仍带「已安装」标记与「+」按钮；
   *   - 已打开的详情面板仍显示旧状态（卸载完按钮还是「卸载」）；
   *   - 批量卸载后列表不重新取数。
   * 这里一次性把状态、当前查询的卡片、以及命中的详情都对齐。
   */
  const refreshAfterMutation = React.useCallback(async (ref?: ResourceRef) => {
    clearMarketCache()
    await refreshState({ force: true })

    if (view === 'market') {
      const result = await connectorApi.list({
        kind: activeKind,
        query,
        limit: PAGE_SIZE,
        ...(category !== '' ? { category } : {}),
        ...(sourceId !== '' ? { sourceId } : {}),
      })
      setNextCursor(result.cursor)
      writeMarketCache(activeKind, sourceId, category, query, {
        cards: result.cards,
        errors: result.errors,
        ...(result.cursor !== undefined ? { cursor: result.cursor } : {}),
      })
      setCards(result.cards)
      setSearchErrors(result.errors)
    }

    // 精选是独立取数的池子，安装/卸载后必须一起刷新，否则「已安装」状态会滞后。
    if (activeKind === 'skill') {
      const featuredResult = await connectorApi.list({
        kind: 'skill',
        limit: PAGE_SIZE,
        ...(sourceId !== '' ? { sourceId } : {}),
      }).catch(() => undefined)
      if (featuredResult !== undefined) setFeaturedPool(sortCards(featuredResult.cards, 'popular'))
    }

    if (ref !== undefined && detail !== undefined
      && detail.ref.sourceId === ref.sourceId
      && detail.ref.kind === ref.kind
      && detail.ref.id === ref.id) {
      const next = await connectorApi.detail(ref, detailPath ?? installedRows.find(item =>
        item.ref.sourceId === ref.sourceId && item.ref.id === ref.id,
      )?.path).catch(() => undefined)
      /*
        卸载后详情可能取不到（本地扫描的技能没有市场条目）。
        不关闭抽屉：保留原内容并把状态降级为「未安装」，让用户看见操作结果。
      */
      if (next === undefined) {
        setDetail(previous => previous === undefined ? undefined : { ...previous, installed: false })
      } else {
        setDetail(next)
      }
    }
  }, [activeKind, category, detail, query, refreshState, sourceId, view])

  /**
   * 卸载。
   *
   * 入参故意只要「ref + 名称 + 是否本地发现」，不要整个 InstalledArtifact：
   * 详情面板的按钮早前是从 `installedRows` 里查记录再调用，一旦列表状态还没刷新
   * （例如刚装完就打开详情），查不到就 `if (row !== undefined)` 静默什么都不做——
   * 用户看到的就是「点卸载没有任何反应」。
   */
  const runInstall = React.useCallback(async (ref: ResourceRef) => {
    setBusy(`install:${refKey(ref)}`)
        try {
      /*
        技能默认装到 DSH 全局技能目录 `<DSH_HOME>/skills`（宿主 `skillRoots()` 里唯一 defaultSelected 的根）。

        早前弹了一整屏 agent 目录勾选，用户默认只需要一种结果：装上、能用。
        需要指定别的目录属于进阶场景，等真有需求再作为选项暴露。
      */
      const artifact = await connectorApi.install({ ref })
      const failed = typeof artifact.extra?.failedTargets === 'string' ? artifact.extra.failedTargets : undefined
      // 提示用安装后的真实名称，而不是 ref.id（ref.id 带来源前缀，用户读不懂）。
      notifySuccess(failed === undefined ? `已安装 ${artifact.name}` : `已安装 ${artifact.name}；部分目标失败：${failed}`)
      if (typeof artifact.extra?.cliAuthUrl === 'string') {
        openCliAuthUrl(artifact.extra.cliAuthUrl)
        notifySuccess(translate('cliAuthOpened'))
      } else if (artifact.extra?.cliAuthPending === true) {
        notifySuccess(translate('cliAuthPending'))
      }
      /*
        走统一同步：它会先清缓存再 `refreshState({ force: true })`。
        早前这里先 `refreshState()` 后 `clearMarketCache()`，命中的是旧缓存，
        已安装计数与列表都要等下次刷新才更新（实测装完计数仍是 105）。
      */
      await refreshAfterMutation(ref)
    } catch (reason) {
      if (reason instanceof InstallConflictError) {
        const names = reason.targets.join('、')
        if (await askConfirm({
          title: translate('install'),
          message: `目标目录已存在同名技能（${names}），确认覆盖？`,
          confirmText: translate('confirmOverride'),
        })) {
          try {
            const forced = await connectorApi.install({ ref, force: true })
            const failed = typeof forced.extra?.failedTargets === 'string' ? forced.extra.failedTargets : undefined
            notifySuccess(failed === undefined ? `已覆盖安装 ${forced.name}` : `已覆盖安装 ${forced.name}；部分目标失败：${failed}`)
            await refreshAfterMutation(ref)
            return
          } catch (reason) {
            notifyError(reason instanceof Error ? reason.message : String(reason))
            return
          }
        }
        notifySuccess('已取消覆盖安装')
        return
      }
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }, [refreshAfterMutation, openCliAuthUrl, awaitMcpOAuthAuthorization, closeAuthToast])

  /**
   * 卸载一个条目。
   *
   * 本地扫描到的技能没有安装记录，后端在 `force !== true` 时回一条「将删除目录：…」，
   * 这里据此弹二次确认——把**具体路径**摆在用户眼前才叫确认，只说「确认卸载？」
   * 等于让用户盲签一个 rm -rf。
   */
  const runUninstall = React.useCallback(async (target: {
    ref: ResourceRef
    name: string
    unmanaged: boolean
  }) => {
    const artifact = { ref: target.ref, name: target.name }
    const unmanaged = target.unmanaged
    if (!unmanaged && !(await askConfirm({
      title: translate('uninstall'),
      message: uninstallConfirmMessage(target.name, target.ref.kind),
      confirmText: translate('confirm'),
      danger: true,
    }))) return
    setBusy(`uninstall:${refKey(artifact.ref)}`)
    try {
      try {
        const result = await connectorApi.uninstall({ ref: artifact.ref })
        if (result.removed !== true) throw new Error('没有找到可卸载的技能副本')
      } catch (reason) {
        const message = reason instanceof Error ? reason.message : String(reason)
        if (message.includes('用户修改') || message.includes('不一致')) {
          if (!(await askConfirm({
            title: translate('uninstall'),
            message: translate('confirmForce'),
            confirmText: translate('confirm'),
            danger: true,
          }))) return
          const forced = await connectorApi.uninstall({ ref: artifact.ref, force: true })
          if (forced.removed !== true) throw new Error('没有找到可卸载的技能副本')
        } else if (message.startsWith('将删除目录：')) {
          // 本地发现的技能：把路径原样给用户确认后再真删。
          const path = message.replace('将删除目录：', '')
          if (!(await askConfirm({
            title: translate('uninstall'),
            message: translate('confirmRemoveLocal'),
            detail: path,
            confirmText: translate('confirm'),
            danger: true,
          }))) return
          const forced = await connectorApi.uninstall({ ref: artifact.ref, force: true })
          if (forced.removed !== true) throw new Error('没有找到可卸载的技能副本')
        } else {
          throw reason
        }
      }
      notifySuccess(`已卸载 ${artifact.name}`)
      await refreshAfterMutation(artifact.ref)
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }, [refreshAfterMutation])

  /** 启动已安装 MCP 并等待连接结果。 */
  const runStartConnector = React.useCallback(async (ref: ResourceRef, name: string) => {
    setBusy(`start:${refKey(ref)}`)
    try {
      const result = await connectorApi.startConnector(ref)
      notifySuccess(result.state === 'connected'
        ? `已启动 ${name}${result.toolCount !== undefined ? ` · ${result.toolCount} 个工具` : ''}`
        : `已启动 ${name}，正在连接`)
      await refreshAfterMutation(ref)
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }, [notifyError, refreshAfterMutation])

  /** 停用已安装 MCP。 */
  const runStopConnector = React.useCallback(async (ref: ResourceRef, name: string) => {
    setBusy(`stop:${refKey(ref)}`)
    try {
      await connectorApi.stopConnector(ref)
      notifySuccess(`已停用 ${name}`)
      await refreshAfterMutation(ref)
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }, [notifyError, refreshAfterMutation])

  const runUpdate = React.useCallback(async (artifact: InstalledArtifact) => {
    setBusy(`update:${refKey(artifact.ref)}`)
    try {
      await connectorApi.update(artifact.ref)
      notifySuccess(`已更新 ${artifact.name}`)
      await refreshAfterMutation(artifact.ref)
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }, [refreshAfterMutation])

  /** 只更新本地已安装记录里的开关状态，不整页刷新。 */
  const applyEnabledLocally = React.useCallback((rows: InstalledArtifact[], enabled: boolean) => {
    const keys = new Set(rows.map(row => `${row.ref.sourceId}|${row.ref.kind}|${row.ref.id}`))
    setState(previous => {
      if (previous === undefined) return previous
      const next: ConnectorState = {
        ...previous,
        installed: previous.installed.map(item =>
          keys.has(`${item.ref.sourceId}|${item.ref.kind}|${item.ref.id}`)
            ? { ...item, extra: { ...item.extra, enabled } }
            : item,
        ),
      }
      stateCache = next
      return next
    })
  }, [])

  /** 切换单个技能的启用状态：真正改名目录，只更新卡片开关。 */
  const toggleSkill = React.useCallback(async (row: InstalledArtifact, enabled: boolean) => {
    setBusy(`toggle:${row.name}`)
        try {
      await connectorApi.setSkillEnabled(row.ref, enabled)
      // 只改这一张卡的开关，不重扫/重绘整页（否则会闪空）。
      applyEnabledLocally([row], enabled)
      notifySuccess(enabled ? `已启用 ${row.name}` : `已停用 ${row.name}`)
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }, [refreshState])

  /** 批量启用/停用。 */
  const batchToggle = React.useCallback(async (enabled: boolean) => {
    if (selectedSkills.length === 0) return
    setBusy('batch')
    const failed: string[] = []
    const succeeded: string[] = []
    for (const name of selectedSkills) {
      const row = installedRows.find(item => item.name === name)
      if (row === undefined || row.kind !== 'skill' || row.extra?.writable === false) continue
      // 已经是目标状态就跳过：只读/已停用的条目重复停用会触发 ENOENT。
      if ((row.extra?.enabled !== false) === enabled) continue
      try {
        await connectorApi.setSkillEnabled(row.ref, enabled)
        succeeded.push(name)
      } catch (reason) {
        failed.push(`${name}: ${reason instanceof Error ? reason.message : String(reason)}`)
      }
    }
    setSelectedSkills([])
    setBusy(undefined)
    applyEnabledLocally(installedRows.filter(row => succeeded.includes(row.name)), enabled)
    notifySuccess(
      failed.length === 0
        ? `已${enabled ? '启用' : '停用'} ${succeeded.length} 项`
        : `已${enabled ? '启用' : '停用'} ${succeeded.length} 项，失败：${failed.join('；')}`,
    )
  }, [installedRows, selectedSkills])  /** 批量卸载。 */
  const batchUninstall = React.useCallback(async () => {
    if (selectedSkills.length === 0) return
    if (!(await askConfirm({
      title: translate('uninstall'),
      message: `确认卸载选中的 ${selectedSkills.length} 项？`,
      confirmText: translate('confirm'),
      danger: true,
    }))) return
    setBusy('batch')
    const failed: string[] = []
    for (const name of selectedSkills) {
      const row = installedRows.find(item => item.name === name)
      if (row === undefined || row.kind !== 'skill' || row.extra?.writable === false) continue
      try {
        await connectorApi.uninstall({ ref: row.ref })
      } catch (reason) {
        failed.push(`${name}: ${reason instanceof Error ? reason.message : String(reason)}`)
      }
    }
    setSelectedSkills([])
    setBusy(undefined)
    try {
      // 批量卸载后详情多半已失效：直接关掉，避免留下指向已删条目的抽屉。
      if (detail !== undefined) {
        setDetailOpen(false)
        setDetail(undefined)
      }
      await refreshAfterMutation()
      notifySuccess(failed.length === 0 ? `已卸载 ${selectedSkills.length} 项` : `部分失败：${failed.join('；')}`)
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    }
  }, [detail, installedRows, refreshAfterMutation, selectedSkills])

  /** 打开绑定弹窗：成员从真实在线列表里选，不让用户手打名字。 */
  const openBind = React.useCallback(async (artifact: InstalledArtifact) => {
    setBindTarget(artifact)
    setSelectedMember('')
    setMembersLoading(true)
    try {
      const result = await connectorApi.members()
      setMembers(result.members)
    } catch (reason) {
      setMembers([])
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setMembersLoading(false)
    }
  }, [])

  const confirmBind = React.useCallback(async () => {
    const artifact = bindTarget
    const name = selectedMember
    if (artifact === undefined || name === '') return
    setBusy(`bind:${artifact.name}`)
    try {
      if (artifact.kind === 'team') await connectorApi.bind(name, undefined, artifact.ref.id)
      else await connectorApi.bind(name, artifact.ref.id)
      notifySuccess(`已绑定 ${name} → ${artifact.name}`)
      setBindTarget(undefined)
      await refreshState()
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }, [bindTarget, selectedMember, refreshState])

  const runImport = React.useCallback(async () => {
    const path = await askPrompt({
      title: translate('import'),
      message: translate('importPrompt'),
      placeholder: translate('importPlaceholder'),
    })
    if (path === undefined || path.trim() === '') return
    setBusy('import')
    try {
      const artifact = await connectorApi.importPath(path.trim())
      notifySuccess(`已导入 ${artifact.name}`)
      clearMarketCache()
      setView('installed')
      await refreshState()
    } catch (reason) {
      notifyError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(undefined)
    }
  }, [refreshState])

  /** 来源启停后强制重新搜索：清掉旧卡片并触发一次新的搜索。 */
  const reloadMarket = React.useCallback(() => {
    clearMarketCache()
    setForceReload(true)
    setReloadToken(token => token + 1)
  }, [])

  /** 完整刷新：清缓存、重取状态、重新搜索。市场与已安装两个头部都提供入口。 */
  const runRefresh = React.useCallback(() => {
    void connectorApi.refresh()
      .then(() => refreshState({ force: true }))
      .then(() => { reloadMarket() })
  }, [refreshState, reloadMarket])


  const switchTab = React.useCallback((key: TabKey) => {
    /*
      切标签必须同时清空旧卡片并触发重搜。

      早前只改 `tab`：新标签的来源与副标签会立刻更新，但 `cards` 还是上一次
      搜索的结果，于是「专家团」页显示技能卡片（实测）。这里清空卡片、重置
      副标签、分类、排序与搜索词，并推进 `reloadToken` 让搜索 effect 重新跑。
    */
    // 立即作废在途搜索：旧请求返回后不得再写 cards。
    searchRequestRef.current += 1
    setCards([])
    setSearchErrors([])
    setLoading(true)
    setDetailOpen(false)
    setTab(key)
    setView('market')
    /*
      切页签**保留搜索词**：清空会让同一个关键词下的缓存失效，用户来回切一次就
      要重新加载一次（实测 4 次切换触发 2 次请求）。跨类型沿用搜索词也更符合
      「我刚搜的东西换个 tab 看看」的直觉。
    */
    setExpertTab('expert')
    setCategory('')
    setSort('default')
    setSourceId(DEFAULT_SOURCE[key])
    setReloadToken(token => token + 1)
  }, [])

  /** 已安装卡片的操作回调；市场页显示已安装卡片时复用同一套菜单。 */
  const installedActionsFor = (row: InstalledArtifact): InstalledActions => ({
    onStart: () => { void runStartConnector(row.ref, row.name) },
    onStop: () => { void runStopConnector(row.ref, row.name) },
    onUnbind: () => {
      void runUninstall({ ref: row.ref, name: row.name, unmanaged: row.extra?.managed === false })
    },
    onUpdate: () => { void runUpdate(row) },
    onBind: () => { void openBind(row) },
    ...(row.extra?.cli === true ? {
      onCliAuthorize: () => { void runCliAuthorize(row.ref, row.name) },
      onCliLogout: () => { void runCliLogout(row.ref) },
    } : {}),
    ...(row.extra?.mcpOAuth === true ? {
      onMcpOAuthAuthorize: () => { void runMcpOAuthAuthorize(row.ref, row.name) },
    } : {}),
  })

  const placeholder = translate(`search.${tab}` as never)

  return React.createElement(
    'div',
    { className: 'dsh-connector-root' },
    /*
      「已安装」是**独立页**，不是市场页下方多出来的一行。

      进入后顶部整条换成：返回箭头 + 「已安装技能 (N)」+ 该页自己的搜索与
      批量管理；主标签页在已安装页里隐藏——否则标题和标签同时占两行，用户分不清
      自己在哪一层（截图反馈）。
    */
    view === 'installed'
      ? React.createElement(
        'header',
        { className: 'dsh-connector-header dsh-connector-installed-header' },
        React.createElement(
          'div',
          { className: 'dsh-connector-installed-heading' },
          React.createElement(
            Tooltip,
            { content: translate('back'), position: 'bottom' },
            React.createElement(
              'button',
              {
                type: 'button',
                className: 'dsh-connector-back',
              'aria-label': translate('back'),
              onClick: () => { setView('market'); setBatchMode(false); setSelectedSkills([]) },
              },
              React.createElement(IconBack, { size: 'small' }),
            ),
          ),
          React.createElement(
            'h1',
            { className: 'dsh-connector-installed-title' },
            `${installedTitleText} (${installedRows.length})`,
          ),
        ),
        React.createElement(
          'div',
          { className: 'dsh-connector-header-actions' },
          React.createElement(Input, {
            className: 'dsh-connector-search',
            placeholder: installedSearchPlaceholder,
            value: installedQuery,
            onChange: (value: string) => setInstalledQuery(value),
            prefix: React.createElement(IconSearch, { size: 'small' }),
            showClear: true,
          }),
          batchMode
            ? React.createElement(Button, {
              theme: 'borderless',
              onClick: () => { setBatchMode(false); setSelectedSkills([]) },
            }, translate('exitBatch'))
            : React.createElement(Button, {
              theme: 'borderless',
              icon: React.createElement(IconList, { size: 'small' }),
              onClick: () => setBatchMode(true),
            }, translate('batchManage')),
        ),
      )
      : React.createElement(
        'header',
        { className: 'dsh-connector-header' },
        React.createElement(
          'nav',
          { className: 'dsh-connector-tabs' },
          ...TAB_ORDER.map(key => React.createElement(
            'button',
            {
              key,
              className: 'dsh-connector-tab',
              'data-active': tab === key ? 'true' : 'false',
              onClick: () => switchTab(key),
            },
            React.createElement('span', { className: 'dsh-connector-tab-icon' }, React.createElement(TabIcon, { kind: key })),
            translate(`tabs.${key}` as never),
          )),
        ),
        React.createElement(
          'div',
          { className: 'dsh-connector-header-actions' },
          React.createElement(Input, {
            className: 'dsh-connector-search',
            placeholder,
            value: query,
            onChange: (value: string) => setQuery(value),
            prefix: React.createElement(IconSearch, { size: 'small' }),
            showClear: true,
          }),
          React.createElement(
            Button,
            {
              theme: 'borderless',
              onClick: () => setView('installed'),
              icon: React.createElement(IconFolder, { size: 'small' }),
            },
            `${translate('views.installed')}(${installedRows.length})`,
          ),
          tab === 'expert'
            ? React.createElement(Button, { theme: 'outline', onClick: () => { void runImport() }, loading: busy === 'import' }, translate('import'))
            : null,
          React.createElement(Button, { theme: 'borderless', onClick: runRefresh }, translate('refresh')),
        ),
      ),
          // 批量选择条：只在批量模式下出现，含全选与三个批量动作。
          view === 'installed' && batchMode
            ? React.createElement(
              'div',
              { className: 'dsh-connector-batch-strip' },
              React.createElement(Button, {
                theme: 'borderless',
                disabled: selectableRows.length === 0,
                onClick: () => {
                  const all = selectableRows.map(row => row.name)
                  setSelectedSkills(selectedSkills.length === all.length ? [] : all)
                },
              }, selectedSkills.length === selectableRows.length && selectableRows.length > 0 ? translate('unselectAll') : translate('selectAll')),
              React.createElement('span', { className: 'dsh-connector-muted' }, `已选 ${selectedSkills.length} 项`),
              React.createElement(Button, { theme: 'borderless', disabled: selectedSkills.length === 0, onClick: () => { void batchToggle(true) } }, translate('enable')),
              React.createElement(Button, { theme: 'borderless', disabled: selectedSkills.length === 0, onClick: () => { void batchToggle(false) } }, translate('disable')),
              React.createElement(Button, { theme: 'borderless', type: 'danger', disabled: selectedSkills.length === 0, onClick: () => { void batchUninstall() } }, translate('uninstall')),
            )
            : null,
    tab === 'expert'
      ? React.createElement(
        'nav',
        { className: 'dsh-connector-subtabs' },
        ...(['expert', 'team'] as ExpertTabKey[]).map(key => React.createElement('button', {
          key,
          className: 'dsh-connector-subtab',
          'data-active': expertTab === key ? 'true' : 'false',
          onClick: () => {
            setCards([])
            setSearchErrors([])
            setCategory('')
            setExpertTab(key)
            setReloadToken(token => token + 1)
          },
        }, translate(`subTabs.${key}` as never))),
      )
      : null,
    /*
      精选骨架只在**首次**加载出现。
      分类切换属于「只刷新下方列表」，顶部已有内容不应该退回骨架（实测会闪一下）。
    */
    view === 'market' && featuredLoading && featuredPool.length === 0 && activeKind === 'skill'
      ? React.createElement(SkeletonFeatured)
      : null,
    // 精选区不随列表 loading 消失：分类切换只刷新下方网格。
    view === 'market' && activeKind === 'skill' && featured.length > 0
      ? React.createElement(
        'section',
        { className: 'dsh-connector-featured' },
        React.createElement(
          'div',
          { className: 'dsh-connector-section-head' },
          React.createElement('h2', { className: 'dsh-connector-section-title' }, translate('featured')),
          React.createElement(Button, {
            theme: 'borderless',
            onClick: () => { setFeaturedOffset(value => value + FEATURED_COUNT) },
          }, translate('featuredMore')),
        ),
        React.createElement(
          'div',
          { className: 'dsh-connector-featured-row' },
          ...featured.map(card => React.createElement(
            'article',
            {
              key: `featured-${refKey(card.ref)}`,
              className: 'dsh-connector-featured-card',
              onClick: () => { void openDetail(card.ref) },
            },
            React.createElement(
              'div',
              { className: 'dsh-connector-featured-icon' },
              React.createElement(SkillIcon, { name: card.name, icon: card.icon, size: 36 }),
            ),
            React.createElement(
              'div',
              { className: 'dsh-connector-featured-text' },
              React.createElement(
                'div',
                { className: 'dsh-connector-featured-title' },
                React.createElement(Typography.Text, {
                  className: 'dsh-connector-featured-name',
                  ellipsis: true,
                }, card.name),
              ),
              React.createElement(Typography.Text, {
                className: 'dsh-connector-featured-desc',
                type: 'tertiary',
                ellipsis: true,
              }, card.summary),
              React.createElement(
                'span',
                { className: 'dsh-connector-featured-stats' },
                card.downloads !== undefined ? `${formatCount(card.downloads)} ${translate('uses')}` : '',
              ),
            ),
            card.installed
              ? null
              : React.createElement(
                'span',
                { className: 'dsh-connector-icon-action', role: 'presentation' },
                React.createElement(IconPlus, { size: 'small' }),
              ),
          )),
        ),
      )
      : null,
    /*
      来源做成页签：第一个是「推荐」（聚合全部已启用来源），后面每个来源一项。
      这取代了此前浮在内容上方的来源小标签——那里既不能切换视图，也让「这些
      卡片来自哪」变得含糊。
    */
    view === 'market' && state === undefined
      ? React.createElement(SkeletonSourceTabs)
      : null,
    view === 'market'
      ? React.createElement(
        'div',
        { className: 'dsh-connector-source-tabs', role: 'tablist' },
        ...sourcesForKind.map(source => {
          const tab = React.createElement(
            'button',
            {
              key: source.id,
              type: 'button',
              role: 'tab',
              className: 'dsh-connector-source-tab',
              'data-active': sourceId === source.id ? 'true' : 'false',
              'data-error': source.error !== undefined ? 'true' : 'false',
              onClick: () => {
                setSourceId(source.id)
                setCategory('')
                setSort('default')
              },
            },
            source.name,
            source.enabled ? null : React.createElement('span', { className: 'dsh-connector-muted' }, translate('disabled')),
          )
          // 来源说明改用 Tooltip，不再依赖浏览器原生 title。
          return source.description === undefined || source.description === ''
            ? tab
            : React.createElement(Tooltip, { key: source.id, content: source.description, position: 'bottom' }, tab)
        }),
      )
      : null,
    view === 'market' && loading && categories.length === 0
      ? React.createElement(SkeletonChips)
      : null,
    view === 'market' && (categories.length > 0 || sorts.length > 0)
      ? React.createElement(
        'div',
        { className: 'dsh-connector-toolbar' },
        React.createElement(
          'div',
          { className: 'dsh-connector-categories' },
          ...(categories.length === 0
            ? []
            : [
                React.createElement('button', {
                  key: '__all__',
                  className: 'dsh-connector-category',
                  'data-active': category === '' ? 'true' : 'false',
                  // 立即进入局部 loading：否则 220ms 防抖窗口内会闪一下空态。
                  onClick: () => { setLoading(true); setCategory('') },
                }, translate('all')),
                ...categories.map(item => React.createElement('button', {
                  key: item.key,
                  className: 'dsh-connector-category',
                  'data-active': category === item.key ? 'true' : 'false',
                  onClick: () => { setLoading(true); setCategory(item.key) },
                }, item.label)),
              ]),
        ),
        // 只有声明了排序能力的来源才展示排序控件；没有就不占位。
        sorts.length === 0
          ? null
          : React.createElement(
            'div',
            { className: 'dsh-connector-sort' },
            ...sorts.map(item => React.createElement('button', {
              key: item.key,
              className: 'dsh-connector-sort-item',
              'data-active': sort === item.key ? 'true' : 'false',
              onClick: () => setSort(item.key as SortKey),
            }, item.label)),
          ),
      )
      : null,
    view === 'market' && searchErrors.length > 0 && cards.length > 0
      ? React.createElement('div', { className: 'dsh-connector-error', role: 'status' }, searchErrors.map(error => `${error.sourceId}：${error.message}`).join('；'))
      : null,
    React.createElement(
      'main',
      {
        className: 'dsh-connector-body',
        ref: bodyRef,
        onScroll: handleBodyScroll,
      },
      view === 'market'
        ? (loading
            ? React.createElement(SkeletonGrid)

            : visibleCards.length === 0
              ? React.createElement(
                'div',
                { className: 'dsh-connector-empty' },
                searchErrors.length > 0
                  ? React.createElement(Empty, {
                    image: React.createElement(EmptyIllustration, { size: 140 }),
                    description: translate('sourceUnavailable'),
                    children: React.createElement(Button, {
                      theme: 'outline',
                      onClick: () => { void connectorApi.refresh().then(() => { reloadMarket() }) },
                    }, translate('refresh')),
                  })
                  : React.createElement(Empty, {
                    image: React.createElement(EmptyIllustration, { size: 140 }),
                    description: translate('emptyMarket'),
                  }),
              )
              : React.createElement(
                'div',
                { className: 'dsh-connector-grid' },
                ...visibleCards.map(card => {
                  const installedRow = installedRows.find(row =>
                    row.kind === card.kind &&
                    refKey(row.ref) === refKey(card.ref) &&
                    (card.installedPath === undefined || row.path === card.installedPath),
                  )
                  return renderCard(
                    card,
                    () => { void openDetail(card.ref, card.installedPath) },
                    () => { void runInstall(card.ref) },
                    busy === `install:${refKey(card.ref)}`,
                    installedRow,
                    installedRow === undefined ? undefined : installedActionsFor(installedRow),
                  )
                }),
                // 滚动加载时在网格末尾补 4 张骨架，提示「还有更多正在取」。
                ...(loadingMore
                  ? [0, 1, 2, 3].map(index => React.createElement(SkeletonCard, { key: `more-skeleton-${index}` }))
                  : []),
                ...(nextCursor !== undefined
                  ? [React.createElement('div', {
                    key: 'market-sentinel',
                    ref: marketSentinelRef,
                    className: 'dsh-connector-load-sentinel',
                    'aria-hidden': true,
                  })]
                  : []),
              ))
        : React.createElement(
          'div',
          { className: 'dsh-connector-installed-view' },
          stateLoading && installedRows.length === 0
            ? React.createElement(SkeletonGrid)
            : installedRows.length === 0
              ? React.createElement('div', { className: 'dsh-connector-empty' }, React.createElement(Empty, {
                image: React.createElement(EmptyIllustration, { size: 140 }),
                description: installedQuery.trim() === '' ? translate('emptyInstalled') : translate('emptyInstalledSearch'),
              }))
              : React.createElement(
              'div',
              { className: 'dsh-connector-installed-groups' },
              ...installedGroups.map(group => React.createElement(
                'section',
                { key: group.key, className: 'dsh-connector-installed-group' },
                React.createElement('h2', { className: 'dsh-connector-group-title' }, `${group.label} (${group.rows.length})`),
                React.createElement(
                  'div',
                  { className: 'dsh-connector-grid' },
                  ...group.rows.map(row => renderCard(
                    installedToCard(row),
                    () => { void openDetail(row.ref, row.path) },
                    undefined,
                    false,
                    row,
                    installedActionsFor(row),
                    {
                      batchMode,
                      selected: selectedSkills.includes(row.name),
                      onSelect: () => setSelectedSkills(current =>
                        current.includes(row.name) ? current.filter(item => item !== row.name) : [...current, row.name],
                      ),
                      onToggleEnabled: enabled => { void toggleSkill(row, enabled) },
                      toggling: busy === `toggle:${row.name}`,
                    },
                  )),
                ),
              )),
            ),
        ),
    ),
    // 连接器授权弹窗：详情内不再展开表单，从更多菜单进入。
    React.createElement(
      Modal,
      {
        visible: connectorAuthOpen && detail?.connector !== undefined,
        title: translate('connectorAuth'),
        onCancel: () => setConnectorAuthOpen(false),
        footer: React.createElement(
          'div',
          { className: 'dsh-connector-modal-footer' },
          React.createElement(Button, {
            theme: 'borderless',
            onClick: () => setConnectorAuthOpen(false),
          }, translate('cancel')),
          React.createElement(Button, {
            theme: 'solid',
            type: 'primary',
            loading: connectorSaving,
            onClick: () => { void saveConnectorCredentials() },
          }, translate('saveCredentials')),
        ),
      },
      detail?.connector !== undefined
        ? React.createElement(
          'div',
          { className: 'dsh-connector-auth-modal' },
          React.createElement(
            'div',
            { className: 'dsh-connector-connector-auth-head' },
            React.createElement('span', { className: 'dsh-connector-connector-auth-title' }, translate('connectorAuth')),
            React.createElement(Tag, {
              size: 'small',
              color: detail.connector.authorized ? 'green' : 'grey',
            }, detail.connector.authorized
              ? (detail.connector.authOptional === true && !detail.connector.fields.some(field => field.configured)
                  ? translate('authOptional')
                  : translate('authorized'))
              : translate('needAuth')),
          ),
          ...detail.connector.fields.map(field => React.createElement(
            'label',
            { key: field.key, className: 'dsh-connector-connector-field' },
            React.createElement('span', { className: 'dsh-connector-connector-field-label' }, `${field.label}${field.required ? ' *' : ''}`),
            React.createElement(Input, {
              type: field.type === 'password' ? 'password' : 'text',
              value: connectorDraft[field.key] ?? '',
              placeholder: field.placeholder ?? '',
              onChange: (value: string) => setConnectorDraft(previous => ({ ...previous, [field.key]: value })),
            }),
            field.help !== undefined
              ? React.createElement('span', { className: 'dsh-connector-connector-field-help' }, field.help)
              : null,
          )),
        )
        : null,
    ),
    // 确认弹窗：替代 window.confirm。
    React.createElement(
      Modal,
      {
        visible: confirmRequest !== undefined,
        title: confirmRequest?.title ?? '',
        onCancel: () => {
          confirmRequest?.resolve(false)
          setConfirmRequest(undefined)
        },
        footer: React.createElement(
          'div',
          { className: 'dsh-connector-modal-footer' },
          React.createElement(Button, {
            theme: 'borderless',
            onClick: () => {
              confirmRequest?.resolve(false)
              setConfirmRequest(undefined)
            },
          }, translate('cancel')),
          React.createElement(Button, {
            theme: 'solid',
            type: confirmRequest?.danger === true ? 'danger' : 'primary',
            onClick: () => {
              confirmRequest?.resolve(true)
              setConfirmRequest(undefined)
            },
          }, confirmRequest?.confirmText ?? translate('confirm')),
        ),
      },
      React.createElement(
        'div',
        { className: 'dsh-connector-confirm' },
        React.createElement('p', { className: 'dsh-connector-confirm-message' }, confirmRequest?.message ?? ''),
        confirmRequest?.detail !== undefined
          ? React.createElement('code', { className: 'dsh-connector-confirm-detail' }, confirmRequest.detail)
          : null,
      ),
    ),
    // 输入弹窗：替代 window.prompt（导入本地包路径）。
    React.createElement(
      Modal,
      {
        visible: promptRequest !== undefined,
        title: promptRequest?.title ?? '',
        onCancel: () => {
          promptRequest?.resolve(undefined)
          setPromptRequest(undefined)
        },
        footer: React.createElement(
          'div',
          { className: 'dsh-connector-modal-footer' },
          React.createElement(Button, {
            theme: 'borderless',
            onClick: () => {
              promptRequest?.resolve(undefined)
              setPromptRequest(undefined)
            },
          }, translate('cancel')),
          React.createElement(Button, {
            theme: 'solid',
            type: 'primary',
            disabled: promptValue.trim() === '',
            onClick: () => {
              promptRequest?.resolve(promptValue)
              setPromptRequest(undefined)
            },
          }, translate('confirm')),
        ),
      },
      React.createElement(
        'div',
        { className: 'dsh-connector-confirm' },
        React.createElement('p', { className: 'dsh-connector-confirm-message' }, promptRequest?.message ?? ''),
        React.createElement(Input, {
          value: promptValue,
          placeholder: promptRequest?.placeholder ?? '',
          onChange: (value: string) => setPromptValue(value),
          autoFocus: true,
        }),
      ),
    ),
    React.createElement(
      Modal,
      {
        visible: bindTarget !== undefined,
        title: translate('bind'),
        onCancel: () => setBindTarget(undefined),
        footer: React.createElement(
          'div',
          { className: 'dsh-connector-modal-footer' },
          React.createElement(Button, { theme: 'borderless', onClick: () => setBindTarget(undefined) }, translate('cancel')),
          React.createElement(Button, {
            theme: 'solid',
            type: 'primary',
            disabled: selectedMember === '',
            loading: busy !== undefined && bindTarget !== undefined && busy === `bind:${bindTarget.name}`,
            onClick: () => { void confirmBind() },
          }, translate('confirmBind')),
        ),
      },
      React.createElement(
        'div',
        { className: 'dsh-connector-bind' },
        React.createElement(
          'p',
          { className: 'dsh-connector-bind-hint' },
          `为「${bindTarget?.name ?? ''}」选择要绑定到的成员：`,
        ),
        membersLoading
          ? React.createElement(SkeletonRows)
          : members.length === 0
            ? React.createElement(Empty, {
              image: React.createElement(EmptyIllustration, { size: 140 }),
              description: translate('emptyMembers'),
            })
            : React.createElement(
              'div',
              { className: 'dsh-connector-member-list', role: 'listbox' },
              ...members.map(member => React.createElement(
                'button',
                {
                  key: member.id,
                  type: 'button',
                  role: 'option',
                  'aria-selected': selectedMember === member.name ? 'true' : 'false',
                  className: 'dsh-connector-member-row',
                  'data-active': selectedMember === member.name ? 'true' : 'false',
                  onClick: () => setSelectedMember(member.name),
                },
                React.createElement('span', { className: 'dsh-connector-member-name' }, member.name),
                React.createElement('span', { className: 'dsh-connector-muted' }, member.kind === 'root' ? translate('memberRoot') : translate('memberChild')),
                member.boundExpertId !== undefined
                  ? React.createElement(Tag, { size: 'small', color: 'green' }, translate('bound'))
                  : null,
              )),
            ),
      ),
    ),
    React.createElement(
      SideSheet,
      {
        visible: detailOpen,
        onCancel: () => { setDescCollapsed(true); setDetailOpen(false) },
        // 标题栏留空：详情正文已有「图标 + 名称」的头部，两处都写名称会重复。
        title: '',
        placement: 'right',
        /*
          SideSheet 的宽度是公开 prop（number|string），会直接覆盖 size 预设
          （small 448 / medium 684 / large 920）。这里要 1400px，同时用 min()
          兜住窄屏：屏幕不足 1400 时自动收缩，避免抽屉超出视口。
        */
        width: 'min(800px, calc(100vw - 32px))',
        // 类名挂到浮层根上，供插件样式覆盖 Semi 的默认蒙层与面板底色。
        className: 'dsh-connector-sidesheet',
        /*
          蒙层样式只在 SCSS 里定义，不在组件上叠加内联样式。

          内联样式优先级高于样式表，早前这里写死模糊值，导致样式表里的改动
          完全无效（实测改了不生效）。
        */
      },
      detail === undefined
        ? React.createElement(SkeletonDetail, { kind: detailKind })
        : React.createElement(
          'div',
          { className: 'dsh-connector-detail' },
          React.createElement(
            'div',
            { className: 'dsh-connector-detail-body' },
            /*
              详情结构对齐资源卡片的阅读顺序：
              图标 + 名称 → 描述 → 元信息 → 概述正文 → 更多。
              早前把整段 frontmatter 与正文塞进一个 <pre>，读起来像文件转储。
            */
            /*
              详情结构对齐参考图：
              大图标 + 标题 + 安装按钮 → 可展开的描述 → 四栏指标 → ID 区块。
              指标缺失的项直接不渲染，不做「—」占位。
            */
            React.createElement(
              'div',
              { className: 'dsh-connector-detail-hero' },
              React.createElement(
                'div',
                { className: 'dsh-connector-detail-hero-icon' },
                React.createElement(SkillIcon, { name: detail.name, icon: detail.icon, size: 72 }),
              ),
              React.createElement(
                'div',
                { className: 'dsh-connector-detail-hero-main' },
                React.createElement('h2', { className: 'dsh-connector-detail-name' }, detail.name),
                detail.connector !== undefined
                  ? React.createElement(
                    'div',
                    { className: 'dsh-connector-connector-status' },
                    React.createElement('span', null, translate('connectorStatus')),
                    React.createElement(Tag, {
                      size: 'small',
                      color: detail.extra?.enabled === false
                        ? 'grey'
                        : detail.extra?.mcpOAuth === true
                          ? detail.extra?.mcpOAuthAuthorized === true ? 'green' : 'orange'
                          : detail.connector.runtimeMode === 'cli' && detail.extra?.cliAuthRequired !== false
                            ? detail.extra?.cliAuthorized === true ? 'green' : 'orange'
                            : detail.connector.connected === true ? 'green' : 'grey',
                    }, detail.extra?.enabled === false
                      ? translate('connectorStopped')
                      : detail.extra?.mcpOAuth === true
                        ? detail.extra?.mcpOAuthAuthorized === true ? translate('cliAuthorizedStatus') : translate('cliPendingAuth')
                        : detail.connector.runtimeMode === 'cli' && detail.extra?.cliAuthRequired !== false
                          ? detail.extra?.cliAuthorized === true ? translate('cliAuthorizedStatus') : translate('cliPendingAuth')
                        : detail.connector.connected === true
                          ? `${translate('connected')}${detail.connector.toolCount !== undefined ? ` · ${detail.connector.toolCount} ${translate('tools')}` : ''}`
                          : detail.connector.state === 'connecting'
                            ? translate('connectorConnecting')
                            : detail.connector.state === 'reconnecting'
                              ? translate('connectorReconnecting')
                              : detail.connector.state === 'failed'
                                ? translate('connectorFailed')
                                : translate('notConnected')),
                    detail.connector.error !== undefined
                      ? React.createElement('span', { className: 'dsh-connector-connector-error' }, detail.connector.error)
                      : null,
                  )
                  : null,
                React.createElement(
                  'div',
                  { className: 'dsh-connector-detail-hero-actions' },
                  detail.installed
                    ? React.createElement(
                      React.Fragment,
                      null,
                      detailDisabled
                        ? null
                        : React.createElement(Button, {
                          theme: 'solid',
                          type: 'primary',
                          onClick: () => startResourceUse(detail),
                        }, translate('use')),
                      detail.kind === 'mcp'
                        ? React.createElement(
                          Dropdown,
                          {
                            trigger: 'click',
                            position: 'bottomRight',
                            clickToHide: true,
                            render: React.createElement(
                              Dropdown.Menu,
                              null,
                              ...installedMenuItems({
                                kind: detail.kind,
                                enabled: detail.extra?.enabled !== false,
                                ...(detail.connector?.runtimeMode !== undefined ? { runtimeMode: detail.connector.runtimeMode } : {}),
                                ...(detail.connector?.authKind !== undefined ? { authKind: detail.connector.authKind } : {}),
                                cliAuthRequired: detail.extra?.cliAuthRequired === true,
                                cliAuthorized: detail.extra?.cliAuthorized === true,
                                cliCanLogout: detail.extra?.cliCanLogout === true,
                                mcpOAuth: detail.extra?.mcpOAuth === true,
                                mcpOAuthAuthorized: detail.extra?.mcpOAuthAuthorized === true,
                                updateAvailable: detail.extra?.updateAvailable === true,
                                writable: detail.extra?.writable !== false,
                                onStart: () => { void runStartConnector(detail.ref, detail.name) },
                                onStop: () => { void runStopConnector(detail.ref, detail.name) },
                                onCliAuthorize: () => { void runCliAuthorize(detail.ref, detail.name) },
                                onCliLogout: () => { void runCliLogout(detail.ref) },
                                onMcpOAuthAuthorize: () => { void runMcpOAuthAuthorize(detail.ref, detail.name) },
                                onAuthorize: () => {
                                  setConnectorDraft({})
                                  setConnectorAuthOpen(true)
                                },
                                onUpdate: () => {
                                  void runUpdate({
                                    ref: detail.ref,
                                    kind: detail.kind,
                                    name: detail.name,
                                    installedAt: 0,
                                    sourceId: detail.ref.sourceId,
                                    ...(detail.extra !== undefined ? { extra: detail.extra } : {}),
                                  })
                                },
                                onUninstall: () => {
                                  void runUninstall({
                                    ref: detail.ref,
                                    name: detail.name,
                                    unmanaged: detail.extra?.managed === false,
                                  })
                                },
                              }),
                            ),
                          },
                          React.createElement(
                            'button',
                            {
                              type: 'button',
                              className: 'dsh-connector-icon-action',
                              'aria-label': translate('moreActions'),
                            },
                            React.createElement(IconMore, { size: 'small' }),
                          ),
                        )
                        : (detail.extra?.writable === false
                            ? null
                            : React.createElement(Button, {
                              theme: 'borderless',
                              type: 'danger',
                              onClick: () => {
                                void runUninstall({
                                  ref: detail.ref,
                                  name: detail.name,
                                  unmanaged: detail.extra?.managed === false,
                                })
                              },
                              loading: busy === `uninstall:${refKey(detail.ref)}`,
                            }, translate('uninstall'))),
                    )
                    : React.createElement(Button, {
                      theme: 'solid',
                      type: 'primary',
                      onClick: () => { void runInstall(detail.ref) },
                      loading: busy === `install:${refKey(detail.ref)}`,
                      disabled: detail.extra?.installable === false
                        || (detail.connector !== undefined
                          && detail.connector.fields.some(field => field.required)
                          && !detail.connector.authorized),
                      ...(detail.extra?.installable === false ? { title: translate('cliNeedTerminal') } : {}),
                    }, detail.extra?.installable === false ? translate('cliConnector') : translate('install')),
                ),
              ),
            ),
            detail.summary !== ''
              ? React.createElement(
                'div',
                { className: 'dsh-connector-detail-desc' },
                React.createElement(
                  'p',
                  {
                    className: 'dsh-connector-detail-desc-text',
                    'data-collapsed': descCollapsed ? 'true' : 'false',
                  },
                  summaryTranslation.status === 'ready' && !descShowOriginal ? summaryTranslation.text ?? detail.summary : detail.summary,
                ),
                React.createElement(
                  'div',
                  { className: 'dsh-connector-detail-desc-actions' },
                  (summaryTranslation.status === 'ready' && !descShowOriginal ? summaryTranslation.text ?? detail.summary : detail.summary).length > 96
                    ? React.createElement(
                      'button',
                      {
                        type: 'button',
                        className: 'dsh-connector-detail-more-toggle',
                        onClick: () => setDescCollapsed(value => !value),
                      },
                      descCollapsed ? translate('expand') : translate('collapse'),
                      React.createElement(IconChevron, { collapsed: descCollapsed }),
                    )
                    : null,
                  summaryTranslation.status === 'idle'
                    ? null
                    : React.createElement(Button, {
                      theme: 'borderless',
                      size: 'small',
                      className: 'dsh-connector-detail-lang-toggle',
                      loading: summaryTranslation.status === 'loading',
                      ...(summaryTranslation.status === 'ready'
                        ? { onClick: () => setDescShowOriginal(value => !value) }
                        : {}),
                      ...(summaryTranslation.status === 'error'
                        ? {
                            onClick: () => {
                              void runTranslation(detail.summary, setSummaryTranslation, () => {
                                setDescShowOriginal(false)
                              })
                            },
                          }
                        : {}),
                    }, summaryTranslation.status === 'loading'
                      ? translate('translatingButton')
                      : summaryTranslation.status === 'error'
                        ? translate('retry')
                        : descShowOriginal ? translate('showTranslation') : translate('showOriginal'))
                ),
              )
              : null,
            detail.mcpTools !== undefined && detail.mcpTools.length > 0
              ? React.createElement(
                'section',
                { className: 'dsh-connector-detail-section dsh-connector-detail-tools' },
                React.createElement(
                  'div',
                  { className: 'dsh-connector-section-head' },
                  React.createElement('h2', { className: 'dsh-connector-section-title' }, `${translate('mcpTools')} (${detail.mcpTools.length})`),
                  (() => {
                    const states = detail.mcpTools.map(tool => mcpToolTranslations[tool.name]).filter((state): state is TranslationState => state !== undefined)
                    const loading = states.some(state => state.status === 'loading')
                    const ready = states.some(state => state.status === 'ready')
                    if (!loading && !ready) return null
                    return React.createElement(Button, {
                      theme: 'borderless',
                      loading,
                      ...(loading ? {} : { onClick: () => setMcpToolsShowOriginal(value => !value) }),
                    }, loading
                      ? translate('translatingButton')
                      : mcpToolsShowOriginal ? translate('showTranslation') : translate('showOriginal'))
                  })(),
                ),
                React.createElement(
                  'div',
                  { className: 'dsh-connector-detail-tools-list' },
                  ...detail.mcpTools.map(tool => {
                    const state = mcpToolTranslations[tool.name]
                    const text = state?.status === 'ready' && !mcpToolsShowOriginal
                      ? state.text ?? tool.description
                      : tool.description
                    return React.createElement(
                      'div',
                      { key: tool.name, className: 'dsh-connector-mcp-tool' },
                      React.createElement('code', { className: 'dsh-connector-mcp-tool-name' }, tool.name),
                      React.createElement(Typography.Paragraph, {
                        className: 'dsh-connector-mcp-tool-desc',
                        type: 'tertiary',
                      }, text),
                    )
                  }),
                ),
              )
              : null,
            detail.readme !== undefined && detail.readme !== ''
              ? React.createElement(
                'section',
                { className: 'dsh-connector-detail-section dsh-connector-detail-overview' },
                React.createElement(
                  'div',
                  { className: 'dsh-connector-detail-section-head' },
                  React.createElement('h3', { className: 'dsh-connector-detail-section-title' }, translate('overview')),
                  readmeTranslation.status === 'idle'
                    ? null
                    : React.createElement(Button, {
                      theme: 'borderless',
                      size: 'small',
                      className: 'dsh-connector-detail-lang-toggle',
                      loading: readmeTranslation.status === 'loading',
                      ...(readmeTranslation.status === 'ready'
                        ? { onClick: () => setReadmeShowOriginal(value => !value) }
                        : {}),
                      ...(readmeTranslation.status === 'error'
                        ? {
                            onClick: () => {
                              if (detail.readme !== undefined) {
                                void runReadmeTranslation(detail.readme, setReadmeTranslation, () => setReadmeShowOriginal(false))
                              }
                            },
                          }
                        : {}),
                    }, readmeTranslation.status === 'loading'
                      ? translate('translatingButton')
                      : readmeTranslation.status === 'error'
                        ? translate('retry')
                        : readmeShowOriginal ? translate('showTranslation') : translate('showOriginal'))
                ),
                React.createElement('div', {
                  className: 'dsh-connector-detail-readme dsh-connector-markdown',
                  // 渲染前已经过 DOMPurify 消毒（renderMarkdown / translateMarkdown）。
                  dangerouslySetInnerHTML: {
                    __html: readmeTranslation.status === 'ready' && !readmeShowOriginal
                      ? readmeTranslation.text ?? ''
                      : renderMarkdown(detail.readme),
                  },
                }),
              )
              : null,
            React.createElement(
              'section',
              { className: 'dsh-connector-detail-section dsh-connector-detail-more' },
              React.createElement('h3', { className: 'dsh-connector-detail-section-title' }, translate('more')),
              React.createElement(
                'div',
                { className: 'dsh-connector-detail-meta' },
                ...(() => {
                  const rows: React.ReactNode[] = []
                  const addRow = (key: string, label: string, value: React.ReactNode) => {
                    rows.push(React.createElement(
                      'div',
                      { key, className: 'dsh-connector-detail-meta-row' },
                      React.createElement('span', { className: 'dsh-connector-detail-meta-key' }, label),
                      React.createElement('span', { className: 'dsh-connector-detail-meta-value' }, value),
                    ))
                  }
                  if (detail.version !== undefined && detail.version !== '') {
                    addRow('version', translate('version'), `v${detail.version}`)
                  }
                  if (formatCount(detail.downloads) !== undefined) {
                    addRow('downloads', translate('downloads'), formatCount(detail.downloads))
                  }
                  if (formatCount(detail.stars) !== undefined) {
                    addRow('stars', translate('favorites'), formatCount(detail.stars))
                  }
                  for (const item of (detail.meta ?? []).filter(entry => !META_SKIP.has(entry.key))) {
                    addRow(`meta-${item.key}`, item.key, item.value)
                  }
                  addRow('id', 'ID', detail.ref.id)
                  if (detail.location !== undefined) {
                    addRow('location', translate('location'), detail.location)
                  }
                  if (detail.extra?.writable === false) {
                    addRow('readonly', translate('stateLabel'), translate('readOnlyRoot'))
                  }
                  if (detail.author !== undefined && detail.author !== '') {
                    const authorNode = detail.authorUrl !== undefined
                      ? React.createElement(
                        'a',
                        {
                          className: 'dsh-connector-detail-meta-value dsh-connector-detail-author-link',
                          href: detail.authorUrl,
                          target: '_blank',
                          rel: 'noreferrer',
                        },
                        detail.authorVerified === true ? React.createElement(IconVerified, null) : null,
                        React.createElement('span', null, detail.author),
                        React.createElement(IconExternal, { size: 'small' }),
                      )
                      : React.createElement(
                        'span',
                        null,
                        detail.authorVerified === true ? React.createElement(IconVerified, null) : null,
                        detail.author,
                      )
                    addRow('developer', translate('developer'), authorNode)
                  }
                  return rows
                })(),
              ),
            ),
            ...(detail.warnings ?? []).map((warning, index) => React.createElement('div', { key: index, className: 'dsh-connector-notice' }, warning)),
          ),
        ),
    ),
  )
}

/**
 * 加载占位一律用骨架，不用「正在加载」这类文案。
 *
 * 文案占位在慢网络下只告诉用户「在等」，而骨架直接给出即将出现的内容形状，
 * 页面不会先塌成一行灰字再弹开（布局跳动）。有数据后正常渲染，无数据交给
 * `DshEmpty` 缺省组件。
 */
function SkeletonCard(): React.ReactElement {
  /*
    骨架与真实卡片**共用同一套类名**，只把文字换成等行高的灰条。

    早前骨架另起一套结构（Semi 的 Paragraph/Title），padding、行高、底栏高度
    都和真实卡片对不上，加载完成时整页会跳一下（截图反馈）。复用真实类名后，
    高度由真实样式算出，加载前后必然一致——不依赖任何手写尺寸。
  */
  return React.createElement(
    'article',
    { className: 'dsh-connector-card dsh-connector-skeleton-card', 'aria-hidden': true },
    React.createElement(
      'div',
      { className: 'dsh-connector-card-head' },
      React.createElement('div', { className: 'dsh-connector-card-icon dsh-connector-bone' }),
      React.createElement(
        'div',
        { className: 'dsh-connector-card-title' },
        // 名称行高 20px，灰条 14px 放在其中，宽度略过半行。
        React.createElement('span', { className: 'dsh-connector-bone', style: { width: '52%', height: 14 } }),
      ),
    ),
    // 摘要区真实高度 36px（两行 × 18px），这里排两条 12px 灰条。
    React.createElement(
      'div',
      { className: 'dsh-connector-card-summary dsh-connector-skeleton-lines' },
      React.createElement('span', { className: 'dsh-connector-bone', style: { width: '100%', height: 12 } }),
      React.createElement('span', { className: 'dsh-connector-bone', style: { width: '68%', height: 12 } }),
    ),
    React.createElement(
      'div',
      { className: 'dsh-connector-card-foot' },
      React.createElement(
        'div',
        { className: 'dsh-connector-card-tags' },
        // 来源标签的真实高度是 18px（chip 行高）。
        React.createElement('span', { className: 'dsh-connector-bone', style: { width: 44, height: 18, borderRadius: 'var(--dsw-radius-xs)' } }),
      ),
      React.createElement(
        'div',
        { className: 'dsh-connector-card-stats' },
        React.createElement('span', { className: 'dsh-connector-bone', style: { width: 48, height: 12 } }),
        // 右下角操作位：真实卡片是 26×26 的图标按钮。
        React.createElement('span', { className: 'dsh-connector-bone', style: { width: 26, height: 26, borderRadius: 'var(--dsw-radius-sm)' } }),
      ),
    ),
  )
}

/** 精选区骨架：标题条 + 与真实精选卡同结构的 5 张卡。 */
function SkeletonFeatured(): React.ReactElement {
  return React.createElement(
    'section',
    { className: 'dsh-connector-featured', 'aria-hidden': true },
    React.createElement(
      'div',
      { className: 'dsh-connector-section-head' },
      React.createElement('span', { className: 'dsh-connector-bone', style: { width: 72, height: 14 } }),
    ),
    React.createElement(
      'div',
      { className: 'dsh-connector-featured-row' },
      ...Array.from({ length: FEATURED_COUNT }, (_, index) => React.createElement(
        'article',
        { key: `featured-skeleton-${index}`, className: 'dsh-connector-featured-card' },
        React.createElement('div', { className: 'dsh-connector-featured-icon dsh-connector-bone' }),
        React.createElement(
          'div',
          { className: 'dsh-connector-featured-text' },
          /*
            行高与真实精选卡一致（名称 20 / 描述 18 / 统计 18，间距 2），
            否则加载完成时精选行会突然长高 25px，整页下移。
          */
          React.createElement('span', { className: 'dsh-connector-bone', style: { width: '62%', height: 20 } }),
          React.createElement('span', { className: 'dsh-connector-bone', style: { width: '92%', height: 18 } }),
          React.createElement('span', { className: 'dsh-connector-bone', style: { width: '44%', height: 18 } }),
        ),
        React.createElement('span', { className: 'dsh-connector-bone', style: { width: 26, height: 26, borderRadius: 'var(--dsw-radius-sm)' } }),
      )),
    ),
  )
}

/** 来源页签骨架：两个胶囊占位。 */
function SkeletonSourceTabs(): React.ReactElement {
  return React.createElement(
    'div',
    { className: 'dsh-connector-source-tabs', 'aria-hidden': true },
    ...[0, 1].map(index => React.createElement(
      'span',
      { key: `tab-skeleton-${index}`, className: 'dsh-connector-bone', style: { width: index === 0 ? 56 : 76, height: 26, borderRadius: 'var(--dsw-radius-md)' } },
    )),
  )
}

/** 分类筛选骨架：一排胶囊占位。 */
function SkeletonChips(): React.ReactElement {
  // 与真实分类数量一致（当前来源声明 13 个），窄屏会像真实分类一样折行。
  const widths = [44, 60, 56, 64, 52, 72, 48, 68, 50, 58, 46, 62, 54]
  return React.createElement(
    'div',
    { className: 'dsh-connector-toolbar', 'aria-hidden': true },
    React.createElement(
      'div',
      { className: 'dsh-connector-categories' },
      ...widths.map((width, index) => React.createElement(
        'span',
        { key: `chip-skeleton-${index}`, className: 'dsh-connector-bone', style: { width, height: 24, borderRadius: 'var(--dsw-radius-md)' } },
      )),
    ),
  )
}

/** 市场列表的骨架网格。 */
function SkeletonGrid(): React.ReactElement {
  return React.createElement(
    'div',
    { className: 'dsh-connector-grid', 'aria-busy': true },
    // 两整行：常见宽度下 5 列 → 10 张；窄屏会自然折行，不出现半行空位。
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(index => React.createElement(SkeletonCard, { key: `skeleton-${index}` })),
  )
}

/** 成员列表的骨架行。 */
function SkeletonRows(): React.ReactElement {
  // 与真实成员行共用类名，行高与内边距由真实样式决定。
  return React.createElement(
    'div',
    { className: 'dsh-connector-skeleton-rows', 'aria-hidden': true },
    ...[0, 1, 2].map(index => React.createElement(
      'div',
      { key: `row-${index}`, className: 'dsh-connector-member-row' },
      React.createElement('span', { className: 'dsh-connector-bone', style: { width: '38%', height: 14 } }),
      React.createElement('span', { className: 'dsh-connector-bone', style: { width: 56, height: 12, marginLeft: 'auto' } }),
    )),
  )
}

/** 详情浮层的骨架段：与当前详情结构（Hero / 概述或 MCP 工具 / 更多）一致。 */
function SkeletonDetail({ kind }: { kind?: ResourceKind | undefined }): React.ReactElement {
  const bone = (key: string, width: string | number, height: number, extra: Record<string, unknown> = {}) =>
    React.createElement('span', { key, className: 'dsh-connector-bone', style: { width, height, ...extra } })
  const metaRows = (prefix: string) => [0, 1, 2, 3, 4, 5].map(index => React.createElement(
    'div',
    { key: `${prefix}-${index}`, className: 'dsh-connector-detail-meta-row' },
    bone(`key-${index}`, 64, 11),
    bone(`value-${index}`, index === 0 ? '38%' : '58%', 12),
  ))
  return React.createElement(
    'div',
    { className: 'dsh-connector-detail dsh-connector-skeleton-detail', 'aria-hidden': true },
    React.createElement(
      'div',
      { className: 'dsh-connector-detail-body' },
      React.createElement(
        'div',
        { className: 'dsh-connector-detail-hero' },
        React.createElement('div', { className: 'dsh-connector-detail-hero-icon dsh-connector-bone' }),
        React.createElement(
          'div',
          { className: 'dsh-connector-detail-hero-main' },
          bone('title', '46%', 22),
          kind === 'mcp'
            ? React.createElement(
              'div',
              { className: 'dsh-connector-connector-status' },
              bone('status-label', 56, 13),
              bone('status-value', 74, 20, { borderRadius: 'var(--dsw-radius-sm)' }),
            )
            : null,
          React.createElement(
            'div',
            { className: 'dsh-connector-detail-hero-actions' },
            bone('action-1', 68, 32, { borderRadius: 'var(--dsw-radius-md)' }),
            bone('action-2', 56, 32, { borderRadius: 'var(--dsw-radius-md)' }),
            bone('action-3', 56, 32, { borderRadius: 'var(--dsw-radius-md)' }),
          ),
        ),
      ),
      React.createElement(
        'div',
        { className: 'dsh-connector-skeleton-lines' },
        bone('desc-1', '100%', 14),
        bone('desc-2', '82%', 14),
      ),
      kind === 'mcp'
        ? React.createElement(
          'section',
          { className: 'dsh-connector-detail-section dsh-connector-detail-tools' },
          React.createElement(
            'div',
            { className: 'dsh-connector-section-head' },
            bone('tools-title', 96, 16),
            bone('tools-action', 58, 20),
          ),
          React.createElement(
            'div',
            { className: 'dsh-connector-detail-tools-list' },
            ...[0, 1].map(index => React.createElement(
              'div',
              { key: `tool-${index}`, className: 'dsh-connector-mcp-tool' },
              bone(`tool-name-${index}`, 110, 12),
              bone(`tool-desc-${index}-1`, '100%', 12),
              bone(`tool-desc-${index}-2`, '94%', 12),
            )),
          ),
        )
        : React.createElement(
          'section',
          { className: 'dsh-connector-detail-section dsh-connector-detail-overview' },
          React.createElement(
            'div',
            { className: 'dsh-connector-detail-section-head' },
            bone('overview-title', 72, 16),
            bone('overview-action', 58, 20),
          ),
          React.createElement(
            'div',
            { className: 'dsh-connector-skeleton-lines' },
            ...[0, 1, 2, 3, 4].map(index => bone(
              `overview-line-${index}`,
              index === 4 ? '54%' : '100%',
              13,
            )),
          ),
        ),
      React.createElement(
        'section',
        { className: 'dsh-connector-detail-section dsh-connector-detail-more' },
        bone('more-title', 52, 16),
        React.createElement('div', { className: 'dsh-connector-detail-meta' }, ...metaRows('more')),
      ),
    ),
  )
}

/**
 * 元信息表里不再重复展示的键：这些值已在头部（名称/描述）或指标行（版本）出现过，
 * 再列一遍只是信息噪音。
 */
const META_SKIP = new Set(['description', 'version', 'name', 'displayName'])

/** 展开/收起箭头（纯内联 SVG，不引图库）。 */
function IconChevron(props: { collapsed: boolean }): React.ReactElement {
  return React.createElement(
    'svg',
    {
      width: 12,
      height: 12,
      viewBox: '0 0 16 16',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.6,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      style: { transform: props.collapsed ? 'none' : 'rotate(180deg)' },
    },
    React.createElement('path', { d: 'M4 6l4 4 4-4' }),
  )
}

function IconVerified(): React.ReactElement {
  return React.createElement(
    'svg',
    { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
    React.createElement('path', {
      d: 'M8 1.2l1.7 1.1 2 0.1 0.9 1.8 1.6 1.2-0.4 2 0.4 2-1.6 1.2-0.9 1.8-2 0.1L8 14.8l-1.7-1.1-2-0.1-0.9-1.8L1.8 9.6l0.4-2-0.4-2 1.6-1.2 0.9-1.8 2-0.1L8 1.2z',
      stroke: 'currentColor',
      strokeWidth: 1.1,
      strokeLinejoin: 'round',
    }),
    React.createElement('path', {
      d: 'M5.4 8.1l1.7 1.7 3.5-3.6',
      stroke: 'currentColor',
      strokeWidth: 1.4,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }),
  )
}

/**
 * 无图标技能的首字图标。
 *
 * 底色由 `color-hash` 从名称派生：同名恒定同色，换主题只换参数、不换算法。
 * 四个实例分别负责亮/暗主题下的底色与字色，全部颜色值都来自库的 hsl()，
 * 不再手写散列与色相公式。
 */
/*
  直接引 color-hash 的 ESM 构建：主入口是 CJS，打包后默认导出会变成模块命名空间，
  `new ColorHash()` 得到 undefined（实测 `import_color_hash.default is not a
  constructor`，整层插件加载失败）。ESM 版本是干净的 default export。
*/

const avatarPalettes = {
  lightBg: new ColorHash({ lightness: [0.90, 0.94], saturation: [0.50, 0.62] }),
  lightFg: new ColorHash({ lightness: [0.30, 0.36], saturation: [0.55, 0.68] }),
  darkBg: new ColorHash({ lightness: [0.22, 0.28], saturation: [0.32, 0.42] }),
  darkFg: new ColorHash({ lightness: [0.76, 0.84], saturation: [0.55, 0.68] }),
} as const

function toCss([hue, saturation, lightness]: [number, number, number]): string {
  return `hsl(${Math.round(hue)} ${Math.round(saturation * 100)}% ${Math.round(lightness * 100)}%)`
}

/** 生成首字图标所需的四个颜色变量（亮/暗各一组）。 */
function avatarColors(name: string): React.CSSProperties {
  return {
    '--dsh-connector-avatar-bg': toCss(avatarPalettes.lightBg.hsl(name)),
    '--dsh-connector-avatar-fg': toCss(avatarPalettes.lightFg.hsl(name)),
    '--dsh-connector-avatar-bg-dark': toCss(avatarPalettes.darkBg.hsl(name)),
    '--dsh-connector-avatar-fg-dark': toCss(avatarPalettes.darkFg.hsl(name)),
  } as React.CSSProperties
}

/** 单块文本的翻译状态：idle=无需/未启用，loading=翻译中，ready=成功，error=失败可重试。 */
interface TranslationState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  text?: string
}

/** 粗略判断是否英文内容：字母足够多、汉字占比很低。 */
function looksEnglish(text: string): boolean {
  const letters = text.match(/[A-Za-z]/g)?.length ?? 0
  const cjk = text.match(/[\u4E00-\u9FFF]/g)?.length ?? 0
  return letters >= 20 && cjk * 8 < letters
}

/** 名称首字：中文取首字，英文字母大写。 */
function initialOf(name: string): string {
  const trimmed = name.trim()
  if (trimmed === '') return 'S'
  return (Array.from(trimmed)[0] ?? 'S').toUpperCase()
}

/** 技能图标：有图用图，无图用「首字 + 名称生成的底色」。 */
function SkillIcon(props: { name: string; icon?: string | undefined; size: number }): React.ReactElement {
  // 只有真正的 URL/data URI 才当图片；'wiki' 这类内置图标名走首字头像，避免 404。
  if (props.icon !== undefined && /^(?:https?:|data:|\/)/.test(props.icon)) {
    return React.createElement('img', { src: props.icon, alt: '', loading: 'lazy', decoding: 'async' })
  }
  return React.createElement(
    'span',
    {
      className: 'dsh-connector-skill-avatar',
      'aria-hidden': true,
      style: avatarColors(props.name),
    },
    initialOf(props.name),
  )
}

/** 已安装产物 → 展示卡片（与市场卡片同一字段，仅来源信息换成安装记录）。 */
function installedToCard(row: InstalledArtifact): ResourceCard {
  return {
    ref: row.ref,
    kind: row.kind,
    name: row.name,
    // 已安装记录里存下的图标（市场二手来源或安装时落盘），没有则走首字兜底。
    ...(row.icon !== undefined && row.icon !== '' ? { icon: row.icon } : {}),
    /*
      摘要优先用技能自己的 description——这才是用户在列表里想读的内容。
      没有描述时才退回「目标：…」，最后才用路径（整条绝对路径当正文会把卡片撑爆）。
    */
    summary: row.description !== undefined && row.description !== ''
      ? row.description
      : (row.target !== undefined ? `目标：${row.target}` : (row.path ?? '')),
    ...(row.version !== undefined ? { version: row.version } : {}),
    ...(row.downloads !== undefined ? { downloads: row.downloads } : (typeof row.extra?.downloads === 'number' ? { downloads: row.extra.downloads } : {})),
    ...(row.stars !== undefined ? { stars: row.stars } : (typeof row.extra?.stars === 'number' ? { stars: row.extra.stars } : {})),
    ...(row.author !== undefined ? { author: row.author } : {}),
    installed: true,
    tags: [
      ...(row.sourceName !== undefined ? [row.sourceName] : [row.sourceId]),
      ...(row.userModified === true ? [translate('userModified')] : []),
    ],
    ...(row.extra !== undefined ? { extra: row.extra } : {}),
  }
}

/** 已安装卡片上的操作。 */
interface InstalledActions {
  onBind?: () => void
  onUpdate?: () => void
  onUnbind: () => void
  onStart?: () => void
  onStop?: () => void
  onCliAuthorize?: () => void
  onCliLogout?: () => void
  onMcpOAuthAuthorize?: () => void
}

/** 已安装卡片额外的交互状态：批量选择与启停开关。 */
interface InstalledCardState {
  batchMode: boolean
  selected: boolean
  onSelect: () => void
  onToggleEnabled: (enabled: boolean) => void
  toggling: boolean
}

/** 卡片与详情共用的已安装操作菜单；两处只传状态与回调，避免入口漂移。 */
interface InstalledMenuOptions {
  kind: ResourceKind
  enabled?: boolean
  runtimeMode?: string
  authKind?: string
  updateAvailable?: boolean
  writable?: boolean
  onStart?: (() => void) | undefined
  onStop?: (() => void) | undefined
  onCliAuthorize?: (() => void) | undefined
  onCliLogout?: (() => void) | undefined
  cliAuthRequired?: boolean
  cliAuthorized?: boolean
  cliCanLogout?: boolean
  mcpOAuth?: boolean
  mcpOAuthAuthorized?: boolean
  onMcpOAuthAuthorize?: (() => void) | undefined
  onAuthorize?: (() => void) | undefined
  onBind?: (() => void) | undefined
  onUpdate?: (() => void) | undefined
  onUninstall?: (() => void) | undefined
}

function installedMenuItems(options: InstalledMenuOptions): React.ReactNode[] {
  const items: React.ReactNode[] = []
  if (options.kind === 'mcp' && options.onStart !== undefined && options.onStop !== undefined) {
    items.push(options.enabled === false
      ? React.createElement(Dropdown.Item, { key: 'start', onClick: options.onStart }, translate('enableConnector'))
      : React.createElement(Dropdown.Item, { key: 'stop', onClick: options.onStop }, translate('stopConnector')))
  }
  if (options.mcpOAuth === true) {
    if (options.onMcpOAuthAuthorize !== undefined) {
      items.push(React.createElement(
        Dropdown.Item,
        { key: 'mcp-oauth', onClick: options.onMcpOAuthAuthorize },
        translate(options.mcpOAuthAuthorized === true ? 'reauth' : 'authorize'),
      ))
    }
  } else if (options.runtimeMode === 'cli' && options.cliAuthRequired !== false) {
    if (options.cliAuthorized === true && options.cliCanLogout === true && options.onCliLogout !== undefined) {
      items.push(React.createElement(Dropdown.Item, { key: 'logout', onClick: options.onCliLogout }, translate('cliLogout')))
    } else if (options.onCliAuthorize !== undefined) {
      items.push(React.createElement(Dropdown.Item, { key: 'authorize', onClick: options.onCliAuthorize }, translate('authorize')))
    }
  } else if (options.authKind !== undefined && options.authKind !== 'none' && options.onAuthorize !== undefined) {
    items.push(React.createElement(Dropdown.Item, { key: 'authorize', onClick: options.onAuthorize }, translate('authorize')))
  }
  if ((options.kind === 'expert' || options.kind === 'team') && options.onBind !== undefined) {
    items.push(React.createElement(Dropdown.Item, { key: 'bind', onClick: options.onBind }, translate('bind')))
  }
  if (options.updateAvailable === true && options.onUpdate !== undefined) {
    items.push(React.createElement(Dropdown.Item, { key: 'update', onClick: options.onUpdate }, translate('update')))
  }
  if (options.writable !== false && options.onUninstall !== undefined) {
    items.push(React.createElement(Dropdown.Item, {
      key: 'uninstall',
      type: 'danger',
      className: 'dsh-connector-menu-danger',
      onClick: options.onUninstall,
    }, translate('uninstall')))
  }
  return items
}

/**
 * 统一的资源卡片。
 *
 * 市场与「已安装」共用这一个组件——两处如果各写一套，字段和操作很容易漂移
 * （此前已安装列表是另一套行式布局，同一批资源在两处长得完全不同）。
 * 差异只在右下角：市场给「+」安装，已安装给「⋯」菜单承载更新/卸载/绑定。
 */
function renderCard(
  card: ResourceCard,
  onDetail: () => void,
  onInstall: (() => void) | undefined,
  installing: boolean,
  installed?: InstalledArtifact,
  actions?: InstalledActions,
  view?: InstalledCardState,
): React.ReactElement {
  const readOnly = installed?.extra?.managed === false
  const installable = card.extra?.installable !== false
  const menuAction = (action: (() => void) | undefined) => (): void => {
    if (action === undefined) return
    suppressCardOpen()
    action()
  }
  const menuItems = actions !== undefined && readOnly !== true
    ? installedMenuItems({
        kind: card.kind,
        enabled: installed?.extra?.enabled !== false,
        ...(installed?.extra?.mcpOAuth === true ? {
          mcpOAuth: true,
          mcpOAuthAuthorized: installed.extra.mcpOAuthAuthorized === true,
        } : {}),
        ...(installed?.extra?.cli === true ? {
          runtimeMode: 'cli',
          cliAuthRequired: installed.extra.cliAuthRequired === true,
          cliAuthorized: installed.extra.cliAuthorized === true,
          cliCanLogout: installed.extra.cliCanLogout === true,
        } : {}),
        updateAvailable: installed?.extra?.updateAvailable === true,
        writable: installed?.extra?.writable !== false,
        onStart: menuAction(actions.onStart),
        onStop: menuAction(actions.onStop),
        onCliAuthorize: menuAction(actions.onCliAuthorize),
        onCliLogout: menuAction(actions.onCliLogout),
        onMcpOAuthAuthorize: menuAction(actions.onMcpOAuthAuthorize),
        onBind: menuAction(actions.onBind),
        onUpdate: menuAction(actions.onUpdate),
        onUninstall: menuAction(actions.onUnbind),
      })
    : []

  return React.createElement(
    'article',
    {
      /*
        key 必须把「安装路径」算进去：同名技能可能来自不同目录（实测
        skill-creator 同时在 ~/.agents 与 ~/.qwen），只用 ref 会撞 key，
        过滤时 React 复用错节点、列表里会残留已经不该显示的卡片。
      */
      key: installed?.path !== undefined ? `${refKey(card.ref)}@${installed.path}` : refKey(card.ref),
      className: 'dsh-connector-card',
      'data-disabled': installed?.extra?.enabled === false ? 'true' : 'false',
      onClick: () => {
        if (Date.now() < cardOpenSuppressedUntil) return
        onDetail()
      },
    },
    React.createElement(
      'div',
      { className: 'dsh-connector-card-head' },
      // 批量模式：卡片左侧加勾选框，点击不触发进入详情。
      view?.batchMode === true && card.kind === 'skill' && installed?.extra?.writable !== false
        ? React.createElement('input', {
            type: 'checkbox',
            className: 'dsh-connector-card-check',
            checked: view.selected,
            'aria-label': `${translate('selectAll')} ${card.name}`,
            onClick: (event: React.MouseEvent) => event.stopPropagation(),
            onChange: () => view.onSelect(),
          })
        : null,
      React.createElement(
        'div',
        { className: 'dsh-connector-card-icon' },
        React.createElement(SkillIcon, { name: card.name, icon: card.icon, size: 32 }),
      ),
      React.createElement(
        'div',
        { className: 'dsh-connector-card-title' },
        React.createElement(Typography.Text, {
          className: 'dsh-connector-card-name',
          // 卡片内不挂悬浮提示：长文本只做省略，避免遮挡相邻卡片。
          ellipsis: true,
        }, card.name),
      ),
    ),
    React.createElement(Typography.Paragraph, {
      className: 'dsh-connector-card-summary-text',
      type: 'tertiary',
      ellipsis: { rows: 2 },
    }, card.summary),
    React.createElement(
      'div',
      { className: 'dsh-connector-card-foot' },
      React.createElement(
        'div',
        { className: 'dsh-connector-card-tags' },
        ...(card.tags ?? []).slice(0, 3).map(tag => React.createElement('span', { key: tag, className: 'dsh-connector-chip' }, tag)),
      ),
      React.createElement(
        'div',
        { className: 'dsh-connector-card-stats' },
        card.downloads !== undefined
          ? React.createElement('span', { className: 'dsh-connector-muted' }, `${formatCount(card.downloads)} ${translate('uses')}`)
          : null,
        /*
          卡片右下角按状态收敛成一个入口，顺序即优先级：

          1. 已在连接器里安装（可管理）→「⋯」菜单：绑定/更新/卸载；
          2. 已安装但由其它工具装（只读）→ 不渲染操作，头部已标「只读」；
          3. 未安装（市场）→「+」安装。

          早前这里只判断 `onInstall` 是否存在，导致已安装的专家卡片仍显示「+」
          （实测截图）。状态必须由 `card.installed` 决定，调用方传什么不能改变语义。
        */
        card.installed
          ? (card.kind === 'skill'
              ? (view !== undefined
                  ? React.createElement(
                    'label',
                    {
                      className: 'dsh-connector-switch',
                      title: translate('toggleHint'),
                      onClick: (event: React.MouseEvent) => {
                        event.stopPropagation()
                        suppressCardOpen()
                      },
                    },
                    React.createElement('input', {
                      type: 'checkbox',
                      role: 'switch',
                      checked: installed?.extra?.enabled !== false,
                      disabled: view.toggling || installed?.extra?.writable === false,
                      'aria-label': `${translate('toggleHint')} ${card.name}`,
                      onChange: (event: React.ChangeEvent<HTMLInputElement>) => view.onToggleEnabled(event.target.checked),
                    }),
                    React.createElement('span', { className: 'dsh-connector-switch-track', 'aria-hidden': true }),
                  )
                  : actions !== undefined && readOnly !== true
                  ? React.createElement(
                    Dropdown,
                    {
                      trigger: 'click',
                      position: 'bottomRight',
                      clickToHide: true,
                      render: React.createElement(Dropdown.Menu, null, ...menuItems),
                    },
                    React.createElement(
                      'button',
                      {
                        type: 'button',
                        className: 'dsh-connector-icon-action',
                        // 卡片内不挂 Tooltip：保留 aria-label 供读屏与自动化使用。
                        'aria-label': `${translate('moreActions')} ${card.name}`,
                        onClick: (event: React.MouseEvent) => {
                          event.stopPropagation()
                          suppressCardOpen()
                        },
                      },
                      React.createElement(IconMore, { size: 'small' }),
                    ),
                  )
                  : null)
              : actions !== undefined && readOnly !== true
                ? React.createElement(
                  Dropdown,
                  {
                    trigger: 'click',
                    position: 'bottomRight',
                    clickToHide: true,
                    render: React.createElement(Dropdown.Menu, null, ...menuItems),
                  },
                  React.createElement(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-connector-icon-action',
                      'aria-label': `${translate('moreActions')} ${card.name}`,
                      onClick: (event: React.MouseEvent) => {
                        event.stopPropagation()
                        suppressCardOpen()
                      },
                    },
                    React.createElement(IconMore, { size: 'small' }),
                  ),
                )
                : null)
          : onInstall !== undefined && installable
            ? React.createElement(
              'button',
              {
                type: 'button',
                className: 'dsh-connector-icon-action',
                'aria-label': `${translate('install')} ${card.name}`,
                disabled: installing,
                onClick: (event: React.MouseEvent) => {
                  event.stopPropagation()
                  onInstall()
                },
              },
              installing ? React.createElement(Spin, { size: 'small' }) : React.createElement(IconPlus, { size: 'small' }),
            )
            : null,
      ),
    ),
  )
}

/**
 * 侧栏图标。
 *
 * 与插件图标（`icon.svg`：靛蓝圆角底板 + 白色四节点汇流）同一造型，
 * 但侧栏只有 16px 且随主题变色，因此只描线、不画底板，颜色跟随 `currentColor`。
 */
function ConnectorPanelIcon(props: { size?: number }): React.ReactElement {
  const size = typeof props.size === 'number' ? props.size : 16
  /*
    viewBox 是 512，而渲染尺寸通常只有 16px。

    SVG 的 stroke-width 用的是 viewBox 单位，不会随渲染尺寸自动缩小；1280 会
    把图形糊成一团。按画布比例换算：512/16 = 32，即设计稿的 32 在 16px 下
    正好是 1px 粗——所以直接用 32 并让 stroke-width 跟随 viewBox 即可。
  */
  const stroke = 32
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 512 512',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: stroke,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    React.createElement(
      'g',
      { fill: 'none' },
      React.createElement('path', { d: 'M136 176h68a36 36 0 0 1 36 36v88a36 36 0 0 0 36 36h120' }),
      React.createElement('path', { d: 'M136 336h68a36 36 0 0 0 36-36v-88a36 36 0 0 1 36-36h120' }),
    ),
    React.createElement(
      'g',
      { fill: 'currentColor', stroke: 'none' },
      React.createElement('circle', { cx: 104, cy: 176, r: 32 }),
      React.createElement('circle', { cx: 104, cy: 336, r: 32 }),
      React.createElement('circle', { cx: 408, cy: 176, r: 32 }),
      React.createElement('circle', { cx: 408, cy: 336, r: 32 }),
    ),
  )
}

interface SlotsFace {
  inject(key: string, callback: () => unknown): () => void
  register(options: Record<string, unknown>, component: (props: never) => React.ReactNode): () => void
}

interface ClientContextFace {
  get?(name: string): unknown
  effect?(fn: () => unknown, label?: string): void
}

/** 客户端入口。 */
export const name = 'dsh-connector/client'
export const inject = ['slots']

/**
 * 面板级错误边界：渲染异常时只替换连接器面板，避免整个 Web 页面变成空白。
 */
class ConnectorErrorBoundary extends React.Component<
  { children?: React.ReactNode },
  { error: Error | undefined }
> {
  state: { error: Error | undefined } = { error: undefined }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }): void {
    console.error('[dsh-connector] panel render error', error, info.componentStack ?? '')
  }

  render(): React.ReactNode {
    if (this.state.error !== undefined) {
      return React.createElement(
        'div',
        { className: 'dsh-connector-error-boundary' },
        React.createElement('h3', null, translate('panelError')),
        React.createElement('p', null, this.state.error.message),
        React.createElement(Button, {
          theme: 'solid',
          type: 'primary',
          onClick: () => this.setState({ error: undefined }),
        }, translate('retry')),
      )
    }
    return this.props.children ?? null
  }
}

export function apply(ctx: ClientContextFace, _props?: Record<string, never>): void {
  clientContext = ctx
  try {
    const slots = ctx.get?.('slots') as SlotsFace | undefined
    if (slots === undefined) throw new Error('连接器需要 DSH 面板服务')
    const disposers: Array<() => void> = []
    disposers.push(slots.inject('main', () => slots.register(
      { name: 'main', key: 'dsh-connector' },
      ((_props: never) => React.createElement(
        ConnectorErrorBoundary,
        null,
        React.createElement(ConnectorPage),
      )) as unknown as (props: never) => React.ReactNode,
    )))
    disposers.push(slots.inject('sidebar.panellist', () => slots.register(
      { name: 'sidebar.panellist', id: 'dsh-connector', order: 15, label: () => translate('panel') },
      ConnectorPanelIcon as unknown as (props: never) => React.ReactNode,
    )))
    ctx.effect?.(() => () => {
      for (const dispose of disposers.splice(0)) dispose()
    }, 'dsh-connector: client mount')
    ctx.effect?.(() => installSemiDshTheme(), 'dsh-connector: Semi theme')
  } catch (error) {
    console.error('[dsh-connector] client half failed:', error)
  }
}
