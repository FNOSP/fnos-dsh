import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installSemiDshTheme, SEMI_DSH_THEME_ATTRIBUTE } from '../src/theme.ts'

const THEME_SCSS = readFileSync(new URL('../src/theme.scss', import.meta.url), 'utf8')
const DISABLED_SECTION = THEME_SCSS.slice(THEME_SCSS.indexOf('/* Disabled buttons use DSH semantic tokens'))
const SELECT_SECTION = THEME_SCSS.slice(THEME_SCSS.indexOf('/* ---------- 下拉选择（Select）'))
const SELECT_RULES = SELECT_SECTION.replace(/\/\*[\s\S]*?\*\//gu, '')

function createAttributeTarget() {
  const attributes = new Map<string, string>()
  return {
    getAttribute: (name: string) => attributes.get(name) ?? null,
    hasAttribute: (name: string) => attributes.has(name),
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    removeAttribute: (name: string) => attributes.delete(name),
  }
}

describe('DSH Semi UI theme bridge', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('installs the scoped marker and maps the DSH theme to Semi', () => {
    const body = createAttributeTarget()
    const fakeDocument = {
      body,
      head: { querySelectorAll: vi.fn(() => []) },
    }
    vi.stubGlobal('document', fakeDocument)

    const dispose = installSemiDshTheme()

    expect(body.getAttribute(SEMI_DSH_THEME_ATTRIBUTE)).toBe('')
    expect(body.getAttribute('theme-mode')).toBe('light')

    dispose()
    expect(body.getAttribute(SEMI_DSH_THEME_ATTRIBUTE)).toBeNull()
    expect(body.getAttribute('theme-mode')).toBeNull()
  })

  it('does nothing when called outside a browser document', () => {
    vi.stubGlobal('document', undefined)
    expect(() => installSemiDshTheme()).not.toThrow()
  })
})

describe('DSH Semi UI button disabled variants', () => {
  it('covers every theme variant with semantic disabled tokens', () => {
    expect(DISABLED_SECTION.length).toBeGreaterThan(500)
    // 统一灰态规则作用于所有 type/theme，并排除 loading 态。
    expect(DISABLED_SECTION).toContain('.semi-button.semi-button-disabled:not(.semi-button-loading)')
    expect(DISABLED_SECTION).toContain('color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-layer-3))')
    expect(DISABLED_SECTION).toContain('var(--dsw-alias-label-tertiary)')
    expect(DISABLED_SECTION).toContain('opacity: 1')
    // solid 走通用规则；light/outline/borderless 各自保留形状并跟随同一套语义色。
    for (const variant of ['light', 'borderless', 'outline']) {
      expect(DISABLED_SECTION).toContain(`.semi-button.semi-button-disabled.semi-button-${variant}:not(.semi-button-loading)`)
    }
    // 禁用态不写死颜色，也不给 loading 态叠灰色。
    expect(DISABLED_SECTION).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u)
    expect(DISABLED_SECTION).not.toMatch(/rgba?\(/u)
    expect(DISABLED_SECTION).not.toMatch(/\.semi-button-disabled\s*\{/u)
    // 悬停/激活/聚焦都不改变禁用态，避免恢复成 Semi 默认的浅灰底。
    for (const state of [':hover', ':active', ':focus-visible']) {
      expect(DISABLED_SECTION).toContain(`:not(.semi-button-loading)${state}`)
    }
  })

  it('keeps loading buttons out of the disabled treatment', () => {
    // 执行中的按钮只传 loading，不传 disabled：Semi 仅在 loading && !disabled 时转 IconButton，
    // 并加上 semi-button-loading；主题规则不得把 loading 态灰掉。
    expect(DISABLED_SECTION).toContain(':not(.semi-button-loading)')
    // 所有选择器都通过 :not(.semi-button-loading) 排除加载态，没有单独针对 loading 的灰化规则。
    expect(DISABLED_SECTION.match(/\.semi-button-loading\)/gu)?.length).toBeGreaterThan(0)
  })
})

describe('DSH Semi UI select theme', () => {
  it('hides unselected option ticks and shows only the selected tick', () => {
    expect(SELECT_SECTION.length).toBeGreaterThan(200)
    expect(SELECT_SECTION).toContain(
      'body[data-dsh-semi-theme] .semi-select-option .semi-select-option-icon',
    )
    expect(SELECT_SECTION).toContain(
      'body[data-dsh-semi-theme] .semi-select-option .semi-select-option-icon svg',
    )
    expect(SELECT_SECTION).toContain('color: transparent;')
    expect(SELECT_SECTION).toContain(
      'body[data-dsh-semi-theme] .semi-select-option.semi-select-option-selected .semi-select-option-icon',
    )
    expect(SELECT_SECTION).toContain('color: var(--dsw-alias-label-primary);')
    // 不能再用 !important 或硬编码颜色压平 Semi 的两态规则。
    expect(SELECT_RULES).not.toContain('!important')
    expect(SELECT_RULES).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u)
    expect(SELECT_RULES).not.toMatch(/rgba?\(/u)
  })

  it('distinguishes selected rows with a semantic background across hover/focus', () => {
    expect(SELECT_SECTION).toContain(
      'body[data-dsh-semi-theme] .semi-select-option.semi-select-option-selected.semi-select-option-focused',
    )
    expect(SELECT_SECTION).toContain(
      'body[data-dsh-semi-theme] .semi-select-option.semi-select-option-selected:hover',
    )
    expect(SELECT_SECTION).toContain('background: var(--dsw-alias-interactive-bg-active);')
  })

  it('aligns select heights with the shared input control tokens', () => {
    expect(SELECT_SECTION).toContain('body[data-dsh-semi-theme] .semi-select {')
    expect(SELECT_SECTION).toContain('height: 32px;')
    expect(SELECT_SECTION).toContain('body[data-dsh-semi-theme] .semi-select.semi-select-small {')
    expect(SELECT_SECTION).toContain('height: 24px;')
    expect(SELECT_SECTION).toContain('line-height: 24px;')
  })

  it('scopes every new select selector under the DSH theme bridge', () => {
    const selectors = SELECT_RULES
      .split('}')
      .map(block => block.split('{')[0] ?? '')
      .flatMap(list => list.split(','))
      .map(selector => selector.trim())
      .filter(Boolean)
    expect(selectors.length).toBeGreaterThan(0)
    for (const selector of selectors)
      expect(selector.startsWith('body[data-dsh-semi-theme]')).toBe(true)
  })
})
