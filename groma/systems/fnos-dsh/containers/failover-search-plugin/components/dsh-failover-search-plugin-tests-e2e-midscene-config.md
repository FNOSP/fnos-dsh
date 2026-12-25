---
type: C4 Component
title: Core
status: stable
groma:
  id: dsh-failover-search-plugin-tests-e2e-midscene-config
  parent: failover-search-plugin
  code:
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/tests/e2e/midscene.config.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/tsdown.config.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/vitest.config.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/scripts/e2e.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/scripts/fetch-fallback.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/scripts/full-flow.ts
    - scanner: typescript
      file: plugins/dsh-failover-search-plugin/scripts/smoke.ts
---
