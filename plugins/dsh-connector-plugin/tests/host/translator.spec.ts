import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { splitForTranslator, TranslatorBridge } from '../../src/host/translator.ts'
import { TranslationCache, translationCacheKey } from '../../src/host/translation-cache.ts'
import { ConnectorDatabase } from '../../src/host/db/database.ts'

describe('翻译桥', () => {
  it('未挂载 translator 服务时返回 undefined，不发起翻译', async () => {
    const bridge = new TranslatorBridge()
    expect(bridge.available).toBe(false)
    await expect(bridge.translate('Hello world')).resolves.toBeUndefined()
  })

  it('挂载后按服务上限拆分长文本并逐段翻译', async () => {
    const calls: Array<{ text: string; targetLanguage: string }> = []
    const dir = await mkdtemp(join(tmpdir(), 'dsh-connector-translator-'))
    const bridge = new TranslatorBridge(new TranslationCache(new ConnectorDatabase(join(dir, 'connector.db'))))
    bridge.attach({
      maxTextChars: 200,
      resolve: request => request,
      translate: async (spec) => {
        const request = spec as { text: string; targetLanguage: string }
        calls.push(request)
        return `译:${request.text.length}`
      },
    })
    const sentence = 'This sentence exists to make the paragraph longer than the service limit. '
    const text = `${sentence.repeat(4).trim()}\n\n${sentence.repeat(4).trim()}`
    const result = await bridge.translate(text)
    expect(result).toBeDefined()
    expect(calls.length).toBeGreaterThan(1)
    expect(calls.every(call => call.text.length <= 200)).toBe(true)
    expect(calls.every(call => call.targetLanguage === 'zh-CN')).toBe(true)
  })

  it('拆分不丢字符：重新拼接后与原文一致（仅差空白）', () => {
    const text = 'Alpha beta gamma. Delta epsilon zeta.\n\nEta theta iota.'
    const chunks = splitForTranslator(text, 12)
    expect(chunks.join(' ').replace(/\s+/g, ' ').trim()).toBe(text.replace(/\s+/g, ' ').trim())
  })
})

describe('翻译缓存', () => {
  it('写入后可从 SQLite 读回', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-connector-cache-'))
    const database = new ConnectorDatabase(join(dir, 'connector.db'))
    await database.migrate()
    const cache = new TranslationCache(database)
    const key = translationCacheKey('bing', 'zh-CN', 'Hello world')
    await cache.set(key, { translated: '你好，世界', provider: 'bing', targetLanguage: 'zh-CN', sourceLength: 11 })
    await expect(cache.get(key)).resolves.toBe('你好，世界')
    await database.destroy()
  })

  it('key 由提供方、目标语言与原文共同决定', () => {
    const a = translationCacheKey('bing', 'zh-CN', 'hello')
    const b = translationCacheKey('google', 'zh-CN', 'hello')
    const c = translationCacheKey('bing', 'en', 'hello')
    const d = translationCacheKey('bing', 'zh-CN', 'hello world')
    expect(new Set([a, b, c, d]).size).toBe(4)
  })

  it('未命中返回 undefined', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-connector-cache-'))
    const cache = new TranslationCache(new ConnectorDatabase(join(dir, 'connector.db')))
    await expect(cache.get('missing')).resolves.toBeUndefined()
  })
})
