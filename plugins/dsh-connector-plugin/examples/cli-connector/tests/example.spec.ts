import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type {
  CliAccountRegistration,
  CliAccountView,
  CliCommandResult,
  CliOperationControl,
  CliRunOptions,
} from '@deepseek-ai/dsh-cli-account'
import {
  ACCOUNT_NAME,
  AUTHORIZATION_HOSTS,
  EXECUTABLE,
  PACKAGE_NAME,
  PRODUCT,
  PROGRAM,
  createRegistration,
  privateConfigDir,
  type ExampleAccountState,
  type ExampleCommand,
  type ExampleOperationKind,
  type ExamplePhase,
  type ExampleTextKey,
} from '../src/index.ts'

type Registration = CliAccountRegistration<ExampleAccountState, ExampleOperationKind, ExamplePhase, ExampleCommand, ExampleTextKey>

interface RunRecord {
  readonly command: string
  readonly args: readonly string[]
  readonly options: CliRunOptions | undefined
}

function fakeControl(handler: (command: string) => { exitCode: number; stdout: string }): {
  control: CliOperationControl<ExampleAccountState, ExamplePhase, ExampleCommand>
  runs: RunRecord[]
  offered: string[]
  stages: string[]
  published: ExampleAccountState[]
} {
  const runs: RunRecord[] = []
  const offered: string[] = []
  const stages: string[] = []
  const published: ExampleAccountState[] = []
  const control: CliOperationControl<ExampleAccountState, ExamplePhase, ExampleCommand> = {
    async run(command, args, _signal, options): Promise<CliCommandResult> {
      runs.push({ command, args, options })
      const result = handler(command)
      if (options?.onLine !== undefined) {
        for (const line of result.stdout.split('\n')) if (line !== '') options.onLine('stdout', line)
      }
      return { exitCode: result.exitCode, stdout: result.stdout, stderr: '' }
    },
    stage(phase) { stages.push(phase) },
    offer(url) { offered.push(url); return url.startsWith('https://example.com/') },
    publish(account) { published.push(account) },
  }
  return { control, runs, offered, stages, published }
}

function registration(): NonNullable<ReturnType<typeof createRegistration>> {
  return createRegistration({ configDir: '/tmp/dsh-cli-example-config', executable: EXECUTABLE })
}

describe('独立 CLI 连接器插件包示例', () => {
  it('声明与官方 cliAccounts 注册保持一致', () => {
    const manifest = JSON.parse(readFileSync(new URL('../cli-connector.json', import.meta.url), 'utf8')) as {
      packageName: string
      accountName: string
      cli: { product: string; program: string }
      authorizationHosts: string[]
    }
    const packageJson = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      name: string
      dsh: { bundle: { patch: string } }
      engines: { dsh: string }
    }
    const reg = registration()
    expect(manifest.packageName).toBe(PACKAGE_NAME)
    expect(manifest.packageName).toBe(packageJson.name)
    expect(manifest.accountName).toBe(reg.name)
    expect(reg.name).toBe(ACCOUNT_NAME)
    expect(manifest.cli.product).toBe(PRODUCT)
    expect(manifest.cli.program).toBe(PROGRAM)
    expect(reg.cli.program).toBe(PROGRAM)
    expect(manifest.authorizationHosts).toEqual([...AUTHORIZATION_HOSTS])
    expect(reg.authorizationHosts).toEqual([...AUTHORIZATION_HOSTS])
    expect(packageJson.dsh.bundle.patch).toBe('./cordis.patch.yml')
    expect(packageJson.engines.dsh).toBe('0.4.0-rc.2')
    expect(reg.prepare?.ready()).toBe(true)
  })

  it('check 读取本机 CLI 状态并发布无凭据账号', async () => {
    const { control, runs, published } = fakeControl(() => ({ exitCode: 0, stdout: '{"state":"connected","user":"demo"}\n' }))
    await registration().perform('check', control, new AbortController().signal)
    expect(runs[0]).toMatchObject({ command: 'status', args: ['status', '--json', '--home', '/tmp/dsh-cli-example-config'] })
    expect(published).toEqual([{ state: 'connected', user: 'demo' }])
  })

  it('sign-in 从 CLI 输出发现授权链接并走阶段与状态校验', async () => {
    const { control, runs, offered, stages, published } = fakeControl((command) => command === 'login'
      ? { exitCode: 0, stdout: '{"event":"authorization","url":"https://example.com/authorize?device=demo-code"}\n{"event":"authorized","user":"demo"}\n' }
      : { exitCode: 0, stdout: '{"state":"connected","user":"demo"}\n' })
    await registration().perform('sign-in', control, new AbortController().signal)
    expect(runs.map(item => item.command)).toEqual(['login', 'status'])
    expect(runs[0]?.options?.awaitsUser).toBe(true)
    expect(offered).toEqual(['https://example.com/authorize?device=demo-code'])
    expect(stages).toEqual(['authorizing', 'checking'])
    expect(published).toEqual([{ state: 'connected', user: 'demo' }])
  })

  it('sign-in 后账号仍未连接时失败而不是假装成功', async () => {
    const { control } = fakeControl((command) => command === 'login'
      ? { exitCode: 0, stdout: '{"event":"authorization","url":"https://example.com/authorize"}\n' }
      : { exitCode: 0, stdout: '{"state":"signed-out"}\n' })
    await expect(registration().perform('sign-in', control, new AbortController().signal)).rejects.toThrow('disconnected')
  })

  it('sign-out 调用 CLI 退登并重新检查状态', async () => {
    const { control, runs, stages, published } = fakeControl((command) => command === 'logout'
      ? { exitCode: 0, stdout: 'signed out\n' }
      : { exitCode: 0, stdout: '{"state":"signed-out"}\n' })
    await registration().perform('sign-out', control, new AbortController().signal)
    expect(runs.map(item => item.command)).toEqual(['logout', 'status'])
    expect(stages).toEqual(['signing-out', 'checking'])
    expect(published).toEqual([{ state: 'signed-out' }])
  })

  it('version 记录 CLI 版本，present 映射账号连接/断开/失败显示', async () => {
    const reg = registration() as Registration
    const { control, published } = fakeControl(() => ({ exitCode: 0, stdout: 'example-cli 0.4.0\n' }))
    await reg.perform('version', control, new AbortController().signal)
    expect(published).toEqual([{ state: 'unchecked', version: 'example-cli 0.4.0' }])

    const text = ((key: string, params?: Readonly<Record<string, string>>) => ({ key, ...(params !== undefined ? { params } : {}) })) as never
    const connected = reg.present({ account: { state: 'connected', user: 'demo', version: 'example-cli 0.4.0' } }, text)
    expect(connected.phase).toBe('connected')
    expect(connected.buttons[0]?.command).toEqual({ kind: 'start', operation: 'sign-out' })
    expect(connected.notes[0]?.text).toMatchObject({ key: 'version', params: { version: 'example-cli 0.4.0' } })

    const signedOut = reg.present({ account: { state: 'signed-out' }, result: { id: 'x', kind: 'check', outcome: 'failed' } } as unknown as CliAccountView<ExampleAccountState, ExampleOperationKind, ExamplePhase, ExampleCommand>, text)
    expect(signedOut.phase).toBe('disconnected')
    expect(signedOut.failure).toMatchObject({ text: { key: 'failed' } })
    expect(signedOut.buttons.map(item => item.command)).toContainEqual({ kind: 'start', operation: 'sign-in' })

    const unchecked = reg.present({ account: { state: 'unchecked' } }, text)
    expect(unchecked.phase).toBe('checking')
    expect(unchecked.buttons.map(item => item.command)).toContainEqual({ kind: 'start', operation: 'version' })
  })

  it('私有配置目录位于 DSH_HOME 下，不写用户 HOME 的默认配置', () => {
    expect(privateConfigDir({ DSH_HOME: '/opt/dsh-home' }, '/Users/demo')).toBe('/opt/dsh-home/connector/cli/example-cli')
    expect(privateConfigDir({}, '/Users/demo')).toBe('/Users/demo/.dsh/connector/cli/example-cli')
  })
})
