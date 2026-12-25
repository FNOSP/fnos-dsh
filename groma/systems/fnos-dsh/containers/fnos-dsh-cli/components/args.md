---
type: C4 Component
title: core
status: stable
groma:
  id: args
  parent: fnos-dsh-cli
  code:
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/args.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/catalog-drift.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/command-args.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/market-index.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/npm-registry.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/dsh-baseline.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/fpk-artifacts.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/fpk-platform.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/fpk-staging.ts
      symbol: withStagedFpkPlatform
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/local-profile.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/npm-auth.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/package.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/process.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/core/turbo.ts
---
