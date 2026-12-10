/**
 * 翻译结果的数据库缓存。
 *
 * 早前用 `<DSH_HOME>/connector/translations/*.json` 文件索引；现在统一落到
 * `connector.db` 的 `translation_cache` 表，插件重启与 DSH 重启都能命中，
 * 且不再维护单独的索引文件。
 *
 * 索引关系：
 * - key = sha256(provider + targetLanguage + 原文)；
 * - 主键即 key，查询 O(1)；
 * - 只存译文与元数据，不存原文。
 *
 * @module dsh-connector/host/translation-cache
 */
import { createHash } from 'node:crypto'
import { ConnectorDatabase } from './db/database.ts'

export interface TranslationCacheInput {
  translated: string
  provider: string
  targetLanguage: string
  sourceLength: number
}

/** 计算缓存 key：同一段原文、同一语言、同一提供方才会复用。 */
export function translationCacheKey(provider: string, targetLanguage: string, text: string): string {
  return createHash('sha256').update(`${provider}\u0000${targetLanguage}\u0000${text}`).digest('hex')
}

export class TranslationCache {
  private migrated: Promise<void> | undefined

  constructor(private readonly database: ConnectorDatabase = new ConnectorDatabase()) {}

  private async ensureMigrated(): Promise<void> {
    if (this.migrated === undefined) this.migrated = this.database.migrate()
    await this.migrated
  }

  async get(key: string): Promise<string | undefined> {
    await this.ensureMigrated()
    return await this.database.getTranslation(key)
  }

  async set(key: string, input: TranslationCacheInput): Promise<void> {
    await this.ensureMigrated()
    await this.database.putTranslation({
      key,
      provider: input.provider,
      targetLanguage: input.targetLanguage,
      sourceLength: input.sourceLength,
      translated: input.translated,
    })
  }
}
