import { defineConfig, tierPresets } from 'sponsorkit'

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

  tiers: [
    { title: '支持者', preset: tierPresets.base },
    { title: '赞助者', monthlyDollars: 10, preset: tierPresets.medium },
    { title: '银牌赞助者', monthlyDollars: 50, preset: tierPresets.large },
    { title: '金牌赞助者', monthlyDollars: 100, preset: tierPresets.xl },
  ],
})
