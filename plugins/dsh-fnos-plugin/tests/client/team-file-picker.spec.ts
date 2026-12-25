import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BuildAppAuthUrlFn } from '../../src/client/services/app-auth.ts'

const pickSharedFile = vi.fn()
const buildAppAuthUrl = vi.fn<BuildAppAuthUrlFn>(async (method, params) => {
  return `https://nas.invalid/authorize?${new URLSearchParams({ method, state: String(params.state) })}`
})
const openURL = vi.fn(async () => undefined)
const ready = vi.fn(async () => undefined)
let standalone = false

beforeEach(() => {
  standalone = false
  pickSharedFile.mockReset()
  buildAppAuthUrl.mockClear()
  openURL.mockClear()
  ready.mockClear()
  vi.stubGlobal('document', {
    querySelector: (selector: string) => selector === 'base'
      ? { href: 'https://nas.invalid:5666/app/fn-deepseek-harness/' }
      : null,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

vi.mock('../../src/client/services/sdk.ts', () => ({
  createTrimApp: () => ({
    isWeb: true,
    get isStandaloneWeb() { return standalone },
    ready,
    pickSharedFile,
    buildAppAuthUrl,
    openURL,
  }),
}))

const { createFnosSidebarGroups } = await import('../../src/client/services/sidebar-groups.ts')
const { pickAuthorizedDirectory } = await import('../../src/client/services/authorized-directory-picker.ts')
const { openFnosAppAuth } = await import('../../src/client/services/app-auth.ts')

const GROUPS = ['myFiles', 'team', 'otherShare', 'external', 'remote', 'favorites']
const read = (relative: string): string => readFileSync(new URL(relative, import.meta.url), 'utf8')
const CARD = read('../../src/components/AuthorizedDirectoriesCard.tsx')
const PICKER = read('../../src/client/services/authorized-directory-picker.ts')
const AUTH = read('../../src/client/services/app-auth.ts')

describe('FNOS-085 团队文件：共享原生分组清单', () => {
  it('保留既有顺序，并只新增 fnOS 声明的 team', () => {
    expect(createFnosSidebarGroups()).toEqual(GROUPS)
    expect(Object.isFrozen(createFnosSidebarGroups())).toBe(false)
  })

  it('每次返回独立的可变数组，不串改其他入口', () => {
    const first = createFnosSidebarGroups()
    const second = createFnosSidebarGroups()
    expect(first).not.toBe(second)
    first.splice(0)
    expect(createFnosSidebarGroups()).toEqual(GROUPS)
  })

  it.each([
    ['设置页授权', CARD, /addDirectory[\s\S]*?createFnosSidebarGroups\(\)/u],
    ['输入区和共用直调', PICKER, /sidebarGroup:\s*createFnosSidebarGroups\(\)/u],
    ['独立网关授权页', AUTH, /sidebarGroup:\s*createFnosSidebarGroups\(\)/u],
  ])('%s 消费共享清单，保留团队分组的单一来源', (_name, source, match) => {
    const importLine = _name === '设置页授权'
      ? "from '../client/services/sidebar-groups.ts'"
      : "from './sidebar-groups.ts'"
    expect(source).toContain(importLine)
    expect(source).toMatch(match)
    expect(source).not.toContain("['myFiles', 'otherShare', 'external', 'remote', 'favorites']")
  })
})

describe('FNOS-085 团队文件：两条授权路径真实传参', () => {
  it('宿主直调收到标题、确认文案与团队分组，沿用成功/拒绝/取消处理', async () => {
    pickSharedFile.mockResolvedValueOnce({ code: 0, data: ['/vol2/1000/团队目录'] })
    await expect(pickAuthorizedDirectory({ title: '添加', okText: '确认' })).resolves.toEqual({
      status: 'picked', path: '/vol2/1000/团队目录',
    })
    const params = pickSharedFile.mock.calls[0]?.[0] as Record<string, unknown>
    expect(params).toEqual({ title: '添加', okText: '确认', sidebarGroup: GROUPS })
    pickSharedFile.mockResolvedValueOnce({ status: 'error', error: 'access_denied' })
    await expect(pickAuthorizedDirectory({ title: '添加', okText: '确认' })).resolves.toMatchObject({
      status: 'failed', code: 'fnos-authorized-directory-permission-denied',
    })
    pickSharedFile.mockResolvedValueOnce({ status: 'cancel' })
    await expect(pickAuthorizedDirectory({ title: '添加', okText: '确认' })).resolves.toEqual({ status: 'cancelled' })
    expect(pickSharedFile.mock.calls[0]?.[0]?.sidebarGroup).not.toBe(pickSharedFile.mock.calls[1]?.[0]?.sidebarGroup)
  })

  it('独立页用同一清单走授权页，不调用仅宿主可用的直调', async () => {
    standalone = true
    const promise = pickAuthorizedDirectory({ title: '添加', okText: '确认' })
    const outcome = await promise
    expect(outcome).toMatchObject({ status: 'authorization-pending' })
    expect(pickSharedFile).not.toHaveBeenCalled()
    expect(buildAppAuthUrl).toHaveBeenCalledOnce()
    const [method, params] = buildAppAuthUrl.mock.calls[0] as [string, { state: string, sidebarGroup: string[] }]
    expect(method).toBe('pickSharedFile')
    expect(params).toMatchObject({
      appName: 'fn-deepseek-harness', redirectUri: '/app/fn-deepseek-harness/fnos-auth-callback', sidebarGroup: GROUPS,
    })
    expect(params.state.length).toBeGreaterThan(0)
    if (outcome.status === 'authorization-pending') expect(params.state).toBe(outcome.state)
    expect(openURL).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/nas\.invalid\/authorize\?/u), '_blank')
  })

  it('直接调用授权页服务与共用 picker 的参数互相隔离；非网关不伪造授权成功', async () => {
    const first = await openFnosAppAuth(buildAppAuthUrl, openURL, 'first-state', 'nas-web')
    await openFnosAppAuth(buildAppAuthUrl, openURL, 'second-state', 'nas-web')
    expect(first).toMatch(/^https:\/\/nas\.invalid\/authorize\?/u)
    expect(buildAppAuthUrl.mock.calls[0]?.[1]?.sidebarGroup).toEqual(GROUPS)
    expect(buildAppAuthUrl.mock.calls[0]?.[1]?.sidebarGroup).not.toBe(buildAppAuthUrl.mock.calls[1]?.[1]?.sidebarGroup)
    expect(await openFnosAppAuth(buildAppAuthUrl, openURL, 'state', 'non-gateway')).toBeUndefined()
    expect(buildAppAuthUrl).toHaveBeenCalledTimes(2)
  })
})
