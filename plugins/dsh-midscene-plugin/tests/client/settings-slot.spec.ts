import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

const CLIENT = new URL('../../src/client/index.tsx', import.meta.url)

/** 读取 Midscene 客户端入口源码。 */
async function readClient(): Promise<string> {
  return await readFile(CLIENT, 'utf8')
}

describe('Midscene 设置 tab 座位契约', () => {
  it('只注册 plugins.bundle.settings，不在概览 tab 渲染设置区块', async () => {
    const client = await readClient()
    // 上游只在插件详情页的设置 tab 内渲染该座位；detail.section 位于两个 tab 面板
    // 之外，会让设置同时出现在「设置」和「概览」。
    expect(client).toContain("ctx.slots.inject('plugins.bundle.settings'")
    expect(client).toContain("name: 'plugins.bundle.settings'")
    expect(client).not.toContain("ctx.slots.inject('plugins.bundle.config'")
    expect(client).not.toContain('plugins.detail.section')
  })

  it('保持既有唯一 id、order 与按 subject 过滤', async () => {
    const client = await readClient()
    expect(client).toMatch(/id: 'dsh-midscene',\s*\n\s*order: 60/u)
    expect(client).toContain('props.subject === undefined')
    expect(client).toContain("props.subject.kind !== 'bundle'")
    expect(client).toContain("props.subject.pkg?.name !== MIDSCENE_PACKAGE_NAME")
    expect(client).toContain('<MidsceneSettingsSection t={t} load={load} update={update} />')
  })
})
