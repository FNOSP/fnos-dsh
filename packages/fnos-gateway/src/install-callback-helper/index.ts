#!/usr/bin/env node

import { Command, CommanderError } from 'commander'
import {
  bundledPluginVersion,
  danglingBundledOwnPlugins,
  findPackageDirectory,
  installSkillIfAbsent,
  packageField,
  persistPnpmStoreDir,
  profileDependencyVersion,
  profileStoreDir,
  publishedPluginVersions,
  orphanOwnPlugins,
  publishedPlugins,
  removeLegacyPnpmStoreConfig,
  removeProfileBuildArtifacts,
} from './common.ts'
import { patchDshAttachmentLocal } from './attachment-patch.ts'
import { satisfiesPnpmVersion } from './pnpm-version.ts'
import { formatTrustedHostIssues, validateTrustedHosts } from './trusted-hosts.ts'
import { migrateCwdPromptVariable } from './cwd-migration.ts'
import { createLogger, InstallHelperError } from './logger.ts'
import { assertNodeFloor } from './node-version.ts'
import { normalizeNpmRegistry } from './npm-registry.ts'
import { prepareNodePty } from './node-pty.ts'

const logger = createLogger('install-callback-helper')

export function createProgram(): Command {
  const program = new Command()
    .name('install-callback-helper')
    .description('Run DeepSeek Harness install callback helper operations')
    .exitOverride()
    .configureOutput({
      writeErr: message => logger.error(message.trimEnd()),
    })

  program
    .command('remove-legacy-pnpm-store-config')
    .description('Remove the legacy pnpm store-dir entry from an npm config file')
    .argument('<config-path>')
    .action(removeLegacyPnpmStoreConfig)

  program
    .command('persist-pnpm-store-dir')
    .description('Persist the pnpm store path and remove the legacy npm config entry')
    .argument('<config-path>')
    .argument('<store-path>')
    .argument('<store-file>')
    .action(persistPnpmStoreDir)

  program
    .command('package-version')
    .description('Read a package.json version')
    .argument('<package-path>')
    .action(path => packageField(path, 'version'))

  /*
    pnpm 是否满足安装要求。

    用 `semver` 而不是字符串相等或 `sort -V`：`engines` 表达的是**范围**语义
    （`>=11.16.0`），而手写比较在预发布版本（`11.16.0-rc.1`）、前导零、
    多段位长度不齐时都会判错。`semver` 是 pnpm/npm 自己用的同一套实现。

    退出码即结论：0 满足、1 不满足；版本字符串无法解析时按不满足处理——
    宁可多装一次已知版本，也不要放行一个来路不明的版本。
  */
  program
    .command('version-satisfies')
    .description('Exit 0 when a version satisfies a semver range')
    .argument('<version>')
    .argument('<range>')
    .action((version: string, range: string) => {
      process.exitCode = satisfiesPnpmVersion(version, range) ? 0 : 1
    })

  program
    .command('find-package')
    .description('Find a package directory inside an application-private dependency tree')
    .argument('<root>')
    .argument('<package-name>')
    .action(async (root, packageName) => {
      const directory = await findPackageDirectory(root, packageName)
      if (directory !== undefined) process.stdout.write(directory)
    })

  program
    .command('normalize-npm-registry')
    .description('Replace a retired npm registry with the official source (FNOS-055)')
    .argument('<registry>')
    .action((registry: string) => {
      process.stdout.write(normalizeNpmRegistry(registry))
    })

  program
    .command('merge-release-age-exclusions')
    .description('Merge same-package minimumReleaseAgeExclude entries into one `name@v1 || v2` line')
    .argument('<workspace-file>')
    .action(async (workspaceFile: string) => {
      /* 只做格式规范化，不判断冷静期——那是 pnpm 的事。 */
      const { mergeReleaseAgeExclusions } = await import('./release-age-merge.ts')
      const changed = await mergeReleaseAgeExclusions(workspaceFile)
      process.stdout.write(changed ? 'merged' : 'unchanged')
    })

  program
    .command('validate-trusted-hosts')
    .description('Validate the wizard trusted-host entries; print each problem to stderr and exit 1 when invalid')
    .argument('<raw>')
    .action((raw: string) => {
      const result = validateTrustedHosts(raw)
      if (result.ok) return
      // 逐条写 stderr：安装回调与启动脚本都把它原样记进应用日志，
      // 这样以后任何「说不清为什么起不来」的值都能在日志里看到具体原因。
      for (const issue of result.issues) process.stderr.write(`trusted-hosts: ${formatTrustedHostIssues([issue])}\n`)
      process.exitCode = 1
    })

  program
    .command('install-skill')
    .description('Install a bundled skill into the user agents directory; skip when it already exists')
    .argument('<source-directory>')
    .argument('<target-directory>')
    .action(async (sourceDirectory: string, targetDirectory: string) => {
      // 输出 installed / skipped，交给 shell 决定提示文案。
      process.stdout.write(await installSkillIfAbsent(sourceDirectory, targetDirectory))
    })

  program
    .command('profile-dependency-version')
    .description('Read a dependency version from a profile package manifest')
    .argument('<manifest-path>')
    .argument('<package-name>')
    .action(profileDependencyVersion)

  program
    .command('profile-store-dir')
    .description('Read the pnpm store directory from profile metadata')
    .argument('<metadata-path>')
    .action(profileStoreDir)

  program
    .command('remove-profile-build-artifacts')
    .description('Remove rebuildable profile artifacts (pnpm-lock.yaml and node_modules) for the dependency rebuild')
    .argument('<lockfile-path>')
    .argument('<modules-path>')
    .action(removeProfileBuildArtifacts)

  program
    .command('published-plugins')
    .description('Print published plugins as tab-separated name and version rows')
    .argument('<manifest-path>')
    .action(publishedPlugins)

  program
    .command('orphan-own-plugins')
    .description('Print own plugins (@tnnevol/*) that the profile still depends on but the manifest no longer publishes')
    .argument('<profile-package-json-path>')
    .argument('<manifest-path>')
    .action(orphanOwnPlugins)

  program
    .command('dangling-bundled-own-plugins')
    .description('Print own plugins (@tnnevol/*) the profile pins to a bundled archive this release does not ship')
    .argument('<profile-package-json-path>')
    .argument('<manifest-path>')
    .action(danglingBundledOwnPlugins)

  program
    .command('bundled-plugin-version')
    .description('Read a bundled plugin version from the plugin manifest')
    .argument('<manifest-path>')
    .argument('<package-name>')
    .action(bundledPluginVersion)

  program
    .command('prepare-node-pty')
    .description('Prepare node-pty lifecycle scripts and native files')
    .action(prepareNodePty)

  program
    .command('check-node')
    .description('Fail the install when the system Node runtime is below the DSH floor (FNOS-046)')
    .argument('<required-version>', 'minimum Node version, e.g. 24.9.0')
    .action((required: string) => assertNodeFloor(required))

  program
    .command('patch-attachment-local')
    .description('Apply the fnOS attachment-local persistence patch')
    .action(patchDshAttachmentLocal)

  program
    .command('migrate-cwd-prompt-variable')
    .description('Remove the removed cwd prompt variable from a DSH profile (FNOS-031)')
    .action(migrateCwdPromptVariable)

  return program
}

export async function main(argv: string[] = process.argv): Promise<void> {
  await createProgram().parseAsync(argv)
}

main().catch((error: unknown) => {
  if (error instanceof CommanderError) {
    process.exitCode = error.exitCode
    return
  }
  if (error instanceof InstallHelperError) {
    createLogger(error.scope).error(error.message)
    process.exitCode = 1
    return
  }
  logger.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
