import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { scanInstalledSkills } from '../../src/host/skill-scan.ts'
import { ConnectorStore } from '../../src/host/store.ts'
import { ConnectorHub, EXPERT_FEATURE_ENABLED } from '../../src/host/hub.ts'

const directories: string[] = []

afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

describe('本地技能扫描', () => {
  it('识别目录形态与平铺文件形态', async () => {
    const home = await mkdtemp(join(tmpdir(), 'dsh-scan-home-'))
    directories.push(home)
    // 扫描范围是各 agent 的全局技能根；`.agents/skills` 是跨 agent 共享的那个。
    const root = join(home, '.agents', 'skills')
    await mkdir(join(root, 'alpha'), { recursive: true })
    await writeFile(join(root, 'alpha', 'SKILL.md'), '---\nname: alpha\ndescription: 目录形态\n---\n\n正文', 'utf8')
    await writeFile(join(root, 'beta.md'), '---\nname: beta\ndescription: 平铺形态\n---\n\n正文', 'utf8')
    // 通过 HOME 覆盖让扫描器指向临时目录
    const previous = process.env.HOME
    process.env.HOME = home
    try {
      const skills = await scanInstalledSkills()
      const names = skills.map(skill => skill.name)
      expect(names).toContain('alpha')
      expect(names).toContain('beta')
      const alpha = skills.find(skill => skill.name === 'alpha')
      expect(alpha?.flatFile).toBe(false)
      const beta = skills.find(skill => skill.name === 'beta')
      expect(beta?.flatFile).toBe(true)
    } finally {
      process.env.HOME = previous
    }
  })
})

/*
  专家功能当前由 `EXPERT_FEATURE_ENABLED` 关闭（不注册专家来源）。
  这些用例验证的是「专家源存在时」的行为，开关打开后应当通过；
  关闭时跳过而不是报红，否则会掩盖真正的回归。
*/
describe.skipIf(!EXPERT_FEATURE_ENABLED)('来源按 kind 过滤', () => {
  it('kind=team 不返回专家卡片', async () => {
    const home = await mkdtemp(join(tmpdir(), 'dsh-kind-home-'))
    directories.push(home)
    const previous = process.env.HOME
    process.env.HOME = home
    try {
      const directory = await mkdtemp(join(tmpdir(), 'dsh-kind-state-'))
      directories.push(directory)
      const store = new ConnectorStore(join(directory, 'state.json'))
      const hub = new ConnectorHub(store)
      await store.load()
      const experts = await hub.list({ kind: 'expert' })
      const teams = await hub.list({ kind: 'team' })
      expect(experts.cards.every(card => card.kind === 'expert')).toBe(true)
      expect(experts.cards.length).toBeGreaterThan(0)
      // 内置精选里没有团队包：按 kind 过滤后必须为空，而不是复用专家结果。
      expect(teams.cards).toHaveLength(0)
    } finally {
      process.env.HOME = previous
    }
  })
})

describe('本地发现条目卸载需确认', () => {
  it('拒绝删除由其它工具安装的技能', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dsh-connector-uninst-'))
    directories.push(directory)
    const home = await mkdtemp(join(tmpdir(), 'dsh-connector-home-'))
    directories.push(home)
    const root = join(home, '.agents', 'skills')
    await mkdir(join(root, 'external-skill'), { recursive: true })
    await writeFile(join(root, 'external-skill', 'SKILL.md'), '---\nname: external-skill\ndescription: 外部\n---\n', 'utf8')

    const previous = process.env.HOME
    process.env.HOME = home
    try {
      const store = new ConnectorStore(join(directory, 'state.json'))
      const hub = new ConnectorHub(store)
      await store.load()
      const installed = await hub.installed('skill')
      const entry = installed.find(item => item.name === 'external-skill')
      expect(entry?.extra?.managed).toBe(false)
      /*
        本地发现条目允许卸载，但**必须先确认**：不传 force 时拒绝并回报具体路径，
        避免界面上一键 rm -rf 用户自己的目录。
        （本用例原先断言「一律拒绝」，随详情页支持卸载而更新。）
      */
      await expect(hub.uninstall({ ref: entry!.ref })).rejects.toThrow(/将删除目录/)
    } finally {
      process.env.HOME = previous
    }
  })
})

describe('默认技能安装根', () => {
  it('默认安装回退到 DSH 根，.agents 不再默认', async () => {
    const { agentSkillRoots } = await import('../../src/host/skill-agents.ts')
    const { homedir } = await import('node:os')
    const { join } = await import('node:path')
    const roots = agentSkillRoots()
    const agentsRoot = roots.find(root => root.path === join(homedir(), '.agents', 'skills'))
    const dshRoot = roots.find(root => root.id === 'dsh')
    expect(agentsRoot?.defaultSelected).toBe(false)
    expect(dshRoot?.defaultSelected).toBe(true)
  })
})
