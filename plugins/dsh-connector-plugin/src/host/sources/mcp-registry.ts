import type { ResourceCard, ResourceDetail, ResourceRef } from '../../shared/types.ts'
import type { MarketSourceAdapter, SourceContext, SourceListResult } from './types.ts'
import { httpGet } from '../http.ts'

const REGISTRY_URL = 'https://registry.modelcontextprotocol.io/v0/servers'
const DESCRIPTION_MAX = 200
const REGISTRY_META_KEY = 'io.modelcontextprotocol.registry/official'

interface RegistryCandidate {
  key: string
  title: string
  description: string
  version: string
  repoUrl: string
  owner: string
  transport: 'stdio' | 'streamable-http'
  command: string
  args: string[]
  env: Array<{ name: string; required: boolean; secret: boolean; description: string }>
  url: string
  requiresToken: boolean
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function truncate(text: string, max = DESCRIPTION_MAX): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function safeRepoUrl(value: unknown): string {
  const text = asString(value).trim()
  if (text === '') return ''
  try {
    return new URL(text).protocol === 'https:' ? text : ''
  } catch {
    return ''
  }
}

function githubOwner(url: string): string {
  const match = /^https?:\/\/(?:www\.)?github\.com\/([^/?#]+)/i.exec(url)
  return match?.[1] ?? ''
}

function argumentValues(list: unknown): string[] {
  return asArray(list)
    .map(item => asRecord(item))
    .filter(item => typeof item.value === 'string' && item.value !== '')
    .map(item => String(item.value))
}

/** 只接受 DSH 可直接运行的 npx / uvx 与 streamable-http。 */
function commandForPackage(pkg: Record<string, unknown>): string {
  const hint = asString(pkg.runtimeHint).toLowerCase()
  if (hint === 'npx' || hint === 'uvx') return hint
  const type = asString(pkg.registryType).toLowerCase()
  if (type === 'npm') return 'npx'
  if (type === 'pypi') return 'uvx'
  return ''
}

/** Registry 条目 → 候选；不可运行的条目返回 undefined。 */
export function mapRegistryServer(entry: unknown): RegistryCandidate | undefined {
  const outer = asRecord(entry)
  const server = asRecord(outer.server ?? entry)
  const name = asString(server.name).trim()
  if (name === '') return undefined
  const meta = asRecord(asRecord(outer._meta)[REGISTRY_META_KEY])
  const status = asString(meta.status) || 'active'
  if (status !== 'active') return undefined
  const packages = asArray(server.packages).map(asRecord).filter(item => Object.keys(item).length > 0)
  const pkg = packages[0]
  if (pkg !== undefined && asString(pkg.registryType).toLowerCase() === 'oci') return undefined
  const command = pkg === undefined ? '' : commandForPackage(pkg)
  const transportType = asString(asRecord(pkg?.transport).type).toLowerCase()
  const runnable = pkg !== undefined && command !== '' && transportType === 'stdio'
  const remotes = asArray(server.remotes).map(asRecord)
  const remote = remotes.find(item => {
    const type = asString(item.type).toLowerCase()
    return (type === '' || type === 'http' || type === 'streamable-http' || type === 'streamablehttp') && asString(item.url) !== ''
  })
  const remoteUrl = remote === undefined ? '' : asString(remote.url)
  if (!runnable && remoteUrl === '') return undefined
  const env = pkg === undefined
    ? []
    : asArray(pkg.environmentVariables).map(asRecord).filter(item => asString(item.name) !== '').map(item => ({
        name: asString(item.name),
        required: item.isRequired === true,
        secret: item.isSecret === true,
        description: asString(item.description),
      }))
  const identifier = pkg === undefined ? '' : asString(pkg.identifier)
  const args = pkg === undefined
    ? []
    : [...argumentValues(pkg.runtimeArguments), identifier, ...argumentValues(pkg.packageArguments)].filter(Boolean)
  const repoUrl = safeRepoUrl(asRecord(server.repository).url)
  return {
    key: name,
    title: asString(server.title).trim() || name.split('/').pop() || name,
    description: truncate(asString(server.description)),
    version: asString(server.version),
    repoUrl,
    owner: githubOwner(repoUrl),
    transport: runnable ? 'stdio' : 'streamable-http',
    command: runnable ? command : '',
    args: runnable ? args : [],
    env,
    url: remoteUrl,
    requiresToken: env.some(item => item.required) || (!runnable && remoteUrl !== ''),
  }
}

/** 该 MCP 条目的凭据字段；来源没有声明环境变量时给一个通用令牌模板。 */
function credentialFieldsFor(candidate: RegistryCandidate): Array<{
  key: string
  label: string
  type: 'text' | 'password'
  required: boolean
  secret: boolean
  placeholder?: string
  help?: string
}> {
  const fields: Array<{
    key: string
    label: string
    type: 'text' | 'password'
    required: boolean
    secret: boolean
    placeholder?: string
    help?: string
  }> = candidate.env.map(item => ({
    key: item.name,
    label: item.name,
    type: item.secret ? 'password' as const : 'text' as const,
    required: item.required,
    secret: item.secret,
    ...(item.description !== '' ? { help: item.description } : {}),
  }))
  if (candidate.requiresToken) {
    const key = credentialKeyFor(candidate)
    if (!fields.some(field => field.key === key)) {
      fields.push({
        key,
        label: '访问令牌',
        type: 'password',
        required: false,
        secret: true,
        placeholder: 'Bearer token',
        help: '该来源未声明具体凭据字段。若服务器要求鉴权，请填写访问令牌；保存后安装会以 Bearer 方式注入 Authorization 头。',
      })
    }
  }
  return fields
}

/** 通用令牌字段名：优先使用来源声明的环境变量，否则由条目名派生。 */
function credentialKeyFor(candidate: RegistryCandidate): string {
  const declared = candidate.env.find(item => item.required || item.secret)
  if (declared !== undefined) return declared.name
  return `MCP_${candidate.key.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase()}_TOKEN`
}

/** MCP Registry 来源适配器。 */
export class McpRegistrySource implements MarketSourceAdapter {
  readonly id = 'mcp-registry'
  private readonly candidates = new Map<string, RegistryCandidate>()

  constructor(private readonly isInstalled?: (ref: ResourceRef) => boolean) {}

  descriptor() {
    return {
      id: this.id,
      name: 'MCP Registry',
      description: 'MCP 服务器目录，聚合社区与企业提交的远程与本地服务器。',
      kinds: ['mcp' as const],
      mode: 'api' as const,
      endpoint: REGISTRY_URL,
      enabled: true,
      builtin: true,
      homepage: 'https://registry.modelcontextprotocol.io',
      license: '条目各自声明',
      // 传输方式不充当市场分类：本地/远程已在「已安装」中体现，不再重复筛选。
      categories: [],
    }
  }

  async list(query: { text?: string; limit?: number; cursor?: string }, context?: SourceContext): Promise<SourceListResult> {
    const fetchImpl = context?.fetchImpl ?? fetch
    const params = new URLSearchParams()
    params.set('limit', String(Math.min(100, Math.max(1, query.limit ?? 30))))
    params.set('version', 'latest')
    if (query.text !== undefined && query.text.trim() !== '') params.set('search', query.text.trim())
    if (query.cursor !== undefined && query.cursor !== '') params.set('cursor', query.cursor)
    try {
      void fetchImpl
      const response = await httpGet(`${REGISTRY_URL}?${params.toString()}`, {
        headers: { accept: 'application/json' },
        ...(context?.signal !== undefined ? { signal: context.signal } : {}),
      })
      if (response.status < 200 || response.status >= 300) {
        return { sourceId: this.id, cards: [], error: `MCP Registry 返回 HTTP ${response.status}` }
      }
      const payload = asRecord(JSON.parse(response.text) as unknown)
      const rows = Array.isArray(payload.servers) ? payload.servers : []
      const cards: ResourceCard[] = []
      for (const row of rows) {
        const candidate = mapRegistryServer(row)
        if (candidate === undefined) continue
        this.candidates.set(candidate.key, candidate)
        cards.push(this.cardOf(candidate))
      }
      const metadata = asRecord(payload.metadata)
      return {
        sourceId: this.id,
        cards,
        total: cards.length,
        ...(asString(metadata.nextCursor) !== '' ? { cursor: asString(metadata.nextCursor) } : {}),
      }
    } catch (error) {
      return { sourceId: this.id, cards: [], error: error instanceof Error ? error.message : String(error) }
    }
  }

  async detail(ref: ResourceRef, context?: SourceContext): Promise<ResourceDetail | undefined> {
    let candidate = this.candidates.get(ref.id)
    if (candidate === undefined) {
      await this.list({ text: ref.id, limit: 20 }, context)
      candidate = this.candidates.get(ref.id)
    }
    if (candidate === undefined) return undefined
    const envSummary = candidate.env
      .map(item => `${item.name}${item.required ? '（必填）' : ''}${item.secret ? '（密钥）' : ''}`)
      .join('、')
    const runtime = candidate.transport === 'stdio'
      ? [candidate.command, ...candidate.args].filter(Boolean).join(' ')
      : candidate.url
    const credentialFields = credentialFieldsFor(candidate)
    return {
      ...this.cardOf(candidate),
      ...(candidate.repoUrl !== '' ? { homepage: candidate.repoUrl, repository: candidate.repoUrl } : {}),
      meta: [
        { key: '传输方式', value: candidate.transport === 'stdio' ? '本地 stdio' : '远程 streamable-http' },
        { key: '运行命令', value: runtime !== '' ? runtime : '未声明' },
        { key: '鉴权', value: candidate.requiresToken ? '需要凭据 / 环境变量' : '无需授权' },
        ...(envSummary !== '' ? [{ key: '环境变量', value: envSummary }] : []),
        ...(candidate.repoUrl !== '' ? [{ key: '仓库', value: candidate.repoUrl }] : []),
        ...(candidate.owner !== '' ? [{ key: '发布者', value: candidate.owner }] : []),
      ],
      extra: {
        ...(this.cardOf(candidate).extra ?? {}),
        ...(candidate.owner !== '' ? { owner: candidate.owner } : {}),
        ...(candidate.repoUrl !== '' ? { repository: candidate.repoUrl } : {}),
        ...(candidate.version !== '' ? { version: candidate.version } : {}),
      },
      connector: {
        id: candidate.key,
        category: candidate.transport,
        phase: 'available',
        authKind: credentialFields.length === 0 ? 'none' : candidate.transport === 'stdio' ? 'api-key' : 'bearer',
        fields: credentialFields,
        runtimeMode: candidate.transport === 'stdio' ? 'mcp-stdio' : 'mcp-remote',
        authorized: false,
        ...(credentialFields.length > 0 && credentialFields.every(field => !field.required) ? { authOptional: true } : {}),
      },
      dependencies: candidate.env.map(item => `env:${item.name}${item.required ? ' (必填)' : ''}`),
      warnings: candidate.env.some(item => item.secret) ? ['该服务器包含密钥类环境变量，安装后需要在凭据服务中配置。'] : [],
    }
  }

  /** 返回 mcpManager 可注册的条目。 */
  mcpEntry(ref: ResourceRef): Record<string, unknown> | undefined {
    const candidate = this.candidates.get(ref.id)
    if (candidate === undefined) return undefined
    if (candidate.transport === 'stdio') {
      return {
        transport: 'stdio',
        command: candidate.command,
        args: candidate.args,
        ...(candidate.env.length > 0
          ? {
              env: Object.fromEntries(candidate.env.map(item => [
                item.name,
                item.required || item.secret ? `\${credential:${item.name}}` : '',
              ])),
            }
          : {}),
      }
    }
    return { transport: 'streamable-http', url: candidate.url }
  }

  /** 由已持久化的 configJson 还原注册条目。 */
  static entryFromConfigJson(value: unknown): Record<string, unknown> | undefined {
    if (typeof value !== 'string' || value === '') return undefined
    try {
      const parsed = JSON.parse(value) as unknown
      return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : undefined
    } catch {
      return undefined
    }
  }

  private cardOf(candidate: RegistryCandidate): ResourceCard {
    const ref: ResourceRef = { sourceId: this.id, kind: 'mcp', id: candidate.key, ...(candidate.version !== '' ? { version: candidate.version } : {}) }
    return {
      ref,
      kind: 'mcp',
      name: candidate.title,
      summary: candidate.description,
      ...(candidate.owner !== '' ? { author: candidate.owner } : {}),
      // 与 descriptor 里声明的分类 key 一致，过滤才能真正命中。
      category: candidate.transport,
      tags: [candidate.transport, ...(candidate.requiresToken ? ['需要凭据'] : [])],
      ...(candidate.version !== '' ? { version: candidate.version } : {}),
      license: '见仓库',
      security: 'unverified',
      installed: this.isInstalled?.(ref) === true,
      extra: {
        transport: candidate.transport,
        command: candidate.command,
        url: candidate.url,
        requiresToken: candidate.requiresToken,
      },
    }
  }
}
