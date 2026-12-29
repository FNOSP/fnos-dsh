import fs from 'node:fs'
import path from 'node:path'

const requiredSddSpecs = [
  '开发/sdd-workflow.md',
  '开发/requirements-spec.md',
  '开发/plans-spec.md',
  '开发/tests-spec.md',
  '开发/sdd-transition-report.md',
  '开发/doc-links-spec.md',
]

/** 校验 SDD + backlog 模式的内部文档：按 backlog/docs 中文目录解析规格、计划、测试用例、验收证据与内部链接。 */
export function checkSddDocs(root: string): string[] {
  const backlogRoot = path.join(root, 'backlog')
  const docsRoot = path.join(backlogRoot, 'docs')
  const sddCategories = ['需求', '计划', '测试', '验收']
  // 2026-12-29 起这四类文档已迁入 backlog 任务；旧项目/测试仍可按文档目录校验。
  if (!sddCategories.some(category => fs.existsSync(path.join(docsRoot, category)))) return []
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

  // 活跃文档路径与托管/归档文档 ID 索引，用于校验 backlog 内链。
  const activeDocs = new Map<string, string>() // docs 相对路径 -> 文档 ID（若托管）
  for (const file of markdownFiles(docsRoot)) {
    const docPath = path.relative(docsRoot, file).split(path.sep).join('/')
    activeDocs.set(docPath, frontmatter(read(file))?.get('id') ?? '')
  }
  const knownDocIds = new Set<string>()
  for (const id of activeDocs.values()) if (id) knownDocIds.add(id)
  for (const file of markdownFiles(path.join(backlogRoot, 'archive', 'docs'))) {
    const id = frontmatter(read(file))?.get('id')
    if (id) knownDocIds.add(id)
  }

  const checkInternalLinks = (file: string, content: string): void => {
    // 去掉代码块与行内代码，避免把规范示例中的禁用写法当成真实链接。
    const prose = content
      .replace(/^```[\s\S]+?^```/gm, '')
      .replace(/`[^`\n]*`/g, '')
    const linkPattern = /\]\(<?([^)\s>]+)>?\)/g
    for (const match of prose.matchAll(linkPattern)) {
      const target = match[1]
      if (target === undefined || target.startsWith('#') || /^[a-z]+:/i.test(target)) continue
      if (target === '...') continue

      const [withoutAnchor] = target.split('#', 1)
      const [pathPart = '', query = ''] = (withoutAnchor ?? '').split('?', 2)
      if (pathPart === '/documentation/file') {
        const params = new URLSearchParams(query)
        const docPath = params.get('path')
        if (!docPath || !docPath.endsWith('.md') || docPath.startsWith('/') || docPath.split('/').some(segment => segment === '..' || segment.startsWith('.'))) {
          errors.push(`${relative(file)}: invalid file route path: ${target}`)
          continue
        }
        if (!activeDocs.has(docPath)) {
          errors.push(`${relative(file)}: internal link target does not exist: ${target}`)
          continue
        }
        if (activeDocs.get(docPath)) {
          errors.push(`${relative(file)}: managed document must use /documentation/${activeDocs.get(docPath)}: ${target}`)
        }
        continue
      }
      const docIdMatch = /^\/documentation\/(doc-\d+)(?:[/?#]|$)/.exec(pathPart)
      if (docIdMatch?.[1]) {
        if (!knownDocIds.has(docIdMatch[1])) {
          errors.push(`${relative(file)}: internal link target does not exist: ${target}`)
        }
        continue
      }
      if (/^\/(?:tasks|decisions)\//.test(pathPart)) continue
      errors.push(`${relative(file)}: internal link must use backlog route format (see 开发/doc-links-spec.md): ${target}`)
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
      if (!/(?:\]\(<?\/documentation\/|\bplan:\s*\/?计划\/)/.test(content)) {
        errors.push(`${relative(file)}: missing link to a plan document`)
      }
    }
    if (kind === 'plan') {
      if (h1 !== undefined && !/^PLAN-FNOS-\d+(?:-[A-Z0-9]+)?\b/.test(h1)) errors.push(`${relative(file)}: level-one title must start with PLAN-FNOS-###`)
      if (!/(?:\]\(<?\/documentation\/|\brequirement:\s*\/?需求\/)/.test(content)) {
        errors.push(`${relative(file)}: missing link to a requirement document`)
      }
    }
    if (kind === 'tests') {
      if (h1 !== undefined && !/^FNOS-\d+\b/.test(h1)) errors.push(`${relative(file)}: level-one title must start with FNOS-###`)
      if (!/(?:\]\(<?\/documentation\/|\brequirement:\s*\/?需求\/)/.test(content)) {
        errors.push(`${relative(file)}: missing link to a requirement document`)
      }
      if (!/(?:\]\(<?\/documentation\/|\bplan:\s*\/?计划\/)/.test(content)) {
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
  // 子计划使用 `PLAN-FNOS-###-<后缀>`（如 `PLAN-FNOS-064-CATALOG`），按完整编号判重。
  collectUniqueIds(planFiles, /^#\s+(PLAN-FNOS-\d+(?:-[A-Z0-9]+)?)\b/gm, 'plan number')
  // 测试用例文档与需求同号，唯一性按需求级 FNOS-### 校验。
  collectUniqueIds(testFiles, /^#\s+(FNOS-\d+)\b/gm, 'test document number')
  return errors
}
