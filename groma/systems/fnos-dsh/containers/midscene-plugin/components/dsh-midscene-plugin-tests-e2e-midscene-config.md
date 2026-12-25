---
type: C4 Component
title: Core
status: stable
groma:
  id: dsh-midscene-plugin-tests-e2e-midscene-config
  parent: midscene-plugin
  code:
    - scanner: typescript
      file: plugins/dsh-midscene-plugin/tests/e2e/midscene.config.ts
    - scanner: typescript
      file: plugins/dsh-midscene-plugin/tsdown.config.ts
    - scanner: typescript
      file: plugins/dsh-midscene-plugin/vitest.config.ts
    - scanner: typescript
      file: plugins/dsh-midscene-plugin/tests/host/helpers/settings-routes-harness.ts
---
