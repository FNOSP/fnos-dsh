import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

/** 读取插件客户端入口源码（运行时解析路径，不写死本机绝对路径）。 */
async function readClientEntry(): Promise<string> {
  return await readFile(new URL('../../src/client/index.tsx', import.meta.url), 'utf8')
}

describe('FNOS-010-04 设置 tab 座位契约', () => {
  it('全部界面只挂在设置 tab 的 plugins.bundle.settings（概览 tab 不渲染设置）', async () => {
    const source = await readClientEntry()

    // 上游只在设置 tab 中渲染 plugins.bundle.settings；旧 plugins.detail.section
    // 位于 tab 面板之外，会让设置同时出现在设置与概览。
    expect(source).toContain("inject('plugins.bundle.settings'")
    expect(source).toContain("name: 'plugins.bundle.settings'")
    expect(source).not.toContain("inject('plugins.bundle.config'")
    expect(source).not.toContain('plugins.detail.section')
  })

  it('list 座位必须自带 id（座位要求）且不声明 inject（owner props 由页面传入）', async () => {
    const source = await readClientEntry()

    expect(source).toMatch(/name: 'plugins\.bundle\.settings',\s*\n\s*id: 'dsh-failover-search',\s*\n\s*order: 70/u)
  })

  it('设置 tab 的 list 座位仍按 subject 过滤，避免串到别的插件详情页', async () => {
    const source = await readClientEntry()

    // 不是本插件的组合包就返回 null，否则界面会出现在别的插件详情页上。
    expect(source).toMatch(/subject/u)
    expect(source).toContain('FAILOVER_PACKAGE_NAME')
  })

  it('配置表单经 configForms 按入口 id 取得（与座位无关）', async () => {
    const source = await readClientEntry()

    // 换座位不影响写入路径：同一份共享表单，读写仍走官方 mutate。
    expect(source).toContain('configForms')
    expect(source).toContain('FAILOVER_SETTINGS_NAMESPACE')
  })
})
