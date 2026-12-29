# @tnnevol/dsh-fnos-fpk-preset

适用于任意飞牛 fnOS FPK 应用的 DSH Agent 预设。它把开发、构建、安装和调试所需的工具与技能组合起来，不绑定某个仓库、应用名或本机路径。

- 新增“飞牛 FPK 开发”预设：在保留完整工具组合的前提下，使用专用的领域人设，并带入本包的 `fnos-fpk` 技能。
- `fnos-fpk` 技能覆盖 Native/Docker 起步、manifest 与生命周期、架构与签名核验、经 fnos-cli 预览并安装到用户指定的 NAS，以及只读日志诊断。
- 平台事实查询依赖用户环境可用的 `fnnas-docs`；NAS 操作依赖已安装的 `@fnnas-labs/fnos-cli` bundle（提供 `fnos-cli` 技能与启动器）。预设不会自动安装、登录、连接 NAS 或修改真实设备。

使用说明与安装方法见文档站“飞牛 FPK 开发预设”。

维护：`pnpm --filter @tnnevol/dsh-fnos-fpk-preset test`。本包是纯配置与文档，无需构建。

## 试装与卸载

- **试装只在隔离 profile**：开发或验证本预设时使用隔离的 `DSH_HOME`（例如仓库 `.dsh` 或临时目录），**不得安装到用户的常用 profile**（如 `~/.dsh/profiles/desktop`）。
- **先切回内置预设，再卸载**：在用户实际使用的 profile 中卸载本预设前，先把默认预设切回内置的「标准」（`standard`）。卸载 bundle 不会自动清理 `agent-preset-registry` 的 `selectedDefault`；若卸载后新建会话报 `agent-preset/not-found: Unknown agent preset: fnos-fpk`，把 profile 的 `selectedDefault` 改为 `standard`（或删除该项以回落到 `default`）后重新加载 profile。
