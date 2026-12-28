import fs from 'node:fs'
import path from 'node:path'

const requiredSddSpecs = [
  '开发/sdd-workflow.md',
  '开发/requirements-spec.md',
  '开发/plans-spec.md',
  '开发/tests-spec.md',
  '开发/sdd-transition-report.md',
]

/**
 * 校验 SDD + backlog 模式的内部文档：按 backlog/docs 下的中文目录解析规格、
 * 计划、测试用例、验收证据与交叉引用。返回可读的错误列表，空数组表示通过。
 */
export function checkSddDocs(root: string): string[] {
  const docsRoot = path.join(root, 'backlog', 'docs')
  const errors: string[] = []

  const markdownFiles = (directory: string): string[] => {
    if (!fs.existsSync(directory)) return []
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      const absolute = path.join(directory, entry.name)
      if (entry.isDirectory()) return markdownFiles(absolute)
      return entry.isFile() && entry.name.endsWith('.md') ? [absolute] : []
    })
  }
  const relative = (file: string): string => path.relative(root, file) || file
  const read = (file: string): string => fs.readFileSync(file, 'utf8')
  const frontmatter = (content: string): Map<string, string> | undefined => {
    const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)
    if (!match?.[1]) return undefined
    const fields = new Map<string, string>()
    for (const line of match[1].split(/\r?\n/)) {
      const field = line.match(/^([A-Za-z][\w-]*):\s*(.+)$/)
      if (field?.[1] && field[2]) fields.set(field[1], field[2].trim())
    }
    return fields
  }

  const checkInternalLinks = (file: string, content: string): void => {
    const linkPattern = /\]\(<?([^)\s>]+)>?\)/g
    for (const match of content.matchAll(linkPattern)) {
      const target = match[1]
      if (target === undefined || target.startsWith('#') || /^[a-z]+:/i.test(target)) continue
      const [rawPath] = target.split('#')
      if (!rawPath || rawPath.includes('...') || rawPath.includes('<')) continue
      // VitePress 风格的根路径在 backlog CLI / 看板 / 静态导出下无法解析，统一改用相对 .md 路径。
      if (rawPath.startsWith('/')) {
        errors.push(`${relative(file)}: internal root link must use a relative .md path: ${target}`)
        continue
      }
      if (rawPath.endsWith('/')) {
        const targetFile = path.resolve(path.dirname(file), rawPath, 'index.md')
        if (!fs.existsSync(targetFile)) errors.push(`${relative(file)}: internal link target does not exist: ${target}`)
        continue
      }
      const targetFile = path.resolve(path.dirname(file), rawPath)
      if (!fs.existsSync(targetFile)) errors.push(`${relative(file)}: internal link target does not exist: ${target}`)
    }
  }

  const collectUniqueIds = (files: string[], pattern: RegExp, label: string): void => {
    const seen = new Map<string, string>()
    for (const file of files) {
      for (const match of read(file).matchAll(pattern)) {
        const id = match[1]
        if (id === undefined) continue
        const previous = seen.get(id)
        if (previous !== undefined) {
          errors.push(`${label} ${id} is duplicated in ${relative(previous)} and ${relative(file)}`)
        } else {
          seen.set(id, file)
        }
      }
    }
  }

  const checkDocument = (file: string, kind: 'requirement' | 'plan' | 'tests'): void => {
    const content = read(file)
    const metadata = frontmatter(content)
    if (metadata === undefined) errors.push(`${relative(file)}: missing frontmatter`)
    else {
      for (const field of ['title', 'description']) {
        if (!metadata.get(field)) errors.push(`${relative(file)}: frontmatter field ${field} is required`)
      }
      for (const field of ['status', 'owner', 'targetVersion', 'lastVerified']) {
        // 测试用例文档面向执行结果，不强制 owner 与 targetVersion 追踪。
        if (kind === 'tests' && (field === 'owner' || field === 'targetVersion')) continue
        if (!metadata.get(field)) errors.push(`${relative(file)}: frontmatter field ${field} is required for SDD tracking`)
      }
      const lastVerified = metadata.get('lastVerified')
      if (lastVerified !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(lastVerified)) {
        errors.push(`${relative(file)}: lastVerified must use YYYY-MM-DD`)
      }
    }
    const h1 = content.match(/^#\s+(.+)$/m)?.[1]
    if (h1 === undefined) errors.push(`${relative(file)}: missing level-one title`)
    if (kind === 'requirement') {
      if (h1 !== undefined && !/^FNOS-\d+\b/.test(h1)) errors.push(`${relative(file)}: level-one title must start with FNOS-###`)
      if (!/(?:\]\(<?\.{1,2}\/计划\/|plan:\s*\/?计划\/)/.test(content)) {
        errors.push(`${relative(file)}: missing link to a plan document`)
      }
    }
    if (kind === 'plan') {
      if (h1 !== undefined && !/^PLAN-FNOS-\d+\b/.test(h1)) errors.push(`${relative(file)}: level-one title must start with PLAN-FNOS-###`)
      if (!/(?:\]\(<?\.{1,2}\/需求\/|requirement:\s*\/?需求\/)/.test(content)) {
        errors.push(`${relative(file)}: missing link to a requirement document`)
      }
    }
    if (kind === 'tests') {
      if (h1 !== undefined && !/^FNOS-\d+\b/.test(h1)) errors.push(`${relative(file)}: level-one title must start with FNOS-###`)
      if (!/(?:\]\(<?\.{1,2}\/需求\/|requirement:\s*\/?需求\/)/.test(content)) {
        errors.push(`${relative(file)}: missing link to a requirement document`)
      }
      if (!/(?:\]\(<?\.{1,2}\/计划\/|plan:\s*\/?计划\/)/.test(content)) {
        errors.push(`${relative(file)}: missing link to a plan document`)
      }
    }
    checkInternalLinks(file, content)
  }

  for (const required of [
    '需求/index.md',
    '计划/index.md',
    '测试/index.md',
    '验收/README.md',
    ...requiredSddSpecs,
  ]) {
    const target = path.join(docsRoot, required)
    if (!fs.existsSync(target)) errors.push(`required SDD file does not exist: ${path.relative(root, target)}`)
  }

  const requirementFiles = markdownFiles(path.join(docsRoot, '需求')).filter(file => path.basename(file) !== 'index.md')
  const planFiles = markdownFiles(path.join(docsRoot, '计划')).filter(file => path.basename(file) !== 'index.md')
  const testFiles = markdownFiles(path.join(docsRoot, '测试')).filter(file => path.basename(file) !== 'index.md')
  for (const file of requirementFiles) checkDocument(file, 'requirement')
  for (const file of planFiles) checkDocument(file, 'plan')
  for (const file of testFiles) checkDocument(file, 'tests')
  const checked = new Set([...requirementFiles, ...planFiles, ...testFiles])
  for (const file of markdownFiles(docsRoot)) {
    if (!checked.has(file)) checkInternalLinks(file, read(file))
  }
  collectUniqueIds(requirementFiles, /^#\s+(FNOS-\d+)\b/gm, 'requirement number')
  collectUniqueIds(planFiles, /^#\s+(PLAN-FNOS-\d+)\b/gm, 'plan number')
  // 测试用例文档与需求同号，唯一性按需求级 FNOS-### 校验。
  collectUniqueIds(testFiles, /^#\s+(FNOS-\d+)\b/gm, 'test document number')
  return errors
}
