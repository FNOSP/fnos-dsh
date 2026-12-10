import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseFrontmatter, readExpertPackage, UnsupportedPackageError } from '../../src/host/readers/expert-package.ts'

const directories: string[] = []

async function tempDir(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-connector-reader-'))
  directories.push(directory)
  return directory
}

afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

describe('专家包读取器', () => {
  it('读取单文件 Markdown', async () => {
    const directory = await tempDir()
    const file = join(directory, 'ops.md')
    await writeFile(file, '---\nname: ops\ndescription: 运维\n---\n\n你是运维。\n', 'utf8')
    const result = await readExpertPackage(file)
    expect(result.kind).toBe('expert')
    if (result.kind !== 'expert') return
    expect(result.expert.id).toBe('ops')
    expect(result.expert.persona).toBe('你是运维。')
  })

  it('读取 Octop 专家目录并按 prompt_files 拼接正文', async () => {
    const directory = await tempDir()
    await writeFile(join(directory, 'manifest.json'), JSON.stringify({ id: 'octop-ops', name: 'Octop 运维', prompt_files: ['SOUL.md', 'IDENTITY.md'] }), 'utf8')
    await writeFile(join(directory, 'SOUL.md'), '灵魂篇', 'utf8')
    await writeFile(join(directory, 'IDENTITY.md'), '身份篇', 'utf8')
    const result = await readExpertPackage(directory)
    expect(result.kind).toBe('expert')
    if (result.kind !== 'expert') return
    expect(result.expert.persona).toBe('灵魂篇\n\n身份篇')
  })

  it('读取 WorkBuddy 专家包', async () => {
    const directory = await tempDir()
    await mkdir(join(directory, '.codebuddy-plugin'), { recursive: true })
    await mkdir(join(directory, 'agents'), { recursive: true })
    await writeFile(join(directory, '.codebuddy-plugin', 'plugin.json'), JSON.stringify({
      name: 'wb-ops',
      expertType: 'agent',
      agentName: 'ops',
      agents: ['agents/ops.md'],
    }), 'utf8')
    await writeFile(join(directory, 'agents', 'ops.md'), '---\nname: ops\ndisplayName: 运维专家\ndescription: 运维\n---\n\n你是运维。', 'utf8')
    const result = await readExpertPackage(directory)
    expect(result.kind).toBe('expert')
    if (result.kind !== 'expert') return
    expect(result.expert.name).toBe('运维专家')
  })

  it('读取 team.json 团队包', async () => {
    const directory = await tempDir()
    await writeFile(join(directory, 'team.json'), JSON.stringify({ id: 'ops-team', name: '运维团', lead: 'lead.md', members: ['member.md'] }), 'utf8')
    await writeFile(join(directory, 'lead.md'), '---\nname: lead\n---\n\n负责人', 'utf8')
    await writeFile(join(directory, 'member.md'), '---\nname: member\n---\n\n成员', 'utf8')
    const result = await readExpertPackage(directory)
    expect(result.kind).toBe('team')
    if (result.kind !== 'team') return
    expect(result.team.lead.id).toBe('lead')
    expect(result.team.members).toHaveLength(1)
  })

  it('拒绝无法识别的目录', async () => {
    const directory = await tempDir()
    await writeFile(join(directory, 'README.txt'), 'not a package', 'utf8')
    await expect(readExpertPackage(directory)).rejects.toBeInstanceOf(UnsupportedPackageError)
  })
})

describe('frontmatter 嵌套块', () => {
  it('解析一层嵌套并按 metadata.key 拍平', () => {
    const markdown = [
      '---',
      'name: fnnas-docs',
      'description: 飞牛文档',
      'metadata:',
      '  author: Tnnevol',
      '  version: "1.2.0"',
      '---',
      '',
      '# 正文',
    ].join('\n')
    const { data, body } = parseFrontmatter(markdown)
    // 这条守住 SKILL.md 里最常见的 author/version 不再丢失。
    expect(data['metadata.author']).toBe('Tnnevol')
    expect(data['metadata.version']).toBe('1.2.0')
    expect(data.name).toBe('fnnas-docs')
    expect(body.trim()).toBe('# 正文')
  })

  it('顶层键仍正常解析', () => {
    const { data } = parseFrontmatter('---\nname: a\nlicense: MIT\n---\nx')
    expect(data.name).toBe('a')
    expect(data.license).toBe('MIT')
  })
})
