---
type: C4 Actor
title: Plugin User
status: stable
groma:
  id: plugin-user
---

在任意 DSH 客户端安装运行时插件的用户，用插件接入模型供应商、搜索或浏览器自动化能力。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [Plugin User](plugin-user.md "plugin-user") | [Codex 身份插件](../systems/fnos-dsh/containers/codex-auth-plugin/container.md "codex-auth-plugin") | 安装并使用 | DSH 插件页 |
| [Plugin User](plugin-user.md "plugin-user") | [OpenCode 模型插件](../systems/fnos-dsh/containers/opencode-plugin/container.md "opencode-plugin") | 安装并使用 | DSH 插件页 |
| [Plugin User](plugin-user.md "plugin-user") | [fnOS 系统集成插件](../systems/fnos-dsh/containers/fnos-settings-plugin/container.md "fnos-settings-plugin") | 使用飞牛设置 | DSH 设置 |
