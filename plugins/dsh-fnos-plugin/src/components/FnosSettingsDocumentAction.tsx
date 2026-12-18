/** fnOS replacement for DSH's settings.openDocument header action. */

import { useCallback, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { DshButton, DshIconSetting as IconSetting } from '@tnnevol/dsh-semi-ui'
import { classifyFnosEnvironment, hasFnosHostBridge } from '../client/services/environment.ts'
import { useFnosEnvironment } from '../client/services/use-fnos-environment.ts'
import { createTrimApp } from '../client/services/sdk.ts'
import { requestSettingsDocumentPath } from '../client/services/settings-document-client.ts'
import type { FnosLocaleKey } from '../client/locales.ts'

type Translate = (key: FnosLocaleKey) => string

type SettingsDocumentActionProps = PropsRuntime<'settings.action'> & PropsLocale<'settings.dsh-fnos'> & {
  t: Translate
}

export function FnosSettingsDocumentAction({ t }: SettingsDocumentActionProps) {
  const environment = useFnosEnvironment()
  const canOpen = hasFnosHostBridge(environment)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  const open = useCallback(async () => {
    setBusy(true)
    setError(false)
    try {
      const path = await requestSettingsDocumentPath()
      const sdk = createTrimApp()
      await sdk.ready()
      const resolved = classifyFnosEnvironment({ isWeb: sdk.isWeb, isStandaloneWeb: sdk.isStandaloneWeb })
      if (!hasFnosHostBridge(resolved)) throw new Error('fnOS host bridge is unavailable')
      await sdk.openFile(path)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }, [])

  // 宿主桥只在 NAS iframe 与 NAS App 可用；其余环境不渲染入口。
  if (!canOpen) return null
  return (
    <DshButton
      size="small"
      type="secondary"
      theme="outline"
      className="dsh-fnos-settings-document-button"
      disabled={busy}
      title={error ? t('settingsDocumentOpenFailed') : t('openSettingsDocument')}
      onClick={() => { void open() }}
    >
      <span className="dsh-fnos-settings-document-icon">
        <IconSetting />
      </span>
      {error ? t('settingsDocumentOpenFailed') : t('openSettingsDocument')}
    </DshButton>
  )
}
