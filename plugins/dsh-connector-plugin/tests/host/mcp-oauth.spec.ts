import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConnectorAuth } from '../../src/host/connectors/auth.ts'
import { McpOAuthManager } from '../../src/host/connectors/mcp-oauth.ts'

describe('远程 MCP OAuth 2.1', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('发现 401、动态注册、PKCE 回调并保存 Bearer 模板', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-mcp-oauth-'))
    process.env.DSH_HOME = join(root, 'dsh')
    const store = new Map<string, unknown>()
    const credentials = new ConnectorAuth()
    credentials.attach({
      describe: async ref => ({ configured: store.has(ref), ...(store.has(ref) ? { masked: '***' } : {}) }),
      set: async (ref, value) => { store.set(ref, value) },
      unset: async ref => { store.delete(ref) },
      readRecord: async key => {
        const value = store.get(key)
        return typeof value === 'object' && value !== null ? value as { kind: 'grant'; payload?: unknown } : undefined
      },
      modifyRecord: async (key, mutate) => {
        const value = store.get(key)
        const current = typeof value === 'object' && value !== null ? value as { kind: 'grant'; payload?: unknown } : undefined
        const next = await mutate(current)
        if (next !== undefined) store.set(key, next)
        return next
      },
    })
    const authorized: Array<{ ref: string; headers: Record<string, string> }> = []
    const manager = new McpOAuthManager(credentials, (ref, headers) => {
      authorized.push({ ref: `${ref.sourceId}:${ref.id}`, headers })
    })
    manager.setOrigin('http://127.0.0.1:8070')

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === 'https://resource.example/mcp' && init?.method === 'POST') {
        return new Response('{}', {
          status: 401,
          headers: { 'www-authenticate': 'Bearer resource_metadata="https://resource.example/.well-known/oauth-protected-resource"' },
        })
      }
      if (url.endsWith('/.well-known/oauth-protected-resource')) {
        return Response.json({
          resource: 'https://resource.example/mcp',
          authorization_servers: ['https://auth.example'],
          scopes_supported: ['mail:read', 'mail:send'],
        })
      }
      if (url.endsWith('/.well-known/oauth-authorization-server')) {
        return Response.json({
          issuer: 'https://auth.example',
          authorization_endpoint: 'https://auth.example/authorize',
          token_endpoint: 'https://auth.example/token',
          registration_endpoint: 'https://auth.example/register',
        })
      }
      if (url === 'https://auth.example/register') {
        return Response.json({ client_id: 'client-1' })
      }
      if (url === 'https://auth.example/token') {
        return Response.json({ access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 })
      }
      return new Response('not found', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const entry = { transport: 'streamable-http', url: 'https://resource.example/mcp' }
    const started = await manager.begin({ sourceId: 'workbuddy', kind: 'mcp', id: 'qq-mail' }, entry)
    expect(started?.url).toContain('https://auth.example/authorize')
    const authorize = new URL(started!.url)
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256')
    expect(authorize.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:8070/dsh-connector/oauth/mcp/callback')
    const state = authorize.searchParams.get('state')!
    const result = await manager.callback(new URL(`http://127.0.0.1:8070/dsh-connector/oauth/mcp/callback?code=code-1&state=${encodeURIComponent(state)}`))
    expect(result.ok).toBe(true)
    expect(authorized).toHaveLength(1)
    expect(authorized[0]?.headers.Authorization).toContain('${credential:')
    expect(await manager.authorized({ sourceId: 'workbuddy', kind: 'mcp', id: 'qq-mail' })).toBe(true)
    const headers = await manager.headersFor({ sourceId: 'workbuddy', kind: 'mcp', id: 'qq-mail' }, entry)
    expect(headers?.Authorization).toContain('${credential:')
  })
})
