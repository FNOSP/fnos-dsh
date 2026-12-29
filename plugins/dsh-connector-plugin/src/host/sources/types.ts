import type { AuthStep } from '../connectors/auth-flow.ts'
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

/** CLI 连接器安装/运行所需的平台化配置；由来源从 WorkBuddy cli.json 读取。 */
export interface CliConnectorEntry {
  id: string
  name: string
  pluginDir: string
  /** 首个可执行的版本检查命令，用于解析二进制名。 */
  versionCommand: string
  minVersion?: string
  init: string
  authCommands: string[]
  /** 保持命令顺序与 skipIf / waitForExit 语义。 */
  authSteps: AuthStep[]
  unAuth: string
  status: string
  statusMatch?: string
  statusMatchJson?: Record<string, string>
  env: Record<string, string>
}

/**
 * 市场来源适配器：只负责找到与取回内容，不写用户目录。
 * 安装语义统一由 ResourceInstaller 负责。
 */
export interface MarketSourceAdapter {
  descriptor(): SourceDescriptor
  /** 部分来源的 detail/cliEntry 依赖异步加载的目录，安装前必须先 ready。 */
  ready?(): Promise<void>
  list(query: { text?: string; category?: string; limit?: number; cursor?: string }, context?: SourceContext): Promise<SourceListResult>
  detail(ref: ResourceRef, context?: SourceContext): Promise<ResourceDetail | undefined>
  download?(ref: ResourceRef, context?: SourceContext): Promise<DownloadResult>
  checkUpdate?(artifact: InstalledArtifact, context?: SourceContext): Promise<UpdateCandidate | undefined>
  /** MCP 适配器把统一详情转成 mcpManager 可注册的条目。 */
  mcpEntry?(ref: ResourceRef): Record<string, unknown> | undefined
  /** CLI 连接器：扩展自己的生命周期，不注册为 MCP。 */
  cliEntry?(ref: ResourceRef): CliConnectorEntry | undefined
  /** 生成人类可读的安装计划。 */
  plan?(ref: ResourceRef, targets: string[]): Promise<InstallPlan>
}
