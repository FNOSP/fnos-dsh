---
type: C4 Component
title: 工程配置与脚本
status: stable
groma:
  id: bump-config
  parent: dev-tooling
  code:
    - scanner: typescript
      file: bump.config.ts
    - scanner: typescript
      file: commitlint.config.ts
      symbol: config
    - scanner: javascript
      file: scripts/community-duty.mjs
    - scanner: typescript
      file: eslint.config.ts
    - scanner: typescript
      file: scripts/eslint-plugin-json-config.ts
      symbol: plugin
    - scanner: typescript
      file: scripts/eslint-plugin-shell-format.ts
      symbol: plugin
    - scanner: typescript
      file: sponsor.config.ts
---
