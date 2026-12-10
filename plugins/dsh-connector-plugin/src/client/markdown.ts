/**
 * 详情「概述」的 Markdown 渲染与翻译。
 *
 * 这里刻意不手写 Markdown 解析：
 * - `marked` 负责 Markdown → token → HTML（GFM 表格/删除线等由它处理）；
 * - `DOMPurify` 负责把渲染结果消毒，避免技能文档里的 HTML 注入；
 * - `Prism` 负责代码块的高亮语法切分，用它识别 `comment` token 来翻译注释，
 *   而不是自己写正则猜哪种语言怎么注释；
 * - `p-limit` 控制并发，避免整篇文档几十个片段同时打翻译服务。
 *
 * 翻译策略：
 * - 代码块本身不翻译，只翻译其中的注释（Prism 识别）；
 * - 行内代码不翻译；
 * - 其余文本按 token 翻译，保留粗体/链接等结构。
 *
 * @module dsh-connector/client/markdown
 */
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import pLimit from 'p-limit'
import Prism from 'prismjs'
import { frontmatterExtension, renderFrontmatterBlocks } from 'marked-frontmatter'
import 'prismjs/components/prism-bash'
import 'prismjs/components/prism-json'
import 'prismjs/components/prism-markdown'
import 'prismjs/components/prism-python'
import 'prismjs/components/prism-typescript'
import 'prismjs/components/prism-yaml'

export type TranslateText = (text: string) => Promise<string | undefined>

const TRANSLATE_CONCURRENCY = 6
/** 翻译服务的并发闸门：整篇文档共享，避免瞬时打爆外部接口。 */
const limit = pLimit(TRANSLATE_CONCURRENCY)

// YAML/JSON frontmatter：交给 marked-frontmatter 渲染为树表，而不是当正文段落。
marked.use({ extensions: [frontmatterExtension as never] })
export { renderFrontmatterBlocks }

const LANGUAGE_ALIASES: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  py: 'python',
  md: 'markdown',
}

/** 渲染 Markdown 为可安全插入 DOM 的 HTML。 */
export function renderMarkdown(markdown: string): string {
  const html = marked.parse(markdown, { gfm: true, async: false }) as string
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } })
}

/**
 * 翻译 Markdown 并返回 HTML。
 *
 * 返回的 HTML 可直接渲染为预览；调用方负责在「原文 / 译文」之间切换。
 */
export async function translateMarkdown(markdown: string, translate: TranslateText): Promise<string> {
  const tokens = marked.lexer(markdown, { gfm: true }) as unknown as MarkdownToken[]
  // 只在这里包一次限流；递归调用只透传，避免父子任务互相占槽。
  await translateBlocks(tokens, limited(translate))
  const html = marked.parser(tokens as never, { gfm: true }) as string
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true } })
}

interface MarkdownToken {
  type: string
  text?: string
  lang?: string
  tokens?: MarkdownToken[]
  items?: MarkdownToken[]
  header?: MarkdownCell[]
  rows?: MarkdownCell[][]
}

interface MarkdownCell {
  text?: string
  tokens?: MarkdownToken[]
}

/** 只对真正的翻译请求限流，递归本身不限流（否则父子任务互相占槽会死锁）。 */
function limited(translate: TranslateText): TranslateText {
  return text => limit(() => translate(text))
}

async function translateBlocks(tokens: MarkdownToken[], translate: TranslateText): Promise<void> {
  await Promise.all(tokens.map(async (token) => {
    switch (token.type) {
      case 'code':
        token.text = await translateCodeComments(token.text ?? '', token.lang, translate)
        return
      case 'paragraph':
      case 'heading':
      case 'text':
        if (token.tokens !== undefined) await translateInline(token.tokens, translate)
        else if (token.text !== undefined) token.text = await translate(token.text) ?? token.text
        return
      case 'list': {
        for (const item of token.items ?? []) await translateBlocks(item.tokens ?? [], translate)
        break
      }
      case 'blockquote':
        await translateBlocks(token.tokens ?? [], translate)
        return
      case 'table':
        for (const cell of [...(token.header ?? []), ...(token.rows ?? []).flat()]) {
          await translateInline(cell.tokens ?? [], translate)
        }
        break
      default:
        // 其它块（hr、space、html）不需要翻译。
    }
  }))
}

async function translateInline(tokens: MarkdownToken[], translate: TranslateText): Promise<void> {
  await Promise.all(tokens.map(async (token) => {
    if (token.type === 'text') {
      if (token.text !== undefined && token.text.trim() !== '') {
        token.text = await translate(token.text) ?? token.text
      }
      return
    }
    // 行内代码保持原样，不翻译。
    if (token.type === 'code') return
    if (token.tokens !== undefined) await translateInline(token.tokens, translate)
  }))
}

/**
 * 翻译代码块中的注释。
 *
 * 用 Prism 的语法定义切 token，只替换 `comment` 类型的内容；代码本体保持不变。
 * 语言未知（没有对应 grammar）时整块跳过。
 */
async function translateCodeComments(code: string, lang: string | undefined, translate: TranslateText): Promise<string> {
  const name = lang === undefined ? '' : (LANGUAGE_ALIASES[lang] ?? lang)
  const grammar = name === '' ? undefined : (Prism.languages as Record<string, Prism.Grammar | undefined>)[name]
  if (grammar === undefined || code.trim() === '') return code
  const tokens = Prism.tokenize(code, grammar)
  return stringifyTokens(tokens, translate)
}

async function stringifyTokens(tokens: Array<string | Prism.Token>, translate: TranslateText): Promise<string> {
  let output = ''
  for (const token of tokens) {
    if (typeof token === 'string') {
      output += token
      continue
    }
    if (token.type === 'comment') {
      const content = token.content
      if (typeof content === 'string') {
        const translated = await translate(content)
        output += translated ?? content
        continue
      }
      output += await stringifyContent(content, translate)
      continue
    }
    output += await stringifyContent(token.content, translate)
  }
  return output
}

async function stringifyContent(content: string | Prism.Token | Array<string | Prism.Token>, translate: TranslateText): Promise<string> {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return stringifyTokens(content, translate)
  return stringifyTokens([content], translate)
}
