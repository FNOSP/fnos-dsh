import { describe, expect, it, vi } from 'vitest'
import type { McpManagedServerView } from '@deepseek-ai/dsh-mcp-manager'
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

describe('官方 mcpManager OAuth 契约（0.4.0-rc.1）', () => {
  it('oauth 安装写入稳定的 credentialKey，并保留停用/重启生命周期', async () => {
    const registered = new Map<string, Record<string, unknown>>()
    const manager = {
      register: vi.fn((name: string, entry: Record<string, unknown>) => {
        registered.set(name, entry)
        return () => { registered.delete(name) }
      }),
      list: () => [...registered.keys()].map(name => ({ name, configured: true, status: { state: 'closed' as const, result: { closeConfirmed: true } } })),
    }
    const installer = new McpInstaller()
    installer.attach(manager)
    const artifact = await installer.install(
      { sourceId: 'demo', kind: 'mcp', id: 'remote/server' },
      { transport: 'streamable-http', url: 'https://example.test/mcp' },
      { name: 'remote-server', oauth: true },
    )
    expect(registered.get('remote-server')).toMatchObject({
      transport: 'streamable-http',
      url: 'https://example.test/mcp',
      oauth: { credentialKey: 'mcp-client/remote-server' },
    })
    expect(artifact.extra?.mcpOAuth).toBe(true)
    expect(artifact.extra?.mcpOAuthAuthorized).toBe(false)
    installer.stop(artifact)
    expect(registered.has('remote-server')).toBe(false)
    installer.restart(artifact)
    expect(registered.get('remote-server')).toMatchObject({ oauth: { credentialKey: 'mcp-client/remote-server' } })
    installer.dispose()
  })

  it('授权走官方 startAuthorization / signOut，连接状态来自 manager.list()', async () => {
    let status = { state: 'waiting-authorization' as const, reason: 'missing' as const, lastError: 'missing grant' }
    let view: Record<string, unknown> = {
      name: 'oauth-demo',
      configured: true,
      status,
      authorization: { id: 'attempt-1', phase: 'waiting-browser', authorizationUrl: 'https://auth.example/authorize?state=x' },
    }
    const manager = {
      register: vi.fn(() => () => {}),
      list: vi.fn(() => [view as unknown as McpManagedServerView]),
      startAuthorization: vi.fn(async () => (view as unknown as McpManagedServerView).authorization!),
      signOut: vi.fn(async () => { status = { state: 'waiting-authorization' as const, reason: 'missing' as const, lastError: 'missing grant' } }),
    }
    const installer = new McpInstaller()
    installer.attach(manager)
    const artifact = await installer.install(
      { sourceId: 'demo', kind: 'mcp', id: 'oauth-demo' },
      { transport: 'streamable-http', url: 'https://example.test/mcp' },
      { name: 'oauth-demo', oauth: true },
    )
    expect(installer.isAuthorized('oauth-demo')).toBe(false)
    expect(installer.status('oauth-demo')).toEqual({ state: 'waiting-authorization', lastError: 'missing grant' })
    const started = await installer.startAuthorization('oauth-demo')
    expect(manager.startAuthorization).toHaveBeenCalledWith('oauth-demo')
    expect(started.authorizationUrl).toBe('https://auth.example/authorize?state=x')
    expect(installer.authorization('oauth-demo')?.phase).toBe('waiting-browser')
    view = { ...view, status: { state: 'connected' as const, toolCount: 3, connectedAt: 1 }, authorization: { id: 'attempt-1', phase: 'authorized' } }
    expect(installer.isAuthorized('oauth-demo')).toBe(true)
    expect(installer.status('oauth-demo')).toEqual({ state: 'connected', toolCount: 3 })
    await installer.signOut('oauth-demo')
    expect(manager.signOut).toHaveBeenCalledWith('oauth-demo')
    installer.uninstall(artifact)
  })

  it('把旧版自研 MCP OAuth 记录迁移到官方 credentialKey，并给出重授权提示', async () => {
    const installer = new McpInstaller()
    const artifact = {
      ref: { sourceId: 'demo', kind: 'mcp' as const, id: 'legacy' },
      kind: 'mcp' as const,
      name: 'Legacy',
      installedAt: 1,
      sourceId: 'demo',
      extra: {
        serverName: 'legacy',
        enabled: true,
        mcpOAuth: true,
        mcpOAuthAuthorized: true,
        configJson: JSON.stringify({ transport: 'streamable-http', url: 'https://example.test/mcp', headers: { Authorization: 'Bearer old-token', 'X-Trace': '1' } }),
      },
    }
    const migrated = installer.migrateLegacyOAuth(artifact)
    expect(migrated?.changed).toBe(true)
    expect(migrated?.message).toContain('重新授权')
    const entry = JSON.parse(migrated!.configJson) as Record<string, any>
    expect(entry.oauth).toEqual({ credentialKey: 'mcp-client/legacy' })
    expect(entry.headers).toEqual({ 'X-Trace': '1' })
    // 已经是新格式的记录不再迁移。
    const modern = { ...artifact, extra: { ...artifact.extra, configJson: migrated!.configJson } }
    expect(installer.migrateLegacyOAuth(modern)).toBeUndefined()
  })
})
