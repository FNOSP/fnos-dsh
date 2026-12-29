/**
 * 最小可复用示例：独立 CLI 连接器插件包（TASK-089.02 / decision-014）。
 *
 * 契约演示：
 * - 作为 DSH 插件 bundle 发布（`dsh.bundle.patch` 指向 cordis.patch.yml），由
 *   `pluginManager.installBundle` 安装、`setBundleEnabled` 启停、`removeBundle` 卸载；
 * - Host 入口用官方 `ctx.cliAccounts.register` 注册自己的 CLI 与账号，账号显示在
 *   本包（packageName）的插件页下；
 * - 安装准备（prepare）、版本检查、授权链接发现（HTTPS 白名单）、状态判定、退登都由
 *   插件自己的操作驱动，执行器只负责按绝对路径运行 CLI；
 * - 私有配置目录放在 `$DSH_HOME/connector/cli/<name>`，通过 CLI 的 `--home` 显式传入，
 *   不改用户终端里同名 CLI 的登录态；
 * - 用 `ctx.skills.registerProvider` 注入随包附带的技能。
 */
import { chmodSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type {
  CliAccountRegistration,
  CliAccountText,
  CliAccountView,
  CliOperationControl,
  CliRunOptions,
} from '@deepseek-ai/dsh-cli-account'
import type {} from '@deepseek-ai/dsh-cli-account'
import { ExampleSkillProvider, type SkillsFace } from './skill.ts'

/** Cordis 插件名。 */
export const name = 'example-cli-connector'

/** 账号注册是硬依赖；技能注入是可选增强。 */
export const inject = ['cliAccounts']

/** 本示例包的 npm 名称；`cliAccounts` 会把账号挂到这个包的插件页下。 */
export const PACKAGE_NAME = '@tnnevol/dsh-cli-connector-example'
/** `cliAccounts` 注册的短名，同时是私有配置目录名。 */
export const ACCOUNT_NAME = 'example-cli'
/** 面向用户的产品名。 */
export const PRODUCT = 'Example CLI'
/** 官方 `cli.program`；模型按这个名称理解 CLI。 */
export const PROGRAM = 'example-cli'
/** 允许展示授权链接的 HTTPS 宿主（小写 ASCII，不带路径与凭据）。 */
export const AUTHORIZATION_HOSTS = ['example.com'] as const

/** 随包分发的示例 CLI 可执行文件。 */
export const EXECUTABLE = fileURLToPath(new URL('../bin/example-cli.mjs', import.meta.url))

/** 插件操作阶段。 */
export type ExamplePhase = 'preparing' | 'authorizing' | 'signing-out'

/** 插件操作种类。 */
export type ExampleOperationKind = 'check' | 'version' | 'sign-in' | 'sign-out'

/** 命令标识（用于失败诊断，不是原生参数）。 */
export type ExampleCommand = 'status' | 'version' | 'login' | 'logout'

/** 插件页字典键。 */
export type ExampleTextKey =
  | 'title' | 'hint' | 'activationTitle' | 'activationBody' | 'connect'
  | 'connected' | 'signedOut' | 'unchecked' | 'notInstalled'
  | 'signIn' | 'signOut' | 'checkVersion' | 'cancel' | 'version'
  | 'preparing' | 'authorizing' | 'signingOut'
  | 'noticeConnected' | 'noticeSignedOut' | 'noticeVersion' | 'failed'

/** 无凭据的账号状态。 */
export interface ExampleAccountState {
  readonly state: 'unchecked' | 'not-installed' | 'connected' | 'signed-out'
  readonly user?: string
  readonly version?: string
}

const dictionaries = {
  en: {
    title: 'Example CLI account',
    hint: 'The demo account kept by example-cli in this plugin\'s private directory.',
    activationTitle: 'Connect Example CLI',
    activationBody: 'Connect the demo account to use the example-cli skill.',
    connect: 'Connect',
    connected: 'Connected',
    signedOut: 'Not connected',
    unchecked: 'Not checked yet',
    notInstalled: 'CLI not installed',
    signIn: 'Connect',
    signOut: 'Sign out',
    checkVersion: 'Check version',
    cancel: 'Cancel',
    version: 'CLI version: {version}',
    preparing: 'Preparing the CLI',
    authorizing: 'Waiting for authorization',
    signingOut: 'Signing out',
    noticeConnected: 'Example CLI connected',
    noticeSignedOut: 'Example CLI signed out',
    noticeVersion: 'Example CLI version checked',
    failed: 'The operation failed. Try again.',
  },
  zh: {
    title: '示例 CLI 账号',
    hint: 'example-cli 保存在本插件私有目录里的演示账号。',
    activationTitle: '连接示例 CLI',
    activationBody: '连接演示账号后即可使用 example-cli 技能。',
    connect: '连接',
    connected: '已连接',
    signedOut: '未连接',
    unchecked: '尚未检查',
    notInstalled: 'CLI 未安装',
    signIn: '连接',
    signOut: '退出登录',
    checkVersion: '检查版本',
    cancel: '取消',
    version: 'CLI 版本：{version}',
    preparing: '正在准备 CLI',
    authorizing: '等待授权',
    signingOut: '正在退出登录',
    noticeConnected: '示例 CLI 已连接',
    noticeSignedOut: '示例 CLI 已退出登录',
    noticeVersion: '已检查示例 CLI 版本',
    failed: '操作失败，请重试。',
  },
} as const

/** 插件私有配置目录：不碰用户终端里同名 CLI 的默认配置。 */
export function privateConfigDir(env: NodeJS.ProcessEnv = process.env, home: string = homedir()): string {
  const root = env.DSH_HOME !== undefined && env.DSH_HOME !== '' ? env.DSH_HOME : join(home, '.dsh')
  return join(root, 'connector', 'cli', ACCOUNT_NAME)
}

type Control = CliOperationControl<ExampleAccountState, ExamplePhase, ExampleCommand>

/** 构造注册对象（导出便于单测在无官方服务的环境里验证契约）。 */
export function createRegistration(options: {
  executable?: string
  configDir?: string
} = {}): CliAccountRegistration<ExampleAccountState, ExampleOperationKind, ExamplePhase, ExampleCommand, ExampleTextKey> {
  const executable = options.executable ?? EXECUTABLE
  const configDir = options.configDir ?? privateConfigDir()
  const base = ['--home', configDir] as const
  let observed: ExampleAccountState = { state: 'unchecked' }

  const publish = (control: Control, next: ExampleAccountState): void => {
    observed = next
    control.publish(next)
  }
  // `control.run(command, args)` 的 command 只是失败诊断标识，不是 CLI 的原生参数；
  // 这里把同一个名字作为子命令放在最前，并把 `--home` 追加在选项之后。
  const run = (control: Control, command: ExampleCommand, args: readonly string[], signal: AbortSignal, options?: CliRunOptions) =>
    control.run(command, [command, ...args, ...base], signal, options)

  async function check(control: Control, signal: AbortSignal): Promise<void> {
    const result = await run(control, 'status', ['--json'], signal)
    if (result.exitCode !== 0) throw new Error('example-cli: status failed')
    let parsed: { state?: unknown; user?: unknown }
    try {
      parsed = JSON.parse(result.stdout.trim()) as { state?: unknown; user?: unknown }
    } catch {
      throw new Error('example-cli: status output is not JSON')
    }
    const version = observed.version !== undefined ? { version: observed.version } : {}
    const next: ExampleAccountState = parsed.state === 'connected'
      ? { state: 'connected', ...(typeof parsed.user === 'string' ? { user: parsed.user } : {}), ...version }
      : { state: 'signed-out', ...version }
    publish(control, next)
  }

  return {
    name: ACCOUNT_NAME,
    packageName: PACKAGE_NAME,
    cli: { product: PRODUCT, program: PROGRAM, executable },
    prepare: {
      phase: 'preparing',
      unprepared: { state: 'not-installed' },
      ready: () => existsSync(executable),
      run: (signal) => {
        if (signal.aborted) throw new Error('example-cli: preparation cancelled')
        if (!existsSync(executable)) throw new Error('example-cli: executable is missing')
        // 随包分发的 CLI 可能在部分安装器里丢失可执行位；真实插件通常在这里下载/安装 CLI 与技能。
        chmodSync(executable, 0o755)
        return Promise.resolve()
      },
    },
    account: { state: 'unchecked' },
    check: 'check',
    cancellable: ['preparing', 'authorizing', 'signing-out'],
    authorizationHosts: [...AUTHORIZATION_HOSTS],
    async perform(kind, control, signal) {
      switch (kind) {
        case 'check':
          await check(control, signal)
          return
        case 'version': {
          const result = await run(control, 'version', [], signal)
          if (result.exitCode !== 0) throw new Error('example-cli: version failed')
          publish(control, { ...observed, version: result.stdout.trim() })
          return
        }
        case 'sign-in': {
          control.stage('authorizing')
          let offered = false
          const result = await run(control, 'login', ['--json'], signal, {
            awaitsUser: true,
            onLine: (stream, line) => {
              if (stream !== 'stdout' || offered || !line.startsWith('{')) return
              let event: { event?: unknown; url?: unknown }
              try {
                event = JSON.parse(line) as { event?: unknown; url?: unknown }
              } catch {
                return
              }
              if (event.event === 'authorization' && typeof event.url === 'string') offered = control.offer(event.url)
            },
          })
          if (result.exitCode !== 0) throw new Error('example-cli: login failed')
          control.stage('checking')
          await check(control, signal)
          if (observed.state !== 'connected') throw new Error('example-cli: login left the account disconnected')
          return
        }
        case 'sign-out': {
          control.stage('signing-out')
          const result = await run(control, 'logout', [], signal)
          if (result.exitCode !== 0) throw new Error('example-cli: logout failed')
          control.stage('checking')
          await check(control, signal)
          break
        }
      }
    },
    dictionaries,
    operations: (text: CliAccountText<ExampleTextKey>) => [
      { kind: 'check' },
      { kind: 'version', notice: text('noticeVersion') },
      { kind: 'sign-in', notice: text('noticeConnected') },
      { kind: 'sign-out', notice: text('noticeSignedOut') },
    ],
    copy: (text: CliAccountText<ExampleTextKey>) => ({
      title: text('title'),
      hint: text('hint'),
      activation: { title: text('activationTitle'), body: text('activationBody'), connect: text('connect') },
    }),
    present: (view: CliAccountView<ExampleAccountState, ExampleOperationKind, ExamplePhase, ExampleCommand>, text: CliAccountText<ExampleTextKey>) => {
      const failure = view.result?.outcome === 'failed' ? { failure: { text: text('failed') } } : {}
      if (view.operation !== undefined) {
        const key = view.operation.phase === 'preparing'
          ? 'preparing'
          : view.operation.phase === 'authorizing'
            ? 'authorizing'
            : view.operation.phase === 'signing-out' ? 'signingOut' : 'unchecked'
        return {
          phase: 'connecting' as const,
          status: text(key),
          buttons: view.operation.cancellable
            ? [{ label: text('cancel'), command: { kind: 'cancel' as const }, variant: 'ghost' as const }]
            : [],
          notes: [],
        }
      }
      const account = view.account
      const versionNotes = account.version !== undefined ? [{ text: text('version', { version: account.version }) }] : []
      if (account.state === 'connected') {
        return {
          phase: 'connected' as const,
          status: text('connected'),
          badge: text('connected'),
          buttons: [{ label: text('signOut'), command: { kind: 'start' as const, operation: 'sign-out' } }],
          notes: versionNotes,
          ...failure,
        }
      }
      if (account.state === 'not-installed') {
        return { phase: 'unavailable' as const, status: text('notInstalled'), buttons: [], notes: [], ...failure }
      }
      return {
        phase: account.state === 'unchecked' ? 'checking' as const : 'disconnected' as const,
        status: text(account.state === 'unchecked' ? 'unchecked' : 'signedOut'),
        buttons: [
          { label: text('signIn'), command: { kind: 'start' as const, operation: 'sign-in' }, variant: 'primary' as const },
          { label: text('checkVersion'), command: { kind: 'start' as const, operation: 'version' } },
        ],
        notes: versionNotes,
        ...failure,
      }
    },
  }
}

/** 挂载示例 CLI 连接器插件包。 */
export function apply(ctx: Context): void {
  ctx.cliAccounts.register(createRegistration())
  // 可选技能注入：宿主有 skills 服务时注册随包技能。
  ctx.inject(['skills'], (skillsCtx) => {
    const skills = (skillsCtx as unknown as { skills: SkillsFace }).skills
    return skills.registerProvider(() => new ExampleSkillProvider())
  })
}

export { ExampleSkillProvider } from './skill.ts'
