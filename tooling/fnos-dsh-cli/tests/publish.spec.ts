import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const temporaryDirectories: string[] = []

afterEach(async () => {
  const { rm } = await import('node:fs/promises')
  await Promise.all(temporaryDirectories.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

const mocks = vi.hoisted(() => ({
  runCommand: vi.fn(),
  execFile: vi.fn(),
  syncReleaseTags: vi.fn(),
  askPublishPlugins: vi.fn(),
  readFile: vi.fn(),
  checkPublishAuth: vi.fn(),
  isVersionPublished: vi.fn(),
}))

const targets = [
  {
    value: 'alpha',
    label: 'Plugin Alpha',
    name: '@tnnevol/dsh-codebuddy',
    filter: '@tnnevol/dsh-codebuddy...',
    path: 'plugins/dsh-codebuddy-plugin/package.json',
    slug: 'dsh-codebuddy',
    // 只在本机维护：源码不入库，但可以显式发布到 npm。
    localOnly: true,
  },
  {
    value: 'beta',
    label: 'Plugin Beta',
    name: '@tnnevol/dsh-codex-auth',
    filter: '@tnnevol/dsh-codex-auth...',
    path: 'plugins/dsh-codex-auth-plugin/package.json',
    slug: 'dsh-codex-auth',
    localOnly: false,
  },
]

vi.mock('../src/config/targets.js', () => ({
  pluginTargets: targets,
  findPluginTarget: vi.fn((alias: string | undefined) =>
    targets.find(target => target.value === alias || target.name === alias)),
}))
vi.mock('../src/core/process.js', () => ({ runCommand: mocks.runCommand }))
vi.mock('../src/commands/publish-tags.js', () => ({ syncReleaseTags: mocks.syncReleaseTags }))
vi.mock('../src/ui/prompts.js', () => ({ askPublishPlugins: mocks.askPublishPlugins }))
// 发布前的 pnpm 登录自检单独有用例（tests/npm-auth.spec.ts）；这里默认放行。
vi.mock('../src/core/npm-auth.js', () => ({ checkPublishAuth: mocks.checkPublishAuth }))
// `--skip-existing` 的官方 registry 查询单独有测试；这里按需控制返回结果。
vi.mock('../src/core/npm-registry.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../src/core/npm-registry.js')>()),
  isVersionPublished: mocks.isVersionPublished,
}))
// 发布流程先用 `pnpm pack` 出产物再校验（只有 pnpm 会解析 catalog:），用例里用假产物替代。
vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  execFile: mocks.execFile,
}))
vi.mock('node:fs/promises', async importOriginal => ({
  ...(await importOriginal<typeof import('node:fs/promises')>()),
  readFile: mocks.readFile,
}))

const { publishArgs, runPublish } = await import('../src/commands/publish.js')

describe('publish：latest/next 同步失败不中断整批发布', () => {
  // 实测背景：`dist-tag` 需要写权限，凭据过期时可能 401。该失败曾中断循环，导致本批
  // 其余插件根本没被发布——而它们本可以成功。包已发出，dist-tag 是事后可补的动作，
  // 不该拖垮发布本身。
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.checkPublishAuth.mockResolvedValue({ ok: true, message: 'pnpm 已登录：tester' })
    mocks.isVersionPublished.mockResolvedValue(false)
    mocks.askPublishPlugins.mockResolvedValue(targets)
    mocks.runCommand.mockResolvedValue(undefined)
    mocks.readFile.mockResolvedValue(JSON.stringify({ name: 'x', version: '1.2.3' }))
    // `pnpm pack` 输出产物路径；`tar -xzOf` 输出已解析 catalog: 的清单。
    //
    // 必须一并提供 `util.promisify.custom`：真实 `execFile` 自带该符号（解析为
    // `{stdout, stderr}`），只替换 `execFile` 会丢掉它，promisify 退化为「等回调」——
    // 而这里的桩返回 Promise、从不调回调，于是整个用例挂到超时（实测踩到）。
    const impl = (command: string): Promise<{ stdout: string, stderr: string }> => {
      if (command === 'pnpm') return Promise.resolve({ stdout: '/tmp/fake-package.tgz\n', stderr: '' })
      if (command === 'tar') {
        return Promise.resolve({
          stdout: JSON.stringify({ name: '@tnnevol/dsh-x', version: '1.2.3', dependencies: { dayjs: '^1.11.13' } }),
          stderr: '',
        })
      }
      return Promise.reject(new Error(`unexpected command ${command}`))
    }
    mocks.execFile.mockImplementation(impl)
    Object.defineProperty(mocks.execFile, Symbol.for('nodejs.util.promisify.custom'), {
      value: impl,
      configurable: true,
    })
  })

  it('某个插件的 dist-tag 同步抛错时，仍发布其余插件且不抛出', async () => {
    mocks.syncReleaseTags
      .mockRejectedValueOnce(new Error('pnpm error code E401'))
      .mockResolvedValueOnce(undefined)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await expect(runPublish([])).resolves.toBeUndefined()

    // 两个插件都执行了 `pnpm pack` + `pnpm publish`
    expect(mocks.runCommand).toHaveBeenCalledTimes(2)
    const published = mocks.runCommand.mock.calls.map(call => String(call[2]))
    expect(published.some(dir => dir.includes('dsh-codebuddy-plugin'))).toBe(true)
    expect(published.some(dir => dir.includes('dsh-codex-auth-plugin'))).toBe(true)
    // 第二个插件的同步仍被调用（循环没有在第一处断掉）
    expect(mocks.syncReleaseTags).toHaveBeenCalledTimes(2)
    // 失败被降级为警告，并给出可执行的补救命令
    const warnings = warn.mock.calls.flat().join('\n')
    expect(warnings).toContain('不影响本次发布')
    expect(warnings).toContain('pnpm dist-tag add @tnnevol/dsh-codebuddy@1.2.3 latest')
    expect(warnings).toContain('pnpm dist-tag add @tnnevol/dsh-codebuddy@1.2.3 next')
    warn.mockRestore()
  })

  it('pnpm 未登录时一个包都不发，并抛出指引', async () => {
    // 放在首个包之前检查：否则错误发生在第一个包上，容易把凭据问题误读成「包不存在」。
    mocks.checkPublishAuth.mockResolvedValue({
      ok: false,
      message: 'pnpm 未登录或无法确认登录状态。发布链路使用 pnpm，请先登录：\n  pnpm login --registry ...',
    })

    await expect(runPublish([])).rejects.toThrow('pnpm 未登录')
    expect(mocks.runCommand).not.toHaveBeenCalled()
  })

  it('发布本身失败时仍然抛出（不吞掉真正的失败）', async () => {
    mocks.runCommand.mockRejectedValueOnce(new Error('pnpm publish 失败'))

    await expect(runPublish([])).rejects.toThrow('pnpm publish 失败')
  })
})

describe('publish：--all 一次性发布全部插件', () => {
  // CI 与非交互环境需要一条命令发全部：不给参数会进交互多选，非 TTY 下直接失败。
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.runCommand.mockResolvedValue(undefined)
    mocks.checkPublishAuth.mockResolvedValue({ ok: true, message: 'pnpm 已登录：tester' })
    mocks.isVersionPublished.mockResolvedValue(false)
    mocks.readFile.mockResolvedValue(JSON.stringify({ name: 'x', version: '1.2.3' }))
    const impl = (command: string): Promise<{ stdout: string, stderr: string }> => {
      if (command === 'pnpm') return Promise.resolve({ stdout: '/tmp/fake-package.tgz\n', stderr: '' })
      if (command === 'tar') {
        return Promise.resolve({
          stdout: JSON.stringify({ name: '@tnnevol/dsh-x', version: '1.2.3', dependencies: { dayjs: '^1.11.13' } }),
          stderr: '',
        })
      }
      return Promise.reject(new Error(`unexpected command ${command}`))
    }
    mocks.execFile.mockImplementation(impl)
    Object.defineProperty(mocks.execFile, Symbol.for('nodejs.util.promisify.custom'), {
      value: impl,
      configurable: true,
    })
  })

  it('--all 发布随仓库发布的插件，跳过只在本机维护的，且不进入交互', async () => {
    // 只在本机维护的插件要不要发由人决定：批量发布是例行发版的一环，不该在没人
    // 过问的情况下把它顺带推上去。要发就用 --plugin 显式指定，或在交互多选里选。
    await runPublish(['--all'])

    const published = mocks.runCommand.mock.calls.filter(call => call[0] === 'pnpm')
    expect(published).toHaveLength(1)
    expect(String(published[0]?.[2])).toContain('dsh-codex-auth-plugin')
    expect(mocks.syncReleaseTags).toHaveBeenCalledWith('@tnnevol/dsh-codex-auth', '1.2.3')
    expect(mocks.askPublishPlugins).not.toHaveBeenCalled()
  })

  it('--plugin 能显式发布只在本机维护的插件', async () => {
    await runPublish(['--plugin', 'alpha'])

    const published = mocks.runCommand.mock.calls.filter(call => call[0] === 'pnpm')
    expect(published).toHaveLength(1)
    expect(String(published[0]?.[2])).toContain('dsh-codebuddy-plugin')
  })

  it('--all 与 --plugin 同时给出时报错，不静默取其一', async () => {
    // 静默选择会让人以为「只发指定那个」而实际发了全部——这类误发无法撤回。
    await expect(runPublish(['--all', '--plugin', 'alpha'])).rejects.toThrow(/Cannot combine --all and --plugin/u)
    expect(mocks.runCommand).not.toHaveBeenCalled()
  })
})

describe('publish：--skip-existing 让 CI 重跑不重复发布', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.runCommand.mockResolvedValue(undefined)
    mocks.checkPublishAuth.mockResolvedValue({ ok: true, message: 'pnpm 已登录：tester' })
    mocks.askPublishPlugins.mockResolvedValue(targets)
    mocks.syncReleaseTags.mockResolvedValue(undefined)
    mocks.isVersionPublished.mockResolvedValue(false)
    mocks.readFile.mockResolvedValue(JSON.stringify({ name: 'x', version: '1.2.3' }))
    const impl = (command: string): Promise<{ stdout: string, stderr: string }> => {
      if (command === 'pnpm') return Promise.resolve({ stdout: '/tmp/fake-package.tgz\n', stderr: '' })
      if (command === 'tar') {
        return Promise.resolve({
          stdout: JSON.stringify({ name: '@tnnevol/dsh-x', version: '1.2.3', dependencies: { dayjs: '^1.11.13' } }),
          stderr: '',
        })
      }
      return Promise.reject(new Error(`unexpected command ${command}`))
    }
    mocks.execFile.mockImplementation(impl)
    Object.defineProperty(mocks.execFile, Symbol.for('nodejs.util.promisify.custom'), {
      value: impl,
      configurable: true,
    })
  })

  it('已存在的版本跳过发布与 dist-tag 同步，避免重跑旧 tag 拉回 latest/next', async () => {
    mocks.isVersionPublished.mockResolvedValueOnce(true)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})

    await runPublish(['--plugin', 'alpha', '--skip-existing'])

    expect(mocks.isVersionPublished).toHaveBeenCalledWith('@tnnevol/dsh-codebuddy', '1.2.3')
    expect(mocks.runCommand).not.toHaveBeenCalled()
    expect(mocks.syncReleaseTags).not.toHaveBeenCalled()
    expect(log.mock.calls.flat().join('\n')).toContain('已存在 @tnnevol/dsh-codebuddy@1.2.3')
    log.mockRestore()
  })

  it('只跳过已存在的版本，未发布的版本继续 pack、发布并同步标签', async () => {
    mocks.isVersionPublished
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)

    await runPublish(['--skip-existing'])

    expect(mocks.isVersionPublished.mock.calls).toEqual([
      ['@tnnevol/dsh-codebuddy', '1.2.3'],
      ['@tnnevol/dsh-codex-auth', '1.2.3'],
    ])
    // 只有 beta（codex-auth）真正发布并同步标签；alpha 没有 pack/publish。
    const published = mocks.runCommand.mock.calls.filter(call => call[0] === 'pnpm')
    expect(published).toHaveLength(1)
    expect(String(published[0]?.[2])).toContain('dsh-codex-auth-plugin')
    expect(mocks.runCommand.mock.calls.some(call => String(call[2]).includes('dsh-codebuddy-plugin'))).toBe(false)
    expect(mocks.syncReleaseTags).toHaveBeenCalledTimes(1)
    expect(mocks.syncReleaseTags).toHaveBeenCalledWith('@tnnevol/dsh-codex-auth', '1.2.3')
  })

  it('未传 --skip-existing 时不查询 registry，保持原有发布语义', async () => {
    await runPublish(['--all'])

    expect(mocks.isVersionPublished).not.toHaveBeenCalled()
    expect(mocks.syncReleaseTags).toHaveBeenCalledWith('@tnnevol/dsh-codex-auth', '1.2.3')
  })

  it('无法读取版本号时拒绝继续，不用 --skip-existing 猜是否已发布', async () => {
    mocks.readFile.mockResolvedValueOnce(JSON.stringify({ name: 'x' }))

    await expect(runPublish(['--plugin', 'alpha', '--skip-existing'])).rejects.toThrow(/版本号/u)
    expect(mocks.isVersionPublished).not.toHaveBeenCalled()
    expect(mocks.runCommand).not.toHaveBeenCalled()
  })

  it('registry 查询失败时抛出并终止，不会把网络故障当成未发布', async () => {
    mocks.isVersionPublished.mockRejectedValueOnce(new Error('无法确认 npm registry 上的 @tnnevol/dsh-codebuddy@1.2.3：HTTP 503'))

    await expect(runPublish(['--plugin', 'alpha', '--skip-existing'])).rejects.toThrow(/无法确认/u)
    expect(mocks.runCommand).not.toHaveBeenCalled()
  })

  it('CLI 参数还原保留 kebab-case，--skip-existing 与 --skip-market-index 都能传到发布实现', () => {
    expect(publishArgs({ all: true, skipExisting: true, skipMarketIndex: true })).toEqual([
      '--all',
      '--skip-existing',
      '--skip-market-index',
    ])
    expect(publishArgs({ plugin: 'fnos', all: true })).toEqual(['--plugin', 'fnos', '--all'])
    expect(publishArgs({})).toEqual([])
  })
})
