import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { opencodeProvider } from '@earendil-works/pi-ai/providers/opencode'
import { opencodeGoProvider } from '@earendil-works/pi-ai/providers/opencode-go'
import { describe, expect, it } from 'vitest'
import type { OpenCodeModel } from '../../src/contracts/catalog.ts'
import { selectableModels } from '../../src/contracts/catalog.ts'
import {
  OPENCODE_DEFAULT_TOKEN_PROFILE,
  OPENCODE_FIVE_HOUR_SHARE,
  estimateFiveHourRequests,
  monthlyUsageKey,
  quantizeToString,
} from '../../src/contracts/limits.ts'
import {
  DEFAULT_CONTEXT_WINDOW,
  DEFAULT_MAX_TOKENS,
  apiFromUrl,
  applyCatalogView,
  applyEndpointPlan,
  baseURLFor,
  buildCatalog,
  dedupeByPlan,
  isChatModelRow,
  modelCostFrom,
  modelLimitFrom,
  modelMonthlyUsageFrom,
  modelReasoningFrom,
  buildCatalogEntry,
  consoleScopesFromConsoleConfig,
  safeConsoleHeaders,
  scopeToAccountPlan,
  sortCatalogModels,
  thinkingLevelMapFromReasoning,
} from '../../src/host/catalog.ts'

async function fixture<T>(name: string): Promise<T> {
  return JSON.parse(await readFile(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)), 'utf8')) as T
}

const builtin = {
  console: opencodeProvider().getModels(),
  go: opencodeGoProvider().getModels(),
}

async function publicCatalog() {
  return buildCatalog({
    catalog: await fixture('catalog.json'),
    consoleRoster: await fixture('zen-models.json'),
    goRoster: await fixture('go-models.json'),
    builtin,
    now: 1,
  })
}

describe('OpenCode 模型目录归一化', () => {
  it('两组供应商分别以活 roster 为全集，协议与端点逐条正确', async () => {
    const catalog = await publicCatalog()
    expect(catalog.source).toBe('public')
    expect(catalog.fetchedAt).toBe(1)
    const zen = catalog.models.filter(model => model.plan === 'console')
    const go = catalog.models.filter(model => model.plan === 'go')
    expect(go.length).toBe(36)
    expect(zen.length).toBe(85)
    for (const model of catalog.models) {
      expect(model.id.length).toBeGreaterThan(0)
      expect(model.baseURL).toBe(baseURLFor(model.plan, model.api))
      expect(model.input).toContain('text')
      expect(model.contextWindow).toBeGreaterThan(0)
      expect(model.maxTokens).toBeGreaterThan(0)
      expect(typeof model.tools).toBe('boolean')
    }
  })

  it('同名模型分属两组时端点不同（Go 走 /go，Zen 走按量网关）', async () => {
    const catalog = await publicCatalog()
    const zen = catalog.models.find(model => model.plan === 'console' && model.id === 'deepseek-v4.1-flash')
    const go = catalog.models.find(model => model.plan === 'go' && model.id === 'deepseek-v4.1-flash')
    expect(zen?.baseURL).toBe('https://opencode.ai/inference/openai/v1')
    expect(go?.baseURL).toBe('https://opencode.ai/inference/go/openai/v1')
    expect(zen?.plan).toBe('console')
    expect(go?.plan).toBe('go')
  })

  it('Go 套餐模型的能力字段来自公开目录', async () => {
    const catalog = await publicCatalog()
    const model = catalog.models.find(entry => entry.plan === 'go' && entry.id === 'deepseek-v4.1-flash')
    expect(model?.api).toBe('openai-completions')
    expect(model?.input).toEqual(['text', 'image'])
    expect(model?.contextWindow).toBe(1_000_000)
    expect(model?.maxTokens).toBe(384_000)
    expect(model?.reasoning).toBe(true)
    expect(model?.tools).toBe(true)
    expect(model?.free).toBe(false)
    expect(model?.thinkingLevelMap).toEqual({
      off: null,
      minimal: null,
      low: 'low',
      medium: null,
      high: 'high',
      xhigh: null,
      max: 'max',
    })
  })

  it('Zen 按量模型按 AI SDK 包名分流三种协议', async () => {
    const catalog = await publicCatalog()
    const byId = new Map(catalog.models.filter(model => model.plan === 'console').map(model => [model.id, model]))
    expect(byId.get('glm-5')?.api).toBe('openai-completions')
    expect(byId.get('glm-5')?.baseURL).toBe('https://opencode.ai/inference/openai/v1')
    expect(byId.get('gpt-5')?.api).toBe('openai-responses')
    expect(byId.get('claude-haiku-4-5')?.api).toBe('anthropic-messages')
    expect(byId.get('claude-haiku-4-5')?.baseURL).toBe('https://opencode.ai/inference/anthropic')
    expect(byId.get('gemini-4-argon')?.api).toBe('google-generative-ai')
    expect(byId.get('gemini-4-argon')?.baseURL).toBe('https://opencode.ai/inference/google/v1beta')
  })

  it('Go roster 独有模型从 Zen 目录段继承逐模型协议（不退回 provider 缺省）', async () => {
    const catalog = await publicCatalog()
    const byId = new Map(catalog.models.filter(model => model.plan === 'go').map(model => [model.id, model]))
    expect(byId.get('grok-4.6')?.api).toBe('openai-responses')
    expect(byId.get('grok-4.6')?.baseURL).toBe('https://opencode.ai/inference/go/openai/v1')
    expect(byId.get('qwen3.6-plus')?.api).toBe('anthropic-messages')
    expect(byId.get('qwen3.6-plus')?.baseURL).toBe('https://opencode.ai/inference/go/anthropic')
    expect(byId.get('glm-5.1')?.api).toBe('openai-completions')
  })

  it('免费模型被标记（价格全为 0）', async () => {
    const catalog = await publicCatalog()
    expect(catalog.models.find(model => model.id === 'big-pickle' && model.plan === 'console')?.free).toBe(true)
    expect(catalog.models.find(model => model.id === 'deepseek-v4.1-flash' && model.plan === 'go')?.free).toBe(false)
  })

  it('Zen 免费模型标为仅官方客户端可用，Go 免费模型不受限', async () => {
    const catalog = await publicCatalog()
    const zenFree = catalog.models.filter(model => model.plan === 'console' && model.free)
    expect(zenFree.length).toBeGreaterThan(0)
    for (const model of zenFree) expect(model.clientOnly).toBe(true)
    // 同一个 beam-free 在两段都出现：zen 段禁用，go 段可用，各走自身端点。
    const beamZen = catalog.models.find(model => model.id === 'beam-free' && model.plan === 'console')
    const beamGo = catalog.models.find(model => model.id === 'beam-free' && model.plan === 'go')
    expect(beamZen?.clientOnly).toBe(true)
    expect(beamGo?.free).toBe(true)
    expect(beamGo?.clientOnly).toBeUndefined()
    expect(beamZen?.baseURL).toBe('https://opencode.ai/inference/openai/v1')
    expect(beamGo?.baseURL).toBe('https://opencode.ai/inference/go/openai/v1')
  })

  it('selectableModels 剔除仅官方客户端可用的免费模型', async () => {
    const catalog = await publicCatalog()
    const selectable = selectableModels(catalog)
    expect(selectable.some(model => model.clientOnly === true)).toBe(false)
    expect(selectable.some(model => model.id === 'beam-free' && model.plan === 'go')).toBe(true)
    expect(selectable.length).toBeLessThan(catalog.models.length)
  })

  it('Console 配置按 plan 增补条目、应用禁用标记与工作空间头', () => {
    const consoleConfig = {
      providers: {
        'opencode': {
          headers: { 'x-opencode-org-id': 'wrk_zen', authorization: 'Bearer leak' },
          models: {
            'grok-build-0.1': { package: 'aisdk:@ai-sdk/openai-compatible', name: 'Grok Build', capabilities: { input: ['text'], output: ['text'], tools: true } },
          },
        },
        'opencode-go': {
          headers: { 'x-opencode-org-id': 'wrk_go' },
          models: {
            'glm-5.3': { disabled: true, capabilities: { input: ['text'], output: ['text'], reasoning: { supported: true, effort: ['low', 'high', 'max'] } } },
          },
        },
      },
    }
    const catalog = buildCatalog({
      consoleConfig,
      consoleRoster: { data: [{ id: 'glm-5' }] },
      goRoster: { data: [{ id: 'glm-5.3' }, { id: 'kimi-k3' }] },
      builtin,
    })
    expect(catalog.source).toBe('console')
    const zen = catalog.models.filter(model => model.plan === 'console').map(model => model.id)
    const go = catalog.models.filter(model => model.plan === 'go')
    expect(zen).toEqual(['glm-5', 'grok-build-0.1'])
    expect(go.map(model => model.id)).toEqual(['glm-5.3', 'kimi-k3'])
    expect(go.find(model => model.id === 'glm-5.3')?.disabled).toBe(true)
    expect(go.find(model => model.id === 'glm-5.3')?.thinkingLevelMap).toEqual({
      off: null,
      minimal: null,
      low: 'low',
      medium: null,
      high: 'high',
      xhigh: null,
      max: 'max',
    })
    const scopes = consoleScopesFromConsoleConfig(consoleConfig)
    expect(scopes.get('console')?.headers).toEqual({ 'x-opencode-org-id': 'wrk_zen' })
    expect(scopes.get('go')?.headers).toEqual({ 'x-opencode-org-id': 'wrk_go' })
  })

  it('Console 只暴露 x-opencode-* 路由头，凭据头被丢弃', () => {
    expect(safeConsoleHeaders({
      'x-opencode-org-id': 'wrk_test',
      authorization: 'Bearer leak',
      'api-key': 'leak',
      'x-opencode-workspace': 'w',
    })).toEqual({ 'x-opencode-org-id': 'wrk_test', 'x-opencode-workspace': 'w' })
    expect(consoleScopesFromConsoleConfig({ providers: {} }).size).toBe(0)
    expect(consoleScopesFromConsoleConfig(undefined).size).toBe(0)
  })

  it('图片生成模型被排除并给出说明', () => {
    const result = buildCatalogEntry({
      id: 'image-model',
      plan: 'console',
      catalogEntry: {
        name: 'Image',
        modalities: { input: ['text'], output: ['image'] },
        reasoning: false,
        provider: { npm: '@ai-sdk/openai-compatible' },
      },
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toContain('图片生成模型')
  })

  it('roster 独有且元数据缺失时按 chat completions 推断并提示', () => {
    const result = buildCatalogEntry({ id: 'omen-alpha', plan: 'go' })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.model.api).toBe('openai-completions')
      expect(result.model.input).toEqual(['text'])
      expect(result.warnings?.join(' ')).toContain('推断')
      expect(result.warnings?.join(' ')).toContain('输入模态')
    }
  })

  it('显式声明了未知协议时跳过而不是伪造端点', () => {
    const result = buildCatalogEntry({
      id: 'mystery',
      plan: 'console',
      catalogEntry: { name: 'Mystery', modalities: { input: ['text'], output: ['text'] }, reasoning: false },
      providerNpm: '@ai-sdk/mystery',
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toContain('无法识别的协议')
  })

  it('缺少容量时使用保守兜底', () => {
    const result = buildCatalogEntry({
      id: 'fresh',
      plan: 'console',
      catalogEntry: {
        name: 'Fresh',
        modalities: { input: ['text'], output: ['text'] },
        reasoning: false,
        provider: { npm: '@ai-sdk/anthropic' },
      },
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.model.contextWindow).toBe(DEFAULT_CONTEXT_WINDOW)
      expect(result.model.maxTokens).toBe(DEFAULT_MAX_TOKENS)
      expect(result.model.plan).toBe('console')
    }
  })

  it('思考等级映射：toggle 型不声明档位，显式 none 时发送 none', () => {
    // toggle 型（只有开关、没有档位）返回 undefined：不声明任何档位。
    // 不能返回全 null —— DSH 要求「支持思考就必须至少有一个可用档位」，
    // 全 null 会让该模型解析抛 INVALID_MODEL_REASONING，整个供应商列表加载失败。
    expect(thinkingLevelMapFromReasoning({ supported: true, toggle: true })).toBeUndefined()
    expect(thinkingLevelMapFromReasoning({ supported: true, budget: true })).toBeUndefined()
    // 单档模型沿用 pi-ai 内置口径：只把该档标为可用，其余不受支持。
    expect(thinkingLevelMapFromReasoning({ supported: true, effort: ['max'] })).toEqual({
      minimal: null,
      low: null,
      medium: null,
      high: null,
      xhigh: null,
      max: 'max',
      off: null,
    })
    expect(thinkingLevelMapFromReasoning({ supported: true, effort: ['none', 'high'] })).toEqual({
      minimal: null,
      low: null,
      medium: null,
      high: 'high',
      xhigh: null,
      max: null,
      off: 'none',
    })
    expect(thinkingLevelMapFromReasoning({ supported: false })).toBeUndefined()
    expect(thinkingLevelMapFromReasoning({ supported: true, effort: ['low'] })).toMatchObject({ off: null, low: 'low' })
  })
})

/**
 * 协议按 plan 独立解析。
 *
 * 官方目录里同一模型在两个 plan 可能是不同协议（Zen 的 `minimax-m3` 走 Chat
 * Completions，Go 的 `minimax-m3` 走 Anthropic Messages）。跨段声明只在「本段
 * 完全没有该模型」时才可用于补全，否则会把本段协议覆盖错。
 */
describe('协议按 plan 独立解析', () => {
  it('同段只给端点、没有 npm 时按端点方法判定协议', () => {
    const result = buildCatalogEntry({
      id: 'minimax-m3',
      plan: 'console',
      catalogEntry: { provider: { api: 'https://opencode.ai/inference/openai/v1' } },
      fallbackCatalogEntry: { provider: { npm: '@ai-sdk/anthropic' } },
      providerNpm: '@ai-sdk/openai-compatible',
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.model.api).toBe('openai-completions')
  })

  it('同段 npm 优先于跨段 npm', () => {
    const result = buildCatalogEntry({
      id: 'claude-haiku-5-5',
      plan: 'console',
      catalogEntry: { provider: { npm: '@ai-sdk/anthropic' } },
      fallbackCatalogEntry: { provider: { npm: '@ai-sdk/openai-compatible' } },
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.model.api).toBe('anthropic-messages')
  })

  it('模型不在本段时，才用另一段的逐模型声明', () => {
    const result = buildCatalogEntry({
      id: 'qwen3.6-plus',
      plan: 'go',
      fallbackCatalogEntry: { provider: { npm: '@ai-sdk/anthropic' } },
      providerNpm: '@ai-sdk/openai-compatible',
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.model.api).toBe('anthropic-messages')
  })

  it('本段有该模型且没声明协议时，用本 plan 的 provider 缺省，不跨段取', () => {
    const result = buildCatalogEntry({
      id: 'minimax-m3',
      plan: 'console',
      catalogEntry: { name: 'MiniMax-M3' },
      fallbackCatalogEntry: { provider: { npm: '@ai-sdk/anthropic' } },
      providerNpm: '@ai-sdk/openai-compatible',
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.model.api).toBe('openai-completions')
  })

  it('apiFromUrl 只认带方法段的端点', () => {
    expect(apiFromUrl('https://opencode.ai/inference/openai/v1/chat/completions')).toBe('openai-completions')
    expect(apiFromUrl('https://opencode.ai/inference/openai/v1/responses')).toBe('openai-responses')
    expect(apiFromUrl('https://opencode.ai/inference/anthropic/v1/messages')).toBe('anthropic-messages')
    expect(apiFromUrl('https://opencode.ai/inference/google/v1beta/models/gemini-4-argon')).toBe('google-generative-ai')
    expect(apiFromUrl('https://opencode.ai/inference/openai/v1')).toBeUndefined()
    expect(apiFromUrl(undefined)).toBeUndefined()
  })
})

/**
 * 端点策略：把共用模型的请求统一打到账号付费的那一组端点。
 *
 * 账号只订阅 Go 时，共用模型走 Go 端点消耗套餐额度，而不是打到需要余额的
 * 按量端点。只存在于单一来源的模型必须保持原生端点，否则上游会返回
 * `Model is unavailable.`。
 */
describe('端点策略', () => {
  const models: readonly OpenCodeModel[] = [
    { id: 'shared', api: 'openai-completions', plan: 'console' },
    { id: 'shared', api: 'openai-completions', plan: 'go' },
    { id: 'zen-only', api: 'openai-completions', plan: 'console' },
    { id: 'go-only', api: 'openai-completions', plan: 'go' },
  ].map(entry => ({
    ...entry,
    name: entry.id,
    baseURL: baseURLFor(entry.plan as 'console' | 'go', 'openai-completions'),
    reasoning: false,
    input: ['text'] as ('text' | 'image')[],
    contextWindow: 1000,
    maxTokens: 100,
    tools: true,
    free: false,
    api: entry.api as OpenCodeModel['api'],
    plan: entry.plan as OpenCodeModel['plan'],
  }))

  it('go：共用模型改到 Go 端点，Zen 独有模型不动', () => {
    const next = applyEndpointPlan(models, 'go')
    const find = (plan: string, id: string) => next.find(model => model.plan === plan && model.id === id)
    expect(find('console', 'shared')?.baseURL).toBe('https://opencode.ai/inference/go/openai/v1')
    expect(find('go', 'shared')?.baseURL).toBe('https://opencode.ai/inference/go/openai/v1')
    expect(find('console', 'zen-only')?.baseURL).toBe('https://opencode.ai/inference/openai/v1')
  })

  it('zen：共用模型改到按量端点，Go 独有模型不动', () => {
    const next = applyEndpointPlan(models, 'console')
    const find = (plan: string, id: string) => next.find(model => model.plan === plan && model.id === id)
    expect(find('go', 'shared')?.baseURL).toBe('https://opencode.ai/inference/openai/v1')
    expect(find('go', 'go-only')?.baseURL).toBe('https://opencode.ai/inference/go/openai/v1')
  })

  it('auto 与重复调用都会回到原生端点', () => {
    const go = applyEndpointPlan(models, 'go')
    const back = applyEndpointPlan(go, 'auto')
    expect(back.map(model => model.baseURL)).toEqual(models.map(model => model.baseURL))
    const again = applyEndpointPlan(go, 'go')
    expect(again.map(model => model.baseURL)).toEqual(go.map(model => model.baseURL))
  })

  it('协议不同则不切换：端点按协议族固定，换了就是错端点', () => {
    const mixed: readonly OpenCodeModel[] = [
      { id: 'dual', api: 'openai-completions', plan: 'console' },
      { id: 'dual', api: 'anthropic-messages', plan: 'go' },
    ].map(entry => ({
      ...entry,
      name: entry.id,
      baseURL: baseURLFor(entry.plan as 'console' | 'go', entry.api as 'openai-completions' | 'anthropic-messages'),
      reasoning: false,
      input: ['text'] as ('text' | 'image')[],
      contextWindow: 1000,
      maxTokens: 100,
      tools: true,
      free: false,
      api: entry.api as OpenCodeModel['api'],
      plan: entry.plan as OpenCodeModel['plan'],
    }))
    const next = applyEndpointPlan(mixed, 'go')
    expect(next[0]?.baseURL).toBe('https://opencode.ai/inference/openai/v1')
  })
})

describe('跨来源去重', () => {
  const model = (id: string, plan: 'console' | 'go'): OpenCodeModel => ({
    id,
    name: id,
    api: 'openai-completions',
    baseURL: baseURLFor(plan, 'openai-completions'),
    reasoning: false,
    input: ['text'],
    contextWindow: 1000,
    maxTokens: 100,
    tools: true,
    free: false,
    plan,
  })

  it('账号有 Go 时同一模型只保留 go 条目，zen 重复项被去掉', () => {
    const models = [model('beam-free', 'console'), model('beam-free', 'go'), model('big-pickle', 'console')]
    const next = dedupeByPlan(models, 'go')
    expect(next.map(m => `${m.plan}:${m.id}`)).toEqual(['go:beam-free', 'console:big-pickle'])
  })

  it('账号只有 Zen 时保留 zen 条目，去掉 go 重复项', () => {
    const models = [model('beam-free', 'console'), model('beam-free', 'go'), model('deepseek-v4-pro', 'go')]
    const next = dedupeByPlan(models, 'console')
    expect(next.map(m => `${m.plan}:${m.id}`)).toEqual(['console:beam-free', 'go:deepseek-v4-pro'])
  })

  it('真实 roster 上按 Go 去重后只去掉两段共享的模型', async () => {
    const catalog = await publicCatalog()
    const zenIds = new Set(catalog.models.filter(m => m.plan === 'console').map(m => m.id))
    const shared = new Set(catalog.models.filter(m => m.plan === 'go' && zenIds.has(m.id)).map(m => m.id))
    expect(shared.size).toBeGreaterThan(0)
    const deduped = dedupeByPlan(catalog.models, 'go')
    expect(deduped.length).toBe(catalog.models.length - shared.size)
    const keys = deduped.map(m => `${m.plan}:${m.id}`)
    for (const id of shared) {
      expect(keys).toContain(`go:${id}`)
      expect(keys).not.toContain(`console:${id}`)
    }
    // 单一来源模型照常保留。
    expect(keys).toContain('console:big-pickle')
    expect(keys).toContain('go:deepseek-v4-pro')
  })

  it('没有重复项时原样返回同一个数组引用', () => {
    const models = [model('big-pickle', 'console'), model('deepseek-v4-pro', 'go')]
    expect(dedupeByPlan(models, 'go')).toBe(models)
  })
})

describe('目录统一口径 applyCatalogView', () => {
  const model = (id: string, plan: 'console' | 'go'): OpenCodeModel => ({
    id,
    name: id,
    api: 'openai-completions',
    baseURL: baseURLFor(plan, 'openai-completions'),
    reasoning: false,
    input: ['text'],
    contextWindow: 1000,
    maxTokens: 100,
    tools: true,
    free: false,
    plan,
  })

  it('同时应用去重与端点策略：共享模型只剩 go 条目且走 go 端点', () => {
    const models = [model('shared', 'console'), model('shared', 'go'), model('zen-only', 'console')]
    const view = applyCatalogView(models, { ownedPlan: 'go', endpointPlan: 'go' })
    expect(view.map(m => `${m.plan}:${m.id}`)).toEqual(['go:shared', 'console:zen-only'])
    expect(view.find(m => m.id === 'shared')?.baseURL).toBe('https://opencode.ai/inference/go/openai/v1')
  })

  it('端点策略为 auto 时只去重，不改端点', () => {
    const models = [model('shared', 'console'), model('shared', 'go')]
    const view = applyCatalogView(models, { ownedPlan: 'go', endpointPlan: 'auto' })
    expect(view.map(m => `${m.plan}:${m.id}`)).toEqual(['go:shared'])
  })

  it('整侧过滤后仍按端点策略改写共享模型，单侧模型保持原生端点', () => {
    const models = [model('shared', 'console'), model('shared', 'go'), model('go-only', 'go')]
    const toConsole = applyCatalogView(models, { accountPlan: 'go', endpointPlan: 'console' })
    expect(toConsole.map(m => `${m.plan}:${m.id}`)).toEqual(['go:shared', 'go:go-only'])
    expect(toConsole.find(m => m.id === 'shared')?.baseURL).toBe('https://opencode.ai/inference/openai/v1')
    expect(toConsole.find(m => m.id === 'go-only')?.baseURL).toBe('https://opencode.ai/inference/go/openai/v1')
  })

  it('仅按量账号手选 go 时不改写端点，模型保持按量端点', () => {
    const models = [model('shared', 'console'), model('shared', 'go')]
    const view = applyCatalogView(models, { accountPlan: 'payg', endpointPlan: 'go' })
    expect(view.map(m => `${m.plan}:${m.id}`)).toEqual(['console:shared'])
    expect(view[0]?.baseURL).toBe('https://opencode.ai/inference/openai/v1')
  })

  it('缺省两个选项时只排序，不去重也不改端点', () => {
    const models = [model('shared', 'console'), model('shared', 'go')]
    const view = applyCatalogView(models, {})
    // 同价同 id 时排序稳定，保持入参顺序。
    expect(view.map(m => `${m.plan}:${m.id}`)).toEqual(['console:shared', 'go:shared'])
    expect(view.find(m => m.plan === 'console')?.baseURL).toBe('https://opencode.ai/inference/openai/v1')
  })
})

describe('目录排序', () => {
  const model = (id: string, extra: Partial<OpenCodeModel>): OpenCodeModel => ({
    id,
    name: id,
    api: 'openai-completions',
    baseURL: baseURLFor('go', 'openai-completions'),
    reasoning: false,
    input: ['text'],
    contextWindow: 1000,
    maxTokens: 100,
    tools: true,
    free: false,
    plan: 'go',
    ...extra,
  })

  it('免费模型在最前（时间降序），付费按价格升序，启用状态不影响位置', () => {
    const models = [
      model('paid-expensive', { cost: { input: 3, output: 9 } }),
      model('disabled-paid', { cost: { input: 1, output: 1 }, disabled: true }),
      model('free-old', { free: true, releasedAt: '2026-01-01' }),
      model('paid-cheap', { cost: { input: 0.1, output: 0.2 } }),
      model('free-new', { free: true, releasedAt: '2026-09-10' }),
      model('client-only', { free: true, clientOnly: true }),
    ]
    const order = sortCatalogModels(models).map(m => m.id)
    expect(order).toEqual([
      'free-new',
      'free-old',
      'client-only',
      'paid-cheap',
      'disabled-paid',
      'paid-expensive',
    ])
  })

  it('没有价格元数据的模型排在已知价格的付费模型之后', () => {
    const models = [
      model('no-cost', {}),
      model('priced', { cost: { input: 1, output: 2 } }),
    ]
    expect(sortCatalogModels(models).map(m => m.id)).toEqual(['priced', 'no-cost'])
  })

  it('缺少发布时间时排在免费档末尾，且不抛错', () => {
    const models = [
      model('free-no-date', { free: true }),
      model('free-dated', { free: true, releasedAt: '2026-05-01' }),
    ]
    expect(sortCatalogModels(models).map(m => m.id)).toEqual(['free-dated', 'free-no-date'])
  })

  it('禁用状态不改变位置：高额度禁用模型仍排在低额度可用模型之前', () => {
    const models = [
      model('active-low', { estimatedRequestsPerMonth: 10 }),
      model('disabled-high', { estimatedRequestsPerMonth: 999, disabled: true }),
      model('client-only-high', { estimatedRequestsPerMonth: 9999, clientOnly: true }),
    ]
    expect(sortCatalogModels(models).map(m => m.id)).toEqual([
      'client-only-high',
      'disabled-high',
      'active-low',
    ])
  })
})

/** 构造测试模型：默认是 Go 侧可用的付费模型。 */
function scopedModel(id: string, plan: 'console' | 'go', extra: Partial<OpenCodeModel> = {}): OpenCodeModel {
  return {
    id,
    name: id,
    api: 'openai-completions',
    baseURL: baseURLFor(plan, 'openai-completions'),
    reasoning: false,
    input: ['text'],
    contextWindow: 1000,
    maxTokens: 100,
    tools: true,
    free: false,
    plan,
    ...extra,
  }
}

describe('整侧归属过滤 scopeToAccountPlan', () => {
  const models = [
    scopedModel('shared', 'console'),
    scopedModel('shared', 'go'),
    scopedModel('zen-only', 'console'),
    scopedModel('go-only', 'go'),
  ]

  it.each([['go'], ['go-plus'], ['go-teams']] as const)('%s 档只保留 go 侧条目', (plan) => {
    const next = scopeToAccountPlan(models, plan)
    expect(next.map(model => model.id)).toEqual(['shared', 'go-only'])
    expect(next.every(model => model.plan === 'go')).toBe(true)
  })

  it('payg 只保留 zen 侧条目', () => {
    const next = scopeToAccountPlan(models, 'payg')
    expect(next.map(model => model.id)).toEqual(['shared', 'zen-only'])
    expect(next.every(model => model.plan === 'console')).toBe(true)
  })

  it('unknown 按 Go 口径过滤（与 go 档结果一致）', () => {
    const next = scopeToAccountPlan(models, 'unknown')
    expect(next.map(model => model.id)).toEqual(['shared', 'go-only'])
    expect(next.every(model => model.plan === 'go')).toBe(true)
  })

  it('与 dedupeByPlan 的差别：单侧独有条目也会被整侧过滤', () => {
    // 旧口径下 zen-only 会因为「go 侧没有同名条目」保留下来，新口径不会。
    expect(dedupeByPlan(models, 'go').map(model => model.id)).toContain('zen-only')
    expect(scopeToAccountPlan(models, 'go').map(model => model.id)).not.toContain('zen-only')
  })

  it('真实 roster 上 Go 账号目录不含任何 zen 条目', async () => {
    const catalog = await publicCatalog()
    const next = scopeToAccountPlan(catalog.models, 'go')
    expect(next.length).toBeGreaterThan(0)
    expect(next.every(model => model.plan === 'go')).toBe(true)
    expect(next.map(model => model.id)).not.toContain('big-pickle')
  })

  it('真实 roster 上按量账号目录不含任何 go 条目', async () => {
    const catalog = await publicCatalog()
    const next = scopeToAccountPlan(catalog.models, 'payg')
    expect(next.every(model => model.plan === 'console')).toBe(true)
  })
})

describe('按套餐额度排序', () => {
  const goModel = (id: string, estimated: number | null | undefined, extra: Partial<OpenCodeModel> = {}): OpenCodeModel =>
    scopedModel(id, 'go', {
      ...(estimated === undefined ? {} : { estimatedRequestsPerMonth: estimated }),
      ...extra,
    })

  it('Go 侧按预计 5 小时请求数降序，null（官方 ∞）置顶，缺数据沉底', () => {
    const models = [
      goModel('missing-b', undefined),
      goModel('small', 490),
      goModel('unlimited-b', null),
      goModel('large', 216_670),
      goModel('missing-a', undefined),
      goModel('unlimited-a', null),
      goModel('medium', 21_130),
    ]
    const order = sortCatalogModels(models).map(model => model.id)
    expect(order).toEqual([
      'unlimited-b',
      'unlimited-a',
      'large',
      'medium',
      'small',
      'missing-a',
      'missing-b',
    ])
  })

  it('同额度时按模型名倒序（官方页面升序的倒序）稳定', () => {
    const models = [goModel('zebra', 100), goModel('alpha', 100), goModel('beta', 100)]
    expect(sortCatalogModels(models).map(model => model.id)).toEqual(['zebra', 'beta', 'alpha'])
  })

  it('禁用与仅官方客户端可用的条目按额度正常参与排序', () => {
    const models = [
      goModel('disabled', 999_999, { disabled: true }),
      goModel('active', 10),
      goModel('client-only', 999_999, { clientOnly: true }),
      goModel('unlimited', null),
    ]
    const order = sortCatalogModels(models).map(model => model.id)
    expect(order[0]).toBe('unlimited')
    expect(order.slice(1, 3).sort()).toEqual(['client-only', 'disabled'])
    expect(order.at(-1)).toBe('active')
  })

  it('条目完全没有额度数据时保持按量口径（免费优先 → 单价升序 → id）', () => {
    const models = [
      goModel('paid-expensive', undefined, { cost: { input: 3, output: 9 } }),
      goModel('free', undefined, { free: true, releasedAt: '2026-01-01' }),
      goModel('paid-cheap', undefined, { cost: { input: 0.1, output: 0.2 } }),
    ]
    expect(sortCatalogModels(models).map(model => model.id)).toEqual(['free', 'paid-cheap', 'paid-expensive'])
  })

  it('列表混入按量模型时回落到老口径，不把按量条目整体沉底', () => {
    const models = [
      scopedModel('zen-free', 'console', { free: true, releasedAt: '2026-01-01' }),
      goModel('go-huge', 216_670),
      goModel('go-tiny', 490),
    ]
    const order = sortCatalogModels(models).map(model => model.id)
    expect(order[0]).toBe('zen-free')
  })

  it('unknown 套餐取 Go 档额度（与目录口径同源）', () => {
    expect(monthlyUsageKey('unknown')).toBe('go')
    expect(monthlyUsageKey('go')).toBe('go')
    expect(monthlyUsageKey('go-plus')).toBe('go-plus')
    expect(monthlyUsageKey('go-teams')).toBe('go-teams')
    // 按量没有 Go 额度：同样落到 go 键，但下游不会给 console 侧写该字段。
    expect(monthlyUsageKey('payg')).toBe('go')
  })

  it('Go Plus 档用自己那档额度，越高的档位预计请求数越大', () => {
    const cost = { input: 1.4, output: 4.4, cacheRead: 0.26 }
    const go = estimateFiveHourRequests('glm-5.3', 200, cost)
    const plus = estimateFiveHourRequests('glm-5.3', 400, cost)
    expect(go).toBe(2_640)
    expect(plus).toBe(5_280)
    expect(plus as number).toBeGreaterThan(go as number)
  })
})

describe('buildCatalog 写入预计请求数（官方 limits 口径）', () => {
  /** 目录只用清单与内置目录构建：清单里的 `go.monthly_usage` 就是额度唯一输入。 */
  const rosterCatalog = async () => buildCatalog({
    consoleRoster: await fixture('zen-models.json'),
    goRoster: await fixture('go-models-roster.json'),
  })

  it('Go 模型按官方 limits 算出预计 5 小时请求数，与官方页面逐条一致', async () => {
    const catalog = await rosterCatalog()
    const quota = (id: string) => catalog.models.find(m => m.plan === 'go' && m.id === id)?.estimatedRequestsPerMonth
    // 官方 console/go#limits：Est. requests / 5 hr 列的数值。
    expect(quota('kimi-k3')).toBe(98)
    expect(quota('qwen3.8-max')).toBe(162)
    expect(quota('grok-4.7')).toBe(169)
    expect(quota('step-5-preview')).toBe(426)
    expect(quota('qwen4-max')).toBe(463)
    expect(quota('gemini-4-argon')).toBe(566)
    expect(quota('kimi-k3.1-pro')).toBe(588)
    expect(quota('glm-5.3')).toBe(2_640)
    expect(quota('claude-haiku-5-5')).toBe(3_850)
    expect(quota('deepseek-v4.1-flash')).toBe(43_300)
    expect(quota('muse-spark-1.3-contributor')).toBe(45_300)
  })

  it('清单标 ∞ 的限时免费模型写 null', async () => {
    const catalog = await rosterCatalog()
    for (const id of ['beam-free', 'hungerg-free', 'hy4-flash-free', 'iceman-contributor-free']) {
      expect(catalog.models.find(m => m.plan === 'go' && m.id === id)?.estimatedRequestsPerMonth).toBeNull()
    }
  })

  it('decision / embedding 不进对话目录', async () => {
    const catalog = await rosterCatalog()
    const ids = catalog.models.map(model => model.id)
    for (const id of ['jev-1.14', 'gemini-decision-1', 'gpt-6-luna-decision', 'text-embedding-3-small', 'qwen3-embedding-8b', 'gemini-embedding-2']) {
      expect(ids).not.toContain(id)
    }
    // 官方 #limits 表同样是 31 个 chat 模型。
    expect(catalog.models.filter(model => model.plan === 'go').length).toBe(31)
  })

  it('按量侧不写预计请求数（没有 Go 额度口径）', async () => {
    const catalog = await publicCatalog()
    for (const model of catalog.models.filter(entry => entry.plan === 'console')) {
      expect(model.estimatedRequestsPerMonth).toBeUndefined()
    }
  })

  it('没有清单时不写该字段（不编造额度）', async () => {
    const catalog = await publicCatalog()
    const goModels = catalog.models.filter(model => model.plan === 'go')
    // 老 fixture 只有 id/created，没有 `go.monthly_usage`：一条都不该带额度。
    expect(goModels.every(model => model.estimatedRequestsPerMonth === undefined)).toBe(true)
  })

  it('账号清单缺失的停用模型从公开清单补齐额度，但不扩充模型集合', () => {
    const cost = { text: { input: { price: 1 }, output: { price: 2 } } }
    const goRoster = {
      object: 'list',
      data: [{ id: 'enabled', created: 1, cost, go: { monthly_usage: { go: 10, 'go-plus': 20, 'go-teams': 30 } } }],
    }
    const publicGoRoster = {
      object: 'list',
      data: [
        { id: 'enabled', created: 1, cost, go: { monthly_usage: { go: 10, 'go-plus': 20, 'go-teams': 30 } } },
        { id: 'disabled', created: 2, cost, go: { monthly_usage: { go: 100, 'go-plus': 200, 'go-teams': 300 } } },
        { id: 'extra', created: 3, cost, go: { monthly_usage: { go: 999, 'go-plus': 999, 'go-teams': 999 } } },
      ],
    }
    const consoleConfig = {
      providers: {
        'opencode-go': {
          models: { disabled: { modelID: 'disabled', disabled: true, cost } },
        },
      },
    }
    const catalog = buildCatalog({ goRoster, publicGoRoster, consoleConfig })
    const ids = catalog.models.filter(m => m.plan === 'go').map(m => m.id)
    // 公开清单只补元数据，不把账号没有的模型带进目录。
    expect(ids.sort()).toEqual(['disabled', 'enabled'])
    // 停用模型拿公开清单的额度参与排序，不会因缺数据沉底。
    expect(catalog.models.find(m => m.id === 'disabled')?.estimatedRequestsPerMonth).toBeGreaterThan(0)
    expect(catalog.models.find(m => m.id === 'enabled')?.estimatedRequestsPerMonth).toBeGreaterThan(0)
  })

  it('Go 侧免费模型在清单里没有额度时保持 undefined，不被免费判定补成 ∞', async () => {
    const goRoster = {
      object: 'list',
      data: [{ id: 'new-free', created: 2, cost: { text: { input: { price: 0 }, output: { price: 0 } } } }],
    }
    const catalog = buildCatalog({ goRoster })
    const model = catalog.models.find(entry => entry.id === 'new-free' && entry.plan === 'go')
    expect(model?.free).toBe(true)
    // 上游没给 monthly_usage 就不猜：官方页面此时也不给数值。
    expect(model?.estimatedRequestsPerMonth).toBeUndefined()
  })

  it('清单明确标不限量时不被免费判定覆盖成数值', () => {
    const goRoster = {
      object: 'list',
      data: [{
        id: 'beam-free',
        cost: { text: { input: { price: 0 }, output: { price: 0 } } },
        go: { monthly_usage: null },
      }],
    }
    const catalog = buildCatalog({ goRoster })
    const model = catalog.models.find(entry => entry.id === 'beam-free' && entry.plan === 'go')
    expect(model?.estimatedRequestsPerMonth).toBeNull()
  })

  it('缺价格时算不出额度，保持 undefined', () => {
    const goRoster = {
      object: 'list',
      data: [{ id: 'no-price', go: { monthly_usage: { go: 60 } } }],
    }
    const catalog = buildCatalog({ goRoster })
    const model = catalog.models.find(entry => entry.id === 'no-price' && entry.plan === 'go')
    expect(model?.cost).toBeUndefined()
    expect(model?.estimatedRequestsPerMonth).toBeUndefined()
  })

  it('按当前套餐档位取对应那一档额度', () => {
    const goRoster = {
      object: 'list',
      data: [{
        id: 'tiered',
        cost: { text: { input: { price: 1 }, output: { price: 1 } } },
        go: { monthly_usage: { go: 10, 'go-plus': 40, 'go-teams': 15 } },
      }],
    }
    const quota = (plan: 'go' | 'go-plus' | 'go-teams'): number | null | undefined =>
      buildCatalog({ goRoster, accountPlan: plan }).models
        .find(entry => entry.id === 'tiered' && entry.plan === 'go')?.estimatedRequestsPerMonth
    // 触发三条断言前先确认三档单调递增，具体值由官方算法给出。
    const go = quota('go') as number
    const plus = quota('go-plus') as number
    const teams = quota('go-teams') as number
    expect(go).toBeGreaterThan(0)
    // 额度按档位线性缩放；量化到 3 位有效数字会带来 ±1% 的偏差。
    expect(plus / go).toBeCloseTo(4, 1)
    expect(teams / go).toBeCloseTo(1.5, 1)
  })
})


describe('applyCatalogView 组合新口径', () => {
  const models = [
    scopedModel('shared', 'console'),
    scopedModel('shared', 'go', { estimatedRequestsPerMonth: 500 }),
    scopedModel('zen-only', 'console'),
    scopedModel('go-big', 'go', { estimatedRequestsPerMonth: 4_330 }),
    scopedModel('go-none', 'go'),
  ]

  it('过滤 → 排序 → 端点三步都生效', () => {
    const view = applyCatalogView(models, {
      accountPlan: 'go',
      endpointPlan: 'go',
    })
    expect(view.map(model => `${model.plan}:${model.id}`)).toEqual(['go:go-big', 'go:shared', 'go:go-none'])
    expect(view.every(model => model.baseURL === baseURLFor('go', model.api))).toBe(true)
  })

  it('unknown 套餐按 Go 口径过滤，accountPlan 优先于 ownedPlan', () => {
    const view = applyCatalogView(models, { accountPlan: 'unknown', ownedPlan: 'go' })
    const ids = view.map(model => `${model.plan}:${model.id}`)
    // 整侧过滤：console 侧条目（含单侧独有的 zen-only）全部消失。
    expect(ids).not.toContain('console:zen-only')
    expect(ids).not.toContain('console:shared')
    expect(view.every(model => model.plan === 'go')).toBe(true)
  })

  it('unknown 套餐用额度口径排序，不回落按量口径', () => {
    const view = applyCatalogView(models, { accountPlan: 'unknown' })
    // 额度降序：go-big(4,330) → shared(500) → go-none（无额度数据，沉底）。
    expect(view.map(model => model.id)).toEqual(['go-big', 'shared', 'go-none'])
  })

  it('不传新字段时行为等于今天', () => {
    const view = applyCatalogView(models, { ownedPlan: 'go', endpointPlan: 'auto' })
    // 老口径：去重后按「免费优先 → 单价升序 → id」排序；这批模型都没有价格元数据，
    // 因此保持去重后的原顺序（与今天的实现一致）。
    expect(view.map(model => `${model.plan}:${model.id}`)).toEqual([
      'go:shared',
      'console:zen-only',
      'go:go-big',
      'go:go-none',
    ])
    expect(view).toEqual(dedupeByPlan(models, 'go'))
  })

  it('payg 套餐只留按量侧，且按按量口径排序', () => {
    const view = applyCatalogView(models, { accountPlan: 'payg' })
    expect(view.every(model => model.plan === 'console')).toBe(true)
    expect(view.map(model => model.id)).toEqual(['shared', 'zen-only'])
  })

  it('真实 roster 上 Go 账号视图只含 go 条目且按额度倒序', async () => {
    const catalog = await buildCatalog({
      consoleRoster: await fixture('zen-models.json'),
      goRoster: await fixture('go-models-roster.json'),
    })
    const view = applyCatalogView(catalog.models, { accountPlan: 'go', endpointPlan: 'auto' })
    expect(view.length).toBeGreaterThan(0)
    expect(view.every(model => model.plan === 'go')).toBe(true)
    const usable = view.filter(model => model.disabled !== true && model.clientOnly !== true)
    const quotas = usable.map(model => model.estimatedRequestsPerMonth)
    const known = quotas.filter((value): value is number => typeof value === 'number')
    expect(known.length).toBeGreaterThan(0)
    expect(known).toEqual([...known].sort((left, right) => right - left))
    expect(quotas.slice(0, quotas.filter(value => value === null).length).every(value => value === null)).toBe(true)
  })
})


describe('额度数据缺失时的降级', () => {
  it('条目上一个额度值都没有时回到按量口径，而不是只按 id 排', () => {
    const models = [
      scopedModel('go-paid-expensive', 'go', { cost: { input: 3, output: 9 } }),
      scopedModel('go-first', 'go', { free: true, releasedAt: '2026-09-10' }),
      scopedModel('go-paid-cheap', 'go', { cost: { input: 0.1, output: 0.2 } }),
    ]
    expect(sortCatalogModels(models).map(model => model.id))
      .toEqual(['go-first', 'go-paid-cheap', 'go-paid-expensive'])
  })
})


describe('活 roster 价格提取 modelCostFrom', () => {
  it('解析 roster 的分层 cost 形态并取基价', () => {
    const costs = modelCostFrom({
      data: [
        { id: 'paid', cost: { text: { input: { price: 0.14, cache: { read: 0.0028 } }, output: { price: 0.28 } }, multipliers: [{ factor: 2 }] } },
        { id: 'free', cost: { text: { input: { price: 0, cache: { read: 0 } }, output: { price: 0 } } } },
      ],
    })
    expect(costs.get('paid')).toEqual({ input: 0.14, output: 0.28, cacheRead: 0.0028 })
    expect(costs.get('free')).toEqual({ input: 0, output: 0, cacheRead: 0 })
  })

  it('形态不符、缺价或缺 id 时不写入', () => {
    const priced = { text: { input: { price: 1 }, output: { price: 1 } } }
    const costs = modelCostFrom({
      data: [
        { id: 'no-cost' },
        // roster 的分层形态缺失（扁平写法不认）：不写入
        { id: 'no-text', cost: { input: 1, output: 1 } },
        // 只有 input 价：不写入
        { id: 'half', cost: { text: { input: { price: 1 } } } },
        // id 缺失或为空串：不写入
        { cost: priced },
        { id: '', cost: priced },
        // 唯一合法条目
        { id: 'ok', cost: priced },
      ],
    })
    expect([...costs.keys()]).toEqual(['ok'])
  })

  it('响应不是列表形态时返回空表', () => {
    expect(modelCostFrom(undefined).size).toBe(0)
    expect(modelCostFrom([]).size).toBe(0)
    expect(modelCostFrom({ models: 'oops' }).size).toBe(0)
  })

  it('roster 价格排在兜底链尾，不覆盖公开目录', () => {
    const catalogEntry = { provider: { npm: '@ai-sdk/openai-compatible' }, cost: { input: 0.3, output: 1.2 } }
    const rosterCost = { input: 0.9, output: 3.6 }
    const withBoth = buildCatalogEntry({ id: 'm', plan: 'go', catalogEntry, rosterCost })
    expect(withBoth.ok && withBoth.model.cost).toEqual({ input: 0.3, output: 1.2 })

    // 公开目录没有该模型时才用 roster
    const onlyRoster = buildCatalogEntry({ id: 'm', plan: 'go', rosterCost })
    expect(onlyRoster.ok && onlyRoster.model.cost).toEqual(rosterCost)
    expect(onlyRoster.ok && onlyRoster.model.free).toBe(false)
  })

  it('models.dev 落后时靠 roster 价格把新免费模型判为免费', () => {
    // 复现线上场景：roster 有该模型且单价为 0，公开目录两段都没有条目。
    const goRoster = {
      data: [{ id: 'brand-new-free', created: 2, cost: { text: { input: { price: 0 }, output: { price: 0 } } } }],
    }
    const catalog = buildCatalog({ goRoster })
    const model = catalog.models.find(entry => entry.id === 'brand-new-free')
    expect(model?.cost).toEqual({ input: 0, output: 0 })
    expect(model?.free).toBe(true)
    // 清单没给 `go.monthly_usage`：不猜额度（与官方页面一致，留空）。
    expect(model?.estimatedRequestsPerMonth).toBeUndefined()
  })
})

describe('额度口径下免费标记不再优先', () => {
  const goModel = (id: string, estimated: number | null | undefined, extra: Partial<OpenCodeModel> = {}): OpenCodeModel =>
    scopedModel(id, 'go', {
      ...(estimated === undefined ? {} : { estimatedRequestsPerMonth: estimated }),
      ...extra,
    })

  /** Lead 复核给出的复现输入：免费低额度、付费高额度、不限量、缺数据、禁用高额度。 */
  function reviewInput(): OpenCodeModel[] {
    return [
      goModel('free-low', 10, { free: true }),
      goModel('paid-high', 999),
      goModel('b', null),
      goModel('c', undefined),
      goModel('disabled', 5000, { disabled: true }),
    ]
  }

  it('免费但额度低的模型不得排在付费高额度模型之前', () => {
    const order = sortCatalogModels(reviewInput()).map(model => model.id)
    // null 最前 → 数值降序 → undefined 沉底；免费与启用状态都不参与这一口径。
    expect(order).toEqual(['b', 'disabled', 'paid-high', 'free-low', 'c'])
    expect(order.indexOf('free-low')).toBeGreaterThan(order.indexOf('paid-high'))
  })

  it('禁用条目按自身额度参与排序，不再强制沉底', () => {
    const order = sortCatalogModels(reviewInput()).map(model => model.id)
    expect(order.indexOf('disabled')).toBeGreaterThan(order.indexOf('b'))
    expect(order.indexOf('disabled')).toBeLessThan(order.indexOf('paid-high'))
  })

  it('仅官方客户端可用的条目按额度参与排序', () => {
    const models = [
      goModel('client-only-high', 9999, { clientOnly: true, free: true }),
      goModel('normal', 100),
    ]
    const order = sortCatalogModels(models).map(model => model.id)
    expect(order).toEqual(['client-only-high', 'normal'])
  })

  it('官方标 ∞ 的免费模型置顶（清单里的 monthly_usage: null）', () => {
    // 官方 limits 页把限时免费模型标为 ∞；清单用 `monthly_usage: null` 表达同一件事。
    const goRoster = {
      object: 'list',
      data: [
        {
          id: 'known-paid',
          created: 1,
          capabilities: { tools: { supported: true } },
          cost: { text: { input: { price: 0.14 }, output: { price: 0.28 } } },
          go: { monthly_usage: { go: 60, 'go-plus': 240, 'go-teams': 65 } },
        },
        {
          id: 'brand-new-free',
          created: 2,
          capabilities: { tools: { supported: true } },
          cost: { text: { input: { price: 0 }, output: { price: 0 } } },
          go: { monthly_usage: null },
        },
      ],
    }
    const catalog = buildCatalog({ goRoster })
    const go = catalog.models.filter(model => model.plan === 'go')
    const newFree = go.find(model => model.id === 'brand-new-free')
    expect(newFree?.free).toBe(true)
    expect(newFree?.estimatedRequestsPerMonth).toBeNull()
    expect(sortCatalogModels(go).map(model => model.id)).toEqual(['brand-new-free', 'known-paid'])
  })

  it('免费高额度模型可以排在付费低额度模型之前（只看额度）', () => {
    const models = [
      goModel('free-high', 900, { free: true }),
      goModel('paid-low', 100),
    ]
    expect(sortCatalogModels(models).map(model => model.id)).toEqual(['free-high', 'paid-low'])
  })
})


/**
 * FNOS-051：账号清单（`/go/v1/models`）优先于静态目录与内置目录。
 *
 * 实测依据（2026-11-09，Go 订阅账号）：公开目录只收录 Go 侧 30 个模型中的 26 个，
 * 且对 minimax-m3、qwen3.8-max 给出的上下文低于账号清单；kimi-k3.1-pro 实测能
 * 处理 310,093 prompt tokens，远超默认 262,144。
 */
describe('FNOS-051 账号清单优先', () => {
  const roster = {
    data: [
      {
        id: 'kimi-k3.1-pro',
        limit: { context: 1_048_576, output: 131_072 },
        capabilities: { reasoning: { supported: true, effort: ['low', 'high', 'max'] } },
      },
      {
        id: 'mimo-v2.6-pro',
        limit: { context: 1_048_576, output: 131_072 },
        capabilities: { reasoning: { supported: true, toggle: true } },
      },
      {
        id: 'no-reasoning',
        limit: { context: 200_000, output: 8_192 },
        capabilities: { reasoning: { supported: false } },
      },
    ],
  }

  it('读出上下文与输出上限', () => {
    expect(modelLimitFrom(roster)).toEqual(new Map([
      ['kimi-k3.1-pro', { context: 1_048_576, output: 131_072 }],
      ['mimo-v2.6-pro', { context: 1_048_576, output: 131_072 }],
      ['no-reasoning', { context: 200_000, output: 8_192 }],
    ]))
  })

  it('有档位的模型读出真实档位', () => {
    const map = modelReasoningFrom(roster).get('kimi-k3.1-pro')
    expect(map).toMatchObject({ low: 'low', high: 'high', max: 'max', minimal: null })
  })

  it('只有开关的模型记为 null（无档位），且 reasoning 判为 false', () => {
    // null 与「清单没提到该模型」的 undefined 必须区分：前者要判 reasoning=false。
    expect(modelReasoningFrom(roster).get('mimo-v2.6-pro')).toBeNull()
    const models = buildCatalog({ builtin: { console: [], go: [] }, goRoster: roster }).models
    const mimo = models.find(model => model.id === 'mimo-v2.6-pro' && model.plan === 'go')
    // 报 false 而非 true：DSH 要求支持思考就必须有可用档位，否则整体解析失败。
    expect(mimo?.reasoning).toBe(false)
    expect(mimo?.thinkingLevelMap).toBeUndefined()
  })

  it('声明不支持的模型不进映射表', () => {
    expect(modelReasoningFrom(roster).has('no-reasoning')).toBe(false)
  })

  it('清单优先于公开目录：文档缺失的模型也能拿到真实能力', () => {
    // 公开目录完全没有 kimi-k3.1-pro（实测），之前的回落会落到默认 262,144。
    const models = buildCatalog({
      builtin: { console: [], go: [] },
      goRoster: roster,
    }).models
    const kimi = models.find(model => model.id === 'kimi-k3.1-pro' && model.plan === 'go')
    expect(kimi?.contextWindow).toBe(1_048_576)
    expect(kimi?.reasoning).toBe(true)
    expect(kimi?.thinkingLevelMap).toMatchObject({ low: 'low', high: 'high', max: 'max' })
  })

  it('清单优先于公开目录：上下文不被低估', () => {
    const models = buildCatalog({
      builtin: { console: [], go: [] },
      goRoster: roster,
      catalog: {
        opencode: {
          models: { 'kimi-k3.1-pro': { limit: { context: 262_144 }, reasoning: true } },
        },
      },
    }).models
    // 同名模型在 zen 与 go 两段各生成一条：取 go 段那条才对（清单属于 go）。
    const kimi = models.find(model => model.id === 'kimi-k3.1-pro' && model.plan === 'go')
    // 目录说 262,144，清单说 1,048,576 —— 采信清单。
    expect(kimi?.contextWindow).toBe(1_048_576)
  })
})

/**
 * 官方 `console/go#limits` 口径（FNOS-063）。
 *
 * 页面按「月额度 × 5 小时占比 ÷ 典型请求成本」算预计请求数，本插件在同一套
 * 输入上复算，因此这里的期望值与官方页面逐行对应。
 */
describe('官方 limits 口径 estimateFiveHourRequests', () => {
  /** GLM-5.3 的官方价格与用量假设：最容易手算核对的一条。 */
  const glmCost = { input: 1.4, output: 4.4, cacheRead: 0.26 }
  const glmProfile = { input: 700, cached: 52_000, output: 150 }

  it('5 小时占比是月额度的 20%', () => {
    expect(OPENCODE_FIVE_HOUR_SHARE).toBe(0.2)
  })

  it('按 月额度 × 20% ÷ 每请求成本 计算并量化到 3 位有效数字', () => {
    // 每请求成本 = (700×1.4 + 52000×0.26 + 150×4.4) / 1e6 = 0.015156
    // 200 × 0.2 / 0.015156 = 2639.2… → 量化 3 位有效数字 = 2640
    expect(estimateFiveHourRequests('glm-5.3', 200, glmCost, glmProfile)).toBe(2_640)
  })

  it('缺省用量假设用于没有专属档的模型', () => {
    const cost = { input: 1, output: 1, cacheRead: 1 }
    const withDefault = estimateFiveHourRequests('unknown-model', 10, cost)
    const explicit = estimateFiveHourRequests('unknown-model', 10, cost, OPENCODE_DEFAULT_TOKEN_PROFILE)
    expect(withDefault).toBe(explicit)
    expect(withDefault).toBeGreaterThan(0)
  })

  it('三态：数字 / null（清单标 ∞）/ undefined（缺额度或缺价格）', () => {
    expect(estimateFiveHourRequests('beam-free', 60, glmCost, glmProfile)).toBeGreaterThan(0)
    // monthly_usage: null = 官方页面标 ∞
    expect(estimateFiveHourRequests('beam-free', null, glmCost, glmProfile)).toBeNull()
    // 清单没有该字段
    expect(estimateFiveHourRequests('beam-free', undefined, glmCost, glmProfile)).toBeUndefined()
    // 缺价格
    expect(estimateFiveHourRequests('beam-free', 60, undefined, glmProfile)).toBeUndefined()
  })

  it('价格全 0 时按不限量处理（不产生 Infinity）', () => {
    expect(estimateFiveHourRequests('free', 60, { input: 0, output: 0 })).toBeNull()
  })

  it('量化只保留 3 位有效数字', () => {
    expect(quantizeToString(43_327.9)).toBe(43_300)
    expect(quantizeToString(98.4)).toBe(98)
    expect(quantizeToString(1_234)).toBe(1_230)
  })
})

describe('模型清单的对话模型筛选与月额度读取', () => {
  const roster = {
    object: 'list',
    data: [
      { id: 'chat-model', type: 'chat', go: { monthly_usage: { go: 100, 'go-plus': 200, 'go-teams': 105 } } },
      { id: 'free-model', type: 'chat', go: { monthly_usage: null } },
      { id: 'decision-model', type: 'decision', go: { monthly_usage: { go: 10 } } },
      { id: 'embedding-model', type: 'embedding', go: { monthly_usage: { go: 10 } } },
      // 老清单没有 type：按对话模型处理
      { id: 'legacy-model', go: { monthly_usage: { go: 5 } } },
      // 没有 go.monthly_usage：不写入
      { id: 'no-usage', type: 'chat' },
    ],
  }

  it('只有 chat（或缺 type）算对话模型', () => {
    expect(isChatModelRow({ id: 'a', type: 'chat' })).toBe(true)
    expect(isChatModelRow({ id: 'b' })).toBe(true)
    expect(isChatModelRow({ id: 'c', type: 'decision' })).toBe(false)
    expect(isChatModelRow({ id: 'd', type: 'embedding' })).toBe(false)
  })

  it('按套餐档位读对应那一档额度，null 单独保留', () => {
    expect(modelMonthlyUsageFrom(roster, 'go')).toEqual(new Map([
      ['chat-model', 100],
      ['free-model', null],
      ['decision-model', 10],
      ['embedding-model', 10],
      ['legacy-model', 5],
    ]))
    expect(modelMonthlyUsageFrom(roster, 'go-plus').get('chat-model')).toBe(200)
    expect(modelMonthlyUsageFrom(roster, 'go-teams').get('chat-model')).toBe(105)
    // unknown 按 Go 档，与目录口径同源
    expect(modelMonthlyUsageFrom(roster, 'unknown').get('chat-model')).toBe(100)
    expect(modelMonthlyUsageFrom(roster, 'payg').get('chat-model')).toBe(100)
  })

  it('清单缺失或无该字段时返回空表', () => {
    expect(modelMonthlyUsageFrom(undefined, 'go').size).toBe(0)
    expect(modelMonthlyUsageFrom({ data: [{ id: 'x', type: 'chat' }] }, 'go').size).toBe(0)
  })
})

/**
 * 额度必须用清单价格算，不能用展示价。
 *
 * 线上实测：`gemini-4-argon` 的公开目录仍是折前价（input 4 / output 20），清单
 * 是折后价（2 / 10）。若拿展示价当分母，预计请求数正好差一倍（283 vs 官方 566）。
 */
describe('额度用清单价格、展示仍用公开目录价格', () => {
  const roster = {
    object: 'list',
    data: [{
      id: 'discounted',
      type: 'chat',
      cost: { text: { input: { price: 2, cache: { read: 0.1 } }, output: { price: 10 } } },
      go: { monthly_usage: { go: 30, 'go-plus': 120, 'go-teams': 35 } },
    }],
  }
  const discountCatalog = {
    'opencode-go': {
      models: {
        discounted: {
          provider: { npm: '@ai-sdk/openai-compatible' },
          // 公开目录滞后：仍是折前价
          cost: { input: 4, output: 20, cache_read: 0.2 },
          limit: { context: 1_048_576, output: 65_536 },
        },
      },
    },
  }

  it('预计请求数按清单价计算（与官方 566 一致），展示价仍是公开目录价', () => {
    const model = buildCatalog({ goRoster: roster, catalog: discountCatalog }).models
      .find(entry => entry.id === 'discounted' && entry.plan === 'go')
    expect(model?.estimatedRequestsPerMonth).toBe(566)
    // 展示价不能被额度计算带着改：仍是公开目录那条
    expect(model?.cost).toMatchObject({ input: 4, output: 20 })
  })
})

/**
 * 与官方 `console/go#limits` 表格逐行对照：31 个 chat 模型，按预计 5 小时
 * 请求数倒序（即官方升序表的倒序）。官方升序表从 Kimi K3（98）到 ∞ 的免费模型。
 */
describe('官方 limits 表的完整倒序', () => {
  it('31 个 chat 模型的顺序与官方倒序一致', async () => {
    const catalog = await buildCatalog({
      consoleRoster: await fixture('zen-models.json'),
      goRoster: await fixture('go-models-roster.json'),
    })
    const view = applyCatalogView(catalog.models, { accountPlan: 'go' })
    expect(view.map(model => model.id)).toEqual([
      // ∞（官方列表末尾，倒序后在顶）
      'iceman-contributor-free',
      'hy4-flash-free',
      'hungerg-free',
      'beam-free',
      // 45,300 → 11,400
      'muse-spark-1.3-contributor',
      'muse-spark-1.2-contributor',
      'deepseek-v4.1-flash',
      'mimo-v2.6-flash',
      'longcat-2.5',
      // 6,320 → 2,640
      'glm-5.3-flash',
      'qwen3.8-flash',
      'qwen3.7-plus',
      'hy3',
      'gpt-6-luna',
      'minimax-m3.1-flash',
      'claude-haiku-5-5',
      'mimo-v2.6-pro',
      'minimax-m3',
      'hy4',
      'glm-5.3',
      // 2,050 → 98
      'gpt-5.6-luna',
      'hy4-preview',
      'deepseek-v4-pro',
      'kimi-k2.7-code',
      'kimi-k3.1-pro',
      'gemini-4-argon',
      'qwen4-max',
      'step-5-preview',
      'grok-4.7',
      'qwen3.8-max',
      'kimi-k3',
    ])
  })
})
