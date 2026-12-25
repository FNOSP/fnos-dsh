---
type: C4 Component
title: host
status: stable
groma:
  id: auth-routes
  parent: codex-auth-plugin
  code:
    - scanner: typescript
      file: plugins/dsh-codex-auth-plugin/src/host/auth-routes.ts
    - scanner: typescript
      file: plugins/dsh-codex-auth-plugin/src/host/credential-mirror.ts
    - scanner: typescript
      file: plugins/dsh-codex-auth-plugin/src/host/auth.ts
    - scanner: typescript
      file: plugins/dsh-codex-auth-plugin/src/host/usage.ts
    - scanner: typescript
      file: plugins/dsh-codex-auth-plugin/src/host/adapter.ts
    - scanner: typescript
      file: plugins/dsh-codex-auth-plugin/src/host/model-capability-heal.ts
    - scanner: typescript
      file: plugins/dsh-codex-auth-plugin/src/host/model-refresh.ts
    - scanner: typescript
      file: plugins/dsh-codex-auth-plugin/src/host/store.ts
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [plugins/dsh-codex-auth-plugin/src/host/auth-routes.ts](../../../../../../plugins/dsh-codex-auth-plugin/src/host/auth-routes.ts) | [plugins/dsh-codex-auth-plugin/src/index.ts](../../../../../../plugins/dsh-codex-auth-plugin/src/index.ts) | Invokes supplied callback: update | typescript |
