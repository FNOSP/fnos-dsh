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
]

function writeFixture(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-check-'))
  const docsRoot = path.join(root, 'backlog', 'docs')
  for (const relative of requiredFiles) {
    const target = path.join(docsRoot, relative)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, `# ${path.basename(relative, '.md')}\n`)
  }
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(docsRoot, relative)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content)
  }
  return root
}

const frontmatter = (extra = '') => `---\ntitle: 示例\ndescription: 示例文档\nstatus: 已完成\nowner: tnnevol\ntargetVersion: 11.0.0\nlastVerified: 2026-12-28\n${extra}---\n`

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
  it('完整的 SDD + backlog 文档树通过校验', () => {
    const root = fixture({
      '需求/sample.md': `${frontmatter()}# FNOS-999 示例需求\n\n见[计划](../计划/sample.md)。\n`,
      '计划/sample.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999 示例计划\n\n见[需求](../需求/sample.md)。\n`,
      '测试/sample.md': `${frontmatter('requirement: /需求/sample\nplan: /计划/sample\n')}# FNOS-999 示例需求测试用例\n\n见[需求](../需求/sample.md)与[计划](../计划/sample.md)。\n`,
    })
    expect(checkSddDocs(root)).toEqual([])
  })

  it('缺失必需规范文件时报错', () => {
    const root = fixture({})
    fs.rmSync(path.join(root, 'backlog', 'docs', '开发', 'sdd-workflow.md'))
    expect(checkSddDocs(root).join('\n')).toContain('required SDD file does not exist: backlog/docs/开发/sdd-workflow.md')
  })

  it('拦截 VitePress 风格的根路径链接', () => {
    const root = fixture({
      '需求/sample.md': `${frontmatter()}# FNOS-999 示例需求\n\n见[计划](/计划/sample)。\n`,
      '计划/sample.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999 示例计划\n`,
      '测试/sample.md': `${frontmatter('requirement: /需求/sample\nplan: /计划/sample\n')}# FNOS-999 示例需求测试用例\n`,
    })
    expect(checkSddDocs(root).join('\n')).toContain('internal root link must use a relative .md path: /计划/sample')
  })

  it('拦截损坏的相对链接与 frontmatter 字段缺失', () => {
    const root = fixture({
      '需求/sample.md': `---\ntitle: 示例\n---\n# FNOS-999 示例需求\n\n见[计划](../计划/missing.md)。\n`,
      '计划/sample.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999 示例计划\n`,
      '测试/sample.md': `${frontmatter('requirement: /需求/sample\nplan: /计划/sample\n')}# FNOS-999 示例需求测试用例\n`,
    })
    const errors = checkSddDocs(root).join('\n')
    expect(errors).toContain('frontmatter field description is required')
    expect(errors).toContain('internal link target does not exist: ../计划/missing.md')
  })

  it('拦截重复的需求编号', () => {
    const root = fixture({
      '需求/sample.md': `${frontmatter()}# FNOS-999 示例需求\n\n见[计划](../计划/sample.md)。\n`,
      '需求/sample-2.md': `${frontmatter()}# FNOS-999 重复需求\n\n见[计划](../计划/sample.md)。\n`,
      '计划/sample.md': `${frontmatter('requirement: /需求/sample\n')}# PLAN-FNOS-999 示例计划\n`,
      '测试/sample.md': `${frontmatter('requirement: /需求/sample\nplan: /计划/sample\n')}# FNOS-999 示例需求测试用例\n`,
    })
    expect(checkSddDocs(root).join('\n')).toContain('requirement number FNOS-999 is duplicated')
  })
})
