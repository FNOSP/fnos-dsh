import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { repositoryRoot } from '../config/paths.js'
import { checkSddDocs } from '../sdd/checker.js'

export async function runCheckSdd(): Promise<void> {
  const docsRoot = join(repositoryRoot, 'backlog', 'docs')
  const sddCategories = ['需求', '计划', '测试', '验收']
  // 需求/计划/测试/验收文档已迁入 backlog 任务，旧文档检查自动跳过。
  if (!sddCategories.some(category => existsSync(join(docsRoot, category)))) {
    console.log('SDD docs check skipped: 需求/计划/测试/验收 文档已迁入 backlog 任务')
    return
  }

  const errors = checkSddDocs(repositoryRoot)
  if (errors.length > 0) {
    console.error(`SDD docs check failed with ${errors.length} error(s):`)
    for (const error of errors) console.error(`- ${error}`)
    process.exitCode = 1
    return
  }

  const [requirements, plans, tests] = await Promise.all([
    readdir(join(docsRoot, '需求')),
    readdir(join(docsRoot, '计划')),
    readdir(join(docsRoot, '测试')),
  ])
  const countDocuments = (files: string[]): number => files.filter(file => file.endsWith('.md') && file !== 'index.md').length
  console.log(`SDD docs check passed: ${countDocuments(requirements)} requirement document(s), ${countDocuments(plans)} plan document(s), ${countDocuments(tests)} test document(s)`)
}
