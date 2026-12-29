/**
 * 远程 MCP 的 OAuth 2.1 授权链路。
 *
 * 与静态 `Authorization` 凭据不同，QQ 邮箱这类连接器在 mcp.json 里没有 auth
 * 字段：连接 MCP 时先收到 401，响应头指向 protected-resource metadata，再按
 * 标准发现 authorization server、动态注册客户端、PKCE 授权，最后把 token 注入
 * MCP 的 Authorization 头。
 *
 * @module dsh-connector/host/connectors/mcp-oauth
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { connectorHome } from '../paths.ts'
import type { ConnectorAuth } from './auth.ts'
import type { InstalledArtifact, ResourceRef } from '../../shared/types.ts'

/** MCP 条目里本模块需要的最小结构。 */
export interface McpOAuthEntry {
  transport?: string
  url?: string
  headers?: Record<string, string>
  [key: string]: unknown
}

interface ProtectedResourceMetadata {
  resource?: string
  authorization_servers?: string[]
  scopes_supported?: string[]
}

interface AuthorizationServerMetadata {
  issuer?: string
  authorization_endpoint?: string
  token_endpoint?: string
  registration_endpoint?: string
  scopes_supported?: string[]
  code_challenge_methods_supported?: string[]
}

interface OAuthDiscovery {
  resource: string
  resourceMetadataUrl: string
  authorizationServer: string
  authorizationEndpoint: string
  tokenEndpoint: string
  registrationEndpoint?: string
  scopes: string[]
}

interface ClientRegistration {
  clientId: string
  clientSecret?: string
  redirectUri: string
  scopes: string[]
}

interface OAuthCacheRecord extends ClientRegistration {
  resource: string
  authorizationServer: string
  authorizationEndpoint: string
  tokenEndpoint: string
  expiresAt?: number
  refreshToken?: string
}

interface PendingAuthorization {
  ref: ResourceRef
  discovery: OAuthDiscovery
  client: ClientRegistration
  verifier: string
  createdAt: number
}

interface TokenResponse {
  access_token?: string
  refresh_token?: string
  expires_in?: number
  scope?: string
  error?: string
  error_description?: string
}

const CALLBACK_PATH = '/dsh-connector/oauth/mcp/callback'
function shortHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 12)
}

function refKey(ref: ResourceRef): string {
  return `${ref.sourceId}:${ref.kind}:${ref.id}`
}

function credentialKey(ref: ResourceRef, suffix: string): string {
  return `mcp_oauth_${shortHash(refKey(ref))}_${suffix}`
}

function base64url(buffer: Buffer): string {
  return buffer.toString('base64').replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '')
}

async function fetchJson(url: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`)
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

/** 远程 MCP OAuth 管理器：发现、注册、PKCE、token 存取与刷新。 */
export class McpOAuthManager {
  private origin = ''
  private readonly pending = new Map<string, PendingAuthorization>()
  private readonly cache = new Map<string, OAuthCacheRecord>()

  constructor(
    private readonly credentials: ConnectorAuth,
    private readonly onAuthorized: (ref: ResourceRef, headers: Record<string, string>) => void | Promise<void>,
  ) {}

  /** Web 服务 origin，用于生成本地回调地址。 */
  setOrigin(origin: string): void {
    this.origin = origin.replace(/\/$/u, '')
  }

  get callbackPath(): string {
    return CALLBACK_PATH
  }

  private callbackUri(): string {
    if (this.origin === '') throw new Error('OAuth 回调地址尚未初始化')
    return `${this.origin}${CALLBACK_PATH}`
  }

  private cachePath(ref: ResourceRef): string {
    return join(connectorHome('cache/mcp-oauth'), `${shortHash(refKey(ref))}.json`)
  }

  private async readCache(ref: ResourceRef): Promise<OAuthCacheRecord | undefined> {
    const cached = this.cache.get(refKey(ref))
    if (cached !== undefined) return cached
    try {
      const parsed = JSON.parse(await readFile(this.cachePath(ref), 'utf8')) as OAuthCacheRecord
      if (typeof parsed.clientId !== 'string' || parsed.clientId === '') return undefined
      this.cache.set(refKey(ref), parsed)
      return parsed
    } catch {
      return undefined
    }
  }

  private async writeCache(ref: ResourceRef, record: OAuthCacheRecord): Promise<void> {
    this.cache.set(refKey(ref), record)
    await mkdir(connectorHome('cache/mcp-oauth'), { recursive: true })
    await writeFile(this.cachePath(ref), JSON.stringify(record, null, 2), 'utf8')
  }

  /** 探测远程 MCP 是否返回 OAuth challenge，并完成资源/授权服务器发现。 */
  async inspect(ref: ResourceRef, entry: McpOAuthEntry): Promise<OAuthDiscovery | undefined> {
    if (entry.transport === 'stdio' || typeof entry.url !== 'string' || entry.url === '') return undefined
    const cached = await this.readCache(ref)
    if (cached !== undefined) {
      return {
        resource: cached.resource,
        resourceMetadataUrl: `${cached.authorizationServer}/.well-known/oauth-protected-resource`,
        authorizationServer: cached.authorizationServer,
        authorizationEndpoint: cached.authorizationEndpoint,
        tokenEndpoint: cached.tokenEndpoint,
        ...(cached.authorizationEndpoint.includes('register') ? {} : {}),
        scopes: cached.scopes,
      }
    }
    let response: Response
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 10_000)
      response = await fetch(entry.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'dsh-connector', version: '1.0.0' },
          },
        }),
        signal: controller.signal,
      }).finally(() => clearTimeout(timer))
    } catch {
      return undefined
    }
    if (response.status !== 401) return undefined
    const challenge = response.headers.get('www-authenticate') ?? ''
    const match = /resource_metadata\s*=\s*(?:"([^"]+)"|([^,\s]+))/iu.exec(challenge)
    const metadataUrl = match?.[1] ?? match?.[2]
    if (metadataUrl === undefined) return undefined
    const resourceUrl = new URL(metadataUrl, entry.url).toString()
    let protectedResource: ProtectedResourceMetadata
    try {
      protectedResource = await fetchJson(resourceUrl) as ProtectedResourceMetadata
    } catch {
      return undefined
    }
    const servers = Array.isArray(protectedResource.authorization_servers) ? protectedResource.authorization_servers : []
    const authorizationServer = servers.find(item => typeof item === 'string' && item !== '')
    if (authorizationServer === undefined) return undefined
    const base = authorizationServer.replace(/\/$/u, '')
    let serverMetadata: AuthorizationServerMetadata | undefined
    for (const url of [`${base}/.well-known/oauth-authorization-server`, `${base}/.well-known/openid-configuration`]) {
      try {
        serverMetadata = await fetchJson(url) as AuthorizationServerMetadata
        if (typeof serverMetadata.authorization_endpoint === 'string' && typeof serverMetadata.token_endpoint === 'string') break
      } catch {
        serverMetadata = undefined
      }
    }
    if (serverMetadata?.authorization_endpoint === undefined || serverMetadata.token_endpoint === undefined) return undefined
    const discovery: OAuthDiscovery = {
      resource: typeof protectedResource.resource === 'string' ? protectedResource.resource : entry.url,
      resourceMetadataUrl: resourceUrl,
      authorizationServer,
      authorizationEndpoint: serverMetadata.authorization_endpoint,
      tokenEndpoint: serverMetadata.token_endpoint,
      ...(typeof serverMetadata.registration_endpoint === 'string' ? { registrationEndpoint: serverMetadata.registration_endpoint } : {}),
      scopes: Array.isArray(protectedResource.scopes_supported)
        ? protectedResource.scopes_supported.filter((item): item is string => typeof item === 'string')
        : [],
    }
    return discovery
  }

  /** 发起授权，返回浏览器地址。 */
  async begin(ref: ResourceRef, entry: McpOAuthEntry): Promise<{ url: string; resource: string } | undefined> {
    const discovery = await this.inspect(ref, entry)
    if (discovery === undefined) return undefined
    const client = await this.clientFor(ref, discovery)
    const verifier = base64url(randomBytes(32))
    const challenge = base64url(createHash('sha256').update(verifier).digest())
    const state = randomUUID()
    this.pending.set(state, {
      ref,
      discovery,
      client,
      verifier,
      createdAt: Date.now(),
    })
    const url = new URL(discovery.authorizationEndpoint)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('client_id', client.clientId)
    url.searchParams.set('redirect_uri', client.redirectUri)
    url.searchParams.set('state', state)
    url.searchParams.set('code_challenge', challenge)
    url.searchParams.set('code_challenge_method', 'S256')
    url.searchParams.set('resource', discovery.resource)
    if (client.scopes.length > 0) url.searchParams.set('scope', client.scopes.join(' '))
    return { url: url.toString(), resource: discovery.resource }
  }

  private async clientFor(ref: ResourceRef, discovery: OAuthDiscovery): Promise<ClientRegistration> {
    const cached = await this.readCache(ref)
    const redirectUri = this.callbackUri()
    if (cached !== undefined && cached.redirectUri === redirectUri && cached.authorizationServer === discovery.authorizationServer) {
      return {
        clientId: cached.clientId,
        ...(cached.clientSecret !== undefined ? { clientSecret: cached.clientSecret } : {}),
        redirectUri: cached.redirectUri,
        scopes: cached.scopes,
      }
    }
    if (discovery.registrationEndpoint === undefined) throw new Error('授权服务器未提供 dynamic client registration')
    const payload = {
      client_name: 'DSH Connector',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      ...(discovery.scopes.length > 0 ? { scope: discovery.scopes.join(' ') } : {}),
    }
    const response = await fetchJson(discovery.registrationEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload),
    }, 20_000) as { client_id?: string; client_secret?: string }
    if (typeof response.client_id !== 'string' || response.client_id === '') throw new Error('动态客户端注册失败')
    const client: ClientRegistration = {
      clientId: response.client_id,
      ...(typeof response.client_secret === 'string' && response.client_secret !== '' ? { clientSecret: response.client_secret } : {}),
      redirectUri,
      scopes: discovery.scopes,
    }
    await this.writeCache(ref, {
      ...client,
      resource: discovery.resource,
      authorizationServer: discovery.authorizationServer,
      authorizationEndpoint: discovery.authorizationEndpoint,
      tokenEndpoint: discovery.tokenEndpoint,
    })
    return client
  }

  /** 处理浏览器回调并保存 token。 */
  async callback(url: URL): Promise<{ ok: boolean; message: string }> {
    const state = url.searchParams.get('state') ?? ''
    const code = url.searchParams.get('code')
    const error = url.searchParams.get('error')
    const session = this.pending.get(state)
    if (session === undefined) return { ok: false, message: '授权会话不存在或已过期' }
    this.pending.delete(state)
    if (error !== null) return { ok: false, message: `授权失败：${error}` }
    if (code === null || code === '') return { ok: false, message: '授权回调缺少 code' }
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: session.client.redirectUri,
      client_id: session.client.clientId,
      code_verifier: session.verifier,
      resource: session.discovery.resource,
    })
    if (session.client.clientSecret !== undefined) body.set('client_secret', session.client.clientSecret)
    let token: TokenResponse
    try {
      token = await fetchJson(session.discovery.tokenEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: body.toString(),
      }, 20_000) as TokenResponse
    } catch (reason) {
      return { ok: false, message: reason instanceof Error ? reason.message : String(reason) }
    }
    if (typeof token.access_token !== 'string' || token.access_token === '') {
      return { ok: false, message: token.error_description ?? token.error ?? '授权服务器未返回 access_token' }
    }
    const expiresIn = Number(token.expires_in)
    const expiresAt = Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : undefined
    await this.saveTokens(session.ref, session.discovery, session.client, token, expiresAt)
    const headers = { Authorization: `Bearer \${credential:${credentialKey(session.ref, 'access')}}` }
    await this.onAuthorized(session.ref, headers)
    return { ok: true, message: '授权成功，正在重新连接 MCP' }
  }

  private async saveTokens(
    ref: ResourceRef,
    discovery: OAuthDiscovery,
    client: ClientRegistration,
    token: TokenResponse,
    expiresAt: number | undefined,
  ): Promise<void> {
    if (typeof token.access_token !== 'string') return
    await this.credentials.set(credentialKey(ref, 'access'), token.access_token)
    const refreshToken = typeof token.refresh_token === 'string' ? token.refresh_token : undefined
    const payload = {
      refreshToken,
      tokenEndpoint: discovery.tokenEndpoint,
      clientId: client.clientId,
      clientSecret: client.clientSecret,
      resource: discovery.resource,
      scopes: client.scopes,
      expiresAt,
    }
    await this.credentials.updateRecord(credentialKey(ref, 'grant'), async () => ({ kind: 'grant', payload }))
      .catch(async () => {
        const current = await this.readCache(ref)
        if (current !== undefined) {
          await this.writeCache(ref, {
            ...current,
            ...(refreshToken !== undefined ? { refreshToken } : {}),
            ...(expiresAt !== undefined ? { expiresAt } : {}),
          })
        }
      })
    const current = await this.readCache(ref)
    await this.writeCache(ref, {
      ...(current ?? {
        resource: discovery.resource,
        authorizationServer: discovery.authorizationServer,
        authorizationEndpoint: discovery.authorizationEndpoint,
        tokenEndpoint: discovery.tokenEndpoint,
        clientId: client.clientId,
        redirectUri: client.redirectUri,
        scopes: client.scopes,
      }),
      ...(client.clientSecret !== undefined ? { clientSecret: client.clientSecret } : {}),
      ...(expiresAt !== undefined ? { expiresAt } : {}),
      ...(refreshToken !== undefined ? { refreshToken } : {}),
    })
  }

  /** 读取已授权 headers；若 token 临近过期则用 refresh_token 刷新。 */
  async headersFor(ref: ResourceRef, _entry: McpOAuthEntry): Promise<Record<string, string> | undefined> {
    const record = await this.readCache(ref)
    if (record === undefined) return undefined
    const accessKey = credentialKey(ref, 'access')
    const status = await this.credentials.statusFor([{ key: accessKey, required: true }])
    if (!status.authorized) return undefined
    if (record.expiresAt !== undefined && record.expiresAt <= Date.now() + 60_000) {
      const refreshed = await this.refresh(ref, record)
      if (!refreshed) return undefined
    }
    return { Authorization: `Bearer \${credential:${accessKey}}` }
  }

  private async refresh(ref: ResourceRef, record: OAuthCacheRecord): Promise<boolean> {
    const grant = await this.credentials.readRecord(credentialKey(ref, 'grant')).catch(() => undefined)
    const payload = grant?.payload as { refreshToken?: string } | undefined
    const refreshToken = payload?.refreshToken ?? record.refreshToken
    if (refreshToken === undefined || record.clientId === '') return false
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: record.clientId,
      resource: record.resource,
    })
    if (record.clientSecret !== undefined) body.set('client_secret', record.clientSecret)
    try {
      const token = await fetchJson(record.tokenEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: body.toString(),
      }, 20_000) as TokenResponse
      if (typeof token.access_token !== 'string') return false
      await this.credentials.set(credentialKey(ref, 'access'), token.access_token)
      const expiresAt = typeof token.expires_in === 'number' && token.expires_in > 0 ? Date.now() + token.expires_in * 1000 : undefined
      await this.writeCache(ref, {
        ...record,
        ...(expiresAt !== undefined ? { expiresAt } : {}),
        ...(typeof token.refresh_token === 'string' ? { refreshToken: token.refresh_token } : {}),
      })
      return true
    } catch {
      return false
    }
  }

  /** 读取当前授权状态，供 UI 轮询。 */
  async authorized(ref: ResourceRef): Promise<boolean> {
    const accessKey = credentialKey(ref, 'access')
    const status = await this.credentials.statusFor([{ key: accessKey, required: true }]).catch(() => undefined)
    return status?.authorized === true
  }

  /** 清理授权 token 与客户端缓存。 */
  async revoke(ref: ResourceRef): Promise<void> {
    await this.credentials.clear(credentialKey(ref, 'access')).catch(() => undefined)
    await this.credentials.clear(credentialKey(ref, 'grant')).catch(() => undefined)
    this.cache.delete(refKey(ref))
    try {
      const { rm } = await import('node:fs/promises')
      await rm(this.cachePath(ref), { force: true })
    } catch {
      // best effort
    }
  }
}

export type { InstalledArtifact }
