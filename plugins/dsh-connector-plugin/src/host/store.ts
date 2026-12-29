import { readFile, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  BindingRecord,
  DeclarativeSourceDefinition,
  ExpertRecord,
  InstalledArtifact,
  ResourceRef,
  SourceDescriptor,
  TeamRecord,
} from '../shared/types.ts'
import { connectorHome } from './paths.ts'
import { ConnectorDatabase } from './db/database.ts'

/** 持久化状态版本；字段变化时递增并做迁移。 */
const STATE_VERSION = 1

/** 磁盘上的完整状态。 */
export interface PersistedState {
  version: number
  sourceOverrides: Record<string, { enabled?: boolean; error?: string }>
  declarativeSources: DeclarativeSourceDefinition[]
  installed: InstalledArtifact[]
  experts: ExpertRecord[]
  teams: TeamRecord[]
  bindings: BindingRecord[]
  /** 已从连接器页移除的 DSH 配置型 MCP（底层配置仍由 DSH 管理）。 */
  hiddenDshMcp: string[]
}

function emptyState(): PersistedState {
  return {
    version: STATE_VERSION,
    sourceOverrides: {},
    declarativeSources: [],
    installed: [],
    experts: [],
    teams: [],
    bindings: [],
    hiddenDshMcp: [],
  }
}

/** 旧 JSON / 数据库快照 → 内存状态。 */
function normalizeState(parsed: Partial<PersistedState>): PersistedState {
  return {
    version: typeof parsed.version === 'number' ? parsed.version : STATE_VERSION,
    sourceOverrides: isRecord(parsed.sourceOverrides) ? parsed.sourceOverrides : {},
    declarativeSources: Array.isArray(parsed.declarativeSources) ? parsed.declarativeSources : [],
    installed: Array.isArray(parsed.installed) ? parsed.installed : [],
    experts: Array.isArray(parsed.experts) ? parsed.experts : [],
    teams: Array.isArray(parsed.teams) ? parsed.teams : [],
    bindings: Array.isArray(parsed.bindings) ? parsed.bindings : [],
    hiddenDshMcp: Array.isArray(parsed.hiddenDshMcp) ? parsed.hiddenDshMcp.filter((item): item is string => typeof item === 'string') : [],
  }
}

/** 状态文件路径。 */
export function stateFile(): string {
  return connectorHome('state.json')
}

/** 串行原子写入的连接器状态存储。 */
export class ConnectorStore {
  private state: PersistedState = emptyState()
  private loaded = false
  private queue: Promise<void> = Promise.resolve()

  /** `file` 仅用于迁移旧 state.json；运行期数据全部写入 database。 */
  constructor(
    private readonly file: string = stateFile(),
    private readonly database: ConnectorDatabase = new ConnectorDatabase(join(dirname(file), 'connector.db')),
  ) {}

  /** 读取并归一化状态；优先数据库，首次运行从旧 state.json 迁移。 */
  async load(): Promise<PersistedState> {
    if (this.loaded) return this.state
    await this.database.migrate()
    const snapshot = await this.database.loadSnapshot()
    if (snapshot !== undefined) {
      this.state = normalizeState(snapshot as Partial<PersistedState>)
      this.loaded = true
      return this.state
    }
    try {
      const raw = await readFile(this.file, 'utf8')
      const parsed = JSON.parse(raw) as Partial<PersistedState>
      this.state = normalizeState(parsed)
      // 迁移到数据库后保留旧文件为备份，不再写回。
      await this.database.saveSnapshot(this.state)
      await this.database.syncArtifacts(this.state.installed)
      await this.database.syncConnectors(this.state)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') {
        try {
          await rename(this.file, `${this.file}.broken-${Date.now()}`)
        } catch {
          // 保留原文件，下一次启动仍可诊断。
        }
      }
      this.state = emptyState()
      await this.database.saveSnapshot(this.state)
    }
    this.loaded = true
    return this.state
  }

  /** 当前状态快照（只读语义，调用方不得修改）。 */
  snapshot(): PersistedState {
    return this.state
  }

  /** 串行保存到数据库：快照 + 已安装资源 + 连接器目录表。 */
  async save(): Promise<void> {
    const run = this.queue.then(async () => {
      await this.database.saveSnapshot(this.state)
      await this.database.syncArtifacts(this.state.installed)
      await this.database.syncConnectors(this.state)
    })
    this.queue = run.catch(() => undefined)
    await run
  }

  /** 记录凭据引用（值仍在 DSH 凭据服务）。 */
  async recordCredentialRef(ref: string, connectorId: string, kind: string, label?: string): Promise<void> {
    await this.database.recordCredentialRef(ref, connectorId, kind, label)
  }

  /** 记录 OAuth grant 元数据（token 值仍在 DSH 凭据服务）。 */
  async recordOAuthGrant(ref: string, profileId: string, scopes?: string[], expiresAt?: number): Promise<void> {
    await this.database.recordOAuthGrant(ref, profileId, scopes?.join(' '), expiresAt)
  }

  /** 更新来源启用状态或错误信息。 */
  async setSourceState(sourceId: string, patch: { enabled?: boolean; error?: string }): Promise<void> {
    const current = this.state.sourceOverrides[sourceId] ?? {}
    this.state.sourceOverrides[sourceId] = { ...current, ...patch }
    await this.save()
  }

  /** 注册声明式来源。同名覆盖并保留原启用状态。 */
  async upsertDeclarativeSource(definition: DeclarativeSourceDefinition): Promise<void> {
    const index = this.state.declarativeSources.findIndex(item => item.id === definition.id)
    if (index === -1) this.state.declarativeSources.push(definition)
    else this.state.declarativeSources[index] = definition
    await this.save()
  }

  /** 删除声明式来源。 */
  async removeDeclarativeSource(sourceId: string): Promise<void> {
    this.state.declarativeSources = this.state.declarativeSources.filter(item => item.id !== sourceId)
    await this.save()
  }

  /** 记录安装产物；同 ref 覆盖。 */
  async upsertInstalled(artifact: InstalledArtifact): Promise<void> {
    const index = this.state.installed.findIndex(item => sameRef(item.ref, artifact.ref))
    if (index === -1) this.state.installed.push(artifact)
    else this.state.installed[index] = artifact
    await this.save()
  }

  /** 移除安装记录。 */
  async removeInstalled(ref: ResourceRef): Promise<InstalledArtifact | undefined> {
    const index = this.state.installed.findIndex(item => sameRef(item.ref, ref))
    if (index === -1) return undefined
    const [removed] = this.state.installed.splice(index, 1)
    await this.save()
    return removed
  }

  /** 按 ref 查找安装记录。 */
  findInstalled(ref: ResourceRef): InstalledArtifact | undefined {
    return this.state.installed.find(item => sameRef(item.ref, ref))
  }

  /** 保存专家。 */
  async upsertExpert(expert: ExpertRecord): Promise<void> {
    const index = this.state.experts.findIndex(item => item.id === expert.id)
    if (index === -1) this.state.experts.push(expert)
    else this.state.experts[index] = expert
    await this.save()
  }

  /** 删除专家。 */
  async removeExpert(id: string): Promise<void> {
    this.state.experts = this.state.experts.filter(item => item.id !== id)
    this.state.bindings = this.state.bindings.filter(item => item.expertId !== id)
    await this.save()
  }

  /** 保存团队。 */
  async upsertTeam(team: TeamRecord): Promise<void> {
    const index = this.state.teams.findIndex(item => item.id === team.id)
    if (index === -1) this.state.teams.push(team)
    else this.state.teams[index] = team
    await this.save()
  }

  /** 删除团队。 */
  async removeTeam(id: string): Promise<void> {
    this.state.teams = this.state.teams.filter(item => item.id !== id)
    this.state.bindings = this.state.bindings.filter(item => item.teamId !== id)
    await this.save()
  }

  /** 设绑定；同名覆盖。 */
  async bind(record: BindingRecord): Promise<void> {
    this.state.bindings = this.state.bindings.filter(item => item.targetName !== record.targetName)
    this.state.bindings.push(record)
    await this.save()
  }

  /** 解除绑定。 */
  async unbind(targetName: string): Promise<void> {
    this.state.bindings = this.state.bindings.filter(item => item.targetName !== targetName)
    await this.save()
  }

  /** 查询名称绑定。 */
  bindingFor(targetName: string): BindingRecord | undefined {
    return this.state.bindings.find(item => item.targetName === targetName)
  }

  /** 按 id 查找专家。 */
  expertById(id: string): ExpertRecord | undefined {
    return this.state.experts.find(item => item.id === id)
  }

  /** 按 id 查找团队。 */
  teamById(id: string): TeamRecord | undefined {
    return this.state.teams.find(item => item.id === id)
  }
}

/** 合并来源声明与用户覆盖。 */
export function mergeSource(descriptor: SourceDescriptor, overrides: Record<string, { enabled?: boolean; error?: string }>): SourceDescriptor {
  const override = overrides[descriptor.id]
  if (override === undefined) return descriptor
  return {
    ...descriptor,
    enabled: override.enabled ?? descriptor.enabled,
    ...(override.error !== undefined ? { error: override.error } : {}),
  }
}

function sameRef(a: ResourceRef, b: ResourceRef): boolean {
  return a.sourceId === b.sourceId && a.kind === b.kind && a.id === b.id
}

function isRecord(value: unknown): value is Record<string, { enabled?: boolean; error?: string }> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
