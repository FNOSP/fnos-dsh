/**
 * 开源连接器商城来源（TASK-089.03）。
 *
 * 数据来自仓库内置的 `marketplace/index.json`，并可用环境变量
 * `DSH_CONNECTOR_MARKET_URLS`（逗号或空白分隔的 http(s) 地址，按顺序尝试）指向
 * GitHub / Gitee 镜像；远程镜像失败时回退到上次成功缓存，再回退到内置目录，
 * 因此连接器列表不依赖 WorkBuddy 在线源也可用。条目分两类：
 * - `mcp`：远程 / stdio MCP 连接器，安装时登记到官方 mcpManager；
 * - `cli-plugin`：独立 CLI 连接器插件包，安装/启停/卸载走官方 pluginManager，
 *   账号由插件包自己用官方 cliAccounts 注册。
 *
 * @module dsh-connector/host/sources/open-market
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { ResourceCard, ResourceDetail, ResourceRef } from '../../shared/types.ts'
import type { MarketSourceAdapter, SourceContext, SourceListResult } from './types.ts'
import { connectorHome, packageRoot } from '../paths.ts'

/** 开源连接器商城来源 id。 */
export const OPEN_MARKET_SOURCE_ID = 'open-market'

const CACHE_TTL_MS = 6 * 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 10_000

/** 市场条目声明的凭据字段。 */
export interface MarketCredentialField {
  key: string
  label: string
  secret?: boolean
  required?: boolean
  help?: string
}

/** 商城索引中的一个连接器条目。 */
export interface MarketEntry {
  id: string
  kind: 'mcp' | 'cli-plugin'
  name: string
  summary: string
  description?: string
  transport?: 'streamable-http' | 'stdio' | 'sse'
  url?: string
  headers?: Record<string, string>
  command?: string
  args?: string[]
  env?: Record<string, string>
  authKind?: 'none' | 'bearer' | 'api-key' | 'oauth2'
  credentialFields?: MarketCredentialField[]
  packageName?: string
  version?: string
  program?: string
  homepage?: string
  repository?: string
  license?: string
  author?: string
  tags?: string[]
  icon?: string
  category?: string
  security?: 'trusted' | 'unverified' | 'warning'
  provenance?: string
  updatedAt?: string
}

/** 商城索引文档。 */
export interface MarketIndex {
  schemaVersion: number
  name?: string
  description?: string
  updatedAt?: string
  license?: string
  entries: MarketEntry[]
}

/** 来源构造选项（测试可注入 index / fetch / 缓存路径）。 */
export interface OpenMarketOptions {
  urls?: readonly string[]
  index?: MarketIndex
  cacheFile?: string
  fetchImpl?: typeof fetch
}

/** 读取环境变量中配置的商城镜像地址。 */
export function readMarketMirrorUrls(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.DSH_CONNECTOR_MARKET_URLS ?? '')
    .split(/[\s,]+/u)
    .map(item => item.trim())
    .filter(item => /^https?:\/\//u.test(item))
}

/** 解析并做最小结构校验的商城索引；不合法时抛出。 */
export function parseMarketIndex(value: unknown): MarketIndex {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('连接器商城索引不是 JSON 对象')
  const raw = value as Record<string, unknown>
  if (raw.schemaVersion !== 1) throw new Error('连接器商城索引 schemaVersion 必须为 1')
  if (!Array.isArray(raw.entries)) throw new Error('连接器商城索引缺少 entries 数组')
  for (const [index, entry] of raw.entries.entries()) {
    if (typeof entry !== 'object' || entry === null) throw new Error(`连接器商城条目 #${index} 不是对象`)
    const record = entry as Record<string, unknown>
    if (typeof record.id !== 'string' || record.id === '') throw new Error(`连接器商城条目 #${index} 缺少 id`)
    if (record.kind !== 'mcp' && record.kind !== 'cli-plugin') throw new Error(`连接器商城条目 ${record.id} 的 kind 不合法`)
    if (typeof record.name !== 'string' || record.name === '') throw new Error(`连接器商城条目 ${record.id} 缺少 name`)
    if (typeof record.summary !== 'string') throw new Error(`连接器商城条目 ${record.id} 缺少 summary`)
  }
  return raw as unknown as MarketIndex
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

/**
 * 开源连接器商城来源：默认读取内置目录；配置镜像时优先远端并缓存，失败逐级回退。
 */
export class OpenMarketSource implements MarketSourceAdapter {
  readonly id = OPEN_MARKET_SOURCE_ID
  private readonly urls: readonly string[]
  private readonly fetchImpl: typeof fetch
  private readonly cacheFile: string
  private index: MarketIndex | undefined
  private loadedAt = 0
  private lastError: string | undefined

  /** @param isInstalled - 查询条目是否已安装。 @param options - 测试注入点。 */
  constructor(
    private readonly isInstalled?: (ref: ResourceRef) => boolean,
    private readonly options: OpenMarketOptions = {},
  ) {
    this.urls = options.urls ?? readMarketMirrorUrls()
    this.fetchImpl = options.fetchImpl ?? fetch
    this.cacheFile = options.cacheFile ?? connectorHome('cache', 'marketplace-index.json')
  }

  descriptor() {
    return {
      id: this.id,
      name: '开源连接器商城',
      description: '社区维护的开源连接器目录：第三方 MCP 连接器与独立 CLI 连接器插件包；可配置 GitHub / Gitee 镜像，失败时回退缓存或内置目录。',
      kinds: ['mcp' as const],
      mode: 'builtin' as const,
      enabled: true,
      builtin: true,
      license: 'Apache-2.0',
      categories: [
        { key: 'mcp', label: 'MCP 连接器' },
        { key: 'cli-plugin', label: 'CLI 连接器插件' },
      ],
      ...(this.lastError !== undefined ? { error: this.lastError } : {}),
    }
  }

  async ready(): Promise<void> {
    await this.loadCatalog()
  }

  private bundledFile(): string {
    return join(packageRoot(), 'marketplace', 'index.json')
  }

  private async readBundled(): Promise<MarketIndex> {
    return parseMarketIndex(JSON.parse(await readFile(this.bundledFile(), 'utf8')) as unknown)
  }

  private async readCache(): Promise<MarketIndex | undefined> {
    try {
      return parseMarketIndex(JSON.parse(await readFile(this.cacheFile, 'utf8')) as unknown)
    } catch {
      return undefined
    }
  }

  private async writeCache(index: MarketIndex): Promise<void> {
    await mkdir(dirname(this.cacheFile), { recursive: true })
    await writeFile(this.cacheFile, `${JSON.stringify(index, null, 2)}\n`, 'utf8')
  }

  private async loadCatalog(): Promise<MarketIndex> {
    if (this.options.index !== undefined) {
      this.index = this.options.index
      return this.options.index
    }
    if (this.index !== undefined && Date.now() - this.loadedAt < CACHE_TTL_MS) return this.index
    let bundled: MarketIndex | undefined
    try {
      bundled = await this.readBundled()
    } catch {
      bundled = undefined
    }
    let failure: unknown
    for (const url of this.urls) {
      try {
        const response = await this.fetchImpl(url, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const parsed = parseMarketIndex(await response.json() as unknown)
        await this.writeCache(parsed).catch(() => undefined)
        this.index = parsed
        this.loadedAt = Date.now()
        this.lastError = undefined
        return parsed
      } catch (error) {
        failure = error
      }
    }
    if (this.urls.length > 0) {
      const cached = await this.readCache()
      if (cached !== undefined) {
        this.index = cached
        this.loadedAt = Date.now()
        this.lastError = `商城镜像暂不可用，已使用上次缓存：${describeError(failure)}`
        return cached
      }
    }
    if (bundled === undefined) throw new Error(`内置连接器商城目录不可用：${describeError(failure)}`)
    this.index = bundled
    this.loadedAt = Date.now()
    this.lastError = this.urls.length > 0 ? `商城镜像暂不可用，已使用内置目录：${describeError(failure)}` : undefined
    return bundled
  }

  private cardOf(entry: MarketEntry): ResourceCard {
    const ref: ResourceRef = { sourceId: this.id, kind: 'mcp', id: entry.id }
    return {
      ref,
      kind: 'mcp',
      name: entry.name,
      summary: entry.summary,
      ...(entry.icon !== undefined && entry.icon !== '' ? { icon: entry.icon } : {}),
      ...(entry.author !== undefined ? { author: entry.author } : {}),
      ...(entry.category !== undefined ? { category: entry.category } : {}),
      tags: [...(entry.kind === 'cli-plugin' ? ['CLI'] : []), ...(entry.tags ?? [])],
      ...(entry.version !== undefined ? { version: entry.version } : {}),
      ...(entry.license !== undefined ? { license: entry.license } : {}),
      ...(entry.security !== undefined ? { security: entry.security } : {}),
      installed: this.isInstalled?.(ref) === true,
      extra: { marketKind: entry.kind },
    }
  }

  async list(query: { text?: string; category?: string; limit?: number; cursor?: string }, _context?: SourceContext): Promise<SourceListResult> {
    const index = await this.loadCatalog()
    const text = query.text?.trim().toLowerCase() ?? ''
    const category = query.category?.trim() ?? ''
    const filtered = index.entries.filter(entry => {
      if (category !== '' && category !== entry.kind && category !== entry.category) return false
      if (text === '') return true
      return `${entry.id} ${entry.name} ${entry.summary} ${entry.author ?? ''} ${(entry.tags ?? []).join(' ')}`.toLowerCase().includes(text)
    })
    const start = query.cursor !== undefined && query.cursor !== '' ? Number(query.cursor) : 0
    const limit = query.limit ?? 30
    const page = filtered.slice(start, start + limit)
    const next = start + page.length
    return {
      sourceId: this.id,
      cards: page.map(entry => this.cardOf(entry)),
      total: filtered.length,
      ...(next < filtered.length ? { cursor: String(next) } : {}),
    }
  }

  async detail(ref: ResourceRef): Promise<ResourceDetail | undefined> {
    const index = await this.loadCatalog()
    const entry = index.entries.find(item => item.id === ref.id)
    if (entry === undefined) return undefined
    const card = this.cardOf(entry)
    const meta: Array<{ key: string; value: string }> = [
      { key: '来源', value: entry.provenance ?? '开源连接器商城' },
      { key: '类型', value: entry.kind === 'cli-plugin' ? '独立 CLI 连接器插件包' : 'MCP 连接器' },
    ]
    let connector: NonNullable<ResourceDetail['connector']>
    if (entry.kind === 'cli-plugin') {
      meta.push({ key: '插件包', value: entry.packageName ?? '未声明' })
      if (entry.version !== undefined) meta.push({ key: '版本', value: entry.version })
      if (entry.program !== undefined) meta.push({ key: 'CLI 程序', value: entry.program })
      connector = {
        id: entry.id,
        category: entry.category ?? 'cli',
        phase: 'available',
        authKind: 'none',
        fields: [],
        runtimeMode: 'cli',
        authorized: true,
      }
    } else {
      meta.push({ key: '传输方式', value: entry.transport === 'stdio' ? '本地 stdio' : entry.transport === 'sse' ? '远程 SSE' : '远程 streamable-http' })
      if (entry.transport === 'stdio') {
        meta.push({ key: '运行命令', value: [entry.command, ...(entry.args ?? [])].filter(Boolean).join(' ') || '未声明' })
      } else if (entry.url !== undefined) {
        meta.push({ key: '服务地址', value: entry.url })
      }
      const fields = entry.credentialFields ?? []
      meta.push({ key: '鉴权', value: fields.length === 0 ? '无需凭据（安装后按需由官方 MCP 管理器处理授权）' : '需要凭据' })
      connector = {
        id: entry.id,
        category: entry.category ?? 'mcp',
        phase: 'available',
        authKind: entry.authKind ?? (fields.length === 0 ? 'none' : entry.transport === 'stdio' ? 'api-key' : 'bearer'),
        fields: fields.map(field => ({
          key: field.key,
          label: field.label,
          type: field.secret === true ? 'password' as const : 'text' as const,
          required: field.required !== false,
          secret: field.secret === true,
          ...(field.help !== undefined ? { help: field.help } : {}),
        })),
        runtimeMode: entry.transport === 'stdio' ? 'mcp-stdio' : 'mcp-remote',
        authorized: fields.length === 0,
      }
    }
    if (entry.license !== undefined) meta.push({ key: '许可', value: entry.license })
    if (entry.repository !== undefined) meta.push({ key: '仓库', value: entry.repository })
    return {
      ...card,
      readme: entry.description ?? '',
      meta,
      ...(entry.homepage !== undefined ? { homepage: entry.homepage } : {}),
      ...(entry.repository !== undefined ? { repository: entry.repository } : {}),
      connector,
    }
  }

  mcpEntry(ref: ResourceRef): Record<string, unknown> | undefined {
    const entry = this.index?.entries.find(item => item.id === ref.id)
    if (entry === undefined || entry.kind !== 'mcp') return undefined
    if (entry.transport === 'stdio') {
      return {
        transport: 'stdio',
        command: entry.command,
        ...(entry.args !== undefined ? { args: entry.args } : {}),
        ...(entry.env !== undefined ? { env: entry.env } : {}),
      }
    }
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries(entry.headers ?? {})) {
      if (key.toLowerCase() === 'authorization') continue
      headers[key] = value
    }
    return {
      transport: entry.transport === 'sse' ? 'sse' : 'streamable-http',
      url: entry.url,
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    }
  }

  cliPlugin(ref: ResourceRef): { packageName: string; version?: string; program?: string } | undefined {
    const entry = this.index?.entries.find(item => item.id === ref.id)
    if (entry === undefined || entry.kind !== 'cli-plugin' || entry.packageName === undefined || entry.packageName === '') return undefined
    return {
      packageName: entry.packageName,
      ...(entry.version !== undefined ? { version: entry.version } : {}),
      ...(entry.program !== undefined ? { program: entry.program } : {}),
    }
  }
}
