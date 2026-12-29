import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { ResourceCard, ResourceDetail, ResourceRef } from '../../shared/types.ts'
import type { MarketSourceAdapter, SourceContext, SourceListResult } from './types.ts'
import { readExpertPackage, type PackageReadResult } from '../readers/expert-package.ts'
import { connectorHome, packageRoot } from '../paths.ts'

interface LocalEntry {
  id: string
  path: string
  result: PackageReadResult
}

/** 内置精选 + 用户本地专家包目录。 */
export class LocalExpertSource implements MarketSourceAdapter {
  readonly id = 'local-experts'
  private readonly entries = new Map<string, LocalEntry>()
  private readonly builtinRoot = join(packageRoot(), 'assets', 'experts')

  descriptor() {
    return {
      id: this.id,
      name: '专家精选与本地包',
      description: '内置原创专家，以及 ~/.dsh/connector/library 下的本地专家/团队包。',
      kinds: ['expert' as const, 'team' as const],
      mode: 'user-import' as const,
      endpoint: this.builtinRoot,
      enabled: true,
      builtin: true,
      license: '内置专家随插件以 Apache-2.0 提供；本地包按用户来源许可',
    }
  }

  async list(query: { text?: string; limit?: number }, context?: SourceContext): Promise<SourceListResult> {
    // 该来源同时提供 expert 与 team；未指定 kind 时两者都返回。
    const wanted = context?.kind
    const roots = [
      { idPrefix: 'builtin', root: this.builtinRoot },
      { idPrefix: 'local', root: connectorHome('library') },
    ]
    const cards: ResourceCard[] = []
    const errors: string[] = []
    for (const { idPrefix, root } of roots) {
      let entries
      try {
        entries = await readdir(root, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        if (!entry.isFile() && !entry.isDirectory()) continue
        if (entry.isFile() && !entry.name.endsWith('.md')) continue
        const absolute = join(root, entry.name)
        const id = `${idPrefix}:${entry.name.replace(/\.md$/, '')}`
        try {
          const result = await readExpertPackage(absolute)
          this.entries.set(id, { id, path: absolute, result })
          const card = this.cardOf(id, result)
          if (wanted !== undefined && card.kind !== wanted) continue
          if (query.text === undefined || query.text.trim() === '' || `${card.name} ${card.summary}`.includes(query.text.trim())) {
            cards.push(card)
          }
        } catch (error) {
          errors.push(`${entry.name}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }
    return { sourceId: this.id, cards, total: cards.length, ...(errors.length > 0 ? { error: errors.join('; ') } : {}) }
  }

  async detail(ref: ResourceRef): Promise<ResourceDetail | undefined> {
    let entry = this.entries.get(ref.id)
    if (entry === undefined) {
      await this.list({})
      entry = this.entries.get(ref.id)
    }
    if (entry === undefined) return undefined
    const card = this.cardOf(entry.id, entry.result)
    if (entry.result.kind === 'expert') {
      return {
        ...card,
        readme: entry.result.expert.persona,
        files: entry.result.files.map(file => ({ path: file })),
        targets: [],
      }
    }
    return {
      ...card,
      readme: entry.result.team.lead.persona,
      files: entry.result.files.map(file => ({ path: file })),
      dependencies: [entry.result.team.lead.name, ...entry.result.team.members.map(member => member.name)],
    }
  }

  /** 安装器读取原始包目录。 */
  packageOf(ref: ResourceRef): LocalEntry | undefined {
    return this.entries.get(ref.id)
  }

  private cardOf(id: string, result: PackageReadResult): ResourceCard {
    if (result.kind === 'expert') {
      return {
        ref: { sourceId: this.id, kind: 'expert', id },
        kind: 'expert',
        name: result.expert.name,
        summary: result.expert.description,
        category: result.expert.profession ?? '专家',
        tags: result.expert.skills.map(skill => skill.name),
        license: '随来源包',
        security: id.startsWith('builtin:') ? 'trusted' : 'unverified',
        installed: false,
        extra: { packagePath: result.root },
      }
    }
    return {
      ref: { sourceId: this.id, kind: 'team', id },
      kind: 'team',
      name: result.team.name,
      summary: result.team.description,
      category: '专家团',
      tags: [result.team.lead.name, ...result.team.members.map(member => member.name)],
      license: '随来源包',
      security: id.startsWith('builtin:') ? 'trusted' : 'unverified',
      installed: false,
      extra: { packagePath: result.root },
    }
  }
}
