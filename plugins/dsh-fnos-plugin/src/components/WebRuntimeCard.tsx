/**
 * 「Web 参数」分组（FNOS-069/070）：管理 DSH Web 的监听地址、端口、可信访问地址、
 * 对外访问地址与 TLS。
 *
 * - 输入框直接回填当前生效的真实值（便于复制），不再用 placeholder 充当默认值
 *   （可信访问地址的占位文本只说明「一行一个 host[:port]」的格式，不是默认值）；
 *   每项下方标注来源。
 * - 可信访问地址以多行文本展示与编辑，一行一个；接口提交时再拼成英文逗号分隔。
 * - 保存前检查对外访问地址的域名与端口是否已包含在可信访问地址中；缺失时弹框
 *   说明将要加入的条目，用户确认后把它追加到列表并随本次保存一起提交。
 * - TLS 来源只有从电脑上传、从 NAS 授权目录选择与关闭；上次保存的来源由
 *   `dsh-web.json` 的 `tlsSource` 记忆并在重新打开时恢复。已有托管材料时可只保存
 *   来源或成对替换新文件；从电脑上传后展示实际写入的托管目录完整语义路径，不在
 *   界面回显私钥内容，也不写入浏览器存储。
 * - 保存由应用网关完成：校验 → 写配置与托管证书 → 按新参数重启 DSH Web；失败自动
 *   回滚旧配置与旧证书。成功/失败等接口反馈统一用 Toast，不在页面堆叠状态文案。
 * - 执行中的主按钮只显示 loading，不叠加 disabled；禁用色使用主题的语义变量。
 *
 * @module dsh-fnos/components/WebRuntimeCard
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  DshButton,
  DshEmpty,
  DshInput,
  DshModal,
  DshSelect,
  DshTag,
  DshTextArea,
  DshTooltip,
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
import { restoredTlsSource, tlsSelectionIncomplete, tlsSourceForSave, type TlsSource } from '../client/services/tls-source-state.ts'
import {
  appendTrustedEntry,
  checkPublicUrlTrusted,
  listenerSchemeForTls,
  trustedCommaFromText,
  trustedTextFromComma,
  type PublicUrlTrustCheck,
} from '../client/services/web-config-trusted.ts'
import { tlsManagedDisplayPaths } from '../contracts/path-display.ts'
import { notifyFailure, notifySuccess } from '../client/notify.ts'
import { FnosEmptyIllustration } from './FnosEmptyIllustration.tsx'
import { FnosAuthorizedPicker, type FnosAuthorizedPickerSelection } from './FnosAuthorizedPicker.tsx'
import { MenuSkeleton } from './MenuSkeleton.tsx'

type Translate = (key: FnosLocaleKey) => string

export interface WebRuntimeCardProps {
  readonly t: Translate
}

/** 从电脑选择或从 NAS 选择的证书/私钥文件；内容只保存在组件状态里，不回显。 */
interface SelectedFile {
  /** 选中文件的展示路径：NAS 文件为所选来源的语义化路径；上传文件为实际写入的托管语义路径。 */
  path: string
  content: string
}

/** 正在为哪个文件打开 NAS 选择器。 */
type PickerTarget = 'cert' | 'key'

/** 与 host 路由一致的 PEM 文本大小上限（128 KiB）。 */
const MAX_TLS_FILE_BYTES = 128 * 1024
const TLS_CERT_EXTENSIONS = ['.pem', '.crt', '.cer'] as const
const TLS_KEY_EXTENSIONS = ['.pem', '.key'] as const
const TLS_CERT_ACCEPT = TLS_CERT_EXTENSIONS.join(',')
const TLS_KEY_ACCEPT = TLS_KEY_EXTENSIONS.join(',')

/**
 * 字段来源标签：FNOS-076-11 按用户要求不再显示「菜单配置」，已配置字段留空；
 * 其余默认/环境/运行来源仍显示，便于判断清空后的回落值。
 */
const SOURCE_LABEL_KEY: Record<Exclude<DshWebConfigSource, 'config'>, FnosLocaleKey> = {
  env: 'webConfigSourceEnv',
  default: 'webConfigSourceDefault',
  runtime: 'webConfigSourceRuntime',
}

/** 证书/私钥两行的标题、选择按钮文案与可接受后缀；两行共用同一套渲染。 */
const FILE_ROW_META: Record<PickerTarget, { labelKey: FnosLocaleKey, selectKey: FnosLocaleKey, accept: string }> = {
  cert: { labelKey: 'webConfigTlsCertLabel', selectKey: 'webConfigTlsSelectCert', accept: TLS_CERT_ACCEPT },
  key: { labelKey: 'webConfigTlsKeyLabel', selectKey: 'webConfigTlsSelectKey', accept: TLS_KEY_ACCEPT },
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
  /** 首次或重试加载时只渲染骨架；不在骨架期间保留旧表单或先闪缺省页。 */
  const [pickerTarget, setPickerTarget] = useState<PickerTarget>()
  const [pickerLoading, setPickerLoading] = useState(false)
  /** 保存前检查发现可信访问地址未覆盖对外访问地址时的补充确认。 */
  const [trustedPrompt, setTrustedPrompt] = useState<PublicUrlTrustCheck>()

  const applySnapshot = useCallback((next: DshWebConfigSnapshotResponse): void => {
    const tls = next.resolved.tls === true
    // 恢复上次保存的来源；旧配置没有 tlsSource 时按上传处理，已有托管材料继续有效。
    const source = restoredTlsSource(tls, next.config.tlsSource)
    const values = {
      host: next.resolved.host,
      port: String(next.resolved.port),
      // 可信访问地址一行一个展示；快照与接口仍是英文逗号串。
      trusted: trustedTextFromComma(next.resolved.trustedHosts),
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
    setTrustedPrompt(undefined)
  }, [])

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setLoadFailed(false)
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
      // 展示 NAS 语义化路径（`存储空间 2/…`），而不是内部 `/vol…` 路径。
      const shownPath = entry.semanticPath || result.name
      if (target === 'cert') setCert({ path: shownPath, content: result.content })
      else setKey({ path: shownPath, content: result.content })
      closePicker()
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : ''
      notifyFailure(code === 'fnos-file-too-large' ? t('webConfigTlsFileTooLarge') : t('webConfigTlsReadFailed'))
      setPickerLoading(false)
    }
  }, [closePicker, pickerLoading, pickerTarget, t])

  const managedDisplay = useMemo(
    () => tlsManagedDisplayPaths(snapshot?.tlsManaged, typeof navigator === 'undefined' ? 'en-US' : navigator.language),
    [snapshot?.tlsManaged],
  )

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
      // 上传的证书由网关写入托管目录，展示目标托管文件的完整语义路径，而不是本地文件名。
      const shownPath = managedDisplay?.[target] ?? file.name
      if (target === 'cert') setCert({ path: shownPath, content })
      else setKey({ path: shownPath, content })
      return true
    } catch {
      notifyFailure(t('webConfigTlsReadFailed'))
      return false
    }
  }, [managedDisplay, t])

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
        } else if (cause.code === 'web-config-save-timeout') {
          // 超时只说明尚未确认最终结果，不能断言旧参数仍生效。
          notifyFailure(cause.message)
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
  // 已有托管材料可只保存来源；本次选择任一新文件后必须成对提供才能替换。
  const tlsIncomplete = tlsSelectionIncomplete({
    enabled: tlsEnabled,
    hasExisting: hasExistingTls,
    hasCert: cert !== undefined,
    hasKey: key !== undefined,
  })
  const editable = snapshot?.editable !== false
  const dirty = snapshot !== undefined && baseline !== undefined && (
    host !== baseline.host
    || port !== baseline.port
    || trustedCommaFromText(trusted) !== trustedCommaFromText(baseline.trusted)
    || publicUrl !== baseline.publicUrl
    || tlsSource !== baseline.tlsSource
    || cert !== undefined
    || key !== undefined
  )
  const busy = action !== undefined

  const buildInput = useCallback((trustedText: string): DshWebConfigSaveInput => {
    const input: DshWebConfigSaveInput = {
      webHost: host.trim(),
      webPort: port.trim(),
      // 多行文本按行拆成英文逗号串提交；兼容粘贴的英文逗号、去空行与重复项。
      trustedHosts: trustedCommaFromText(trustedText),
      publicUrl: publicUrl.trim(),
      tls: tlsEnabled,
    }
    const source = tlsSourceForSave(tlsEnabled, tlsSource)
    if (source !== undefined) input.tlsSource = source
    if (tlsEnabled && cert !== undefined && key !== undefined) {
      input.tlsCertPem = cert.content
      input.tlsKeyPem = key.content
    }
    return input
  }, [cert, host, key, port, publicUrl, tlsEnabled, tlsSource])

  /** 关闭补充确认：不保存，保留用户在表单里的输入。 */
  const closeTrustedPrompt = useCallback((): void => {
    setTrustedPrompt(undefined)
  }, [])

  /** 用户确认加入：把对外访问地址的 authority 追加到可信列表并继续本次保存。 */
  const confirmTrustedAddition = useCallback((): void => {
    if (trustedPrompt === undefined || busy) return
    const nextTrusted = appendTrustedEntry(trusted, trustedPrompt.authority)
    setTrustedPrompt(undefined)
    setTrusted(nextTrusted)
    void submit(buildInput(nextTrusted), 'save')
  }, [buildInput, busy, submit, trusted, trustedPrompt])

  const save = useCallback((): void => {
    if (!dirty || tlsIncomplete) return
    const check = checkPublicUrlTrusted(publicUrl, trusted, listenerSchemeForTls(tlsEnabled))
    // 只有配置了合法的对外访问地址且当前可信列表未覆盖其域名与端口时才提示补充。
    if (check !== undefined && !check.covered) {
      setTrustedPrompt(check)
      return
    }
    void submit(buildInput(trusted), 'save')
  }, [buildInput, dirty, publicUrl, submit, tlsEnabled, tlsIncomplete, trusted])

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
    setTrustedPrompt(undefined)
  }, [baseline, snapshot])

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 's' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      event.stopPropagation()
      save()
    }
  }, [save])

  if (loading) {
    return (
      <MenuSkeleton
        variant="form"
        rows={3}
        withAction
        className="dsh-fnos-webconfig-skeleton-root"
        label={t('webConfigLoading')}
      />
    )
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

  const sourceTag = (source: DshWebConfigSource): React.ReactNode => {
    // 「菜单配置」文案全部去除：字段已保存时不再显示来源标签。
    if (source === 'config') return null
    return (
      <DshTag size="small" color={source === 'env' ? 'green' : source === 'runtime' ? 'cyan' : 'grey'}>
        {t(SOURCE_LABEL_KEY[source])}
      </DshTag>
    )
  }

  const resetSelection = (): void => { setCert(undefined); setKey(undefined) }

  return (
    <section className="dsh-fnos-webconfig" aria-label={t('configSectionWeb')} onKeyDown={handleKeyDown}>
      <p className="dsh-fnos-webconfig-intro">{t('webConfigIntro')}</p>
      {/* 非网关/本地环境没有网关写接口：展示真实运行值与配置，但明确只读。 */}
      {editable ? null : (
        <p className="dsh-fnos-webconfig-readonly" role="note">{t('webConfigReadonlyHint')}</p>
      )}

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
        <DshTextArea
          id="dsh-fnos-webconfig-trusted"
          className="dsh-fnos-webconfig-trusted"
          value={trusted}
          rows={4}
          placeholder={t('webConfigFieldTrustedPlaceholder')}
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
          {tlsSource === 'off' ? null : (
            <div className="dsh-fnos-webconfig-files">
              {(Object.keys(FILE_ROW_META) as PickerTarget[]).map((target) => {
                const meta = FILE_ROW_META[target]
                const selectedFile = target === 'cert' ? cert : key
                // 本次新选显示来源或目标托管路径；已保存且托管材料就绪时显示实际生效的托管路径。
                const shownPath = selectedFile?.path ?? (hasExistingTls ? managedDisplay?.[target] : undefined)
                const asNas = tlsSource === 'nas'
                return (
                  <div key={target} className="dsh-fnos-webconfig-file">
                    <span className="dsh-fnos-webconfig-file-label">{t(meta.labelKey)}</span>
                    {asNas ? (
                      <DshButton
                        theme="borderless"
                        type="tertiary"
                        size="small"
                        disabled={busy || !editable}
                        onClick={() => { setPickerTarget(target) }}
                      >
                        {t(meta.selectKey)}
                      </DshButton>
                    ) : (
                      <DshUpload
                        action="local"
                        className="dsh-fnos-webconfig-upload"
                        showUploadList={false}
                        limit={1}
                        accept={meta.accept}
                        disabled={busy || !editable}
                        customRequest={({ fileInstance, onSuccess, onError }) => {
                          void readUpload(fileInstance, target).then((ok) => {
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
                          {t(meta.selectKey)}
                        </DshButton>
                      </DshUpload>
                    )}
                    {/* 选择/上传后在按钮右侧显示完整语义路径；过长省略并悬停看全称。 */}
                    {shownPath === undefined ? null : (
                      <DshTooltip content={shownPath} className="dsh-fnos-webconfig-path-tip">
                        <span className="dsh-fnos-webconfig-file-path">{shownPath}</span>
                      </DshTooltip>
                    )}
                  </div>
                )
              })}
            </div>
          )}        </div>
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
        visible={trustedPrompt !== undefined}
        onCancel={closeTrustedPrompt}
        onOk={confirmTrustedAddition}
        okText={t('webConfigTrustedMissingConfirm')}
        cancelText={t('cancel')}
        title={t('webConfigTrustedMissingTitle')}
        width={480}
        centered
        maskClosable={!busy}
      >
        <p className="dsh-fnos-webconfig-trusted-prompt">
          {t('webConfigTrustedMissingBody').replace('{address}', trustedPrompt?.authority ?? '')}
        </p>
      </DshModal>

      <DshModal
        visible={pickerTarget !== undefined}
        onCancel={closePicker}
        footer={null}
        width={520}
        centered
        maskClosable={!pickerLoading}
        // 选择器统一显示「文件与文件夹」，不再随证书/私钥场景改名
        title={t('inputPickerTitle')}
      >
        {pickerTarget === undefined ? null : (
          <FnosAuthorizedPicker
            t={t}
            selectionMode="single"
            selectionType="file"
            allowedExtensions={pickerTarget === 'cert' ? TLS_CERT_EXTENSIONS : TLS_KEY_EXTENSIONS}
            showAuthorizeButton={false}
            allowContextMenu={false}
            disabled={pickerLoading}
            /* 嵌套在证书/私钥弹框内：外层标题已是「文件与文件夹」，去掉选择器自身投影与重复标题栏。 */
            hideShadow
            hideHeader
            width="100%"
            height={420}
            onSelect={(entry) => { void chooseNasFile(entry) }}
            onFloatingChange={() => undefined}
          />
        )}
      </DshModal>
    </section>
  )
}
