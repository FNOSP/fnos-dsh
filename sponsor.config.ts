import { defineConfig, generateBadge, partitionTiers, tierPresets } from 'sponsorkit'
import type { BadgePreset, Sponsorship, SponsorkitConfig, SvgComposer, Tier } from 'sponsorkit'

// 头像边长随金额连续缩放：金额越大头像越大，当前名单里金额最高的赞助者使用最大头像。
// 无累计金额的历史支持者用小头像兜底。
const MIN_AVATAR = 40
const MAX_AVATAR = 96
const PAST_AVATAR = 28
const H_GAP = 16
const ROW_GAP = 16
const SIDE_PADDING = 30

const tiers: Tier[] = [
  // 爱发电的一次性赞助/已过期订阅会被 SponsorKit 记为 monthlyDollars: -1；
  // 必须保留一个负档位，否则 includePastSponsors 自动为 false，名单会被过滤成空图。
  { title: '历史支持者', monthlyDollars: -1, preset: tierPresets.xs },
  { title: '支持者', preset: tierPresets.base },
  { title: '赞助者', monthlyDollars: 10, preset: tierPresets.medium },
  { title: '银牌赞助者', monthlyDollars: 50, preset: tierPresets.large },
  { title: '金牌赞助者', monthlyDollars: 100, preset: tierPresets.xl },
]

/**
 * 计算用于头像缩放的金额权重（美元）。
 * 进行中的订阅直接用 SponsorKit 的 monthlyDollars；
 * 过期/一次性赞助的 monthlyDollars 为 -1，回退到爱发电返回的累计金额（人民币）。
 */
function sponsorWeight(sponsor: Sponsorship, exchangeRate: number): number {
  if (sponsor.monthlyDollars > 0) return sponsor.monthlyDollars
  const total = Number((sponsor.raw as { all_sum_amount?: string | number } | undefined)?.all_sum_amount ?? 0)
  return Number.isFinite(total) && total > 0 ? total / exchangeRate : 0
}

function avatarSize(sponsor: Sponsorship, weight: number, reference: number): number {
  if (sponsor.monthlyDollars < 0 && weight <= 0) return PAST_AVATAR
  if (weight <= 0 || reference <= 0) return MIN_AVATAR
  const ratio = Math.min(1, weight / reference)
  return Math.round(MIN_AVATAR + (MAX_AVATAR - MIN_AVATAR) * Math.sqrt(ratio))
}

interface LayoutItem {
  sponsor: Sponsorship
  preset: BadgePreset
  weight: number
  width: number
  height: number
}

async function composeSponsors(composer: SvgComposer, sponsors: Sponsorship[], config: SponsorkitConfig): Promise<void> {
  const exchangeRate = config.afdian?.exchangeRate ?? 6.5
  const weights = new Map(sponsors.map(sponsor => [sponsor, sponsorWeight(sponsor, exchangeRate)]))
  // 以当前名单的最高金额为参考，金额最高的赞助者使用最大头像；全为 0 时 avatarSize 兜底最小头像。
  const reference = Math.max(0, ...weights.values())
  const availableWidth = composer.config.width - SIDE_PADDING * 2

  composer.addSpan(config.padding?.top ?? 20)

  for (const { tier, sponsors: tierSponsors } of partitionTiers(sponsors, config.tiers ?? tiers, true)) {
    if (!tierSponsors.length) continue

    composer.addSpan(20)
    if (tier.title) {
      composer.addTitle(tier.title)
      composer.addSpan(5)
    }

    const basePreset = tier.preset ?? tierPresets.base
    const items: LayoutItem[] = tierSponsors
      .map((sponsor) => {
        const weight = weights.get(sponsor) ?? 0
        const size = avatarSize(sponsor, weight, reference)
        const hasName = Boolean(basePreset.name)
        const height = size + (hasName ? 28 : 0)
        const preset: BadgePreset = {
          ...basePreset,
          avatar: { ...basePreset.avatar, size },
          boxWidth: size + H_GAP,
          boxHeight: height,
        }
        return { sponsor, preset, weight, width: size + H_GAP, height }
      })
      .sort((a, b) => b.weight - a.weight || (a.sponsor.createdAt ?? '').localeCompare(b.sponsor.createdAt ?? ''))

    const rows: LayoutItem[][] = []
    let row: LayoutItem[] = []
    let rowWidth = 0
    for (const item of items) {
      if (row.length && rowWidth + item.width > availableWidth) {
        rows.push(row)
        row = []
        rowWidth = 0
      }
      row.push(item)
      rowWidth += item.width
    }
    if (row.length) rows.push(row)

    for (const rowItems of rows) {
      const totalWidth = rowItems.reduce((sum, item) => sum + item.width, 0)
      const y = composer.height
      const rowHeight = Math.max(...rowItems.map(item => item.height)) + ROW_GAP
      let cursor = (composer.config.width - totalWidth) / 2
      const badges = await Promise.all(rowItems.map((item) => {
        const x = cursor + (item.width - item.preset.avatar.size) / 2
        cursor += item.width
        return generateBadge(
          x,
          y,
          item.sponsor.sponsor,
          item.preset,
          item.sponsor.sponsor.type === 'Organization' ? 0.1 : 0.5,
          config.imageFormat ?? 'webp',
          composer.getNextCropId(),
        )
      }))
      composer.addRaw(badges.join('\n'))
      composer.height += rowHeight
    }

    composer.addSpan(10)
  }

  composer.addSpan(config.padding?.bottom ?? 20)
}

export default defineConfig({
  // 仅启用爱发电数据源，凭证由 SPONSORKIT_AFDIAN_USER_ID / SPONSORKIT_AFDIAN_TOKEN 注入
  afdian: {},

  // 每次运行都重新拉取赞助者，避免本地缓存导致名单不更新
  force: true,

  // 产物写到 git 忽略的临时目录；由工作流提交到独立的 `sponsors` orphan 分支，
  // 主分支不再保存赞助图副本（见 .github/workflows/sponsors.yml）
  outputDir: './tmp/sponsors-out',
  name: 'sponsors',
  formats: ['svg'],
  width: 800,

  // 缓存同样落在 git 忽略的 tmp 目录（cacheFile 相对 outputDir 解析）
  cacheFile: './sponsorkit.cache.json',

  tiers,

  // 默认 tiers 渲染器每个档位固定头像大小；这里自定义排版，按金额连续缩放头像。
  customComposer: composeSponsors,
})
