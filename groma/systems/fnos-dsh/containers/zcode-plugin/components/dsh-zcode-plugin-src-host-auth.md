---
type: C4 Component
title: host
status: stable
groma:
  id: dsh-zcode-plugin-src-host-auth
  parent: zcode-plugin
  code:
    - scanner: typescript
      file: plugins/dsh-zcode-plugin/src/host/auth.ts
    - scanner: typescript
      file: plugins/dsh-zcode-plugin/src/host/catalog.ts
    - scanner: typescript
      file: plugins/dsh-zcode-plugin/src/host/console-client.ts
    - scanner: typescript
      file: plugins/dsh-zcode-plugin/src/host/credentials.ts
    - scanner: typescript
      file: plugins/dsh-zcode-plugin/src/host/preferences.ts
    - scanner: typescript
      file: plugins/dsh-zcode-plugin/src/host/provider.ts
    - scanner: typescript
      file: plugins/dsh-zcode-plugin/src/host/routes.ts
    - scanner: typescript
      file: plugins/dsh-zcode-plugin/src/host/usage.ts
    - scanner: typescript
      file: plugins/dsh-zcode-plugin/src/host/http/adapter.ts
    - scanner: typescript
      file: plugins/dsh-zcode-plugin/src/host/http/messages-client.ts
    - scanner: typescript
      file: plugins/dsh-zcode-plugin/src/host/start-plan-prefix.ts
    - scanner: typescript
      file: plugins/dsh-zcode-plugin/src/host/http/translate.ts
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [plugins/dsh-zcode-plugin/src/host/routes.ts](../../../../../../plugins/dsh-zcode-plugin/src/host/routes.ts) | [plugins/dsh-zcode-plugin/src/index.ts](../../../../../../plugins/dsh-zcode-plugin/src/index.ts) | Invokes supplied callbacks: preferencesChanged, routes | typescript |
