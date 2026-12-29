/**
 * @tnnevol/dsh-connector 宿主入口。
 *
 * 装配关系：
 * - ConnectorHub 聚合来源适配器、安装器与已安装索引；
 * - 同源 `/dsh-connector` 路由服务连接器页面；
 * - `connector_*` 模型工具提供与页面相同的检索/安装/卸载能力；
 * - ExpertBinder 在 `subagent/start` 首轮前把专家人格与技能绑定到成员。
 *
 * @module dsh-connector
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-tools'
import { ConnectorHub, EXPERT_FEATURE_ENABLED, type ToolCatalogFace } from './host/hub.ts'
import { TranslatorBridge } from './host/translator.ts'
import { loadOAuthProfiles, OAuthFlowManager } from './host/connectors/oauth.ts'
import { ConnectorStore } from './host/store.ts'
import { registerConnectorRoutes } from './host/routes.ts'
import { ExternalAgentsSkillProvider, type SkillsServiceLike } from './host/skill-provider.ts'
import { registerConnectorTools } from './host/tools.ts'
import { ExpertBinder } from './host/binding.ts'
import type { McpManagerFace } from './host/installers/mcp.ts'
import { attachWebFetch, type WebFetchFace } from './host/http.ts'

/** Cordis 插件名。 */
export const name = 'dsh-connector'

/** 对外暴露的门面服务：第三方插件通过 ctx.connectorHub.registerSource 接入来源。 */
export interface ConnectorHubService {
  list: ConnectorHub['list']
  detail: ConnectorHub['detail']
  install: ConnectorHub['install']
  uninstall: ConnectorHub['uninstall']
  installed: ConnectorHub['installed']
  registerSource: (adapter: import('./host/sources/types.ts').MarketSourceAdapter) => () => void
}

export type { MarketSourceAdapter } from './host/sources/types.ts'
export type { ResourceCard, ResourceDetail, ResourceKind, ResourceRef, SourceDescriptor } from './shared/types.ts'

/** 工具注册是硬依赖；Web 路由、MCP 与子智能体是可选增强。 */
export const inject = ['tools']

/** 挂载连接器。 */
export function apply(ctx: Context): void {
  const store = new ConnectorStore()
  const hub = new ConnectorHub(store)
  // 工具注册表是硬依赖；MCP 连接后从这里读取工具与描述。
  hub.attachToolCatalog((ctx as unknown as { tools: ToolCatalogFace }).tools)
  const binder = new ExpertBinder(store)
  const translator = new TranslatorBridge()
  const oauth = new OAuthFlowManager(loadOAuthProfiles(), hub.connectorAuth, fetch, (ref, profile, payload) => {
    return hub.recordOAuthGrant(ref, profile, payload)
  })
  const disposers: Array<() => void> = []
  const connectorHub: ConnectorHubService = {
    list: request => hub.list(request),
    detail: ref => hub.detail(ref),
    install: request => hub.install(request),
    uninstall: request => hub.uninstall(request),
    installed: kind => hub.installed(kind),
    registerSource: adapter => hub.registerAdapter(adapter),
  }
  const provide = (ctx as unknown as { provide(name: string, value: unknown): () => void }).provide
  if (typeof provide === 'function') {
    disposers.push(provide.call(ctx, 'connectorHub', connectorHub))
  }

  const ready = (async () => {
    await store.load()
    await hub.refreshDeclarativeSources()
  })()

  // 模型工具与协议无关，始终注册；内部等待状态加载。
  disposers.push(registerConnectorTools(ctx, hub))

  // 同源 Web 路由：只在有 webServer 的装配里挂载。
  ctx.inject(['webServer'], webCtx => {
    const dispose = registerConnectorRoutes(webCtx, hub, translator, oauth)
    disposers.push(dispose)
    return () => {
      dispose()
      const index = disposers.indexOf(dispose)
      if (index !== -1) disposers.splice(index, 1)
    }
  })

  /*
    可选翻译能力：翻译插件启用时才有 `translator` 服务。
    `ctx.inject` 只在服务存在时执行回调，插件未启用就完全不注册翻译，符合
    「有服务就翻译、没有就不翻译」的要求。
  */
  ctx.inject(['translator'], translatorCtx => {
    translator.attach((translatorCtx as unknown as { translator: import('./host/translator.ts').TranslatorFace }).translator)
    return () => translator.detach()
  })

  // 市场来源的出站兜底通道：宿主直连不可用时改走 DSH 自己的抓取服务。
  ctx.inject(['web'], webCtx => {
    attachWebFetch((webCtx as unknown as { web: WebFetchFace }).web)
    return () => attachWebFetch(undefined)
  })

  // OAuth2：DSH 授权服务可用时注册通用 PKCE Flow。
  ctx.inject(['authorization'], authorizationCtx => {
    oauth.attach((authorizationCtx as unknown as { authorization: import('./host/connectors/oauth.ts').OAuthAuthorizationFace }).authorization)
    return () => oauth.detach()
  })

  // 连接器目录鉴权：密钥写入 DSH 凭据服务（可选依赖）。
  ctx.inject(['credentials'], credentialsCtx => {
    hub.connectorAuth.attach((credentialsCtx as unknown as { credentials: import('./host/connectors/auth.ts').CredentialsFace }).credentials)
    return () => hub.connectorAuth.detach()
  })

  // 外部 agent 技能注入：DSH 原生只覆盖 .dsh / .agents，其余目录通过 provider 注册。
  ctx.inject(['skills'], skillsCtx => {
    const skills = (skillsCtx as unknown as { skills: SkillsServiceLike }).skills
    return skills.registerProvider(control => new ExternalAgentsSkillProvider(control))
  })

  // 插件管理器可用时：DSH 配置型 MCP 的启停，以及独立 CLI 连接器插件包的安装/启停/卸载。
  ctx.inject(['pluginManager'], pluginCtx => {
    const manager = (pluginCtx as unknown as { pluginManager: import('./host/hub.ts').PluginManagerFace }).pluginManager
    hub.attachPluginManager(manager)
    return () => hub.attachPluginManager(undefined)
  })

  // MCP 管理器可用时恢复与托管已安装的 MCP 注册项。
  ctx.inject(['mcpManager'], mcpCtx => {
    hub.attachMcp((mcpCtx as unknown as { mcpManager: McpManagerFace }).mcpManager)
    void ready
    return () => hub.mcpInstaller.dispose()
  })

  // 专家绑定监听器：subagent/start 早于首轮 prompt 入队。
  hub.bindingDiagnostics = () => binder.diagnosticsSnapshot()
  hub.boundAgents = () => binder.boundAgents()
  hub.rootAgent = () => {
    const agents = ctx.get('agents') as { list?: () => Array<{ id: string }> } | undefined
    const list = agents?.list?.() ?? []
    return list[0]
  }
  hub.listMembers = () => {
    type AgentLike = { id: string }
    const agents = ctx.get('agents') as { list?: () => AgentLike[] } | undefined
    const subagents = ctx.get('subagents') as
      | { namesOf?: (agent: AgentLike) => { self: string; parent?: string } }
      | undefined
    const bindings = new Map(
      binder.boundAgents().map(item => [item.agentId, item.expertId] as const),
    )
    const result: Array<{ name: string; id: string; kind: 'root' | 'child'; boundExpertId?: string }> = []
    /*
      按**名称**去重，而不是按 agent id。

      绑定本身就是按名称生效的（ExpertBinder 用 `namesOf().self` 查绑定），
      因此两个会话的根智能体即使 id 不同、名称都叫 `lead`，对用户在功能上
      也是同一个绑定目标；列两行同名项只会让人分不清该选哪个（实测）。
    */
    const seenName = new Set<string>()
    for (const agent of agents?.list?.() ?? []) {
      let name: string | undefined
      try {
        name = subagents?.namesOf?.(agent)?.self
      } catch {
        // agent 尚未进入运行时：无名可绑，跳过而不是抛错。
        name = undefined
      }
      if (name === undefined || name === '') continue
      if (seenName.has(name)) continue
      seenName.add(name)
      const expertId = bindings.get(agent.id)
      result.push({
        name,
        id: agent.id,
        kind: 'root',
        ...(expertId !== undefined ? { boundExpertId: expertId } : {}),
      })
    }
    return result
  }
  hub.dispatchDiagnostics = () => {
    const agents = ctx.get('agents') as { list?: () => Array<{ id: string }> } | undefined
    const subagents = ctx.get('subagents') as { startActivation?: unknown } | undefined
    let list: Array<{ id: string }> = []
    try {
      list = agents?.list?.() ?? []
    } catch {
      list = []
    }
    return {
      hasAgentsService: agents !== undefined,
      agentCount: list.length,
      agentIds: list.map(agent => agent.id),
      hasSubagentsService: subagents !== undefined,
      hasStartActivation: typeof subagents?.startActivation === 'function',
    }
  }
  // 惰性解析：插件 apply 时服务可能还没就绪，一次性捕获会永久拿到 undefined。
  hub.subagents = {
    startActivation: async spec => {
      const service = ctx.get('subagents') as {
        startActivation(spec: Record<string, unknown>): Promise<{ childId: string; name: string }>
      } | undefined
      if (service === undefined) throw new Error('子智能体服务不可用')
      return service.startActivation(spec)
    },
  }
  if (EXPERT_FEATURE_ENABLED) disposers.push(binder.attach({
    on: (event, listener) => (ctx as unknown as { on(name: string, fn: (...args: never[]) => unknown): () => void }).on(event, listener as never),
    get agents() {
      return ctx.get('agents') as never
    },
    get subagents() {
      return ctx.get('subagents') as never
    },
  }))

  ctx.effect?.(() => () => {
    for (const dispose of disposers.splice(0)) dispose()
    hub.mcpInstaller.dispose()
  }, 'dsh-connector: lifecycle')
}
