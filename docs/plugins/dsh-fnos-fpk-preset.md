# 飞牛 FPK 开发调试预设

[`@tnnevol/dsh-fnos-fpk-preset`](https://github.com/FNOSP/fnos-dsh/tree/main/packages/dsh-fnos-fpk-preset) 提供一个面向**任意飞牛 fnOS FPK 应用**的 DSH Agent 预设。它不针对某个仓库或项目，也不修改内置的标准预设。

选择「飞牛 FPK 开发」后，会话保留常规的文件、搜索、终端、技能、规划、子代理和网络工具，并增加：

- 面向 fnOS 应用开发的领域人设：先读项目规则，再核实平台事实、构建和安全安装。
- 随包提供的 `fnos-fpk` 技能：Native/Docker 起步、manifest 与生命周期、x86/arm 产物与签名核验、安装预演和权限边界，以及只读日志诊断。
- 到用户指定的 NAS 操作时，按需加载 `fnos-cli` 的启动器与只读命令。

预设只组合工具和指引；**不会**自动安装 `fnnas-docs`、`fnos-cli`、登录 NAS 或执行任何设备写入。

## 前提

| 能力 | 来源 | 用途 |
| --- | --- | --- |
| `fnnas-docs` | 用户自己的技能或工作区技能 | 查官方 fnOS 字段、权限、向导和打包规则 |
| `fnos-cli` | `@fnnas-labs/fnos-cli` DSH bundle | 在指定 NAS 上只读检查、预演并（经授权后）安装 FPK、查日志 |

没有这些技能时，预设仍会使用其他工具；开发或诊断过程中会明确缺少哪些平台资料或操作能力，不会捏造字段、参数或已完成的操作。

## 安装到当前 DSH profile

从本仓库检出安装，指向包目录即可，**不需要**先运行一个针对应用的构建：

```sh
dsh plugin --profile <你的 profile> add /绝对路径/fnos-dsh/packages/dsh-fnos-fpk-preset
```

也可以在已运行 DSH 的「插件管理」中安装这个本地目录。安装后只影响**新建的会话**；已有会话保持原组合。重新加载或重启 profile 后，打开新会话，在预设选择器中选「飞牛 FPK 开发」。

本包是本地私有 bundle，不需要发布到 npm，也不随 fnOS 应用的 FPK 安装包分发。它安装到当前电脑的 DSH profile；这与把应用 FPK 安装到 NAS 是两件不同的事。

## 在工作中如何使用

1. 给出你正在开发或准备安装的应用项目。助手会先读该项目的说明、构建方式和版本规则，再据平台文档开发或打包。
2. 需要查平台事实时，助手加载 `fnnas-docs`；需要处理指定 NAS 时，先确认目标、读取状态并加载 `fnos-cli`。
3. 安装前助手会给出产物、目标架构、目标 NAS 与版本，先运行不带写入的预演。**实际安装前需要你明确同意**；登录码、密码和令牌不会写进项目或回复。
4. 安装后以独立证据核实版本、状态与实际功能；本地检查或「构建成功」不等于真实 NAS 验收完成。

## 安全边界

`fnos-fpk` 要求在预演之后另行取得实际写入许可，不自动接受签名风险，不把 `--yes` 当成用户授权，也不靠 SSH 热改已安装应用。日志先按范围筛选并脱敏，诊断结论区分证据和假设。具体操作依据 `fnos-cli` 当前版本的 `--help` 和该包内技能；本页不复制可能过期的完整命令表。

完整工作流见随包 [`fnos-fpk` 技能](https://github.com/FNOSP/fnos-dsh/blob/main/packages/dsh-fnos-fpk-preset/skills/fnos-fpk/SKILL.md)。与项目特定安装流程（如本仓库的 [从电脑上传 FPK 到 NAS 并安装](/guide/nas-fpk-install)）一起使用时，两边的授权与验证要求都需满足。
