import { describe, expect, it } from 'vitest'
import { buildAuthorizeUrl, createPkcePair, OAuthFlowManager, parseOAuthCallback, type OAuthProfile } from '../../src/host/connectors/oauth.ts'
import { ConnectorAuth } from '../../src/host/connectors/auth.ts'

const profile: OAuthProfile = {
  id: 'demo',
  label: 'Demo OAuth',
  credentialKey: 'OAUTH_DEMO',
  authorizeUrl: 'https://auth.example.com/authorize',
  tokenUrl: 'https://auth.example.com/token',
  clientId: 'client-1',
  redirectUri: 'http://127.0.0.1:8070/dsh-connector/oauth/callback',
  scopes: ['read', 'write'],
}

describe('OAuth PKCE', () => {
  it('生成 S256 challenge，授权 URL 带 state 与 scope', () => {
    const pair = createPkcePair()
    expect(pair.verifier.length).toBeGreaterThan(20)
    expect(pair.challenge).not.toBe(pair.verifier)
    const url = new URL(buildAuthorizeUrl(profile, 'state-1', pair.challenge))
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('scope')).toBe('read write')
    expect(url.searchParams.get('state')).toBe('state-1')
  })

  it('解析回调中的 code/state/error', () => {
    expect(parseOAuthCallback(new URL('http://x/?code=a&state=b'))).toEqual({ code: 'a', state: 'b' })
    expect(parseOAuthCallback(new URL('http://x/?error=denied'))).toEqual({ error: 'denied' })
  })

  it('完整 Flow：notify → callback → token 交换 → commit grant', async () => {
    const manager = new OAuthFlowManager([profile], new ConnectorAuth(), async () => new Response(JSON.stringify({
      access_token: 'access-1',
      refresh_token: 'refresh-1',
      token_type: 'Bearer',
      expires_in: 3600,
    }), { status: 200, headers: { 'content-type': 'application/json' } }))
    let flow: Parameters<Parameters<OAuthFlowManager['attach']>[0]['registerFlow']>[0] | undefined
    manager.attach({
      registerFlow: (definition) => {
        flow = definition
        return () => {}
      },
    })
    expect(flow).toBeDefined()
    let authorizeUrl = ''
    let committed: unknown
    const run = flow!.run({
      method: 'pkce',
      signal: new AbortController().signal,
      notify: notice => { authorizeUrl = notice.url ?? '' },
      prompt: async () => '',
      commit: async record => { committed = record },
    })
    await new Promise(resolve => setTimeout(resolve, 10))
    const state = new URL(authorizeUrl).searchParams.get('state')
    expect(manager.handleCallback(new URL(`${profile.redirectUri}?code=code-1&state=${state}`))).toBe(true)
    await run
    expect(committed).toMatchObject({ kind: 'grant', payload: { access_token: 'access-1' } })
  })
})
