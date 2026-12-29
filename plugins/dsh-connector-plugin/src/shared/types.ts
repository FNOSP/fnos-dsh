/** 连接器统一资源模型：四类资源共用同一套引用、卡片、详情与安装记录。 */

/** 可安装资源类型。 */
export type ResourceKind = 'skill' | 'mcp' | 'expert' | 'team'

/** 来源接入模式：API、只放链接、用户本地导入。 */
export type SourceMode = 'api' | 'link-only' | 'user-import' | 'builtin'

/** 市场来源声明。 */
export interface SourceDescriptor {
  id: string
  name: string
  description?: string
  kinds: ResourceKind[]
  mode: SourceMode
  endpoint?: string
  enabled: boolean
  builtin: boolean
  license?: string
  homepage?: string
  /** 来源不可用时的最后一次错误。 */
  error?: string
  /**
   * 来源自己声明的分类。
   *
   * 分类必须由来源给出，不能用「本次搜索结果里出现过的 category」充数——那只是
   * 当前页的切片，换个关键词就变，用户看到的是「分类忽多忽少」（实测返工）。
   */
  categories?: SourceCategory[]
  /** 来源支持的排序方式；为空表示不支持排序，界面不展示排序控件。 */
  sorts?: SourceSort[]
  /** 是否提供「精选」内容。 */
  featured?: boolean
}

/** 来源分类项。 */
export interface SourceCategory {
  key: string
  label: string
  count?: number
}

/** 来源排序项；`key` 原样传给适配器。 */
export interface SourceSort {
  key: string
  label: string
}

/** 跨来源唯一标识。 */
export interface ResourceRef {
  sourceId: string
  kind: ResourceKind
  id: string
  version?: string
}

/** 市场卡片。 */
export interface ResourceCard {
  ref: ResourceRef
  kind: ResourceKind
  name: string
  summary: string
  author?: string
  category?: string
  tags?: string[]
  version?: string
  icon?: string
  downloads?: number
  /** 使用次数（部分市场与下载量分开统计）。 */
  uses?: number
  /** 收藏数（SkillHub 的 stars）。 */
  stars?: number
  license?: string
  security?: 'trusted' | 'unverified' | 'warning'
  installed: boolean
  installedVersion?: string
  /** 已安装时的本地路径：市场卡片点开详情时带过去，保证详情能看到安装位置。 */
  installedPath?: string
  updateAvailable?: boolean
  /** 来源特有的展示字段，不扩散到统一流程。 */
  extra?: Record<string, string | number | boolean>
}

/** 资源详情。 */
/** 连接器视图：详情页据此渲染授权表单与连接状态。 */
export interface ConnectorView {
  id: string
  category: string
  phase: 'available' | 'coming-soon'
  authKind: 'none' | 'api-key' | 'bearer' | 'oauth2'
  fields: Array<{
    key: string
    label: string
    type: 'text' | 'password' | 'url' | 'tags'
    required: boolean
    secret: boolean
    placeholder?: string
    help?: string
    configured?: boolean
    masked?: string
  }>
  runtimeMode: 'mcp-remote' | 'mcp-stdio' | 'gateway' | 'cli'
  authorized: boolean
  /** 只有可选凭据时为 true：未填写不阻塞安装。 */
  authOptional?: boolean
  oauthMethods?: Array<'pkce' | 'device-code'>
  connected?: boolean
  toolCount?: number
  /** mcpManager 的连接阶段：connecting / reconnecting / failed / disabled 等。 */
  state?: string
  error?: string
}

/** MCP 服务暴露的工具（详情页展示）。 */
export interface McpToolView {
  name: string
  description: string
}

export interface ResourceDetail extends ResourceCard {
  readme?: string
  /** 已连接 MCP 服务暴露的工具列表。 */
  mcpTools?: McpToolView[]
  /** 连接器意图示例：点「使用」时随机选一条作为会话提示词。 */
  examples?: string[]
  /** 连接器目录条目（仅 kind=mcp 且来自连接器目录时存在）。 */
  connector?: ConnectorView
  /** 正文之前的元信息（frontmatter 键值），按来源原样展示。 */
  meta?: Array<{ key: string; value: string }>
  homepage?: string
  /** 开发者是否通过平台认证（详情页在名称前展示认证徽标）。 */
  authorVerified?: boolean
  /** 开发者主页地址（开发者信息可点击跳转）。 */
  authorUrl?: string
  repository?: string
  /** 本地安装路径，详情页「更多」区展示。 */
  location?: string
  files?: Array<{ path: string; size?: number; sha256?: string }>
  dependencies?: string[]
  targets?: InstallTarget[]
  /** 未应用的宿主字段说明，例如 hooks/permissionMode。 */
  warnings?: string[]
}

/** 可安装目标。 */
export interface InstallTarget {
  id: string
  label: string
  kind: 'skill-root' | 'mcp-register' | 'expert-data' | 'team-data'
  path?: string
  defaultSelected: boolean
  available: boolean
}

/** 安装计划：先展示、再执行。 */
export interface InstallPlan {
  ref: ResourceRef
  kind: ResourceKind
  targets: string[]
  files: Array<{ path: string; size?: number; sha256?: string }>
  scripts: string[]
  warnings: string[]
}

/** 已安装产物。 */
export interface InstalledArtifact {
  ref: ResourceRef
  kind: ResourceKind
  name: string
  /** 资源自身描述（本地扫描自 SKILL.md），列表卡片优先展示。 */
  description?: string
  /** 图标地址（远程 iconUrl 或同源图标路由），安装时从来源卡片带入。 */
  icon?: string
  version?: string
  /** 市场元数据（仅展示，不改变安装记录）。 */
  downloads?: number
  stars?: number
  author?: string
  hash?: string
  path?: string
  target?: string
  installedAt: number
  updatedAt?: number
  userModified?: boolean
  sourceId: string
  /** 已安装时的来源快照，来源不可用时仍可展示与卸载。 */
  sourceName?: string
  extra?: Record<string, string | number | boolean>
}

/** 可更新项。 */
export interface UpdateCandidate {
  artifact: InstalledArtifact
  latestVersion?: string
  reason: string
}

/** 搜索请求。 */
export interface ListRequest {
  kind: ResourceKind
  query?: string
  category?: string
  sourceId?: string
  limit?: number
  cursor?: string
}

/** 单个来源的搜索结果。 */
export interface SourceListResult {
  sourceId: string
  cards: ResourceCard[]
  total?: number
  cursor?: string
  error?: string
  cached?: boolean
}

/** 聚合搜索结果。 */
export interface ListResult {
  cards: ResourceCard[]
  total: number
  errors: Array<{ sourceId: string; message: string }>
  cursor?: string
}

/** 连接器状态。 */
export interface ConnectorState {
  sources: SourceDescriptor[]
  installed: InstalledArtifact[]
  experts: ExpertRecord[]
  teams: TeamRecord[]
  bindings: BindingRecord[]
  routes: {
    skillRoots: InstallTarget[]
  }
}

/** 已安装专家。 */
export interface ExpertRecord {
  id: string
  name: string
  description: string
  profession?: string
  category?: string
  version?: string
  sourceId: string
  sourceName?: string
  /** 数据区目录。 */
  path: string
  /** 人格正文文件（Markdown）。 */
  personaFile: string
  skills: ExpertSkillRef[]
  installedAt: number
  updatedAt?: number
}

/** 专家包内技能。 */
export interface ExpertSkillRef {
  name: string
  description: string
  path: string
}

/** 已安装专家团。 */
export interface TeamRecord {
  id: string
  name: string
  description: string
  leadExpertId: string
  memberIds: string[]
  sourceId: string
  sourceName?: string
  path: string
  version?: string
  installedAt: number
  updatedAt?: number
}

/** 成员名称到专家/团队的绑定。 */
export interface BindingRecord {
  /** 子智能体创建时使用的名称。 */
  targetName: string
  expertId?: string
  teamId?: string
  /** 绑定到团队时，成员使用团队内专家的人设。 */
  createdAt: number
}

/** API 成功/失败信封。 */
export type ApiResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } }

/** 安装请求。 */
export interface InstallRequest {
  ref: ResourceRef
  targets?: string[]
  /** 用户明确确认覆盖本地修改。 */
  force?: boolean
}

/** 卸载请求。 */
export interface UninstallRequest {
  ref: ResourceRef
  /** 用户明确确认删除本地修改。 */
  force?: boolean
  /** 团队卸载时是否保留成员专家。 */
  keepMembers?: boolean
}

/** 来源配置请求。 */
export interface SourceToggleRequest {
  sourceId: string
  enabled: boolean
}

/** 声明式来源定义。 */
export interface DeclarativeSourceDefinition {
  id: string
  name: string
  description?: string
  kinds: ResourceKind[]
  mode: SourceMode
  homepage?: string
  license?: string
  categories?: { url?: string; items?: string }
  list?: {
    url: string
    items: string
    map: Record<string, string>
  }
  detail?: { url: string }
  download?: { url: string; sha256?: string }
}
