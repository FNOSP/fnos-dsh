import { defineConfig, tierPresets } from 'sponsorkit'

export default defineConfig({
  // 仅启用爱发电数据源，凭证由 SPONSORKIT_AFDIAN_USER_ID / SPONSORKIT_AFDIAN_TOKEN 注入
  afdian: {},

  // 每次运行都重新拉取赞助者，避免本地缓存导致名单不更新
  force: true,

  // 产物输出到 VitePress 静态图片目录，README 引用 ./docs/public/images/sponsors.svg
  outputDir: './docs/public/images',
  name: 'sponsors',
  formats: ['svg'],
  width: 800,

  // 缓存放到 git 忽略的 tmp 目录（相对 outputDir 解析）
  cacheFile: '../../../tmp/sponsorkit.cache.json',

  tiers: [
    { title: '支持者', preset: tierPresets.base },
    { title: '赞助者', monthlyDollars: 10, preset: tierPresets.medium },
    { title: '银牌赞助者', monthlyDollars: 50, preset: tierPresets.large },
    { title: '金牌赞助者', monthlyDollars: 100, preset: tierPresets.xl },
  ],
})
