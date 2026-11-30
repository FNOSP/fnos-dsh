/**
 * OpenCode Go 的「预计请求数」口径：直接对齐官方 `console/go#limits` 表。
 *
 * 官方页面用模型清单里的 `go.monthly_usage`（每档套餐的月度额度，单位美元）
 * 乘 5 小时窗口占比（月额度的 20%），再除以该模型的「典型请求成本」得到预计
 * 请求数；典型请求成本来自官方内置的一张逐模型 token 用量假设表，乘以模型的
 * 每百万 token 单价。2026-11-27 按官方页面脚本逐模型复现，31 个 chat 模型全部
 * 一致（Kimi K3 = 98、Qwen3.8 Max = 162、Grok 4.7 = 169 … 免费模型标 ∞）。
 *
 * 这套口径取代了此前随包内置的静态额度快照：额度与价格都随模型清单实时下发，
 * 上游改额度后无需发版。
 *
 * @module dsh-opencode/limits
 */

import type { OpenCodeAccountPlan, OpenCodeModelCost } from './catalog.ts'

/** 官方额度表所在的页面（界面标注数据口径用）。 */
export const OPENCODE_GO_LIMITS_SOURCE_URL = 'https://opencode.ai/console/go#limits'

/**
 * 5 小时窗口占月额度的比例。
 *
 * 官方文档：`The 5-hour limit is 20% of your monthly allowance`，页面脚本同样用
 * `fiveHoursFromFirstUse / paidPeriod` 求这个比值。
 */
export const OPENCODE_FIVE_HOUR_SHARE = 0.2

/** 一次「典型请求」的 token 用量假设（缓存读命中占大头）。 */
export interface OpenCodeTokenProfile {
  readonly input: number
  readonly cached: number
  readonly output: number
}

/** 官方对没有专属用量假设的模型使用的缺省值。 */
export const OPENCODE_DEFAULT_TOKEN_PROFILE: OpenCodeTokenProfile = {
  input: 800,
  cached: 65_000,
  output: 250,
}

/**
 * 官方的逐模型典型用量假设。
 *
 * 数值取自官方页面的内置表（2026-11-27 抓取）。上游新增模型时会先落到缺省值，
 * 与官方页面的表现一致。
 */
export const OPENCODE_TOKEN_PROFILES: Readonly<Record<string, OpenCodeTokenProfile>> = {
  'claude-haiku-5-5': { input: 1_100, cached: 55_000, output: 240 },
  'deepseek-v4-pro': { input: 750, cached: 82_000, output: 290 },
  'deepseek-v4.1-flash': { input: 410, cached: 71_300, output: 310 },
  'glm-5.3': { input: 700, cached: 52_000, output: 150 },
  'glm-5.3-flash': { input: 1_000, cached: 55_000, output: 200 },
  'gpt-5.6-luna': { input: 1_000, cached: 50_000, output: 220 },
  'gpt-6-luna': { input: 1_000, cached: 50_000, output: 220 },
  'grok-4.7': { input: 390, cached: 32_500, output: 120 },
  hy3: { input: 830, cached: 71_500, output: 295 },
  hy4: { input: 830, cached: 71_500, output: 295 },
  'hy4-preview': { input: 830, cached: 71_500, output: 295 },
  'kimi-k2.7-code': { input: 870, cached: 55_000, output: 200 },
  'kimi-k3': { input: 1_050, cached: 76_500, output: 300 },
  'kimi-k3.1-pro': { input: 1_050, cached: 76_500, output: 300 },
  'longcat-2.5': { input: 920, cached: 88_900, output: 200 },
  'mimo-v2.6-flash': { input: 830, cached: 71_500, output: 295 },
  'mimo-v2.6-pro': { input: 790, cached: 86_000, output: 305 },
  'minimax-m3': { input: 510, cached: 56_000, output: 190 },
  'minimax-m3.1-flash': { input: 500, cached: 49_400, output: 360 },
  'muse-spark-1.2-contributor': { input: 620, cached: 71_400, output: 300 },
  'muse-spark-1.3-contributor': { input: 620, cached: 71_400, output: 300 },
  'qwen3.7-plus': { input: 500, cached: 57_000, output: 190 },
  'qwen3.8-flash': { input: 600, cached: 58_000, output: 200 },
  'qwen3.8-max': { input: 420, cached: 66_000, output: 200 },
  'qwen4-max': { input: 420, cached: 66_000, output: 200 },
  'step-5-preview': { input: 1_000, cached: 55_000, output: 200 },
}

/**
 * 把数值量化到 3 位有效数字。
 *
 * 与官方页面一致：额度只是量级参考，展示 `43,300` 而不是 `43,327`。
 * @param value - 原始数值。
 * @returns 量化后的数值。
 */
export function quantizeToString(value: number): number {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 2)
  return Math.round(value / step) * step
}

/**
 * 一个模型的 5 小时预计请求数。
 *
 * 三态与官方一致：
 * - 数字：正常模型按额度与价格算出的预计请求数；
 * - `null`：月额度为 `null`，官方页面标为 ∞（限时免费模型）；
 * - `undefined`：缺额度或价格，算不出来（官方页面在这种情况下也留空）。
 *
 * @param modelId - 网关真实模型 id（不带 `go:` 前缀）。
 * @param monthlyUsd - 该模型在当前套餐档位的月度额度（美元）；`null` 表示不限量。
 * @param cost - 模型的每百万 token 价格；缺失时无法估算。
 * @param profile - 可选的典型用量假设（测试注入用）。
 * @returns 预计请求数；无法估算时为 undefined。
 */
export function estimateFiveHourRequests(
  modelId: string,
  monthlyUsd: number | null | undefined,
  cost: OpenCodeModelCost | undefined,
  profile?: OpenCodeTokenProfile,
): number | null | undefined {
  if (monthlyUsd === undefined) return undefined
  if (monthlyUsd === null) return null
  if (cost === undefined) return undefined
  const usage = profile ?? OPENCODE_TOKEN_PROFILES[modelId] ?? OPENCODE_DEFAULT_TOKEN_PROFILE
  const cachedPrice = cost.cacheRead ?? cost.input
  const perRequest = (usage.input * cost.input + usage.cached * cachedPrice + usage.output * cost.output) / 1_000_000
  // 价格全 0（免费模型）：官方页面此时给 ∞；正常不会走到这里，因为免费模型
  // 的月额度本身是 `null`。
  if (!(perRequest > 0)) return null
  return quantizeToString((OPENCODE_FIVE_HOUR_SHARE * monthlyUsd) / perRequest)
}

/**
 * 模型清单里 `go.monthly_usage` 的套餐键。
 *
 * `unknown` 按 Go 档处理：目录与端点都按 Go 口径展示（见 `scopeToAccountPlan`），
 * 额度口径必须同源，否则会拿 Go Plus 的额度排 Go 的列表。
 */
export function monthlyUsageKey(plan: OpenCodeAccountPlan): 'go' | 'go-plus' | 'go-teams' {
  switch (plan) {
    case 'go-plus':
      return 'go-plus'
    case 'go-teams':
      return 'go-teams'
    default:
      return 'go'
  }
}
