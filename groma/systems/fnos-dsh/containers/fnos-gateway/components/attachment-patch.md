---
type: C4 Component
title: install-callback-helper
status: stable
groma:
  id: attachment-patch
  parent: fnos-gateway
  code:
    - scanner: typescript
      file: packages/fnos-gateway/src/install-callback-helper/attachment-patch.ts
      symbol: patchDshAttachmentLocal
    - scanner: typescript
      file: packages/fnos-gateway/src/install-callback-helper/common.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/install-callback-helper/cwd-migration.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/install-callback-helper/index.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/install-callback-helper/logger.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/install-callback-helper/npm-registry.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/install-callback-helper/node-pty.ts
      symbol: prepareNodePty
    - scanner: typescript
      file: packages/fnos-gateway/src/install-callback-helper/node-version.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/install-callback-helper/pnpm-version.ts
      symbol: satisfiesPnpmVersion
    - scanner: typescript
      file: packages/fnos-gateway/src/install-callback-helper/trusted-hosts.ts
    - scanner: typescript
      file: packages/fnos-gateway/src/install-callback-helper/web-runtime-detect.ts
---
