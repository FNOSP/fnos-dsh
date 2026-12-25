---
type: C4 Component
title: commands
status: stable
groma:
  id: backlog
  parent: fnos-dsh-cli
  code:
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/backlog.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/build-gateway.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/build.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/check-catalog.ts
      symbol: runCheckCatalog
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/check-i18n.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/check.ts
      symbol: runCheck
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/market-index.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/docs.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/help.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/publish-tags.ts
      symbol: syncReleaseTags
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/publish.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/release-notes.ts
      symbol: runReleaseNotes
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/start.ts
      symbol: runStart
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/version-sync.ts
    - scanner: typescript
      file: tooling/fnos-dsh-cli/src/commands/version.ts
---
