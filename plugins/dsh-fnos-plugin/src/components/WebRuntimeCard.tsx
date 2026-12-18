/**
 * 「Web 参数」分组（FNOS-069/070）：管理 DSH Web 的监听地址、端口、可信访问地址、
 * 对外访问地址与 TLS。
 *
 * - 输入框直接回填当前生效的真实值（便于复制），不再用 placeholder 充当默认值；
 *   每项下方标注来源。
 * - TLS 用开关选择启用/关闭；启用后选择证书来源：从电脑上传 PEM 文件，或从 NAS
 *   已授权目录选择文件（经 host 的 read-file 路由读取文本）。只显示文件名，不在界面
 *   回显私钥内容，也不写入浏览器存储。
 * - 保存由应用网关完成：校验 → 写配置与托管证书 → 按新参数重启 DSH Web；失败自动
 *   回滚旧配置与旧证书。成功/失败等接口反馈统一用 Toast，不在页面堆叠状态文案。
 * - 执行中的主按钮只显示 loading，不叠加 disabled；禁用色使用主题的语义变量。
 *
 * @module dsh-fnos/components/WebRuntimeCard
 */

import { useCallback, useEffect, useState } from 'react'
import {
  DshButton,
  DshEmpty,
  DshInput,
  DshModal,
  DshSelect,
  DshTag,
  DshUpload,
} from '@tnnevol/dsh-semi-ui'
import type { FnosLocaleKey } from '../client/locales.ts'
import type {
  DshWebConfigFieldError,
  DshWebConfigSaveInput,
  DshWebConfigSnapshotResponse,
  DshWebConfigSource,
} from '../contracts/dsh-web-contract.ts'
import {
  DshWebConfigSaveError,
  fetchDshWebConfig,
  saveDshWebConfig,
} from '../client/services/web-config-client.ts'
import { requestAuthorizedFileRead } from '../client/services/authorized-directories-client.ts'
import { notifyFailure, notifySuccess } from '../client/notify.ts'
import { FnosEmptyIllustration } from './FnosEmptyIllustration.tsx'
import { FnosAuthorizedPicker, type FnosAuthorizedPickerSelection } from './FnosAuthorizedPicker.tsx'

type Translate = (key: FnosLocaleKey) => string

export interface WebRuntimeCardProps {
  readonly t: Translate
}

/** 从电脑选择或从 NAS 选择的证书/私钥文件；内容只保存在组件状态里，不回显。 */
interface SelectedFile {
  name: string
  content: string
}

/** TLS 证书来源/模式：关闭、沿用已托管证书、从电脑上传、从 NAS 选择。 */
type TlsSource = 'off' | 'keep' | 'upload' | 'nas'
/** 正在为哪个文件打开 NAS 选择器。 */
type PickerTarget = 'cert' | 'key'

/** 与 host 路由一致的 PEM 文本大小上限（128 KiB）。 */
const MAX_TLS_FILE_BYTES = 128 * 1024
const TLS_CERT_EXTENSIONS = ['.pem', '.crt', '.cer'] as const
const TLS_KEY_EXTENSIONS = ['.pem', '.key'] as const
const TLS_CERT_ACCEPT = TLS_CERT_EXTENSIONS.join(',')
const TLS_KEY_ACCEPT = TLS_KEY_EXTENSIONS.join(',')

const SOURCE_LABEL_KEY: Record<DshWebConfigSource, FnosLocaleKey> = {
  config: 'webConfigSourceConfig',
  env: 'webConfigSourceEnv',
  default: 'webConfigSourceDefault',
}

function fieldErrorText(t: Translate, error: DshWebConfigFieldError): string {
  const labelKey: Record<string, FnosLocaleKey> = {
    webHost: 'webConfigFieldHost',
    webPort: 'webConfigFieldPort',
    trustedHosts: 'webConfigFieldTrusted',
    publicUrl: 'webConfigPublicUrl',
    tls: 'webConfigTls',
  }
  const label = labelKey[error.field] === undefined ? error.field : t(labelKey[error.field]!)
  if (error.code === 'invalid-port') return `${label}: ${t('webConfigInvalidPort')}`
  if (error.code === 'invalid-trusted-hosts') return `${label}: ${t('webConfigInvalidTrusted')}`
  if (error.code === 'host-not-local') return `${label}: ${t('webConfigInvalidLocalHost')}`
  if (error.code === 'invalid-public-url') return `${label}: ${t('webConfigInvalidPublicUrl')}`
  if (error.code === 'invalid-host') return `${label}: ${t('webConfigInvalidHost')}`
  if (error.field === 'tls' || error.code.includes('tls')) return `${label}: ${t('webConfigInvalidTls')}${error.message === '' ? '' : `（${error.message}）`}`
  return `${label}: ${error.message}`
}

/**
 * 「Web 参数」卡片。
 * @param props - 组合后的 props。
 * @param props.t - 翻译函数。
 * @returns 卡片元素。
 */
export function WebRuntimeCard({ t }: WebRuntimeCardProps): React.ReactNode {
  const [snapshot, setSnapshot] = useState<DshWebConfigSnapshotResponse>()
  const [host, setHost] = useState('')
  const [port, setPort] = useState('')
  const [trusted, setTrusted] = useState('')
  const [publicUrl, setPublicUrl] = useState('')
  const [tlsSource, setTlsSource] = useState<TlsSource>('off')
  const [cert, setCert] = useState<SelectedFile>()
  const [key, setKey] = useState<SelectedFile>()
  const [baseline, setBaseline] = useState<{ host: string, port: string, trusted: string, publicUrl: string, tls: boolean, tlsSource: TlsSource }>()
  /** 进行中的动作；主按钮只按动作显示 loading，不与 disabled 叠加。 */
  const [action, setAction] = useState<'save' | 'restore'>()
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [pickerTarget, setPickerTarget] = useState<PickerTarget>()
  const [pickerLoading, setPickerLoading] = useState(false)

  const applySnapshot = useCallback((next: DshWebConfigSnapshotResponse): void => {
    const tls = next.resolved.tls === true
    const hasExisting = next.config.tls === true && next.resolved.tlsMaterialReady === true
    // 已请求 TLS 且托管材料就绪时默认「沿用已安装的证书」；启用了但材料缺失时提示重新上传。
    const source: TlsSource = !tls ? 'off' : hasExisting ? 'keep' : 'upload'
    const values = {
      host: next.resolved.host,
      port: String(next.resolved.port),
      trusted: next.resolved.trustedHosts,
      publicUrl: next.resolved.publicUrl ?? '',
      tls,
      tlsSource: source,
    }
    setSnapshot(next)
    setHost(values.host)
    setPort(values.port)
    setTrusted(values.trusted)
    setPublicUrl(values.publicUrl)
    setTlsSource(source)
    setBaseline(values)
    setCert(undefined)
    setKey(undefined)
  }, [])

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const next = await fetchDshWebConfig()
      applySnapshot(next)
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [applySnapshot])

  useEffect(() => { void load() }, [load])

  const closePicker = useCallback((): void => {
    setPickerTarget(undefined)
    setPickerLoading(false)
  }, [])

  const chooseNasFile = useCallback(async (entry: FnosAuthorizedPickerSelection): Promise<void> => {
    const target = pickerTarget
    if (target === undefined || pickerLoading) return
    setPickerLoading(true)
    try {
      const result = await requestAuthorizedFileRead(entry.path)
      if (target === 'cert') setCert({ name: result.name, content: result.content })
      else setKey({ name: result.name, content: result.content })
      closePicker()
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : ''
      notifyFailure(code === 'fnos-file-too-large' ? t('webConfigTlsFileTooLarge') : t('webConfigTlsReadFailed'))
      setPickerLoading(false)
    }
  }, [closePicker, pickerLoading, pickerTarget, t])

  const readUpload = useCallback(async (file: File | undefined, target: PickerTarget): Promise<boolean> => {
    if (file === undefined) return false
    if (file.size > MAX_TLS_FILE_BYTES) {
      notifyFailure(t('webConfigTlsFileTooLarge'))
      return false
    }
    const lower = file.name.toLowerCase()
    const allowed = target === 'cert' ? TLS_CERT_EXTENSIONS : TLS_KEY_EXTENSIONS
    if (!allowed.some(extension => lower.endsWith(extension))) return false
    try {
      const content = await file.text()
      if (target === 'cert') setCert({ name: file.name, content })
      else setKey({ name: file.name, content })
      return true
    } catch {
      notifyFailure(t('webConfigTlsReadFailed'))
      return false
    }
  }, [t])

  const submit = useCallback(async (input: DshWebConfigSaveInput, mode: 'save' | 'restore'): Promise<void> => {
    if (action !== undefined) return
    setAction(mode)
    try {
      const next = await saveDshWebConfig(input)
      applySnapshot(next)
      notifySuccess(t(mode === 'restore' ? 'webConfigRestored' : 'webConfigSaved'))
    } catch (cause) {
      if (cause instanceof DshWebConfigSaveError) {
        if (cause.snapshot !== undefined) setSnapshot(cause.snapshot)
        if (cause.status === 403) {
          notifyFailure(`${t('webConfigAdminOnly')}`)
        } else if (cause.status === 422) {
          notifyFailure(`${t('webConfigRestartFailed')}${cause.message === '' ? '' : ` ${cause.message}`}`)
        } else if (cause.fields.length > 0) {
          notifyFailure(cause.fields.map(field => fieldErrorText(t, field)).join('；'))
        } else if (cause.status === 413) {
          notifyFailure(t('webConfigTlsFileTooLarge'))
        } else {
          notifyFailure(`${t('webConfigSaveFailed')}${cause.message === '' ? '' : ` ${cause.message}`}`)
        }
      } else {
        notifyFailure(t('webConfigSaveFailed'))
      }
    } finally {
      setAction(undefined)
    }
  }, [action, applySnapshot, t])

  const resolved = snapshot?.resolved
  const hasExistingTls = snapshot !== undefined && snapshot.config.tls === true && resolved?.tlsMaterialReady === true
  const tlsEnabled = tlsSource !== 'off'
  const replacingTls = cert !== undefined || key !== undefined
  // 需要文件时（上传/从 NAS 选择且未沿用已有托管证书）必须成对提供；沿用已托管证书则无需重选。
  const tlsIncomplete = tlsEnabled && (
    tlsSource === 'keep'
      ? !hasExistingTls
      : cert === undefined || key === undefined
  )
  const editable = snapshot?.editable !== false
  const dirty = snapshot !== undefined && baseline !== undefined && (
    host !== baseline.host
    || port !== baseline.port
    || trusted !== baseline.trusted
    || publicUrl !== baseline.publicUrl
    || tlsSource !== baseline.tlsSource
    || cert !== undefined
    || key !== undefined
  )
  const busy = action !== undefined

  const buildInput = useCallback((): DshWebConfigSaveInput => {
    const input: DshWebConfigSaveInput = {
      webHost: host.trim(),
      webPort: port.trim(),
      trustedHosts: trusted.trim(),
      publicUrl: publicUrl.trim(),
      tls: tlsEnabled,
    }
    if (tlsEnabled && cert !== undefined && key !== undefined) {
      input.tlsCertPem = cert.content
      input.tlsKeyPem = key.content
    }
    return input
  }, [cert, host, key, port, publicUrl, tlsEnabled, trusted])

  const save = useCallback((): void => {
    if (!dirty || tlsIncomplete) return
    void submit(buildInput(), 'save')
  }, [buildInput, dirty, submit, tlsIncomplete])

  const restoreDefaults = useCallback((): void => {
    void submit({ webHost: '', webPort: '', trustedHosts: '', publicUrl: '', tls: false }, 'restore')
  }, [submit])

  const discard = useCallback((): void => {
    if (snapshot === undefined || baseline === undefined) return
    setHost(baseline.host)
    setPort(baseline.port)
    setTrusted(baseline.trusted)
    setPublicUrl(baseline.publicUrl)
    setTlsSource(baseline.tlsSource)
    setCert(undefined)
    setKey(undefined)
  }, [baseline, snapshot])

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 's' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      event.stopPropagation()
      save()
    }
  }, [save])

  if (loading) {
    return <p className="dsh-fnos-webconfig-loading">{t('webConfigLoading')}</p>
  }

  if (loadFailed || snapshot === undefined || resolved === undefined) {
    return (
      <DshEmpty
        className="dsh-fnos-config-empty"
        image={<FnosEmptyIllustration size={140} />}
        title={t('webConfigUnavailableTitle')}
        description={(
          <span>
            {t('webConfigUnavailableHint')}
            <button type="button" className="dsh-fnos-authorized-button" onClick={() => { void load() }}>{t('retry')}</button>
          </span>
        )}
      />
    )
  }

  const sourceTag = (source: DshWebConfigSource): React.ReactNode => (
    <DshTag size="small" color={source === 'config' ? 'blue' : source === 'env' ? 'green' : 'grey'}>
      {t(SOURCE_LABEL_KEY[source])}
    </DshTag>
  )

  const resetSelection = (): void => { setCert(undefined); setKey(undefined) }

  return (
    <section className="dsh-fnos-webconfig" aria-label={t('configSectionWeb')} onKeyDown={handleKeyDown}>
      <p className="dsh-fnos-webconfig-intro">{t('webConfigIntro')}</p>

      <div className="dsh-fnos-webconfig-field">
        <label className="dsh-fnos-webconfig-label" htmlFor="dsh-fnos-webconfig-host">
          <span>{t('webConfigFieldHost')}</span>
          {sourceTag(resolved.sources.host)}
        </label>
        <DshInput
          id="dsh-fnos-webconfig-host"
          value={host}
          disabled={busy || !editable}
          onChange={(value: string) => { setHost(value) }}
        />
        <p className="dsh-fnos-webconfig-hint">{t('webConfigFieldHostHint')}</p>
      </div>

      <div className="dsh-fnos-webconfig-field">
        <label className="dsh-fnos-webconfig-label" htmlFor="dsh-fnos-webconfig-port">
          <span>{t('webConfigFieldPort')}</span>
          {sourceTag(resolved.sources.port)}
        </label>
        <DshInput
          id="dsh-fnos-webconfig-port"
          value={port}
          disabled={busy || !editable}
          onChange={(value: string) => { setPort(value) }}
        />
        <p className="dsh-fnos-webconfig-hint">{t('webConfigFieldPortHint')}</p>
      </div>

      <div className="dsh-fnos-webconfig-field">
        <label className="dsh-fnos-webconfig-label" htmlFor="dsh-fnos-webconfig-trusted">
          <span>{t('webConfigFieldTrusted')}</span>
          {sourceTag(resolved.sources.trustedHosts)}
        </label>
        <DshInput
          id="dsh-fnos-webconfig-trusted"
          value={trusted}
          disabled={busy || !editable}
          onChange={(value: string) => { setTrusted(value) }}
        />
        <p className="dsh-fnos-webconfig-hint">{t('webConfigFieldTrustedHint')}</p>
      </div>

      <div className="dsh-fnos-webconfig-field">
        <label className="dsh-fnos-webconfig-label" htmlFor="dsh-fnos-webconfig-public-url">
          <span>{t('webConfigPublicUrl')}</span>
          {sourceTag(resolved.sources.publicUrl ?? 'default')}
        </label>
        <DshInput
          id="dsh-fnos-webconfig-public-url"
          value={publicUrl}
          disabled={busy || !editable}
          onChange={(value: string) => { setPublicUrl(value) }}
        />
        <p className="dsh-fnos-webconfig-hint">{t('webConfigFieldPublicUrlHint')}</p>
      </div>

      <div className="dsh-fnos-webconfig-tls">
        <div className="dsh-fnos-webconfig-tls-head">
          <label className="dsh-fnos-webconfig-label" htmlFor="dsh-fnos-webconfig-tls-source">
            <span>{t('webConfigTls')}</span>
            {sourceTag(resolved.sources.tls ?? 'default')}
          </label>
        </div>
        <div className="dsh-fnos-webconfig-tls-body">
          <div className="dsh-fnos-webconfig-tls-source">
            <label className="dsh-fnos-webconfig-label" htmlFor="dsh-fnos-webconfig-tls-source">
              <span>{t('webConfigTlsSource')}</span>
            </label>
          <DshSelect
            id="dsh-fnos-webconfig-tls-source"
            className="dsh-fnos-webconfig-select"
            value={tlsSource}
            disabled={busy || !editable}
            optionList={[
              ...(hasExistingTls ? [{ value: 'keep', label: t('webConfigTlsSourceKeep') }] : []),
              { value: 'upload', label: t('webConfigTlsSourceUpload') },
              { value: 'nas', label: t('webConfigTlsSourceNas') },
              { value: 'off', label: t('webConfigTlsSourceOff') },
            ]}
            onChange={(value) => {
              if (typeof value !== 'string') return
              const next = value as TlsSource
              setTlsSource(next)
              resetSelection()
            }}
          />
          </div>
          {tlsSource === 'off' ? null : tlsSource === 'keep' ? (
            <p className="dsh-fnos-webconfig-hint">
              {hasExistingTls
                ? t('webConfigTlsReady')
                : t('webConfigTlsHint')}
            </p>
          ) : tlsSource === 'upload' ? (
            <div className="dsh-fnos-webconfig-files">
              <div className="dsh-fnos-webconfig-file">
                <span className="dsh-fnos-webconfig-file-label">{t('webConfigTlsCertLabel')}</span>
                <span className="dsh-fnos-webconfig-file-name">{cert?.name ?? t('webConfigTlsNotSelected')}</span>
                <DshUpload
                  action="local"
                  className="dsh-fnos-webconfig-upload"
                  showUploadList={false}
                  limit={1}
                  accept={TLS_CERT_ACCEPT}
                  disabled={busy || !editable}
                  customRequest={({ fileInstance, onSuccess, onError }) => {
                    void readUpload(fileInstance, 'cert').then((ok) => {
                      if (ok) onSuccess('local')
                      else onError({ status: 0 })
                    }, () => { onError({ status: 0 }) })
                  }}
                >
                  <DshButton
                    theme="borderless"
                    type="tertiary"
                    size="small"
                    disabled={busy || !editable}
                  >
                    {t('webConfigTlsSelectCert')}
                  </DshButton>
                </DshUpload>
              </div>
              <div className="dsh-fnos-webconfig-file">
                <span className="dsh-fnos-webconfig-file-label">{t('webConfigTlsKeyLabel')}</span>
                <span className="dsh-fnos-webconfig-file-name">{key?.name ?? t('webConfigTlsNotSelected')}</span>
                <DshUpload
                  action="local"
                  className="dsh-fnos-webconfig-upload"
                  showUploadList={false}
                  limit={1}
                  accept={TLS_KEY_ACCEPT}
                  disabled={busy || !editable}
                  customRequest={({ fileInstance, onSuccess, onError }) => {
                    void readUpload(fileInstance, 'key').then((ok) => {
                      if (ok) onSuccess('local')
                      else onError({ status: 0 })
                    }, () => { onError({ status: 0 }) })
                  }}
                >
                  <DshButton
                    theme="borderless"
                    type="tertiary"
                    size="small"
                    disabled={busy || !editable}
                  >
                    {t('webConfigTlsSelectKey')}
                  </DshButton>
                </DshUpload>
              </div>
            </div>
          ) : (
            <div className="dsh-fnos-webconfig-files">
              <div className="dsh-fnos-webconfig-file">
                <span className="dsh-fnos-webconfig-file-label">{t('webConfigTlsCertLabel')}</span>
                <span className="dsh-fnos-webconfig-file-name">{cert?.name ?? t('webConfigTlsNotSelected')}</span>
                <DshButton
                  theme="borderless"
                  type="tertiary"
                  size="small"
                  disabled={busy || !editable}
                  onClick={() => { setPickerTarget('cert') }}
                >
                  {t('webConfigTlsSelectCert')}
                </DshButton>
              </div>
              <div className="dsh-fnos-webconfig-file">
                <span className="dsh-fnos-webconfig-file-label">{t('webConfigTlsKeyLabel')}</span>
                <span className="dsh-fnos-webconfig-file-name">{key?.name ?? t('webConfigTlsNotSelected')}</span>
                <DshButton
                  theme="borderless"
                  type="tertiary"
                  size="small"
                  disabled={busy || !editable}
                  onClick={() => { setPickerTarget('key') }}
                >
                  {t('webConfigTlsSelectKey')}
                </DshButton>
              </div>
            </div>
          )}
          {tlsSource === 'keep' ? null : (
            <p className="dsh-fnos-webconfig-hint">
              {hasExistingTls && !replacingTls && tlsSource !== 'off' ? t('webConfigTlsReady') : t('webConfigTlsHint')}
            </p>
          )}
          {tlsIncomplete ? <p className="dsh-fnos-webconfig-hint dsh-fnos-webconfig-tls-warn">{t('webConfigTlsNeedPair')}</p> : null}
        </div>
      </div>

      {snapshot.web?.error === undefined ? null : (
        <p className="dsh-fnos-authorized-error">{`${t('webConfigLastError')}${snapshot.web.error}`}</p>
      )}
      {resolved.warnings.length === 0 ? null : (
        <p className="dsh-fnos-authorized-error">{`${t('webConfigWarnings')}${resolved.warnings.join('；')}`}</p>
      )}

      <div className="dsh-fnos-webconfig-actions">
        <div className="dsh-fnos-webconfig-buttons">
          <DshButton
            theme="borderless"
            type="tertiary"
            size="small"
            disabled={busy || !editable || !dirty}
            onClick={discard}
          >
            {t('discard')}
          </DshButton>
          <DshButton
            theme="borderless"
            type="tertiary"
            size="small"
            loading={action === 'restore'}
            disabled={!editable || (busy && action !== 'restore') || (!busy && snapshot.hasConfig !== true && !dirty)}
            onClick={restoreDefaults}
          >
            {t('webConfigRestoreDefaults')}
          </DshButton>
          <DshButton
            theme="solid"
            type="primary"
            size="small"
            loading={action === 'save'}
            disabled={!editable || (busy && action !== 'save') || (!busy && (!dirty || tlsIncomplete))}
            onClick={save}
          >
            {t('save')}
          </DshButton>
        </div>
      </div>

      <DshModal
        visible={pickerTarget !== undefined}
        onCancel={closePicker}
        footer={null}
        width={520}
        centered
        maskClosable={!pickerLoading}
        title={t('webConfigTlsPickerTitle')}
      >
        {pickerTarget === undefined ? null : (
          <FnosAuthorizedPicker
            t={t}
            title={pickerTarget === 'cert' ? t('webConfigTlsSelectCert') : t('webConfigTlsSelectKey')}
            selectionMode="single"
            selectionType="file"
            allowedExtensions={pickerTarget === 'cert' ? TLS_CERT_EXTENSIONS : TLS_KEY_EXTENSIONS}
            showAuthorizeButton={false}
            allowContextMenu={false}
            disabled={pickerLoading}
            width="100%"
            height={420}
            ariaLabel={t('webConfigTlsPickerTitle')}
            onSelect={(entry) => { void chooseNasFile(entry) }}
            onFloatingChange={() => undefined}
          />
        )}
      </DshModal>
    </section>
  )
}
