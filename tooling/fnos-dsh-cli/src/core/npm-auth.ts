/**
 * 发布前鉴权自检（pnpm CLI）。
 *
 * 本仓库的发布链路全部使用 pnpm：`pnpm pack` 解析 `catalog:` 协议、`pnpm publish`
 * 上传产物、`pnpm dist-tag` 维护标签、`pnpm whoami` 只读确认登录状态。历史曾混用
 * `npm publish` / `npm whoami`，而 pnpm 与 npm 的凭据存储位置不同（macOS 上 pnpm 11
 * 写 `~/Library/Preferences/pnpm/config.yaml`，npm 写 `~/.npmrc`），于是出现
 * 「pnpm 已登录但发布仍以 E404 失败」（npm 对无权限的 PUT 返回 E404 而不是 401）。
 * 现在只认 pnpm 一个凭据来源，鉴权自检也只用 pnpm。
 *
 * @module fnos-dsh-cli/npm-auth
 */

import { execFile } from 'node:child_process'
import { NPM_OFFICIAL_REGISTRY } from './npm-registry.js'

/**
 * 用 pnpm 查询当前登录用户。
 *
 * @returns 用户名；未登录、未安装或超时返回 `undefined`。
 */
async function pnpmWhoami(): Promise<string | undefined> {
  try {
    // 刻意用**回调式**而不用 `promisify(execFile)`：`promisify` 在调用时就取定
    // `execFile` 的自定义实现，测试里替换 `execFile` 后 promisify 仍指向原函数，
    // 于是桩返回的 Promise 永不回调、用例静默挂到超时（本仓库已踩过一次）。
    const stdout = await new Promise<string>((resolve, reject) => {
      // pnpm 遇到网络抖动会按默认策略重试（最长可达数分钟），这里的超时覆盖
      // 一轮重试后仍无法确认的情况；不要因为短暂重试就误判「未登录」。
      execFile('pnpm', ['whoami', '--registry', NPM_OFFICIAL_REGISTRY], { timeout: 120_000 }, (error, output) => {
        if (error !== null) reject(error)
        else resolve(output)
      })
    })
    const user = stdout.trim()
    return user.length > 0 ? user : undefined
  } catch {
    return undefined
  }
}

/** 发布前自检的结果。 */
export interface PublishAuthCheck {
  /** pnpm 是否已登录；`false` 时给出可执行的修复指引。 */
  readonly ok: boolean
  /** 面向使用者的说明（失败时为多行指引）。 */
  readonly message: string
}

/**
 * 检查 pnpm 是否已登录，供发布前快速失败。
 *
 * 发布、打包、dist-tag 与 whoami 全部使用 pnpm，因此这里只检查 pnpm；
 * 不再要求或提示把凭据同步给 npm。
 *
 * @returns 自检结果；`ok` 为假时调用方应立即停止发布。
 */
export async function checkPublishAuth(): Promise<PublishAuthCheck> {
  const pnpmUser = await pnpmWhoami()
  if (pnpmUser !== undefined) {
    return { ok: true, message: `pnpm 已登录：${pnpmUser}` }
  }

  return {
    ok: false,
    message: [
      'pnpm 未登录或无法确认登录状态。发布链路使用 pnpm，请先登录：',
      '  pnpm login --registry https://registry.npmjs.org/',
      `  然后确认：pnpm whoami --registry ${NPM_OFFICIAL_REGISTRY}`,
    ].join('\n'),
  }
}
