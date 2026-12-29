import { constants } from 'node:fs'
import { createHash } from 'node:crypto'
import { access, cp, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'
import { parseFrontmatter } from './readers/expert-package.ts'
import { connectorHome, skillRoots } from './paths.ts'

/** 扫描到的一条本地技能。 */
export interface ScannedSkill {
  name: string
  description: string
  /** 图标绝对路径（技能目录内的图片文件），由界面转成 file URL 或 data URL。 */
  iconPath?: string
  /** 技能标识（`_meta.json` 的 slug），用于向市场回查图标。 */
  slug?: string
  path: string
  rootId: string
  rootLabel: string
  agentNames: string[]
  flatFile: boolean
  /**
   * 是否已被停用。
   *
   * DSH 的技能发现只看「目录/文件是否存在」，且其扫描器**不会跳过**
   * `.name.disabled`；因此停用的唯一可靠做法是把条目移出技能扫描根，
   * 放进连接器自己的 disabled-skills 仓库。扫描时单独识别该仓库，
   * 让它们出现在「已安装」里并可以再启用。
   */
  disabled: boolean
  /** 还原用的原始路径（停用条目才有意义）。 */
  originalPath: string
  /** 技能自身声明的版本与作者（frontmatter / _meta.json）。 */
  version?: string
  author?: string
  /** 当前进程能否写入该技能根；只读根（例如其它 agent 的受保护目录）不允许卸载/启停。 */
  writable: boolean
}

/** 停用目录前缀：`.<name>.disabled`，保持与 DSH 扫描器跳过点文件的约定一致。 */
const DISABLED_PREFIX = '.'
const DISABLED_SUFFIX = '.disabled'

/** 由原始条目路径推出停用后的路径。 */
export function disabledPathFor(path: string): string {
  const dir = path.slice(0, path.lastIndexOf('/') + 1)
  const base = path.slice(dir.length)
  return `${dir}${DISABLED_PREFIX}${base}${DISABLED_SUFFIX}`
}

/** 由停用路径还原原始条目路径。 */
export function originalPathOf(path: string): string | undefined {
  const dir = path.slice(0, path.lastIndexOf('/') + 1)
  const base = path.slice(dir.length)
  if (!base.startsWith(DISABLED_PREFIX) || !base.endsWith(DISABLED_SUFFIX)) return undefined
  return `${dir}${base.slice(DISABLED_PREFIX.length, base.length - DISABLED_SUFFIX.length)}`
}

async function readSkill(file: string, fallbackName: string): Promise<{ name: string; description: string; iconRel?: string; version?: string; author?: string; slug?: string }> {
  try {
    const text = await readFile(file, 'utf8')
    const { data } = parseFrontmatter(text)
    /*
      图标来源有三处，按优先级取第一个存在的：
        1. frontmatter 显式字段（icon / logo / image / avatar）；
        2. 技能目录内的 `icon.*` / `logo.*`（社区技能的常见约定）；
        3. 无 —— 界面用名称首字母兜底。
      （实测本机 ~/.agents/skills 下的技能都没有图片文件，因此 2 常常命中不了，
       但约定要留着，用户从带图标的来源安装时才能正常显示。）
    */
    const explicit = data.icon ?? data.logo ?? data.image ?? data.avatar
    /*
      描述可能是 `>` / `|-` 这类 YAML 块标记（作者用块语法写长描述）。
      这种值不能当描述展示——卡片上会只剩一个 `>`。
      取正文首个非标题段落兜底。
    */
    const rawDescription = (data.description ?? '').trim()
    let description = /^[|>][+-]?$/.test(rawDescription) ? '' : rawDescription
    if (description === '') {
      const { body } = parseFrontmatter(text)
      // 去掉 Markdown 引用/列表标记：卡片上带着 `> ` 或 `- ` 只会显得脏。
      description = body
        .split('\n')
        .map(line => line.trim().replace(/^>\s*/, '').replace(/^[-*+]\s+/, ''))
        .find(line => line !== '' && !line.startsWith('#')) ?? ''
      // 首行内的加粗标记也不必出现在摘要里。
      description = description.replace(/\*\*/g, '')
    }
    return {
      name: data.name ?? fallbackName,
      description,
      ...(explicit !== undefined && explicit.trim() !== '' ? { iconRel: explicit.trim() } : {}),
      ...(data.version ?? data['metadata.version'] ? { version: data.version ?? data['metadata.version'] } : {}),
      ...(data.author ?? data['metadata.author'] ? { author: data.author ?? data['metadata.author'] } : {}),
      ...(data.slug ? { slug: data.slug } : {}),
    }
  } catch {
    return { name: fallbackName, description: '' }
  }
}

/** 读技能目录的 `_meta.json`（npx skills 安装时写入），取 slug。 */
async function readSkillSlug(dir: string): Promise<string | undefined> {
  try {
    const text = await readFile(join(dir, '_meta.json'), 'utf8')
    const meta = JSON.parse(text) as { slug?: unknown }
    if (typeof meta.slug === 'string' && meta.slug !== '') return meta.slug
  } catch {
    // 没有 _meta.json 时回退到 SKILL.md frontmatter。
  }
  try {
    const text = await readFile(join(dir, 'SKILL.md'), 'utf8')
    const { data } = parseFrontmatter(text)
    return data.slug !== undefined && data.slug !== '' ? data.slug : undefined
  } catch {
    return undefined
  }
}

/** 解析技能图标：frontmatter 声明优先，其次目录内的约定文件。 */
async function resolveIcon(dir: string, declared: string | undefined): Promise<string | undefined> {
  if (declared !== undefined) {
    const candidate = join(dir, declared.replace(/^\.\//, ''))
    if (await readFile(candidate).then(() => true).catch(() => false)) return candidate
  }
  return findIconFile(dir)
}

/** 技能目录内查找图标文件。 */
async function findIconFile(dir: string): Promise<string | undefined> {
  for (const base of ['icon', 'logo', 'avatar']) {
    for (const ext of ['svg', 'png', 'webp', 'jpg', 'jpeg']) {
      const candidate = join(dir, `${base}.${ext}`)
      if (await readFile(candidate).then(() => true).catch(() => false)) return candidate
    }
  }
  return undefined
}

/**
 * 扫描所有 agent 全局技能目录。
 *
 * 同时识别 `<name>/SKILL.md` 目录与 `<name>.md` 平铺文件；符号链接按真实路径去重，
 * 避免同一个技能因为多个 agent 共享目录而重复出现。
 */
export async function scanInstalledSkills(options: { dedupe?: boolean } = {}): Promise<ScannedSkill[]> {
  const dedupe = options.dedupe !== false
  const seen = new Set<string>()
  const result: ScannedSkill[] = []
  for (const root of skillRoots()) {
    const writable = await access(root.path, constants.W_OK).then(() => true).catch(() => false)
    let entries
    try {
      entries = await readdir(root.path, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const absolute = join(root.path, entry.name)
      let real = absolute
      try {
        real = await realpath(absolute)
      } catch {
        continue
      }
      if (dedupe && seen.has(real)) continue

      /*
        停用条目必须**先于** isDirectory/isFile 判断。

        `.name.disabled` 本身也是个目录，若把启用分支放在前面，它会先被
        「目录 → 读 SKILL.md → 标记 disabled:false」吃掉，停用条目永远识别不出来
        （实测：改名后扫描结果仍是 enabled，开关看起来没生效）。
      */
      /*
        旧版本的同根 `.name.disabled` 条目：仍识别出来供迁移/恢复，
        新停用条目应位于 disabled-skills 仓库。
      */
      if (entry.name.startsWith(DISABLED_PREFIX)) {
        const restored = originalPathOf(absolute)
        if (restored !== undefined) {
          if (entry.isDirectory()) {
            const skillFile = join(absolute, 'SKILL.md')
            if (await readFile(skillFile, 'utf8').then(() => true).catch(() => false)) {
              const info = await readSkill(skillFile, basename(restored))
              seen.add(real)
              const iconPath = await resolveIcon(absolute, info.iconRel)
              const slug = await readSkillSlug(absolute)
              result.push({
                ...info,
                ...(iconPath !== undefined ? { iconPath } : {}),
                ...(slug !== undefined ? { slug } : {}),
                path: absolute,
                rootId: root.id,
                rootLabel: root.label,
                agentNames: root.agents ?? [root.label],
                flatFile: false,
                disabled: true,
                originalPath: restored,
                writable,
              })
            }
            continue
          }
          if (entry.isFile() && entry.name.endsWith('.md')) {
            const info = await readSkill(absolute, basename(restored, '.md'))
            seen.add(real)
            result.push({
              ...info,
              path: absolute,
              rootId: root.id,
              rootLabel: root.label,
              agentNames: root.agents ?? [root.label],
              flatFile: true,
              disabled: true,
              originalPath: restored,
              writable,
            })
            continue
          }
        }
        // 其它点条目（.git、.system 等）与连接器无关，跳过。
        continue
      }

      if (entry.isDirectory()) {
        const skillFile = join(absolute, 'SKILL.md')
        const info = await readSkill(skillFile, entry.name)
        const exists = await readFile(skillFile, 'utf8').then(() => true).catch(() => false)
        if (!exists) continue
        seen.add(real)
        const iconPath = await resolveIcon(absolute, info.iconRel)
        const slug = await readSkillSlug(absolute)
        result.push({
          ...info,
          ...(iconPath !== undefined ? { iconPath } : {}),
          ...(slug !== undefined ? { slug } : {}),
          path: absolute,
          rootId: root.id,
          rootLabel: root.label,
          agentNames: root.agents ?? [root.label],
          flatFile: false,
          disabled: false,
          originalPath: absolute,
          writable,
        })
        continue
      }
      if (entry.isFile() && entry.name.endsWith('.md') && entry.name !== 'README.md') {
        const info = await readSkill(absolute, basename(entry.name, '.md'))
        seen.add(real)
        result.push({
          ...info,
          path: absolute,
          rootId: root.id,
          rootLabel: root.label,
          agentNames: root.agents ?? [root.label],
          flatFile: true,
          disabled: false,
          originalPath: absolute,
          writable,
        })
        continue
      }

    }
  }
  result.push(...await scanDisabledSkills(dedupe, seen))
  return result.sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * 启用/停用一个技能条目。
 *
 * 用重命名而不是改配置：DSH 的技能发现完全基于「目录/文件是否存在」，
 * 只写一个 enabled 标记不会让 agent 真的看不到它。改名到 `.<name>.disabled`
 * 后，文件系统扫描器会跳过，技能立即从 agent 目录消失；`enable` 再改回来。
 *
 * @returns 移动后的真实路径。
 */
/**
 * 停用仓库必须位于 DSH 技能扫描根之外。
 * DSH 的 skills provider 不忽略 `.name.disabled`，因此不能靠同目录改隐藏名来停用。
 */
const DISABLED_STORE_LABEL = '已停用'
function disabledStoreRoot(): string {
  return join(connectorHome('disabled-skills'))
}
function storeIndexPath(): string {
  return join(disabledStoreRoot(), 'index.json')
}

async function readStoreIndex(): Promise<Record<string, string>> {
  try {
    const parsed = JSON.parse(await readFile(storeIndexPath(), 'utf8')) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
  } catch {
    return {}
  }
}

async function writeStoreIndex(index: Record<string, string>): Promise<void> {
  await mkdir(disabledStoreRoot(), { recursive: true })
  await writeFile(storeIndexPath(), JSON.stringify(index, null, 2), 'utf8')
}

function storeNameFor(originalPath: string): string {
  const hash = createHash('sha256').update(originalPath).digest('hex').slice(0, 12)
  const base = basename(originalPath)
  const dot = base.lastIndexOf('.')
  return dot > 0 ? `${base.slice(0, dot)}-${hash}${base.slice(dot)}` : `${base}-${hash}`
}

function isInsideStore(path: string): boolean {
  return path.startsWith(`${disabledStoreRoot()}${sep}`)
}

async function movePath(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true })
  try {
    await rename(from, to)
  } catch (reason) {
    // 跨卷（技能根可能在另一个挂载点）时复制后删除。
    const code = (reason as { code?: string }).code
    if (code !== 'EXDEV') throw reason
    await cp(from, to, { recursive: true, force: true })
    await rm(from, { recursive: true, force: true })
  }
}

async function disableSkillPath(path: string): Promise<string> {
  if (isInsideStore(path)) return path
  const original = originalPathOf(path) ?? path
  const name = storeNameFor(original)
  const target = join(disabledStoreRoot(), name)
  if (await stat(target).then(() => true).catch(() => false)) return target
  await movePath(path, target)
  const index = await readStoreIndex()
  index[name] = original
  await writeStoreIndex(index)
  return target
}

async function enableSkillPath(path: string): Promise<string> {
  if (!isInsideStore(path)) {
    // 兼容上一版本同根 `.name.disabled` 的停用形式。
    const original = originalPathOf(path)
    if (original === undefined) return path
    if (await stat(original).then(() => true).catch(() => false)) throw new Error(`目标路径已存在：${original}`)
    await movePath(path, original)
    return original
  }
  const index = await readStoreIndex()
  const original = index[basename(path)]
  if (original === undefined) throw new Error('停用仓库缺少原始路径记录')
  if (await stat(original).then(() => true).catch(() => false)) throw new Error(`目标路径已存在：${original}`)
  await movePath(path, original)
  delete index[basename(path)]
  await writeStoreIndex(index)
  return original
}

/** 把旧版本留在技能根里的 `.name.disabled` 迁移到停用仓库。 */
export async function migrateLegacyDisabledSkills(): Promise<void> {
  for (const root of skillRoots()) {
    let entries
    try {
      entries = await readdir(root.path, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.name.startsWith(DISABLED_PREFIX) || !entry.name.endsWith(DISABLED_SUFFIX) && !entry.name.endsWith(`${DISABLED_SUFFIX}.md`)) continue
      const absolute = join(root.path, entry.name)
      const original = originalPathOf(absolute)
      if (original === undefined) continue
      try {
        await disableSkillPath(absolute)
      } catch {
        // 迁移失败不阻塞启动；下次扫描仍可识别旧条目。
      }
    }
  }
}

/** 扫描停用仓库；这些条目不参与 DSH 注入，但连接器界面仍可展示与恢复。 */
async function scanDisabledSkills(dedupe: boolean, seen: Set<string>): Promise<ScannedSkill[]> {
  const index = await readStoreIndex()
  const result: ScannedSkill[] = []
  for (const [storeName, originalPath] of Object.entries(index)) {
    const absolute = join(disabledStoreRoot(), storeName)
    let real = absolute
    try {
      real = await realpath(absolute)
    } catch {
      continue
    }
    if (dedupe && seen.has(real)) continue
    const info = await stat(absolute).catch(() => undefined)
    if (info === undefined) continue
    if (info.isDirectory()) {
      const skillFile = join(absolute, 'SKILL.md')
      if (!await readFile(skillFile, 'utf8').then(() => true).catch(() => false)) continue
      const skill = await readSkill(skillFile, basename(originalPath))
      const iconPath = await resolveIcon(absolute, skill.iconRel)
      const slug = await readSkillSlug(absolute)
      seen.add(real)
      result.push({
        ...skill,
        ...(iconPath !== undefined ? { iconPath } : {}),
        ...(slug !== undefined ? { slug } : {}),
        path: absolute,
        rootId: 'dsh-disabled',
        rootLabel: DISABLED_STORE_LABEL,
        agentNames: ['DSH'],
        flatFile: false,
        disabled: true,
        originalPath,
        writable: true,
      })
    } else if (info.isFile() && absolute.endsWith('.md')) {
      const skill = await readSkill(absolute, basename(originalPath, '.md'))
      seen.add(real)
      result.push({
        ...skill,
        path: absolute,
        rootId: 'dsh-disabled',
        rootLabel: DISABLED_STORE_LABEL,
        agentNames: ['DSH'],
        flatFile: true,
        disabled: true,
        originalPath,
        writable: true,
      })
    }
  }
  return result
}

export async function setSkillEnabled(path: string, enabled: boolean): Promise<string> {
  return enabled ? await enableSkillPath(path) : await disableSkillPath(path)
}

/** 按原始技能路径查找当前实际位置（启用目录 / 停用仓库 / 旧同根停用目录）。 */
export async function resolveSkillLocation(originalPath: string): Promise<{ path: string; disabled: boolean } | undefined> {
  if (await stat(originalPath).then(() => true).catch(() => false)) return { path: originalPath, disabled: false }
  const index = await readStoreIndex()
  const storeName = Object.entries(index).find(([, value]) => value === originalPath)?.[0]
  if (storeName !== undefined) {
    const path = join(disabledStoreRoot(), storeName)
    if (await stat(path).then(() => true).catch(() => false)) return { path, disabled: true }
  }
  const legacy = disabledPathFor(originalPath)
  if (await stat(legacy).then(() => true).catch(() => false)) return { path: legacy, disabled: true }
  return undefined
}

/** 删除技能所有物理副本，并清理停用仓库索引。 */
export async function removeSkillStorage(originalPath: string, extraPaths: string[] = []): Promise<void> {
  const targets = new Set<string>([originalPath, disabledPathFor(originalPath), ...extraPaths])
  const index = await readStoreIndex()
  for (const [storeName, value] of Object.entries(index)) {
    if (value === originalPath) {
      targets.add(join(disabledStoreRoot(), storeName))
      delete index[storeName]
    }
  }
  for (const target of targets) {
    await rm(target, { recursive: true, force: true }).catch(() => undefined)
  }
  await writeStoreIndex(index)
}
