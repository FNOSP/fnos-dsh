import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkSddDocs } from '../src/sdd/checker.js'

const requiredFiles = [
  '需求/index.md',
  '计划/index.md',
  '测试/index.md',
  '验收/README.md',
  '开发/sdd-workflow.md',
  '开发/requirements-spec.md',
  '开发/plans-spec.md',
  '开发/tests-spec.md',
  '开发/sdd-transition-report.md',
  '开发/doc-links-spec.md',
]

function writeFixture(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-check-'))
  const docsRoot = path.join(root, 'backlog', 'docs')
  for (const relative of requiredFiles) {
    const target = path.join(docsRoot, relative)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, relative === '开发/doc-links-spec.md' ? '---\nid: doc-224\n---\n# doc-links-spec\n' : `# ${path.basename(relative, '.md')}\n`)
  }
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(docsRoot, relative)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content)
  }
  return root
}

const frontmatter = (extra = '') => `---\ntitle: 示例\ndescription: 示例文档\nstatus: 已完成\nowner: tnnevol\ntargetVersion: 11.0.0\nlastVerified: 2026-12-28\n${extra}---\n`
const route = (docPath: string) => `/documentation/file?path=${encodeURIComponent(docPath)}`
const planRoute = route('计划/sample.md')
const reqRoute = route('需求/sample.md')

const fixtures: string[] = []
function fixture(files: Record<string, string>): string {
  const root = writeFixture(files)
  fixtures.push(root)
  return root
}

afterEach(() => {
  for (const root of fixtures.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

describe('SDD 文档检查适配 backlog/docs', () => {
  it('需求/计划/测试/验收文档目录已移除时跳过 SDD 检查', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-migrated-'))
    fixtures.push(root)
    expect(checkSddDocs(root)).toEqual([])
  })

  it('完整的 SDD + backlog 文档树与 backlog 路由链接通过校验', () => {
    const root = fixture({
      '需求/sample.md': `${frontmatter()}# FNOS-999 示例需求\n\n见[计划](${planRoute})。\n`,
      '计划/sample.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999 示例计划\n\n见[需求](${reqRoute})。\n`,
      '测试/sample.md': `${frontmatter('requirement: /需求/sample\nplan: /计划/sample\n')}# FNOS-999 示例需求测试用例\n\n见[需求](${reqRoute})与[计划](${planRoute})。\n`,
    })
    expect(checkSddDocs(root)).toEqual([])
  })

  it('子计划使用 PLAN-FNOS-###-<后缀> 时不与主计划判重', () => {
    const root = fixture({
      '需求/sample.md': `${frontmatter()}# FNOS-999 示例需求\n\n见[计划](${planRoute})。\n`,
      '计划/sample.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999 示例计划\n\n见[需求](${reqRoute})。\n`,
      '计划/sample-catalog.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999-CATALOG 示例子计划\n\n见[需求](${reqRoute})。\n`,
    })
    expect(checkSddDocs(root)).toEqual([])
  })

  it('相同子计划编号重复出现在两个文档时报错', () => {
    const root = fixture({
      '需求/sample.md': `${frontmatter()}# FNOS-999 示例需求\n\n见[计划](${planRoute})。\n`,
      '计划/sample.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999 示例计划\n\n见[需求](${reqRoute})。\n`,
      '计划/sample-a.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999-CATALOG 示例子计划 A\n\n见[需求](${reqRoute})。\n`,
      '计划/sample-b.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999-CATALOG 示例子计划 B\n\n见[需求](${reqRoute})。\n`,
    })
    expect(checkSddDocs(root).join('\n')).toContain('plan number PLAN-FNOS-999-CATALOG is duplicated')
  })

  it('缺失必需规范文件时报错', () => {
    const root = fixture({})
    fs.rmSync(path.join(root, 'backlog', 'docs', '开发', 'doc-links-spec.md'))
    expect(checkSddDocs(root).join('\n')).toContain('required SDD file does not exist: backlog/docs/开发/doc-links-spec.md')
  })

  it('拦截 VitePress 根路径与普通文件相对路径', () => {
    const root = fixture({
      '需求/sample.md': `${frontmatter()}# FNOS-999 示例需求\n\n见[计划](/计划/sample)与[相对](../计划/sample.md)。\n`,
      '计划/sample.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999 示例计划\n`,
      '测试/sample.md': `${frontmatter('requirement: /需求/sample\nplan: /计划/sample\n')}# FNOS-999 示例需求测试用例\n`,
    })
    const errors = checkSddDocs(root).join('\n')
    expect(errors).toContain('internal link must use backlog route format (see 开发/doc-links-spec.md): /计划/sample')
    expect(errors).toContain('internal link must use backlog route format (see 开发/doc-links-spec.md): ../计划/sample.md')
  })

  it('拦截不存在的路由目标与托管文档误用 file 路由', () => {
    const root = fixture({
      '需求/sample.md': `${frontmatter()}# FNOS-999 示例需求\n\n见[计划](${planRoute})与[缺失](${route('计划/missing.md')})与[规范](${route('开发/doc-links-spec.md')})。\n`,
      '计划/sample.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999 示例计划\n`,
      '测试/sample.md': `${frontmatter('requirement: /需求/sample\nplan: /计划/sample\n')}# FNOS-999 示例需求测试用例\n`,
    })
    const errors = checkSddDocs(root).join('\n')
    expect(errors).toContain(`internal link target does not exist: ${route('计划/missing.md')}`)
    expect(errors).toContain('managed document must use /documentation/doc-')
  })

  it('接受托管文档 ID 路由并拦截未知 ID', () => {
    const root = fixture({
      '需求/sample.md': `${frontmatter('id: doc-999\n')}# FNOS-999 示例需求\n\n见[计划](${planRoute})与[未知](/documentation/doc-404)。\n`,
      '计划/sample.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999 示例计划\n`,
      '测试/sample.md': `${frontmatter('requirement: /需求/sample\nplan: /计划/sample\n')}# FNOS-999 示例需求测试用例\n`,
    })
    expect(checkSddDocs(root).join('\n')).toContain('internal link target does not exist: /documentation/doc-404')
    expect(checkSddDocs(root).join('\n')).not.toContain('/documentation/doc-999')
  })

  it('拦截重复的需求编号', () => {
    const root = fixture({
      '需求/sample.md': `${frontmatter()}# FNOS-999 示例需求\n\n见[计划](${planRoute})。\n`,
      '需求/sample-2.md': `${frontmatter()}# FNOS-999 重复需求\n\n见[计划](${planRoute})。\n`,
      '计划/sample.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999 示例计划\n`,
      '测试/sample.md': `${frontmatter('requirement: /需求/sample\nplan: /计划/sample\n')}# FNOS-999 示例需求测试用例\n`,
    })
    expect(checkSddDocs(root).join('\n')).toContain('requirement number FNOS-999 is duplicated')
  })
})
