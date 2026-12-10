import type { DeclarativeSourceDefinition, ResourceCard, ResourceDetail, ResourceRef } from '../../shared/types.ts'
import type { DownloadResult, MarketSourceAdapter, SourceContext, SourceListResult } from './types.ts'
import { httpGet } from '../http.ts'

/** 读取 JSONPath 子集：`$`、`.key`、`[index]`。 */
export function readJsonPath(value: unknown, path: string): unknown {
  if (path === '' || path === '$') return value
  const tokens = path.replace(/^\$/, '').replace(/^\./, '').split(/[.[\]]/).filter(token => token !== '')
  let current: unknown = value
  for (const token of tokens) {
    if (Array.isArray(current)) {
      const index = Number(token)
      current = Number.isInteger(index) ? current[index] : undefined
    } else if (typeof current === 'object' && current !== null) {
      current = (current as Record<string, unknown>)[token]
    } else {
      return undefined
    }
    if (current === undefined) return undefined
  }
  return current
}

function fillTemplate(template: string, ref: ResourceRef): string {
  return template
    .replaceAll('{id}', encodeURIComponent(ref.id))
    .replaceAll('{version}', encodeURIComponent(ref.version ?? 'latest'))
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value)
}

/** 声明式 JSON 来源适配器。 */
export class DeclarativeSource implements MarketSourceAdapter {
  private readonly cards = new Map<string, ResourceCard>()

  constructor(private readonly definition: DeclarativeSourceDefinition) {}

  descriptor() {
    return {
      id: this.definition.id,
      name: this.definition.name,
      kinds: this.definition.kinds,
      mode: this.definition.mode,
      enabled: true,
      builtin: false,
      ...(this.definition.description !== undefined ? { description: this.definition.description } : {}),
      ...(this.definition.list?.url !== undefined ? { endpoint: this.definition.list.url } : {}),
      ...(this.definition.license !== undefined ? { license: this.definition.license } : {}),
      ...(this.definition.homepage !== undefined ? { homepage: this.definition.homepage } : {}),
    }
  }

  async list(query: { text?: string; limit?: number }, context?: SourceContext): Promise<SourceListResult> {
    const list = this.definition.list
    if (list === undefined) return { sourceId: this.definition.id, cards: [], error: '声明式来源未配置 list' }
    try {
      const response = await httpGet(list.url, {
        headers: { accept: 'application/json' },
        ...(context?.signal !== undefined ? { signal: context.signal } : {}),
      })
      if (response.status < 200 || response.status >= 300) {
        return { sourceId: this.definition.id, cards: [], error: `HTTP ${response.status}` }
      }
      const payload = JSON.parse(response.text) as unknown
      const rows = readJsonPath(payload, list.items)
      const cards: ResourceCard[] = []
      if (Array.isArray(rows)) {
        for (const row of rows) {
          const card = this.cardOf(row, query.text)
          if (card !== undefined) {
            this.cards.set(card.ref.id, card)
            cards.push(card)
          }
        }
      }
      return { sourceId: this.definition.id, cards, total: cards.length }
    } catch (error) {
      return { sourceId: this.definition.id, cards: [], error: error instanceof Error ? error.message : String(error) }
    }
  }

  async detail(ref: ResourceRef, context?: SourceContext): Promise<ResourceDetail | undefined> {
    const base = this.cards.get(ref.id)
    if (base === undefined) return undefined
    const detailUrl = this.definition.detail?.url
    if (detailUrl === undefined) return { ...base, files: [] }
    try {
      const response = await httpGet(fillTemplate(detailUrl, ref), {
        headers: { accept: 'application/json' },
        ...(context?.signal !== undefined ? { signal: context.signal } : {}),
      })
      if (response.status < 200 || response.status >= 300) return { ...base, files: [] }
      const payload = JSON.parse(response.text) as unknown
      const record = typeof payload === 'object' && payload !== null ? payload as Record<string, unknown> : {}
      return {
        ...base,
        ...(asString(record.readme ?? record.description) !== '' ? { readme: asString(record.readme ?? record.description) } : {}),
        ...(asString(record.homepage) !== '' ? { homepage: asString(record.homepage) } : {}),
        files: [],
      }
    } catch {
      return { ...base, files: [] }
    }
  }

  async download(ref: ResourceRef, context?: SourceContext): Promise<DownloadResult> {
    const download = this.definition.download
    if (download === undefined) throw new Error('声明式来源未配置 download')
    const response = await (context?.fetchImpl ?? fetch)(fillTemplate(download.url, ref), {
      signal: context?.signal ?? AbortSignal.timeout(60_000),
    })
    if (!response.ok) throw new Error(`下载失败：HTTP ${response.status}`)
    return { bytes: new Uint8Array(await response.arrayBuffer()), filename: `${ref.id}.zip` }
  }

  private cardOf(row: unknown, text: string | undefined): ResourceCard | undefined {
    const map = this.definition.list?.map
    if (map === undefined) return undefined
    const id = asString(readJsonPath(row, map.id ?? '$.id'))
    if (id === '') return undefined
    const name = asString(readJsonPath(row, map.name ?? '$.name')) || id
    const summary = asString(readJsonPath(row, map.summary ?? '$.description'))
    if (text !== undefined && text.trim() !== '' && !`${name} ${summary}`.includes(text.trim())) return undefined
    const kind = this.definition.kinds[0]
    if (kind === undefined) return undefined
    return {
      ref: { sourceId: this.definition.id, kind, id, ...(asString(readJsonPath(row, map.version ?? '$.version')) !== '' ? { version: asString(readJsonPath(row, map.version ?? '$.version')) } : {}) },
      kind,
      name,
      summary,
      ...(asString(readJsonPath(row, map.category ?? '$.category')) !== '' ? { category: asString(readJsonPath(row, map.category ?? '$.category')) } : {}),
      ...(asString(readJsonPath(row, map.license ?? '$.license')) !== '' || this.definition.license !== undefined
        ? { license: asString(readJsonPath(row, map.license ?? '$.license')) || this.definition.license }
        : {}),
      security: 'unverified',
      installed: false,
    }
  }
}
