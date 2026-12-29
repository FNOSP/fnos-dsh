import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

describe('dsh-fnos DSH 0.1.7 settings migration', () => {
  it('uses SettingsForms on Host and does not use removed settings APIs', async () => {
    const host = await readFile(new URL('../../src/index.ts', import.meta.url), 'utf8')
    const routes = await readFile(new URL('../../src/host/gateway-proxy-routes.ts', import.meta.url), 'utf8')

    expect(host).toContain('ctx.settings.describe()')
    expect(host).not.toContain('ctx.settings.register')
    expect(host).not.toContain('ctx.settings.get')
    expect(routes).toContain('settings.describe()')
    expect(routes).toContain('settings.update(')
    expect(routes).not.toContain('SettingsScope')
  })

  it('uses ConfigForms on Client and registers no plugin-detail settings block', async () => {
    const client = await readFile(new URL('../../src/client/index.ts', import.meta.url), 'utf8')
    const persistence = await readFile(new URL('../../src/client/services/theme-persistence.ts', import.meta.url), 'utf8')

    expect(client).toContain('configForms')
    // 授权目录与依赖修复在侧栏打开的飞牛设置弹框中，不再注册到插件详情页座位；
    // 设置 tab 的 `plugins.bundle.settings` 也不应出现，避免同一份配置出现双入口。
    expect(client).not.toContain("ctx.slots.inject('plugins.detail.section'")
    expect(client).not.toContain("ctx.slots.inject('plugins.bundle.settings'")
    expect(client).not.toContain('settings.plugins.tab')
    expect(client).not.toContain('settingsScope')
    expect(client).not.toContain('settings.plugin.item')
    expect(persistence).not.toContain('SettingsScope')
  })
})
