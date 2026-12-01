/**
 * 把 `minimumReleaseAgeExclude` 里**同一个包的多个版本**合并成一行。
 *
 * ## 为什么必须合并
 *
 * pnpm 解析这个列表是 **First-Match-Wins**：逐条比对包名，第一条匹配即停止。
 * 于是同一包写成两行时：
 *
 * ```yaml
 * minimumReleaseAgeExclude:
 *   - dshmarket@1.84.0     # 先匹配到包名，版本不符 → 短路
 *   - dshmarket@1.84.1     # 这条永远不生效
 * ```
 *
 * `dshmarket@1.84.1` 因此不被豁免，lockfile 校验报
 * `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`，整个 `dsh plugin remove/add` 失败。
 *
 * 2026-11-25 真机实测：正是这个短路让升级在 `remove` 阶段中断，插件被移出 profile
 * 而装不回来，fnOS 的全部界面入口消失。
 *
 * ## 为什么由我们合并，而不是 pnpm 自己
 *
 * pnpm 较新版本确实会在写入时合并（`mergePackageVersionSpecs`），但设备上是
 * pnpm 11.7.0——它的写入路径**逐条追加**，留下多行。等到那个版本才有修复并不现实，
 * 而这个缺陷会让升级直接失败，所以这里按 pnpm 自己的目标格式做一次规范化。
 *
 * **只做格式，不做判断**：不判断哪个版本在冷静期内、也不增减条目，只把已有的
 * 同包多版本按 semver 排序后用 `' || '` 连成一行——与 pnpm 新版本写出的形状一致。
 *
 * @module fnos-gateway/install-callback-helper/release-age-merge
 */

import { readFile, writeFile } from 'node:fs/promises'

/** 段头。 */
const SECTION = 'minimumReleaseAgeExclude:'

/**
 * 把一条条目写成 YAML 列表项，按需加引号。
 *
 * YAML 的 `@` 是**保留指示符**，裸标量不能以它开头——`- @scope/pkg@1.2.3` 不是
 * 合法 YAML，必须写成 `- '@scope/pkg@1.2.3'`。pnpm 自己用 YAML 序列化器写，
 * 天然加引号；这里是手工拼字符串，所以得自己判断。
 *
 * 只包单引号：包名与版本号里都不会出现 `'`，不需要转义处理。
 *
 * @param indent - 该行的缩进。
 * @param entry - 条目正文（`pkg` 或 `pkg@1.2.3` 或 `pkg@1.0.0 || 1.0.1`）。
 * @returns 完整的 YAML 列表行。
 */
function yamlListItem(indent: string, entry: string): string {
  return entry.startsWith('@') ? `${indent}- '${entry}'` : `${indent}- ${entry}`
}

/**
 * 解析一条条目为「包名 + 版本列表」。
 *
 * 形如 `@scope/pkg@1.2.3`、`pkg@1.2.3 || 1.2.4`、裸包名（无版本）。
 * @param raw - 原始条目文本（已去掉列表符号）。
 * @returns 包名与版本数组；无版本时数组为空。
 */
function parseEntry(raw: string): { readonly name: string, readonly versions: readonly string[] } {
  const value = raw.trim().replace(/^['"]|['"]$/gu, '')
  /* 最后一个 @ 才是分隔符：scope 包名自带一个 @。 */
  const at = value.lastIndexOf('@')
  if (at <= 0) return { name: value, versions: [] }
  const name = value.slice(0, at)
  const versions = value.slice(at + 1).split('||').map(part => part.trim()).filter(part => part.length > 0)
  return { name, versions }
}

/**
 * 按 semver 排序版本号。
 *
 * 用逐段数值比较而不是字典序：`1.9.0` 必须排在 `1.10.0` 之前，字典序会反过来。
 * 预发布段（`-rc.2`）按字符串比较即可——同包的多版本里预发布顺序不影响豁免语义。
 * @param left - 版本号。
 * @param right - 版本号。
 * @returns 排序结果。
 */
function compareVersion(left: string, right: string): number {
  const split = (value: string): { core: number[], pre: string } => {
    const dash = value.indexOf('-')
    const core = dash < 0 ? value : value.slice(0, dash)
    const pre = dash < 0 ? '' : value.slice(dash + 1)
    return { core: core.split('.').map(part => Number.parseInt(part, 10) || 0), pre }
  }
  const a = split(left)
  const b = split(right)
  for (let i = 0; i < Math.max(a.core.length, b.core.length); i += 1) {
    const diff = (a.core[i] ?? 0) - (b.core[i] ?? 0)
    if (diff !== 0) return diff
  }
  return a.pre === b.pre ? 0 : a.pre < b.pre ? -1 : 1
}

/**
 * 合并工作区文件里的同包多版本条目。
 * @param workspaceFile - `pnpm-workspace.yaml` 的绝对路径。
 * @returns 是否发生了改动。
 */
export async function mergeReleaseAgeExclusions(workspaceFile: string): Promise<boolean> {
  let text: string
  try {
    text = await readFile(workspaceFile, 'utf8')
  } catch {
    return false
  }

  const lines = text.split('\n')
  const start = lines.findIndex(line => line.trimEnd() === SECTION)
  if (start < 0) return false

  /* 段结束于下一个列零的非注释行。 */
  let end = start + 1
  for (; end < lines.length; end += 1) {
    const line = lines[end] ?? ''
    if (/^[^\s#-]/u.test(line)) break
  }

  /* 收集段内的条目行与其缩进。 */
  const entryIndexes: number[] = []
  const byName = new Map<string, { versions: Set<string>, indent: string, bareNames: Set<string> }>()
  for (let i = start + 1; i < end; i += 1) {
    const matched = /^(\s+)-\s*(.+?)\s*$/u.exec(lines[i] ?? '')
    if (matched === null) continue
    entryIndexes.push(i)
    const parsed = parseEntry(matched[2] ?? '')
    const existing = byName.get(parsed.name)
    const indent = matched[1] ?? '  '
    if (existing === undefined) {
      byName.set(parsed.name, {
        versions: new Set(parsed.versions),
        indent,
        bareNames: new Set(parsed.versions.length === 0 ? [parsed.name] : []),
      })
    } else {
      for (const version of parsed.versions) existing.versions.add(version)
      if (parsed.versions.length === 0) existing.bareNames.add(parsed.name)
    }
  }

  if (entryIndexes.length === 0) return false

  /*
    重建段内容。同一个包只出一行：

    - 有版本：`name@v1 || v2 || v3`（排序后连接）；
    - 无版本（裸包名）：保留裸包名——它的语义是「整包豁免」，不该被版本列表替代。

    包名首现顺序保持不变，避免每次安装都把文件搅动一遍。
  */
  const order = [...byName.keys()]
  const rebuilt: string[] = []
  for (const name of order) {
    const info = byName.get(name)
    if (info === undefined) continue
    if (info.bareNames.has(name) || info.versions.size === 0) {
      rebuilt.push(yamlListItem(info.indent, name))
      continue
    }
    const versions = [...info.versions].sort(compareVersion)
    /* 单版本也写成 `name@version`：与 pnpm 自己写出来的形状一致。 */
    rebuilt.push(yamlListItem(info.indent, `${name}@${versions.join(' || ')}`))
  }

  const next = [...lines.slice(0, start + 1), ...rebuilt, ...lines.slice(end)]
  let nextText = next.join('\n')
  /*
    段落在文件末尾时 `lines.slice(end)` 是空数组，`split('\n')` 留下的尾部空元素
    会一起消失——重写后文件就不以换行结尾了。按原文件的收尾习惯补齐，否则
    「无实际改动」也会被判成有改动，每次安装都白写一次文件。
  */
  if (text.endsWith('\n') && !nextText.endsWith('\n')) nextText += '\n'
  if (nextText === text) return false
  await writeFile(workspaceFile, nextText, 'utf8')
  return true
}