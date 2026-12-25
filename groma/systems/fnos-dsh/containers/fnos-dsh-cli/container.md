---
type: C4 Container
title: 构建发布 CLI
status: stable
groma:
  id: fnos-dsh-cli
  parent: fnos-dsh
description: 统一管理检查、构建 FPK、版本发布与插件发布等工程任务
---

统一管理检查、构建 FPK、版本发布与插件发布等工程任务

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [构建发布 CLI](container.md "fnos-dsh-cli") | [GitHub](../../../../externals/github.md "github") | CI 构建与发布 | GitHub Actions/Releases |
| [构建发布 CLI](container.md "fnos-dsh-cli") | [npm Registry](../../../../externals/npm-registry.md "npm-registry") | 发布插件 | npm publish |
