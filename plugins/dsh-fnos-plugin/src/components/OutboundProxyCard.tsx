/**
 * 「高级设置 → 代理」卡片（FNOS-077）。
 *
 * 让模型请求、插件接口与插件安装子进程经代理出网：填写 HTTP(S) 代理地址与
 * 不走代理列表，保存后由宿主写入 `$DSH_HOME/.env` 的托管块（保留其它用户变量），
 * 随后**立即重启 DSH Web**：上游启动时读取 `.env` 并安装全局代理。
 *
 * - 卡片位于「高级设置」tab（原工具箱）内，复用 `ToolboxSection` 外壳与共享
 *   Semi 组件；不使用物理值样式或硬编码颜色。
 * - 不再提供独立的重启按钮或待重启提示：保存与重启合并为同一动作，保存中
 *   按钮显示 loading；保存成功即调用 `restartFnosWeb()`（复用既有宿主重启路由
 *   与 PID 轮询并重载页面），重启失败以 Toast 提示手动重启。
 * - 继承环境已设置冲突的代理变量时提示环境变量优先；`ALL_PROXY` 等不由本功能
 *   管理的变量同样提示。
 *
 * @module dsh-fnos/components/OutboundProxyCard
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { DshButton, DshEmpty, DshInput, DshTextArea } from '@tnnevol/dsh-semi-ui'
import type { FnosLocaleKey } from '../client/locales.ts'
import {
  noProxyListFromText,
  noProxyTextFromList,
  isValidNoProxyEntry,
  isValidOutboundProxyUrl,
  type OutboundProxySnapshot,
} from '../contracts/outbound-proxy-contract.ts'
import {
  OutboundProxySaveError,
  fetchOutboundProxy,
  saveOutboundProxy,
} from '../client/services/outbound-proxy-client.ts'
import { restartFnosWeb } from '../client/services/web-actions.ts'
import { notifyFailure, notifySuccess } from '../client/notify.ts'
import { FnosEmptyIllustration } from './FnosEmptyIllustration.tsx'
import { ToolboxSection } from './ToolboxSection.tsx'
import { MenuSkeleton } from './MenuSkeleton.tsx'

type Translate = (key: FnosLocaleKey) => string

export interface OutboundProxyCardProps {
  readonly t: Translate
}

/**
 * 客户端预校验：与服务端使用同一组纯函数，先把错误字段转成可读提示；
 * 服务端仍独立完整校验，客户端校验不放宽任何规则。
 */
function validateDraft(proxyUrl: string, noProxyText: string): readonly ('proxyUrl' | 'noProxy')[] {
  const url = proxyUrl.trim()
  if (url === '') return []
  const fields: ('proxyUrl' | 'noProxy')[] = []
  if (!isValidOutboundProxyUrl(url)) fields.push('proxyUrl')
  const entries = noProxyListFromText(noProxyText)
  if (entries.some(entry => !isValidNoProxyEntry(entry))) fields.push('noProxy')
  return fields
}

/**
 * 代理卡片。
 * @param props - 组合后的 props。
 * @param props.t - 翻译函数。
 * @returns 卡片元素。
 */
export function OutboundProxyCard({ t }: OutboundProxyCardProps): React.ReactNode {
  const [snapshot, setSnapshot] = useState<OutboundProxySnapshot>()
  const [savedUrl, setSavedUrl] = useState('')
  const [savedNoProxy, setSavedNoProxy] = useState('')
  const [proxyUrl, setProxyUrl] = useState('')
  const [noProxy, setNoProxy] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ readonly url: boolean, readonly noProxy: boolean }>({ url: false, noProxy: false })
  const restartingRef = useRef(false)

  const apply = useCallback((next: OutboundProxySnapshot): void => {
    const url = next.config.proxyUrl
    const listText = noProxyTextFromList(next.config.noProxy)
    setSnapshot(next)
    setSavedUrl(url)
    setSavedNoProxy(listText)
    setProxyUrl(url)
    setNoProxy(listText)
    setFieldErrors({ url: false, noProxy: false })
  }, [])

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setLoadFailed(false)
    try {
      const next = await fetchOutboundProxy()
      apply(next)
      setLoadFailed(false)
    } catch {
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [apply])

  useEffect(() => { void load() }, [load])

  const dirty = proxyUrl.trim() !== savedUrl || noProxyListFromText(noProxy).join(',') !== noProxyListFromText(savedNoProxy).join(',')
  const busy = saving

  const save = useCallback(async (): Promise<void> => {
    if (busy || !dirty || restartingRef.current) return
    const fields = validateDraft(proxyUrl, noProxy)
    if (fields.length > 0) {
      setFieldErrors({ url: fields.includes('proxyUrl'), noProxy: fields.includes('noProxy') })
      const messages = [
        ...(fields.includes('proxyUrl') ? [t('outboundProxyInvalidUrl')] : []),
        ...(fields.includes('noProxy') ? [t('outboundProxyInvalidNoProxy')] : []),
      ]
      notifyFailure(messages.join(' '))
      return
    }
    setFieldErrors({ url: false, noProxy: false })
    setSaving(true)
    try {
      const next = await saveOutboundProxy(proxyUrl, noProxy)
      const cleared = next.config.proxyUrl === ''
      apply(next)
      // 保存与重启合并：保存成功即触发重启，成功时页面由 restartFnosWeb 重载；
      // 重启成功提示放在重载之后不可见，改为先提示已保存再等待重载/失败提示。
      restartingRef.current = true
      notifySuccess(t(cleared ? 'outboundProxyCleared' : 'outboundProxySaved'))
      try {
        await restartFnosWeb()
      } catch {
        notifyFailure(t('outboundProxyRestartFailed'))
      } finally {
        restartingRef.current = false
      }
    } catch (cause) {
      if (cause instanceof OutboundProxySaveError && cause.fields.length > 0) {
        setFieldErrors({ url: cause.fields.includes('proxyUrl'), noProxy: cause.fields.includes('noProxy') })
        const invalidUrl = cause.fields.includes('proxyUrl')
        const invalidNo = cause.fields.includes('noProxy')
        notifyFailure(invalidUrl && invalidNo
          ? `${t('outboundProxyInvalidUrl')} ${t('outboundProxyInvalidNoProxy')}`
          : invalidUrl ? t('outboundProxyInvalidUrl') : t('outboundProxyInvalidNoProxy'))
      } else {
        notifyFailure(t('outboundProxyFailed'))
      }
    } finally {
      setSaving(false)
    }
  }, [apply, busy, dirty, noProxy, proxyUrl, t])

  const discard = useCallback((): void => {
    if (busy) return
    setProxyUrl(savedUrl)
    setNoProxy(savedNoProxy)
    setFieldErrors({ url: false, noProxy: false })
  }, [busy, savedNoProxy, savedUrl])

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 's' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      event.stopPropagation()
      void save()
    }
  }, [save])

  const titleId = 'dsh-fnos-outbound-proxy-title'

  if (loading) {
    return (
      <ToolboxSection id={titleId} title={t('outboundProxyTitle')} description={t('outboundProxyDescription')}>
        <MenuSkeleton variant="form" rows={2} withAction label={t('outboundProxyLoading')} />
      </ToolboxSection>
    )
  }

  if (loadFailed || snapshot === undefined) {
    return (
      <DshEmpty
        className="dsh-fnos-proxy-empty"
        image={<FnosEmptyIllustration size={120} />}
        title={t('outboundProxyLoadFailedTitle')}
        description={(
          <span className="dsh-fnos-proxy-empty-desc">
            {t('outboundProxyLoadFailedHint')}
            <button type="button" className="dsh-fnos-authorized-button" onClick={() => { void load() }}>
              {t('retry')}
            </button>
          </span>
        )}
      />
    )
  }

  if (!snapshot.available) {
    return (
      <DshEmpty
        className="dsh-fnos-proxy-empty"
        image={<FnosEmptyIllustration size={120} />}
        title={t('outboundProxyUnavailableTitle')}
        description={(
          <span className="dsh-fnos-proxy-empty-desc">
            {t('outboundProxyUnavailableHint')}
            <button type="button" className="dsh-fnos-authorized-button" onClick={() => { void load() }}>
              {t('retry')}
            </button>
          </span>
        )}
      />
    )
  }

  const overridden = snapshot.overridden

  return (
    <ToolboxSection
      id={titleId}
      title={t('outboundProxyTitle')}
      description={t('outboundProxyDescription')}
    >
      <div className="dsh-fnos-outbound" onKeyDown={handleKeyDown}>
        {overridden.length > 0 ? (
          <p className="dsh-fnos-outbound-inherited" role="note">
            {t('outboundProxyInheritedHint').replace('{names}', overridden.join(', '))}
          </p>
        ) : null}

        <div className="dsh-fnos-webconfig-field">
          <label className="dsh-fnos-webconfig-label" htmlFor="dsh-fnos-outbound-url">
            <span>{t('outboundProxyUrlLabel')}</span>
          </label>
          <DshInput
            id="dsh-fnos-outbound-url"
            value={proxyUrl}
            placeholder={t('outboundProxyUrlPlaceholder')}
            disabled={busy}
            aria-invalid={fieldErrors.url}
            onChange={(value: string) => {
              setProxyUrl(value)
              setFieldErrors(previous => ({ ...previous, url: false }))
            }}
          />
          {fieldErrors.url
            ? <p className="dsh-fnos-outbound-error" role="alert">{t('outboundProxyInvalidUrl')}</p>
            : <p className="dsh-fnos-webconfig-hint">{t('outboundProxyUrlHint')}</p>}
        </div>

        <div className="dsh-fnos-webconfig-field">
          <label className="dsh-fnos-webconfig-label" htmlFor="dsh-fnos-outbound-no-proxy">
            <span>{t('outboundProxyNoProxyLabel')}</span>
          </label>
          <DshTextArea
            id="dsh-fnos-outbound-no-proxy"
            className="dsh-fnos-outbound-noproxy"
            value={noProxy}
            rows={3}
            placeholder={t('outboundProxyNoProxyPlaceholder')}
            disabled={busy}
            aria-invalid={fieldErrors.noProxy}
            onChange={(value: string) => {
              setNoProxy(value)
              setFieldErrors(previous => ({ ...previous, noProxy: false }))
            }}
          />
          {fieldErrors.noProxy
            ? <p className="dsh-fnos-outbound-error" role="alert">{t('outboundProxyInvalidNoProxy')}</p>
            : <p className="dsh-fnos-webconfig-hint">{t('outboundProxyNoProxyHint')}</p>}
        </div>

        <div className="dsh-fnos-authorized-row dsh-fnos-authorized-row--end dsh-fnos-outbound-actions">
          <DshButton
            theme="borderless"
            type="tertiary"
            size="small"
            disabled={busy || !dirty}
            onClick={discard}
          >
            {t('discard')}
          </DshButton>
          <DshButton
            theme="solid"
            type="primary"
            size="small"
            loading={saving}
            disabled={busy || !dirty}
            onClick={() => { void save() }}
          >
            {saving ? t('outboundProxyRestarting') : t('save')}
          </DshButton>
        </div>
      </div>
    </ToolboxSection>
  )
}
