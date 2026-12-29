import type { ResourceCard, ResourceDetail, ResourceRef } from '../../shared/types.ts'
import type { DownloadResult, MarketSourceAdapter, SourceContext, SourceListResult } from './types.ts'
import { httpGet } from '../http.ts'

const API_BASE = 'https://api.skillhub.cn'

/** SkillHub 一级分类。 */
export const SKILLHUB_CATEGORIES: ReadonlyArray<readonly [string, string]> = [
  // 「Pay Skill」是付费技能聚合分类，位置与 SkillHub 网页一致（全部之后第一个）。
  ['pay-skill', 'Pay Skill'],
  ['office-efficiency', '办公效率'],
  ['content-creation', '内容创作'],
  ['dev-programming', '开发编程'],
  ['data-analysis', '数据分析'],
  ['design-media', '设计多媒体'],
  ['ai-agent', 'AI Agent'],
  ['knowledge-management', '知识管理'],
  ['business-ops', '商业运营'],
  ['education', '教育学习'],
  ['professional', '行业专业'],
  ['it-ops-security', 'IT 运维与安全'],
  ['life-service', '生活服务'],
]

interface SkillHubItem {
  name: string
  slug: string
  namespace: string
  description: string
  category: string
  downloads: number
  installs: number
  stars: number
  iconUrl: string
  version: string
  /** 开发者（发布方）名称与认证状态。 */
  authorName: string
  authorVerified: boolean
  homepage: string
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
}

/** 映射 SkillHub 原始条目。 */
export function mapSkillHubItem(raw: unknown): SkillHubItem {
  const item = asRecord(raw)
  const namespace = asRecord(item.namespace)
  const publisher = asRecord(item.publisher)
  const namespaceHandle = String(namespace.handle ?? '')
  return {
    name: String(item.name ?? ''),
    slug: String(item.slug ?? ''),
    namespace: String(namespace.handle ?? ''),
    description: String(item.description_zh ?? item.description ?? ''),
    category: String(item.category ?? ''),
    downloads: Number(item.downloads) || 0,
    installs: Number(item.installs) || 0,
    stars: Number(item.stars) || 0,
    iconUrl: typeof item.iconUrl === 'string' ? item.iconUrl : '',
    version: String(item.version ?? ''),
    authorName: String(publisher.name ?? ''),
    authorVerified: publisher.verified === true,
    /*
      注意：接口返回的 `homepage` 是 API 域名（https://api.skillhub.cn/<ns>/<slug>），
      不是给人点的网页。开发者信息应指向 SkillHub 的技能页，按 namespace + slug
      拼网页地址；没有 namespace 时退回站点首页。
    */
    homepage: namespaceHandle === ''
      ? ''
      : `https://skillhub.cn/skills/${namespaceHandle}/${String(item.slug ?? '')}`,
  }
}

/** SkillHub 来源适配器。 */
export class SkillHubSource implements MarketSourceAdapter {
  readonly id = 'skillhub'
  private readonly cards = new Map<string, ResourceCard>()
  /** 原始条目缓存：详情需要 version / publisher / homepage，卡片上没有。 */
  private readonly items = new Map<string, SkillHubItem>()

  descriptor() {
    return {
      id: this.id,
      name: 'SkillHub',
      description: '13 万+ 公开技能市场，支持关键词与分类搜索。',
      kinds: ['skill' as const],
      mode: 'api' as const,
      endpoint: API_BASE,
      enabled: true,
      builtin: true,
      homepage: 'https://skillhub.cn',
      license: '按技能页面标注',
      // 分类用 SkillHub 官方一级分类；实测 `sortBy` 的 score / downloads 返回
      // 完全相同的顺序，说明服务端没有真正实现差异排序，因此不声明排序能力。
      categories: SKILLHUB_CATEGORIES.map(([key, label]) => ({ key, label })),
      featured: true,
    }
  }

  async list(query: { text?: string; category?: string; limit?: number; cursor?: string }, context?: SourceContext): Promise<SourceListResult> {
    const params = new URLSearchParams()
    // 滚动懒加载：cursor 就是页码（1 起），由调用方逐页推进。
    const page = Math.max(1, Number(query.cursor ?? '1') || 1)
    const pageSize = Math.min(100, Math.max(1, query.limit ?? 30))
    params.set('sortBy', 'score')
    params.set('page', String(page))
    params.set('pageSize', String(pageSize))
    if (query.text !== undefined && query.text.trim() !== '') params.set('keyword', query.text.trim())
    if (query.category !== undefined && query.category !== '') params.set('category', query.category)
    try {
      const response = await httpGet(`${API_BASE}/api/skills?${params.toString()}`, {
        headers: { accept: 'application/json' },
        ...(context?.signal !== undefined ? { signal: context.signal } : {}),
      })
      if (response.status < 200 || response.status >= 300) {
        return { sourceId: this.id, cards: [], error: `SkillHub 返回 HTTP ${response.status}` }
      }
      const payload = asRecord(JSON.parse(response.text) as unknown)
      const data = asRecord(payload.data)
      const rows = Array.isArray(data.skills) ? data.skills : []
      const cards = rows.map(raw => {
        const item = mapSkillHubItem(raw)
        const card = this.cardOf(item)
        /*
          服务端已按分类过滤，但条目自带的 `category` 是它的一级分类
          （例如 Pay Skill 里的条目 category 仍是 education）。
          这里把分类标记成当前筛选值，界面按卡片 category 二次过滤时才不会把它们全丢掉。
        */
        if (query.category !== undefined && query.category !== '') card.category = query.category
        // 详情要用原始条目（version / publisher / homepage），随卡片一起缓存。
        this.items.set(card.ref.id, item)
        return card
      })
      for (const card of cards) this.cards.set(card.ref.id, card)
      const total = Number(data.total) || cards.length
      // 还有下一页才给游标，避免滚动到底后继续空转请求。
      const hasMore = cards.length >= pageSize && page * pageSize < total
      return {
        sourceId: this.id,
        cards,
        total,
        ...(hasMore ? { cursor: String(page + 1) } : {}),
      }
    } catch (error) {
      return { sourceId: this.id, cards: [], error: error instanceof Error ? error.message : String(error) }
    }
  }

  /** 技能页 HTML 里提取到的开发者主页缓存（同一技能只抓一次）。 */
  private readonly authorUrls = new Map<string, string>()
  /** SKILL.md 正文缓存：同一技能的概述只下载一次。 */
  private readonly readmes = new Map<string, string>()

  /**
   * 取技能的 SKILL.md 作为「概述」。
   *
   * SkillHub 的搜索接口不返回正文，但技能页 JSON-LD 暴露了文件下载接口：
   * `/api/v1/skills/<slug>/file?path=SKILL.md[&version=]`（302 到对象存储）。
   * 未安装与已安装的技能都能用，装之前就能看到完整介绍。
   */
  private async fetchReadme(item: SkillHubItem, signal?: AbortSignal): Promise<string | undefined> {
    if (item.slug === '') return undefined
    const key = `${item.slug}@${item.version}`
    const cached = this.readmes.get(key)
    if (cached !== undefined) return cached
    const params = new URLSearchParams({ path: 'SKILL.md' })
    if (item.version !== '') params.set('version', item.version)
    try {
      const response = await httpGet(
        `${API_BASE}/api/v1/skills/${encodeURIComponent(item.slug)}/file?${params.toString()}`,
        { headers: { accept: 'text/markdown,text/plain,*/*' }, ...(signal !== undefined ? { signal } : {}) },
      )
      if (response.status < 200 || response.status >= 300) return undefined
      const body = stripFrontmatter(response.text)
      if (body === '') return undefined
      this.readmes.set(key, body)
      return body
    } catch {
      return undefined
    }
  }

  /**
   * 从技能网页里取开发者主页地址。
   *
   * 接口只给 api 域名的 `homepage` 和 publisher 名称，没有主页字段；
   * 技能页是服务端渲染的，HTML 里有 `/user/<id>`（或 `/org/<id>`）链接。
   * 抓取失败不影响详情展示，退回技能页。
   */
  private async resolveAuthorUrl(webUrl: string, refId: string): Promise<string | undefined> {
    const cached = this.authorUrls.get(refId)
    if (cached !== undefined) return cached
    try {
      const response = await fetch(webUrl, { signal: AbortSignal.timeout(8000) })
      if (!response.ok) return undefined
      const html = await response.text()
      const match = /href="(\/(?:user|org)\/[A-Za-z0-9_-]+)"/.exec(html)
      if (match === null || match[1] === undefined) return undefined
      const url = `https://skillhub.cn${match[1]}`
      this.authorUrls.set(refId, url)
      return url
    } catch {
      return undefined
    }
  }

  async detail(ref: ResourceRef, context?: SourceContext): Promise<ResourceDetail | undefined> {
    let found = this.cards.get(ref.id)
    if (found === undefined) {
      const result = await this.list({ text: ref.id.split('/').pop() ?? ref.id, limit: 20 }, context)
      found = result.cards.find(card => card.ref.id === ref.id)
        ?? result.cards.find(card => card.ref.id.endsWith(`/${ref.id}`))
      if (found !== undefined) this.cards.set(ref.id, found)
    }
    if (found === undefined) return undefined
    const item = this.items.get(ref.id)
    const readme = item === undefined ? undefined : await this.fetchReadme(item, context?.signal)
    return {
      ...found,
      ...(readme !== undefined ? { readme } : {}),
      files: [],
      dependencies: [],
      ...(item !== undefined && item.version !== '' ? { version: item.version } : {}),
      ...(item !== undefined ? { stars: item.stars } : {}),
      ...(item !== undefined && item.authorName !== '' ? { author: item.authorName } : {}),
      ...(item !== undefined && item.authorVerified ? { authorVerified: true } : {}),
      ...(item !== undefined && item.homepage !== '' ? { homepage: item.homepage } : {}),
      ...(item !== undefined && item.homepage !== ''
        ? await (async (): Promise<{ authorUrl?: string }> => {
            const authorUrl = await this.resolveAuthorUrl(item.homepage, ref.id)
            return authorUrl === undefined ? {} : { authorUrl }
          })()
        : {}),
      // 拿到 SKILL.md 后概述就是真实内容，不再提示「仅市场元数据」。
      warnings: readme === undefined ? ['技能内容在安装时下载，详情页展示的是市场元数据。'] : [],
    }
  }

  /**
   * 下载技能 zip。
   *
   * 只走直连：zip 是二进制，`ctx.web.fetch` 会把正文按文本解码，解出来的字节
   * 与原始包不一致。直连不可用时如实报错，不返回损坏的包。
   */
  async download(ref: ResourceRef, context?: SourceContext): Promise<DownloadResult> {
    const fetchImpl = context?.fetchImpl ?? fetch
    const [namespace, slug] = ref.id.includes('/') ? ref.id.split('/', 2) : ['', ref.id]
    const params = new URLSearchParams({ slug: slug ?? ref.id })
    if ((namespace ?? '').length > 0) params.set('namespace', namespace ?? '')
    const response = await fetchImpl(`${API_BASE}/api/v1/download?${params.toString()}`, {
      signal: AbortSignal.timeout(60_000),
    })
    if (!response.ok) throw new Error(`SkillHub 下载失败：HTTP ${response.status}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    return { bytes, filename: `${slug ?? ref.id}.zip` }
  }

  private cardOf(item: SkillHubItem): ResourceCard {
    return {
      ref: { sourceId: this.id, kind: 'skill', id: item.namespace.length > 0 ? `${item.namespace}/${item.slug}` : item.slug },
      kind: 'skill',
      name: item.name || item.slug,
      summary: item.description,
      category: item.category,
      tags: [item.category].filter(value => value.length > 0),
      ...(item.iconUrl !== '' ? { icon: item.iconUrl } : {}),
      downloads: item.downloads,
      license: '见技能页面',
      security: 'unverified',
      installed: false,
    }
  }
}

/** 去掉 SKILL.md 的 YAML frontmatter，只保留正文。 */
export function stripFrontmatter(markdown: string): string {
  if (!markdown.startsWith('---')) return markdown.trim()
  const end = markdown.indexOf('\n---', 3)
  if (end === -1) return markdown.trim()
  const body = markdown.slice(end + 4)
  return body.replace(/^\n+/, '').trim()
}
