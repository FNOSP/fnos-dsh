import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { type OptionValues } from 'commander'
import { program } from '../program.js'
import { repositoryRoot } from '../config/paths.js'
import { findPluginTarget, pluginTargets, type PluginTarget } from '../config/targets.js'
import { optionValue } from '../core/args.js'
import { NPM_OFFICIAL_REGISTRY, isVersionPublished } from '../core/npm-registry.js'
import { runCommand } from '../core/process.js'
import { addBooleanArgs, addOptionalValueArg } from '../core/command-args.js'
import { syncReleaseTags } from './publish-tags.js'
import { askPublishPlugins } from '../ui/prompts.js'
import { regenerateMarketIndex } from '../core/market-index.js'
import { checkPublishAuth } from '../core/npm-auth.js'

/**
 * 确定本次要发布哪些插件。
 *
 * 三种入口：`--all` 发全部、`--plugin <名字>` 发单个、都不给时进入交互多选。
 * `--all` 与 `--plugin` 同时给出属于调用错误，直接抛错而不是静默取其一——静默选择
 * 会让人以为「指定了某个插件」而实际发了全部，这类误发无法撤回。
 *
 * @param plugin `--plugin` 的取值。
 * @param all 是否传入 `--all`。
 * @returns 待发布插件列表；交互取消时返回 `undefined`。
 */
function selectPublishTargets(
  plugin?: string,
  all = false,
): PluginTarget[] | Promise<PluginTarget[] | undefined> {
  if (all && plugin !== undefined) {
    throw new Error('Cannot combine --all and --plugin')
  }
  // 按 targets 的既有顺序发布，与交互多选的结果顺序一致；串行发布由调用方负责。
  //
  // 批量发布跳过只在本机维护的插件：它们不随仓库一起发布，要不要发由人显式决定
  // （`--plugin <名字>` 或交互多选仍可选中它们）。
  if (all) return pluginTargets.filter(target => !target.localOnly)
  if (plugin === undefined) return askPublishPlugins()
  const target = findPluginTarget(plugin)
  if (target === undefined) throw new Error(`Unknown plugin: ${plugin}`)
  return [target]
}

/** 读取插件 package.json 的版本号；缺失时返回 undefined（正常发布后跳过标签同步）。 */
async function publishedVersion(packageDirectory: string): Promise<string | undefined> {
  try {
    const manifest = JSON.parse(await readFile(join(packageDirectory, 'package.json'), 'utf8')) as {
      version?: unknown
    }
    return typeof manifest.version === 'string' ? manifest.version : undefined
  } catch {
    return undefined
  }
}

/**
 * 用 `pnpm pack` 打出待发布产物，并**拒绝**仍含 `catalog:` 的产物。
 *
 * 为什么要自己 pack 而不是让发布工具打包：`catalog:` 是 pnpm 工作区协议，**只有 pnpm
 * 会在打包时把它换成真实版本号**，npm 的打包器不认识它。实测事故——`pnpm publish` 因
 * 凭据问题报 E404 后改用 `npm publish`，于是六个插件全部带着未解析的 `catalog:` 发了出去：
 *
 * ```
 * [ERR_PNPM_SPEC_NOT_SUPPORTED_BY_ANY_RESOLVER] "dayjs@catalog:" isn't supported by any available resolver.
 * This error happened while installing the dependencies of @tnnevol/dsh-codebuddy@0.2.0-rc.2.4
 * ```
 *
 * 本机工作区里一切正常（`catalog:` 能解析），**只有外部消费者会炸** —— 最糟的暴露位置。
 * 因此这里先 pack 再校验，最后才交给 `pnpm publish`：pack 保证协议被解析，校验保证
 * 将来换任何打包方式都不会再把这类产物发出去。
 * @param packageDirectory 插件包目录。
 * @returns 产物 `.tgz` 的绝对路径。
 */
async function packForPublish(packageDirectory: string): Promise<string> {
  const { mkdtemp } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const destination = await mkdtemp(join(tmpdir(), 'fnos-publish-'))
  const { stdout } = await runCommandCaptured('pnpm', ['pack', '--pack-destination', destination], packageDirectory)
  const tarball = stdout.trim().split('\n').filter(Boolean).pop()
  if (tarball === undefined) throw new Error(`pnpm pack 未输出产物路径：${directoryLabel(packageDirectory)}`)
  await assertCatalogResolved(tarball)
  return tarball
}

/** 报错里用目录名指代包，比绝对路径可读。 */
function directoryLabel(packageDirectory: string): string {
  return packageDirectory.split('/').pop() ?? packageDirectory
}

/**
 * 校验产物清单里没有残留的 `catalog:` 协议。
 *
 * 导出是为了让用例能直接构造产物来验证守卫有效——这道守卫的价值全在于它**会拦**。
 */
export async function assertCatalogResolved(tarball: string): Promise<void> {
  const { stdout } = await runCommandCaptured('tar', ['-xzOf', tarball, 'package/package.json'], undefined)
  const manifest = JSON.parse(stdout) as Record<string, unknown>
  const leaked: string[] = []
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    const entries = manifest[field]
    if (typeof entries !== 'object' || entries === null) continue
    for (const [name, spec] of Object.entries(entries)) {
      if (typeof spec === 'string' && spec.includes('catalog:')) leaked.push(`${field}.${name}=${spec}`)
    }
  }
  if (leaked.length > 0) {
    throw new Error(
      `发布产物里仍有未解析的 catalog: 协议（外部消费者会装不上）：\n  ${leaked.join('\n  ')}\n`
      + '请用 `pnpm pack` 打包——只有 pnpm 会在打包时把 catalog: 换成真实版本号。',
    )
  }
}

/** 运行命令并捕获输出（`runCommand` 是继承 stdio 的，拿不到输出）。 */
async function runCommandCaptured(
  command: string,
  args: string[],
  cwd: string | undefined,
): Promise<{ stdout: string, stderr: string }> {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  return await promisify(execFile)(command, args, {
    ...(cwd === undefined ? {} : { cwd }),
    maxBuffer: 32 * 1024 * 1024,
  })
}

export async function runPublish(args: string[]): Promise<void> {
  const skipMarketIndex = args.includes('--skip-market-index')
  const skipExisting = args.includes('--skip-existing')
  const targets = await selectPublishTargets(optionValue(args, '--plugin'), args.includes('--all'))
  if (targets === undefined) return

  /**
   * 发布前先确认 pnpm 已登录。
   *
   * 放在「选完插件之后、开始逐个发布之前」：此时用户已经表达了意图，而任何包都还没
   * 发出去——失败发生在第一个包上时最迷惑。
   */
  const auth = await checkPublishAuth()
  if (!auth.ok) {
    throw new Error(auth.message)
  }

  // 逐个发布，不并发：同时启动会让 pnpm 在每个包上各弹一次 Web 授权，而第一个凭据
  // 还没落盘，于是同一个 registry 账号被反复要求授权。
  for (const target of targets) {
    const packageDirectory = join(repositoryRoot, dirname(target.path))
    console.log(`\nPublishing npm package: ${target.label}`)
    const version = await publishedVersion(packageDirectory)
    // CI 重跑安全：已存在的精确版本不能再被 `pnpm publish` 覆盖，显式跳过它以及它的
    // dist-tag 同步（重跑旧 tag 的 workflow 时不能把 latest/next 拉回旧版本）。
    if (skipExisting) {
      if (version === undefined) {
        throw new Error(`无法读取 ${target.name} 的版本号，不能用 --skip-existing 判断是否已发布：${target.path}`)
      }
      if (await isVersionPublished(target.name, version)) {
        console.log(`  已存在 ${target.name}@${version}，跳过发布与 dist-tag 同步（--skip-existing）`)
        continue
      }
    }
    // 先 pack（解析 catalog: 并校验），再用 pnpm 发布那个 tarball。
    //
    // `catalog:` 是 pnpm 的工作区协议，**只有 pnpm 的打包器会把它换成真实版本**；
    // npm 的打包器不认识它。这里先 `pnpm pack` 出产物，`pnpm publish <tarball>` 直接
    // 上传这份产物——两者都由 pnpm 处理，不存在协议泄漏。
    //
    // **显式指定官方源**：本机常配了镜像，发布必须打到官方 registry（见
    // `core/npm-registry.ts`）。
    const tarball = await packForPublish(packageDirectory)
    await runCommand(
      'pnpm',
      ['publish', tarball, '--no-git-checks', '--tag', 'next', '--access', 'public', '--registry', NPM_OFFICIAL_REGISTRY],
      packageDirectory,
    )
    // 发布后把 `latest` 与 `next` 统一指向本次发布的版本（FNOS-068）。
    //
    // 同步**失败不得中断整批发布**：包已经发出去了，dist-tag 是事后可补的动作；
    // 凭据过期时 dist-tag 可能 401。这里降级为警告并给出可直接执行的补救命令。
    if (version === undefined) continue
    try {
      await syncReleaseTags(target.name, version)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`  latest/next: 同步失败（不影响本次发布）：${message.split('\n')[0]}`)
      console.warn(`  可稍后手动校正：pnpm dist-tag add ${target.name}@${version} latest --registry ${NPM_OFFICIAL_REGISTRY}`)
      console.warn(`                 pnpm dist-tag add ${target.name}@${version} next --registry ${NPM_OFFICIAL_REGISTRY}`)
    }
  }

  // 索引由生成器读取 **npm 上已发布版本** 的 tarball 产出，因此必须放在发布之后。
  // 它不会自动跟随 npm：漏了这一步，「发现」页显示旧版本且不报错。
  await regenerateMarketIndex({ skip: skipMarketIndex })
}

/**
 * 把 commander 解析出的选项还原成 `runPublish` 的参数。
 *
 * 带连字符的布尔选项必须还原成 kebab-case；`addBooleanArgs` 按属性名拼接，直接传
 * `skipMarketIndex` 会生成 `--skipMarketIndex`，而 `runPublish` 只认 `--skip-market-index`。
 */
export function publishArgs(options: OptionValues): string[] {
  const args: string[] = []
  addOptionalValueArg(args, options, 'plugin')
  addBooleanArgs(args, options, ['all'])
  if (options.skipExisting) args.push('--skip-existing')
  if (options.skipMarketIndex) args.push('--skip-market-index')
  return args
}

program
  .command('publish')
  .description('Publish DSH plugins to npm using pnpm, then point latest and next at the released version')
  .option('--plugin [plugin]', 'publish one plugin, or prompt for plugins')
  .option('--all', 'publish every plugin without prompting (for CI and non-interactive runs)')
  .option('--skip-existing', 'skip plugin versions already published to npm without moving dist-tags (for CI retries)')
  .option('--skip-market-index', 'do not regenerate the plugin market index after publishing')
  .action(async (options: OptionValues) => {
    await runPublish(publishArgs(options))
  })
