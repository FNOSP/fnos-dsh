/**
 * npm 官方源。
 *
 * ## 为什么要显式钉死
 *
 * 本机与设备上常配了 npm 镜像（taobao / huawei / 腾讯 …）。镜像对**读取**没问题，
 * 但**发布**必须打到官方源（发布链路统一使用 pnpm CLI）：
 *
 * - 镜像是只读缓存，`publish` 会失败或落到不可预期的位置；
 * - 即便发布成功，若读 dist-tag 走镜像、写 dist-tag 走官方，`latest` 的判定会基于
 *   两份不同步的数据，表现为「刚发布却认为 latest 还是旧版」。
 *
 * 所以发布链路上的每一条 pnpm 命令——`publish`、`dist-tag`、`whoami`——都显式带
 * `--registry`，不依赖用户当前目录的 `.npmrc`。
 *
 * @module fnos-dsh-cli/core/npm-registry
 */

/** npm 官方 registry。 */
export const NPM_OFFICIAL_REGISTRY = 'https://registry.npmjs.org/'

/**
 * 查询某个包版本是否已存在于官方 npm registry。
 *
 * 仅 `--skip-existing` 使用：只把 `200` 视为已发布、`404` 视为未发布；网络异常、
 * 超时或其它 HTTP 状态都抛错。不能把 registry 故障当成「版本还不存在」而贸然重新
 * 发布——那会把一次网络抖动变成对已发布版本的覆盖尝试。
 *
 * @param packageName npm 包名（含 scope 时如 `@tnnevol/dsh-fnos`）。
 * @param version 精确版本号。
 * @returns 该精确版本已在官方 registry 存在时为 `true`。
 */
export async function isVersionPublished(packageName: string, version: string): Promise<boolean> {
  const url = `${NPM_OFFICIAL_REGISTRY}${encodeURIComponent(packageName)}/${encodeURIComponent(version)}`
  let response: Response
  try {
    response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`无法查询 npm registry 上的 ${packageName}@${version}：${message}`)
  }
  if (response.status === 200) return true
  if (response.status === 404) return false
  throw new Error(`无法确认 npm registry 上的 ${packageName}@${version}：HTTP ${response.status}`)
}
