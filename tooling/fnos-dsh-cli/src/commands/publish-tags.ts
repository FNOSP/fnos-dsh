import { NPM_OFFICIAL_REGISTRY } from '../core/npm-registry.js'
import { runCommand } from '../core/process.js'

/**
 * 发布成功后同步 npm dist-tag（FNOS-068）。
 *
 * 规则：`latest` 与 `next` 统一指向本次发布的版本，默认安装（`latest`）与推荐安装
 * （`next`）不再分叉。历史规则（FNOS-012-04）按代际把 `latest` 留在上一代稳定版，
 * 只把 `next` 指向新版本；结果 `latest` 长期落后于 `next`，`npm i <pkg>` 安装到旧版。
 *
 * 全部通过 pnpm CLI 完成：`pnpm dist-tag add <pkg>@<version> <tag> --registry ...`。
 * 发布本身已由 `pnpm publish ... --tag next` 把 `next` 指向新版本；这里显式再写两个
 * 标签，使规则不依赖发布参数，审计输出也明确列出两个标签的落点。
 *
 * @param packageName - 已发布的 npm 包名。
 * @param publishedVersion - 刚发布的版本号。
 */
export async function syncReleaseTags(packageName: string, publishedVersion: string): Promise<void> {
  for (const tag of ['latest', 'next'] as const) {
    await runCommand(
      'pnpm',
      ['dist-tag', 'add', `${packageName}@${publishedVersion}`, tag, '--registry', NPM_OFFICIAL_REGISTRY],
      process.cwd(),
    )
  }
  console.log(`  latest/next: ${publishedVersion}`)
}
