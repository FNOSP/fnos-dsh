---
type: C4 Component
title: contracts
status: stable
groma:
  id: account-login-contract
  parent: fnos-settings-plugin
  code:
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/account-login-contract.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/authorized-directories-contract.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/dependency-repair-contract.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/dsh-web-contract.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/gateway-proxy-contract.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/outbound-proxy-contract.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/path-display.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/presented-open-contract.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/runtime-status-contract.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/session-log-export-contract.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/settings-document-contract.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/static-assets-contract.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/theme-contract.ts
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/theme-schema.ts
      symbol: FnosSettingsSchema
    - scanner: typescript
      file: plugins/dsh-fnos-plugin/src/contracts/web-actions-contract.ts
---
