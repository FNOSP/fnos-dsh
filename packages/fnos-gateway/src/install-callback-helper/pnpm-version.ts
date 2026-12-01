/**
 * pnpm 版本是否满足安装要求。
 *
 * ## 为什么用 `semver` 而不是手写比较
 *
 * 这里要回答的是「已装的版本是否落在 `>=11.16.0` 这个**范围**里」，不是「两个
 * 版本谁大」。手写比较在几种真实输入上都会判错：
 *
 * | 输入 | 手写 `sort -V` / 分段比较 | semver |
 * | --- | --- | --- |
 * | `11.16.0-rc.1` vs `>=11.16.0` | 常被判成满足 | **不满足**（预发布低于正式版） |
 * | `11.9.0` vs `>=11.16.0` | 分段比较容易漏掉「9 < 16」 | 不满足 |
 * | `12.0.0` vs `>=11.16.0` | `sort -V` 对跨大版本处理不一致 | 满足 |
 *
 * `semver` 是 pnpm / npm 自己在用的实现，判据天然一致；`package.json` 的
 * `engines.pnpm` 也用的是同一套范围语法。
 *
 * ## 为什么解析失败按「不满足」
 *
 * 拿不到合法版本号时（`pnpm --version` 输出异常、二进制损坏），宁可多装一次
 * 已知版本，也不要放行一个来路不明的版本——插件安装全都走它。
 *
 * @module fnos-gateway/install-callback-helper/pnpm-version
 */

import semver from 'semver'

/**
 * 判断已安装的 pnpm 版本是否满足要求。
 *
 * @param installed - `pnpm --version` 的原始输出；空值表示未安装。
 * @param range - semver 范围，如 `>=11.16.0`。
 * @returns 满足时 `true`；版本非法或为空时 `false`。
 */
export function satisfiesPnpmVersion(installed: string, range: string): boolean {
  const version = semver.valid(installed.trim())
  if (version === null) return false
  try {
    return semver.satisfies(version, range)
  } catch {
    /* 范围本身写错属于配置问题：按不满足处理，交给安装步骤装一个确切版本。 */
    return false
  }
}