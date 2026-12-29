import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ConnectorStore } from '../../src/host/store.ts'
import { ExpertBinder } from '../../src/host/binding.ts'
import { McpInstaller } from '../../src/host/installers/mcp.ts'

const directories: string[] = []

afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

// 绑定监听随 `EXPERT_FEATURE_ENABLED` 关闭；用例本身直接驱动 ExpertBinder，与开关无关，
// 因此保持启用——它验证的是绑定器的实现正确性。
describe('专家运行时绑定', () => {
  it('在 agent 创建时注入人格与技能', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-connector-bind-'))
    directories.push(directory)
    const personaFile = join(directory, 'role.md')
    await writeFile(personaFile, '你是运维专家。', 'utf8')
    const store = new ConnectorStore(join(directory, 'state.json'))
    await store.load()
    await store.upsertExpert({
      id: 'ops',
      name: '运维',
      description: '运维专家',
      sourceId: 'test',
      path: directory,
      personaFile,
      skills: [],
      installedAt: 1,
    })
    await store.bind({ targetName: 'lead', expertId: 'ops', createdAt: 1 })
    const binder = new ExpertBinder(store)
    const listeners = new Map<string, (...args: never[]) => unknown>()
    const sections: Array<{ name: string; text: string }> = []
    let providerRegistered = false
    // agent 作用域的上下文只提供 `inject`：直接读 ctx.skills 在真实 DSH 里会抛
    // `cannot get property "skills" without inject`，这里按真实形态建模。
    const agent = {
      id: 'agent-child',
      ctx: {
        inject: (_deps: string[], callback: (scoped: never) => unknown) => {
          callback(<never>{
            systemPrompt: { section: (options: { name: string; text: string }) => { sections.push(options); return () => undefined } },
            skills: { registerProvider: () => { providerRegistered = true; return () => undefined } },
          })
        },
      },
    }
    const dispose = binder.attach({
      on: (event, listener) => { listeners.set(event, listener as never); return () => undefined },
      agents: { get: () => agent },
      subagents: { namesOf: () => ({ self: 'lead' }) },
    })
    await (listeners.get('agent/created') as unknown as (payload: { agent: typeof agent }) => Promise<void>)({ agent })
    expect(providerRegistered).toBe(true)
    expect(sections[0]?.text).toContain('你是运维专家。')
    dispose()
  })
})

describe('绑定时的运行时归属时序', () => {
  it('namesOf 抛 no active runtime owner 时不记为失败，等后续时机补绑', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-connector-race-'))
    directories.push(directory)
    const personaFile = join(directory, 'role.md')
    await writeFile(personaFile, '你是运维专家。', 'utf8')
    const store = new ConnectorStore(join(directory, 'state.json'))
    await store.load()
    await store.upsertExpert({
      id: 'ops', name: '运维', description: '运维专家', sourceId: 'test',
      path: directory, personaFile, skills: [], installedAt: 1,
    })
    await store.bind({ targetName: 'lead', expertId: 'ops', createdAt: 1 })
    const binder = new ExpertBinder(store)
    const listeners = new Map<string, (...args: never[]) => unknown>()
    let calls = 0
    const agent = { id: 'agent-race', ctx: { inject: () => undefined } }
    binder.attach({
      on: (event, listener) => { listeners.set(event, listener as never); return () => undefined },
      agents: { get: () => agent },
      subagents: {
        namesOf: () => {
          calls += 1
          // 第一次调用模拟 agent 尚未 enter 的时序。
          if (calls === 1) throw new Error('subagent tree access requires the exact live caller')
          return { self: 'lead' }
        },
      },
    })
    await (listeners.get('agent/created') as unknown as (payload: { agent: typeof agent }) => Promise<void>)({ agent })
    // 时序未到的报错不应被记成绑定失败。
    expect(binder.diagnosticsSnapshot()).toHaveLength(0)
  })
})

describe('MCP 安装器', () => {
  it('注册、恢复与卸载', async () => {
    const registered = new Map<string, Record<string, unknown>>()
    const manager = {
      register(name: string, entry: Record<string, unknown>) {
        registered.set(name, entry)
        return () => registered.delete(name)
      },
      list: () => [...registered.keys()].map(name => ({
        name,
        configured: true,
        status: { state: 'closed' as const, result: { closeConfirmed: true } },
      })),
    }
    const installer = new McpInstaller()
    installer.attach(manager)
    const artifact = await installer.install(
      { sourceId: 'test', kind: 'mcp', id: 'demo/server' },
      { transport: 'stdio', command: 'node', args: ['server.js'] },
      { name: 'demo-server' },
    )
    expect(registered.get('demo-server')).toMatchObject({ transport: 'stdio', command: 'node' })
    installer.uninstall(artifact)
    expect(registered.has('demo-server')).toBe(false)
  })
})
