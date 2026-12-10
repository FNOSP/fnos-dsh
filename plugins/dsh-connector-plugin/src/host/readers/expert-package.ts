import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, join, relative, resolve } from 'node:path'

/** 解析出的技能引用。 */
export interface PackageSkill {
  name: string
  description: string
  /** 相对包根目录的路径。 */
  relPath: string
}

/** 单个专家草稿。 */
export interface ExpertDraft {
  id: string
  name: string
  description: string
  profession?: string
  persona: string
  personaRelPath: string
  skills: PackageSkill[]
}

/** 团队草稿。 */
export interface TeamDraft {
  id: string
  name: string
  description: string
  lead: ExpertDraft
  members: ExpertDraft[]
}

/** 读取结果。 */
export type PackageReadResult =
  | { kind: 'expert'; expert: ExpertDraft; root: string; files: string[] }
  | { kind: 'team'; team: TeamDraft; root: string; files: string[] }

/** 不支持的包格式。 */
export class UnsupportedPackageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnsupportedPackageError'
  }
}

interface Frontmatter {
  data: Record<string, string>
  body: string
}

/** 解析简单 YAML frontmatter（只支持标量键值）。 */
export function parseFrontmatter(markdown: string): Frontmatter {
  const normalized = markdown.replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) return { data: {}, body: normalized.trim() }
  const end = normalized.indexOf('\n---', 4)
  if (end === -1) return { data: {}, body: normalized.trim() }
  const header = normalized.slice(4, end)
  const body = normalized.slice(end + 4).trim()
  const data: Record<string, string> = {}
  const nested: Record<string, Record<string, string>> = {}
  let currentBlock: string | undefined
  for (const line of header.split('\n')) {
    /*
      支持一层嵌套（`metadata:\n  author: x\n  version: y`）。

      早前只用 `^key: value` 匹配每一行（先 trim），嵌套键会被当成顶层键、或者
      被缩进正则直接跳过——结果 SKILL.md 里最常见的 `metadata.author/version`
      在详情页上完全看不到（实测）。
    */
    const indented = /^\s+([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line)
    if (indented !== null && currentBlock !== undefined) {
      const key = indented[1]
      const value = indented[2]
      if (key !== undefined && value !== undefined) {
        const block = nested[currentBlock] ?? {}
        block[key] = value.replace(/^['"]|['"]$/g, '').trim()
        nested[currentBlock] = block
      }
      continue
    }
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim())
    if (match === null) continue
    const key = match[1]
    const value = match[2]
    if (key === undefined || value === undefined) continue
    currentBlock = value === '' ? key : undefined
    data[key] = value.replace(/^['"]|['"]$/g, '').trim()
  }
  for (const [block, entries] of Object.entries(nested)) {
    for (const [key, value] of Object.entries(entries)) {
      data[`${block}.${key}`] = value
    }
  }
  return { data, body }
}

async function readTextIfExists(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return undefined
  }
}

async function readJsonIfExists(path: string): Promise<Record<string, unknown> | undefined> {
  const text = await readTextIfExists(path)
  if (text === undefined) return undefined
  try {
    const parsed = JSON.parse(text) as unknown
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

async function walkFiles(root: string): Promise<string[]> {
  const result: string[] = []
  const visit = async (directory: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true })
    for (const entry of entries) {
      const absolute = join(directory, entry.name)
      if (entry.isDirectory()) await visit(absolute)
      else if (entry.isFile()) result.push(relative(root, absolute))
    }
  }
  await visit(root)
  return result.sort()
}

/** 读取技能目录（Agent Skills 规范）。 */
async function readSkills(root: string): Promise<PackageSkill[]> {
  const skillsRoot = join(root, 'skills')
  let entries
  try {
    entries = await readdir(skillsRoot, { withFileTypes: true })
  } catch {
    return []
  }
  const skills: PackageSkill[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const file = join(skillsRoot, entry.name, 'SKILL.md')
    const text = await readTextIfExists(file)
    if (text === undefined) continue
    const { data } = parseFrontmatter(text)
    skills.push({
      name: data.name ?? entry.name,
      description: data.description ?? '',
      relPath: relative(root, join(skillsRoot, entry.name)).split('\\').join('/'),
    })
  }
  return skills
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

async function readMarkdownExpert(root: string, absolute: string): Promise<ExpertDraft> {
  const text = await readFile(absolute, 'utf8')
  const { data, body } = parseFrontmatter(text)
  const id = data.name ?? basename(absolute, '.md')
  return {
    id,
    name: data.displayName ?? data.name ?? id,
    description: data.description ?? '',
    ...(data.profession !== undefined ? { profession: data.profession } : {}),
    persona: body,
    personaRelPath: relative(root, absolute).split('\\').join('/'),
    skills: await readSkills(root),
  }
}

async function readWorkBuddy(root: string): Promise<PackageReadResult> {
  const manifest = await readJsonIfExists(join(root, '.codebuddy-plugin', 'plugin.json'))
  if (manifest === undefined) throw new UnsupportedPackageError('WorkBuddy 包缺少 .codebuddy-plugin/plugin.json')
  const expertType = asString(manifest.expertType) || 'agent'
  const agents = asArray(manifest.agents).map(asString).filter(Boolean)
  const pluginId = asString(manifest.name) || basename(root)
  const byId = new Map<string, ExpertDraft>()
  for (const agentFile of agents) {
    const absolute = resolve(root, agentFile)
    if (!absolute.startsWith(resolve(root))) throw new UnsupportedPackageError(`WorkBuddy agent 文件越界：${agentFile}`)
    const text = await readTextIfExists(absolute)
    if (text === undefined) continue
    const { data, body } = parseFrontmatter(text)
    const id = data.name ?? basename(agentFile, '.md')
    byId.set(id, {
      id,
      name: data.displayName ?? data.name ?? id,
      description: data.description ?? '',
      ...(data.profession !== undefined ? { profession: data.profession } : {}),
      persona: body,
      personaRelPath: relative(root, absolute).split('\\').join('/'),
      skills: await readSkills(root),
    })
  }
  const files = await walkFiles(root)
  if (expertType === 'team') {
    const teamInfo = typeof manifest.teamInfo === 'object' && manifest.teamInfo !== null
      ? manifest.teamInfo as Record<string, unknown>
      : {}
    const leadId = asString(teamInfo.leadAgent) || asString(manifest.agentName)
    const declaredMembers = asArray(teamInfo.memberAgents).map(asString).filter(Boolean)
    const memberRows = asArray(manifest.members).map(row => asRecord(row))
    const memberIds = declaredMembers.length > 0
      ? declaredMembers
      : memberRows.map(row => asString(row.id) || asString(row.agentName)).filter(Boolean)
    const lead = byId.get(leadId) ?? [...byId.values()][0]
    if (lead === undefined) throw new UnsupportedPackageError('WorkBuddy 团队包没有可解析的 lead agent')
    const members = memberIds.map(id => byId.get(id)).filter((item): item is ExpertDraft => item !== undefined)
    if (memberIds.length === 0) throw new UnsupportedPackageError('WorkBuddy 团队包没有成员清单')
    if (members.length !== memberIds.length) {
      throw new UnsupportedPackageError('WorkBuddy 团队包声明的成员无法全部解析')
    }
    return {
      kind: 'team',
      root,
      files,
      team: {
        id: pluginId,
        name: asString(manifest.displayName) || pluginId,
        description: asString(manifest.description),
        lead,
        members,
      },
    }
  }
  const leadId = asString(manifest.agentName)
  const expert = byId.get(leadId) ?? [...byId.values()][0]
  if (expert === undefined) throw new UnsupportedPackageError('WorkBuddy 专家包没有可解析的 agent 定义')
  return { kind: 'expert', root, files, expert }
}

async function readOctop(root: string): Promise<PackageReadResult> {
  const manifest = await readJsonIfExists(join(root, 'manifest.json'))
  if (manifest === undefined) throw new UnsupportedPackageError('Octop 专家目录缺少 manifest.json')
  const promptFiles = asArray(manifest.prompt_files).map(asString).filter(Boolean)
  if (promptFiles.length === 0) throw new UnsupportedPackageError('Octop 专家目录缺少 prompt_files')
  const parts: string[] = []
  for (const file of promptFiles) {
    const text = await readTextIfExists(join(root, file))
    if (text !== undefined) parts.push(text.trim())
  }
  const id = asString(manifest.id) || asString(manifest.name) || basename(root)
  const expert: ExpertDraft = {
    id,
    name: asString(manifest.display_name) || asString(manifest.name) || id,
    description: asString(manifest.description),
    ...(asString(manifest.profession) !== '' ? { profession: asString(manifest.profession) } : {}),
    persona: parts.join('\n\n'),
    personaRelPath: promptFiles[0] ?? 'manifest.json',
    skills: await readSkills(root),
  }
  const files = await walkFiles(root)
  if (asString(manifest.kind) === 'team') {
    const memberIds = asArray(manifest.members).map(asString).filter(Boolean)
    if (memberIds.length === 0) throw new UnsupportedPackageError('Octop 团队 manifest 没有成员列表')
    const members: ExpertDraft[] = []
    const missing: string[] = []
    for (const memberId of memberIds) {
      const candidates = [
        join(root, 'members', memberId),
        join(root, 'experts', memberId),
        join(root, memberId),
      ]
      let found: ExpertDraft | undefined
      for (const candidate of candidates) {
        try {
          if (await readTextIfExists(join(candidate, 'manifest.json')) !== undefined) {
            const nested = await readOctop(candidate)
            if (nested.kind === 'expert') found = nested.expert
          } else if (await readTextIfExists(join(candidate, 'SKILL.md')) !== undefined) {
            found = await readMarkdownExpert(join(candidate, '..'), join(candidate, 'SKILL.md'))
          } else if (await readTextIfExists(`${candidate}.md`) !== undefined) {
            found = await readMarkdownExpert(root, `${candidate}.md`)
          }
        } catch {
          found = undefined
        }
        if (found !== undefined) break
      }
      if (found === undefined) missing.push(memberId)
      else members.push(found)
    }
    if (missing.length > 0) throw new UnsupportedPackageError(`Octop 团队成员无法解析：${missing.join(', ')}`)
    return {
      kind: 'team',
      root,
      files,
      team: {
        id,
        name: expert.name,
        description: expert.description,
        lead: expert,
        members,
      },
    }
  }
  return { kind: 'expert', root, files, expert }
}

async function readTeamManifest(root: string): Promise<PackageReadResult> {
  const manifest = await readJsonIfExists(join(root, 'team.json'))
  if (manifest === undefined) throw new UnsupportedPackageError('团队包缺少 team.json')
  const id = asString(manifest.id) || asString(manifest.name) || basename(root)
  const leadFile = asString(manifest.lead) || asString(manifest.leadFile)
  if (leadFile === '') throw new UnsupportedPackageError('团队包缺少 lead 定义')
  const lead = await readMarkdownExpert(root, join(root, leadFile))
  const members: ExpertDraft[] = []
  for (const member of asArray(manifest.members)) {
    const rel = typeof member === 'string' ? member : asString((member as Record<string, unknown>).file)
    if (rel === '') continue
    members.push(await readMarkdownExpert(root, join(root, rel)))
  }
  return {
    kind: 'team',
    root,
    files: await walkFiles(root),
    team: { id, name: asString(manifest.name) || id, description: asString(manifest.description), lead, members },
  }
}

/** 自动识别并读取专家/团队包。 */
export async function readExpertPackage(inputPath: string): Promise<PackageReadResult> {
  const absolute = resolve(inputPath)
  const info = await stat(absolute)
  if (info.isFile()) {
    if (!absolute.endsWith('.md')) throw new UnsupportedPackageError('只支持单文件 Markdown 或目录形式的专家包')
    const root = resolve(absolute, '..')
    return { kind: 'expert', root, files: [basename(absolute)], expert: await readMarkdownExpert(root, absolute) }
  }
  if (!info.isDirectory()) throw new UnsupportedPackageError('专家包路径必须是文件或目录')
  if (await readTextIfExists(join(absolute, '.codebuddy-plugin', 'plugin.json')) !== undefined) {
    return readWorkBuddy(absolute)
  }
  if (await readTextIfExists(join(absolute, 'team.json')) !== undefined) {
    return readTeamManifest(absolute)
  }
  if (await readTextIfExists(join(absolute, 'manifest.json')) !== undefined) {
    return readOctop(absolute)
  }
  const entries = await readdir(absolute, { withFileTypes: true })
  const markdown = entries.filter(entry => entry.isFile() && entry.name.endsWith('.md'))
  if (markdown.length === 1 && markdown[0] !== undefined) {
    return { kind: 'expert', root: absolute, files: [markdown[0].name], expert: await readMarkdownExpert(absolute, join(absolute, markdown[0].name)) }
  }
  throw new UnsupportedPackageError('无法识别该目录：需要单文件 Markdown、Octop manifest.json、WorkBuddy plugin.json 或 team.json')
}
