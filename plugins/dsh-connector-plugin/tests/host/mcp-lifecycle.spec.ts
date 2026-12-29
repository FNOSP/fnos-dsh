import { describe, expect, it, vi } from 'vitest'
import { McpInstaller } from '../../src/host/installers/mcp.ts'

describe('MCP 生命周期', () => {
  it('安装后启动/停用可注册与撤销，并保留 enabled 状态', async () => {
    const disposed: string[] = []
    const manager = {
      register: vi.fn((name: string) => {
        return () => { disposed.push(name) }
      }),
      list: () => [],
    }
    const installer = new McpInstaller()
    installer.attach(manager)
    const artifact = await installer.install(
      { sourceId: 'demo', kind: 'mcp', id: 'demo' },
      { transport: 'stdio', command: 'npx', args: ['-y', 'demo'] },
    )
    expect(artifact.extra?.enabled).toBe(true)
    expect(installer.isRunning(artifact)).toBe(true)
    installer.stop(artifact)
    expect(installer.isRunning(artifact)).toBe(false)
    expect(disposed).toEqual(['demo'])
    installer.start(artifact)
    expect(installer.isRunning(artifact)).toBe(true)
    expect(manager.register).toHaveBeenCalledTimes(2)
    installer.dispose()
  })

  it('enabled=false 的安装记录不自动恢复', async () => {
    const manager = { register: vi.fn(() => () => {}), list: () => [] }
    const installer = new McpInstaller()
    installer.attach(manager)
    installer.restore({
      ref: { sourceId: 'demo', kind: 'mcp', id: 'demo' },
      kind: 'mcp',
      name: 'demo',
      installedAt: Date.now(),
      sourceId: 'demo',
      extra: { serverName: 'demo', configJson: '{"transport":"stdio","command":"x"}', enabled: false },
    })
    expect(manager.register).not.toHaveBeenCalled()
  })
})
