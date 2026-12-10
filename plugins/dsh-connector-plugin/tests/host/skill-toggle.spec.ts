import { mkdir, mkdtemp, rm, writeFile, rename, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { disabledPathFor, originalPathOf, scanInstalledSkills, setSkillEnabled } from '../../src/host/skill-scan.ts'

const directories: string[] = []

afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

async function tempHome(): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), 'dsh-toggle-home-'))
  directories.push(home)
  return home
}

describe('技能启停', () => {
  it('停用路径约定可双向还原', () => {
    const original = '/tmp/skills/demo'
    const disabled = disabledPathFor(original)
    expect(disabled).toBe('/tmp/skills/.demo.disabled')
    expect(originalPathOf(disabled)).toBe(original)
    expect(originalPathOf(original)).toBeUndefined()
  })

  it('停用后对扫描不可见，启用后恢复', async () => {
    const home = await tempHome()
    const root = join(home, '.agents', 'skills')
    await mkdir(join(root, 'toggle-me'), { recursive: true })
    await writeFile(join(root, 'toggle-me', 'SKILL.md'), '---\nname: toggle-me\ndescription: d\n---\n', 'utf8')

    const previous = process.env.HOME
    const previousDsh = process.env.DSH_HOME
    process.env.HOME = home
    process.env.DSH_HOME = join(home, 'dsh')
    try {
      const before = await scanInstalledSkills()
      expect(before.some(skill => skill.name === 'toggle-me' && skill.disabled === false)).toBe(true)

      await setSkillEnabled(join(root, 'toggle-me'), false)
      // 停用后仍能被扫描识别（供界面展示），但标记为 disabled。
      const off = await scanInstalledSkills()
      const offEntry = off.find(skill => skill.name === 'toggle-me')
      expect(offEntry?.disabled).toBe(true)
      expect(offEntry?.originalPath).toBe(join(root, 'toggle-me'))
      // 条目已移出技能扫描根，DSH 后续会话不会注入。
      await expect(stat(join(root, 'toggle-me'))).rejects.toThrow()

      await setSkillEnabled(offEntry!.path, true)
      const on = await scanInstalledSkills()
      const onEntry = on.find(skill => skill.name === 'toggle-me')
      expect(onEntry?.disabled).toBe(false)
      await expect(stat(join(root, 'toggle-me'))).resolves.toBeTruthy()
    } finally {
      process.env.HOME = previous
      if (previousDsh === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previousDsh
    }
  })

  it('目标路径已存在时拒绝启用，避免覆盖', async () => {
    const home = await tempHome()
    const root = join(home, '.agents', 'skills')
    await mkdir(join(root, 'dup'), { recursive: true })
    await writeFile(join(root, 'dup', 'SKILL.md'), '---\nname: dup\ndescription: d\n---\n', 'utf8')
    await rename(join(root, 'dup'), join(root, '.dup.disabled'))
    // 人为制造一个同名的启用条目
    await mkdir(join(root, 'dup'), { recursive: true })
    await writeFile(join(root, 'dup', 'SKILL.md'), '---\nname: dup\ndescription: d\n---\n', 'utf8')

    const previous = process.env.HOME
    const previousDsh = process.env.DSH_HOME
    process.env.HOME = home
    process.env.DSH_HOME = join(home, 'dsh')
    try {
      await expect(setSkillEnabled(join(root, '.dup.disabled'), true)).rejects.toThrow(/已存在/)
    } finally {
      process.env.HOME = previous
      if (previousDsh === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previousDsh
    }
  })
})
