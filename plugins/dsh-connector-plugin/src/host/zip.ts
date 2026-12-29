import { inflateRawSync } from 'node:zlib'

/** ZIP 解包后的文件。 */
export interface ZipEntry {
  path: string
  bytes: Uint8Array
}

/** ZIP 格式错误。 */
export class ZipError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ZipError'
  }
}

const EOCD_SIGNATURE = 0x06054B50
const CENTRAL_SIGNATURE = 0x02014B50
const LOCAL_SIGNATURE = 0x04034B50
const MAX_ENTRY_BYTES = 20 * 1024 * 1024
const MAX_TOTAL_BYTES = 100 * 1024 * 1024

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8)
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0
}

/** 安全化 zip 内路径：拒绝绝对路径、盘符和 `..`。 */
export function safeZipPath(path: string): string | undefined {
  const normalized = path.replace(/\\/g, '/').replace(/^\/+/, '')
  if (/^[A-Za-z]:/.test(normalized)) throw new ZipError(`压缩包包含盘符路径：${path}`)
  const segments = normalized.split('/').filter(segment => segment !== '' && segment !== '.')
  if (segments.includes('..')) throw new ZipError(`压缩包包含路径穿越：${path}`)
  return segments.length === 0 ? undefined : segments.join('/')
}

/** 解包内存中的 ZIP（只支持 stored/deflate，拒绝加密与超大条目）。 */
export function unzip(bytes: Uint8Array): ZipEntry[] {
  if (bytes.length < 22) throw new ZipError('不是有效的 ZIP 文件')
  let eocd = -1
  for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 65_557); index -= 1) {
    if (readU32(bytes, index) === EOCD_SIGNATURE) {
      eocd = index
      break
    }
  }
  if (eocd === -1) throw new ZipError('ZIP 结束记录缺失')
  const entryCount = readU16(bytes, eocd + 10)
  let offset = readU32(bytes, eocd + 16)
  const entries: ZipEntry[] = []
  let total = 0
  for (let index = 0; index < entryCount; index += 1) {
    if (readU32(bytes, offset) !== CENTRAL_SIGNATURE) throw new ZipError('ZIP 中央目录损坏')
    const flags = readU16(bytes, offset + 8)
    if ((flags & 0x1) !== 0) throw new ZipError('不支持加密 ZIP')
    const method = readU16(bytes, offset + 10)
    const compressedSize = readU32(bytes, offset + 20)
    const uncompressedSize = readU32(bytes, offset + 24)
    const nameLength = readU16(bytes, offset + 28)
    const extraLength = readU16(bytes, offset + 30)
    const commentLength = readU16(bytes, offset + 32)
    const localOffset = readU32(bytes, offset + 42)
    const nameBytes = bytes.subarray(offset + 46, offset + 46 + nameLength)
    const name = new TextDecoder().decode(nameBytes)
    offset += 46 + nameLength + extraLength + commentLength
    if (name.endsWith('/')) continue
    const safe = safeZipPath(name)
    if (safe === undefined) continue
    if (uncompressedSize > MAX_ENTRY_BYTES) throw new ZipError(`压缩包条目过大：${name}`)
    if (readU32(bytes, localOffset) !== LOCAL_SIGNATURE) throw new ZipError('ZIP 本地文件头损坏')
    const localNameLength = readU16(bytes, localOffset + 26)
    const localExtraLength = readU16(bytes, localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize)
    let raw: Uint8Array
    if (method === 0) raw = compressed
    else if (method === 8) raw = new Uint8Array(inflateRawSync(compressed))
    else throw new ZipError(`不支持的压缩算法：${method}`)
    total += raw.length
    if (total > MAX_TOTAL_BYTES) throw new ZipError('压缩包解压后超过大小上限')
    entries.push({ path: safe, bytes: raw })
  }
  return entries
}
