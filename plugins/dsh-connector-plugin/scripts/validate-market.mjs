#!/usr/bin/env node
/**
 * 校验连接器商城索引（marketplace/index.json）。
 *
 * 用法：node scripts/validate-market.mjs [index.json]
 * 无依赖的纯结构校验，供仓库检查、CI 与单独商城仓库复用。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ID = /^[a-z0-9][a-z0-9-]*$/u
const SPEC_URL = /^https?:\/\/\S+$/u
const TRANSPORTS = new Set(['streamable-http', 'stdio', 'sse'])
const SECURITY = new Set(['trusted', 'unverified', 'warning'])
const AUTH_KINDS = new Set(['none', 'bearer', 'api-key', 'oauth2'])

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * 校验商城索引对象。
 * @param {unknown} raw 解析后的 JSON。
 * @returns {string[]} 错误列表；为空表示通过。
 */
export function validateMarketIndex(raw) {
  const errors = []
  const fail = (path, message) => errors.push(`${path}: ${message}`)
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return ['$: 索引必须是 JSON 对象']
  if (raw.schemaVersion !== 1) fail('$.schemaVersion', '必须为 1')
  if (!Array.isArray(raw.entries) || raw.entries.length === 0) {
    fail('$.entries', '至少需要一个连接器条目')
    return errors
  }
  const seen = new Set()
  raw.entries.forEach((entry, index) => {
    const path = `$.entries[${index}]`
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      fail(path, '必须是对象')
      return
    }
    if (!isNonEmptyString(entry.id) || !ID.test(entry.id)) fail(`${path}.id`, '必须是小写字母、数字与连字符组成的 id')
    else if (seen.has(entry.id)) fail(`${path}.id`, `重复的 id: ${entry.id}`)
    else seen.add(entry.id)
    if (!isNonEmptyString(entry.name)) fail(`${path}.name`, '不能为空')
    if (!isNonEmptyString(entry.summary)) fail(`${path}.summary`, '不能为空')
    if (!isNonEmptyString(entry.license)) fail(`${path}.license`, '必填（SPDX 标识，未声明用 NOASSERTION）')
    if (!isNonEmptyString(entry.provenance)) fail(`${path}.provenance`, '必填：收录来源说明')
    if (entry.security !== undefined && !SECURITY.has(entry.security)) fail(`${path}.security`, '必须是 trusted / unverified / warning')
    if (entry.tags !== undefined && (!Array.isArray(entry.tags) || entry.tags.some(item => !isNonEmptyString(item)))) {
      fail(`${path}.tags`, '必须是非空字符串数组')
    }
    for (const key of ['homepage', 'repository', 'icon']) {
      if (entry[key] !== undefined && !SPEC_URL.test(entry[key]) && !(key === 'icon' && entry[key].startsWith('/'))) {
        fail(`${path}.${key}`, '必须是 http(s) URL（icon 可用同源路径）')
      }
    }
    if (entry.kind === 'mcp') {
      if (!TRANSPORTS.has(entry.transport)) fail(`${path}.transport`, '必须是 streamable-http / stdio / sse')
      if (entry.transport === 'stdio') {
        if (!isNonEmptyString(entry.command)) fail(`${path}.command`, 'stdio 条目必须声明 command')
      } else if (!SPEC_URL.test(entry.url ?? '')) {
        fail(`${path}.url`, '远程 MCP 条目必须声明 http(s) url')
      }
      if (entry.authKind !== undefined && !AUTH_KINDS.has(entry.authKind)) fail(`${path}.authKind`, '必须是 none / bearer / api-key / oauth2')
      if (entry.credentialFields !== undefined) {
        if (!Array.isArray(entry.credentialFields)) fail(`${path}.credentialFields`, '必须是数组')
        else entry.credentialFields.forEach((field, fieldIndex) => {
          if (typeof field !== 'object' || field === null || !isNonEmptyString(field.key) || !isNonEmptyString(field.label)) {
            fail(`${path}.credentialFields[${fieldIndex}]`, '必须包含非空 key 与 label')
          }
        })
      }
    } else if (entry.kind === 'cli-plugin') {
      if (!isNonEmptyString(entry.packageName)) fail(`${path}.packageName`, 'CLI 连接器必须声明 npm 包名')
      if (entry.version !== undefined && !isNonEmptyString(entry.version)) fail(`${path}.version`, '版本必须是非空字符串')
      if (entry.program !== undefined && !isNonEmptyString(entry.program)) fail(`${path}.program`, 'program 必须是非空字符串')
    } else {
      fail(`${path}.kind`, '必须是 mcp 或 cli-plugin')
    }
  })
  return errors
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url))
  // 约定：插件包内为 ../marketplace/index.json；独立商城仓库内为 ../index.json。
  const sibling = join(here, '..', 'index.json')
  const nested = join(here, '..', 'marketplace', 'index.json')
  const file = process.argv[2] ?? (existsSync(sibling) ? sibling : nested)
  let raw
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    console.error(`无法读取或解析 ${file}：${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
  const errors = validateMarketIndex(raw)
  if (errors.length > 0) {
    for (const error of errors) console.error(`- ${error}`)
    console.error(`连接器商城校验失败：${errors.length} 个错误（${file}）`)
    process.exit(1)
  }
  const kinds = raw.entries.reduce((count, entry) => ({ ...count, [entry.kind]: (count[entry.kind] ?? 0) + 1 }), {})
  console.log(`连接器商城校验通过：${raw.entries.length} 个条目（${file}），分类 ${JSON.stringify(kinds)}`)
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) main()
