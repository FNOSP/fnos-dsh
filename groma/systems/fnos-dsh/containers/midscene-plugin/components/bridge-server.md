---
type: C4 Component
title: host
status: stable
groma:
  id: bridge-server
  parent: midscene-plugin
  code:
    - scanner: typescript
      file: plugins/dsh-midscene-plugin/src/host/bridge-server.ts
    - scanner: typescript
      file: plugins/dsh-midscene-plugin/src/host/convert.ts
    - scanner: typescript
      file: plugins/dsh-midscene-plugin/src/host/catalog.ts
    - scanner: typescript
      file: plugins/dsh-midscene-plugin/src/host/model-choice.ts
    - scanner: typescript
      file: plugins/dsh-midscene-plugin/src/host/reasoning.ts
    - scanner: typescript
      file: plugins/dsh-midscene-plugin/src/host/settings-routes.ts
    - scanner: typescript
      file: plugins/dsh-midscene-plugin/src/host/skills.ts
    - scanner: typescript
      file: plugins/dsh-midscene-plugin/src/host/stream.ts
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [plugins/dsh-midscene-plugin/src/host/settings-routes.ts](../../../../../../plugins/dsh-midscene-plugin/src/host/settings-routes.ts) | [plugins/dsh-midscene-plugin/src/index.ts](../../../../../../plugins/dsh-midscene-plugin/src/index.ts) | Invokes supplied callbacks: listModels, readConfig, resolveModel, resolveSlots, update | typescript |
