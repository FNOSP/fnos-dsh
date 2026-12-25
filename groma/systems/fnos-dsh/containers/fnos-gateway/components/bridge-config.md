---
type: C4 Component
title: config
status: stable
groma:
  id: bridge-config
  parent: fnos-gateway
  code:
    - scanner: typescript
      file: packages/fnos-gateway/src/config/bridge-config.ts
      symbol: serializeBridgeConfig
    - scanner: typescript
      file: packages/fnos-gateway/src/config/dsh-runtime-env.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/config/dsh-web-args.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/config/dsh-web-config.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/config/dsh-web-files.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/config/dsh-web-tls.ts
---
