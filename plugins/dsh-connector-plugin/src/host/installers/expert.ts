import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { ExpertRecord, InstalledArtifact, ResourceRef, TeamRecord } from '../../shared/types.ts'
import type { ExpertDraft, PackageReadResult } from '../readers/expert-package.ts'
import { connectorHome } from '../paths.ts'
import { hashDirectory, safeSkillName, sha256 } from './skill.ts'

function safeId(value: string): string {
  return safeSkillName(value)
}

function draftRecord(draft: ExpertDraft, root: string, sourceId: string, sourceName: string | undefined, idPrefix: string): ExpertRecord {
  return {
    id: `${idPrefix}${draft.id}`,
    name: draft.name,
    description: draft.description,
    ...(draft.profession !== undefined ? { profession: draft.profession } : {}),
    sourceId,
    ...(sourceName !== undefined ? { sourceName } : {}),
    path: root,
    personaFile: join(root, draft.personaRelPath),
    skills: draft.skills.map(skill => ({
      name: skill.name,
      description: skill.description,
      path: join(root, skill.relPath),
    })),
    installedAt: Date.now(),
  }
}

/** 专家/团队安装器：把包复制到连接器数据区并生成可绑定的记录。 */
export class ExpertInstaller {
  /** 安装单个专家。 */
  async installExpert(ref: ResourceRef, result: Extract<PackageReadResult, { kind: 'expert' }>, sourceName?: string): Promise<{ artifact: InstalledArtifact; expert: ExpertRecord }> {
    const id = safeId(ref.id.replace(/^builtin:|^local:/, ''))
    const destination = connectorHome('experts', id)
    await rm(destination, { recursive: true, force: true })
    await mkdir(destination, { recursive: true })
    if (result.files.length === 1 && result.files[0]?.endsWith('.md') === true) {
      await cp(join(result.root, result.files[0]), join(destination, 'role.md'))
    } else {
      await cp(result.root, destination, { recursive: true })
    }
    const root = destination
    const draft: ExpertDraft = result.files.length === 1 && result.files[0]?.endsWith('.md') === true
      ? { ...result.expert, personaRelPath: 'role.md' }
      : result.expert
    const expert = draftRecord(draft, root, ref.sourceId, sourceName, '')
    await writeFile(join(root, 'connector-expert.json'), `${JSON.stringify(expert, null, 2)}\n`, 'utf8')
    const hash = await hashDirectory(root)
    return {
      expert,
      artifact: {
        ref,
        kind: 'expert',
        name: expert.name,
        ...(ref.version !== undefined ? { version: ref.version } : {}),
        hash,
        path: root,
        installedAt: Date.now(),
        sourceId: ref.sourceId,
        ...(sourceName !== undefined ? { sourceName } : {}),
      },
    }
  }

  /** 安装团队；lead 与成员都生成为可绑定专家。 */
  async installTeam(ref: ResourceRef, result: Extract<PackageReadResult, { kind: 'team' }>, sourceName?: string): Promise<{ artifact: InstalledArtifact; team: TeamRecord; experts: ExpertRecord[] }> {
    const id = safeId(ref.id.replace(/^builtin:|^local:/, ''))
    const destination = connectorHome('teams', id)
    await rm(destination, { recursive: true, force: true })
    await mkdir(destination, { recursive: true })
    await cp(result.root, destination, { recursive: true })
    const teamId = id
    const lead = draftRecord(result.team.lead, destination, ref.sourceId, sourceName, `${teamId}:`)
    const members = result.team.members.map(member => draftRecord(member, destination, ref.sourceId, sourceName, `${teamId}:`))
    const record: TeamRecord = {
      id: teamId,
      name: result.team.name,
      description: result.team.description,
      leadExpertId: lead.id,
      memberIds: members.map(member => member.id),
      sourceId: ref.sourceId,
      ...(sourceName !== undefined ? { sourceName } : {}),
      path: destination,
      ...(ref.version !== undefined ? { version: ref.version } : {}),
      installedAt: Date.now(),
    }
    await writeFile(join(destination, 'connector-team.json'), `${JSON.stringify({ team: record, experts: [lead, ...members] }, null, 2)}\n`, 'utf8')
    const hash = await hashDirectory(destination)
    return {
      team: record,
      experts: [lead, ...members],
      artifact: {
        ref,
        kind: 'team',
        name: record.name,
        ...(ref.version !== undefined ? { version: ref.version } : {}),
        hash,
        path: destination,
        installedAt: Date.now(),
        sourceId: ref.sourceId,
        ...(sourceName !== undefined ? { sourceName } : {}),
      },
    }
  }

  /** 删除专家目录。 */
  async removeExpert(record: ExpertRecord, force: boolean): Promise<void> {
    const info = await stat(record.path).catch(() => undefined)
    if (info === undefined) return
    if (!force) {
      const marker = join(record.path, 'connector-expert.json')
      const expected = await readFile(marker, 'utf8').catch(() => undefined)
      if (expected === undefined) throw new Error('专家目录缺少安装记录，可能已被修改；请确认后再删除')
    }
    await rm(record.path, { recursive: true, force: true })
  }

  /** 删除团队目录。 */
  async removeTeam(record: TeamRecord, force: boolean): Promise<void> {
    const info = await stat(record.path).catch(() => undefined)
    if (info === undefined) return
    if (!force && !(await stat(join(record.path, 'connector-team.json')).then(() => true).catch(() => false))) {
      throw new Error('团队目录缺少安装记录，可能已被修改；请确认后再删除')
    }
    await rm(record.path, { recursive: true, force: true })
  }
}

/** 读取磁盘上已有的专家记录（用于导入本地包）。 */
export async function loadExpertRecord(path: string): Promise<ExpertRecord | undefined> {
  try {
    return JSON.parse(await readFile(join(path, 'connector-expert.json'), 'utf8')) as ExpertRecord
  } catch {
    return undefined
  }
}

/** 计算专家记录指向目录的哈希。 */
export async function expertHash(path: string): Promise<string> {
  return hashDirectory(path)
}

/** 哈希纯文本（保留给测试）。 */
export { sha256, basename }
