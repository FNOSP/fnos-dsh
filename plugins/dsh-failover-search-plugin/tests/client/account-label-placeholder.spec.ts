import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { de } from '../../src/client/locales.de.ts'
import { es } from '../../src/client/locales.es.ts'
import { fr } from '../../src/client/locales.fr.ts'
import { it as itLocale } from '../../src/client/locales.it.ts'
import { ja } from '../../src/client/locales.ja.ts'
import { ko } from '../../src/client/locales.ko.ts'
import { ru } from '../../src/client/locales.ru.ts'
import { en, formatLabelPlaceholder, labelPlaceholderKey, zh } from '../../src/client/locales.ts'
import type { UsageLocaleKey } from '../../src/client/locales.ts'

/** 读取配置区组件源码。 */
async function readConfigSection(): Promise<string> {
  return await readFile(new URL('../../src/client/config-section.tsx', import.meta.url), 'utf8')
}

/** 九种语言包，键名与运行时注册的字典一致。 */
const packs: readonly { readonly name: string, readonly values: Readonly<Record<UsageLocaleKey, string>> }[] = [
  { name: 'zh', values: zh },
  { name: 'en', values: en },
  { name: 'de', values: de },
  { name: 'es', values: es },
  { name: 'fr', values: fr },
  { name: 'it', values: itLocale },
  { name: 'ja', values: ja },
  { name: 'ko', values: ko },
  { name: 'ru', values: ru },
]

/** 三个 placeholder 键。 */
const placeholderKeys: readonly UsageLocaleKey[] = [
  'accountLabelPlaceholderTinyfish',
  'accountLabelPlaceholderTavily',
  'accountLabelPlaceholder',
]

describe('FNOS-061-01 备注名 placeholder 跟随账号序号', () => {
  it('九种语言的模板都带 {index} 占位符，不再写死 -1', () => {
    for (const { name, values } of packs) {
      for (const key of placeholderKeys) {
        expect(values[key], `${name}.${key}`).toContain('{index}')
        expect(values[key], `${name}.${key}`).not.toMatch(/-1'?$/u)
      }
    }
  })

  it('按平台与序号渲染出对应的示例', () => {
    for (const { name, values } of packs) {
      const tinyfish = formatLabelPlaceholder(values[labelPlaceholderKey('tinyfish')], 3)
      const tavily = formatLabelPlaceholder(values[labelPlaceholderKey('tavily')], 2)
      const unknown = formatLabelPlaceholder(values[labelPlaceholderKey('other')], 4)
      expect(tinyfish, name).toContain('tinyfish-3')
      expect(tinyfish, name).not.toContain('{index}')
      expect(tavily, name).toContain('tavily-2')
      expect(tavily, name).not.toContain('tinyfish')
      expect(unknown, name).toContain('platform-4')
    }
  })

  it('序号 1、2、3 各自渲染，不会互相串号', () => {
    const template = zh.accountLabelPlaceholderTinyfish
    expect(formatLabelPlaceholder(template, 1)).toContain('tinyfish-1')
    expect(formatLabelPlaceholder(template, 2)).toContain('tinyfish-2')
    expect(formatLabelPlaceholder(template, 12)).toContain('tinyfish-12')
  })

  it('配置区的两处接线：新增行用「已有数量 + 1」，编辑行用该行序号', async () => {
    const source = await readConfigSection()

    // 新增行：accounts.length + 1（不是写死的 1，也不是最后一行下标）。
    expect(source).toMatch(/formatLabelPlaceholder\(t\(labelPlaceholderKey\(platform\)\), accounts\.length \+ 1\)/u)
    // 编辑行：index + 1（从 0 开始的 map 下标换算成行号）。
    expect(source).toMatch(/formatLabelPlaceholder\(t\(labelPlaceholderKey\(platform\)\), index \+ 1\)/u)
  })
})