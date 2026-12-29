/**
 * 外部 agent 技能提供者。
 *
 * DSH 原生技能发现覆盖 `<DSH_HOME>/skills` 与 `~/.agents/skills`。其余 agent
 * 目录（`~/.qwen/skills`、`~/.claude/skills`、`~/.codebuddy/skills` 等）只在
 * 连接器已安装列表里可见，DSH Agent 本身拿不到。
 *
 * 这里通过 `ctx.skills.registerProvider()` 注册一个只读提供者：
 * - 扫描所有非原生技能根；
 * - 跳过停用条目、原生技能、同名冲突；
 * - `get` 时才读取 SKILL.md 正文，保持列表轻量；
 * - 技能目录变化由 DSH catalog 重新发现，不在插件里复制内容。
 *
 * @module dsh-connector/host/skill-provider
 */
import { readFile, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseFrontmatter } from './readers/expert-package.ts'
import { scanInstalledSkills } from './skill-scan.ts'
import { skillRoots } from './paths.ts'

export interface SkillProviderControlLike {
  readonly signal: AbortSignal
  readonly invalidate: () => void
}

export interface SkillCandidateLike {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly invocation: { readonly modelInvocable: boolean; readonly userInvocable: boolean }
  readonly source: string
  readonly provider: string
  readonly path?: string
  readonly resourceBase?: { readonly kind: 'directory'; readonly path: string }
  readonly rank: number
  readonly locator: unknown
  readonly metadata?: Readonly<Record<string, unknown>>
}

export interface SkillDefinitionLike extends SkillCandidateLike {
  readonly content: string
}

export interface SkillProviderLike {
  readonly name: string
  readonly list: (options: { readonly cwd?: string; readonly signal?: AbortSignal }) => Promise<readonly SkillCandidateLike[]>
  readonly get: (candidate: SkillCandidateLike, options: { readonly cwd?: string; readonly signal?: AbortSignal }) => Promise<SkillDefinitionLike | undefined>
}

export interface SkillsServiceLike {
  registerProvider(create: (control: SkillProviderControlLike) => SkillProviderLike): () => void
}

/** 原生技能根：DSH skills 根与跨 agent 标准 `.agents/skills`。 */
function nativeSkillRoots(): string[] {
  return [
    skillRoots().find(root => root.id === 'dsh')?.path,
    join(homedir(), '.agents', 'skills'),
  ].filter((path): path is string => path !== undefined && path !== '')
}

async function isInsideNative(path: string, nativeRoots: string[]): Promise<boolean> {
  const real = await realpath(path).catch(() => path)
  for (const root of nativeRoots) {
    const nativeReal = await realpath(root).catch(() => root)
    if (real === nativeReal || real.startsWith(`${nativeReal}/`)) return true
  }
  return false
}

/** 外部技能提供者工厂。 */
export class ExternalAgentsSkillProvider implements SkillProviderLike {
  readonly name = 'dsh-connector-external-agents'

  // 控制只用于失效，不需要保存；DSH 在注册/卸载时调用 disposer。
  constructor(_control: SkillProviderControlLike) {}

  async list(_options: { readonly cwd?: string; readonly signal?: AbortSignal }): Promise<readonly SkillCandidateLike[]> {
    const native = nativeSkillRoots()
    const scanned = await scanInstalledSkills({ dedupe: false })
    // 原生技能名占位：外部同名技能不注入，避免 DSH 名称冲突。
    const nativeNames = new Set<string>()
    for (const skill of scanned) {
      if (await isInsideNative(skill.path, native)) nativeNames.add(skill.name)
    }
    const seenReal = new Set<string>()
    const candidates: SkillCandidateLike[] = []
    for (const skill of scanned) {
      if (skill.disabled) continue
      if (nativeNames.has(skill.name)) continue
      if (await isInsideNative(skill.path, native)) continue
      const real = await realpath(skill.path).catch(() => skill.path)
      if (seenReal.has(`${skill.name}\u0000${real}`)) continue
      seenReal.add(`${skill.name}\u0000${real}`)
      candidates.push({
        name: skill.name,
        description: skill.description,
        invocation: { modelInvocable: true, userInvocable: true },
        source: 'custom',
        provider: this.name,
        path: skill.path,
        rank: 0,
        locator: { path: skill.path },
        metadata: {
          rootId: skill.rootId,
          rootLabel: skill.rootLabel,
          ...(skill.version !== undefined ? { version: skill.version } : {}),
          ...(skill.author !== undefined ? { author: skill.author } : {}),
        },
      })
    }
    return candidates.sort((a, b) => a.name.localeCompare(b.name))
  }

  async get(candidate: SkillCandidateLike, _options: { readonly cwd?: string; readonly signal?: AbortSignal }): Promise<SkillDefinitionLike | undefined> {
    const path = candidate.path
    if (path === undefined) return undefined
    const file = path.endsWith('.md') ? path : join(path, 'SKILL.md')
    let text: string
    try {
      text = await readFile(file, 'utf8')
    } catch {
      return undefined
    }
    const { body } = parseFrontmatter(text)
    return {
      ...candidate,
      content: body,
      resourceBase: { kind: 'directory', path },
    }
  }
}
