---
type: C4 Component
title: Core
status: stable
groma:
  id: bridge-plugin
  parent: fnos-gateway
  code:
    - scanner: typescript
      file: packages/fnos-gateway/plugins/bridge-plugin.ts
      symbol: bridgeSourcePlugin
    - scanner: typescript
      file: packages/fnos-gateway/tsdown.config.ts
    - scanner: typescript
      file: packages/fnos-gateway/vitest.config.ts
    - scanner: typescript
      file: packages/fnos-gateway/tsdown.app.config.ts
    - scanner: typescript
      file: packages/fnos-gateway/tsdown.bridge.config.ts
---
