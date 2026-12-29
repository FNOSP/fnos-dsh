import { mkdir, mkdtemp, rm, writeFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ConnectorStore } from '../../src/host/store.ts'
import { ConnectorHub } from '../../src/host/hub.ts'

const directories: string[] = []

afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

async function setup(): Promise<{ hub: ConnectorHub; home: string; restore: () => void }> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-uninstall-'))
  directories.push(directory)
  const home = await mkdtemp(join(tmpdir(), 'dsh-uninstall-home-'))
  directories.push(home)
  const previousHome = process.env.HOME
  const previousDshHome = process.env.DSH_HOME
  process.env.HOME = home
  process.env.DSH_HOME = join(directory, 'dsh-home')
  const store = new ConnectorStore(join(directory, 'state.json'))
  await store.load()
  return {
    hub: new ConnectorHub(store),
    home,
    restore: () => {
      process.env.HOME = previousHome
      if (previousDshHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previousDshHome
    },
  }
}

describe('本地技能卸载', () => {
  it('未确认时拒绝并回报将删除的路径', async () => {
    const { hub, home, restore } = await setup()
    try {
      const root = join(home, '.agents', 'skills')
      const dir = join(root, 'to-remove')
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'SKILL.md'), '---\nname: to-remove\ndescription: d\n---\n', 'utf8')

      const installed = await hub.installed('skill')
      const row = installed.find(item => item.name === 'to-remove')
      expect(row).toBeDefined()

      // 没有 force 时必须拒绝，并明确指出会删哪个目录。
      await expect(hub.uninstall({ ref: row!.ref })).rejects.toThrow(dir)
      await expect(stat(dir)).resolves.toBeTruthy()
    } finally {
      restore()
    }
  })

  it('确认后删除该目录，条目从列表消失', async () => {
    const { hub, home, restore } = await setup()
    try {
      const root = join(home, '.agents', 'skills')
      const dir = join(root, 'to-remove-2')
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'SKILL.md'), '---\nname: to-remove-2\ndescription: d\n---\n', 'utf8')

      const installed = await hub.installed('skill')
      const row = installed.find(item => item.name === 'to-remove-2')!

      const result = await hub.uninstall({ ref: row.ref, force: true })
      expect(result.removed).toBe(true)
      await expect(stat(dir)).rejects.toThrow()

      const after = await hub.installed('skill')
      expect(after.some(item => item.name === 'to-remove-2')).toBe(false)
    } finally {
      restore()
    }
  })
})
