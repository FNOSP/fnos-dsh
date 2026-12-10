/**
 * 通用 OAuth 2.0 授权 Flow（PKCE）。
 *
 * DSH 的 `ctx.authorization` 提供授权流程注册表：插件注册 Flow 后，
 * 连接器目录的「授权」按钮调用 `authorization.begin({ key, method })`，
 * Flow 负责展示授权 URL、接收回调、换取 token 并写入 `ctx.credentials`。
 *
 * 本模块只实现标准授权码 + PKCE；各厂商差异由 `OAuthProfile` 描述
 * （authorize/token 端点、clientId、scopes），不把厂商逻辑写死在代码里。
 *
 * @module dsh-connector/host/connectors/oauth
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { packageRoot } from '../paths.ts'
import type { ConnectorAuth } from './auth.ts'

export interface OAuthProfile {
  id: string
  label: string
  credentialKey: string
  authorizeUrl: string
  tokenUrl: string
  clientId: string
  scopes?: string[]
  /** 回调地址，必须是本服务可访问的 HTTP(S) 地址。 */
  redirectUri: string
}

export interface OAuthAuthorizationSessionLike {
  readonly method: string
  readonly signal: AbortSignal
  commit(record: { kind: 'grant'; payload: unknown }): Promise<void>
  notify(notice: { message: string; url?: string; code?: string }): void
  prompt(prompt: { kind: 'text' | 'secret' | 'select'; message: string; placeholder?: string; options?: unknown }): Promise<string>
}

export interface OAuthAuthorizationFace {
  registerFlow(flow: {
    key: string
    label: string
    methods: Array<{ id: string; label: string }>
    run(session: OAuthAuthorizationSessionLike): Promise<void>
  }): () => void
}

interface PendingAuthorization {
  profile: OAuthProfile
  verifier: string
  resolve: (code: string) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

const CALLBACK_TIMEOUT_MS = 5 * 60 * 1000

/** 生成 PKCE verifier / challenge（S256）。 */
export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(32))
  const challenge = base64url(createHash('sha256').update(verifier).digest())
  return { verifier, challenge }
}

/** 构造授权 URL。 */
export function buildAuthorizeUrl(profile: OAuthProfile, state: string, challenge: string): string {
  const url = new URL(profile.authorizeUrl)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', profile.clientId)
  url.searchParams.set('redirect_uri', profile.redirectUri)
  url.searchParams.set('state', state)
  url.searchParams.set('code_challenge', challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  if (profile.scopes !== undefined && profile.scopes.length > 0) url.searchParams.set('scope', profile.scopes.join(' '))
  return url.toString()
}

/** 从回调 URL 读取 code/state/error。 */
export function parseOAuthCallback(url: URL): { code?: string; state?: string; error?: string } {
  return {
    ...(url.searchParams.get('code') !== null ? { code: url.searchParams.get('code') as string } : {}),
    ...(url.searchParams.get('state') !== null ? { state: url.searchParams.get('state') as string } : {}),
    ...(url.searchParams.get('error') !== null ? { error: url.searchParams.get('error') as string } : {}),
  }
}

export class OAuthFlowManager {
  private readonly pending = new Map<string, PendingAuthorization>()
  private readonly disposers: Array<() => void> = []
  private authorization: OAuthAuthorizationFace | undefined

  constructor(
    private readonly profiles: OAuthProfile[],
    private readonly credentials: ConnectorAuth,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly onGrant?: (ref: string, profile: OAuthProfile, payload: Record<string, unknown>) => void | Promise<void>,
  ) {}

  /** 注册所有 profile 对应的 AuthorizationFlow。 */
  attach(authorization: OAuthAuthorizationFace): void {
    this.detach()
    this.authorization = authorization
    for (const profile of this.profiles) {
      this.disposers.push(authorization.registerFlow({
        key: profile.credentialKey,
        label: profile.label,
        methods: [{ id: 'pkce', label: '浏览器授权' }],
        run: session => this.run(profile, session),
      }))
    }
  }

  detach(): void {
    for (const dispose of this.disposers.splice(0)) dispose()
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error('授权已取消'))
    }
    this.pending.clear()
    this.authorization = undefined
  }

  /** 处理 OAuth 回调；返回是否匹配到进行中的授权。 */
  handleCallback(url: URL): boolean {
    const { code, state, error } = parseOAuthCallback(url)
    if (state === undefined) return false
    const pending = this.pending.get(state)
    if (pending === undefined) return false
    this.pending.delete(state)
    clearTimeout(pending.timer)
    if (error !== undefined) pending.reject(new Error(`授权失败：${error}`))
    else if (code === undefined) pending.reject(new Error('授权回调缺少 code'))
    else pending.resolve(code)
    return true
  }

  /** 用 refresh_token 刷新 grant。 */
  async refresh(profile: OAuthProfile): Promise<boolean> {
    const record = await this.credentials.readRecord(profile.credentialKey)
    const payload = asTokenPayload(record?.payload)
    if (payload?.refresh_token === undefined) return false
    const response = await this.fetchImpl(profile.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: String(payload.refresh_token),
        client_id: profile.clientId,
      }).toString(),
    })
    if (!response.ok) return false
    const next = await response.json() as Record<string, unknown>
    await this.credentials.updateRecord(profile.credentialKey, async current => ({
      kind: 'grant',
      payload: { ...asTokenPayload(current?.payload), ...next, obtained_at: Date.now() },
    }))
    return true
  }

  private async run(profile: OAuthProfile, session: OAuthAuthorizationSessionLike): Promise<void> {
    const { verifier, challenge } = createPkcePair()
    const state = `${profile.id}-${randomUUID()}`
    const authorizeUrl = buildAuthorizeUrl(profile, state, challenge)

    const code = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(state)
        reject(new Error('授权超时'))
      }, CALLBACK_TIMEOUT_MS)
      this.pending.set(state, { profile, verifier, resolve, reject, timer })
      session.signal.addEventListener('abort', () => {
        const pending = this.pending.get(state)
        if (pending === undefined) return
        this.pending.delete(state)
        clearTimeout(pending.timer)
        reject(new Error('授权已取消'))
      }, { once: true })
      session.notify({ message: `请在浏览器完成 ${profile.label} 授权`, url: authorizeUrl })
    })

    const response = await this.fetchImpl(profile.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: profile.redirectUri,
        client_id: profile.clientId,
        code_verifier: verifier,
      }).toString(),
    })
    if (!response.ok) throw new Error(`Token 交换失败：HTTP ${response.status}`)
    const tokens = await response.json() as Record<string, unknown>
    await session.commit({ kind: 'grant', payload: { ...tokens, obtained_at: Date.now() } })
    await this.onGrant?.(profile.credentialKey, profile, tokens)
  }
}

function base64url(buffer: Buffer): string {
  return buffer.toString('base64').replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

function asTokenPayload(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined
}


/** 读取内置 OAuth profile 配置（可为空；厂商接入时只改 JSON）。 */
export function loadOAuthProfiles(): OAuthProfile[] {
  try {
    const raw = readFileSync(join(packageRoot(), 'assets', 'oauth-profiles.json'), 'utf8')
    const parsed = JSON.parse(raw) as { profiles?: unknown[] }
    const list = Array.isArray(parsed.profiles) ? parsed.profiles : []
    return list.map(item => {
      const value = item as Record<string, unknown>
      const id = typeof value.id === 'string' ? value.id : ''
      const credentialKey = typeof value.credentialKey === 'string' ? value.credentialKey : ''
      const authorizeUrl = typeof value.authorizeUrl === 'string' ? value.authorizeUrl : ''
      const tokenUrl = typeof value.tokenUrl === 'string' ? value.tokenUrl : ''
      const clientId = typeof value.clientId === 'string' ? value.clientId : ''
      const redirectUri = typeof value.redirectUri === 'string' ? value.redirectUri : ''
      if (id === '' || credentialKey === '' || authorizeUrl === '' || tokenUrl === '' || clientId === '' || redirectUri === '') return undefined
      return {
        id,
        credentialKey,
        label: typeof value.label === 'string' ? value.label : id,
        authorizeUrl,
        tokenUrl,
        clientId,
        redirectUri,
        ...(Array.isArray(value.scopes) ? { scopes: value.scopes.filter((scope): scope is string => typeof scope === 'string') } : {}),
      } satisfies OAuthProfile
    }).filter((profile): profile is OAuthProfile => profile !== undefined)
  } catch {
    return []
  }
}
