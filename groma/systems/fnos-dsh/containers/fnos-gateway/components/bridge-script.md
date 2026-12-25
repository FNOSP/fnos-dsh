---
type: C4 Component
title: server
status: stable
groma:
  id: bridge-script
  parent: fnos-gateway
  code:
    - scanner: typescript
      file: packages/fnos-gateway/src/server/bridge-script.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/server/gateway-server.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/server/path-allowlist.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/server/proxy-request-log-middleware.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/server/proxy-request-log.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/server/proxy.ts
      symbol: createProxyHandler
    - scanner: typescript
      file: packages/fnos-gateway/src/server/recovery-page.ts
      symbol: recoveryPage
    - scanner: typescript
      file: packages/fnos-gateway/src/server/upstream-session.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/server/web-config-control.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/server/web-config-operations.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/server/web-process.ts
---
