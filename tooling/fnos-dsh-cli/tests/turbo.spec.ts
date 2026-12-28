import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  runCommand: vi.fn(),
}))

vi.mock('../src/core/process.js', () => ({ runCommand: mocks.runCommand }))

const { DEV_BACKLOG_TASK, runTurboWatch } = await import('../src/core/turbo.js')
const { runDocsDev } = await import('../src/commands/docs.js')

describe('开发态常驻任务的退出信号', () => {
  beforeEach(() => {
    mocks.runCommand.mockReset()
    mocks.runCommand.mockResolvedValue(undefined)
  })

  it('看板根任务与文档过滤器进入同一次 turbo watch，并让 CLI 等待子进程收尾', async () => {
    await runTurboWatch([DEV_BACKLOG_TASK], ['./docs'], { env: { DSH_HOME: '/repo/.dsh' } })

    expect(mocks.runCommand).toHaveBeenCalledTimes(1)
    const [, args, , options] = mocks.runCommand.mock.calls[0] as [string, string[], string, Record<string, unknown>]
    expect(args).toEqual(expect.arrayContaining(['watch', DEV_BACKLOG_TASK, '--filter=./docs']))
    expect(options).toEqual({ env: { DSH_HOME: '/repo/.dsh' }, forwardSignals: true })
  })

  it('无 TTY 时直接启动的文档服务也会转发中断信号', async () => {
    await runDocsDev()

    expect(mocks.runCommand).toHaveBeenCalledTimes(1)
    const [command, args, , options] = mocks.runCommand.mock.calls[0] as [string, string[], string, Record<string, unknown>]
    expect(command).toBe('pnpm')
    expect(args).toEqual(['exec', 'vitepress', 'dev'])
    expect(options).toEqual({ forwardSignals: true })
  })
})
