---
name: example-cli
description: "示例 CLI 连接器：演示独立插件包如何通过官方 cliAccounts 把本机 CLI 和账号提供给模型与插件页。"
---

# Example CLI

这是 TASK-089.02 的最小示例技能。模型运行 `example-cli` 时，使用运行时上下文给出的绝对路径，不要按名称调用。

- 账号在 DSH 插件页的「示例 CLI 连接器」插件下连接或退出；不要自行打印或保存令牌。
- 配置目录由插件通过 `--home` 传入 `$DSH_HOME/connector/cli/example-cli`，不要改用用户终端里的默认配置。
- 演示命令：`status --json`、`version`、`sign-in`（插件页操作触发 `login --json`）、`sign-out`（触发 `logout`）。
