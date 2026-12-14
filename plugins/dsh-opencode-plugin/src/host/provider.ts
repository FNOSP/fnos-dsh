/**
 * 动态 OpenCode provider（Console 与 Go 合并为一个供应商）。
 *
 * 目录同时包含 OpenCode Console（按量）与 OpenCode Go（套餐）两类模型，但只注册
 * 一个 DSH 供应商：同名模型用 `console:` / `go:` 前缀保证 id 唯一，显示名追加
 * `· console` / `· go` 小尾巴。发请求前前缀会被剥掉（{@link wireModelId}），
 * 网关看到的仍是原始模型 id。
 *
 * 与 `llm-pi-ai` 的静态路由不同，这里每次目录刷新都会重建 pi-ai `Provider`：
 * 模型集合、协议族、思考等级全部来自当前账号的目录快照，因此上游新增模型
 * 不需要升级插件或改设置。重建只替换 `profiles()` 返回的 Map 身份——
 * `PiAiAdapter` 以该身份判断配置是否变化，并在下一次操作时重建内部模型集合，
 * 进行中的请求仍使用它捕获的旧快照。
 *
 * 网关要求每个会话带稳定的 `x-opencode-session` 头以复用上下文缓存；
 * pi-ai 的 `withOpenCodeSessionHeader` 会在 `options.sessionId` 存在时注入，
 * 而 `PiAiAdapter` 会从 DSH 的 `GenerateOptions.sessionId` 透传。自动审查等
 * 辅助调用不携带会话身份，由 {@link withOpenCodeSessionFallback} 补稳定兜底值。
 *
 * @module dsh-opencode/provider
 */

import type {
  Api,
  CreateProviderOptions,
  Model,
  Provider,
  ProviderAuth,
  ProviderStreams,
} from '@earendil-works/pi-ai'
import { createProvider, defaultProviderAuthContext, InMemoryCredentialStore } from '@earendil-works/pi-ai'
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy'
import { googleGenerativeAIApi } from '@earendil-works/pi-ai/api/google-generative-ai.lazy'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy'
import { withOpenCodeSessionHeader } from '@earendil-works/pi-ai/providers/opencode-headers'
import type { Context } from '@deepseek-ai/cordis'
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import { LlmError, resolveRetryPolicy } from '@deepseek-ai/dsh-llm'
import type { AdapterRegistrationHandle } from '@deepseek-ai/dsh-llm'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import type { ResolvedPiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai'
import type { OpenCodeModel, OpenCodeModelCost } from '../contracts/catalog.ts'
import {
  modelDisplayName,
  modelKey,
  OPENCODE_PROVIDER,
  OPENCODE_PROVIDER_NAME,
  OPENCODE_USER_AGENT,
  wireModelId,
} from '../contracts/identity.ts'

/** 流空闲上限：思考型模型的长停顿不应被误判断流。 */
export const OPENCODE_STREAM_IDLE_TIMEOUT_MS = 300_000
/** 每个请求的 base64 图片总负载上限（与 DSH 默认一致）。 */
export const OPENCODE_MAX_REQUEST_IMAGE_BYTES = 20 * 1024 * 1024
/** 单请求保留图片上限。0.2.2 起该字段必填；未核实提供方单请求上限前显式采用上游默认值 50。 */
export const OPENCODE_MAX_REQUEST_IMAGES = 50
/** 超限时每次省略的图片数，须不大于上限；同样采用上游默认值 10。 */
export const OPENCODE_IMAGE_OFFLOAD_COUNT_QUANTUM = 10
/** 每张请求图片的像素预算（2048 × 2048）。 */
export const OPENCODE_REQUEST_IMAGE_PIXEL_BUDGET = 2048 * 2048

function costOf(cost: OpenCodeModelCost | undefined): Model<Api>['cost'] {
  return {
    input: cost?.input ?? 0,
    output: cost?.output ?? 0,
    cacheRead: cost?.cacheRead ?? 0,
    cacheWrite: cost?.cacheWrite ?? 0,
  }
}

/**
 * 把目录条目投影为 pi-ai 模型。
 *
 * `id` 带 plan 前缀以保证合并列表内唯一，`name` 追加 `· console` / `· go`；
 * `compat` 与 `inputLimits` 是不透明 JSON，原样交给 pi-ai。
 */
export function toPiModel(model: OpenCodeModel): Model<Api> {
  const value = {
    id: modelKey(model.plan, model.id),
    name: modelDisplayName(model.name, model.plan),
    api: model.api,
    provider: OPENCODE_PROVIDER,
    baseUrl: model.baseURL,
    input: [...model.input],
    cost: costOf(model.cost),
    reasoning: model.reasoning,
    contextWindow: model.contextWindow,
    maxTokens: model.maxTokens,
    type: 'chat' as const,
    ...(model.thinkingLevelMap === undefined ? {} : { thinkingLevelMap: { ...model.thinkingLevelMap } }),
    ...(model.compat === undefined ? {} : { compat: model.compat }),
    ...(model.inputLimits === undefined ? {} : { inputLimits: model.inputLimits }),
  }
  return value as unknown as Model<Api>
}

/**
 * 发请求前把合并用的模型 id 还原成网关 id。
 *
 * pi-ai 的 API 实现直接读 `model.id` 作为请求里的模型名，因此必须在
 * `stream` / `streamSimple` 入口改写；其余字段（baseUrl、compat、思考等级）
 * 保持不变。
 */
function withWireModelId(streams: ProviderStreams): ProviderStreams {
  return {
    ...streams,
    stream: (model, context, options) =>
      streams.stream({ ...model, id: wireModelId(model.id) }, context, options),
    streamSimple: (model, context, options) =>
      streams.streamSimple({ ...model, id: wireModelId(model.id) }, context, options),
  }
}

/** OpenCode 网关要求的会话路由头。 */
const OPENCODE_SESSION_HEADER = 'x-opencode-session'

/**
 * 没有会话身份时使用的稳定兜底值。
 *
 * 自动审查（`@deepseek-ai/dsh-experimental-auto-review`）等辅助调用通过
 * `ctx.llm.stream` 直接发请求，不带 `GenerateOptions.sessionId`；OpenCode Go
 * 要求所有推理请求带 `x-opencode-session`，缺头会返回 400 MissingSessionID
 * 并中止工具调用。兜底值只用于这些无会话身份的调用，普通对话仍使用真实会话 id。
 */
export const OPENCODE_FALLBACK_SESSION_ID = 'dsh-opencode'

/** 携带请求头与会话身份的最小形状。 */
interface SessionHeaderInput {
  readonly headers?: Record<string, string | null>
  readonly sessionId?: string
}

function hasHeader(headers: Record<string, string | null> | undefined, name: string): boolean {
  const expected = name.toLowerCase()
  return Object.keys(headers ?? {}).some(key => key.toLowerCase() === expected)
}

/**
 * 补齐 `x-opencode-session`：已有头不覆盖，优先真实会话 id，缺失或空串时用兜底值。
 *
 * @param options - 原始流选项（可能来自辅助调用，没有 sessionId）
 * @param fallback - 无会话身份时使用的稳定值
 * @returns 补齐后的选项；原对象不被修改
 */
export function ensureOpenCodeSessionHeader<T extends SessionHeaderInput | undefined>(
  options: T,
  fallback: string = OPENCODE_FALLBACK_SESSION_ID,
): T {
  if (hasHeader(options?.headers, OPENCODE_SESSION_HEADER)) return options
  const sessionId = options?.sessionId
  const value = typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : fallback
  return {
    ...options,
    headers: { ...options?.headers, [OPENCODE_SESSION_HEADER]: value },
  } as T
}

/** 给四个协议族补上会话头兜底；pi-ai 先按真实 sessionId 注入，缺省由这里补。 */
export function withOpenCodeSessionFallback(
  streams: ProviderStreams,
  fallback: string = OPENCODE_FALLBACK_SESSION_ID,
): ProviderStreams {
  return {
    ...streams,
    stream: (model, context, options) =>
      streams.stream(model, context, ensureOpenCodeSessionHeader(options, fallback)),
    streamSimple: (model, context, options) =>
      streams.streamSimple(model, context, ensureOpenCodeSessionHeader(options, fallback)),
  }
}

/** 四个协议族的实现；每个都注入 `x-opencode-session` 头并还原网关模型 id。 */
function openCodeApis(): NonNullable<CreateProviderOptions['api']> {
  return {
    'anthropic-messages': withWireModelId(
      withOpenCodeSessionFallback(withOpenCodeSessionHeader(anthropicMessagesApi())),
    ),
    'google-generative-ai': withWireModelId(
      withOpenCodeSessionFallback(withOpenCodeSessionHeader(googleGenerativeAIApi())),
    ),
    'openai-completions': withWireModelId(
      withOpenCodeSessionFallback(withOpenCodeSessionHeader(openAICompletionsApi())),
    ),
    'openai-responses': withWireModelId(
      withOpenCodeSessionFallback(withOpenCodeSessionHeader(openAIResponsesApi())),
    ),
  }
}

function providerAuth(resolveAccessToken: () => Promise<string | undefined>): ProviderAuth {
  return {
    apiKey: {
      name: 'OpenCode 账号凭据',
      async resolve() {
        const key = await resolveAccessToken()
        if (key === undefined || key.length === 0) return undefined
        return { auth: { apiKey: key }, source: 'OpenCode Console' }
      },
    },
  }
}

/** 构建合并供应商的 pi-ai provider。 */
export function createOpenCodeProvider(
  models: readonly OpenCodeModel[],
  resolveAccessToken: () => Promise<string | undefined>,
): Provider {
  return createProvider({
    id: OPENCODE_PROVIDER,
    name: OPENCODE_PROVIDER_NAME,
    auth: providerAuth(resolveAccessToken),
    models: models.filter(model => model.disabled !== true).map(toPiModel),
    api: openCodeApis(),
  })
}

/**
 * 构建供应商 profile。
 *
 * 独立导出便于测试直接驱动 `PiAiAdapter`，而不必伪造整个 Cordis 上下文。
 */
export function createOpenCodeProfile(
  models: readonly OpenCodeModel[],
  resolveAccessToken: () => Promise<string | undefined>,
  headers: Readonly<Record<string, string>> = {},
): ResolvedPiAiProviderProfile {
  return {
    provider: OPENCODE_PROVIDER,
    displayName: OPENCODE_PROVIDER_NAME,
    streamIdleTimeoutMs: OPENCODE_STREAM_IDLE_TIMEOUT_MS,
    maxRequestImageBytes: OPENCODE_MAX_REQUEST_IMAGE_BYTES,
    maxRequestImages: OPENCODE_MAX_REQUEST_IMAGES,
    imageOffloadCountQuantum: OPENCODE_IMAGE_OFFLOAD_COUNT_QUANTUM,
    requestImagePixelBudget: OPENCODE_REQUEST_IMAGE_PIXEL_BUDGET,
    /*
      不设置 maxImageBytes：官方 opencode-go 的 provider 配置同样不设置，DSH 会按
      模型 inputLimits 与 maxRequestImageBytes / requestImageBudgetCount 取小。
      20MB / 20 份即每图 786,432 字节，与官方默认一致。
    */
    requestImageBudgetCount: 20,
    retryPolicy: resolveRetryPolicy(undefined, 'dsh-opencode retryPolicy'),
    /*
      `configuredMaxTokens` 必须按模型补齐：DSH 的压缩阈值用
      `reservedCompletionTokens(header, info.defaultMaxTokens)` 扣掉输出预算。
      空 Map 会让 defaultMaxTokens 缺失、预留退到 0，阈值只受 0.8 比例限制
      （1M → 800,000）；官方 opencode-go 把模型的 384,000 作为默认输出预算，
      阈值是 min(800,000, 1M-384,000-65,536) = 550,464。补上以后压缩时机一致。
    */
    configuredMaxTokens: new Map(models.map(entry => [modelKey(entry.plan, entry.id), entry.maxTokens])),
    headers: { 'user-agent': OPENCODE_USER_AGENT, ...headers },
    piProvider: createOpenCodeProvider(models, resolveAccessToken),
    modelErrors: new Map(),
  }
}

/** 用当前 profile 构造 pi-ai 适配器；`profiles` 每次操作都会被重新读取。 */
export function createOpenCodePiAdapter(options: {
  readonly profiles: () => ReadonlyMap<string, ResolvedPiAiProviderProfile>
  readonly resolveAccessToken: () => Promise<string | undefined>
  readonly resolveAttachments?: () => AttachmentStore | undefined
}): PiAiAdapter {
  return new PiAiAdapter({
    profiles: options.profiles,
    resolveApiKey: async () => {
      const token = await options.resolveAccessToken()
      if (token === undefined || token.length === 0) {
        throw new LlmError('OpenCode 尚未登录：请在插件详情页登录 OpenCode Console 账号', 'MISSING_CREDENTIAL')
      }
      return token
    },
    // 本插件自己持有账号凭据，pi-ai 侧的凭据库不参与鉴权；注入空存储
    // 是为了满足适配器契约，并让后续 provider 原生登录保持可用。
    auth: {
      credentials: new InMemoryCredentialStore(),
      authContext: defaultProviderAuthContext(),
    },
    ...(options.resolveAttachments === undefined ? {} : { resolveAttachments: options.resolveAttachments }),
  })
}

/** 运行时依赖。 */
export interface OpenCodeProviderRuntimeOptions {
  /** 返回当前可用 access token；未登录返回 undefined。 */
  readonly resolveAccessToken: () => Promise<string | undefined>
  /** 读取宿主附件服务，供图片输入使用。 */
  readonly resolveAttachments: () => AttachmentStore | undefined
  /** 日志出口；冲突与目录异常只记日志并暴露给界面。 */
  readonly logger: Pick<Context['logger'], 'warn' | 'info'>
}

/** 供应商路由的运行状态，供详情页诊断。 */
export interface OpenCodeRouteStatus {
  readonly id: string
  readonly name: string
  readonly registered: boolean
  readonly error?: string
  readonly modelCount: number
}

/**
 * 注册并持有唯一的 `dsh-opencode` 路由。
 *
 * 路由被其他适配器占用时记录原因并保持未注册状态，由详情页把冲突说明展示
 * 给用户，而不是让整个插件失效。
 */
export class OpenCodeProviderRuntime {
  private snapshot: ReadonlyMap<string, ResolvedPiAiProviderProfile> = new Map()
  private readonly adapter: PiAiAdapter
  private registration: AdapterRegistrationHandle | undefined
  private registered = false
  private error: string | undefined
  private currentModels: readonly OpenCodeModel[] = []
  /** 上一次投影到 provider 的模型签名（`plan:id` 顺序敏感），用于判断是否需要广播。 */
  private signature = ''

  constructor(private readonly options: OpenCodeProviderRuntimeOptions) {
    this.adapter = createOpenCodePiAdapter({
      profiles: () => this.snapshot,
      resolveAccessToken: this.options.resolveAccessToken,
      resolveAttachments: this.options.resolveAttachments,
    })
  }

  /** 当前目录模型（未过滤隐藏项）。 */
  models(): readonly OpenCodeModel[] {
    return this.currentModels
  }

  /** 路由注册状态；冲突原因只在该路由上生效。 */
  routeStatus(): readonly OpenCodeRouteStatus[] {
    return [{
      id: OPENCODE_PROVIDER,
      name: OPENCODE_PROVIDER_NAME,
      registered: this.registered,
      ...(this.error === undefined ? {} : { error: this.error }),
      modelCount: this.currentModels.filter(model => model.disabled !== true).length,
    }]
  }

  /** 兼容旧调用：返回注册错误。 */
  registrationError(): string | undefined {
    return this.error
  }

  /** 在插件 fiber 上注册路由；返回的清理函数由 `ctx.effect` 管理。 */
  register(ctx: Context): void {
    ctx.effect(() => {
      this.registered = false
      this.error = undefined
      try {
        this.registration = ctx.llm.registerAdapter([OPENCODE_PROVIDER], this.adapter)
        this.registered = true
      } catch (registerError) {
        this.error = registerError instanceof Error ? registerError.message : String(registerError)
        this.options.logger.warn(`dsh-opencode: 无法注册 ${OPENCODE_PROVIDER} 路由：${this.error}`)
      }
      return () => {
        this.registration?.()
        this.registration = undefined
        this.registered = false
      }
    }, 'dsh-opencode: LLM 路由')
  }

  /**
   * 用新目录重建 profile，并让 `llm` 重新广播拓扑。
   *
   * `headers` 是 Console 下发的路由头（工作空间 id 等）；`user-agent` 固定为
   * 本插件自己的标识，不被上游覆盖。
   *
   * 只换内部快照是不够的：客户端把 `llm/adapters-updated` 当作重新拉取模型目录
   * 的信号，不发这个事件就得重启插件（甚至重启客户端）才能看到新模型。`replace`
   * 与首次注册共用 `commitRoutes`，因此会照常发事件，且是一次同步换路由、不存在
   * 路由空窗。
   *
   * 目录没变化（id 与顺序都一样）时不发事件，避免每轮定时刷新都让所有客户端
   * 重新拉一遍目录。
   */
  update(models: readonly OpenCodeModel[], headers: Readonly<Record<string, string>> = {}): void {
    const signature = models.map(model => `${model.plan}:${model.id}`).join(',')
    const changed = signature !== this.signature
    this.signature = signature
    this.currentModels = models
    // 新 Map 身份是 PiAiAdapter 重建模型集合的信号。
    this.snapshot = new Map([[
      OPENCODE_PROVIDER,
      createOpenCodeProfile(models, this.options.resolveAccessToken, headers),
    ]])
    if (!changed || !this.registered || this.registration === undefined) return
    try {
      this.registration.replace([OPENCODE_PROVIDER])
    } catch {
      // 注册已被释放（插件正在卸载）时 `replace` 会抛 REGISTRATION_DISPOSED；
      // 这属于正常收尾，不该把刷新链路当成失败。
      this.options.logger.info('dsh-opencode: 目录变化未能广播（注册已释放）')
    }
  }
}
