import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ConnectorStore } from '../../src/host/store.ts'
import { ConnectorHub, EXPERT_FEATURE_ENABLED } from '../../src/host/hub.ts'

const directories: string[] = []

afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

async function setup(): Promise<{ hub: ConnectorHub; home: string; restore: () => void }> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-connector-state-'))
  directories.push(directory)
  const home = await mkdtemp(join(tmpdir(), 'dsh-connector-state-home-'))
  directories.push(home)
  const previousHome = process.env.HOME
  const previousDshHome = process.env.DSH_HOME
  process.env.HOME = home
  // 连接器自己的数据区跟 DSH_HOME 走；测试同样指向临时目录，避免写进真实 profile。
  process.env.DSH_HOME = join(directory, 'dsh-home')
  const store = new ConnectorStore(join(directory, 'state.json'))
  const hub = new ConnectorHub(store)
  await store.load()
  return {
    hub,
    home,
    restore: () => {
      process.env.HOME = previousHome
      if (previousDshHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previousDshHome
    },
  }
}

// 专家源随 `EXPERT_FEATURE_ENABLED` 关闭；该用例恢复开关后生效。
describe('已安装状态', () => {
  it.skipIf(!EXPERT_FEATURE_ENABLED)('本地已安装的专家在市场里标记为 installed', async () => {
    const { hub, restore } = await setup()
    try {
      // 先把内置专家装进连接器数据区。
      const result = await hub.list({ kind: 'expert' })
      const target = result.cards.find(card => card.name === '运维工程师')
      expect(target).toBeDefined()
      expect(target?.installed).toBe(false)

      await hub.install({ ref: target!.ref })

      const after = await hub.list({ kind: 'expert' })
      const installedCard = after.cards.find(card => card.name === '运维工程师')
      // 这条是界面「已安装但仍显示 + 安装」缺陷的回归防线。
      expect(installedCard?.installed).toBe(true)
    } finally {
      restore()
    }
  })

  it('本地扫描到的技能在市场里也标记为 installed', async () => {
    const { hub, home, restore } = await setup()
    try {
      const root = join(home, '.agents', 'skills')
      await mkdir(join(root, 'brand-new-skill'), { recursive: true })
      await writeFile(
        join(root, 'brand-new-skill', 'SKILL.md'),
        '---\nname: brand-new-skill\ndescription: 外部安装\n---\n',
        'utf8',
      )
      const installed = await hub.installed('skill')
      const entry = installed.find(item => item.name === 'brand-new-skill')
      expect(entry).toBeDefined()
      // 本地发现条目必须只读，避免被连接器误删。
      expect(entry?.extra?.managed).toBe(false)
    } finally {
      restore()
    }
  })

  it.skipIf(!EXPERT_FEATURE_ENABLED)('详情页把安装状态透出给界面', async () => {
    const { hub, restore } = await setup()
    try {
      const result = await hub.list({ kind: 'expert' })
      const target = result.cards.find(card => card.name === '代码审查员')!
      await hub.install({ ref: target.ref })
      const detail = await hub.detail(target.ref)
      expect(detail?.installed).toBe(true)
    } finally {
      restore()
    }
  })
})
