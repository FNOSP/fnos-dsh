import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import {
  ZCODE_DETAIL_ID,
  ZCODE_DETAIL_ORDER,
  ZCODE_DETAIL_SLOT,
  ZCODE_PACKAGE_NAME,
  ZCODE_USAGE_ID,
  ZCODE_USAGE_SLOT,
  isZCodeBundleSubject,
} from '../../src/client/services/registration.ts'

describe('座位注册', () => {
  it('设置座位是 plugins.bundle.settings，概览不会渲染设置', async () => {
    expect(ZCODE_DETAIL_SLOT).toBe('plugins.bundle.settings')
    expect(ZCODE_USAGE_SLOT).toBe('conversation.input.right')
    expect(ZCODE_DETAIL_ID).not.toBe(ZCODE_USAGE_ID)

    const client = await readFile(new URL('../../src/client/index.tsx', import.meta.url), 'utf8')
    expect(client).toContain('ctx.slots.inject(ZCODE_DETAIL_SLOT')
    expect(client).toContain('name: ZCODE_DETAIL_SLOT')
    expect(client).not.toContain('plugins.detail.section')
  })

  it('设置区块保持原有唯一 id、order 与 subject 过滤', async () => {
    expect(ZCODE_DETAIL_ID).toBe('zcode-account')
    expect(ZCODE_DETAIL_ORDER).toBe(90)
    expect(isZCodeBundleSubject({ kind: 'bundle', pkg: { name: ZCODE_PACKAGE_NAME } })).toBe(true)
    const client = await readFile(new URL('../../src/client/index.tsx', import.meta.url), 'utf8')
    expect(client).toContain('subject={props.subject}')
    expect(client).not.toContain('plugins.detail.section')
  })

  it('只认本插件组合包的详情页', () => {
    expect(isZCodeBundleSubject({ kind: 'bundle', pkg: { name: ZCODE_PACKAGE_NAME } })).toBe(true)
    expect(isZCodeBundleSubject({ kind: 'bundle', pkg: { name: '@tnnevol/dsh-opencode' } })).toBe(false)
    expect(isZCodeBundleSubject({ kind: 'plugin', pkg: { name: ZCODE_PACKAGE_NAME } })).toBe(false)
    expect(isZCodeBundleSubject({ kind: 'bundle' })).toBe(false)
    expect(isZCodeBundleSubject(undefined)).toBe(false)
  })
})
