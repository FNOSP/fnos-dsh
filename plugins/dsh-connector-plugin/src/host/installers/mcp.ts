import type { InstalledArtifact, ResourceRef } from '../../shared/types.ts'
import { connectorHome } from '../paths.ts'

/** 注册条目（与 mcpManager.register 的结构兼容）。 */
export type McpEntry = Record<string, unknown>

/** mcpManager 的最小结构面。 */
export interface McpManagerFace {
  register(name: string, entry: McpEntry): () => void
  list(): Array<{ name: string; configured: boolean; status: { state: string; toolCount?: number; lastError?: string } }>
  restart?(name: string): Promise<void>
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

  /** 安装：注册一个服务器并返回安装记录。 */
  async install(ref: ResourceRef, entry: McpEntry, options: { name?: string; configJson?: string } = {}): Promise<InstalledArtifact> {
    const manager = this.manager
    if (manager === undefined) throw new Error('MCP 管理器不可用')
    const prepared = this.prepareEntry(entry)
    const serverName = this.uniqueName(options.name ?? ref.id.split('/').pop() ?? ref.id)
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
      extra: { serverName, configJson: JSON.stringify(prepared), enabled: true },
    }
  }

  /** 从持久化记录恢复注册。 */
  restore(artifact: InstalledArtifact): void {
    const manager = this.manager
    if (manager === undefined) return
    if (artifact.extra?.enabled === false) return
    const serverName = typeof artifact.extra?.serverName === 'string' ? artifact.extra.serverName : artifact.name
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

  /** 用安装记录里的最新 configJson 重新注册（OAuth 拿到 token 后调用）。 */
  restart(artifact: InstalledArtifact): string {
    this.stop(artifact)
    return this.start(artifact)
  }

  /** 卸载注册。 */
  uninstall(artifact: InstalledArtifact): void {
    const serverName = typeof artifact.extra?.serverName === 'string' ? artifact.extra.serverName : artifact.name
    const dispose = this.disposers.get(serverName)
    if (dispose !== undefined) {
      dispose()
      this.disposers.delete(serverName)
    }
  }

  /** 当前 manager 中的全部服务器视图。 */
  servers(): Array<{ name: string; configured: boolean; status: { state: string; toolCount?: number; lastError?: string } }> {
    return this.manager?.list() ?? []
  }

  /** 已注册服务器的连接状态。 */
  status(serverName: string): { state: string; toolCount?: number; lastError?: string } | undefined {
    return this.servers().find(item => item.name === serverName)?.status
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
    const taken = new Set(this.manager?.list().map(item => item.name) ?? [])
    if (!taken.has(clean)) return clean
    let suffix = 2
    while (taken.has(`${clean}-${suffix}`) && suffix < 100) suffix += 1
    return `${clean}-${suffix}`
  }
}


function serverNameOf(artifact: InstalledArtifact): string {
  return typeof artifact.extra?.serverName === 'string' ? artifact.extra.serverName : artifact.name
}
