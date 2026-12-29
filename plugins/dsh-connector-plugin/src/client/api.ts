import type {
  ConnectorState,
  InstallRequest,
  InstalledArtifact,
  ResourceDetail,
  ResourceKind,
  ResourceRef,
  ListResult,
  UninstallRequest,
} from '../shared/types.ts'

const PREFIX = '/dsh-connector'

/** 安装冲突：目标上已有同名技能，需要用户确认覆盖。 */
export class InstallConflictError extends Error {
  constructor(readonly targets: string[], message: string) {
    super(message)
    this.name = 'InstallConflictError'
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${PREFIX}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  })
  const payload = await response.json() as {
    ok: boolean
    value?: T
    error?: { code: string; message: string; targets?: string[] }
  }
  if (!payload.ok) {
    if (payload.error?.code === 'install-conflict') {
      throw new InstallConflictError(payload.error.targets ?? [], payload.error.message)
    }
    throw new Error(payload.error?.message ?? `请求失败（HTTP ${response.status}）`)
  }
  if (payload.value === undefined) throw new Error(`请求失败（HTTP ${response.status}）`)
  return payload.value
}

/** 浏览器端连接器 API。 */
export const connectorApi = {
  state: () => request<ConnectorState>('/state'),
  list: (params: { kind: ResourceKind; query?: string; category?: string; sourceId?: string; limit?: number; cursor?: string }) => {
    const searchParams = new URLSearchParams({ kind: params.kind })
    if (params.query !== undefined && params.query !== '') searchParams.set('query', params.query)
    if (params.category !== undefined && params.category !== '') searchParams.set('category', params.category)
    if (params.sourceId !== undefined && params.sourceId !== '') searchParams.set('sourceId', params.sourceId)
    if (params.limit !== undefined) searchParams.set('limit', String(params.limit))
    if (params.cursor !== undefined) searchParams.set('cursor', params.cursor)
    return request<ListResult>(`/list?${searchParams.toString()}`)
  },
  /** 创建自定义连接器（remote MCP）。 */
  /** 保存连接器凭据（写入 DSH 凭据服务）。 */
  setConnectorCredential: (connectorId: string, key: string, value: string, sourceId?: string) => request<{ saved: boolean }>('/connectors/credential', {
    method: 'POST',
    body: JSON.stringify({ connectorId, key, value, ...(sourceId !== undefined ? { sourceId } : {}) }),
  }),
  /** 翻译能力探测：翻译插件未启用时 available=false。 */
  translateStatus: () => request<{ available: boolean; maxTextChars: number }>('/translate/status'),
  /** 调用可选翻译服务；返回空串表示服务不可用或翻译失败。 */
  translate: (text: string, targetLanguage = 'zh-CN') => request<{ available: boolean; translated: string }>('/translate', {
    method: 'POST',
    body: JSON.stringify({ text, targetLanguage }),
  }),
  detail: (ref: ResourceRef, path?: string) => {
    const searchParams = new URLSearchParams({ sourceId: ref.sourceId, kind: ref.kind, id: ref.id })
    if (ref.version !== undefined) searchParams.set('version', ref.version)
    // 同名技能可能存在于多个目录：带上具体路径，详情才能定位到那一条。
    if (path !== undefined && path !== '') searchParams.set('path', path)
    return request<ResourceDetail>(`/detail?${searchParams.toString()}`)
  },
  install: (body: InstallRequest) => request<InstalledArtifact>('/install', { method: 'POST', body: JSON.stringify(body) }),
  uninstall: (body: UninstallRequest) => request<{ removed: boolean; artifact?: InstalledArtifact }>('/uninstall', { method: 'POST', body: JSON.stringify(body) }),
  startConnector: (ref: ResourceRef) => request<{ enabled: boolean; state?: string; toolCount?: number }>('/connector/start', { method: 'POST', body: JSON.stringify({ ref }) }),
  cliAuthorize: (ref: ResourceRef) => request<{ url?: string; running: boolean }>('/connector/cli-auth', { method: 'POST', body: JSON.stringify({ ref }) }),
  cliAuthStatus: (ref: ResourceRef) => request<{
    authorized: boolean
    canLogout: boolean
    authUrl?: string
    progress?: { phase: string; step: number; total: number; label?: string; url?: string; message?: string }
  }>('/connector/cli-auth/status', { method: 'POST', body: JSON.stringify({ ref }) }),
  mcpOAuthAuthorize: (ref: ResourceRef) => request<{ url?: string }>('/connector/mcp-oauth/authorize', { method: 'POST', body: JSON.stringify({ ref }) }),
  mcpOAuthStatus: (ref: ResourceRef) => request<{ authorized: boolean }>('/connector/mcp-oauth/status', { method: 'POST', body: JSON.stringify({ ref }) }),
  cliLogout: (ref: ResourceRef) => request<{ authorized: boolean; canLogout: boolean }>('/connector/cli-logout', { method: 'POST', body: JSON.stringify({ ref }) }),
  stopConnector: (ref: ResourceRef) => request<{ enabled: boolean }>('/connector/stop', { method: 'POST', body: JSON.stringify({ ref }) }),
  update: (ref: ResourceRef, force = false) => request<InstalledArtifact>('/update', { method: 'POST', body: JSON.stringify({ ref, force }) }),
  toggleSource: (sourceId: string, enabled: boolean) => request<{ sourceId: string; enabled: boolean }>('/source', { method: 'POST', body: JSON.stringify({ sourceId, enabled }) }),
  refresh: () => request<ConnectorState>('/refresh', { method: 'POST', body: '{}' }),
  importPath: (path: string) => request<InstalledArtifact>('/import', { method: 'POST', body: JSON.stringify({ path }) }),
  bind: (targetName: string, expertId?: string, teamId?: string) => request<{ targetName: string }>('/bind', {
    method: 'POST',
    body: JSON.stringify({ targetName, ...(expertId !== undefined ? { expertId } : {}), ...(teamId !== undefined ? { teamId } : {}) }),
  }),
  unbind: (targetName: string) => request<{ targetName: string }>('/unbind', { method: 'POST', body: JSON.stringify({ targetName }) }),
  setSkillEnabled: (ref: ResourceRef, enabled: boolean) =>
    request<{ path: string; enabled: boolean }>('/skill/enabled', { method: 'POST', body: JSON.stringify({ ref, enabled }) }),
  members: () => request<{
    members: Array<{ name: string; id: string; kind: 'root' | 'child'; boundExpertId?: string }>
    bindings: Array<{ targetName: string; expertId?: string; teamId?: string }>
  }>('/members'),
}
