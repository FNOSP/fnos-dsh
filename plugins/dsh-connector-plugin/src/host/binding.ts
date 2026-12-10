import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BindingRecord, ExpertRecord, ExpertSkillRef } from '../shared/types.ts'
import type { ConnectorStore } from './store.ts'

interface SkillCandidate {
  name: string
  description: string
  path?: string
  invocation: { modelInvocable: boolean; userInvocable: boolean }
  source: string
  provider: string
  rank: number
  locator: unknown
}

interface AgentContextFace {
  systemPrompt?: {
    section(options: { name: string; order: number; text: string }): () => void
  }
  skills?: {
    registerProvider(create: (control: { signal: AbortSignal; invalidate: () => void }) => {
      name: string
      list(options: unknown): Promise<readonly SkillCandidate[]>
      get(candidate: SkillCandidate, options: unknown): Promise<{ name: string; description: string; content: string; path?: string } | undefined>
    }): () => void
  }
  /**
   * 子作用域取服务必须走 `inject`。
   *
   * agent 作用域的上下文由 `createScope(loopCtx, agent)` 生成，只带父级已注入的
   * 服务；直接读 `agent.ctx.skills` 会报 `cannot get property "skills" without
   * inject`，绑定因此静默失效（实测）。
   */
  inject?: (deps: string[], callback: (scoped: AgentContextFace) => void | (() => void)) => void
  effect?(fn: () => unknown, label?: string): void
}

interface AgentFace {
  id: string
  ctx?: AgentContextFace
}

interface BindingListenerContext {
  on(event: 'agent/created', listener: (payload: { agent: AgentFace }) => void | Promise<void>): () => void
  on(event: 'subagent/start', listener: (info: { id: string }) => void): () => void
  agents?: { get(id: string): AgentFace | undefined }
  subagents?: { namesOf(agent: AgentFace): { self: string; parent?: string } }
}

/** 已绑定 agent 的清理函数。 */
interface BoundAgent {
  agent: AgentFace
  disposers: Array<() => void>
}

/** 专家运行时绑定：在首轮 prompt 入队前注入人格与技能。 */
export class ExpertBinder {
  private readonly bound = new Map<string, BoundAgent>()
  private readonly diagnostics: string[] = []
  private readonly skillBodies = new Map<string, string>()

  constructor(private readonly store: ConnectorStore) {}

  /** 挂载监听器，返回清理函数。 */
  attach(ctx: BindingListenerContext): () => void {
    const disposers: Array<() => void> = []
    disposers.push(ctx.on('agent/created', payload => {
      this.pending.delete(payload.agent.id)
      return this.tryBind(ctx, payload.agent)
    }))
    /*
      `subagent/start` 早于首轮 prompt 入队，但此时刚创建的 agent 未必已经
      `enter`，`agents.get` 可能还是 undefined。两种来源都挂上：`agent/created`
      在 creation 解析前给出 agent，`subagent/start` 兜住 provider 直接发布的情形。
    */
    disposers.push(ctx.on('subagent/start', info => {
      const agent = ctx.agents?.get(info.id)
      if (agent !== undefined) {
        void this.tryBind(ctx, agent)
        return
      }
      // 该子智能体还没发布到 agents 注册表：记下来，等 agent/created 时再试。
      this.pending.add(info.id)
      void this.tryBindPending(ctx)
    }))
    return () => {
      for (const dispose of disposers.splice(0)) dispose()
      for (const entry of this.bound.values()) {
        for (const dispose of entry.disposers.splice(0)) dispose()
      }
      this.bound.clear()
    }
  }

  private async tryBindPending(ctx: BindingListenerContext): Promise<void> {
    for (const id of [...this.pending]) {
      const agent = ctx.agents?.get(id)
      if (agent === undefined) continue
      this.pending.delete(id)
      await this.tryBind(ctx, agent)
    }
  }

  /** 已成功绑定的成员。 */
  boundAgents(): Array<{ agentId: string; expertId: string }> {
    return [...this.bound.keys()].map(agentId => ({ agentId, expertId: this.boundExpert.get(agentId) ?? '' }))
      .filter(item => item.expertId !== '')
  }

  private readonly boundExpert = new Map<string, string>()
  /** 已发布但还没取到 agent 的子智能体，等待 agent/created 补绑。 */
  private readonly pending = new Set<string>()

  /** 最近绑定诊断。 */
  diagnosticsSnapshot(): string[] {
    return [...this.diagnostics]
  }

  private async tryBind(ctx: BindingListenerContext, agent: AgentFace): Promise<void> {
    try {
      if (agent.ctx === undefined) return
      /*
        `namesOf` 内部会校验 agent 的运行时归属：`agent/created` 发出时 agent 可能
        还没被 `enter`，此时会抛 `no active runtime owner`。这不是绑定失败，而是
        时序未到——记入 pending，等 `subagent/start` 或后续时机再试。
      */
      let name: string | undefined
      try {
        name = ctx.subagents?.namesOf(agent)?.self
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        // 两种已知的「时序未到」措辞：都表示 agent 尚未进入运行时，稍后再绑即可。
        if (message.includes('no active runtime owner') || message.includes('exact live caller')) {
          this.pending.add(agent.id)
          return
        }
        throw error
      }
      if (name === undefined || name === '') return
      const binding = this.store.bindingFor(name)
      if (binding === undefined) return
      const expert = this.resolveExpert(binding)
      if (expert === undefined) {
        this.diagnostics.push(`绑定 ${name} 指向的专家不存在`)
        return
      }
      if (this.bound.has(agent.id)) return
      await this.bind(agent, expert)
    } catch (error) {
      this.diagnostics.push(`绑定失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }

  private resolveExpert(binding: BindingRecord): ExpertRecord | undefined {
    if (binding.teamId !== undefined) {
      const team = this.store.teamById(binding.teamId)
      if (team === undefined) return undefined
      return this.store.expertById(team.leadExpertId)
    }
    if (binding.expertId !== undefined) return this.store.expertById(binding.expertId)
    return undefined
  }

  private async bind(agent: AgentFace, expert: ExpertRecord): Promise<void> {
    const context = agent.ctx
    if (context === undefined) return
    const persona = await this.personaOf(expert)
    const text = `# 专家身份：${expert.name}\n\n${persona}\n\n以上专家人格由连接器插件注入，仅影响表达与工作方式，不改变工具、权限与审批边界。`
    const disposers: Array<() => void> = []
    this.bound.set(agent.id, { agent, disposers })
    this.boundExpert.set(agent.id, expert.id)
    const apply = (scoped: AgentContextFace): (() => void) => {
      const local: Array<() => void> = []
      const sectionDispose = scoped.systemPrompt?.section({ name: 'connector:expert', order: 900, text })
      if (sectionDispose !== undefined) local.push(sectionDispose)
      const providerDispose = scoped.skills?.registerProvider(() => ({
        name: 'connector-expert',
        list: async () => expert.skills.map((skill, index) => this.candidateOf(skill, index)),
        get: async candidate => {
          const skill = expert.skills.find(item => item.name === candidate.name)
          if (skill === undefined) return undefined
          return {
            name: skill.name,
            description: skill.description,
            content: await this.skillContent(skill),
            path: join(skill.path, 'SKILL.md'),
          }
        },
      }))
      if (providerDispose !== undefined) local.push(providerDispose)
      disposers.push(...local)
      return () => {
        for (const dispose of local.splice(0)) dispose()
      }
    }
    if (typeof context.inject === 'function') {
      context.inject(['systemPrompt', 'skills'], scoped => apply(scoped))
      return
    }
    apply(context)
  }

  private candidateOf(skill: ExpertSkillRef, index: number): SkillCandidate {
    return {
      name: skill.name,
      description: skill.description,
      invocation: { modelInvocable: true, userInvocable: true },
      source: 'connector-expert',
      provider: 'connector-expert',
      rank: 10_000 + index,
      locator: { path: skill.path },
    }
  }

  private async personaOf(expert: ExpertRecord): Promise<string> {
    const cached = this.skillBodies.get(expert.personaFile)
    if (cached !== undefined) return cached
    try {
      const text = await readFile(expert.personaFile, 'utf8')
      this.skillBodies.set(expert.personaFile, text)
      return text
    } catch {
      return expert.description
    }
  }

  private async skillContent(skill: ExpertSkillRef): Promise<string> {
    const file = join(skill.path, 'SKILL.md')
    const cached = this.skillBodies.get(file)
    if (cached !== undefined) return cached
    try {
      const text = await readFile(file, 'utf8')
      this.skillBodies.set(file, text)
      return text
    } catch {
      return `# ${skill.name}\n\n${skill.description}`
    }
  }
}
