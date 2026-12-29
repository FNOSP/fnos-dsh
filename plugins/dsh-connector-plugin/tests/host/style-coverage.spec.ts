import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')
const client = readFileSync(join(root, 'src/client/index.tsx'), 'utf8')
const scss = readFileSync(join(root, 'src/styles/index.scss'), 'utf8')

/** 从客户端源码里抽出所有 `dsh-connector-*` 类名。 */
function classNamesIn(source: string): Set<string> {
  const names = new Set<string>()
  for (const match of source.matchAll(/['"`](dsh-connector-[a-z0-9-]+)['"`]/gi)) {
    if (match[1] !== undefined) names.add(match[1])
  }
  return names
}

/**
 * 样式覆盖守卫。
 *
 * 背景：一轮样式重排曾整段删掉蒙层、开关、骨架等规则，但 JSX 里的类名还在，
 * 组件照常渲染、只是没有样式——肉眼很难发现（实际发过两次）。
 * 这里断言每个被使用的类名都能在 SCSS 里找到，漏删会直接失败。
 *
 * 例外：纯语义/测试钩子类的类名允许不写样式，显式列出而不是静默放过。
 */
const ALLOWED_WITHOUT_STYLE = new Set<string>([
  'dsh-connector-root',
])

describe('样式覆盖', () => {
  it('客户端使用的每个 dsh-connector-* 类名都有对应样式', () => {
    const missing: string[] = []
    for (const name of classNamesIn(client)) {
      if (ALLOWED_WITHOUT_STYLE.has(name)) continue
      if (!scss.includes(`.${name}`)) missing.push(name)
    }
    expect(missing).toEqual([])
  })

  it('蒙层与抽屉底色规则存在', () => {
    // 这两条曾整段丢失，导致浮层完全没有蒙层；单独钉住。
    expect(scss).toContain('.semi-sidesheet-mask')
    expect(scss).toContain('.semi-sidesheet-inner')
    expect(scss).toMatch(/color-mix\(in srgb, var\(--dsw-alias-label-primary\) 50%, transparent\)/)
  })

  it('开关透明 input 定位在 label 内，避免聚焦时滚出视口', () => {
    // 真实鼠标点击会聚焦透明 checkbox。label 缺少定位上下文时，浏览器
    // 会把它滚进外层 overflow:hidden 容器，导致 DOM 还在但整页白屏。
    const switchBlock = scss.slice(scss.indexOf('.dsh-connector-switch {'), scss.indexOf('.dsh-connector-switch-track {'))
    expect(switchBlock).toMatch(/position:\s*relative/)
    expect(switchBlock).toMatch(/inset:\s*0/)
    expect(switchBlock).toMatch(/width:\s*100%/)
    expect(switchBlock).toMatch(/height:\s*100%/)
  })

  it('客户端没有内联 maskStyle 覆盖样式表', () => {
    // 内联样式优先级更高，写了就会让样式表里的蒙层改动失效。
    expect(client).not.toContain('maskStyle')
  })
})
