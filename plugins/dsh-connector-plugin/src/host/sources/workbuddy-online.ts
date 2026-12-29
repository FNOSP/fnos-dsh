/**
 * WorkBuddy 在线连接器包同步。
 *
 * WorkBuddy 对外发布的是整包 ZIP：
 *   https://static.workbuddy.cn/connector-agent-plugins/connector-plugins.zip
 *   https://download.codebuddy.ai/connector-agent-plugins/connector-plugins.zip
 *
 * 这里只解出展示与安装需要的文件（marketplace.json / plugin.json / mcp.json /
 * icon.*），缓存到 `<DSH_HOME>/connector/cache/workbuddy-marketplace`。读取端
 * 与本地 WorkBuddy 市场使用同一套目录结构；在线不可用时回退本地缓存。
 *
 * @module dsh-connector/host/sources/workbuddy-online
 */
import { statSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { connectorHome } from '../paths.ts'
import { httpGetBuffer } from '../http.ts'

const ZIP_URLS = [
  'https://static.workbuddy.cn/connector-agent-plugins/connector-plugins.zip',
  'https://download.codebuddy.ai/connector-agent-plugins/connector-plugins.zip',
]
const TTL_MS = 6 * 60 * 60 * 1000
const REQUIRED = /^(?:\.codebuddy-plugin\/marketplace\.json|connectors\/[^/]+\/(?:\.codebuddy-plugin\/plugin\.json|mcp\.json|ai\.workbuddy\/cli\.json|ai\.workbuddy\/assets\/icon\.(?:svg|png|webp)|skills\/.+))$/

let syncing: Promise<string | undefined> | undefined

/** 已存在的在线缓存根；不存在返回 undefined，不触发下载。 */
export function workBuddyOnlineRoot(): string | undefined {
  const root = connectorHome('cache/workbuddy-marketplace')
  try {
    return statSync(join(root, '.complete')).mtimeMs > 0 ? root : undefined
  } catch {
    return undefined
  }
}

/** 在线缓存是否过期。 */
export function workBuddyOnlineStale(): boolean {
  try {
    return Date.now() - statSync(join(connectorHome('cache/workbuddy-marketplace'), '.complete')).mtimeMs > TTL_MS
  } catch {
    return true
  }
}

/**
 * 确保在线连接器包已同步；并发调用复用同一个 Promise。
 * 失败返回 undefined，由上层回退本地 WorkBuddy 市场。
 */
export async function ensureWorkBuddyOnline(force = false): Promise<string | undefined> {
  if (!force && !workBuddyOnlineStale()) return workBuddyOnlineRoot()
  if (syncing !== undefined) return syncing
  syncing = sync().finally(() => { syncing = undefined })
  return syncing
}

async function sync(): Promise<string | undefined> {
  const root = connectorHome('cache/workbuddy-marketplace')
  const temp = `${root}.tmp`
  let lastError: unknown
  for (const url of ZIP_URLS) {
    try {
      const archive = await httpGetBuffer(url)
      await rm(temp, { recursive: true, force: true })
      await mkdir(temp, { recursive: true })
      const files = extractZipFiles(archive)
      if (files.length === 0) throw new Error('在线包为空')
      for (const [name, data] of files) {
        const target = safeTarget(temp, name)
        if (target === undefined) continue
        await mkdir(dirname(target), { recursive: true })
        await writeFile(target, data)
      }
      await writeFile(join(temp, '.complete'), new Date().toISOString())
      await rm(root, { recursive: true, force: true })
      await rename(temp, root)
      return root
    } catch (error) {
      lastError = error
    }
  }
  await rm(temp, { recursive: true, force: true }).catch(() => undefined)
  console.warn('[dsh-connector] WorkBuddy 在线连接器包同步失败，使用本地缓存', lastError)
  return undefined
}

function safeTarget(root: string, name: string): string | undefined {
  const target = resolve(root, name)
  const prefix = `${resolve(root)}${sep}`
  return target.startsWith(prefix) ? target : undefined
}

/** 最小 ZIP 读取器：支持 store/deflate，足够读取 WorkBuddy 包。 */
export function extractZipFiles(archive: Buffer): Array<[string, Buffer]> {
  const eocd = findEocd(archive)
  if (eocd === undefined) throw new Error('无效 ZIP：缺少目录结尾')
  const count = archive.readUInt16LE(eocd + 10)
  let offset = archive.readUInt32LE(eocd + 16)
  const files: Array<[string, Buffer]> = []
  for (let index = 0; index < count; index += 1) {
    if (archive.readUInt32LE(offset) !== 0x02014B50) break
    const flags = archive.readUInt16LE(offset + 8)
    const method = archive.readUInt16LE(offset + 10)
    const compressedSize = archive.readUInt32LE(offset + 20)
    const nameLength = archive.readUInt16LE(offset + 28)
    const extraLength = archive.readUInt16LE(offset + 30)
    const commentLength = archive.readUInt16LE(offset + 32)
    const localOffset = archive.readUInt32LE(offset + 42)
    const name = archive.subarray(offset + 46, offset + 46 + nameLength).toString('utf8')
    offset += 46 + nameLength + extraLength + commentLength
    if (!REQUIRED.test(name) || (flags & 1) !== 0) continue
    if (archive.readUInt32LE(localOffset) !== 0x04034B50) continue
    const localNameLength = archive.readUInt16LE(localOffset + 26)
    const localExtraLength = archive.readUInt16LE(localOffset + 28)
    const start = localOffset + 30 + localNameLength + localExtraLength
    const compressed = archive.subarray(start, start + compressedSize)
    const data = method === 0 ? Buffer.from(compressed) : method === 8 ? inflateRawSync(compressed) : undefined
    if (data !== undefined) files.push([name, data])
  }
  return files
}

function findEocd(archive: Buffer): number | undefined {
  const min = Math.max(0, archive.length - 66_000)
  for (let offset = archive.length - 22; offset >= min; offset -= 1) {
    if (archive.readUInt32LE(offset) === 0x06054B50) return offset
  }
  return undefined
}
