---
type: C4 Component
title: middleware
status: stable
groma:
  id: app-auth-callback
  parent: fnos-gateway
  code:
    - scanner: typescript
      file: packages/fnos-gateway/src/middleware/app-auth-callback.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/middleware/content-rewrite.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/middleware/path-rewrite.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/middleware/request-headers.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/middleware/response-headers.ts
---
