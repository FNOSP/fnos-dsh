/**
 * WorkBuddy 连接器来源适配器。
 *
 * 正确数据源是 WorkBuddy 自带的连接器市场缓存，而不是散落的 `mcp.json`：
 *
 *   ~/.workbuddy/connectors-marketplace-sources/
 *     workbuddy-connector-plugins-official/
 *       .codebuddy-plugin/marketplace.json
 *       connectors/<plugin>/mcp.json
 *       connectors/<plugin>/.codebuddy-plugin/plugin.json
 *       connectors/<plugin>/ai.workbuddy/assets/icon.(svg|png|webp)
 *
 * marketplace.json 负责名称/描述/版本索引，plugin.json 提供中英文展示名，
 * mcp.json 提供传输配置，ai.workbuddy/assets 提供图标。旧版 hash 目录作为
 * 回退来源读取，按插件名去重。
 *
 * @module dsh-connector/host/sources/workbuddy
 */
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ResourceCard, ResourceDetail, ResourceRef } from '../../shared/types.ts'
import type { CliConnectorEntry, MarketSourceAdapter, SourceContext, SourceListResult } from './types.ts'
import { ensureWorkBuddyOnline, workBuddyOnlineRoot, workBuddyOnlineStale } from './workbuddy-online.ts'

interface WorkBuddyDisplay {
  nameZh: string
  nameEn: string
  descriptionZh: string
  descriptionEn: string
  examplesZh: string[]
  examplesEn: string[]
}

interface WorkBuddyConnector {
  id: string
  name: string
  nameEn: string
  description: string
  descriptionEn: string
  version: string
  root: string
  pluginDir: string
  iconPath?: string
  transport: 'stdio' | 'streamable-http' | 'sse' | 'cli'
  url: string
  headers: Record<string, string>
  command: string
  args: string[]
  env: Record<string, string>
  cliInstall: string
  cliAuth: string
  cli?: {
    init: string
    authCommands: string[]
    authSteps: Array<{ id: string; command: string; label?: string; skipIf?: string; waitForExit?: boolean }>
    unAuth: string
    status: string
    statusMatch: string
    statusMatchJson: Record<string, string>
    versionCommand: string
    minVersion: string
    env: Record<string, string>
  }
  credentialFields: Array<{ key: string; label: string; required: boolean; secret: boolean; help: string }>
  examples: string[]
}

interface MarketplaceJson {
  plugins?: Array<{ name?: string; description?: string; version?: string; source?: string }>
}

interface PluginJson {
  name?: string
  version?: string
  extensions?: { 'ai.workbuddy'?: { display?: Partial<Record<string, unknown>> } }
}

interface CliJson {
  runtime?: Record<string, unknown>
  init?: Record<string, string>
  auth?: Array<{ command?: Record<string, string>; skipIf?: Record<string, string>; authWaitForExit?: boolean }> | Record<string, string>
  unAuth?: Record<string, string>
  status?: Record<string, string>
  statusMatch?: string
  statusMatchJson?: Record<string, string>
  versionCheck?: { command?: Record<string, string>; minVersion?: string }
  env?: Record<string, string>
  npmRegistry?: string
}

interface McpJson {
  mcpServers?: Record<string, {
    type?: string
    url?: string
    command?: string
    args?: string[]
    env?: Record<string, string>
    headers?: Record<string, string>
  }>
}

/** 市场根目录候选：当前官方目录优先，旧 hash 目录兜底。 */
async function marketplaceRoots(): Promise<string[]> {
  const base = join(homedir(), '.workbuddy', 'connectors-marketplace-sources')
  const canonical = join(base, 'workbuddy-connector-plugins-official')
  const candidates = [canonical]
  try {
    const { readdir } = await import('node:fs/promises')
    const legacy = await readdir(join(base, 'legacy')).catch(() => [] as string[])
    for (const hash of legacy) candidates.push(join(base, 'legacy', hash, 'workbuddy-connector-plugins-official'))
  } catch {
    // 没有 legacy 目录时只用当前目录。
  }
  return candidates
}

/** 读取并归一化 WorkBuddy 连接器市场；读取失败返回空列表。 */
export async function readWorkBuddyConnectors(preferredRoots: string[] = []): Promise<WorkBuddyConnector[]> {
  const merged = new Map<string, WorkBuddyConnector>()
  const roots = preferredRoots.length > 0 ? preferredRoots : await marketplaceRoots()
  for (const root of roots) {
    let marketplace: MarketplaceJson
    try {
      marketplace = JSON.parse(await readFile(join(root, '.codebuddy-plugin', 'marketplace.json'), 'utf8')) as MarketplaceJson
    } catch {
      continue
    }
    const plugins = Array.isArray(marketplace.plugins) ? marketplace.plugins : []
    // 并发读取 plugin.json / mcp.json；市场 600+ 条，限制并发避免瞬时打满文件句柄。
    let cursor = 0
    const worker = async (): Promise<void> => {
      while (cursor < plugins.length) {
        const index = cursor
        cursor += 1
        const item = plugins[index]
        if (item === undefined || typeof item.name !== 'string' || item.name === '') continue
        const source = typeof item.source === 'string' ? item.source : `./connectors/${item.name}`
        const pluginDir = join(root, source)
        const [pluginJson, mcpJson, cliJson, iconPath] = await Promise.all([
          readJson<PluginJson>(join(pluginDir, '.codebuddy-plugin', 'plugin.json')),
          readJson<McpJson>(join(pluginDir, 'mcp.json')),
          readJson<CliJson>(join(pluginDir, 'ai.workbuddy', 'cli.json')),
          findIcon(pluginDir),
        ])
        const connector = mapWorkBuddyConnector(item, pluginJson, mcpJson, root, pluginDir, iconPath, cliJson)
        if (connector === undefined) continue
        if (!merged.has(connector.id)) merged.set(connector.id, connector)
      }
    }
    await Promise.all(Array.from({ length: Math.min(8, plugins.length) }, worker))
  }
  return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** 单条 WorkBuddy 插件 → 连接器；无 mcpServers 的技能型插件返回 undefined。 */
export function mapWorkBuddyConnector(
  marketplaceEntry: { name?: string; description?: string; version?: string },
  pluginJson: PluginJson | undefined,
  mcpJson: McpJson | undefined,
  root: string,
  pluginDir: string,
  iconPath?: string,
  cliJson?: CliJson,
): WorkBuddyConnector | undefined {
  const id = marketplaceEntry.name ?? pluginJson?.name
  if (id === undefined || id === '') return undefined
  const servers = Object.entries(mcpJson?.mcpServers ?? {})
  const isCli = servers.length === 0 && cliJson !== undefined
  if (servers.length === 0 && !isCli) return undefined
  const [serverName, server] = servers[0] ?? ['', {}]
  if (server === undefined || typeof server !== 'object') return undefined
  const display = asDisplay(pluginJson?.extensions?.['ai.workbuddy']?.display)
  const type = typeof server.type === 'string' ? server.type : server.command !== undefined ? 'stdio' : 'streamable-http'
  const transport: WorkBuddyConnector['transport'] = isCli
    ? 'cli'
    : type === 'stdio' ? 'stdio' : type === 'sse' ? 'sse' : 'streamable-http'
  const env = isCli ? {} : stringRecord(server.env)
  const headers = isCli ? {} : stringRecord(server.headers)
  // auth 既可能是数组（多步），也可能是单个平台命令对象（EC CRM 等）。
  const cliAuthEntries: Array<{ command?: Record<string, string>; skipIf?: Record<string, string>; authWaitForExit?: boolean }> = Array.isArray(cliJson?.auth)
    ? cliJson.auth
    : cliJson?.auth !== undefined
      ? [{ command: cliJson.auth }]
      : []
  return {
    id,
    name: display.nameZh || serverName || id,
    nameEn: display.nameEn || id,
    description: display.descriptionZh || (typeof marketplaceEntry.description === 'string' ? marketplaceEntry.description : ''),
    descriptionEn: display.descriptionEn || (typeof marketplaceEntry.description === 'string' ? marketplaceEntry.description : ''),
    version: normalizeVersion(typeof marketplaceEntry.version === 'string' && marketplaceEntry.version !== '' ? marketplaceEntry.version : pluginJson?.version ?? ''),
    root,
    pluginDir,
    ...(iconPath !== undefined ? { iconPath } : {}),
    transport,
    url: typeof server.url === 'string' ? server.url : '',
    headers,
    command: typeof server.command === 'string' ? server.command : '',
    args: Array.isArray(server.args) ? server.args.filter((value): value is string => typeof value === 'string') : [],
    env,
    cliInstall: isCli ? platformCommand(cliJson?.init) : '',
    cliAuth: isCli ? platformCommand(Array.isArray(cliJson?.auth) ? cliJson.auth[0]?.command : cliJson?.auth) : '',
    ...(isCli ? {
      cli: {
        init: platformCommand(cliJson?.init),
        authCommands: cliAuthEntries.map(item => platformCommand(item?.command)).filter(Boolean),
        authSteps: cliAuthEntries.map((item, index) => ({
          id: `step-${index + 1}`,
          command: platformCommand(item?.command),
          ...(item?.authWaitForExit !== undefined ? { waitForExit: item.authWaitForExit } : {}),
          ...(platformCommand(item?.skipIf) !== '' ? { skipIf: platformCommand(item?.skipIf) } : {}),
        })).filter(step => step.command !== ''),
        unAuth: platformCommand(cliJson?.unAuth as Record<string, string> | undefined),
        status: platformCommand(cliJson?.status as Record<string, string> | undefined),
        statusMatch: typeof cliJson?.statusMatch === 'string' ? cliJson.statusMatch : '',
        statusMatchJson: stringRecord(cliJson?.statusMatchJson),
        versionCommand: platformCommand((cliJson?.versionCheck as { command?: Record<string, string> } | undefined)?.command),
        minVersion: String((cliJson?.versionCheck as { minVersion?: unknown } | undefined)?.minVersion ?? ''),
        env: {
          ...stringRecord(cliJson?.env),
          ...(typeof cliJson?.npmRegistry === 'string' && cliJson.npmRegistry !== '' ? { npm_config_registry: cliJson.npmRegistry } : {}),
        },
      },
    } : {}),
    credentialFields: isCli ? [] : credentialFieldsFor(id, env, headers, transport),
    examples: display.examplesZh.length > 0 ? display.examplesZh : display.examplesEn,
  }
}

/** 敏感 env / Authorization 头 → DSH 凭据字段。 */
function credentialFieldsFor(
  id: string,
  env: Record<string, string>,
  headers: Record<string, string>,
  transport: WorkBuddyConnector['transport'],
): WorkBuddyConnector['credentialFields'] {
  const prefix = `WORKBUDDY_${id.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase()}`
  const fields: WorkBuddyConnector['credentialFields'] = []
  for (const [key, value] of Object.entries(env)) {
    if (!isSecretName(key) && !looksLikeSecret(value)) continue
    fields.push({
      key: `${prefix}_${key}`,
      label: key,
      required: true,
      secret: true,
      help: '来自 WorkBuddy 连接器配置，安装后写入 DSH 凭据服务。',
    })
  }
  if (transport !== 'stdio') {
    const hasAuthorization = Object.keys(headers).some(key => key.toLowerCase() === 'authorization')
    if (hasAuthorization || Object.values(headers).some(value => looksLikeSecret(value))) {
      fields.push({
        key: `${prefix}_TOKEN`,
        label: '访问令牌',
        required: false,
        secret: true,
        help: '该连接器通过 Authorization 头访问；WorkBuddy 自有 OAuth 无法自动迁移，需填写可用令牌。',
      })
    }
  }
  return fields
}

function firstToken(command: string): string {
  const trimmed = command.trim()
  if (trimmed === '') return ''
  const match = /^["']?([^\s"']+)["']?/u.exec(trimmed)
  return match?.[1] ?? ''
}

function platformCommand(value: Record<string, string> | undefined): string {
  if (value === undefined) return ''
  const platform = process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux'
  return value[platform] ?? Object.values(value)[0] ?? ''
}

function normalizeVersion(value: string): string {
  const version = value.replace(/\+.*$/, '')
  // WorkBuddy 的构建版本常为 0.0.0+hash，纯 0.0.0 对用户没有信息量。
  return version === '0.0.0' ? '' : version
}

function asDisplay(value: unknown): WorkBuddyDisplay {
  if (typeof value !== 'object' || value === null) {
    return { nameZh: '', nameEn: '', descriptionZh: '', descriptionEn: '', examplesZh: [], examplesEn: [] }
  }
  const record = value as Record<string, unknown>
  return {
    nameZh: typeof record.name === 'string' ? record.name : '',
    nameEn: typeof record.name_en === 'string' ? record.name_en : '',
    descriptionZh: typeof record.description_zh === 'string' ? record.description_zh : '',
    descriptionEn: typeof record.description_en === 'string' ? record.description_en : '',
    examplesZh: stringArray(record.examples_zh),
    examplesEn: stringArray(record.examples_en),
  }
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '') : []
}

function stringRecord(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) return {}
  const result: Record<string, string> = {}
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string') result[key] = item
  }
  return result
}

function isSecretName(key: string): boolean {
  return /(?:token|key|secret|password|passwd|auth)/i.test(key)
}

function looksLikeSecret(value: string): boolean {
  return /\$\{[A-Z0-9_]+\}/.test(value) || /bearer\s+/i.test(value) || /^[A-Za-z0-9._~+/-]{24,}$/.test(value)
}

async function readJson<T>(path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return undefined
  }
}

/** 图标约定：`ai.workbuddy/assets/icon.*`，其次插件内 icon/logo。 */
async function findIcon(pluginDir: string): Promise<string | undefined> {
  const candidates = [
    join(pluginDir, 'ai.workbuddy', 'assets', 'icon.svg'),
    join(pluginDir, 'ai.workbuddy', 'assets', 'icon.png'),
    join(pluginDir, 'ai.workbuddy', 'assets', 'icon.webp'),
    join(pluginDir, 'icon.svg'),
    join(pluginDir, 'icon.png'),
  ]
  for (const path of candidates) {
    if (await readFile(path).then(() => true).catch(() => false)) return path
  }
  return undefined
}

/** WorkBuddy 官方连接器市场来源。 */
export class WorkBuddySource implements MarketSourceAdapter {
  readonly id = 'workbuddy'
  private catalog: WorkBuddyConnector[] | undefined
  private catalogAt = 0

  constructor(private readonly isInstalled?: (ref: ResourceRef) => boolean) {}

  descriptor() {
    return {
      id: this.id,
      name: 'WorkBuddy',
      description: 'WorkBuddy 官方连接器市场（在线包同步，本地缓存回退）。',
      kinds: ['mcp' as const],
      mode: 'builtin' as const,
      enabled: true,
      builtin: true,
      homepage: 'https://www.workbuddy.ai/document/default-mcp-connectors',
      categories: [],
    }
  }

  async ready(): Promise<void> {
    await this.loadCatalog()
  }

  async list(query: { text?: string; limit?: number; cursor?: string }, _context?: SourceContext): Promise<SourceListResult> {
    const catalog = await this.loadCatalog()
    const text = query.text?.trim().toLowerCase() ?? ''
    const filtered = catalog.filter(item => text === '' || `${item.name} ${item.nameEn} ${item.description} ${item.descriptionEn} ${item.id}`.toLowerCase().includes(text))
    const start = query.cursor !== undefined && query.cursor !== '' ? Number(query.cursor) : 0
    const limit = query.limit ?? 30
    const page = filtered.slice(start, start + limit)
    const next = start + page.length
    return {
      sourceId: this.id,
      cards: page.map(item => this.cardOf(item)),
      total: filtered.length,
      ...(next < filtered.length ? { cursor: String(next) } : {}),
    }
  }

  async detail(ref: ResourceRef): Promise<ResourceDetail | undefined> {
    const item = (await this.loadCatalog()).find(connector => connector.id === ref.id)
    if (item === undefined) return undefined
    const card = this.cardOf(item)
    const runtime = item.transport === 'cli'
      ? item.cliInstall
      : item.transport === 'stdio'
        ? [item.command, ...item.args].filter(Boolean).join(' ')
        : item.url
    return {
      ...card,
      ...(item.examples.length > 0 ? { examples: item.examples } : {}),
      readme: '',
      meta: [
        { key: '来源', value: 'WorkBuddy 官方连接器' },
        { key: '数据源', value: item.root.includes('workbuddy-marketplace') ? '在线连接器包' : '本地 WorkBuddy 缓存' },
        { key: '传输方式', value: item.transport === 'cli' ? '本地 CLI' : item.transport === 'stdio' ? '本地 stdio' : item.transport === 'sse' ? '远程 SSE' : '远程 streamable-http' },
        // CLI 安装命令可能很长且只用于内部展示，不放进「更多」。
        ...(item.transport !== 'cli' ? [{ key: '运行命令', value: runtime !== '' ? runtime : '未声明' }] : []),
        ...(item.transport === 'cli' && item.cliAuth !== '' ? [{ key: '登录方式', value: item.cliAuth }] : []),
        { key: '鉴权', value: item.transport === 'cli' ? '由本机 CLI 登录态管理' : item.credentialFields.length === 0 ? '无需授权' : '需要 WorkBuddy 授权 / 令牌' },
      ],
      connector: {
        id: item.id,
        category: 'workbuddy',
        phase: 'available',
        authKind: item.transport === 'cli' ? 'none' : item.credentialFields.length === 0 ? 'none' : item.transport === 'stdio' ? 'api-key' : 'bearer',
        fields: item.credentialFields.map(field => ({
          ...field,
          type: field.secret ? 'password' : 'text',
          ...(field.secret ? { placeholder: '凭据值' } : {}),
        })),
        runtimeMode: item.transport === 'cli' ? 'cli' : item.transport === 'stdio' ? 'mcp-stdio' : 'mcp-remote',
        authorized: item.transport === 'cli' || item.credentialFields.length === 0,
        ...(item.credentialFields.length > 0 && item.credentialFields.every(field => !field.required) ? { authOptional: true } : {}),
      },
    }
  }

  mcpEntry(ref: ResourceRef): Record<string, unknown> | undefined {
    const item = this.catalog?.find(connector => connector.id === ref.id)
    if (item === undefined || item.transport === 'cli') return undefined
    if (item.transport === 'stdio') {
      const env: Record<string, string> = {}
      for (const [key, value] of Object.entries(item.env)) {
        const field = item.credentialFields.find(itemField => itemField.label === key)
        env[key] = field === undefined ? value : `\${credential:${field.key}}`
      }
      return {
        transport: 'stdio',
        command: item.command,
        args: item.args,
        ...(Object.keys(env).length > 0 ? { env } : {}),
      }
    }
    const headers: Record<string, string> = {}
    for (const [key, value] of Object.entries(item.headers)) {
      if (key.toLowerCase() === 'authorization') continue
      headers[key] = value
    }
    return {
      transport: item.transport === 'sse' ? 'sse' : 'streamable-http',
      url: item.url,
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    }
  }

  cliEntry(ref: ResourceRef): CliConnectorEntry | undefined {
    const item = this.catalog?.find(connector => connector.id === ref.id)
    if (item === undefined || item.transport !== 'cli' || item.cli === undefined) return undefined
    const binary = firstToken(item.cli.versionCommand) || firstToken(item.cli.init)
    if (binary === '') return undefined
    return {
      id: item.id,
      name: item.name,
      pluginDir: item.pluginDir,
      versionCommand: item.cli.versionCommand,
      ...(item.cli.minVersion !== '' ? { minVersion: item.cli.minVersion } : {}),
      init: item.cli.init,
      authCommands: item.cli.authCommands,
      authSteps: item.cli.authSteps,
      unAuth: item.cli.unAuth,
      status: item.cli.status,
      ...(item.cli.statusMatch !== '' ? { statusMatch: item.cli.statusMatch } : {}),
      ...(Object.keys(item.cli.statusMatchJson).length > 0 ? { statusMatchJson: item.cli.statusMatchJson } : {}),
      env: item.cli.env,
    }
  }

  /** 卡片供 UI 复用；图标走同源路由，避免浏览器读本地绝对路径。 */
  cardOf(item: WorkBuddyConnector): ResourceCard {
    const ref: ResourceRef = { sourceId: this.id, kind: 'mcp', id: item.id }
    return {
      ref,
      kind: 'mcp',
      name: item.name,
      summary: item.description,
      ...(item.iconPath !== undefined ? { icon: `/dsh-connector/icon?path=${encodeURIComponent(item.iconPath)}` } : {}),
      category: 'workbuddy',
      tags: item.transport === 'cli' ? ['CLI'] : [],
      ...(item.version !== '' ? { version: item.version } : {}),
      security: 'unverified',
      installed: this.isInstalled?.(ref) === true,
    }
  }

  private async loadCatalog(): Promise<WorkBuddyConnector[]> {
    if (this.catalog !== undefined && Date.now() - this.catalogAt < 60_000) return this.catalog
    const online = workBuddyOnlineRoot()
    const catalog = online !== undefined
      ? await readWorkBuddyConnectors([online])
      : []
    this.catalog = catalog.length > 0 ? catalog : await readWorkBuddyConnectors()
    this.catalogAt = Date.now()
    // 在线包过期时后台同步；完成后让下一次列表读取新缓存，不阻塞当前界面。
    if (workBuddyOnlineStale()) {
      void ensureWorkBuddyOnline().then(root => {
        if (root !== undefined) {
          this.catalog = undefined
          this.catalogAt = 0
        }
      })
    }
    return this.catalog
  }
}
