/**
 * 连接器插件的持久化数据库。
 *
 * 选型：
 * - 查询层用 `kysely`：同一套 schema/查询代码通过不同 dialect 生成 SQLite / PostgreSQL SQL，
 *   将来切换数据库只需更换 dialect 与连接配置，不改业务查询；
 * - SQLite 驱动用 Node 24 内置的 `node:sqlite`，避免 better-sqlite3 的原生 ABI 依赖
 *   （Electron 与 Node 的 ABI 不同，原生模块容易装不上）；
 * - 当前默认 SQLite，文件位于 `<DSH_HOME>/connector/connector.db`。
 *
 * 表设计：
 * - state_snapshot：旧 JSON 状态的迁移与整体快照（兼容期）
 * - install_events：安装/更新/卸载事件（技能与连接器统一记录）
 * - artifacts：当前已安装资源（技能、MCP 等）
 * - connector_installs / catalog_sources：连接器安装与来源数据
 * - credential_refs / oauth_grants：凭据与 OAuth 的元数据（密钥值仍在 DSH 凭据服务）
 * - translation_cache：翻译缓存（替代原来的 translations/*.json）
 *
 * @module dsh-connector/host/db/database
 */
import { randomUUID } from 'node:crypto'
import { Kysely, SqliteDialect } from 'kysely'
import { DatabaseSync } from 'node:sqlite'
import { connectorHome } from '../paths.ts'
import type { InstalledArtifact } from '../../shared/types.ts'

/** 旧 JSON 状态的最小结构（仅迁移用）。 */
export interface StateSnapshotLike {
  version?: number
  sourceOverrides?: Record<string, unknown>
  declarativeSources?: unknown[]
  installed?: InstalledArtifact[]
  experts?: unknown[]
  teams?: unknown[]
  bindings?: unknown[]
}

interface Schema {
  state_snapshot: { id: string; json: string; updated_at: number }
  install_events: {
    id: string
    action: string
    resource_kind: string
    resource_id: string
    name: string
    version: string | null
    source_id: string | null
    path: string | null
    server_name: string | null
    created_at: number
  }
  artifacts: {
    ref_key: string
    kind: string
    resource_id: string
    name: string
    version: string | null
    source_id: string
    path: string | null
    target: string | null
    installed_at: number
    extra_json: string | null
  }
  connector_installs: {
    server_name: string
    connector_id: string
    name: string
    source: string
    runtime_mode: string
    auth_kind: string
    version: string | null
    entry_json: string
    installed_at: number
    updated_at: number
  }
  catalog_sources: { id: string; url: string; enabled: number; error: string | null; last_sync_at: number | null }
  credential_refs: { ref: string; connector_id: string; kind: string; label: string | null; updated_at: number }
  oauth_grants: { ref: string; profile_id: string; scopes: string | null; expires_at: number | null; updated_at: number }
  translation_cache: {
    key: string
    provider: string
    target_language: string
    source_length: number
    translated_text: string
    created_at: number
  }
}

/** better-sqlite3 兼容壳：把 node:sqlite 的 StatementSync 包成 Kysely 需要的最小接口。 */
class NodeSqliteDatabase {
  private readonly database: DatabaseSync

  constructor(path: string) {
    this.database = new DatabaseSync(path)
    this.database.exec('PRAGMA journal_mode = WAL')
  }

  prepare(sql: string): {
    reader: boolean
    all(parameters: ReadonlyArray<unknown>): unknown[]
    run(parameters: ReadonlyArray<unknown>): { changes: number | bigint; lastInsertRowid: number | bigint }
    iterate(parameters: ReadonlyArray<unknown>): IterableIterator<unknown>
  } {
    const statement = this.database.prepare(sql)
    const reader = /^\s*(?:select|with|pragma|explain)\b/i.test(sql)
    return {
      reader,
      all: (parameters) => statement.all(...(parameters as never[])) as unknown[],
      run: (parameters) => {
        const result = statement.run(...(parameters as never[]))
        return { changes: result.changes, lastInsertRowid: result.lastInsertRowid }
      },
      iterate: (parameters) => statement.iterate(...(parameters as never[])) as IterableIterator<unknown>,
    }
  }

  close(): void {
    this.database.close()
  }
}

export class ConnectorDatabase {
  readonly db: Kysely<Schema>

  constructor(path: string = connectorHome('connector.db')) {
    this.db = new Kysely<Schema>({
      dialect: new SqliteDialect({ database: () => new NodeSqliteDatabase(path) as never }),
    })
  }

  /** 建表；SQLite / PostgreSQL 都使用同一套 Kysely schema 代码。 */
  async migrate(): Promise<void> {
    await this.db.schema
      .createTable('state_snapshot')
      .ifNotExists()
      .addColumn('id', 'text', column => column.primaryKey())
      .addColumn('json', 'text', column => column.notNull())
      .addColumn('updated_at', 'integer', column => column.notNull())
      .execute()
    await this.db.schema
      .createTable('install_events')
      .ifNotExists()
      .addColumn('id', 'text', column => column.primaryKey())
      .addColumn('action', 'text', column => column.notNull())
      .addColumn('resource_kind', 'text', column => column.notNull())
      .addColumn('resource_id', 'text', column => column.notNull())
      .addColumn('name', 'text', column => column.notNull())
      .addColumn('version', 'text')
      .addColumn('source_id', 'text')
      .addColumn('path', 'text')
      .addColumn('server_name', 'text')
      .addColumn('created_at', 'integer', column => column.notNull())
      .execute()
    await this.db.schema
      .createTable('artifacts')
      .ifNotExists()
      .addColumn('ref_key', 'text', column => column.primaryKey())
      .addColumn('kind', 'text', column => column.notNull())
      .addColumn('resource_id', 'text', column => column.notNull())
      .addColumn('name', 'text', column => column.notNull())
      .addColumn('version', 'text')
      .addColumn('source_id', 'text', column => column.notNull())
      .addColumn('path', 'text')
      .addColumn('target', 'text')
      .addColumn('installed_at', 'integer', column => column.notNull())
      .addColumn('extra_json', 'text')
      .execute()
    await this.db.schema
      .createTable('connector_installs')
      .ifNotExists()
      .addColumn('server_name', 'text', column => column.primaryKey())
      .addColumn('connector_id', 'text', column => column.notNull())
      .addColumn('name', 'text', column => column.notNull())
      .addColumn('source', 'text', column => column.notNull())
      .addColumn('runtime_mode', 'text', column => column.notNull())
      .addColumn('auth_kind', 'text', column => column.notNull())
      .addColumn('version', 'text')
      .addColumn('entry_json', 'text', column => column.notNull())
      .addColumn('installed_at', 'integer', column => column.notNull())
      .addColumn('updated_at', 'integer', column => column.notNull())
      .execute()
    await this.db.schema
      .createTable('catalog_sources')
      .ifNotExists()
      .addColumn('id', 'text', column => column.primaryKey())
      .addColumn('url', 'text', column => column.notNull())
      .addColumn('enabled', 'integer', column => column.notNull())
      .addColumn('error', 'text')
      .addColumn('last_sync_at', 'integer')
      .execute()
    await this.db.schema
      .createTable('credential_refs')
      .ifNotExists()
      .addColumn('ref', 'text', column => column.primaryKey())
      .addColumn('connector_id', 'text', column => column.notNull())
      .addColumn('kind', 'text', column => column.notNull())
      .addColumn('label', 'text')
      .addColumn('updated_at', 'integer', column => column.notNull())
      .execute()
    await this.db.schema
      .createTable('oauth_grants')
      .ifNotExists()
      .addColumn('ref', 'text', column => column.primaryKey())
      .addColumn('profile_id', 'text', column => column.notNull())
      .addColumn('scopes', 'text')
      .addColumn('expires_at', 'integer')
      .addColumn('updated_at', 'integer', column => column.notNull())
      .execute()
    await this.db.schema
      .createTable('translation_cache')
      .ifNotExists()
      .addColumn('key', 'text', column => column.primaryKey())
      .addColumn('provider', 'text', column => column.notNull())
      .addColumn('target_language', 'text', column => column.notNull())
      .addColumn('source_length', 'integer', column => column.notNull())
      .addColumn('translated_text', 'text', column => column.notNull())
      .addColumn('created_at', 'integer', column => column.notNull())
      .execute()
  }

  async loadSnapshot(): Promise<StateSnapshotLike | undefined> {
    const row = await this.db.selectFrom('state_snapshot').selectAll().where('id', '=', 'current').executeTakeFirst()
    if (row === undefined) return undefined
    try {
      return JSON.parse(row.json) as StateSnapshotLike
    } catch {
      return undefined
    }
  }

  async saveSnapshot(state: StateSnapshotLike): Promise<void> {
    const now = Date.now()
    await this.db.insertInto('state_snapshot')
      .values({ id: 'current', json: JSON.stringify(state), updated_at: now })
      .onConflict(oc => oc.column('id').doUpdateSet({ json: JSON.stringify(state), updated_at: now }))
      .execute()
  }

  /** 对比 artifacts 表，写入安装/更新/卸载事件并同步当前记录。 */
  async syncArtifacts(installed: InstalledArtifact[]): Promise<void> {
    const existing = await this.db.selectFrom('artifacts').selectAll().execute()
    const previous = new Map(existing.map(row => [row.ref_key, row]))
    const next = new Map(installed.map(item => [refKeyOf(item), item]))
    const now = Date.now()
    for (const [key, item] of next) {
      const old = previous.get(key)
      if (old === undefined) {
        await this.appendEvent('install', item, now)
      } else if ((old.version ?? '') !== (item.version ?? '')) {
        await this.appendEvent('update', item, now)
      }
    }
    for (const [key, old] of previous) {
      if (!next.has(key)) {
        await this.appendEvent('uninstall', {
          ref: { sourceId: old.source_id, kind: old.kind, id: old.resource_id },
          kind: old.kind,
          name: old.name,
          version: old.version ?? undefined,
        } as InstalledArtifact, now)
      }
    }
    await this.db.deleteFrom('artifacts').execute()
    for (const item of installed) {
      await this.db.insertInto('artifacts').values({
        ref_key: refKeyOf(item),
        kind: item.kind,
        resource_id: item.ref.id,
        name: item.name,
        version: item.version ?? null,
        source_id: item.ref.sourceId,
        path: item.path ?? null,
        target: item.target ?? null,
        installed_at: item.installedAt ?? now,
        extra_json: item.extra !== undefined ? JSON.stringify(item.extra) : null,
      }).execute()
    }
  }

  /** 同步连接器安装与凭据相关表。 */
  async syncConnectors(state: StateSnapshotLike): Promise<void> {
    const now = Date.now()
    const installs = (state.installed ?? []).filter(item => item.kind === 'mcp' && item.extra?.connectorId !== undefined)
    await this.db.deleteFrom('connector_installs').execute()
    for (const item of installs) {
      const connectorId = String(item.extra?.connectorId ?? item.ref.id)
      await this.db.insertInto('connector_installs').values({
        server_name: String(item.extra?.serverName ?? item.name),
        connector_id: connectorId,
        name: item.name,
        source: item.ref.sourceId,
        runtime_mode: String(item.extra?.runtimeMode ?? 'mcp-remote'),
        auth_kind: String(item.extra?.authKind ?? 'none'),
        version: item.version ?? null,
        entry_json: JSON.stringify(item.extra ?? {}),
        installed_at: item.installedAt ?? now,
        updated_at: now,
      }).execute()
    }
  }

  async recordCredentialRef(ref: string, connectorId: string, kind: string, label?: string): Promise<void> {
    const now = Date.now()
    await this.db.insertInto('credential_refs')
      .values({ ref, connector_id: connectorId, kind, label: label ?? null, updated_at: now })
      .onConflict(oc => oc.column('ref').doUpdateSet({ connector_id: connectorId, kind, label: label ?? null, updated_at: now }))
      .execute()
  }

  async recordOAuthGrant(ref: string, profileId: string, scopes: string | undefined, expiresAt: number | undefined): Promise<void> {
    const now = Date.now()
    await this.db.insertInto('oauth_grants')
      .values({ ref, profile_id: profileId, scopes: scopes ?? null, expires_at: expiresAt ?? null, updated_at: now })
      .onConflict(oc => oc.column('ref').doUpdateSet({ profile_id: profileId, scopes: scopes ?? null, expires_at: expiresAt ?? null, updated_at: now }))
      .execute()
  }

  async getTranslation(key: string): Promise<string | undefined> {
    const row = await this.db.selectFrom('translation_cache').select('translated_text').where('key', '=', key).executeTakeFirst()
    return row?.translated_text
  }

  async putTranslation(input: { key: string; provider: string; targetLanguage: string; sourceLength: number; translated: string }): Promise<void> {
    const now = Date.now()
    await this.db.insertInto('translation_cache')
      .values({
        key: input.key,
        provider: input.provider,
        target_language: input.targetLanguage,
        source_length: input.sourceLength,
        translated_text: input.translated,
        created_at: now,
      })
      .onConflict(oc => oc.column('key').doUpdateSet({
        provider: input.provider,
        target_language: input.targetLanguage,
        source_length: input.sourceLength,
        translated_text: input.translated,
        created_at: now,
      }))
      .execute()
  }

  private async appendEvent(action: 'install' | 'update' | 'uninstall', item: InstalledArtifact, now: number): Promise<void> {
    await this.db.insertInto('install_events').values({
      id: randomUUID(),
      action,
      resource_kind: item.kind,
      resource_id: item.ref.id,
      name: item.name,
      version: item.version ?? null,
      source_id: item.ref.sourceId,
      path: item.path ?? null,
      server_name: typeof item.extra?.serverName === 'string' ? item.extra.serverName : null,
      created_at: now,
    }).execute()
  }

  async destroy(): Promise<void> {
    await this.db.destroy()
  }
}

/** 资源唯一键：来源 + 类型 + id。 */
export function refKeyOf(item: InstalledArtifact): string {
  return `${item.ref.sourceId}|${item.kind}|${item.ref.id}`
}
