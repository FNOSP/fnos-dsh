---
type: C4 Actor
title: fnOS User
status: stable
groma:
  id: fnos-user
---

在飞牛 NAS 上安装、配置并使用 DeepSeek Harness 应用的用户，通过 NAS Web 打开 DSH 界面，管理授权目录、Web 参数与运行状态。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [fnOS User](fnos-user.md "fnos-user") | [fnOS 系统集成插件](../systems/fnos-dsh/containers/fnos-settings-plugin/container.md "fnos-settings-plugin") | 管理飞牛设置 | NAS Web 界面 |
| [fnOS User](fnos-user.md "fnos-user") | [fnOS 应用外壳](../systems/fnos-dsh/containers/fn-app/container.md "fn-app") | 安装并启动应用 | fnOS 应用中心 |
| [fnOS User](fnos-user.md "fnos-user") | [App Shell](../systems/fnos-dsh/containers/fn-app/components/app-shell.md "app-shell") | 安装并启动应用 | fnOS 应用中心 |
