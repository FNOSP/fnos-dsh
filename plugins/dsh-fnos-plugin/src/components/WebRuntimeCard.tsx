/**
 * 「Web 参数」分组（FNOS-069）：管理 DSH Web 的监听地址、监听端口与可信访问地址。
 *
 * - 默认值优先读菜单保存的配置；菜单未设置的字段回退到安装/升级探测写入的环境
 *   变量，再回退内置默认。每个字段下方标注当前来源。
 * - 保存由应用网关完成：校验 → 写 dsh-web.json → 按新参数重启 DSH Web；失败自动
 *   回退旧参数，界面就地显示原因并保留用户输入。
 * - 「恢复默认」把三项都清空为跟随环境变量默认值。
 *
 * @module dsh-fnos/components/WebRuntimeCard
 */

import { useCallback, useEffect, useState } from 'react'
import { DshButton, DshEmpty, DshInput, DshTag, DshTypography } from '@tnnevol/dsh-semi-ui'
import type { FnosLocaleKey } from '../client/locales.ts'
import type { DshWebConfigFieldError, DshWebConfigSnapshotResponse, DshWebConfigSource } from '../contracts/dsh-web-contract.ts'
import {
  DshWebConfigSaveError,
  fetchDshWebConfig,
  saveDshWebConfig,
} from '../client/services/web-config-client.ts'
import { notifyFailure, notifySuccess } from '../client/notify.ts'
import { FnosEmptyIllustration } from './FnosEmptyIllustration.tsx'

type Translate = (key: FnosLocaleKey) => string

export interface WebRuntimeCardProps {
  readonly t: Translate
}

const SOURCE_LABEL_KEY: Record<DshWebConfigSource, FnosLocaleKey> = {
  config: 'webConfigSourceConfig',
  env: 'webConfigSourceEnv',
  default: 'webConfigSourceDefault',
}

function fieldErrorText(t: Translate, error: DshWebConfigFieldError): string {
  const labelKey: Record<DshWebConfigFieldError['field'], FnosLocaleKey> = {
    webHost: 'webConfigFieldHost',
    webPort: 'webConfigFieldPort',
    trustedHosts: 'webConfigFieldTrusted',
  }
  const detail = error.detail === undefined ? '' : `（${error.detail}）`
  if (error.code === 'invalid-port') return `${t(labelKey[error.field])}: ${t('webConfigInvalidPort')}${detail}`
  if (error.code === 'invalid-trusted-hosts') return `${t(labelKey[error.field])}: ${t('webConfigInvalidTrusted')}${detail}`
  if (error.code === 'host-not-local') return `${t(labelKey[error.field])}: ${t('webConfigInvalidLocalHost')}${detail}`
  return `${t(labelKey[error.field])}: ${t('webConfigInvalidHost')}${detail}`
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
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [error, setError] = useState<DshWebConfigFieldError[]>([])
  const [notice, setNotice] = useState<'saved' | 'restored' | 'unavailable'>()

  const applySnapshot = useCallback((next: DshWebConfigSnapshotResponse): void => {
    setSnapshot(next)
    setHost(next.config.webHost ?? '')
    setPort(next.config.webPort === undefined ? '' : String(next.config.webPort))
    setTrusted(next.config.trustedHosts ?? '')
  }, [])

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const next = await fetchDshWebConfig()
      applySnapshot(next)
      setLoadFailed(false)
      setError([])
    } catch {
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [applySnapshot])

  useEffect(() => { void load() }, [load])

  const submit = useCallback(async (input: { webHost: string, webPort: string, trustedHosts: string }, succeeded: 'saved' | 'restored'): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError([])
    setNotice(undefined)
    try {
      const next = await saveDshWebConfig(input)
      applySnapshot(next)
      setNotice(succeeded)
      notifySuccess(t('webConfigSaved'))
    } catch (cause) {
      if (cause instanceof DshWebConfigSaveError) {
        setError(cause.fields)
        if (cause.snapshot !== undefined) applySnapshot(cause.snapshot)
        if (cause.status === 422) {
          setNotice(undefined)
          setError([{ field: 'webPort', code: 'restart-failed', message: cause.message }])
        } else if (cause.status === 403) {
          setNotice('unavailable')
        }
      } else {
        setError([{ field: 'trustedHosts', code: 'save-failed', message: t('webConfigSaveFailed') }])
      }
      notifyFailure(t('webConfigSaveFailed'))
    } finally {
      setBusy(false)
    }
  }, [applySnapshot, busy, t])

  const save = useCallback((): void => {
    void submit({ webHost: host.trim(), webPort: port.trim(), trustedHosts: trusted.trim() }, 'saved')
  }, [host, port, trusted, submit])

  const restoreDefaults = useCallback((): void => {
    setHost('')
    setPort('')
    setTrusted('')
    void submit({ webHost: '', webPort: '', trustedHosts: '' }, 'restored')
  }, [submit])

  const discard = useCallback((): void => {
    if (snapshot === undefined) return
    setHost(snapshot.config.webHost ?? '')
    setPort(snapshot.config.webPort === undefined ? '' : String(snapshot.config.webPort))
    setTrusted(snapshot.config.trustedHosts ?? '')
    setError([])
    setNotice(undefined)
  }, [snapshot])

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 's' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      event.stopPropagation()
      save()
    }
  }, [save])

  const editable = snapshot?.editable !== false
  const dirty = snapshot !== undefined && (
    host !== (snapshot.config.webHost ?? '')
    || port !== (snapshot.config.webPort === undefined ? '' : String(snapshot.config.webPort))
    || trusted !== (snapshot.config.trustedHosts ?? '')
  )

  if (loading) {
    return <p className="dsh-fnos-webconfig-loading">{t('webConfigLoading')}</p>
  }

  if (loadFailed || snapshot === undefined) {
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

  const resolved = snapshot.resolved
  const sourceTag = (source: DshWebConfigSource): React.ReactNode => (
    <DshTag size="small" color={source === 'config' ? 'blue' : source === 'env' ? 'green' : 'grey'}>
      {t(SOURCE_LABEL_KEY[source])}
    </DshTag>
  )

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
          placeholder={resolved.defaults.host}
          onChange={(value: string) => { setHost(value); setError([]); setNotice(undefined) }}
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
          placeholder={String(resolved.defaults.port)}
          onChange={(value: string) => { setPort(value); setError([]); setNotice(undefined) }}
        />
        <p className="dsh-fnos-webconfig-hint">{`${t('webConfigFieldPortHint')}（${String(1)}-${String(65535)}）`}</p>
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
          placeholder={resolved.defaults.trustedHosts}
          onChange={(value: string) => { setTrusted(value); setError([]); setNotice(undefined) }}
        />
        <p className="dsh-fnos-webconfig-hint">{t('webConfigFieldTrustedHint')}</p>
      </div>

      {snapshot.web?.error === undefined ? null : (
        <p className="dsh-fnos-authorized-error">{`${t('webConfigLastError')}${snapshot.web.error}`}</p>
      )}
      {resolved.warnings.length === 0 ? null : (
        <p className="dsh-fnos-authorized-error">{`${t('webConfigWarnings')}${resolved.warnings.join('；')}`}</p>
      )}
      {error.length === 0 ? null : (
        <div className="dsh-fnos-authorized-error" role="alert">
          {error.map(item => (
            <p key={`${item.field}-${item.code}-${item.message}`} className="dsh-fnos-webconfig-error-line">
              {item.code === 'restart-failed' ? item.message : fieldErrorText(t, item)}
            </p>
          ))}
        </div>
      )}
      {notice === 'saved' ? <p className="dsh-fnos-webconfig-success" role="status">{t('webConfigSaved')}</p> : null}
      {notice === 'restored' ? <p className="dsh-fnos-webconfig-success" role="status">{t('webConfigRestored')}</p> : null}
      {notice === 'unavailable' ? <p className="dsh-fnos-authorized-error" role="alert">{t('webConfigAdminOnly')}</p> : null}
      {!editable ? <p className="dsh-fnos-authorized-error" role="alert">{t('webConfigUnavailableHint')}</p> : null}

      <div className="dsh-fnos-webconfig-actions">
        <DshTypography.Text type="tertiary" size="small" className="dsh-fnos-webconfig-saved-hint">
          {t('webConfigSavedHint')}
        </DshTypography.Text>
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
            disabled={busy || !editable || (resolved.sources.host === 'default' && resolved.sources.port === 'default' && resolved.sources.trustedHosts === 'default')}
            onClick={restoreDefaults}
          >
            {t('webConfigRestoreDefaults')}
          </DshButton>
          <DshButton
            theme="solid"
            type="primary"
            size="small"
            loading={busy}
            disabled={busy || !editable || !dirty}
            onClick={save}
          >
            {t('save')}
          </DshButton>
        </div>
      </div>
    </section>
  )
}
