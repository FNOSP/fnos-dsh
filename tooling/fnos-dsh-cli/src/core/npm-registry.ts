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