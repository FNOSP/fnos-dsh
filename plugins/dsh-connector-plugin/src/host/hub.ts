import { lstat, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  ConnectorState,
  ExpertRecord,
  InstallPlan,
  InstallRequest,
  InstalledArtifact,
  ResourceCard,
  ResourceDetail,
  ResourceKind,
  ResourceRef,
  ListRequest,
  ListResult,
  McpToolView,
  SourceDescriptor,
  UninstallRequest,
  UpdateCandidate,
} from '../shared/types.ts'
import type { ConnectorStore} from './store.ts';
import { mergeSource } from './store.ts'
import { skillRoots, connectorHome } from './paths.ts'
import type { MarketSourceAdapter } from './sources/types.ts'
import { SkillHubSource } from './sources/skillhub.ts'
import { McpRegistrySource } from './sources/mcp-registry.ts'
import { WorkBuddySource } from './sources/workbuddy.ts'
import { ConnectorAuth } from './connectors/auth.ts'
import { LocalExpertSource } from './sources/local-expert.ts'

/**
 * 专家 / 专家团功能总开关。
 *
 * 目前设为关闭：包格式、成员绑定与数据维护的体验尚未收敛，先不对外提供入口。
 * 关闭时**不注册专家来源**、不挂绑定监听、不暴露派工工具；实现全部保留，
 * 打开这个开关即可恢复，不需要改动其它代码。
 */
export const EXPERT_FEATURE_ENABLED = false
import { DeclarativeSource } from './sources/declarative.ts'
import { SkillInstaller, hashDirectory, normalizeSkillEntries, safeSkillName, skillNameOf } from './installers/skill.ts'
import { unzip } from './zip.ts'

/** 资源由其它工具安装，连接器不接管。 */
export class UnmanagedResourceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnmanagedResourceError'
  }
}

/** 安装目标上已存在同名技能，需要用户确认覆盖。 */
export class InstallConflictError extends Error {
  constructor(readonly targets: string[]) {
    super(`目标已存在同名技能：${targets.join(', ')}（确认后覆盖）`)
    this.name = 'InstallConflictError'
  }
}
import { ExpertInstaller } from './installers/expert.ts'
import { detectMcpOAuthChallenge, McpInstaller, type McpEntry, type McpManagerFace } from './installers/mcp.ts'
import { CliInstaller } from './installers/cli.ts'
import { readExpertPackage, type PackageReadResult } from './readers/expert-package.ts'
import { migrateLegacyDisabledSkills, originalPathOf, scanInstalledSkills, setSkillEnabled, type ScannedSkill } from './skill-scan.ts'
import { parseFrontmatter } from './readers/expert-package.ts'

/** 详情标签用的「已停用」文案（宿主侧只用于标签，不参与本地化流程）。 */
function translateDisabled(): string {
  return '已停用'
}

/** 工具注册表的最小结构面：用于读取 MCP 已注册的工具与描述。 */
export interface ToolCatalogFace {
  definitions(): ReadonlyArray<{ name: string; description?: string }>
}

/** pluginManager 的最小结构面：DSH 配置型 MCP 的启停与移除。 */
export interface PluginManagerFace {
  listPlugins(): Promise<ReadonlyArray<{
    entryId: string
    moduleName: string
    enabled: boolean
    patchId?: string
  }>>
  setPluginEnabled(id: string, enabled: boolean): Promise<unknown>
}

interface CacheEntry {
  at: number
  result: ListResult
}

const CACHE_TTL_MS = 60_000

/** 粗粒度版本比较：只用于判断市场是否有更高版本。 */
function compareVersions(left: string, right: string): number {
  const parse = (value: string): number[] => value
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .map(part => Number.parseInt(part, 10))
    .filter(part => Number.isFinite(part))
  const a = parse(left)
  const b = parse(right)
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const x = a[index] ?? 0
    const y = b[index] ?? 0
    if (x !== y) return x - y
  }
  return 0
}

/** 连接器门面：UI 与模型工具唯一依赖。 */
export class ConnectorHub {
  readonly store: ConnectorStore
  readonly skillInstaller = new SkillInstaller()
  readonly expertInstaller = new ExpertInstaller()
  readonly mcpInstaller = new McpInstaller()
  readonly cliInstaller = new CliInstaller(this.mcpInstaller)
  private readonly adapters = new Map<string, MarketSourceAdapter>()
  /** 连接器目录的鉴权面：密钥只进 DSH credentials。 */
  readonly connectorAuth = new ConnectorAuth()
  private toolCatalog: ToolCatalogFace | undefined
  private pluginManager: PluginManagerFace | undefined
  /** 旧版本同根 `.disabled` 迁移只执行一次。 */
  private disabledMigration: Promise<void> | undefined
  private readonly cache = new Map<string, CacheEntry>()

  constructor(store: ConnectorStore) {
    this.store = store
    this.registerAdapter(new SkillHubSource())
    // WorkBuddy 作为连接器页的第一个来源；MCP Registry 退为导入来源。
    this.registerAdapter(new WorkBuddySource(ref => this.store.findInstalled(ref) !== undefined))
    this.registerAdapter(new McpRegistrySource(ref => this.store.findInstalled(ref) !== undefined))
    if (EXPERT_FEATURE_ENABLED) this.registerAdapter(new LocalExpertSource())
  }

  /** 注册第三方适配器，返回注销函数。 */
  registerAdapter(adapter: MarketSourceAdapter): () => void {
    const id = adapter.descriptor().id
    this.adapters.set(id, adapter)
    return () => {
      if (this.adapters.get(id) === adapter) this.adapters.delete(id)
    }
  }

  /** 重新装载声明式来源。 */
  async refreshDeclarativeSources(): Promise<void> {
    for (const [id, adapter] of [...this.adapters]) {
      if (adapter instanceof DeclarativeSource && !this.store.snapshot().declarativeSources.some(item => item.id === id)) {
        this.adapters.delete(id)
      }
    }
    for (const definition of this.store.snapshot().declarativeSources) {
      this.adapters.set(definition.id, new DeclarativeSource(definition))
    }
  }

  /** 已扫描到的图标文件白名单（供 /icon 路由校验路径）。 */
  async iconFiles(): Promise<Set<string>> {
    const scanned = await scanInstalledSkills()
    return new Set(scanned.map(skill => skill.iconPath).filter((value): value is string => value !== undefined))
  }

  /** 清空搜索缓存（来源启停、手动刷新时调用）。 */
  clearCache(): void {
    this.cache.clear()
  }

  /** 来源列表。 */
  sources(): SourceDescriptor[] {
    return [...this.adapters.values()].map(adapter => {
      const descriptor = adapter.descriptor()
      const merged = mergeSource(descriptor, this.store.snapshot().sourceOverrides)
      return merged
    })
  }

  /** 全量状态。 */
  async state(): Promise<ConnectorState> {
    await this.store.load()
    for (const artifact of this.store.snapshot().installed) {
      this.restoreMcpArtifact(artifact)
    }
    return {
      sources: this.sources(),
      installed: await this.refreshUserModified(await Promise.all((await this.allInstalledWithDsh()).map(item => this.enrichCliAuth(item)))),
      experts: this.store.snapshot().experts,
      teams: this.store.snapshot().teams,
      bindings: this.store.snapshot().bindings,
      routes: {
        skillRoots: skillRoots().map(root => ({
          id: root.id,
          label: root.label,
          kind: 'skill-root' as const,
          path: root.path,
          defaultSelected: root.defaultSelected,
          available: true,
        })),
      },
    }
  }

  /** 确保状态已加载。 */
  async ready(): Promise<void> {
    await this.store.load()
    if (this.disabledMigration === undefined) {
      this.disabledMigration = migrateLegacyDisabledSkills().catch(() => undefined)
    }
    await this.disabledMigration
  }

  /** 聚合搜索。 */
  async list(request: ListRequest): Promise<ListResult> {
    await this.ready()
    const key = `${request.kind}|${request.query ?? ''}|${request.category ?? ''}|${request.sourceId ?? ''}|${request.limit ?? ''}|${request.cursor ?? ''}`
    const cached = this.cache.get(key)
    if (cached !== undefined && Date.now() - cached.at < CACHE_TTL_MS) return cached.result
    const sources = this.sources().filter(source => source.enabled && source.kinds.includes(request.kind) && (request.sourceId === undefined || source.id === request.sourceId))
    const errors: Array<{ sourceId: string; message: string }> = []
    const cards: ResourceCard[] = []
    let cursor: string | undefined
    await Promise.all(sources.map(async source => {
      const adapter = this.adapters.get(source.id)
      if (adapter === undefined) return
      try {
        const result = await adapter.list(
          {
            ...(request.query !== undefined ? { text: request.query } : {}),
            ...(request.category !== undefined ? { category: request.category } : {}),
            ...(request.limit !== undefined ? { limit: request.limit } : {}),
            ...(request.cursor !== undefined ? { cursor: request.cursor } : {}),
          },
          { kind: request.kind },
        )
        if (result.error !== undefined) errors.push({ sourceId: source.id, message: result.error })
        // 多来源聚合时分页游标取第一个来源的：当前每个资源类型都只有一个来源。
        if (cursor === undefined && result.cursor !== undefined) cursor = result.cursor
        cards.push(...await Promise.all(result.cards.map(card => this.decorate(card))))
      } catch (error) {
        errors.push({ sourceId: source.id, message: error instanceof Error ? error.message : String(error) })
        await this.store.setSourceState(source.id, { error: error instanceof Error ? error.message : String(error) })
      }
    }))
    const result: ListResult = { cards, total: cards.length, errors, ...(cursor !== undefined ? { cursor } : {}) }
    // 只缓存有结果且无错误的搜索：空结果或来源失败时缓存会让「刚启用来源」继续拿到旧列表。
    if (cards.length > 0 && errors.length === 0) this.cache.set(key, { at: Date.now(), result })
    return result
  }

  /** 写入任意来源声明的连接器凭据字段。 */
  async setConnectorCredential(connectorId: string, key: string, value: string, sourceId?: string): Promise<void> {
    /*
      凭据字段由来源详情声明；校验必须回到来源详情，不能只凭 UI 传来的 key
      直接写凭据。
    */
    const resolvedSourceId = sourceId ?? 'mcp-registry'
    const adapter = this.adapters.get(resolvedSourceId)
    if (adapter?.detail === undefined) throw new Error('连接器来源不可用')
    const detail = await adapter.detail({ sourceId: resolvedSourceId, kind: 'mcp', id: connectorId })
    const field = detail?.connector?.fields.find(item => item.key === key)
    if (field === undefined) throw new Error('未声明的凭据字段')
    await this.connectorAuth.set(key, value)
    await this.store.recordCredentialRef(key, connectorId, detail?.connector?.authKind ?? 'bearer', field.label)
  }

  /** 记录 OAuth grant 元数据（token 值由 DSH 凭据服务保存）。 */
  async recordOAuthGrant(ref: string, profile: { id: string; scopes?: string[] }, payload: Record<string, unknown>): Promise<void> {
    const expiresIn = Number(payload.expires_in)
    await this.store.recordOAuthGrant(
      ref,
      profile.id,
      profile.scopes,
      Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : undefined,
    )
  }

  /** 详情。 */
  async detail(ref: ResourceRef, path?: string): Promise<ResourceDetail | undefined> {
    await this.ready()
    // 本地发现的技能没有市场适配器，直接从 SKILL.md 读。
    if (ref.sourceId === 'local-scan') return this.localSkillDetail(ref, path)
    if (ref.sourceId === 'dsh-config') return await this.dshMcpDetail(ref)
    const adapter = this.adapters.get(ref.sourceId)
    if (adapter === undefined) return undefined
    const detail = await adapter.detail(ref)
    if (detail === undefined) return undefined
    // 已安装的市场条目同样要有具体位置与本地只读状态：详情页「更多」里展示。
    const artifact = this.store.findInstalled(ref)
      ?? (await this.allInstalled()).find(item =>
        item.ref.sourceId === ref.sourceId && item.ref.kind === ref.kind && item.ref.id === ref.id,
      )
      ?? (path !== undefined && path !== '' ? (await this.allInstalled()).find(item => item.path === path) : undefined)
    const location = path !== undefined && path !== '' ? path : artifact?.path
    const merged: ResourceDetail = artifact?.extra !== undefined
      ? { ...detail, extra: { ...detail.extra, ...artifact.extra } }
      : detail
    if (artifact?.extra?.cli === true) {
      const cliEntry = adapter.cliEntry?.(ref)
      if (cliEntry !== undefined) {
        const changed = await this.cliInstaller.syncConfigEnv(artifact, cliEntry).catch(() => false)
        if (changed) this.mcpInstaller.restart(artifact)
        const auth = await this.cliInstaller.authStatus(cliEntry).catch(() => undefined)
        if (auth !== undefined) {
          merged.extra = {
            ...merged.extra,
            cliAuthorized: auth.authorized,
            cliCanLogout: auth.canLogout,
            cliAuthRequired: this.cliInstaller.needsAuth(cliEntry),
          }
        }
      }
    }
    if (merged.extra?.mcpOAuth === true && merged.connector !== undefined) {
      merged.connector = {
        ...merged.connector,
        authKind: 'oauth2',
        fields: [],
      }
    }
    const serverName = artifact?.extra?.serverName !== undefined
      ? String(artifact.extra.serverName)
      : ref.kind === 'mcp' ? ref.id : undefined
    const mcpStatus = serverName !== undefined ? this.mcpInstaller.status(serverName) : undefined
    const tools = serverName !== undefined && artifact?.extra?.enabled !== false ? this.mcpTools(serverName) : []
    const mcpOAuthAuthorized = merged.extra?.mcpOAuth === true && mcpStatus?.state === 'connected'
    const withMcp: ResourceDetail = {
      ...merged,
      // 官方 mcpManager 的连接状态才是授权的唯一事实来源；把结果同步到既有 UI 读取的 extra 字段。
      ...(merged.extra?.mcpOAuth === true
        ? {
            extra: {
              ...merged.extra,
              mcpOAuthAuthorized,
              mcpOAuthPending: !mcpOAuthAuthorized,
            },
          }
        : {}),
      ...(tools.length > 0 ? { mcpTools: tools } : {}),
      ...(merged.connector !== undefined && mcpStatus !== undefined
        ? {
            connector: {
              ...merged.connector,
              ...(merged.extra?.mcpOAuth === true ? { authorized: mcpOAuthAuthorized } : {}),
              connected: mcpStatus.state === 'connected',
              state: mcpStatus.state,
              ...(mcpStatus.toolCount !== undefined ? { toolCount: mcpStatus.toolCount } : {}),
              ...(mcpStatus.lastError !== undefined ? { error: mcpStatus.lastError } : {}),
            },
          }
        : {}),
    }
    return { ...await this.decorate(await this.withConnectorCredentials(withMcp)), ...(location !== undefined ? { location } : {}), targets: skillRoots().map(root => ({
      id: root.id,
      label: root.label,
      kind: 'skill-root' as const,
      path: root.path,
      defaultSelected: root.defaultSelected,
      available: true,
    })) }
  }

  /** DSH 配置型 MCP 详情。 */
  private async dshMcpDetail(ref: ResourceRef): Promise<ResourceDetail | undefined> {
    const entry = (await this.dshMcpEntries()).find(item => item.name === ref.id)
    if (entry === undefined) return undefined
    const tools = entry.enabled ? entry.tools : []
    const toolCount = tools.length
    return {
      ...this.dshMcpArtifact({ ...entry, tools }),
      summary: 'DSH 配置的 MCP 服务器',
      installed: true,
      readme: '',
      ...(tools.length > 0 ? { mcpTools: tools } : {}),
      connector: {
        id: entry.name,
        category: 'dsh',
        phase: 'available',
        authKind: 'none',
        fields: [],
        runtimeMode: 'mcp-remote',
        authorized: true,
        connected: entry.enabled && tools.length > 0,
        ...(toolCount > 0 ? { toolCount } : {}),
      },
      meta: [
        { key: '来源', value: 'DSH 配置' },
        { key: '状态', value: entry.enabled ? '启用' : '停用' },
        ...(toolCount > 0 ? [{ key: '工具数', value: String(toolCount) }] : []),
      ],
    }
  }

  /** 安装计划预览。 */  /** 安装计划预览。 */
  async plan(request: InstallRequest): Promise<InstallPlan> {
    const detail = await this.detail(request.ref)
    return {
      ref: request.ref,
      kind: request.ref.kind,
      targets: request.targets ?? [],
      files: detail?.files ?? [],
      scripts: [],
      warnings: detail?.warnings ?? [],
    }
  }

  /** 安装。 */
  async install(request: InstallRequest): Promise<InstalledArtifact> {
    await this.ready()
    const ref = request.ref
    const adapter = this.adapters.get(ref.sourceId)
    if (adapter === undefined) throw new Error(`来源不可用：${ref.sourceId}`)
    const source = this.sources().find(item => item.id === ref.sourceId)
    if (source === undefined || !source.enabled) throw new Error(`来源已停用：${ref.sourceId}`)
    await adapter.ready?.()
    let artifact: InstalledArtifact
    switch (ref.kind) {
      case 'skill': {
        if (adapter.download === undefined) throw new Error('该来源不支持技能下载')
        const downloaded = await adapter.download(ref)
        // 目标已存在同名技能时，未确认覆盖前不写入：把冲突目标回传，界面据此二次确认。
        const installedName = skillNameOf(normalizeSkillEntries(unzip(downloaded.bytes)), ref.id.split('/').pop() ?? ref.id)
        const conflictTargets = await this.skillInstaller.conflicts(safeSkillName(installedName), request.targets ?? [])
        if (conflictTargets.length > 0 && request.force !== true) {
          throw new InstallConflictError(conflictTargets)
        }
        artifact = await this.skillInstaller.install(ref, downloaded.bytes, request.targets ?? [], request.force === true ? { force: true } : {})
        const failures = (artifact as InstalledArtifact & { failures?: Array<{ target: string; message: string }> }).failures
        if (failures !== undefined) {
          delete (artifact as { failures?: unknown }).failures
          artifact.extra = {
            ...artifact.extra,
            failedTargets: failures.map(item => `${item.target}: ${item.message}`).join('；'),
          }
        }
        artifact.sourceName = source.name
        /*
          图标随安装记录落盘：市场条目的 iconUrl 只在卡片上出现，已安装列表是从
          store 重建的，不存下来就只剩首字兜底（实测 dev-god 在市场有 logo、
          在已安装列表没有）。
        */
        const detail = await adapter.detail(ref).catch(() => undefined)
        if (detail?.icon !== undefined && detail.icon !== '') artifact.icon = detail.icon
        break
      }
      case 'mcp': {
        // WorkBuddy CLI 连接器：生命周期由 cli.json 驱动，安装通用 MCP 桥。
        const cliEntry = adapter.cliEntry?.(ref)
        if (cliEntry !== undefined) {
          artifact = await this.cliInstaller.install(ref, cliEntry)
          artifact.sourceName = source.name
          const detail = await adapter.detail(ref).catch(() => undefined)
          if (detail !== undefined) {
            artifact.name = detail.name
            if (detail.summary !== '') artifact.description = detail.summary
            if (detail.icon !== undefined && detail.icon !== '') artifact.icon = detail.icon
            if (detail.version !== undefined) artifact.version = detail.version
          }
          break
        }
        let entry = adapter.mcpEntry?.(ref) ?? this.mcpEntryFromDetail(await adapter.detail(ref))
        if (entry === undefined) throw new Error('该 MCP 条目缺少可注册的传输配置')
        const detail = await adapter.detail(ref).catch(() => undefined)
        /*
          需要令牌的远程 MCP：用户填过令牌时注入 Authorization 模板。
          未配置时不写空 Bearer 头，避免把本来无需鉴权的服务器挡在门外。
        */
        if (detail?.connector?.authKind === 'bearer') {
          const secretFields = detail.connector.fields.filter(field => field.secret)
          const status = await this.connectorAuth.statusFor(secretFields)
          const configuredKey = status.fields.find(field => field.configured)?.key
          if (configuredKey !== undefined && !hasAuthorizationHeader(entry)) {
            entry = {
              ...entry,
              headers: {
                ...(isStringRecord(entry.headers) ? entry.headers : {}),
                Authorization: `Bearer \${credential:${configuredKey}}`,
              },
            }
          }
        }
        /*
          0.4.0-rc.1 起远程 MCP 的 OAuth 由官方 mcpManager/mcp-client 负责：
          入口只要带上稳定的 `oauth.credentialKey`，连接、授权、刷新与登出都由
          官方管理器承担。这里不再注入自研令牌头，也不再自行发起 OAuth 流程。
        */
        let needsOAuth = detail?.connector?.authKind === 'oauth2'
        artifact = await this.mcpInstaller.install(ref, entry as unknown as McpEntry, needsOAuth ? { oauth: true } : {})
        artifact.sourceName = source.name
        /*
          安装记录的展示名必须取来源条目的标题，而不是注册用的 serverName。
          早前直接存 serverName，导致已安装卡片显示 `mcp-2`、详情却是
          `Figma MCP Server`（用户截图），同一个条目两处名称不一致。
        */
        if (detail !== undefined) {
          artifact.name = detail.name
          if (detail.summary !== '') artifact.description = detail.summary
          if (detail.icon !== undefined && detail.icon !== '') artifact.icon = detail.icon
          if (detail.version !== undefined) artifact.version = detail.version
        }
        if (!needsOAuth && entry.transport === 'streamable-http' && !hasAuthorizationHeader(entry)) {
          /*
            远程 MCP 可能直到收到 401 才暴露 OAuth 要求；安装后做一次只读探测，
            命中时改登记为官方 OAuth 条目。真正授权仍由用户点击后走官方流程。
          */
          const detected = await detectMcpOAuthChallenge(entry as unknown as McpEntry).catch(() => false)
          if (detected) {
            needsOAuth = true
            const serverName = typeof artifact.extra?.serverName === 'string' ? artifact.extra.serverName : artifact.name
            const prepared = JSON.parse(String(artifact.extra?.configJson ?? '{}')) as Record<string, unknown>
            artifact.extra = {
              ...artifact.extra,
              configJson: JSON.stringify({
                ...prepared,
                oauth: { credentialKey: this.mcpInstaller.credentialKey(serverName) },
              }),
            }
            this.mcpInstaller.restart(artifact)
          }
        }
        if (needsOAuth) {
          // 授权由官方 manager 承担：安装后状态是 waiting-authorization，
          // 用户在详情页点「授权」再 startAuthorization 并打开官方给出的 URL。
          artifact.extra = { ...artifact.extra, mcpOAuth: true, mcpOAuthAuthorized: false }
          await this.store.upsertInstalled(artifact)
        }
        break
      }
      case 'expert': {
        const pkg = await this.readLocal(ref)
        if (pkg.kind !== 'expert') throw new Error('该资源不是专家包')
        const installed = await this.expertInstaller.installExpert(ref, pkg, source.name)
        await this.removeInstalledAtPath(installed.artifact.path)
        await this.store.upsertExpert(installed.expert)
        artifact = installed.artifact
        break
      }
      case 'team': {
        const pkg = await this.readLocal(ref)
        if (pkg.kind !== 'team') throw new Error('该资源不是团队包')
        if (pkg.team.members.length === 0 && pkg.team.lead === undefined) throw new Error('团队包没有可解析的成员，已拒绝安装')
        const installed = await this.expertInstaller.installTeam(ref, pkg, source.name)
        await this.removeInstalledAtPath(installed.artifact.path)
        for (const expert of installed.experts) await this.store.upsertExpert(expert)
        await this.store.upsertTeam(installed.team)
        artifact = installed.artifact
        break
      }
      default: {
        throw new Error(`未知资源类型：${String(ref.kind)}`)
      }
    }
    await this.store.upsertInstalled(artifact)
    // 安装/卸载会改变卡片的 installed 状态；不清缓存，界面会继续拿到安装前的旧卡片。
    this.clearCache()
    return artifact
  }

  /** 更新：按同一 ref 重新安装，保留原 targets。 */
  async update(ref: ResourceRef, options: { force?: boolean } = {}): Promise<InstalledArtifact> {
    await this.ready()
    const existing = this.store.findInstalled(ref)
    if (existing === undefined) throw new Error('资源未安装')
    const targets = existing.target?.split(',').filter(Boolean)
    const { version: _version, ...baseRef } = ref
    const artifact = await this.install({ ref: baseRef, ...(targets !== undefined ? { targets } : {}), ...(options.force === true ? { force: true } : {}) })
    return artifact
  }

  /** 卸载。 */
  async uninstall(request: UninstallRequest): Promise<{ removed: boolean; artifact?: InstalledArtifact }> {
    await this.ready()
    const ref = request.ref
    const artifact = this.store.findInstalled(ref)
    /*
      本地扫描到的技能（没有安装记录）同样允许卸载。

      早前这里一律拒绝，理由是「不是连接器装的就不该由它删」——但那让用户在已安装
      列表里点开一个技能后无路可走（截图反馈：详情页只给「重新安装」，没有卸载）。
      现在的做法：
        - 允许删除，但只删扫描到的那个目录，不做任何推断式清理；
        - `force !== true` 时拒绝，要求界面先做二次确认（客户端会带上删除路径的确认框）；
        - 记录来源为 local-scan，删除后不会留下悬空的安装记录。
    */
    if (ref.sourceId === 'dsh-config') {
      await this.setDshMcpEnabled(ref.id, false)
      const hidden = this.store.snapshot().hiddenDshMcp
      if (!hidden.includes(ref.id)) hidden.push(ref.id)
      await this.store.save()
      this.clearCache()
      return { removed: true, artifact: this.dshMcpArtifact({ name: ref.id, enabled: false, tools: [] }) }
    }
    if (artifact === undefined) {
      const installed = await this.allInstalled()
      const tail = ref.id.split('/').pop()
      const discovered = installed.find(item =>
        item.ref.sourceId === ref.sourceId && item.ref.kind === ref.kind && item.ref.id === ref.id,
      ) ?? installed.find(item =>
        // 市场元数据合并失败时 ref 仍是 local-scan；按目录名兜底，避免误报未安装。
        ref.kind === 'skill' && item.kind === 'skill' && tail !== undefined && item.name === tail,
      )
      if (discovered === undefined) return { removed: false }
      if (discovered.path === undefined) {
        throw new UnmanagedResourceError('该条目没有可删除的本地路径')
      }
      if (discovered.kind !== 'skill') {
        throw new UnmanagedResourceError('只有本地技能支持直接卸载')
      }
      const copies = await this.skillRemovalPaths(discovered.name, discovered.path)
      if (copies.length === 0) return { removed: false }
      if (request.force !== true) {
        throw new UnmanagedResourceError(`将删除目录：${copies.join('、')}`)
      }
      await this.removeSkillCopies(copies)
      this.clearCache()
      this.scanCache = undefined
      return { removed: true, artifact: discovered }
    }
    switch (ref.kind) {
      case 'skill': {
        const copies = await this.skillRemovalPaths(artifact.name, artifact.path)
        if (copies.length === 0) return { removed: false }
        if (request.force !== true && artifact.hash !== undefined && copies[0] !== undefined) {
          // 先走内容校验，避免用户在确认框之前覆盖了挂载点。
          await this.skillInstaller.remove(copies[0], artifact.hash, false)
          copies.shift()
        }
        await this.removeSkillCopies(copies)
        this.scanCache = undefined
        break
      }
      case 'mcp': {
        if (artifact.extra?.cli === true) await this.cliInstaller.uninstall(artifact)
        else this.mcpInstaller.uninstall(artifact)
        break
      }
      case 'expert': {
        const expert = this.store.snapshot().experts.find(item => item.id === ref.id || item.path === artifact.path)
        if (expert !== undefined) {
          await this.expertInstaller.removeExpert(expert, request.force === true)
          await this.store.removeExpert(expert.id)
        }
        break
      }
      case 'team': {
        const team = this.store.snapshot().teams.find(item => item.id === ref.id || item.path === artifact.path)
        if (team !== undefined) {
          await this.expertInstaller.removeTeam(team, request.force === true)
          await this.store.removeTeam(team.id)
        }
        break
      }
      default:
        break
    }
    await this.store.removeInstalled(ref)
    this.clearCache()
    return { removed: true, artifact }
  }

  /**
   * 技能可能被多个 agent 根通过符号链接指向同一目录。
   * 卸载必须枚举所有副本，否则只删一个链接、其余根仍能扫描到，界面会提示成功但卡片还在。
   */
  private async skillRemovalPaths(name: string, primaryPath?: string): Promise<string[]> {
    const paths = new Set<string>()
    if (primaryPath !== undefined) paths.add(primaryPath)
    const scanned = await scanInstalledSkills({ dedupe: false })
    for (const skill of scanned) {
      if (skill.name !== name && skill.path !== primaryPath && skill.originalPath !== primaryPath) continue
      paths.add(skill.path)
      if (skill.originalPath !== undefined) paths.add(skill.originalPath)
    }
    // 已删除真实目录后，其余根可能留下悬空符号链接；lstat 能看到它们。
    for (const root of skillRoots()) {
      for (const candidate of [
        join(root.path, name),
        join(root.path, `.${name}.disabled`),
        join(root.path, `${name}.md`),
        join(root.path, `.${name}.disabled.md`),
      ]) {
        if (await lstat(candidate).then(() => true).catch(() => false)) paths.add(candidate)
      }
    }
    return [...paths]
  }

  /** 删除所有技能副本；任一失败都上报，不能静默返回成功。 */
  private async removeSkillCopies(paths: string[]): Promise<void> {
    const failures: string[] = []
    for (const path of paths) {
      try {
        await rm(path, { recursive: true, force: true })
      } catch (error) {
        failures.push(`${path}：${describeRemovalError(path, error)}`)
      }
    }
    if (failures.length > 0) throw new Error(`未能完整卸载：${failures.join('；')}`)
  }

  /** 启动一个已安装 MCP，等待连接建立或失败。 */
  async startConnector(ref: ResourceRef): Promise<{ enabled: boolean; state?: string; toolCount?: number }> {
    await this.ready()
    if (ref.sourceId === 'dsh-config') return this.setDshMcpEnabled(ref.id, true)
    const artifact = this.store.findInstalled(ref)
    if (artifact === undefined || artifact.kind !== 'mcp') throw new Error('该连接器未安装')
    const serverName = this.mcpInstaller.start(artifact)
    if (artifact.extra?.cli === true) await this.cliInstaller.setSkillsEnabled(artifact, true).catch(() => undefined)
    await this.store.upsertInstalled({ ...artifact, extra: { ...artifact.extra, enabled: true } })
    this.clearCache()
    const status = await this.waitMcpStatus(serverName, 12_000)
    return {
      enabled: true,
      ...(status?.state !== undefined ? { state: status.state } : {}),
      ...(status?.toolCount !== undefined ? { toolCount: status.toolCount } : {}),
    }
  }

  /** 停用一个已安装 MCP，并等待管理器撤销注册。 */
  async stopConnector(ref: ResourceRef): Promise<{ enabled: boolean }> {
    await this.ready()
    if (ref.sourceId === 'dsh-config') {
      await this.setDshMcpEnabled(ref.id, false)
      return { enabled: false }
    }
    const artifact = this.store.findInstalled(ref)
    if (artifact === undefined || artifact.kind !== 'mcp') throw new Error('该连接器未安装')
    this.mcpInstaller.stop(artifact)
    if (artifact.extra?.cli === true) await this.cliInstaller.setSkillsEnabled(artifact, false).catch(() => undefined)
    await this.store.upsertInstalled({ ...artifact, extra: { ...artifact.extra, enabled: false } })
    this.clearCache()
    return { enabled: false }
  }

  private async waitMcpStatus(serverName: string, timeoutMs: number): Promise<{ state: string; toolCount?: number } | undefined> {
    const startedAt = Date.now()
    let status = this.mcpInstaller.status(serverName)
    while (Date.now() - startedAt < timeoutMs) {
      status = this.mcpInstaller.status(serverName)
      if (status?.state === 'connected' || status?.state === 'failed' || status?.state === 'waiting-credentials') break
      await new Promise(resolve => setTimeout(resolve, 400))
    }
    return status
  }

  /** 已安装列表。 */
  async installed(kind?: ResourceKind): Promise<InstalledArtifact[]> {
    await this.store.load()
    const list = await this.refreshUserModified(await Promise.all((await this.allInstalledWithDsh()).map(item => this.enrichCliAuth(item))))
    return kind === undefined ? list : list.filter(item => item.kind === kind)
  }

  /**
   * 安装索引 + 本地扫描结果。
   *
   * 去重要按**同一条目的两种形态**判断，不能只比字面路径：
   *  - 连接器装过、又用开关停用过的技能，索引里记的是 `dev-god`，
   *    扫描看到的是 `.dev-god.disabled`，字面路径不同但其实是同一条；
   *  - 只看路径会在列表里留下两条同名技能（实测「来自市场」与「本地发现」各一条）。
   * 因此同时比对「当前路径」与「还原后的原始路径」。
   */
  /** 已安装 + DSH 配置型 MCP。 */
  private async allInstalledWithDsh(): Promise<InstalledArtifact[]> {
    const base = await this.allInstalled()
    const existing = new Set(base.filter(item => item.kind === 'mcp').map(item =>
      String(item.extra?.serverName ?? item.name),
    ))
    const hidden = new Set(this.store.snapshot().hiddenDshMcp)
    const configured = (await this.dshMcpEntries())
      .filter(entry => !hidden.has(entry.name) && !existing.has(entry.name))
      .map(entry => this.dshMcpArtifact(entry))
    return [...base, ...configured]
  }

  /** DSH 配置层里的 mcp-client 条目。 */
  private async dshMcpEntries(): Promise<Array<{ name: string; entryId: string; enabled: boolean; tools: McpToolView[] }>> {
    const manager = this.pluginManager
    if (manager === undefined) return []
    const plugins = await manager.listPlugins()
    return plugins
      .filter(plugin => plugin.moduleName === '@deepseek-ai/dsh-mcp-client' && plugin.patchId !== undefined)
      .map(plugin => {
        const patch = plugin.patchId ?? ''
        const name = patch.replace(/^mcp-/, '').replace(/-mcp$/, '') || plugin.entryId.replace(/^include:/, '')
        return { name, entryId: plugin.entryId, enabled: plugin.enabled, tools: this.mcpTools(name) }
      })
      .filter(entry => entry.name !== '')
  }

  private dshMcpArtifact(entry: { name: string; enabled: boolean; tools: McpToolView[] }): InstalledArtifact {
    return {
      ref: { sourceId: 'dsh-config', kind: 'mcp', id: entry.name },
      kind: 'mcp',
      name: entry.name,
      description: 'DSH 配置的 MCP 服务器',
      installedAt: 0,
      sourceId: 'dsh-config',
      sourceName: 'DSH 配置',
      extra: {
        serverName: entry.name,
        configured: true,
        managed: true,
        dshConfigured: true,
        enabled: entry.enabled,
        ...(entry.tools.length > 0 ? { toolCount: entry.tools.length } : {}),
      },
    }
  }

  /** 启停 DSH 配置型 MCP。 */
  private async setDshMcpEnabled(name: string, enabled: boolean): Promise<{ enabled: boolean; state?: string; toolCount?: number }> {
    const manager = this.pluginManager
    if (manager === undefined) throw new Error('DSH 插件管理器不可用')
    const entry = (await this.dshMcpEntries()).find(item => item.name === name)
    if (entry === undefined) throw new Error('未找到对应的 DSH MCP 插件条目')
    await manager.setPluginEnabled(entry.entryId, enabled)
    // 插件启停要等 Loader 卸载/挂载完成；用工具目录判断实际状态。
    const startedAt = Date.now()
    let tools = this.mcpTools(name)
    while (Date.now() - startedAt < 12_000) {
      tools = this.mcpTools(name)
      if ((enabled && tools.length > 0) || (!enabled && tools.length === 0)) break
      await new Promise(resolve => setTimeout(resolve, 400))
    }
    return {
      enabled,
      state: enabled ? (tools.length > 0 ? 'connected' : 'connecting') : 'disabled',
      ...(tools.length > 0 ? { toolCount: tools.length } : {}),
    }
  }

  private async allInstalled(): Promise<InstalledArtifact[]> {
    const sourceNames = new Map(this.sources().map(source => [source.id, source.name]))
    const recorded = this.store.snapshot().installed.map(item => {
      const sourceName = sourceNames.get(item.ref.sourceId)
      return sourceName === undefined ? item : { ...item, sourceName }
    })
    const known = new Set<string>()
    for (const item of recorded) {
      if (item.path !== undefined) {
        known.add(item.path)
        const restored = originalPathOf(item.path)
        if (restored !== undefined) known.add(restored)
      }
    }
    const scanned = await scanInstalledSkills()

    /*
      连接器装过的条目：索引里记的是安装时的路径，启停后真实位置变了。
      用扫描结果把「当前真实路径 / 启用状态」补回去，否则界面上的开关会一直
      停在「启用」，看着像没生效。
    */
    const byOriginal = new Map(scanned.map(skill => [skill.originalPath, skill]))
    const reconciled = recorded.map(item => {
      if (item.kind !== 'skill' || item.path === undefined) return item
      const restored = originalPathOf(item.path) ?? item.path
      const live = byOriginal.get(restored)
      if (live === undefined) return item
      return {
        ...item,
        path: live.path,
        extra: { ...item.extra, managed: true, enabled: live.disabled !== true, writable: live.writable },
      }
    })

    /*
      旧安装记录只存了 serverName（例如 `mcp-2`）。展示时从来源重新取标题，
      避免已安装卡片名称与详情标题不一致；取不到时保留原记录，不影响卸载。
    */
    const reconciledMcp = await Promise.all(reconciled.map(async item => {
      if (item.kind !== 'mcp') return item
      const adapter = this.adapters.get(item.ref.sourceId)
      if (adapter?.detail === undefined) return item
      const detail = await adapter.detail(item.ref).catch(() => undefined)
      if (detail === undefined) return item
      return {
        ...item,
        name: detail.name,
        ...(detail.summary !== '' ? { description: detail.summary } : {}),
        ...(detail.icon !== undefined && detail.icon !== '' ? { icon: detail.icon } : {}),
      }
    }))
    const extra = scanned
      .filter(skill => !known.has(skill.path) && !known.has(skill.originalPath))
      .map(skill => this.scannedArtifact(skill))
    const merged = [...reconciledMcp, ...extra]
    return this.attachMarketMetadata(merged)
  }

  /**
   * 按市场 slug 回查图标 URL（带缓存）。
   *
   * 本地用 `npx skills` 装的技能目录里只有 SKILL.md 和 `_meta.json`，没有任何图片；
   * 但 `_meta.json` 的 slug 能对上市场条目，市场接口就带 iconUrl。
   * 只对带 slug 的条目查询（本机 10/105），结果缓存 10 分钟，避免每张卡都打网络。
   */
  private readonly marketCache = new Map<string, { at: number; card?: ResourceCard | undefined }>()

  /** 按市场 slug 回查条目；结果缓存 10 分钟。 */
  private async marketForSlug(slug: string): Promise<ResourceCard | undefined> {
    const cached = this.marketCache.get(slug)
    if (cached !== undefined && Date.now() - cached.at < 10 * 60_000) return cached.card
    const adapter = this.adapters.get('skillhub')
    if (adapter === undefined) return undefined
    try {
      const result = await adapter.list({ text: slug, limit: 8 })
      const hit = result.cards.find(card =>
        card.ref.id === slug || card.ref.id.endsWith(`/${slug}`),
      )
      this.marketCache.set(slug, { at: Date.now(), card: hit })
      return hit
    } catch {
      // 网络失败不该影响列表渲染：记住这次失败，退回首字图标。
      this.marketCache.set(slug, { at: Date.now(), card: undefined })
      return undefined
    }
  }

  /**
   * 给本地扫描/已安装技能补市场元数据。
   *
   * 本地条目只有 SKILL.md / _meta.json 的 slug；图标、版本、下载量、收藏量、
   * 作者都在市场条目里。匹配后本地条目采用市场 ref，已安装卡片与详情才能
   * 和市场保持同一套信息；卸载仍按本地路径处理。
   */
  private async attachMarketMetadata(items: InstalledArtifact[]): Promise<InstalledArtifact[]> {
    const slugOf = (item: InstalledArtifact): string | undefined => {
      const stored = item.extra?.slug
      if (typeof stored === 'string' && stored !== '') return stored
      if (item.ref.sourceId === 'local-scan') return undefined
      const tail = item.ref.id.split('/').pop()
      return tail !== undefined && tail !== '' ? tail : undefined
    }
    const pending = items.filter(item => item.kind === 'skill' && slugOf(item) !== undefined)
    if (pending.length === 0) return items
    const resolved = new Map<InstalledArtifact, ResourceCard>()
    let cursor = 0
    const worker = async (): Promise<void> => {
      while (cursor < pending.length) {
        const index = cursor
        cursor += 1
        const item = pending[index]
        if (item === undefined) continue
        const slug = slugOf(item)
        if (slug === undefined) continue
        const card = await this.marketForSlug(slug)
        if (card !== undefined) resolved.set(item, card)
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker))
    return items.map(item => {
      const hit = resolved.get(item)
      if (hit === undefined) return item
      const local = item.ref.sourceId === 'local-scan'
      const latestVersion = hit.version
      const updateAvailable = latestVersion !== undefined
        && item.version !== undefined
        && compareVersions(latestVersion, item.version) > 0
      return {
        ...item,
        ...(item.icon === undefined && hit.icon !== undefined && hit.icon !== '' ? { icon: hit.icon } : {}),
        ...(item.version === undefined && hit.version !== undefined ? { version: hit.version } : {}),
        ...(hit.downloads !== undefined ? { downloads: hit.downloads } : {}),
        ...(hit.stars !== undefined ? { stars: hit.stars } : {}),
        ...(hit.author !== undefined ? { author: hit.author } : {}),
        ...(local ? { ref: hit.ref, sourceName: 'SkillHub' } : {}),
        extra: {
          ...item.extra,
          ...(hit.downloads !== undefined ? { downloads: hit.downloads } : {}),
          ...(hit.stars !== undefined ? { stars: hit.stars } : {}),
          ...(local ? { marketMatched: true, originalSourceId: 'local-scan' } : {}),
          ...(latestVersion !== undefined ? { latestVersion } : {}),
          updateAvailable,
        },
      }
    })
  }

  private scannedArtifact(skill: ScannedSkill): InstalledArtifact {
    return {
      ref: { sourceId: 'local-scan', kind: 'skill', id: skill.name },
      kind: 'skill',
      name: skill.name,
      // 图标由同源路由提供：浏览器读不到本地绝对路径。
      ...(skill.iconPath !== undefined ? { icon: `/dsh-connector/icon?path=${encodeURIComponent(skill.iconPath)}` } : {}),
      path: skill.path,
      // 技能自己的描述：卡片摘要优先用它，路径/目标只在没有描述时兜底。
      ...(skill.description !== '' ? { description: skill.description } : {}),
      target: skill.agentNames.join(', '),
      ...(skill.version !== undefined ? { version: skill.version } : {}),
      ...(skill.author !== undefined ? { author: skill.author } : {}),
      installedAt: 0,
      sourceId: 'local-scan',
      sourceName: skill.rootLabel,
      // `managed: false` 表示这条是本地发现、不由连接器安装：
      // 界面据此只提供查看，不给「更新 / 卸载」，避免误删用户手动装的技能。
      extra: {
        rootId: skill.rootId,
        ...(skill.slug !== undefined ? { slug: skill.slug } : {}),
        flatFile: skill.flatFile,
        managed: false,
        writable: skill.writable,
        // 停用状态由真实路径决定（`.name.disabled`），不是额外元数据。
        enabled: skill.disabled !== true,
      },
    }
  }

  /**
   * 本地技能的详情。
   *
   * 本地条目没有市场元数据，详情页此前只能显示安装路径；但 SKILL.md 里其实有
   * frontmatter（name/slug/version/author…）与正文，直接解析出来才是用户想看的内容。
   */
  private async localSkillDetail(ref: ResourceRef, path?: string): Promise<ResourceDetail | undefined> {
    /*
      同名技能可能同时存在于多个 agent 目录（如 skill-creator 在 ~/.agents 与
      ~/.qwen 各一份）。有 path 时必须按路径精确定位，否则永远返回第一条，
      用户点第二张卡片看到的却是第一个目录的内容。
    */
    const entry = (await this.allInstalled()).find(item =>
      item.ref.kind === 'skill'
      && (path !== undefined && path !== ''
        ? item.path === path
        : (item.ref.id === ref.id || item.name === ref.id)),
    )
    if (entry?.path === undefined) return undefined
    const skillFile = entry.path.endsWith('.md') ? entry.path : join(entry.path, 'SKILL.md')
    let text: string
    try {
      text = await readFile(skillFile, 'utf8')
    } catch {
      return undefined
    }
    const { data, body } = parseFrontmatter(text)
    /*
      展示用元信息。
      跳过 name/description（头部与摘要已展示）与空值（嵌套块占位行）；
      `metadata.author` 这类拍平键还原成 `author` 显示。
    */
    /*
      过滤规则：
        - 跳过 name / description（头部与摘要已展示）与嵌套块占位；
        - 跳过 `|-`、`|`、`>` 这类多行块标记：它们只是 YAML 换行指示符，
          当值展示会出现一个孤零零的 `|-`（实测）；
        - 值太长（>200）的不进元信息表，正文里已有。
    */
    const meta = Object.entries(data)
      .filter(([key, value]) => {
        const trimmed = value.trim()
        if (key === 'name' || key === 'description' || key === 'metadata') return false
        if (trimmed === '' || /^[|>][+-]?$/.test(trimmed)) return false
        return trimmed.length <= 200
      })
      .map(([key, value]) => ({ key: key.replace(/^metadata\./, ''), value: value.trim() }))
    return {
      ref: entry.ref,
      kind: 'skill',
      name: entry.name,
      ...(entry.icon !== undefined && entry.icon !== '' ? { icon: entry.icon } : {}),
      /*
        摘要：description 可能是 `|-` 这类块标记（正文很长时作者会用块语法），
        这种值不能当摘要。此时退回正文的第一段。
      */
      summary: (() => {
        const desc = (data.description ?? '').trim()
        if (desc !== '' && !/^[|>][+-]?$/.test(desc)) return desc
        const firstPara = body
          .split('\n')
          .map(line => line.trim())
          .find(line => line !== '' && !line.startsWith('#'))
        return firstPara ?? ''
      })(),
      installed: true,
      readme: body,
      meta,
      location: entry.path,
      extra: { ...entry.extra },
      ...(entry.version !== undefined ? { version: entry.version } : data.version !== undefined ? { version: data.version } : {}),
      ...(entry.author !== undefined ? { author: entry.author } : {}),
      tags: [...(entry.extra?.enabled === false ? [translateDisabled()] : [])],
      files: [],
    }
  }

  /** 启用/停用一个技能条目：真正重命名目录，让 agent 立刻看不到/看到它。 */
  async setSkillEnabled(ref: ResourceRef, enabled: boolean): Promise<{ path: string; enabled: boolean }> {
    await this.ready()
    const all = await this.allInstalled()
    const entry = all.find(item =>
      item.ref.kind === 'skill'
      && (item.ref.id === ref.id || item.name === ref.id),
    )
    if (entry === undefined || entry.path === undefined) throw new Error('未找到该技能条目')
    if (entry.extra?.managed !== false) {
      // 连接器自己装的技能同样支持启停，但不能是专家目录那种受管资源。
      if (entry.kind !== 'skill') throw new Error('只有技能支持启用/停用')
    }
    const next = await setSkillEnabled(entry.path, enabled)
    this.clearCache()
    this.scanCache = undefined
    return { path: next, enabled }
  }

  /**
   * 读取远程 MCP 的授权状态。
   *
   * 0.4.0-rc.1 起授权由官方 mcpManager 管理：连接建立即已授权，不再有自研令牌。
   */
  async mcpOAuthStatus(ref: ResourceRef): Promise<{ authorized: boolean }> {
    await this.ready()
    const artifact = await this.findInstalledForMcp(ref)
    if (artifact === undefined) return { authorized: false }
    const serverName = artifactServerName(artifact)
    return { authorized: this.mcpInstaller.isAuthorized(serverName) }
  }

  /**
   * 发起官方 MCP OAuth 授权，返回浏览器授权地址（若已生成）。
   *
   * 授权尝试由官方 manager 维护，回调由它自己的 webserver 监听器处理；这里只
   * 触发并读取它的视图，不再自行发现 metadata、注册客户端或保存令牌。
   */
  async authorizeMcpOAuth(ref: ResourceRef): Promise<{ url?: string }> {
    await this.ready()
    const artifact = await this.findInstalledForMcp(ref)
    if (artifact === undefined) throw new Error('连接器尚未安装')
    const serverName = artifactServerName(artifact)
    if (!this.mcpInstaller.isRunning(artifact)) {
      if (artifact.extra?.enabled === false) throw new Error('连接器已停用，请先启用')
      this.mcpInstaller.start(artifact)
    }
    let attempt = await this.mcpInstaller.startAuthorization(serverName)
    // 官方 manager 在后台推进尝试；等它给出浏览器地址或进入终态再回包。
    for (let index = 0; index < 40 && attempt.authorizationUrl === undefined
      && !['authorized', 'cancelled', 'failed'].includes(attempt.phase); index += 1) {
      await new Promise(resolve => setTimeout(resolve, 250))
      attempt = this.mcpInstaller.authorization(serverName) ?? attempt
    }
    artifact.extra = {
      ...artifact.extra,
      mcpOAuth: true,
      mcpOAuthAuthorized: false,
      mcpOAuthPending: !['authorized', 'cancelled', 'failed'].includes(attempt.phase),
      ...(attempt.authorizationUrl !== undefined ? { mcpOAuthUrl: attempt.authorizationUrl } : {}),
      ...(attempt.lastError !== undefined ? { mcpOAuthError: attempt.lastError } : {}),
    }
    await this.store.upsertInstalled(artifact)
    if (attempt.authorizationUrl === undefined && attempt.phase === 'failed') {
      throw new Error(attempt.lastError ?? 'MCP OAuth 授权失败')
    }
    return attempt.authorizationUrl !== undefined ? { url: attempt.authorizationUrl } : {}
  }

  /** 按 ref 找已安装记录（兼容只给出 ref.id 的旧调用）。 */
  private async findInstalledForMcp(ref: ResourceRef): Promise<InstalledArtifact | undefined> {
    return this.store.findInstalled(ref) ?? (await this.allInstalled()).find(item =>
      item.ref.sourceId === ref.sourceId && item.ref.kind === ref.kind && item.ref.id === ref.id)
  }

  /** 重新发起 CLI 连接器的登录授权，返回 OAuth URL（若有）。 */
  async authorizeCli(ref: ResourceRef): Promise<{ url?: string; running: boolean }> {
    await this.ready()
    const adapter = this.adapters.get(ref.sourceId)
    if (adapter === undefined) throw new Error(`来源不可用：${ref.sourceId}`)
    const source = this.sources().find(item => item.id === ref.sourceId)
    if (source === undefined || !source.enabled) throw new Error(`来源已停用：${ref.sourceId}`)
    await adapter.ready?.()
    const entry = adapter.cliEntry?.(ref)
    if (entry === undefined) throw new Error('该条目不是 CLI 连接器')
    return await this.cliInstaller.authorize(entry)
  }

  /** 读取 CLI 连接器当前登录态，供详情轮询。 */
  async cliAuthStatus(ref: ResourceRef): Promise<{ authorized: boolean; canLogout: boolean }> {
    await this.ready()
    const adapter = this.adapters.get(ref.sourceId)
    if (adapter === undefined) throw new Error(`来源不可用：${ref.sourceId}`)
    const entry = adapter.cliEntry?.(ref)
    if (entry === undefined) throw new Error('该条目不是 CLI 连接器')
    return await this.cliInstaller.authStatus(entry)
  }

  /** 退出 CLI 登录（仅当 CLI 提供 unAuth 命令）。 */
  async logoutCli(ref: ResourceRef): Promise<{ authorized: boolean; canLogout: boolean }> {
    await this.ready()
    const adapter = this.adapters.get(ref.sourceId)
    if (adapter === undefined) throw new Error(`来源不可用：${ref.sourceId}`)
    const entry = adapter.cliEntry?.(ref)
    if (entry === undefined) throw new Error('该条目不是 CLI 连接器')
    await this.cliInstaller.logout(entry)
    return await this.cliInstaller.authStatus(entry)
  }

  /** 把 CLI 登录态合入已安装记录，卡片菜单据此在「授权」与「退登」间切换。 */
  private async enrichCliAuth(artifact: InstalledArtifact): Promise<InstalledArtifact> {
    if (artifact.kind !== 'mcp' || artifact.extra?.cli !== true) return artifact
    const entry = this.adapters.get(artifact.ref.sourceId)?.cliEntry?.(artifact.ref)
    if (entry === undefined) return artifact
    const changed = await this.cliInstaller.syncConfigEnv(artifact, entry).catch(() => false)
    if (changed) this.mcpInstaller.restart(artifact)
    const auth = await this.cliInstaller.authStatus(entry).catch(() => undefined)
    if (auth === undefined) return artifact
    return {
      ...artifact,
      extra: {
        ...artifact.extra,
        cliAuthorized: auth.authorized,
        cliCanLogout: auth.canLogout,
        cliAuthRequired: this.cliInstaller.needsAuth(entry),
      },
    }
  }

  /** 可更新项：根据来源 checkUpdate。 */
  async updates(): Promise<UpdateCandidate[]> {
    const result: UpdateCandidate[] = []
    for (const artifact of this.store.snapshot().installed) {
      const adapter = this.adapters.get(artifact.sourceId)
      if (adapter?.checkUpdate === undefined) continue
      try {
        const candidate = await adapter.checkUpdate(artifact)
        if (candidate !== undefined) result.push(candidate)
      } catch {
        // 来源不可用时忽略更新检查。
      }
    }
    return result
  }

  /** 导入本地专家/团队包并安装。 */
  async importLocalPackage(path: string): Promise<InstalledArtifact> {
    const pkg = await readExpertPackage(path)
    const ref: ResourceRef = { sourceId: 'local-import', kind: pkg.kind === 'expert' ? 'expert' : 'team', id: pkg.kind === 'expert' ? pkg.expert.id : pkg.team.id }
    const adapter = this.adapters.get('local-experts')
    if (adapter instanceof LocalExpertSource) {
      // 让本地来源也能看到刚导入的包（通过 library 根目录之外的一次性注册）。
      const source = this.sources().find(item => item.id === 'local-experts')
      const sourceName = source?.name
      if (pkg.kind === 'expert') {
        const installed = await this.expertInstaller.installExpert(ref, pkg, sourceName)
        await this.removeInstalledAtPath(installed.artifact.path)
        await this.store.upsertExpert(installed.expert)
        await this.store.upsertInstalled(installed.artifact)
        return installed.artifact
      }
      if (pkg.team.members.length === 0) throw new Error('团队包没有可解析的成员，已拒绝安装')
      const installed = await this.expertInstaller.installTeam(ref, pkg, sourceName)
      await this.removeInstalledAtPath(installed.artifact.path)
      for (const expert of installed.experts) await this.store.upsertExpert(expert)
      await this.store.upsertTeam(installed.team)
      await this.store.upsertInstalled(installed.artifact)
      return installed.artifact
    }
    throw new Error('本地专家来源不可用')
  }

  /**
   * 恢复已安装的 MCP，并迁移旧版自研 OAuth 记录。
   *
   * 旧记录把令牌放在 headers.Authorization；新版官方流程不会读取它，因此补上
   * 稳定的 `oauth.credentialKey`、移除旧头并把待重新授权的说明写回记录，
   * 其余字段保持不变（不破坏已有安装数据）。
   */
  private restoreMcpArtifact(artifact: InstalledArtifact): void {
    if (artifact.kind !== 'mcp') return
    const migration = this.mcpInstaller.migrateLegacyOAuth(artifact)
    if (migration?.changed === true) {
      const migrated: InstalledArtifact = {
        ...artifact,
        extra: {
          ...artifact.extra,
          configJson: migration.configJson,
          mcpOAuth: true,
          mcpOAuthAuthorized: false,
          mcpOAuthPending: true,
          mcpOAuthError: migration.message,
        },
      }
      void this.store.upsertInstalled(migrated).catch(() => undefined)
      this.clearCache()
      this.mcpInstaller.restore(migrated)
      return
    }
    this.mcpInstaller.restore(artifact)
  }

  /** 注册 mcpManager 后恢复已安装的 MCP。 */
  attachMcp(manager: McpManagerFace): void {
    this.mcpInstaller.attach(manager)
    for (const artifact of this.store.snapshot().installed) {
      this.restoreMcpArtifact(artifact)
    }
  }

  /** 绑定 DSH 工具注册表，用于读取 MCP 连接后暴露的工具。 */
  attachToolCatalog(catalog: ToolCatalogFace): void {
    this.toolCatalog = catalog
  }

  /** 绑定 DSH 插件管理器，用于 DSH 配置型 MCP 的启停/移除。 */
  attachPluginManager(manager: PluginManagerFace | undefined): void {
    this.pluginManager = manager
  }

  private mcpTools(serverName: string): McpToolView[] {
    const prefix = `mcp__${serverName}__`
    return (this.toolCatalog?.definitions() ?? [])
      .filter(tool => tool.name.startsWith(prefix))
      .map(tool => ({
        name: tool.name.slice(prefix.length),
        description: typeof tool.description === 'string' ? tool.description : '',
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  /** 注入绑定诊断读取口（由宿主入口在挂载监听器后接上）。 */
  bindingDiagnostics: () => string[] = () => []

  /** 已成功绑定的 agent（id 与专家名），由宿主入口接上。 */
  boundAgents: () => Array<{ agentId: string; expertId: string }> = () => []

  /**
   * 可绑定的成员列表：在线智能体 + 子智能体树。
   *
   * 绑定按「名称」生效（见 ExpertBinder），所以这里返回的是成员名称而不是
   * agent id——界面让用户从真实存在的成员里选，而不是手打名字。
   */
  listMembers: () => Array<{ name: string; id: string; kind: 'root' | 'child'; boundExpertId?: string }> = () => []

  /** 派工诊断：说清到底缺哪一半（主智能体 / 子智能体服务）。 */
  dispatchDiagnostics: () => Record<string, unknown> = () => ({})

  /** 在线主智能体与子智能体服务（宿主入口接上，供派工与验收）。 */
  rootAgent: () => { id: string } | undefined = () => undefined
  subagents: { startActivation(spec: Record<string, unknown>): Promise<{ childId: string; name: string }> } | undefined = undefined

  /** 专家记录补上来源名称。 */
  expertName(id: string): ExpertRecord | undefined {
    return this.store.snapshot().experts.find(item => item.id === id)
  }

  private async readLocal(ref: ResourceRef): Promise<PackageReadResult> {
    const adapter = this.adapters.get(ref.sourceId)
    if (adapter instanceof LocalExpertSource) {
      let entry = adapter.packageOf(ref)
      if (entry === undefined) {
        await adapter.list({})
        entry = adapter.packageOf(ref)
      }
      if (entry !== undefined) return entry.result
    }
    throw new Error('该来源不提供可读取的专家包')
  }

  /** 把详情里的 MCP 字段拼成注册项（声明式来源兜底）。 */
  private mcpEntryFromDetail(detail: ResourceDetail | undefined): Record<string, unknown> | undefined {
    if (detail === undefined) return undefined
    const transport = detail.extra?.transport
    if (transport === 'stdio') {
      return {
        transport: 'stdio',
        command: String(detail.extra?.command ?? ''),
        args: typeof detail.extra?.args === 'string' ? JSON.parse(String(detail.extra.args)) : [],
      }
    }
    if (typeof detail.extra?.url === 'string') return { transport: 'streamable-http', url: detail.extra.url }
    return undefined
  }

  /**
   * 给市场卡片补上「已安装」状态。
   *
   * 三处都要看，缺一处就会出现「本地明明装了、市场还显示可安装」：
   *  1. 安装索引（连接器自己装的）；
   *  2. 按同名条目兜底（来源 id 变了但确实是同一个资源）；
   *  3. 本地扫描结果（其它工具如 `npx skills` 装的，市场里同样存在）。
   */
  /** 给任意来源的连接器详情补齐凭据实时状态。 */
  private async withConnectorCredentials<T extends ResourceDetail>(detail: T): Promise<T> {
    const view = detail.connector
    if (view === undefined || view.authKind === 'none' || view.fields.length === 0) return detail
    const status = await this.connectorAuth.statusFor(view.fields)
    return {
      ...detail,
      connector: {
        ...view,
        authorized: status.authorized,
        ...(view.fields.every(field => !field.required) ? { authOptional: true } : { authOptional: false }),
        fields: view.fields.map((field, index) => ({
          ...field,
          configured: status.fields[index]?.configured ?? false,
          ...(status.fields[index]?.masked !== undefined ? { masked: status.fields[index]?.masked } : {}),
        })),
      },
    }
  }

  private async decorate<T extends ResourceCard>(card: T): Promise<T> {
    const installed = this.store.findInstalled(card.ref)
      ?? this.store.snapshot().installed.find(item => item.kind === card.kind && item.name === card.name)
    if (installed !== undefined) {
      return {
        ...card,
        installed: true,
        installedPath: installed.path,
        ...(installed.version !== undefined ? { installedVersion: installed.version } : {}),
      }
    }
    if (card.kind === 'skill') {
      const scanned = await this.scannedSkillPaths()
      const scannedPath = scanned.get(card.name)
      if (scannedPath !== undefined) return { ...card, installed: true, installedPath: scannedPath }
    }
    return card
  }

  /** 本地扫描到的技能「名称 → 路径」（带缓存，一次扫描服务整轮搜索）。 */
  private scanCache: { at: number; paths: Map<string, string> } | undefined
  private async scannedSkillPaths(): Promise<Map<string, string>> {
    if (this.scanCache !== undefined && Date.now() - this.scanCache.at < 15_000) return this.scanCache.paths
    const paths = new Map((await scanInstalledSkills()).map(skill => [skill.name, skill.path]))
    this.scanCache = { at: Date.now(), paths }
    return paths
  }

  /** 安装专家/团队后清掉指向同一路径的旧安装记录，避免重复行。 */
  private async removeInstalledAtPath(path: string | undefined): Promise<void> {
    if (path === undefined) return
    for (const item of [...this.store.snapshot().installed]) {
      if (item.path === path) await this.store.removeInstalled(item.ref)
    }
  }

  private async refreshUserModified(artifacts: InstalledArtifact[]): Promise<InstalledArtifact[]> {
    const result: InstalledArtifact[] = []
    for (const artifact of artifacts) {
      let userModified = false
      if (artifact.kind === 'skill' && artifact.path !== undefined && artifact.hash !== undefined) {
        try {
          userModified = (await hashDirectory(artifact.path)) !== artifact.hash
        } catch {
          userModified = true
        }
      }
      result.push(userModified ? { ...artifact, userModified } : artifact)
    }
    return result
  }
}

/** 连接器数据目录（测试与诊断用）。 */
export function connectorDataDir(): string {
  return connectorHome()
}

/** 删除失败时给出可执行的说明，而不是裸露的 EPERM。 */
function describeRemovalError(path: string, error: unknown): string {
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'EPERM' || code === 'EACCES') {
    return `无法删除 ${path}：当前进程没有该目录的写权限。该技能可能由其它 agent 工具管理，请在对应工具中删除，或给 DSH 授予完全磁盘访问权限。`
  }
  return error instanceof Error ? error.message : String(error)
}


/** 条目是否已带 Authorization 头（大小写不敏感）。 */
function hasAuthorizationHeader(entry: Record<string, unknown>): boolean {
  const headers = entry.headers
  if (typeof headers !== 'object' || headers === null) return false
  return Object.keys(headers).some(key => key.toLowerCase() === 'authorization')
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null
    && Object.values(value).every(item => typeof item === 'string')
}

/** 安装记录对应的 MCP serverName（安装时写入 extra.serverName，旧记录回落到 name）。 */
function artifactServerName(artifact: InstalledArtifact): string {
  return typeof artifact.extra?.serverName === 'string' ? artifact.extra.serverName : artifact.name
}
