import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ConnectorStore } from '../../src/host/store.ts'
import { ConnectorHub, type PluginManagerFace } from '../../src/host/hub.ts'
import type { MarketSourceAdapter } from '../../src/host/sources/types.ts'

const directories: string[] = []
afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

const ref = { sourceId: 'cli-market', kind: 'mcp', id: 'demo' } as const

function source(): MarketSourceAdapter {
  return {
    descriptor: () => ({
      id: 'cli-market',
      name: 'CLI 连接器插件市场',
      kinds: ['mcp'],
      mode: 'builtin',
      enabled: true,
      builtin: true,
    }),
    list: async () => ({ sourceId: 'cli-market', cards: [] }),
    detail: async resource => resource.id !== 'demo' ? undefined : {
      ref: resource,
      kind: 'mcp',
      name: 'Demo CLI',
      summary: '演示独立 CLI 连接器插件包',
      installed: false,
      connector: {
        id: 'demo',
        category: 'cli',
        phase: 'available',
        authKind: 'none',
        fields: [],
        runtimeMode: 'cli',
        authorized: true,
      },
    },
    cliPlugin: resource => resource.id !== 'demo'
      ? undefined
      : { packageName: '@acme/dsh-demo', version: '1.2.3', program: 'demo-cli' },
  }
}

function fakeManager(): { manager: PluginManagerFace; calls: unknown[][] } {
  const calls: unknown[][] = []
  const applied = (target: string) => ({ changed: true, application: 'applied' as const, stage: 'install', target })
  return {
    calls,
    manager: {
      async installBundle(spec, options) {
        calls.push(['installBundle', spec, options])
        return { ...applied(spec), version: '1.2.3' }
      },
      async setBundleEnabled(name, enabled) {
        calls.push(['setBundleEnabled', name, enabled])
        return applied(name)
      },
      async removeBundle(name) {
        calls.push(['removeBundle', name])
        return applied(name)
      },
      async listBundles(options) {
        calls.push(['listBundles', options])
        return [{ name: '@acme/dsh-demo', installed: true, enabled: true, version: '1.2.3' }]
      },
      async listPlugins() { return [] },
      async setPluginEnabled() { return applied('plugin') },
    },
  }
}

async function setup(): Promise<{ hub: ConnectorHub; store: ConnectorStore }> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-cli-plugin-hub-'))
  directories.push(directory)
  const previousHome = process.env.HOME
  const previousDshHome = process.env.DSH_HOME
  process.env.HOME = join(directory, 'home')
  process.env.DSH_HOME = join(directory, 'dsh-home')
  const store = new ConnectorStore(join(directory, 'state.json'))
  await store.load()
  const hub = new ConnectorHub(store)
  hub.registerAdapter(source())
  afterEachRestore.push(() => {
    process.env.HOME = previousHome
    if (previousDshHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousDshHome
  })
  return { hub, store }
}

const afterEachRestore: Array<() => void> = []
afterEach(() => { for (const restore of afterEachRestore.splice(0)) restore() })

describe('连接器分发独立 CLI 连接器插件包', () => {
  it('安装、详情、启停、卸载都走官方 pluginManager，不再注册为 MCP', async () => {
    const { hub } = await setup()
    const { manager, calls } = fakeManager()
    hub.attachPluginManager(manager)
    const artifact = await hub.install({ ref })
    expect(artifact).toMatchObject({
      ref,
      kind: 'mcp',
      name: 'Demo CLI',
      version: '1.2.3',
      extra: { cliPlugin: true, packageName: '@acme/dsh-demo', cliProgram: 'demo-cli', enabled: true },
    })
    expect(calls[0]).toEqual(['installBundle', '@acme/dsh-demo@1.2.3', { enabled: true }])

    const detail = await hub.detail(ref)
    expect(detail?.extra).toMatchObject({ cliPlugin: true, enabled: true })
    expect(detail?.connector).toMatchObject({ runtimeMode: 'cli', authKind: 'none', authorized: true, connected: true })

    expect(await hub.startConnector(ref)).toEqual({ enabled: true })
    expect(await hub.stopConnector(ref)).toEqual({ enabled: false })
    expect(calls.slice(1, 3)).toEqual([
      ['setBundleEnabled', '@acme/dsh-demo', true],
      ['setBundleEnabled', '@acme/dsh-demo', false],
    ])
    expect((await hub.detail(ref))?.extra?.enabled).toBe(false)
    expect((await hub.installed('mcp')).map(item => item.ref.id)).toContain('demo')

    await hub.uninstall({ ref })
    expect(calls.at(-1)).toEqual(['removeBundle', '@acme/dsh-demo'])
    expect((await hub.installed('mcp')).map(item => item.ref.id)).not.toContain('demo')
  })

  it('旧版 WorkBuddy CLI 桥记录在加载时移除且不恢复为 MCP', async () => {
    const { hub, store } = await setup()
    const registered: string[] = []
    await store.upsertInstalled({
      ref: { sourceId: 'workbuddy', kind: 'mcp', id: 'legacy-cli' },
      kind: 'mcp',
      name: 'legacy-cli',
      installedAt: 0,
      sourceId: 'workbuddy',
      extra: { cli: true, serverName: 'legacy-cli', configJson: '{"transport":"stdio","command":"node","args":["cli-bridge.mjs"]}', enabled: true },
    })
    hub.attachMcp({
      register: (name) => { registered.push(name); return () => {} },
      list: () => [],
    })
    // attachMcp 恢复已安装项时也不能把旧 CLI 桥记录注册为 MCP（其 cli-bridge 资产已移除）。
    expect(registered).toEqual([])
    hub.attachPluginManager({
      async listPlugins() { return [] },
      async setPluginEnabled() { return { changed: true, application: 'applied', stage: 'enable', target: 'x' } },
    })
    const state = await hub.state()
    expect(state.installed.map(item => item.ref.id)).not.toContain('legacy-cli')
    expect(registered).not.toContain('legacy-cli')
    expect(store.snapshot().installed.map(item => item.ref.id)).not.toContain('legacy-cli')
  })
})
