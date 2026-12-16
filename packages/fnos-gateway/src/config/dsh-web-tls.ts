/**
 * DSH Web TLS 证书/私钥的托管与校验（FNOS-070）。
 *
 * 证书与私钥由网关控制接口接收（客户端上传 PEM 文本，或插件从 NAS 授权目录读取后
 * 上传文本），校验配对后写入 `${配置目录}/dsh-web-tls/`：
 * - `server-cert.pem`（证书链，PEM）
 * - `server-key.pem`（未加密私钥，PEM，权限 0600，目录 0700）
 *
 * `dsh-web.json` 只保存 `tls: true` 这样的开关，不保存证书/私钥内容或任意文件路径，
 * 避免配置被用来让网关读取任意文件。快照只返回启用/就绪状态，不回传 PEM 内容。
 */
import { X509Certificate, createPrivateKey, createPublicKey } from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export const DSH_WEB_TLS_DIRECTORY = 'dsh-web-tls'
export const DSH_WEB_TLS_CERT_FILENAME = 'server-cert.pem'
export const DSH_WEB_TLS_KEY_FILENAME = 'server-key.pem'
/** 单份 PEM 文本大小上限（字节）；正常证书链远小于此值。 */
export const DSH_WEB_TLS_MAX_BYTES = 128 * 1024

export type DshWebTlsMaterialCode =
  | 'tls-cert-missing'
  | 'tls-key-missing'
  | 'tls-cert-invalid'
  | 'tls-key-invalid'
  | 'tls-key-encrypted'
  | 'tls-key-mismatch'

export interface DshWebTlsValidation {
  ok: boolean
  code?: DshWebTlsMaterialCode
  message?: string
}

export interface DshWebTlsPaths {
  directory: string
  certPath: string
  keyPath: string
}

/** 由 `dsh-web.json` 的位置得到托管证书目录。 */
export function dshWebTlsPaths(configPath: string): DshWebTlsPaths {
  const directory = join(dirname(configPath), DSH_WEB_TLS_DIRECTORY)
  return {
    directory,
    certPath: join(directory, DSH_WEB_TLS_CERT_FILENAME),
    keyPath: join(directory, DSH_WEB_TLS_KEY_FILENAME),
  }
}

function looksLikePem(text: string, label: string): boolean {
  return text.includes(`-----BEGIN ${label}-----`) && text.includes(`-----END ${label}-----`)
}

/**
 * 校验 PEM 证书与未加密私钥是否成对。
 * @param certPem - 服务器证书链（叶子证书在前）。
 * @param keyPem - 与叶子证书匹配的未加密私钥。
 */
export function validateTlsMaterial(certPem: string | undefined, keyPem: string | undefined): DshWebTlsValidation {
  const cert = certPem?.trim() ?? ''
  const key = keyPem?.trim() ?? ''
  if (cert === '') return { ok: false, code: 'tls-cert-missing', message: '缺少 TLS 证书（PEM）' }
  if (key === '') return { ok: false, code: 'tls-key-missing', message: '缺少 TLS 私钥（PEM）' }
  if (Buffer.byteLength(cert) > DSH_WEB_TLS_MAX_BYTES) return { ok: false, code: 'tls-cert-invalid', message: 'TLS 证书文件过大' }
  if (Buffer.byteLength(key) > DSH_WEB_TLS_MAX_BYTES) return { ok: false, code: 'tls-key-invalid', message: 'TLS 私钥文件过大' }
  if (!looksLikePem(cert, 'CERTIFICATE')) return { ok: false, code: 'tls-cert-invalid', message: 'TLS 证书必须是 PEM 格式的 CERTIFICATE' }
  if (/-----BEGIN ENCRYPTED PRIVATE KEY-----/u.test(key) || /Proc-Type:\s*4,ENCRYPTED/iu.test(key)) {
    return { ok: false, code: 'tls-key-encrypted', message: 'TLS 私钥不能带口令，请提供未加密的 PEM 私钥' }
  }
  if (!/-----BEGIN (?:RSA |EC |ED25519 )?PRIVATE KEY-----/u.test(key)) {
    return { ok: false, code: 'tls-key-invalid', message: 'TLS 私钥必须是 PEM 格式的 PRIVATE KEY' }
  }
  let x509: X509Certificate
  try {
    x509 = new X509Certificate(cert)
  } catch {
    return { ok: false, code: 'tls-cert-invalid', message: '无法解析 TLS 证书，请检查 PEM 内容是否完整' }
  }
  let privateKey
  try {
    privateKey = createPrivateKey({ key, format: 'pem' })
  } catch {
    return { ok: false, code: 'tls-key-invalid', message: '无法解析 TLS 私钥，请检查 PEM 内容是否完整' }
  }
  try {
    const derived = createPublicKey(privateKey).export({ type: 'spki', format: 'der' })
    const fromCert = x509.publicKey.export({ type: 'spki', format: 'der' })
    if (!derived.equals(fromCert)) {
      return { ok: false, code: 'tls-key-mismatch', message: 'TLS 私钥与证书不匹配，请确认两者来自同一套签发材料' }
    }
  } catch {
    return { ok: false, code: 'tls-key-invalid', message: '无法校验 TLS 私钥与证书的配对关系' }
  }
  return { ok: true }
}

export interface DshWebTlsMaterial {
  exists: boolean
  certPem?: string
  keyPem?: string
}

/** 读取当前托管材料（两份都存在才返回内容）。 */
export async function readTlsMaterial(paths: DshWebTlsPaths): Promise<DshWebTlsMaterial> {
  try {
    const [certPem, keyPem] = await Promise.all([
      readFile(paths.certPath, 'utf8'),
      readFile(paths.keyPath, 'utf8'),
    ])
    return { exists: true, certPem, keyPem }
  } catch {
    return { exists: false }
  }
}

/** 是否已存在可用的托管材料（只做存在性与非空检查，不读取内容返回给调用方）。 */
export async function hasTlsMaterial(paths: DshWebTlsPaths): Promise<boolean> {
  const material = await readTlsMaterial(paths)
  return material.exists && (material.certPem ?? '').trim() !== '' && (material.keyPem ?? '').trim() !== ''
}

/** 原子写入一份 0600 文件（与 dsh-web-files 的写入同语义，但可指定目录权限）。 */
async function writeSecretAtomic(file: string, content: string): Promise<void> {
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temporary, content, { mode: 0o600 })
  await rename(temporary, file)
}

/** 写入托管证书与私钥；目录 0700、文件 0600。 */
export async function writeTlsMaterial(paths: DshWebTlsPaths, certPem: string, keyPem: string): Promise<void> {
  await mkdir(paths.directory, { recursive: true, mode: 0o700 })
  await chmod(paths.directory, 0o700).catch(() => undefined)
  await writeSecretAtomic(paths.certPath, certPem.trim().endsWith('\n') ? certPem.trim() : `${certPem.trim()}\n`)
  await writeSecretAtomic(paths.keyPath, keyPem.trim().endsWith('\n') ? keyPem.trim() : `${keyPem.trim()}\n`)
  await chmod(paths.certPath, 0o600).catch(() => undefined)
  await chmod(paths.keyPath, 0o600).catch(() => undefined)
}

/** 删除托管材料（关闭 TLS 或回滚到未启用 TLS 的旧配置时）。 */
export async function removeTlsMaterial(paths: DshWebTlsPaths): Promise<void> {
  await rm(paths.certPath, { force: true })
  await rm(paths.keyPath, { force: true })
  await rm(paths.directory, { recursive: true, force: true }).catch(() => undefined)
}
