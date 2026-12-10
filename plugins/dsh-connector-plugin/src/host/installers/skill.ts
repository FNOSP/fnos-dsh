import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import type { InstalledArtifact, ResourceRef } from '../../shared/types.ts'
import { skillRoots } from '../paths.ts'
import { unzip, type ZipEntry } from '../zip.ts'

/** 计算字节哈希。 */
export function sha256(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/** 计算一组文件的稳定哈希（路径 + 内容）。 */
export async function hashDirectory(root: string): Promise<string> {
  const files: string[] = []
  const visit = async (directory: string): Promise<void> => {
    const entries = await import('node:fs/promises').then(module => module.readdir(directory, { withFileTypes: true }))
    for (const entry of entries) {
      const absolute = join(directory, entry.name)
      if (entry.isDirectory()) await visit(absolute)
      else if (entry.isFile()) files.push(relative(root, absolute).split('\\').join('/'))
    }
  }
  await visit(root)
  files.sort()
  const hash = createHash('sha256')
  for (const file of files) {
    hash.update(file)
    hash.update('\0')
    hash.update(await readFile(join(root, file)))
    hash.update('\0')
  }
  return hash.digest('hex')
}

/** 从解包结果里定位技能根：支持顶层 SKILL.md 与单层目录包裹。 */
export function normalizeSkillEntries(entries: ZipEntry[]): ZipEntry[] {
  if (entries.some(entry => entry.path === 'SKILL.md')) return entries
  const tops = new Set(entries.map(entry => entry.path.split('/')[0]).filter(Boolean))
  if (tops.size === 1 && [...tops][0] !== undefined) {
    const prefix = `${[...tops][0]}/`
    return entries.map(entry => ({ path: entry.path.slice(prefix.length), bytes: entry.bytes })).filter(entry => entry.path !== '')
  }
  return entries
}

/** 读取 SKILL.md 的名称。 */
export function skillNameOf(entries: ZipEntry[], fallback: string): string {
  const skill = entries.find(entry => entry.path === 'SKILL.md')
  if (skill === undefined) return fallback
  const text = new TextDecoder().decode(skill.bytes)
  const match = /^---\s*\n([\s\S]*?)\n---/.exec(text)
  if (match !== null) {
    const nameMatch = /^name\s*:\s*(.+)$/m.exec(match[1] ?? '')
    if (nameMatch?.[1] !== undefined) return nameMatch[1].trim().replace(/^['"]|['"]$/g, '')
  }
  return fallback
}

/** 合法技能目录名。 */
export function safeSkillName(name: string): string {
  const clean = name.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  if (clean === '' || clean === '.' || clean === '..') throw new Error(`无效的技能名称：${name}`)
  return clean.slice(0, 64)
}

/** 把底层错误翻成用户能行动的说法。 */
function readableFailure(error: unknown, rootPath: string): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/EPERM|EACCES/.test(message)) return `目录不可写（${rootPath}），检查该目录权限或沙箱授权`
  if (/ENOENT/.test(message)) return `目录不存在（${rootPath}）`
  return message
}

/** 技能安装器。 */
export class SkillInstaller {
  /** 判断本次安装会在哪些目标上覆盖已存在的同名技能。 */
  async conflicts(name: string, targets: string[]): Promise<string[]> {
    const rootMap = new Map(skillRoots().map(root => [root.id, root]))
    const list = targets.length > 0 ? targets : skillRoots().filter(root => root.defaultSelected).map(root => root.id)
    const conflicts: string[] = []
    for (const targetId of list) {
      const root = rootMap.get(targetId)
      if (root === undefined) continue
      const exists = await stat(join(root.path, name)).then(info => info.isDirectory()).catch(() => false)
      if (exists) conflicts.push(targetId)
    }
    return conflicts
  }

  /**
   * 把 zip 安装到选中的技能根。
   *
   * 逐个目标落盘：单个目标失败（例如目录不在可写范围内）不中止其它目标，
   * 失败原因汇总在 `failures` 里交给界面显示；全部失败才抛错。
   */
  async install(ref: ResourceRef, zipBytes: Uint8Array, targets: string[], options: { force?: boolean; name?: string } = {}): Promise<InstalledArtifact & { failures?: Array<{ target: string; message: string }> }> {
    const entries = normalizeSkillEntries(unzip(zipBytes))
    if (!entries.some(entry => entry.path === 'SKILL.md')) throw new Error('技能包缺少 SKILL.md')
    const name = safeSkillName(options.name ?? skillNameOf(entries, ref.id.split('/').pop() ?? ref.id))
    const rootMap = new Map(skillRoots().map(root => [root.id, root]))
    const selected = targets.length > 0 ? targets : skillRoots().filter(root => root.defaultSelected).map(root => root.id)
    const installedTargets: string[] = []
    const failures: Array<{ target: string; message: string }> = []
    for (const targetId of selected) {
      const root = rootMap.get(targetId)
      if (root === undefined) {
        failures.push({ target: targetId, message: '未知技能目标' })
        continue
      }
      const destination = join(root.path, name)
      const staging = join(root.path, `.dsh-connector-${process.pid}-${Date.now()}`)
      try {
        const existing = await stat(destination).then(info => info.isDirectory()).catch(() => false)
        if (existing && options.force !== true) throw new Error('已存在同名技能，未确认覆盖')
        await mkdir(staging, { recursive: true })
        for (const entry of entries) {
          const filePath = resolve(staging, entry.path)
          if (!filePath.startsWith(resolve(staging))) throw new Error(`技能包路径越界：${entry.path}`)
          await mkdir(dirname(filePath), { recursive: true })
          await writeFile(filePath, entry.bytes)
        }
        await rm(destination, { recursive: true, force: true })
        await mkdir(dirname(destination), { recursive: true })
        await cp(staging, destination, { recursive: true })
        installedTargets.push(targetId)
      } catch (error) {
        failures.push({ target: targetId, message: readableFailure(error, root.path) })
      } finally {
        await rm(staging, { recursive: true, force: true }).catch(() => undefined)
      }
    }
    if (installedTargets.length === 0) {
      throw new Error(`没有目标写入成功：${failures.map(item => `${item.target}（${item.message}）`).join('；')}`)
    }
    const firstRoot = rootMap.get(selected[0] ?? 'dsh')
    const firstPath = join(firstRoot?.path ?? '', name)
    return {
      ref,
      kind: 'skill',
      name,
      path: firstPath,
      target: installedTargets.join(','),
      installedAt: Date.now(),
      hash: await hashDirectory(firstPath),
      sourceId: ref.sourceId,
      ...(failures.length > 0 ? { failures } : {}),
    }
  }

  /** 校验并删除技能目录。 */
  async remove(path: string, expectedHash: string | undefined, force: boolean): Promise<void> {
    const info = await stat(path).catch(() => undefined)
    if (info === undefined) return
    if (!info.isDirectory()) throw new Error(`技能路径不是目录：${path}`)
    const actual = await hashDirectory(path)
    if (expectedHash !== undefined && actual !== expectedHash && !force) {
      throw new Error('技能内容与安装记录不一致（可能被用户修改），请确认后再删除')
    }
    await rm(path, { recursive: true, force: true })
  }
}
