/**
 * MCP 安装/卸载与生命周期恢复。
 *
 * DSH 0.4.0-rc.1 起 MCP 的注册、连接、OAuth 授权与凭据全部由官方
 * `@deepseek-ai/dsh-mcp-manager` 承担：`register(name, entry)` 返回的 disposer
 * 随调用方生命周期撤销，授权走 entry 的 `oauth.credentialKey` 与
 * `startAuthorization(name)`，本插件不再自持 MCP OAuth 流程或令牌。
 *
 * 这里只保留连接器自己的安装记录、启停/卸载编排与旧记录迁移辅助。
 */
import type { McpManagedServerView, McpServerRegistration } from '@deepseek-ai/dsh-mcp-manager'
import type { McpOAuthAttemptId, McpOAuthAttemptView, McpProbeOptions, McpProbeResult } from '@deepseek-ai/dsh-mcp-client'
import type { InstalledArtifact, ResourceRef } from '../../shared/types.ts'
import { connectorHome } from '../paths.ts'

/** 注册条目（与官方 mcpManager.register 的 entry 结构一致）。 */
export type McpEntry = McpServerRegistration

/** mcpManager 的最小结构面（DSH 0.4.0-rc.1 官方契约）。 */
export interface McpManagerFace {
  register(name: string, entry: McpEntry): () => void
  list(): McpManagedServerView[]
  restart?(name: string): Promise<void>
  probe?(name: string, options?: McpProbeOptions): Promise<McpProbeResult>
  startAuthorization?(name: string): Promise<McpOAuthAttemptView>
  cancelAuthorization?(name: string, id: McpOAuthAttemptId): Promise<void>
  signOut?(name: string): Promise<void>
}

/** 归一化的连接状态（连接器既有 UI 只读 state / toolCount / lastError）。 */
export interface McpStatusView {
  readonly state: string
  readonly toolCount?: number
  readonly lastError?: string
}

/** 把官方状态联合收窄成连接器 UI 使用的结构。 */
function normalizedStatus(view: McpManagedServerView | undefined): McpStatusView | undefined {
  if (view === undefined) return undefined
  const status = view.status as unknown as {
    state: string
    toolCount?: number
    lastError?: string
    result?: { cleanupError?: string }
  }
  const lastError = status.lastError ?? status.result?.cleanupError
  return {
    state: status.state,
    ...(status.toolCount !== undefined ? { toolCount: status.toolCount } : {}),
    ...(lastError !== undefined ? { lastError } : {}),
  }
}


/**
 * 粗粒度探测：远程 MCP 是否要求 OAuth。
 *
 * 0.4.0-rc.1 的 mcpManager 需要调用方在注册时就决定是否带
 * `oauth.credentialKey`，并向官方授权流程提供 OAuth 元数据；它的 manager 只
 * 按 entry 决定，不能等到连接报 401 再自动把普通 server 升级为 OAuth server。
 * 因此安装远程 MCP 且没有自带 Authorization 时，只做一次无凭据 initialize
 * 探测：收到 `401` 且带 `WWW-Authenticate: ... resource_metadata=...` 才把它
 * 标记为 OAuth 服务器；真正的 metadata 发现、动态注册、PKCE 与令牌保存都由
 * 官方 mcpManager/mcp-client 完成。
 *
 * @param entry - 待探测的 MCP 条目（不含 Authorization 头）。
 * @param timeoutMs - 探测超时。
 * @returns 是否应按官方 OAuth 条目登记。
 */
export async function detectMcpOAuthChallenge(entry: McpEntry, timeoutMs = 12_000): Promise<boolean> {
  if (entry.transport !== 'streamable-http' || typeof entry.url !== 'string' || entry.url === '') return false
  try {
    const response = await fetch(entry.url, {
      method: 'POST',
      headers: {
        ...(typeof entry.headers === 'object' && entry.headers !== null ? entry.headers as Record<string, string> : {}),
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'dsh-connector', version: '0.1.0' },
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (response.status !== 401) return false
    return /resource_metadata\s*=/iu.test(response.headers.get('www-authenticate') ?? '')
  } catch {
    return false
  }
}

/** MCP 安装/卸载与生命周期恢复。 */
export class McpInstaller {
  private readonly disposers = new Map<string, () => void>()
  private manager: McpManagerFace | undefined

  /** 绑定当前 mcpManager；插件卸载时全部撤销。 */
  attach(manager: McpManagerFace): void {
    this.manager = manager
  }

  /** 插件卸载清理。 */
  dispose(): void {
    for (const dispose of this.disposers.values()) dispose()
    this.disposers.clear()
    this.manager = undefined
  }

  /**
   * 官方 MCP OAuth 的稳定凭据键。
   *
   * 同一个 serverName 始终复用同一个键：重启、停用再启用或重装插件后仍能
   * 读回已保存的授权；不能换成随机值，否则授权会被判定为失效。
   */
  credentialKey(serverName: string): string {
    return `mcp-client/${serverName}`
  }

  /** 安装：注册一个服务器并返回安装记录。 */
  async install(
    ref: ResourceRef,
    entry: McpEntry,
    options: { name?: string; configJson?: string; oauth?: boolean } = {},
  ): Promise<InstalledArtifact> {
    const manager = this.manager
    if (manager === undefined) throw new Error('MCP 管理器不可用')
    const serverName = this.uniqueName(options.name ?? ref.id.split('/').pop() ?? ref.id)
    const withOAuth = options.oauth === true
      ? { ...entry, oauth: { credentialKey: this.credentialKey(serverName) } }
      : entry
    const prepared = this.prepareEntry(withOAuth)
    const dispose = manager.register(serverName, prepared)
    this.disposers.set(serverName, dispose)
    return {
      ref,
      kind: 'mcp',
      name: serverName,
      ...(ref.version !== undefined ? { version: ref.version } : {}),
      target: serverName,
      installedAt: Date.now(),
      sourceId: ref.sourceId,
      extra: {
        serverName,
        configJson: JSON.stringify(prepared),
        enabled: true,
        ...(withOAuth.oauth !== undefined ? { mcpOAuth: true, mcpOAuthAuthorized: false } : {}),
      },
    }
  }

  /** 从持久化记录恢复注册。 */
  restore(artifact: InstalledArtifact): void {
    const manager = this.manager
    if (manager === undefined) return
    if (artifact.extra?.enabled === false) return
    const serverName = serverNameOf(artifact)
    const configJson = artifact.extra?.configJson
    if (typeof configJson !== 'string') return
    try {
      const entry = JSON.parse(configJson) as McpEntry
      if (this.disposers.has(serverName)) return
      this.disposers.set(serverName, manager.register(serverName, this.prepareEntry(entry)))
    } catch {
      // 配置损坏时保留安装记录，界面显示待修复。
    }
  }

  /**
   * 旧版自研 MCP OAuth 记录的迁移计划。
   *
   * 0.4.0-rc.1 起远程 MCP 授权改由官方 mcp-client（entry.oauth.credentialKey）
   * 承担，旧版把令牌写在 headers.Authorization 里，官方流程不会读取它。迁移时
   * 保留原安装记录与名称，移除旧 Authorization 头，补上稳定的 credentialKey，
   * 并让用户重新授权一次（不可能也不应该把旧令牌悄悄搬进新存储）。
   *
   * @returns 迁移后的 configJson 与提示；无需迁移时返回 undefined。
   */
  migrateLegacyOAuth(artifact: InstalledArtifact): { configJson: string; message: string; changed: boolean } | undefined {
    if (artifact.extra?.mcpOAuth !== true) return undefined
    const configJson = artifact.extra.configJson
    if (typeof configJson !== 'string') return undefined
    let entry: Record<string, unknown>
    try {
      entry = JSON.parse(configJson) as Record<string, unknown>
    } catch {
      return undefined
    }
    const serverName = serverNameOf(artifact)
    if (entry.oauth !== undefined) return undefined
    const headers = typeof entry.headers === 'object' && entry.headers !== null
      ? { ...(entry.headers as Record<string, string>) }
      : undefined
    if (headers !== undefined) {
      if (typeof headers.authorization === 'string') delete headers.authorization
      if (typeof headers.Authorization === 'string') delete headers.Authorization
    }
    const migrated: Record<string, unknown> = {
      ...entry,
      oauth: { credentialKey: this.credentialKey(serverName) },
      ...(headers !== undefined && Object.keys(headers).length > 0 ? { headers } : {}),
    }
    if (headers !== undefined && Object.keys(headers).length === 0) delete migrated.headers
    return {
      configJson: JSON.stringify(migrated),
      message: 'MCP 授权已改为 DSH 官方 mcpManager 管理，原授权令牌不会迁移；请重新授权一次。',
      changed: true,
    }
  }

  /** 启动（或重新注册）一个已安装 MCP。 */
  start(artifact: InstalledArtifact): string {
    const manager = this.manager
    if (manager === undefined) throw new Error('MCP 管理器不可用')
    const serverName = serverNameOf(artifact)
    if (this.disposers.has(serverName)) return serverName
    const configJson = artifact.extra?.configJson
    if (typeof configJson !== 'string') throw new Error('安装记录缺少 MCP 配置')
    const entry = JSON.parse(configJson) as McpEntry
    this.disposers.set(serverName, manager.register(serverName, this.prepareEntry(entry)))
    return serverName
  }

  /** 停用：撤销注册，等待管理器卸载实例。 */
  stop(artifact: InstalledArtifact): void {
    const serverName = serverNameOf(artifact)
    const dispose = this.disposers.get(serverName)
    if (dispose === undefined) return
    dispose()
    this.disposers.delete(serverName)
  }

  /** 该安装记录是否已注册到 manager。 */
  isRunning(artifact: InstalledArtifact): boolean {
    return this.disposers.has(serverNameOf(artifact))
  }

  /** 用安装记录里的最新 configJson 重新注册。 */
  restart(artifact: InstalledArtifact): string {
    this.stop(artifact)
    return this.start(artifact)
  }

  /** 卸载注册。 */
  uninstall(artifact: InstalledArtifact): void {
    const serverName = serverNameOf(artifact)
    const dispose = this.disposers.get(serverName)
    if (dispose !== undefined) {
      dispose()
      this.disposers.delete(serverName)
    }
  }

  /** 当前 manager 中的全部服务器视图。 */
  servers(): McpManagedServerView[] {
    return this.manager?.list() ?? []
  }

  /** 某个服务器的 manager 视图（含 OAuth 授权进度）。 */
  view(serverName: string): McpManagedServerView | undefined {
    return this.servers().find(item => item.name === serverName)
  }

  /** 已注册服务器的连接状态。 */
  status(serverName: string): McpStatusView | undefined {
    return normalizedStatus(this.view(serverName))
  }

  /** 当前 OAuth 授权尝试（官方 manager 的视图）。 */
  authorization(serverName: string): McpOAuthAttemptView | undefined {
    return this.view(serverName)?.authorization
  }

  /** 连接是否已建立（官方状态机里的 connected）。 */
  isAuthorized(serverName: string): boolean {
    return this.status(serverName)?.state === 'connected'
  }

  /** 发起官方 OAuth 授权尝试。 */
  async startAuthorization(serverName: string): Promise<McpOAuthAttemptView> {
    const manager = this.manager
    if (manager?.startAuthorization === undefined) throw new Error('当前 DSH 的 MCP 管理器不支持 OAuth 授权')
    return await manager.startAuthorization(serverName)
  }

  /** 取消进行中的 OAuth 授权尝试。 */
  async cancelAuthorization(serverName: string, id: McpOAuthAttemptId): Promise<void> {
    await this.manager?.cancelAuthorization?.(serverName, id)
  }

  /** 退出登录：由官方 manager 删除本地授权记录。 */
  async signOut(serverName: string): Promise<void> {
    const manager = this.manager
    if (manager?.signOut === undefined) throw new Error('当前 DSH 的 MCP 管理器不支持退出登录')
    await manager.signOut(serverName)
  }

  /** 探测一个已注册服务器（不改变在线实例）。 */
  async probe(serverName: string, options?: McpProbeOptions): Promise<McpProbeResult | undefined> {
    return await this.manager?.probe?.(serverName, options)
  }

  /**
   * stdio MCP 若通过 npx/npm/pnpm 启动，把 npm 缓存重定向到 DSH 可写目录。
   * DSH 的 workspace-write 沙箱不允许写 ~/.npm，npx 会在启动前 EPERM。
   */
  private prepareEntry(entry: McpEntry): McpEntry {
    if (entry.transport !== 'stdio') return entry
    const command = typeof entry.command === 'string' ? entry.command : ''
    if (!/(?:^|\/)(?:npx|npm|pnpm)$/.test(command)) return entry
    const env = typeof entry.env === 'object' && entry.env !== null
      ? entry.env as Record<string, string>
      : {}
    return {
      ...entry,
      env: {
        npm_config_cache: connectorHome('cache/npm'),
        npm_config_logs_dir: connectorHome('cache/npm-logs'),
        npm_config_update_notifier: 'false',
        ...env,
      },
    }
  }

  private uniqueName(base: string): string {
    const clean = base.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'mcp'
    const taken = new Set([
      ...(this.manager?.list().map(item => item.name) ?? []),
      ...this.disposers.keys(),
    ])
    if (!taken.has(clean)) return clean
    let suffix = 2
    while (taken.has(`${clean}-${suffix}`) && suffix < 100) suffix += 1
    return `${clean}-${suffix}`
  }
}

/** 安装记录对应的 serverName。 */
function serverNameOf(artifact: InstalledArtifact): string {
  return typeof artifact.extra?.serverName === 'string' ? artifact.extra.serverName : artifact.name
}
