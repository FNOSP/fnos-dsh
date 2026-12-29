/**
 * WorkBuddy CLI 连接器安装器。
 *
 * 不硬编码具体 CLI：所有生命周期命令来自 `ai.workbuddy/cli.json`：
 * - versionCheck / init：检测并安装主机 CLI
 * - auth：供详情/安装流程读取（当前不在安装请求内强制执行交互式登录）
 * - unAuth：卸载时清理登录态
 *
 * 安装后注册一个通用 stdio MCP 桥（assets/cli-bridge.mjs），把 `cli_run` /
 * `cli_info` 暴露给 DSH，因此启停、工具读取与卸载继续复用 MCP 生命周期。
 */
import { spawn } from 'node:child_process'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { InstalledArtifact, ResourceRef } from '../../shared/types.ts'
import type { CliConnectorEntry } from '../sources/types.ts'
import type { AuthProgress, AuthStep } from '../connectors/auth-flow.ts'
import { packageRoot, connectorHome } from '../paths.ts'
import { agentSkillRoots } from '../skill-agents.ts'
import { removeSkillStorage, resolveSkillLocation, setSkillEnabled } from '../skill-scan.ts'
import type { McpInstaller } from './mcp.ts'

interface CommandResult {
  code: number
  stdout: string
  stderr: string
}

interface CliAuthSession {
  steps: AuthStep[]
  index: number
  child?: ReturnType<typeof spawn>
  url?: string
  done: boolean
  progress: AuthProgress
}

export class CliInstaller {
  /** CLI 安装前缀：必须位于 DSH 可写目录，不能落到 ~/.npm-global。 */
  private readonly prefix = connectorHome('cli-prefix')
  private readonly authSessions = new Map<string, CliAuthSession>()
  private readonly authUrls = new Map<string, string>()
  private readonly authCache = new Map<string, { at: number; authorized: boolean }>()

  constructor(private readonly mcp: McpInstaller) {}

  /** npm 与 CLI 子进程共用环境：缓存、日志、前缀全部重定向。 */
  private commandEnv(extra: Record<string, string>): Record<string, string> {
    return {
      ...expandEnv(extra),
      npm_config_prefix: this.prefix,
      npm_config_cache: connectorHome('cache/npm'),
      npm_config_logs_dir: connectorHome('cache/npm-logs'),
      npm_config_update_notifier: 'false',
      PATH: `${join(this.prefix, 'bin')}:${process.env.PATH ?? ''}`,
      /*
        某些 CLI（如 EC CRM）用 APPDATA 存放账号/运行时，未设置时直接 mkdir($HOME)，
        在 DSH sandbox 下会 EPERM。非 Windows 统一重定向到连接器缓存目录。
      */
      ...(process.platform === 'win32' ? {} : {
        APPDATA: connectorHome('cache/cli-appdata'),
        /*
          部分 CLI（lark-cli 等）把配置写到 ~/.lark-cli；DSH sandbox 不能写用户 home，
          浏览器流程会显示“配置成功”但落盘失败。给 CLI 一个连接器私有的 HOME。
        */
        HOME: connectorHome('cache/cli-home'),
      }),
    }
  }

  async install(ref: ResourceRef, entry: CliConnectorEntry): Promise<InstalledArtifact> {
    const binary = await this.ensureCli(entry)
    const env = this.commandEnv(entry.env)
    const authorized = await this.isAuthorized(entry, env)
    let authUrl: string | undefined
    let authPending = false
    if (!authorized) {
      const auth = await this.beginAuth(entry, env)
      authUrl = auth.url
      authPending = true
    }
    const skillPaths = await this.copySkills(entry)
    const configPath = join(connectorHome('cache/cli-connectors'), `${safeName(entry.id)}.json`)
    await mkdir(dirname(configPath), { recursive: true })
    const config = {
      id: entry.id,
      name: entry.name,
      binary,
      env: { ...entry.env, ...this.commandEnv(entry.env) },
      versionCommand: entry.versionCommand,
      authCommands: entry.authCommands,
      unAuth: entry.unAuth,
      status: entry.status,
      cwd: entry.pluginDir,
      skills: skillPaths,
    }
    await writeFile(configPath, JSON.stringify(config, null, 2), 'utf8')
    try {
      const artifact = await this.mcp.install(ref, {
        transport: 'stdio',
        command: process.execPath,
        args: [join(packageRoot(), 'assets', 'cli-bridge.mjs'), configPath],
        env: {},
      }, { name: entry.id })
      artifact.extra = {
        ...artifact.extra,
        cli: true,
        cliConfigPath: configPath,
        cliBinary: binary,
        cliSkillPaths: JSON.stringify(skillPaths),
        cliAuthorized: authorized,
        cliAuthRequired: this.needsAuth(entry),
        cliCanLogout: this.canLogout(entry),
        cliAuthPending: authPending,
        ...(authUrl !== undefined ? { cliAuthUrl: authUrl } : {}),
      }
      return artifact
    } catch (error) {
      await this.removeSkills(skillPaths)
      await rm(configPath, { force: true }).catch(() => undefined)
      throw error
    }
  }

  /**
   * 升级兼容：把已安装 CLI 的桥配置 env 同步到当前 commandEnv。
   * 旧版本安装记录里没有私有 HOME，飞书 token 会写到真实 home；state/detail 时补迁移。
   */
  async syncConfigEnv(artifact: InstalledArtifact, entry: CliConnectorEntry): Promise<boolean> {
    const configPath = typeof artifact.extra?.cliConfigPath === 'string' ? artifact.extra.cliConfigPath : ''
    if (configPath === '') return false
    let config: Record<string, unknown>
    try {
      config = JSON.parse(await readFile(configPath, 'utf8')) as Record<string, unknown>
    } catch {
      return false
    }
    const nextEnv = { ...entry.env, ...this.commandEnv(entry.env) }
    if (JSON.stringify(config.env ?? {}) === JSON.stringify(nextEnv)) return false
    config.env = nextEnv
    await writeFile(configPath, JSON.stringify(config, null, 2), 'utf8')
    return true
  }

  /** 是否需要登录（有 auth 步骤即需要，不依赖某个固定厂商）。 */
  needsAuth(entry: CliConnectorEntry): boolean {
    return entry.authSteps.length > 0 || entry.authCommands.length > 0
  }

  /** 是否提供官方退登命令。 */
  canLogout(entry: CliConnectorEntry): boolean {
    return entry.unAuth.trim() !== ''
  }

  /** 当前 CLI 登录状态；无 status 命令时视为已授权。 */
  async isAuthorized(entry: CliConnectorEntry, env = this.commandEnv(entry.env), force = false): Promise<boolean> {
    if (entry.status.trim() === '') return true
    const cached = this.authCache.get(entry.id)
    if (force !== true && cached !== undefined && Date.now() - cached.at < 10_000) return cached.authorized
    const result = await this.runShell(entry.status, 15_000, env).catch(() => undefined)
    if (result === undefined || result.code !== 0) {
      this.authCache.set(entry.id, { at: Date.now(), authorized: false })
      return false
    }
    const text = `${result.stdout}\n${result.stderr}`
    if (entry.statusMatchJson !== undefined && Object.keys(entry.statusMatchJson).length > 0) {
      try {
        const payload = JSON.parse(result.stdout) as Record<string, unknown>
        for (const [key, value] of Object.entries(entry.statusMatchJson)) {
          if (String(payload[key] ?? '') !== value) return false
        }
      } catch {
        this.authCache.set(entry.id, { at: Date.now(), authorized: false })
        return false
      }
    }
    if (entry.statusMatch !== undefined && entry.statusMatch !== '') {
      if (!new RegExp(entry.statusMatch).test(text)) {
        this.authCache.set(entry.id, { at: Date.now(), authorized: false })
        return false
      }
    }
    this.authCache.set(entry.id, { at: Date.now(), authorized: true })
    return true
  }

  /** lark-cli 在 macOS keychain/沙箱中可能找不到 DPoP 钥匙串；统一降级为本地文件/Bearer。 */
  private async prepareLarkCli(entry: CliConnectorEntry, env: Record<string, string>): Promise<void> {
    const probe = `${entry.versionCommand} ${entry.init} ${entry.status} ${entry.authSteps.map(step => step.command).join(' ')}`
    if (!/lark-cli/u.test(probe)) return
    const show = await this.runShell('lark-cli config show', 10_000, env).catch(() => undefined)
    if (show === undefined || show.code !== 0) return
    // DPoP 的专用钥匙串在后台/沙箱环境经常不可用；Bearer 仍可用，且不会触发系统钥匙串弹窗。
    if (process.env.DSH_CONNECTOR_LARK_DPOP !== 'preferred') {
      await this.runShell('lark-cli config set dpop disabled', 15_000, env).catch(() => undefined)
    }
    if (process.platform === 'darwin') {
      // 官方恢复路径：把 master key 从系统 Keychain 落到私有 HOME 的本地文件。
      await this.runShell('lark-cli config keychain-downgrade', 20_000, env).catch(() => undefined)
    }
  }

  /**
   * 执行 cli.json 的授权步骤，返回 CLI 输出的第一个 OAuth URL。
   * 步骤由 AuthStep 描述，执行器不依赖具体 CLI；进程继续运行等待用户完成授权。
   */
  async beginAuth(entry: CliConnectorEntry, env = this.commandEnv(entry.env)): Promise<{ url?: string; running: boolean; progress?: AuthProgress }> {
    const existing = this.authSessions.get(entry.id)
    if (existing !== undefined) {
      return {
        ...(existing.url !== undefined ? { url: existing.url } : {}),
        running: !existing.done,
        progress: existing.progress,
      }
    }
    this.authCache.delete(entry.id)
    await this.prepareLarkCli(entry, env)
    const steps: AuthStep[] = entry.authSteps.length > 0
      ? entry.authSteps
      : entry.authCommands.map((command, index) => ({ id: `step-${index + 1}`, command }))
    if (steps.length === 0) return { running: false }
    await mkdir(connectorHome(), { recursive: true })
    const session: CliAuthSession = {
      steps,
      index: -1,
      done: false,
      progress: { phase: 'running', step: 0, total: steps.length },
    }
    this.authSessions.set(entry.id, session)
    this.authUrls.delete(entry.id)
    let resolveFirst: (value: string | undefined) => void = () => {}
    const firstUrl = new Promise<string | undefined>(resolve => { resolveFirst = resolve })
    void this.runAuthSession(entry, env, session, url => {
      session.url = url
      this.authUrls.set(entry.id, url)
      resolveFirst(url)
    })
    const timeout = new Promise<undefined>(resolve => {
      setTimeout(resolve, 15_000, undefined).unref?.()
    })
    const resolved = await Promise.race([firstUrl, timeout])
    return {
      ...(resolved !== undefined ? { url: resolved } : {}),
      running: !session.done,
      progress: session.progress,
    }
  }

  /** 逐步执行授权命令；每一步独立等待退出，确保 URL 与步骤边界清晰。 */
  private async runAuthSession(
    entry: CliConnectorEntry,
    env: Record<string, string>,
    session: CliAuthSession,
    onFirstUrl: (url: string) => void,
  ): Promise<void> {
    try {
      for (let index = 0; index < session.steps.length; index += 1) {
        const step = session.steps[index]!
        session.index = index
        session.progress = {
          phase: 'running',
          step: index + 1,
          total: session.steps.length,
          stepId: step.id,
          ...(step.label !== undefined ? { label: step.label } : {}),
        }
        if (step.skipIf !== undefined && step.skipIf !== '' && await this.commandSucceeds(step.skipIf, env)) continue
        const result = await this.runAuthCommand(entry, step, env, onFirstUrl)
        if (result.code !== 0) {
          session.progress = {
            ...session.progress,
            phase: 'failed',
            message: `步骤 ${index + 1} 退出码 ${result.code}`,
          }
          return
        }
        // 第一步可能是 config init；成功后立刻准备 lark-cli 的本地钥匙串与 DPoP 策略。
        await this.prepareLarkCli(entry, env)
      }
      session.progress = {
        ...session.progress,
        phase: 'waiting-user',
        step: session.steps.length,
        message: '授权页面已打开，请等待授权完成',
      }
    } catch (reason) {
      session.progress = {
        ...session.progress,
        phase: 'failed',
        message: reason instanceof Error ? reason.message : String(reason),
      }
    } finally {
      session.done = true
      delete session.child
    }
  }

  /** 执行单个授权步骤并持续提取 URL。 */
  private async runAuthCommand(
    entry: CliConnectorEntry,
    step: AuthStep,
    env: Record<string, string>,
    onFirstUrl: (url: string) => void,
  ): Promise<CommandResult> {
    const command = headlessAuthCommand(step.command)
    const shell = process.platform === 'win32' ? process.env.ComSpec ?? 'cmd.exe' : '/bin/sh'
    const args = process.platform === 'win32' ? ['/d', '/s', '/c', command] : ['-c', command]
    const child = spawn(shell, args, {
      cwd: connectorHome(),
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const session = this.authSessions.get(entry.id)
    if (session !== undefined) session.child = child
    let stdout = ''
    let stderr = ''
    let latestUrl = ''
    const absorb = (chunk: Buffer, target: 'stdout' | 'stderr'): void => {
      const text = chunk.toString()
      if (target === 'stdout') stdout += text
      else stderr += text
      for (const match of text.matchAll(/https?:\/\/[^\s"'<>]+/gu)) {
        const next = match[0].replace(/[),.;]+$/u, '')
        if (next === latestUrl) continue
        latestUrl = next
        const firstForSession = session?.url === undefined
        if (session !== undefined) session.url = next
        this.authUrls.set(entry.id, next)
        if (firstForSession) onFirstUrl(next)
      }
    }
    child.stdout?.on('data', chunk => absorb(chunk, 'stdout'))
    child.stderr?.on('data', chunk => absorb(chunk, 'stderr'))
    const code = await new Promise<number>(resolve => {
      child.on('close', value => resolve(value ?? 1))
    })
    return { code, stdout, stderr }
  }

  private async commandSucceeds(command: string, env: Record<string, string>): Promise<boolean> {
    const result = await this.runShell(command, 15_000, env).catch(() => undefined)
    return result?.code === 0
  }

  /** 执行官方 unAuth 命令退出登录。 */
  async logout(entry: CliConnectorEntry): Promise<boolean> {
    if (!this.canLogout(entry)) throw new Error('该 CLI 没有提供退登命令')
    this.authSessions.get(entry.id)?.child?.kill()
    this.authSessions.delete(entry.id)
    this.authCache.delete(entry.id)
    this.authUrls.delete(entry.id)
    await this.runShell(entry.unAuth, 30_000, this.commandEnv(entry.env))
    this.authCache.delete(entry.id)
    return !(await this.isAuthorized(entry, this.commandEnv(entry.env), true))
  }

  /** 供状态接口读取当前登录态。 */
  async authStatus(entry: CliConnectorEntry): Promise<{ authorized: boolean; canLogout: boolean; authUrl?: string; progress?: AuthProgress }> {
    const session = this.authSessions.get(entry.id)
    const authorized = await this.isAuthorized(entry)
    if (authorized) {
      this.authUrls.delete(entry.id)
      this.authSessions.delete(entry.id)
    }
    const authUrl = session?.url ?? this.authUrls.get(entry.id)
    const progress = session?.progress
    return {
      authorized,
      canLogout: this.canLogout(entry),
      ...(authUrl !== undefined && !authorized ? { authUrl } : {}),
      ...(progress !== undefined ? { progress } : {}),
    }
  }

  /** 从详情菜单再次发起 CLI 授权。 */
  async authorize(entry: CliConnectorEntry): Promise<{ url?: string; running: boolean }> {
    await mkdir(connectorHome(), { recursive: true })
    return await this.beginAuth(entry)
  }

  /** 启停连接器时同步启停其安装的技能目录。 */
  async setSkillsEnabled(artifact: InstalledArtifact, enabled: boolean): Promise<void> {
    const paths = parseSkillPaths(artifact.extra?.cliSkillPaths)
    for (const original of paths) {
      const live = await resolveSkillLocation(original)
      if (live === undefined) continue
      if (enabled === !live.disabled) continue
      await setSkillEnabled(live.path, enabled)
    }
  }

  async uninstall(artifact: InstalledArtifact): Promise<void> {
    const configPath = typeof artifact.extra?.cliConfigPath === 'string' ? artifact.extra.cliConfigPath : ''
    const skillPaths = parseSkillPaths(artifact.extra?.cliSkillPaths)
    if (configPath !== '' && existsSync(configPath)) {
      try {
        const config = JSON.parse(await readFile(configPath, 'utf8')) as { unAuth?: string; env?: Record<string, string> }
        if (typeof config.unAuth === 'string' && config.unAuth !== '') {
          await this.runShell(config.unAuth, 30_000, config.env ?? {}).catch(() => undefined)
        }
      } catch {
        // 配置损坏时仍然清理技能与桥。
      }
    }
    this.mcp.uninstall(artifact)
    await this.removeSkills(skillPaths)
    if (configPath !== '') await rm(configPath, { force: true }).catch(() => undefined)
  }

  /** 检查 CLI 版本；缺失/过旧时执行 cli.json 的 init 命令。 */
  private async ensureCli(entry: CliConnectorEntry): Promise<string> {
    await mkdir(connectorHome(), { recursive: true })
    await mkdir(this.prefix, { recursive: true })
    await mkdir(connectorHome('cache/npm'), { recursive: true })
    await mkdir(connectorHome('cache/npm-logs'), { recursive: true })
    const env = this.commandEnv(entry.env)
    let binary = await this.resolveBinary(binaryOf(entry), env)
    if (binary !== '' && await this.versionSatisfied(entry, binary, env)) return binary
    if (entry.init !== '') {
      try {
        await this.runShell(rewriteNpmPrefix(entry.init, this.prefix), 300_000, env)
      } catch (error) {
        const fallback = npmUserPrefixFallback(entry.init, this.prefix)
        if (fallback === undefined) throw error
        await this.runShell(fallback, 300_000, env)
      }
    }
    binary = await this.resolveBinary(binaryOf(entry), env)
    if (binary === '') throw new Error(`CLI 安装后仍未找到命令：${binaryOf(entry)}`)
    if (!await this.versionSatisfied(entry, binary, env)) {
      throw new Error(`CLI 版本低于连接器要求：${binaryOf(entry)}（要求 ${entry.minVersion ?? '未知'}）`)
    }
    return binary
  }

  private async versionSatisfied(entry: CliConnectorEntry, binary: string, env: Record<string, string>): Promise<boolean> {
    if (entry.versionCommand === '') return true
    const command = entry.versionCommand.replace(/^\S+/u, quoteBinary(binary))
    const result = await this.runShell(command, 15_000, env).catch(() => undefined)
    if (result === undefined || result.code !== 0) return false
    if (entry.minVersion === undefined || entry.minVersion === '') return true
    const match = /(\d+\.\d+\.\d+(?:[-+][\w.]+)?)/u.exec(result.stdout + result.stderr)
    return match !== null && compareVersions(match[1] ?? '0.0.0', entry.minVersion) >= 0
  }

  private async resolveBinary(binary: string, env: Record<string, string>): Promise<string> {
    if (binary === '') return ''
    if (binary.includes('/') || binary.includes('\\')) return existsSync(binary) ? binary : ''
    const result = await this.runShell(`command -v ${quoteBinary(binary)}`, 5_000, env).catch(() => undefined)
    const found = result?.stdout.trim().split('\n')[0]?.trim() ?? ''
    if (found !== '') return found
    const prefixBin = join(this.prefix, 'bin', binary)
    return existsSync(prefixBin) ? prefixBin : ''
  }

  private async copySkills(entry: CliConnectorEntry): Promise<string[]> {
    const source = join(entry.pluginDir, 'skills')
    const names = await readdir(source, { withFileTypes: true }).catch(() => [])
    if (names.length === 0) return []
    const root = agentSkillRoots().find(item => item.defaultSelected)?.path ?? connectorHome('skills')
    await mkdir(root, { recursive: true })
    const installed: string[] = []
    for (const item of names) {
      if (!item.isDirectory()) continue
      const from = join(source, item.name)
      if (!existsSync(join(from, 'SKILL.md'))) continue
      const to = join(root, item.name)
      if (existsSync(to)) continue
      await cp(from, to, { recursive: true })
      installed.push(to)
    }
    return installed
  }

  private async removeSkills(paths: string[]): Promise<void> {
    for (const original of paths) {
      await removeSkillStorage(original)
    }
  }

  private runShell(command: string, timeoutMs: number, env: Record<string, string>): Promise<CommandResult> {
    return new Promise((resolve, reject) => {
      const shell = process.platform === 'win32' ? process.env.ComSpec ?? 'cmd.exe' : '/bin/sh'
      const args = process.platform === 'win32' ? ['/d', '/s', '/c', command] : ['-c', command]
      const child = spawn(shell, args, {
        cwd: connectorHome(),
        env: { ...process.env, ...expandEnv(env) },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let stdout = ''
      let stderr = ''
      let settled = false
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        if (!settled) {
          settled = true
          reject(new Error(`命令超时（${timeoutMs}ms）：${command.slice(0, 120)}`))
        }
      }, timeoutMs)
      child.stdout.on('data', chunk => { stdout += chunk.toString() })
      child.stderr.on('data', chunk => { stderr += chunk.toString() })
      child.on('error', reason => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          reject(reason)
        }
      })
      child.on('close', code => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        const result = { code: code ?? -1, stdout, stderr }
        if (result.code === 0) resolve(result)
        else reject(new Error(`命令失败（${result.code}）：${command.slice(0, 120)}\n${(stderr || stdout).slice(0, 2000)}`))
      })
    })
  }
}

/**
 * 钉钉 dws 的默认 OAuth Loopback 需要本机浏览器回调；DSH Web/远程环境应使用设备流。
 * 只对 dws auth login 追加 --device，其他 CLI 原样执行。
 */
function headlessAuthCommand(command: string): string {
  if (!/(?:^|[/\\])dws(?:\.cmd|\.js)?\s+auth\s+login\b/u.test(command)) return command
  if (/--device\b/u.test(command)) return command
  return command.replace(/(auth\s+login)\b/u, '$1 --device')
}

function binaryOf(entry: CliConnectorEntry): string {
  // 没有 versionCheck 的 cli.json（如 EC CRM）不能拿 init 的 `npm` 当可执行文件，
  // 否则 npm 已存在会被误判为 CLI 已安装。优先从 status/auth 命令推导真实命令。
  const command = entry.versionCommand !== ''
    ? entry.versionCommand
    : entry.status !== ''
      ? entry.status
      : entry.authSteps[0]?.command ?? entry.authCommands[0] ?? entry.init
  const match = /^["']?([^\s"']+)["']?/u.exec(command.trim())
  return match?.[1] ?? ''
}

function quoteBinary(binary: string): string {
  return /[\s"'`$]/u.test(binary) ? `'${binary.replaceAll("'", "'\\''")}'` : binary
}

function expandEnv(env: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, raw] of Object.entries(env)) {
    result[key] = String(raw)
      .replace(/\$\{([A-Z0-9_]+)\}/gu, (_, name: string) => process.env[name] ?? '')
      .replace(/\$([A-Z0-9_]+)/gu, (_, name: string) => process.env[name] ?? '')
      .replace(/%([^%]+)%/gu, (_, name: string) => process.env[name] ?? '')
  }
  return result
}

function rewriteNpmPrefix(command: string, prefix: string): string {
  if (!/^npm\s+install\s+-g\b/u.test(command.trim())) return command
  return command.replace(/--prefix\s+(?:"[^"]+"|'[^']+'|\S+)/gu, `--prefix ${quoteBinary(prefix)}`)
}

function npmUserPrefixFallback(command: string, prefix: string): string | undefined {
  const match = /^npm\s+install\s+-g\s+(.+)$/u.exec(command.trim())
  if (match === null) return undefined
  return `npm install -g --prefix ${quoteBinary(prefix)} ${match[1]}`
}

function parseSkillPaths(value: unknown): string[] {
  if (typeof value !== 'string' || value === '') return []
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function safeName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/gu, '-').replace(/^-+|-+$/gu, '') || 'cli'
}

function compareVersions(left: string, right: string): number {
  const parse = (value: string): number[] => value.replace(/^v/iu, '').split(/[.+-]/u)
    .map(part => Number.parseInt(part, 10)).filter(part => Number.isFinite(part))
  const a = parse(left)
  const b = parse(right)
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const x = a[index] ?? 0
    const y = b[index] ?? 0
    if (x !== y) return x - y
  }
  return 0
}
