---
type: C4 Component
title: client
status: stable
groma:
  id: account-login-callback
  parent: fnos-settings-plugin
  code:
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/account-login-callback.ts
      symbol: parseCallbackInput
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/account-login-state.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/agent-skills-client.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/app-auth.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/authorized-directories-client.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/authorized-directories-eviction.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/authorized-directory-picker.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/shortcuts/browser-refresh-shortcut-matcher.ts
      symbol: isBrowserRefreshShortcut
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/shortcuts/browser-refresh-shortcut.ts
      symbol: installFnosBrowserRefreshShortcut
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/logger.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/config-dialog-store.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/dependency-repair-client.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/index.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/language-pack.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/locales.de.ts
      symbol: de
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/locales.es.ts
      symbol: es
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/locales.fr.ts
      symbol: fr
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/locales.it.ts
      symbol: it
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/locales.ja.ts
      symbol: ja
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/locales.ko.ts
      symbol: ko
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/locales.ru.ts
      symbol: ru
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/locales.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/environment.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/file-manager.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/file-opener.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/input-references/fnos-command-source.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/fnos-route-url.ts
      symbol: resolveFnosRouteUrl
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/shortcuts/fnos-settings-shortcut.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/gateway-proxy-client.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/header-utility-seats.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/input-references/input-reference-actions.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/input-references/input-reference-operation.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/input-references/input-references.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/language-sync.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/log-display.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/log-line-level.ts
      symbol: levelOfInstallLine
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/log-panel-store.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/log-time-prefix.ts
      symbol: stripTimePrefix
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/notify.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/npm-mirror-client.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/shortcuts/official-shortcuts.ts
      symbol: registerOfficialShortcuts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/open-url.ts
      symbol: openExternalUrl
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/outbound-proxy-client.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/path-opener.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/picker-layers.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/input-references/picker-result.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/input-references/picker-selection.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/input-references/picker-store.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/input-references/picker-tree.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/plugin-index-client.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/present-open.ts
      symbol: installFnosPresentedOpen
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/shortcuts/proxy-paths-save-shortcut.ts
      symbol: isProxyPathsSaveShortcut
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/runtime-env.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/runtime-status-client.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/sdk-carrier.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/sdk-title.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/sdk.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/session-log-export-client.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/session-log-nas-errors.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/session-markdown-copy.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/settings-document-client.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/sidebar-groups.ts
      symbol: createFnosSidebarGroups
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/task-store.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/theme-bridge.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/theme-controller.ts
      symbol: createThemeController
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/theme-persistence.ts
      symbol: createThemePersistence
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/tls-source-state.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/use-fnos-environment.ts
      symbol: useFnosEnvironment
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/web-actions.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/web-config-client.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/services/web-config-trusted.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/client/shortcuts/workspace-authorized-shortcut.ts
      symbol: installWorkspaceAuthorizedShortcut
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [plugins/dsh-fnos-plugin/src/client/services/gateway-proxy-client.ts](../../../../../../plugins/dsh-fnos-plugin/src/client/services/gateway-proxy-client.ts) | [plugins/dsh-fnos-plugin/src/components/InstalledPluginsPanel.tsx](../../../../../../plugins/dsh-fnos-plugin/src/components/InstalledPluginsPanel.tsx) | Invokes supplied callbacks: onDone, onError, onSnapshot, onUpdates | typescript |
| [plugins/dsh-fnos-plugin/src/client/services/runtime-status-client.ts](../../../../../../plugins/dsh-fnos-plugin/src/client/services/runtime-status-client.ts) | [plugins/dsh-fnos-plugin/src/components/RuntimeLogPanel.tsx](../../../../../../plugins/dsh-fnos-plugin/src/components/RuntimeLogPanel.tsx) | Invokes supplied callbacks: onEntry, onError, onOpen, onSnapshot | typescript |
| [plugins/dsh-fnos-plugin/src/client/services/runtime-status-client.ts](../../../../../../plugins/dsh-fnos-plugin/src/client/services/runtime-status-client.ts) | [plugins/dsh-fnos-plugin/src/components/RuntimeProcessList.tsx](../../../../../../plugins/dsh-fnos-plugin/src/components/RuntimeProcessList.tsx) | Invokes supplied callbacks: onError, onOpen, onProcesses | typescript |
| [plugins/dsh-fnos-plugin/src/client/services/runtime-status-client.ts](../../../../../../plugins/dsh-fnos-plugin/src/client/services/runtime-status-client.ts) | [plugins/dsh-fnos-plugin/src/components/RuntimeStatusCard.tsx](../../../../../../plugins/dsh-fnos-plugin/src/components/RuntimeStatusCard.tsx) | Invokes supplied callbacks: onError, onOpen | typescript |
