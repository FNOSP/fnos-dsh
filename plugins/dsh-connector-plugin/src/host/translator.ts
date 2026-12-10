/**
 * 翻译桥：把 `@deepseek-ai/dsh-experimental-translator` 暴露的 `translator`
 * 服务包装成本插件的可选能力。
 *
 * 关键约束：翻译插件是**可选**的。只有它启用（Cordis 服务存在）时才注册；
 * 没有启用时所有接口返回 `available: false`，界面直接不显示翻译，不报错。
 *
 * @module dsh-connector/host/translator
 */

import { TranslationCache, translationCacheKey } from './translation-cache.ts'

/** translator 服务的最小结构（避免依赖可选包的类型）。 */
export interface TranslatorFace {
  maxTextChars: number
  resolve(request: {
    text: string
    targetLanguage: string
    sourceLanguage?: string
    provider?: string
    sessionId?: string
  }): unknown
  translate(spec: unknown, signal?: AbortSignal): Promise<string>
}

/** 单次请求允许翻译的最大字符数：超出直接拒绝，避免把整本书丢给翻译服务。 */
const MAX_REQUEST_CHARS = 60_000

export class TranslatorBridge {
  private face: TranslatorFace | undefined

  constructor(private readonly cache: TranslationCache = new TranslationCache()) {}

  /** 翻译插件启用时由 `ctx.inject` 回调挂入。 */
  attach(face: TranslatorFace): void {
    this.face = face
  }

  /** 翻译插件卸载时摘除。 */
  detach(): void {
    this.face = undefined
  }

  /** 服务是否可用（即翻译插件是否启用并完成加载）。 */
  get available(): boolean {
    return this.face !== undefined
  }

  get maxTextChars(): number {
    return this.face?.maxTextChars ?? 0
  }

  /**
   * 翻译一段文本。
   *
   * @returns 翻译结果；服务未启用或文本不是可翻译内容时返回 `undefined`。
   */
  async translate(text: string, targetLanguage = 'zh-CN'): Promise<string | undefined> {
    const face = this.face
    if (face === undefined) return undefined
    const trimmed = text.trim()
    if (trimmed === '' || trimmed.length > MAX_REQUEST_CHARS) return undefined

    // 先解析出提供方（不发送文本），把提供方纳入缓存身份，换提供方不会误用旧译文。
    const probe = face.resolve({ text: 'x', targetLanguage }) as { provider?: string }
    const provider = typeof probe.provider === 'string' ? probe.provider : 'unknown'
    const key = translationCacheKey(provider, targetLanguage, trimmed)

    const cached = await this.cache.get(key)
    if (cached !== undefined) return cached

    const chunks = splitForTranslator(trimmed, Math.max(200, face.maxTextChars))
    const parts: string[] = []
    for (const chunk of chunks) {
      const spec = face.resolve({ text: chunk, targetLanguage })
      parts.push(await face.translate(spec))
    }
    const translated = parts.join('\n\n')
    await this.cache.set(key, {
      translated,
      provider,
      targetLanguage,
      sourceLength: trimmed.length,
    })
    return translated
  }
}

/**
 * 按段落/句子把长文本拆到服务上限以内。
 *
 * 翻译服务有 `maxTextChars` 硬限制，直接传长描述会抛 TRANSLATION_TEXT_LIMIT。
 */
export function splitForTranslator(text: string, limit: number): string[] {
  if (text.length <= limit) return [text]

  const chunks: string[] = []
  let current = ''
  const flush = (): void => {
    if (current !== '') {
      chunks.push(current)
      current = ''
    }
  }

  for (const paragraph of text.split(/\n{2,}/)) {
    if (paragraph.length <= limit - current.length - (current === '' ? 0 : 2)) {
      current = current === '' ? paragraph : `${current}\n\n${paragraph}`
      continue
    }
    flush()
    if (paragraph.length <= limit) {
      current = paragraph
      continue
    }
    // 超长段落再按句子切；句子仍超长时按空格兜底。
    for (const sentence of paragraph.split(/(?<=[.!?。！？])\s+/)) {
      if (sentence.length <= limit - current.length) {
        current = current === '' ? sentence : `${current} ${sentence}`
        continue
      }
      flush()
      if (sentence.length <= limit) {
        current = sentence
        continue
      }
      for (const word of sentence.split(/\s+/)) {
        if (word.length > limit) {
          flush()
          chunks.push(word.slice(0, limit))
          current = word.slice(limit)
          continue
        }
        if (word.length <= limit - current.length - (current === '' ? 0 : 1)) {
          current = current === '' ? word : `${current} ${word}`
        } else {
          flush()
          current = word
        }
      }
    }
  }
  flush()
  return chunks
}
