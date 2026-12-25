---
type: C4 Component
title: client
status: stable
groma:
  id: account-entry
  parent: opencode-plugin
  code:
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/account-entry.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/authorization-window.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/clipboard.ts
      symbol: copyToClipboard
    - scanner: react
      file: plugins/dsh-opencode-plugin/src/client/index.tsx
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/index.tsx
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/language-pack.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/locales.de.ts
      symbol: de
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/locales.es.ts
      symbol: es
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/locales.fr.ts
      symbol: fr
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/locales.it.ts
      symbol: it
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/locales.ja.ts
      symbol: ja
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/locales.ko.ts
      symbol: ko
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/locales.ru.ts
      symbol: ru
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/locales.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/account-data.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/auth-events.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/catalog-data.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/catalog-search.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/format.ts
      symbol: formatTimestamp
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/http.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/polling.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/preferences-data.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/registration.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/usage-data.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/usage-visibility.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/usage-windows.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/assets/empty-illustrations.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/client/services/model-limits.ts
---
