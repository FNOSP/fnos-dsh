import { EXPERT_FEATURE_ENABLED, type ConnectorHub } from './hub.ts'
import type { ResourceKind } from '../shared/types.ts'

type ParameterSpec = {
  type: 'string' | 'number' | 'integer' | 'boolean'
  description?: string
  required?: boolean
  enum?: readonly unknown[]
}

interface ToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
  output: { schema: Record<string, unknown>; render(args: Record<string, unknown>, value: unknown): Array<{ type: 'text'; text: string }> }
  execute(args: Record<string, unknown>, exec: ToolExecutionFace): Promise<unknown>
}

interface ToolExecutionFace {
  agent?: AgentFace
  signal?: AbortSignal
}

interface AgentFace {
  id: string
}

interface SubagentFace {
  startActivation(spec: Record<string, unknown>): Promise<{ childId: string; name: string }>
}

interface ToolsFace {
  register(definition: ToolDefinition): () => void
}

interface ToolsContext {
  tools: ToolsFace
  subagents?: SubagentFace
}

function compile(parameters: Record<string, ParameterSpec>): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  const required: string[] = []
  for (const [name, spec] of Object.entries(parameters)) {
    const node: Record<string, unknown> = { type: spec.type }
    if (spec.description !== undefined) node.description = spec.description
    if (spec.enum !== undefined) node.enum = [...spec.enum]
    properties[name] = node
    if (spec.required === true) required.push(name)
  }
  return required.length > 0 ? { type: 'object', properties, required, additionalProperties: false } : { type: 'object', properties, additionalProperties: false }
}

function defineTool(options: {
  name: string
  description: string
  parameters: Record<string, ParameterSpec>
  execute(args: Record<string, unknown>, exec: ToolExecutionFace): Promise<unknown>
  render(value: unknown): string
}): ToolDefinition {
  return {
    name: options.name,
    description: options.description,
    parameters: compile(options.parameters),
    output: {
      schema: {},
      render(_args, value) {
        return [{ type: 'text', text: options.render(value) }]
      },
    },
    execute: (args, exec) => options.execute(args, exec),
  }
}

/** 注册连接器模型工具。 */
export function registerConnectorTools(ctx: ToolsContext, hub: ConnectorHub): () => void {
  const disposers: Array<() => void> = []
  const register = (definition: ToolDefinition) => {
    disposers.push(ctx.tools.register(definition))
  }

  register(defineTool({
    name: 'connector_list',
    description: '列出连接器市场资源（支持关键词、分类、来源过滤）。kind 支持 skill / mcp / expert / team；返回统一卡片（名称、摘要、版本、来源与安装状态）。',
    parameters: {
      kind: { type: 'string', required: true, enum: ['skill', 'mcp', 'expert', 'team'], description: '资源类型' },
      query: { type: 'string', description: '关键词' },
      category: { type: 'string', description: '分类' },
      sourceId: { type: 'string', description: '限定来源 id' },
      limit: { type: 'number', description: '返回条数，默认 30' },
    },
    execute: async args => hub.list({
      kind: args.kind as ResourceKind,
      ...(typeof args.query === 'string' ? { query: args.query } : {}),
      ...(typeof args.category === 'string' ? { category: args.category } : {}),
      ...(typeof args.sourceId === 'string' ? { sourceId: args.sourceId } : {}),
      ...(typeof args.limit === 'number' ? { limit: args.limit } : {}),
    }),
    render: value => {
      const result = value as { cards: Array<{ name: string; summary: string; ref: { kind: string; id: string }; installed: boolean }>; errors: Array<{ sourceId: string; message: string }> }
      const lines = [`找到 ${result.cards.length} 条资源`]
      for (const card of result.cards.slice(0, 30)) lines.push(`- [${card.ref.kind}] ${card.name} (${card.ref.id})${card.installed ? ' · 已安装' : ''}：${card.summary}`)
      for (const error of result.errors) lines.push(`! ${error.sourceId}: ${error.message}`)
      return lines.join('\n')
    },
  }))

  register(defineTool({
    name: 'connector_install',
    description: '安装连接器市场中的资源。技能需要 targets（技能根 id，省略则使用默认全局目录 <DSH_HOME>/skills）；专家/团队/MCP 可直接安装。',
    parameters: {
      kind: { type: 'string', required: true, enum: ['skill', 'mcp', 'expert', 'team'] },
      sourceId: { type: 'string', required: true },
      id: { type: 'string', required: true },
      version: { type: 'string' },
      targets: { type: 'string', description: '技能根 id，逗号分隔，例如 dsh,agents' },
      force: { type: 'boolean', description: '确认覆盖本地修改' },
    },
    execute: async args => hub.install({
      ref: {
        sourceId: String(args.sourceId),
        kind: args.kind as ResourceKind,
        id: String(args.id),
        ...(typeof args.version === 'string' ? { version: args.version } : {}),
      },
      ...(typeof args.targets === 'string' ? { targets: args.targets.split(',').map(item => item.trim()).filter(Boolean) } : {}),
      ...(args.force === true ? { force: true } : {}),
    }),
    render: value => {
      const artifact = value as { name: string; kind: string; path?: string; target?: string }
      return `已安装 ${artifact.kind}：${artifact.name}${artifact.path !== undefined ? `\n路径：${artifact.path}` : ''}${artifact.target !== undefined ? `\n目标：${artifact.target}` : ''}`
    },
  }))

  register(defineTool({
    name: 'connector_uninstall',
    description: '卸载连接器资源。技能与专家会删除对应目录；MCP 只移除注册项；用户修改过的资源需要 force=true。',
    parameters: {
      kind: { type: 'string', required: true, enum: ['skill', 'mcp', 'expert', 'team'] },
      sourceId: { type: 'string', required: true },
      id: { type: 'string', required: true },
      force: { type: 'boolean' },
    },
    execute: async args => hub.uninstall({
      ref: { sourceId: String(args.sourceId), kind: args.kind as ResourceKind, id: String(args.id) },
      ...(args.force === true ? { force: true } : {}),
    }),
    render: value => {
      const result = value as { removed: boolean; artifact?: { name: string } }
      return result.removed ? `已卸载：${result.artifact?.name ?? ''}` : '未找到安装记录'
    },
  }))

  register(defineTool({
    name: 'connector_installed',
    description: '读取连接器已安装资源。可按 kind 过滤；返回来源、版本、哈希、路径与用户修改标记。',
    parameters: {
      kind: { type: 'string', enum: ['skill', 'mcp', 'expert', 'team'] },
    },
    execute: async args => hub.installed(args.kind as ResourceKind | undefined),
    render: value => {
      const rows = value as Array<{ name: string; kind: string; version?: string; sourceId: string; userModified?: boolean; path?: string }>
      if (rows.length === 0) return '没有已安装资源'
      return [`已安装 ${rows.length} 项`, ...rows.map(row => `- [${row.kind}] ${row.name}${row.version !== undefined ? ` v${row.version}` : ''} · ${row.sourceId}${row.userModified === true ? ' · 用户已修改' : ''}${row.path !== undefined ? `\n  ${row.path}` : ''}`)].join('\n')
    },
  }))

  // 专家功能暂时关闭时不暴露派工工具，避免模型调用到一个没有数据的子系统。
  if (EXPERT_FEATURE_ENABLED) register(defineTool({
    name: 'connector_dispatch',
    description: '按团队或专家派工：启动一个带专家人格与专家技能的子智能体。',
    parameters: {
      name: { type: 'string', required: true, description: '子智能体名称，也是专家绑定的名称' },
      prompt: { type: 'string', required: true, description: '首轮任务说明' },
      expertId: { type: 'string', description: '专家 id；与 teamId 二选一' },
      teamId: { type: 'string', description: '团队 id；使用团队 lead 专家' },
      cwd: { type: 'string', description: '工作目录' },
    },
    execute: async (args, exec) => {
      const name = String(args.name)
      const expertId = typeof args.expertId === 'string' ? args.expertId : undefined
      const teamId = typeof args.teamId === 'string' ? args.teamId : undefined
      if (expertId === undefined && teamId === undefined) throw new Error('expertId 与 teamId 至少提供一个')
      await hub.store.bind({ targetName: name, ...(expertId !== undefined ? { expertId } : {}), ...(teamId !== undefined ? { teamId } : {}), createdAt: Date.now() })
      const subagents = ctx.subagents
      if (subagents === undefined) throw new Error('子智能体服务不可用')
      if (exec.agent === undefined) throw new Error('当前工具调用没有可用的主智能体')
      const controller = new AbortController()
      const activation = await subagents.startActivation({
        provider: 'spawn',
        label: name,
        name,
        prompt: [{ type: 'text', text: String(args.prompt) }],
        parent: exec.agent,
        signal: exec.signal ?? controller.signal,
        delivery: 'parent',
        ...(typeof args.cwd === 'string' ? { cwd: args.cwd } : {}),
      })
      return { name: activation.name, childId: activation.childId }
    },
    render: value => {
      const result = value as { name: string; childId: string }
      return `已启动专家子智能体：${result.name}（${result.childId}）`
    },
  }))

  return () => {
    for (const dispose of disposers.splice(0)) dispose()
  }
}
