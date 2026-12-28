import { beforeEach, describe, expect, it, vi } from 'vitest'
import { dirname, join } from 'node:path'
import { repositoryRoot } from '../src/config/paths.js'

const mocks = vi.hoisted(() => ({
  readdir: vi.fn(),
  realpath: vi.fn(),
  unlink: vi.fn(),
  runTurbo: vi.fn(),
  runRepoDsh: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
}))

const targets = [
  {
    value: 'codex',
    label: 'Codex Auth',
    name: '@tnnevol/dsh-codex-auth',
    filter: '@tnnevol/dsh-codex-auth...',
    path: 'plugins/dsh-codex-auth-plugin/package.json',
    slug: 'dsh-codex-auth',
  },
  {
    value: 'fnos',
    label: 'fnOS',
    name: '@tnnevol/dsh-fnos',
    filter: '@tnnevol/dsh-fnos...',
    path: 'plugins/dsh-fnos-plugin/package.json',
    slug: 'dsh-fnos',
  },
]

vi.mock('../src/config/targets.js', () => ({ pluginTargets: targets, findPluginTarget: vi.fn() }))
vi.mock('../src/core/turbo.js', () => ({
  runRepoDsh: mocks.runRepoDsh,
  runTurbo: mocks.runTurbo,
  runTurboWatch: vi.fn(),
}))
vi.mock('node:fs/promises', async importOriginal => ({
  ...(await importOriginal<typeof import('node:fs/promises')>()),
  readdir: mocks.readdir,
  realpath: mocks.realpath,
  unlink: mocks.unlink,
  readFile: mocks.readFile,
  writeFile: mocks.writeFile,
}))

const { ensureLocalProfilePlugins, localProfilePlugins, localDshVersion } = await import('../src/core/local-profile.js')

/** 归一化目标是运行时基线本身：从 catalog 读，而不是在测试里重述版本字面量。 */
const LOCAL_DSH_VERSION = localDshVersion()

/** The profile records absolute `link:` specs, so the fixture must match the resolved directory. */
const codexDirectory = dirname(join(repositoryRoot, 'plugins/dsh-codex-auth-plugin/package.json'))

describe('local profile plugins', () => {
  beforeEach(() => {
    mocks.readdir.mockResolvedValue([])
    mocks.realpath.mockResolvedValue('/valid')
    mocks.unlink.mockResolvedValue(undefined)
    mocks.runTurbo.mockResolvedValue(undefined)
    mocks.runRepoDsh.mockResolvedValue(undefined)
    mocks.readFile.mockRejectedValue(new Error('ENOENT'))
  })

  it('excludes the fnOS plugin from the local profile', () => {
    // fnOS 插件只在真实 fnOS NAS 验收；本地 Web / Desktop 测试 profile 只链接
    // 其余六个非 fnOS 插件，不要为了样式预览把它加回来。
    expect(localProfilePlugins.map(target => target.name)).toEqual([
      '@tnnevol/dsh-codex-auth',
    ])
  })

  it('builds the plugins and links them into the web profile', async () => {
    await ensureLocalProfilePlugins()

    expect(mocks.runTurbo).toHaveBeenCalledWith(['build'], ['@tnnevol/dsh-codex-auth...'])
    // fnOS 被排除后只链接 codex-auth。
    const addCalls = mocks.runRepoDsh.mock.calls.filter(([args]) => (args as string[])[0] === 'plugin')
    expect(addCalls).toHaveLength(1)
    const [args] = addCalls[0] ?? []
    expect(args?.[0]).toBe('plugin')
    expect(args?.slice(1, 4)).toEqual(['--profile', 'web', 'add'])
    expect(String(args?.[4])).toContain('plugins/dsh-codex-auth-plugin')
  })

  it('skips a plugin the profile already links as a bundle layer', async () => {
    mocks.readFile.mockResolvedValue(JSON.stringify({
      dependencies: {
        '@tnnevol/dsh-codex-auth': `link:${codexDirectory}`,
      },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@tnnevol/dsh-codex-auth'] } },
    }))

    await ensureLocalProfilePlugins()

    // profile 已把 codex-auth 记为 bundle layer，不应再次 add；fnOS 被排除，
    // 因此这里没有需要补链接的仓库插件。
    const calls = mocks.runRepoDsh.mock.calls.map(([args]) => args as string[])
    expect(calls.some(args => args.includes('@tnnevol/dsh-codex-auth') || String(args[4] ?? '').includes('dsh-codex-auth'))).toBe(false)
    expect(calls.some(args => args.includes('@tnnevol/dsh-fnos'))).toBe(false)
  })

  it('re-links a plugin that is a dependency but not yet a bundle layer', async () => {
    mocks.readFile.mockResolvedValue(JSON.stringify({
      dependencies: {
        '@tnnevol/dsh-codex-auth': `link:${codexDirectory}`,
      },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
    }))

    await ensureLocalProfilePlugins()

    // codex-auth 需要重新链接；fnOS 不在本地 profile 内。
    const addCalls = mocks.runRepoDsh.mock.calls.filter(([args]) => (args as string[])[0] === 'plugin')
    expect(addCalls).toHaveLength(1)
    expect(addCalls.every(([args]) => !(args as string[]).includes('@tnnevol/dsh-fnos'))).toBe(true)
  })

  it('does not rewrite the source manifest when the profile links it', async () => {
    const profilePackagePath = join(repositoryRoot, '.dsh/profiles/web/package.json')
    const linkedPackagePath = join(repositoryRoot, '.dsh/profiles/web/node_modules/@tnnevol/dsh-codex-auth/package.json')
    mocks.readFile.mockImplementation(async (path: string) => {
      if (path === profilePackagePath) {
        return JSON.stringify({
          dependencies: {
            '@tnnevol/dsh-codex-auth': `link:${codexDirectory}`,
          },
          dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@tnnevol/dsh-codex-auth'] } },
        })
      }
      if (path === linkedPackagePath) {
        return JSON.stringify({
          name: '@tnnevol/dsh-codex-auth',
          peerDependencies: {
            '@deepseek-ai/dsh-llm': 'catalog:dsh',
            react: 'catalog:',
          },
        })
      }
      throw new Error('ENOENT')
    })

    // 默认 realpath 对两者返回同一个值：profile 的 node_modules 只是指向源码的
    // 符号链接，此时写 package.json 会穿透链接污染受版本管理的清单。
    mocks.realpath.mockResolvedValue('/same-source')

    await ensureLocalProfilePlugins()

    expect(mocks.writeFile).not.toHaveBeenCalledWith(linkedPackagePath, expect.anything(), 'utf8')
    // codex-auth 已在 bundle layer 里，不应被重复 add；fnOS 被排除，整体没有
    // 需要 add 的插件。
    const addCalls = mocks.runRepoDsh.mock.calls.map(([args]) => args as string[])
    expect(addCalls.some(args => String(args[4] ?? '').includes('dsh-codex-auth'))).toBe(false)
  })

  it('normalizes catalog peer aliases when the profile holds a real copy', async () => {
    const profilePackagePath = join(repositoryRoot, '.dsh/profiles/web/package.json')
    const linkedPackagePath = join(repositoryRoot, '.dsh/profiles/web/node_modules/@tnnevol/dsh-codex-auth/package.json')
    mocks.realpath.mockImplementation(async (path: string) => path.includes('/node_modules/') ? '/profile-copy' : '/source-checkout')
    mocks.readFile.mockImplementation(async (path: string) => {
      if (path === profilePackagePath) {
        return JSON.stringify({
          dependencies: {
            '@tnnevol/dsh-codex-auth': `link:${codexDirectory}`,
          },
          dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@tnnevol/dsh-codex-auth'] } },
        })
      }
      if (path === linkedPackagePath) {
        return JSON.stringify({
          name: '@tnnevol/dsh-codex-auth',
          peerDependencies: {
            '@deepseek-ai/dsh-llm': 'catalog:dsh',
            react: 'catalog:',
          },
        })
      }
      throw new Error('ENOENT')
    })

    await ensureLocalProfilePlugins()

    expect(mocks.writeFile).toHaveBeenCalledWith(
      linkedPackagePath,
      expect.stringContaining(`"@deepseek-ai/dsh-llm": "${LOCAL_DSH_VERSION}"`),
      'utf8',
    )
  })

  it('removes dangling profile symlinks before the watch scans the profile', async () => {
    mocks.readdir
      .mockResolvedValueOnce([
        { name: 'broken-link', isDirectory: () => false, isSymbolicLink: () => true },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
    mocks.realpath
      .mockRejectedValueOnce(new Error('ENOENT'))

    await ensureLocalProfilePlugins()

    expect(mocks.unlink).toHaveBeenCalledWith(expect.stringContaining('node_modules/broken-link'))
    expect(mocks.unlink).toHaveBeenCalledTimes(1)
  })
})
