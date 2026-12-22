import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * FNOS-001-10：工作区快捷入口的目录名气泡。
 *
 * 与输入卡片选择器（FNOS-034）保持同一套约定：省略号和气泡都交给 Semi
 * `Typography.Text` 的 `ellipsis`，由它内部的 `isOverflowed` 判断文本是否真的
 * 被截断（`noExpandText && overflowed && showTooltip`）。要防的回归是：
 *
 *  1. 有人再手写 `scrollWidth` 或自建 `trigger: 'custom'` 的 Tooltip——
 *     那样放得下的目录名也会弹气泡；
 *  2. 有人把原生 `title` 挂回菜单项——系统提示同样不区分是否省略；
 *  3. 气泡层级掉到下拉菜单（zIndex 10000）下面，被菜单挡住。
 */

const SHORTCUT = readFileSync(
  new URL('../../src/client/shortcuts/workspace-authorized-shortcut.ts', import.meta.url),
  'utf8',
)
const PICKER = readFileSync(new URL('../../src/components/FnosAuthorizedPicker.tsx', import.meta.url), 'utf8')

/**
 * 去掉注释后再做反向断言：源码注释里会解释「为什么不再自己量 scrollWidth」，
 * 直接匹配全文会把这些说明误判成还在用旧写法。
 */
const SHORTCUT_CODE = SHORTCUT
  .replaceAll(/\/\*[\s\S]*?\*\//gu, '')
  .replaceAll(/^\s*\/\/.*$/gmu, '')

describe('工作区快捷入口复用独立授权目录选择器（FNOS-072）', () => {
  it('入口改为打开新的通用选择器，不再用 Dropdown 菜单列顶层目录', () => {
    expect(SHORTCUT).toContain('FnosAuthorizedPicker')
    expect(SHORTCUT).not.toContain('DshDropdown')
    expect(SHORTCUT).not.toContain('requestAuthorizedDirectories')
    expect(SHORTCUT).not.toContain('SemiDropdownMenu')
  })

  it('只能选择文件夹、单选，并保留自动授权入口与右键菜单', () => {
    expect(SHORTCUT).toContain("selectionMode: 'single'")
    expect(SHORTCUT).toContain("selectionType: 'folder'")
    expect(SHORTCUT).toContain('showAuthorizeButton: true')
    expect(SHORTCUT).toContain('allowContextMenu: true')
    expect(SHORTCUT).not.toContain('TreeSelect')
  })

  it('选中目录后回填官方路径输入并走原 Enter 提交流程', () => {
    expect(SHORTCUT).toContain('fillAfterOpening(dialog, selection.path)')
    expect(SHORTCUT).toContain('function submitPathInput')
    expect(SHORTCUT).toContain('submitAfterInputUpdate(dialog)')
    expect(SHORTCUT).toContain('setControlledInputValue')
    expect(SHORTCUT).not.toContain('input.blur()')
    expect(SHORTCUT).not.toContain('new KeyboardEvent')
  })

  it('点击浮层不夺走官方路径编辑的焦点', () => {
    expect(SHORTCUT).toContain('onMouseDown')
    expect(SHORTCUT).toContain('event.preventDefault()')
  })

  it('工作区选择器浮层的层级高于官方弹框，右键菜单等 Portal 子层又高于选择器', () => {
    expect(SHORTCUT).toContain('zIndex: WORKSPACE_PICKER_Z_INDEX')
    expect(SHORTCUT).not.toContain('zIndex: 10000')
    const layers = readFileSync(new URL('../../src/client/picker-layers.ts', import.meta.url), 'utf8')
    expect(layers).toContain('WORKSPACE_PICKER_Z_INDEX = 10000')
    // 右键菜单、Modal、Popconfirm、Tooltip 必须严格递增，才能压住工作区选择器。
    const values = ['WORKSPACE_PICKER_Z_INDEX = 10000', '+ 10', '+ 20', '+ 30', '+ 40']
    let last = -1
    for (const token of values) { const i = layers.indexOf(token); expect(i).toBeGreaterThan(last); last = i }
  })

  it('工作区浮层的外点关闭豁免 Portal 出来的菜单/弹框，并由 onFloatingChange 让路', () => {
    expect(SHORTCUT).toContain('onFloatingChange: setFloatingOpen')
    expect(SHORTCUT).toMatch(/if \(!open \|\| floatingOpen\) return/u)
    expect(SHORTCUT).toContain('.dsh-fnos-path-context-menu')
    expect(SHORTCUT).toContain('.dsh-fnos-create-dialog')
    expect(SHORTCUT).toContain('.semi-popconfirm')
    expect(SHORTCUT).toContain('.semi-modal-wrap')
  })

  it('省略与气泡仍由 Semi Typography 的 ellipsis 承载，不手写宽度判断', () => {
    expect(PICKER).toContain('Typography.Text')
    expect(PICKER).toContain('ellipsis={{ showTooltip: { opts: { zIndex: PICKER_TOOLTIP_Z_INDEX } }, rows: 1 }}')
    expect(SHORTCUT_CODE).not.toContain('scrollWidth')
    expect(SHORTCUT_CODE).not.toContain('setVisible')
    expect(SHORTCUT_CODE).not.toContain("trigger: 'custom'")
    expect(SHORTCUT_CODE).not.toContain('textOverflow')
  })
})
