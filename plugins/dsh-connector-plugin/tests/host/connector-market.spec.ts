import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { OpenMarketSource, parseMarketIndex, readMarketMirrorUrls, type MarketIndex } from '../../src/host/sources/open-market.ts'

const pluginRoot = fileURLToPath(new URL('../..', import.meta.url))
const validator = fileURLToPath(new URL('../../scripts/validate-market.mjs', import.meta.url))
const tempDirs: string[] = []
const servers: Server[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>(resolve => { server.close(() => resolve()) })
  for (const dir of tempDirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

const fixture: MarketIndex = {
  schemaVersion: 1,
  entries: [
    {
      id: 'demo-remote',
      kind: 'mcp',
      name: 'Demo Remote',
      summary: '远程 MCP 演示',
      transport: 'streamable-http',
      url: 'https://example.com/mcp',
      authKind: 'none',
      license: 'MIT',
      provenance: '测试',
      tags: ['demo'],
    },
    {
      id: 'demo-cli',
      kind: 'cli-plugin',
      name: 'Demo CLI',
      summary: 'CLI 插件包演示',
      packageName: '@acme/dsh-demo-cli',
      version: '1.2.3',
      program: 'demo-cli',
      license: 'MIT',
      provenance: '测试',
    },
  ],
}

function serve(body: string): Promise<{ server: Server; url: string }> {
  return new Promise(resolve => {
    const server = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(body) })
    servers.push(server)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      resolve({ server, url: `http://127.0.0.1:${port}/index.json` })
    })
  })
}

describe('开源连接器商城来源', () => {
  it('内置目录通过校验脚本，且默认来源可用', async () => {
    const output = execFileSync(process.execPath, [validator], { encoding: 'utf8' })
    expect(output).toContain('校验通过')
    const source = new OpenMarketSource()
    expect(source.descriptor()).toMatchObject({ id: 'open-market', enabled: true, name: '开源连接器商城' })
    await source.ready()
    const result = await source.list({})
    expect(result.total).toBeGreaterThanOrEqual(3)
    expect(result.cards.map(card => card.ref.id)).toContain('context7')
    const detail = await source.detail({ sourceId: 'open-market', kind: 'mcp', id: 'context7' })
    expect(detail?.connector).toMatchObject({ runtimeMode: 'mcp-remote', authKind: 'none' })
    expect(source.mcpEntry({ sourceId: 'open-market', kind: 'mcp', id: 'context7' })).toMatchObject({
      transport: 'streamable-http',
      url: 'https://mcp.context7.com/mcp',
    })
    expect(source.detail({ sourceId: 'open-market', kind: 'mcp', id: 'missing' })).resolves.toBeUndefined()
  })

  it('CLI 插件条目映射为 cliPlugin 并带 CLI 标签，不产生 MCP 配置', async () => {
    const source = new OpenMarketSource(undefined, { index: fixture })
    await source.ready()
    const cards = (await source.list({})).cards
    expect(cards.find(card => card.ref.id === 'demo-cli')?.tags).toEqual(['CLI'])
    expect(cards.find(card => card.ref.id === 'demo-remote')?.tags).toEqual(['demo'])
    expect(await source.list({ category: 'cli-plugin' })).toMatchObject({ total: 1 })
    expect(await source.list({ text: 'demo remote' })).toMatchObject({ total: 1 })
    const detail = await source.detail({ sourceId: 'open-market', kind: 'mcp', id: 'demo-cli' })
    expect(detail?.connector).toMatchObject({ runtimeMode: 'cli', authKind: 'none', authorized: true })
    expect(detail?.meta).toContainEqual({ key: '插件包', value: '@acme/dsh-demo-cli' })
    expect(source.mcpEntry({ sourceId: 'open-market', kind: 'mcp', id: 'demo-cli' })).toBeUndefined()
    expect(source.cliPlugin({ sourceId: 'open-market', kind: 'mcp', id: 'demo-cli' })).toEqual({
      packageName: '@acme/dsh-demo-cli',
      version: '1.2.3',
      program: 'demo-cli',
    })
    expect(source.cliPlugin({ sourceId: 'open-market', kind: 'mcp', id: 'demo-remote' })).toBeUndefined()
    expect(source.mcpEntry({ sourceId: 'open-market', kind: 'mcp', id: 'demo-remote' })).toEqual({
      transport: 'streamable-http',
      url: 'https://example.com/mcp',
    })
  })

  it('可配置镜像：远端成功时覆盖内置目录并写缓存；镜像失败时依次回退缓存与内置目录', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-market-'))
    tempDirs.push(dir)
    const cacheFile = join(dir, 'cache.json')
    const { url } = await serve(JSON.stringify(fixture))
    const remote = new OpenMarketSource(undefined, { urls: [url], cacheFile })
    await remote.ready()
    expect((await remote.list({})).cards.map(card => card.ref.id)).toEqual(['demo-remote', 'demo-cli'])
    expect(remote.descriptor().error).toBeUndefined()

    // 再次请求同一实例走内存缓存；新实例在镜像失败时读上次缓存。
    const closed = await serve('{}')
    await new Promise<void>(resolve => { closed.server.close(() => resolve()) })
    servers.splice(servers.indexOf(closed.server), 1)
    const fromCache = new OpenMarketSource(undefined, { urls: [closed.url], cacheFile })
    await fromCache.ready()
    expect((await fromCache.list({})).cards.map(card => card.ref.id)).toEqual(['demo-remote', 'demo-cli'])
    expect(fromCache.descriptor().error).toContain('上次缓存')

    const fallback = new OpenMarketSource(undefined, { urls: [closed.url], cacheFile: join(dir, 'none.json') })
    await fallback.ready()
    expect((await fallback.list({})).cards.map(card => card.ref.id)).toContain('context7')
    expect(fallback.descriptor().error).toContain('内置目录')
  })

  it('解析镜像环境变量与非法索引', () => {
    expect(readMarketMirrorUrls({ DSH_CONNECTOR_MARKET_URLS: 'https://a.test/index.json, https://b.test/index.json ftp://bad' })).toEqual([
      'https://a.test/index.json',
      'https://b.test/index.json',
    ])
    expect(() => parseMarketIndex({ schemaVersion: 2, entries: [] })).toThrow('schemaVersion')
    expect(() => parseMarketIndex({ schemaVersion: 1, entries: [{ id: 'x', kind: 'other', name: 'x', summary: '' }] })).toThrow('kind')
  })

  it('校验脚本拒绝无包名的 CLI 插件与重复 id', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-market-invalid-'))
    tempDirs.push(dir)
    const file = join(dir, 'index.json')
    const { writeFile } = await import('node:fs/promises')
    await writeFile(file, JSON.stringify({
      schemaVersion: 1,
      entries: [
        { id: 'dup', kind: 'cli-plugin', name: 'A', summary: 'a', license: 'MIT', provenance: 't' },
        { id: 'dup', kind: 'mcp', name: 'B', summary: 'b', license: 'MIT', provenance: 't', transport: 'streamable-http', url: 'https://example.com/mcp' },
      ],
    }))
    const result = spawnSync(process.execPath, [validator, file], { encoding: 'utf8' })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('packageName')
    expect(result.stderr).toContain('重复的 id')
    expect(execFileSync(process.execPath, [validator, join(pluginRoot, 'marketplace/index.json')], { encoding: 'utf8' })).toContain('校验通过')
  })
})
