---
type: C4 Component
title: host
status: stable
groma:
  id: dsh-opencode-plugin-src-host-auth
  parent: opencode-plugin
  code:
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/host/auth.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/host/catalog.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/host/console-client.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/host/credentials.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/host/preferences.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/host/provider.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/host/routes.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/host/usage.ts
    - scanner: typescript
      file: plugins/dsh-opencode-plugin/src/host/entitlement.ts
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [plugins/dsh-opencode-plugin/src/host/routes.ts](../../../../../../plugins/dsh-opencode-plugin/src/host/routes.ts) | [plugins/dsh-opencode-plugin/src/index.ts](../../../../../../plugins/dsh-opencode-plugin/src/index.ts) | Invokes supplied callbacks: endpointPlan, entitlement, preferencesChanged, routes | typescript |
