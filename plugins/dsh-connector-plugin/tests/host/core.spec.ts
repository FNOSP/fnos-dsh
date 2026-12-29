import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readJsonPath } from '../../src/host/sources/declarative.ts'
import { mapRegistryServer } from '../../src/host/sources/mcp-registry.ts'
import { mapSkillHubItem } from '../../src/host/sources/skillhub.ts'
import { parseFrontmatter } from '../../src/host/readers/expert-package.ts'
import { safeZipPath, ZipError } from '../../src/host/zip.ts'
import { ConnectorStore } from '../../src/host/store.ts'

const directories: string[] = []

async function tempStoreFile(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-connector-test-'))
  directories.push(directory)
  return join(directory, 'state.json')
}

afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

describe('专家包 frontmatter', () => {
  it('解析标量字段并保留正文', () => {
    const parsed = parseFrontmatter('---\nname: ops\ndescription: 运维\ntools: Bash, Read\n---\n\n你是运维。\n')
    expect(parsed.data.name).toBe('ops')
    expect(parsed.data.description).toBe('运维')
    expect(parsed.data.tools).toBe('Bash, Read')
    expect(parsed.body).toBe('你是运维。')
  })
})

describe('SkillHub 映射', () => {
  it('读取 namespace.handle 与中文描述', () => {
    const item = mapSkillHubItem({
      name: '查找技能',
      slug: 'find-skill',
      namespace: { handle: 'demo' },
      description: 'fallback',
      description_zh: '中文说明',
      category: 'dev-programming',
      downloads: 12,
    })
    expect(item.namespace).toBe('demo')
    expect(item.description).toBe('中文说明')
    expect(item.downloads).toBe(12)
  })
})

describe('MCP Registry 映射', () => {
  it('把 npm stdio 包映射为可运行条目', () => {
    const mapped = mapRegistryServer({
      server: {
        name: 'io.github.demo/weather',
        title: 'Weather',
        description: 'weather tools',
        version: '1.0.0',
        packages: [{
          registryType: 'npm',
          identifier: '@demo/weather',
          runtimeHint: 'npx',
          transport: { type: 'stdio' },
          runtimeArguments: [{ value: '-y' }],
          environmentVariables: [{ name: 'WEATHER_TOKEN', isRequired: true, isSecret: true }],
        }],
      },
    })
    expect(mapped?.transport).toBe('stdio')
    expect(mapped?.command).toBe('npx')
    expect(mapped?.args).toEqual(['-y', '@demo/weather'])
    expect(mapped?.requiresToken).toBe(true)
  })

  it('丢弃非 active 与 oci 条目', () => {
    expect(mapRegistryServer({ _meta: { 'io.modelcontextprotocol.registry/official': { status: 'deprecated' } }, server: { name: 'x' } })).toBeUndefined()
    expect(mapRegistryServer({ server: { name: 'x', packages: [{ registryType: 'oci', transport: { type: 'stdio' } }], remotes: [] } })).toBeUndefined()
  })

  it('映射 streamable-http 远程地址', () => {
    const mapped = mapRegistryServer({ server: { name: 'demo/remote', remotes: [{ type: 'streamable-http', url: 'https://example.com/mcp' }] } })
    expect(mapped?.transport).toBe('streamable-http')
    expect(mapped?.url).toBe('https://example.com/mcp')
  })
})

describe('声明式 JSONPath', () => {
  it('支持 key 与数组下标', () => {
    const value = { data: { skills: [{ name: 'a' }, { name: 'b' }] } }
    expect(readJsonPath(value, '$.data.skills[1].name')).toBe('b')
    expect(readJsonPath(value, '$.data.missing')).toBeUndefined()
  })
})

describe('ZIP 路径安全', () => {
  it('拒绝路径穿越与盘符', () => {
    expect(() => safeZipPath('../../etc/passwd')).toThrow(ZipError)
    expect(() => safeZipPath('C:/windows/system32')).toThrow(ZipError)
  })

  it('归一化普通相对路径', () => {
    expect(safeZipPath('./skills/demo/SKILL.md')).toBe('skills/demo/SKILL.md')
  })
})

describe('连接器状态存储', () => {
  it('持久化安装记录、专家与绑定', async () => {
    const file = await tempStoreFile()
    const store = new ConnectorStore(file)
    await store.load()
    await store.upsertInstalled({
      ref: { sourceId: 'skillhub', kind: 'skill', id: 'demo/foo' },
      kind: 'skill',
      name: 'foo',
      installedAt: 1,
      sourceId: 'skillhub',
    })
    await store.upsertExpert({
      id: 'ops',
      name: '运维',
      description: '运维专家',
      sourceId: 'local-experts',
      path: '/tmp/ops',
      personaFile: '/tmp/ops/role.md',
      skills: [],
      installedAt: 1,
    })
    await store.bind({ targetName: 'lead', expertId: 'ops', createdAt: 1 })
    const reloaded = new ConnectorStore(file)
    await reloaded.load()
    expect(reloaded.findInstalled({ sourceId: 'skillhub', kind: 'skill', id: 'demo/foo' })?.name).toBe('foo')
    expect(reloaded.expertById('ops')?.name).toBe('运维')
    expect(reloaded.bindingFor('lead')?.expertId).toBe('ops')
  })
})
