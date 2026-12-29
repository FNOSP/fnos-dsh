import type { CliPluginEntry } from '../installers/cli-plugin.ts'
import type {
  InstallPlan,
  InstalledArtifact,
  ResourceDetail,
  ResourceRef,
  SourceDescriptor,
  SourceListResult,
  UpdateCandidate,
} from '../../shared/types.ts'

export type { SourceListResult }

/** 来源适配器运行上下文。 */
export interface SourceContext {
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  now?: () => number
  /**
   * 本次请求的资源类型。
   *
   * 一个来源可以同时支持 `expert` 与 `team`（本地专家库就是这样），
   * 适配器必须按它过滤，否则 `kind=team` 会返回专家卡片（实测）。
   */
  kind?: import('../../shared/types.ts').ResourceKind
}

/** 下载结果。 */
export interface DownloadResult {
  bytes: Uint8Array
  filename: string
  sha256?: string
}

/**
 * 市场来源适配器：只负责找到与取回内容，不写用户目录。
 * 安装语义统一由 ResourceInstaller 负责。
 */
export interface MarketSourceAdapter {
  descriptor(): SourceDescriptor
  /** 部分来源的 detail/cliPlugin 依赖异步加载的目录，安装前必须先 ready。 */
  ready?(): Promise<void>
  list(query: { text?: string; category?: string; limit?: number; cursor?: string }, context?: SourceContext): Promise<SourceListResult>
  detail(ref: ResourceRef, context?: SourceContext): Promise<ResourceDetail | undefined>
  download?(ref: ResourceRef, context?: SourceContext): Promise<DownloadResult>
  checkUpdate?(artifact: InstalledArtifact, context?: SourceContext): Promise<UpdateCandidate | undefined>
  /** MCP 适配器把统一详情转成 mcpManager 可注册的条目。 */
  mcpEntry?(ref: ResourceRef): Record<string, unknown> | undefined
  /**
   * 独立 CLI 连接器插件包：由官方 pluginManager 安装/启停/卸载，账号由包自己用
   * 官方 cliAccounts 注册。本插件不包装 CLI，也不把 CLI 注册为 MCP。
   */
  cliPlugin?(ref: ResourceRef): CliPluginEntry | undefined
  /** 生成人类可读的安装计划。 */
  plan?(ref: ResourceRef, targets: string[]): Promise<InstallPlan>
}
