import { afterEach, describe, expect, it, vi } from 'vitest'

import { isVersionPublished } from '../src/core/npm-registry.js'

/**
 * 官方 npm registry 的精确版本存在性查询。
 *
 * `--skip-existing` 依赖它区分「已发布应跳过」与「未发布可发布」；任何网络或非
 * 200/404 状态都不能被当成「未发布」，否则一次抖动就会去重复发布已存在的版本。
 */
describe('isVersionPublished', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('HTTP 200 表示该精确版本已存在', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(isVersionPublished('@tnnevol/dsh-fnos', '10.0.1')).resolves.toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://registry.npmjs.org/%40tnnevol%2Fdsh-fnos/10.0.1')
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect((init.headers as Record<string, string>).accept).toBe('application/json')
  })

  it('HTTP 404 表示该版本尚未发布', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })))

    await expect(isVersionPublished('@tnnevol/dsh-fnos', '10.1.33')).resolves.toBe(false)
  })

  it('其它 HTTP 状态（如 401/503）抛出而不是判为未发布', async () => {
    for (const status of [401, 503]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status })))
      await expect(isVersionPublished('@tnnevol/dsh-fnos', '10.1.33'))
        .rejects.toThrow(new RegExp(`HTTP ${status}`, 'u'))
    }
  })

  it('网络异常或超时抛出并带包名版本号', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))

    await expect(isVersionPublished('@tnnevol/dsh-fnos', '10.1.33'))
      .rejects.toThrow(/无法查询 npm registry 上的 @tnnevol\/dsh-fnos@10\.1\.33：fetch failed/u)
  })
})
