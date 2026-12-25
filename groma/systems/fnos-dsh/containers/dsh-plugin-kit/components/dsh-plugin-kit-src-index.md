---
type: C4 Component
title: Index
status: stable
groma:
  id: dsh-plugin-kit-src-index
  parent: dsh-plugin-kit
  code:
    - scanner: typescript
      file: packages/dsh-plugin-kit/src/index.ts
    - scanner: typescript
      file: packages/dsh-plugin-kit/src/credential-permission.ts
    - scanner: typescript
      file: packages/dsh-plugin-kit/src/request-trust.ts
      symbol: isTrustedPluginRequest
    - scanner: typescript
      file: packages/dsh-plugin-kit/tsdown.config.ts
    - scanner: typescript
      file: packages/dsh-plugin-kit/vitest.config.ts
---
