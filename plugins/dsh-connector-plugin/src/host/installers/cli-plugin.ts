/**
 * 独立 CLI 连接器插件包的分发（decision-014）。
 *
 * CLI 连接器不再由本插件包装成 stdio MCP：每个 CLI 连接器是一个独立的 DSH
 * 插件包，自己的 Host 入口用官方 `ctx.cliAccounts` 注册 CLI 与账号，账号显示在
 * 对应包的插件页下。本插件只负责按市场条目通过官方 `pluginManager` 安装、启停与
 * 卸载这些包，不再保存或刷新 CLI 登录态，也不注册任何 CLI 账号。
 *
 * @module dsh-connector/installers/cli-plugin
 */
import type { InstalledArtifact, ResourceRef } from '../../shared/types.ts'

/** 市场来源声明的独立 CLI 连接器插件包。 */
export interface CliPluginEntry {
  /** npm 包名，同时也是 pluginManager 的 bundle 名。 */
  packageName: string
  /** 安装的具体版本；缺省时由 pluginManager 按 npm 最新版解析。 */
  version?: string
  /** 包内 CLI 程序名，仅用于展示。 */
  program?: string
}

/** 一条安装脚本或插件变更失败的诊断。 */
export interface CliPluginChangeError {
  readonly code: string
  readonly diagnostic?: string
  readonly pendingBuilds?: readonly string[]
}

/** `pluginManager` 的变更结果（官方 ChangeResult 的结构子集）。 */
export interface CliPluginChange {
  readonly changed: boolean
  readonly application: 'applied' | 'restart-required' | 'overridden' | 'failed' | 'cancelled'
  readonly stage?: string
  readonly target?: string
  readonly version?: string
  readonly error?: CliPluginChangeError
  readonly pendingBuilds?: readonly string[]
}

/** `pluginManager.listBundles` 返回的 bundle 视图（结构子集）。 */
export interface CliPluginBundleView {
  readonly name: string
  readonly installed: boolean
  readonly enabled: boolean
  readonly version?: string
  readonly error?: CliPluginChangeError
}

/** 官方 pluginManager 中与 CLI 连接器插件包分发相关的结构面。 */
export interface CliPluginManagerFace {
  installBundle?(spec: string, options?: { enabled?: boolean }): Promise<CliPluginChange>
  setBundleEnabled?(name: string, enabled: boolean): Promise<CliPluginChange>
  removeBundle?(name: string): Promise<CliPluginChange>
  listBundles?(options?: { names?: readonly string[] }): Promise<readonly CliPluginBundleView[]>
}

/** 判断安装记录是否是独立 CLI 连接器插件包。 */
export function isCliPluginArtifact(artifact: { extra?: Record<string, string | number | boolean> }): boolean {
  return artifact.extra?.cliPlugin === true
}

/** 安装记录声明的 packageName。 */
export function cliPluginPackageName(artifact: InstalledArtifact): string | undefined {
  const value = artifact.extra?.packageName
  return typeof value === 'string' && value !== '' ? value : undefined
}

function describeChangeError(error: CliPluginChangeError | undefined): string {
  if (error === undefined) return '未知错误'
  return error.diagnostic !== undefined && error.diagnostic !== '' ? `${error.code}：${error.diagnostic}` : error.code
}

/** 通过官方 pluginManager 安装/启停/卸载独立 CLI 连接器插件包。 */
export class CliPluginInstaller {
  private manager: CliPluginManagerFace | undefined

  /** 绑定 DSH 插件管理器。 */
  attach(manager: CliPluginManagerFace | undefined): void {
    this.manager = manager
  }

  private require(): CliPluginManagerFace {
    if (this.manager === undefined) throw new Error('DSH 插件管理器不可用，无法管理 CLI 连接器插件包')
    return this.manager
  }

  private assertSettled(result: CliPluginChange, action: string): void {
    if (result.application === 'failed') throw new Error(`${action}失败：${describeChangeError(result.error)}`)
    if (result.application === 'cancelled') throw new Error(`${action}已取消`)
  }

  /**
   * 安装并启用 CLI 连接器插件包。
   *
   * @param ref - 市场条目引用。
   * @param entry - 包名、可选的具体版本与 CLI 程序名。
   * @returns 待写入已安装索引的产物记录；账号授权与状态由插件页（cliAccounts）负责。
   */
  async install(ref: ResourceRef, entry: CliPluginEntry): Promise<InstalledArtifact> {
    const manager = this.require()
    if (typeof manager.installBundle !== 'function') throw new Error('当前 DSH 插件管理器不支持安装插件包')
    const spec = entry.version !== undefined && entry.version !== '' ? `${entry.packageName}@${entry.version}` : entry.packageName
    const result = await manager.installBundle(spec, { enabled: true })
    this.assertSettled(result, `安装 ${entry.packageName}`)
    const version = result.version ?? entry.version
    return {
      ref,
      kind: 'mcp',
      name: entry.program !== undefined && entry.program !== '' ? entry.program : entry.packageName,
      installedAt: Date.now(),
      sourceId: ref.sourceId,
      ...(version !== undefined && version !== '' ? { version } : {}),
      extra: {
        cliPlugin: true,
        packageName: entry.packageName,
        ...(entry.program !== undefined && entry.program !== '' ? { cliProgram: entry.program } : {}),
        enabled: true,
        ...(result.application === 'restart-required' ? { restartRequired: true } : {}),
      },
    }
  }

  /** 启用或停用已安装的 CLI 连接器插件包。 */
  async setEnabled(artifact: InstalledArtifact, enabled: boolean): Promise<void> {
    const manager = this.require()
    if (typeof manager.setBundleEnabled !== 'function') throw new Error('当前 DSH 插件管理器不支持启停插件包')
    const packageName = cliPluginPackageName(artifact)
    if (packageName === undefined) throw new Error('安装记录缺少 CLI 连接器插件包名')
    const result = await manager.setBundleEnabled(packageName, enabled)
    this.assertSettled(result, `${enabled ? '启用' : '停用'} ${packageName}`)
  }

  /** 卸载 CLI 连接器插件包（同时撤销其 cliAccounts 注册）。 */
  async uninstall(artifact: InstalledArtifact): Promise<void> {
    const manager = this.require()
    if (typeof manager.removeBundle !== 'function') throw new Error('当前 DSH 插件管理器不支持卸载插件包')
    const packageName = cliPluginPackageName(artifact)
    if (packageName === undefined) throw new Error('安装记录缺少 CLI 连接器插件包名')
    const result = await manager.removeBundle(packageName)
    // 已不在 profile 中时视为已卸载，便于清理过期记录。
    if (result.application === 'failed' && result.error?.code !== 'unknown-plugin') {
      throw new Error(`卸载 ${packageName} 失败：${describeChangeError(result.error)}`)
    }
  }

  /** 读取 CLI 连接器插件包在 profile 中的安装/启用状态（安装记录缺失时用于对账）。 */
  async bundleState(packageName: string): Promise<CliPluginBundleView | undefined> {
    const manager = this.require()
    if (typeof manager.listBundles !== 'function') return undefined
    const bundles = await manager.listBundles({ names: [packageName] })
    return bundles.find(bundle => bundle.name === packageName)
  }
}
