---
type: C4 Component
title: E2E 测试工具
status: stable
groma:
  id: act-node
  parent: dev-tooling
  code:
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/act-node.ts
      symbol: actUntil
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/assert-node.ts
      symbol: assertInPage
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/click-node.ts
      symbol: clickInPage
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/connect.ts
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/desktop-cdp.ts
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/desktop-context.ts
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/desktop-nodes.ts
    - scanner: typescript
      file: packages/dsh-e2e-desktop/e2e/midscene.config.ts
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/index.ts
    - scanner: typescript
      file: packages/dsh-e2e-kit/tsdown.config.ts
    - scanner: typescript
      file: packages/dsh-e2e-kit/vitest.config.ts
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/env.ts
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/page-script.ts
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/project.ts
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/tab-policy.ts
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/upload-input.ts
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/upload-node.ts
      symbol: uploadFile
    - scanner: typescript
      file: packages/dsh-e2e-kit/src/verify.ts
---
