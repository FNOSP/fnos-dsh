# AGENTS.md — fnOS DSH

## 文件定位

本文件只维护仓库级工作入口、文档导航、硬性约束和命令速查。
任务、里程碑与决策以 **backlog** 为单一事实源；需求、计划、测试用例/验收证据及追踪编号作为 backlog 任务（父子任务）维护并归属里程碑；`backlog/docs/` 只保留开发、构建发布、指南、插件说明、提示词等常青文档；主仓 `docs/` 仅保留面向公开用户的 VitePress 教程。

## 项目概览

本仓库用于维护飞牛 fnOS 上的 DeepSeek Harness 应用、DSH 插件、网关和构建发布工具。

当前应用：`apps/fn-deepseek-harness`（fnOS Native）。仓库当前没有 Docker 应用。

主要技术：pnpm Workspace、Turborepo、TypeScript、Shell、tsdown、Vite、VitePress 和 fnOS Native。

项目分为两个仓库：

- **主仓库（本仓库）**：应用、插件、网关和构建发布工具。`docs/` 只保留面向公共用户的 VitePress 教程。
- **backlog 私有仓库**：`backlog/` 目录（数据托管在 `gitee:tnnevol/backlog-todo` 的 `fnos-dsh` 分支），承载任务、里程碑、决策与常青内部文档（开发、构建发布、指南、插件说明、提示词等），由 backlog CLI、看板与静态导出提供内部查阅入口。

## 任务与工作流（backlog 为单一事实源）

**需求、计划、测试与验收都在 backlog 任务中维护**：需求为父任务，计划/测试/验收记录为其子任务（或按内容归属的既有父子任务），并按 release tag/版本线归属对应里程碑（见 `backlog decision view decision-013`）。用 backlog CLI/看板/静态导出作为内部查阅入口：

| 动作 | 命令 |
| --- | --- |
| 看板 | `pnpm run start --backlog` |
| 找活 | `backlog task list --ready`、`backlog task flow` |
| 认领 | `backlog task edit <id> -a @<name> -s "In Progress"` |
| 记录计划/进度 | `--plan`、`--append-notes`、`--add-modified-file`、`--comment` |
| 对齐问题 | `backlog task ask` / `backlog task answer` |
| 验收与收尾 | `--check-ac` 后 `--final-summary`，再 `-s Done` |
| 检索内部文档 | `backlog doc list`、任务用 `--doc` 关联 |
| 同步数据 | `git -C backlog add -A && git -C backlog commit -m "..." && git -C backlog push` |

完整工作规范见 `backlog agent-instructions`（`overview` / `task-creation` / `task-execution` / `task-finalization` / `records`）。

## 文档

- `docs/`：面向公共用户的教程——项目介绍（`index.md`）、FPK 应用介绍（`docs/apps/`）、各插件介绍（`docs/plugins/`），由 VitePress 构建并公开。
- `backlog/docs/`：内部常青文档，不公开。只含开发、构建发布、指南、插件说明、提示词等文档；需求、计划、测试、验收已迁入 backlog 任务，不再保留这四类文档（历史 SDD 规范仅作参考）；内部互链使用 backlog 文档路由（见 `开发/doc-links-spec.md`），不写 VitePress 根路径或文件相对路径。
- 应用和插件面向用户的说明只维护 `docs/apps/`、`docs/plugins/`，不把 `README.md` 作为现行说明入口。

## 必须遵守的约束

- 本地通过不等于 fnOS 验收完成；涉及 NAS 的功能必须在 backlog 任务中记录真实环境证据。
- 新增目录或文件前必须遵循目录结构约定（内部规范见 `backlog/docs/开发/directory-structure.md`），不得在根目录或模块内随意堆积。
- 临时脚本统一写在 `tmp/`（git 忽略）；禁止写到项目根目录或自行新建临时目录。
- 受版本管理的文件不得写入开发者本机绝对路径；使用相对路径、包名别名或运行时解析。
- 需求、计划、测试用例/验收证据及追踪编号写入 backlog 任务及其父子层级并归属对应里程碑，不再新建独立的需求/计划/测试/验收文档；不回改已完成的历史任务，确需补充时追加新任务或评论；内部链接使用 `/tasks/TASK-###` 或 backlog 文档路由（普通文档 `/documentation/file?path=...`，托管/归档文档 `/documentation/doc-N`）。
- 文档不写「当前机器」「本机」这类无法确认指代的说法；说明执行环境时写成确定对象（如 DSH Desktop、真实 fnOS NAS）。
- DSH Desktop 测试使用上游源码检出 `fork-pj/deepseek-harness` 的开发态 Desktop（检出位置由 `DSH_DESKTOP_APP_DIR` 指定），不使用系统安装的发行版壳；profile 仍指向项目 `.dsh/profiles/desktop`。
- 本地 DSH Web 与 DSH Desktop 测试 profile 默认只链接六个非 fnOS 插件，不内置 `@tnnevol/dsh-fnos`；fnOS 插件只在真实 fnOS NAS 验收，不得以样式/交互预览等理由把它放回测试 profile（由 `tooling/fnos-dsh-cli/src/core/local-profile.ts` 与 `tests/local-profile.spec.ts` 守卫）。
- 预设（尤其开发/测试预设）不得安装、试装或设默认到用户的常用 DSH profile（如 `~/.dsh/profiles/desktop`）；试装、验收与卸载测试只在隔离 `DSH_HOME`/profile 中进行。卸载前先把默认预设切回内置 `standard`；卸载后如报 `agent-preset/not-found`，按 `backlog/docs/插件说明/dsh-fnos-fpk-preset.md` 的恢复步骤清理 `selectedDefault` 残留（决策 `decision-011`）。
- `manifest` 使用 INI 格式，不改成 JSON。
- Native 应用使用 `defaults.run-as: "package"` 和 `username`，不要使用 `docker-<appname>` 前缀。
- 入口配置 `app/ui/config` 根据应用形态选择 `type: "url"` 或 `type: "iframe"`；Native 网关应用可使用 iframe。
- 修改 DSH Slot 前先检查已有 `id` 和 `priority`；不要制造相同 `id`、相同优先级的列表项。
- 不要编造项目中不存在的文档、API 或资源链接。
- Commit 描述和正文使用中文（type/scope 保持 Conventional Commits 规范）。
- **未推送的错误提交不得用回滚提交掩盖**：发现已提交但尚未推送到远程的修改有误（范围错误、误改其他模块等）时，先用临时本地备份分支保留原提交（仅本地、不推送），再把工作分支 `reset`/`rebase` 回正确基线并重写或移除错误提交；不得在正式历史中新增 `revert`/“回滚”提交来掩盖未推送的错误修改。只有已推送到远程的提交才使用后续 `revert`/修复提交。详见[参与贡献](backlog/docs/开发/contributing.md)。
- 代码注释使用中文、保持简洁，删除功能时同步删除对应注释。
- 每次功能完成及时更新 `apps/fn-deepseek-harness/manifest` 的 `desc` 与 `changelog`；`desc` 支持富文本（HTML）。
- 修改插件或项目的功能结束后，必须用 `pnpm run version` 更新插件或项目版本（两条独立提交：先功能改动，再版本提交）。
- **一次发布覆盖一批用户可感知的变化，不是一个提交**：同一功能的连续修补（改样式、改交互、改文案、修上一版引入的问题）累积到该功能收口后一次发布；中途仅为装机验证换号时档位**固定用 `patch`**，不按改动性质重算。
- **版本规则（a.b.c，以 [版本管理](backlog/docs/构建发布/versioning.md) 为准）**：未另行通知时默认只升 `patch`（`c + 1`）；DSH 基线升级做一次 `minor`（`b + 1`，`c` 归零，带 `--baseline`）；`major`（`a + 1`）只在用户主动提出或确认后使用，**禁止主动升级 `a`**。一次基线升级只升一次 `b`，后续适配与日常改动回到 `patch`。
- 发版前先做机器可判定的自查：`git log <上一个 tag>..HEAD --no-merges` 里的业务提交**必须同属一个功能主题/backlog 任务**；跨主题混发即违规。
- `pnpm run version` 产生的 Tag 只留本地不推送（命令内硬编码不 push），推送由发布者手动执行；非交互执行带 `--yes`。
- 官方上游项目只作为契约和行为参考，不直接修改或提交上游代码。
- 禁止通过 SSH 对测试机器上已安装的应用与文件做破坏性修改调试（替换产物、改配置、改凭据、手工灌数据）；SSH 只用于只读取证。验证猜想的唯一路径是：改项目代码 → 构建 FPK → 走应用中心正常安装 → 观察验证。

## 官方文档

涉及 fnOS 平台能力时，优先参考 [`fnnas-docs Skill`](https://github.com/tnnevol/skills/tree/main/skills/fnnas-docs)。

<!-- groma:start -->
<!-- groma-instructions-version: 2.0.0 -->
## Architecture map (Groma)

This map covers the project's parts, files, connections, and flows. It can be incomplete or out of date; then the code is right.

- Before searching code for structure, flows, or where changes go, use a separate shell call to run alone (no pipe or chain): `groma view --plain`.
- That starts at the top level; open any listed system, container, group, part, or flow with `groma view <id> --plain`.
- See a file's part and connections with `groma view <path> --plain`.
- Skip it for local edits in known files or unrelated work.
- Change `groma/` only with the `groma` CLI (see `groma agent-instructions`).
<!-- groma:end -->
