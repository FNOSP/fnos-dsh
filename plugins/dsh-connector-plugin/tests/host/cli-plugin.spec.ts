import { describe, expect, it } from 'vitest'
import {
  CliPluginInstaller,
  isCliPluginArtifact,
  type CliPluginBundleView,
  type CliPluginChange,
  type CliPluginManagerFace,
} from '../../src/host/installers/cli-plugin.ts'
import type { InstalledArtifact, ResourceRef } from '../../src/shared/types.ts'

const ref: ResourceRef = { sourceId: 'market', kind: 'mcp', id: 'demo' }

function fakeManager(result: Partial<CliPluginChange> = {}): {
  manager: CliPluginManagerFace
  calls: Array<{ method: string; args: unknown[] }>
  bundles: Map<string, CliPluginBundleView>
} {
  const calls: Array<{ method: string; args: unknown[] }> = []
  const bundles = new Map<string, CliPluginBundleView>([['@acme/dsh-demo', { name: '@acme/dsh-demo', installed: true, enabled: true, version: '1.2.3' }]])
  const settled = (target: string): CliPluginChange => ({ changed: true, application: 'applied', stage: 'install', target, ...result })
  return {
    calls,
    bundles,
    manager: {
      async installBundle(spec, options) {
        calls.push({ method: 'installBundle', args: [spec, options] })
        addBundle(bundles, spec)
        return settled(spec)
      },
      async setBundleEnabled(name, enabled) {
        calls.push({ method: 'setBundleEnabled', args: [name, enabled] })
        return settled(name)
      },
      async removeBundle(name) {
        calls.push({ method: 'removeBundle', args: [name] })
        bundles.delete(name)
        return settled(name)
      },
      async listBundles(options) {
        calls.push({ method: 'listBundles', args: [options] })
        const names = options?.names ?? [...bundles.keys()]
        return names.map(name => bundles.get(name)).filter((item): item is CliPluginBundleView => item !== undefined)
      },
    },
  }
}

function packageNameOf(spec: string): string {
  const at = spec.lastIndexOf('@')
  return at > 0 ? spec.slice(0, at) : spec
}

function versionOf(spec: string): string | undefined {
  const at = spec.lastIndexOf('@')
  return at > 0 ? spec.slice(at + 1) : undefined
}

function addBundle(bundles: Map<string, CliPluginBundleView>, spec: string): void {
  const name = packageNameOf(spec)
  const version = versionOf(spec)
  bundles.set(name, { name, installed: true, enabled: true, ...(version !== undefined ? { version } : {}) })
}

describe('独立 CLI 连接器插件包分发', () => {
  it('通过官方 pluginManager 安装并启用，记录 packageName 与版本', async () => {
    const { manager, calls } = fakeManager({ version: '1.2.3' })
    const installer = new CliPluginInstaller()
    installer.attach(manager)
    const artifact = await installer.install(ref, { packageName: '@acme/dsh-demo', version: '1.2.3', program: 'acme' })
    expect(calls[0]).toEqual({ method: 'installBundle', args: ['@acme/dsh-demo@1.2.3', { enabled: true }] })
    expect(artifact).toMatchObject({
      ref,
      kind: 'mcp',
      name: 'acme',
      version: '1.2.3',
      extra: { cliPlugin: true, packageName: '@acme/dsh-demo', cliProgram: 'acme', enabled: true },
    })
    expect(isCliPluginArtifact(artifact)).toBe(true)
  })

  it('未声明版本时按包名安装；没有 program 时用包名展示', async () => {
    const { manager, calls } = fakeManager()
    const installer = new CliPluginInstaller()
    installer.attach(manager)
    const artifact = await installer.install(ref, { packageName: '@acme/dsh-demo' })
    expect(calls[0]?.args[0]).toBe('@acme/dsh-demo')
    expect(artifact.name).toBe('@acme/dsh-demo')
    expect(artifact.extra?.cliProgram).toBeUndefined()
  })

  it('安装失败或取消时抛出带错误码的原因', async () => {
    const failed = fakeManager({ application: 'failed', error: { code: 'incompatible-version', diagnostic: '需要 DSH 0.4.0' } })
    const first = new CliPluginInstaller()
    first.attach(failed.manager)
    await expect(first.install(ref, { packageName: '@acme/dsh-demo' })).rejects.toThrow('incompatible-version')

    const cancelled = fakeManager({ application: 'cancelled' })
    const second = new CliPluginInstaller()
    second.attach(cancelled.manager)
    await expect(second.install(ref, { packageName: '@acme/dsh-demo' })).rejects.toThrow('已取消')
  })

  it('启停与卸载走官方 pluginManager，并容忍已移除的 bundle', async () => {
    const { manager, calls, bundles } = fakeManager()
    const installer = new CliPluginInstaller()
    installer.attach(manager)
    const artifact = await installer.install(ref, { packageName: '@acme/dsh-demo' })
    await installer.setEnabled(artifact, false)
    await installer.setEnabled(artifact, true)
    await installer.uninstall(artifact)
    expect(calls.map(call => call.method)).toEqual(['installBundle', 'setBundleEnabled', 'setBundleEnabled', 'removeBundle'])
    expect(calls[1]?.args).toEqual(['@acme/dsh-demo', false])
    expect(calls[2]?.args).toEqual(['@acme/dsh-demo', true])
    expect(calls[3]?.args).toEqual(['@acme/dsh-demo'])
    expect(await installer.bundleState('@acme/dsh-demo')).toBeUndefined()
    expect([...bundles.keys()]).not.toContain('@acme/dsh-demo')

    const unknown = fakeManager({ application: 'failed', error: { code: 'unknown-plugin' } })
    const tolerant = new CliPluginInstaller()
    tolerant.attach(unknown.manager)
    await expect(tolerant.uninstall(artifact)).resolves.toBeUndefined()
    unknown.bundles.clear()
    expect(await tolerant.bundleState('@acme/dsh-demo')).toBeUndefined()
    expect(unknown.calls.at(-1)).toEqual({ method: 'listBundles', args: [{ names: ['@acme/dsh-demo'] }] })
  })

  it('缺少 pluginManager 或安装记录缺包名时给出明确错误', async () => {
    const installer = new CliPluginInstaller()
    await expect(installer.install(ref, { packageName: '@acme/dsh-demo' })).rejects.toThrow('DSH 插件管理器不可用')
    const { manager } = fakeManager()
    installer.attach(manager)
    const broken: InstalledArtifact = {
      ref,
      kind: 'mcp',
      name: 'demo',
      installedAt: 0,
      sourceId: 'market',
      extra: { cliPlugin: true },
    }
    await expect(installer.setEnabled(broken, true)).rejects.toThrow('缺少 CLI 连接器插件包名')
    await expect(installer.uninstall(broken)).rejects.toThrow('缺少 CLI 连接器插件包名')
  })
})
