import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

/**
 * React 19 下 Semi 的命令式浮层（Toast / Notification / Modal.confirm）靠
 * `semiGlobal.config.createRoot` 渲染；不注入时控制台报
 * `[Semi UI] createRoot is not available`，浮层静默不出现。
 *
 * 这个 bug 只在真机上暴露过一次：本地 DSH Web 与 Desktop 都正常，NAS 上点
 * 「复制 Session ID」才报错——因为那条路径走的是插件自己的 Toast。守卫放在
 * 共享半包层，任何消费方（六个插件）都不必各自记得加这一行。
 */
describe('Semi UI React 19 adapter', () => {
  it('半包层入口先注入 createRoot 适配器，再导出组件', async () => {
    const index = await readFile(new URL('../src/index.ts', import.meta.url), 'utf8')
    const firstStatement = index.trimStart().split('\n')[0]
    expect(firstStatement).toBe("import './react19-adapter.ts'")
    // 必须在第一个组件导出之前，否则消费方可能先用到 Semi 组件。
    expect(index.indexOf("import './react19-adapter.ts'")).toBeLessThan(index.indexOf('export {'))
  })

  it('适配器只依赖 Semi 官方 react19-adapter，不自行改 semiGlobal', async () => {
    const adapter = await readFile(new URL('../src/react19-adapter.ts', import.meta.url), 'utf8')
    expect(adapter).toContain("import '@douyinfe/semi-ui/react19-adapter'")
    // 自建 semiGlobal 注入会随 Semi 内部结构变化而失效，统一用官方入口。
    expect(adapter).not.toContain('semiGlobal')
  })
})
