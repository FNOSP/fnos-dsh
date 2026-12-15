import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NPM_OFFICIAL_REGISTRY } from '../src/core/npm-registry.js'

const mocks = vi.hoisted(() => ({ runCommand: vi.fn() }))

vi.mock('../src/core/process.js', () => ({ runCommand: mocks.runCommand }))

const { syncReleaseTags } = await import('../src/commands/publish-tags.js')

/**
 * `latest` 与 `next` 统一指向本次发布版本（FNOS-068）。
 *
 * 规则变化：旧规则按代际把 `latest` 留在上一代稳定版（FNOS-012-04），导致
 * `npm i <pkg>` 装到旧版；新规则两个标签都指向刚发布的版本，且全部通过 pnpm CLI。
 */
describe('syncReleaseTags（latest 与 next 同指最新版本）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.runCommand.mockResolvedValue(undefined)
  })

  it('通过 pnpm dist-tag 依次把 latest 与 next 指向刚发布的版本', async () => {
    await syncReleaseTags('@tnnevol/dsh-fnos', '10.0.1')

    expect(mocks.runCommand).toHaveBeenCalledTimes(2)
    expect(mocks.runCommand.mock.calls).toEqual([
      ['pnpm', ['dist-tag', 'add', '@tnnevol/dsh-fnos@10.0.1', 'latest', '--registry', NPM_OFFICIAL_REGISTRY], process.cwd()],
      ['pnpm', ['dist-tag', 'add', '@tnnevol/dsh-fnos@10.0.1', 'next', '--registry', NPM_OFFICIAL_REGISTRY], process.cwd()],
    ])
  })

  it('不使用 npm CLI', async () => {
    await syncReleaseTags('@tnnevol/dsh-fnos', '10.0.1')

    for (const call of mocks.runCommand.mock.calls) {
      expect(call[0]).toBe('pnpm')
    }
  })

  it('打印两个标签的落点', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await syncReleaseTags('@tnnevol/dsh-fnos', '10.0.1')
    expect(log.mock.calls.flat().join('\n')).toContain('latest/next: 10.0.1')
    log.mockRestore()
  })
})
