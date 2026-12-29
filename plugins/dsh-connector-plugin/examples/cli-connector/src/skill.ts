/**
 * 示例技能注入：把包内 `skills/example-cli/SKILL.md` 通过 `ctx.skills.registerProvider` 暴露给 DSH。
 *
 * 独立的 CLI 连接器插件包可以随包附带一个入口 skill，告诉模型何时使用该 CLI
 * 以及如何按绝对路径调用；这里只依赖结构化类型，避免额外引入 skill 包依赖。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ENTRY = fileURLToPath(new URL('../skills/example-cli/SKILL.md', import.meta.url))
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u
const PROVIDER = 'example-cli-connector'
const RANK = 600

/** 技能目录条目（与官方 SkillCandidate 结构一致）。 */
export interface ExampleSkillCandidate {
  readonly name: string
  readonly description: string
  readonly invocation: { readonly modelInvocable: boolean; readonly userInvocable: boolean }
  readonly provider: string
  readonly source: 'bundled'
  readonly rank: number
  readonly locator: string
  readonly resourceBase: { readonly kind: 'opaque'; readonly description: string }
}

/** 加载后的技能定义（与官方 SkillDefinition 结构一致）。 */
export interface ExampleSkillDefinition {
  readonly name: string
  readonly description: string
  readonly invocation: { readonly modelInvocable: boolean; readonly userInvocable: boolean }
  readonly provider: string
  readonly source: 'bundled'
  readonly resourceBase: { readonly kind: 'opaque'; readonly description: string }
  readonly content: string
}

/** `ctx.skills` 的最小结构面。 */
export interface SkillsFace {
  registerProvider(factory: (control: { invalidate(): void }) => ExampleSkillProvider): () => void
}

function readSkill(): { name: string; description: string; content: string } {
  const raw = readFileSync(ENTRY, 'utf8')
  const match = FRONTMATTER.exec(raw)
  if (match === null || match[1] === undefined) throw new Error(`example-cli-connector: ${ENTRY} has no YAML frontmatter`)
  const field = (key: string): string => {
    const line = match[1]?.split(/\r?\n/u).find(item => item.startsWith(`${key}:`))
    return (line?.slice(key.length + 1).trim() ?? '').replace(/^"(.*)"$/u, '$1')
  }
  const name = field('name')
  const description = field('description')
  if (name === '' || description === '') throw new Error(`example-cli-connector: ${ENTRY} needs a skill name and description`)
  return { name, description, content: raw.slice(match[0].length).trim() }
}

/** 随包附带的示例技能提供者。 */
export class ExampleSkillProvider {
  readonly name = PROVIDER
  private readonly skill = readSkill()

  list(): Promise<readonly ExampleSkillCandidate[]> {
    return Promise.resolve([{
      name: this.skill.name,
      description: this.skill.description,
      invocation: { modelInvocable: true, userInvocable: true },
      provider: PROVIDER,
      source: 'bundled',
      rank: RANK,
      locator: ENTRY,
      resourceBase: { kind: 'opaque' as const, description: 'Example CLI connector packaged skill.' },
    }])
  }

  get(): Promise<ExampleSkillDefinition> {
    return Promise.resolve({
      name: this.skill.name,
      description: this.skill.description,
      invocation: { modelInvocable: true, userInvocable: true },
      provider: PROVIDER,
      source: 'bundled',
      resourceBase: { kind: 'opaque', description: 'Example CLI connector packaged skill.' },
      content: this.skill.content,
    })
  }
}
