---
id: FNOS-083
title: FNOS-083 v* Tag 自动发布 npm 插件
description: 推送 v* Tag 或手动重跑发布工作流时，在构建 FPK 的同时重新构建并通过 pnpm run publish 将仓库内插件发布到官方 npm，支持同 Tag 安全重跑，并以 npm 发布成功作为 GitHub Release 定稿门禁。
status: completed
owner: tnnevol
targetVersion: 10.2.1
lastVerified: 2026-12-24
---

# FNOS-083 v* Tag 自动发布 npm 插件

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-083 |
| 提出日期 | 2026-12-24 |
| 需求状态 | 已完成（2026-12-24 真实 Release `v10.2.1` 已发布，Actions run `51568579043` 成功，7 个插件 `10.2.1` 已上 npm 官方源且 `latest`/`next` 一致，市场索引已同步部署） |
| 关联计划 | [PLAN-FNOS-083 v* Tag 自动发布 npm 插件](/plans/PLAN-FNOS-083-ci-publish-npm-plugins) |
| 影响范围 | `.github/workflows/build-release.yml`、`tooling/fnos-dsh-cli` 的 `publish` 命令与官方 registry 查询、发布与工作流文档、GitHub Actions repository secret `NPM_TOKEN` |
| 不包含 | 不自动生成/提交插件市场索引；不改变 FPK 构建产物内容、版本号规则或 `/guide/nas-fpk-install` 安装链路；不替代真实 NAS 装机验证 |

## 需求背景

现有 `v*` Tag 工作流只创建草稿 Release、构建并上传 FPK、生成 Release 说明，不会把运行时插件发布到 npm。FPK 是瘦包，安装回调按 `apps/fn-deepseek-harness/app/published-dsh-plugins.json` 中的精确版本从 npm 拉取插件，因此源码与发布清单推进到新版本、而 npm 尚无对应精确版本时，用户即使拿到「官方发布的 Release」也会在插件安装阶段得到 `ERR_PNPM_NO_MATCHING_VERSION`。过去依靠推 Tag 前在开发机手工发布并校验，步骤容易遗漏，也不能覆盖推送后的自动发布。

需求是让推 `v*` Tag 时由 CI 复用 `pnpm run publish` 自动发布仓库内随包发布的插件，并与 FPK 构建一起作为 Release 定稿的必要条件；同一 Tag 重跑必须安全。

## 调研结论

| 结论 | 出处 | 影响的功能 | 状态 |
| --- | --- | --- | --- |
| 推送 `v*` Tag 只触发 `build-release.yml` 的草稿创建、FPK 构建与 Release 发布，没有 npm 发布 job | `.github/workflows/build-release.yml` 实际内容 | FNOS-083-01、02 | 已核实 |
| `pnpm run publish` 只用 pnpm 做 pack、校验 `catalog:` 已解析、publish 与 dist-tag，但不会先构建；必须由 CI 先重建插件及 CLI | `tooling/fnos-dsh-cli/src/commands/publish.ts`、`src/core/npm-auth.ts`、`src/commands/publish-tags.ts` | FNOS-083-01、02 | 已核实 |
| npm 官方 registry 的精确版本端点返回 `200` 表示存在、`404` 表示不存在；发布链路的查询与上传都显式使用 `https://registry.npmjs.org/` | 官方 registry 只读探测与 CLI 单测 | FNOS-083-03 | 已核实 |
| 插件市场索引生成器不在本仓库，CI 检出中不可用；publish 收尾可显式跳过索引同步，由具备生成器的维护环境另行同步 | 上游检出 `apps/plugin-market-generator`、CLI `market:index` 逻辑与市场文档 | FNOS-083-01、04 | 已核实 |
| GitHub 仓库 `FNOSP/fnos-dsh` 已配置名为 `NPM_TOKEN` 的 repository secret，工作流仅通过环境变量读取其值 | GitHub Actions secrets 列表（仅核对名称）；未读取或记录 secret 值 | FNOS-083-01、02 | 已核实 |

## 需求目标

| 编号 | 功能 | 用户可观察结果 |
| --- | --- | --- |
| FNOS-083-01 | `v*` Tag 触发 npm 发布 | `build-dsh` 构建 FPK 时，`publish-npm` 在全新 runner 上先重新构建全部随仓发布插件与 CLI，再执行 `pnpm run publish -- --all --skip-existing --skip-market-index`，通过官方源发布精确版本并同步 `latest` 与 `next` |
| FNOS-083-02 | 单一发布门禁与阶段可见 | `publish-release` 必须同时依赖 `build-dsh` 与 `publish-npm` 成功；任一失败时 `report-failure` 将 Release 保持草稿，并在 job summary 中列出 npm 阶段结果；`NPM_TOKEN` 缺失或 `pnpm whoami` 失败时在发布前失败 |
| FNOS-083-03 | 重跑安全与参数一致 | `--skip-existing` 仅把官方 registry 精确版本的 `200` 视为已发布并跳过发布和 dist-tag 同步，`404` 继续发布，其它状态或网络异常直接中止；Commander 的 kebab-case 布尔参数能正确还原到发布实现，尤其 `--skip-market-index` 不再被忽略 |
| FNOS-083-04 | 文档与回归保护 | `release.md`、`ci.md`、`versioning.md`、`github-workflows.md`、`commands-and-scripts.md`、`app-listing-spec.md`、`market.md` 同步新链路；单测与工作流契约测试覆盖跳过逻辑、鉴权配置、依赖门禁与失败汇报 |

## 行为约束

- 仅保留既有 `push.tags: v*` 与 `workflow_dispatch` 触发器，不增加 `push main` 自动发版；`workflow_dispatch` 必须传入目标 Tag，checkout 使用 <code v-pre>${{ inputs.release_tag || github.ref }}</code>。
- `publish-npm` 只使用 `contents: read`，不依赖 `GITHUB_TOKEN` 写 Release；npm 凭据只来自 `secrets.NPM_TOKEN`，不写进仓库、命令参数、日志或 job summary。
- `--all` 只发随仓库发布的插件，跳过 `localOnly` 的 `dsh-codebuddy-plugin`；不改变共享 `@tnnevol/dsh-semi-ui` 包不参与发布的约定。
- `--skip-existing` 跳过的版本不得重动其 `latest`/`next`，防止旧 Tag 重跑把 dist-tag 回退；不传该参数时保持原发布语义（仍发布并同步标签）。
- 发布命令继续使用 `pnpm pack` + `pnpm publish` 与 `pnpm dist-tag`，不引入 npm CLI；不改变发布失败时抛出、dist-tag 同步失败时降级警告的既有分层。
- CI 使用 `--skip-market-index`：Release 成功不代表插件市场索引已刷新，索引由维护者随后独立生成、核对并提交。

## 验收条件

| 编号 | 验收条件 | 判定方式 | 当前状态 |
| --- | --- | --- | --- |
| AC-01 | `publish-npm` 在 `prepare-release` 后运行，先冻结安装、重建插件与 CLI，再执行仓库 publish 命令 | 工作流解析 + `release-workflow.spec.ts` | 已通过（本地契约 + 真实 Actions run `51568579043`） |
| AC-02 | `NPM_TOKEN` 仅经 `env` 注入，临时 `NPM_CONFIG_USERCONFIG` 只含占位引用且先 `pnpm whoami` 自检；缺失时不发布 | 工作流契约测试 + pnpm 临时配置隔离验证 | 已通过（本地隔离 + 真实 `whoami` 输出 `better-vae` 且发布成功） |
| AC-03 | `publish-release` 的 `needs` 包含 `build-dsh` 与 `publish-npm`；`report-failure` 纳入 `publish-npm.result` 并保持草稿 | 工作流 YAML 解析 + 契约测试 | 工作流结构与失败条件契约通过；真实运行成功路径下 `report-failure` 按预期 skipped，失败路径未在真实 CI 实例化 |
| AC-04 | `--skip-existing` 的跳过/继续/异常分支与 kebab-case 参数还原有自动化用例且通过 | `publish.spec.ts`、`npm-registry.spec.ts` 与 CLI 全量测试 | 已通过（CLI 19 文件 183 条，定向 21 条） |
| AC-05 | 推 Tag 后真实 Actions 中 `publish-npm` 与 Release 成功，`published-dsh-plugins.json` 的精确版本可在 npm 取到 | 真实 `v*` Tag / `workflow_dispatch` 运行、Release 页面与官方 registry 校验 | 已通过（Release `v10.2.1` `draft=false`/Latest；7 个插件 exact `10.2.1` GET 200，`latest`/`next` 均 `10.2.1`） |

## 真实验收结果（2026-12-24）

- **推送**：`main` 推送到 `d0d5bb9e`（含功能提交 `ee476745` 与独立版本提交 `d0d5bb9e`），推送 Tag `v10.2.1`，触发 GitHub Actions run [`51568579043`](https://github.com/FNOSP/fnos-dsh/actions/runs/51568579043)。
- **CI 结果**：一次通过，未出现需删除异常 Release 或重新推送的情况。`Create draft release`、`Build DeepSeek Harness FPK`、`Publish npm plugins`、`Publish release` 均 `success`，`Report failed release` 按预期 `skipped`；`publish-npm` 11/11 Turbo 构建任务成功，`pnpm whoami` 通过并由 `NPM_TOKEN` 成功发布。
- **Release**：[`v10.2.1`](https://github.com/FNOSP/fnos-dsh/releases/tag/v10.2.1) 于 `2026-12-24T10:48:35Z` 定稿（`draft=false`、`prerelease=false`、GitHub 标记 `Latest`），包含 `fn-deepseek-harness-x86-v10.2.1-dsh-0.3.0-rc.2.fpk` 与 `fn-deepseek-harness-arm-v10.2.1-dsh-0.3.0-rc.2.fpk`（各 239,892 字节），说明由 `changelogithub` 生成并含本次 `ci` 提交。
- **npm 发布**：CI 日志确认 `@tnnevol/dsh-codex-auth`、`@tnnevol/dsh-failover-search`、`@tnnevol/dsh-fnos`、`@tnnevol/dsh-midscene`、`@tnnevol/dsh-opencode`、`@tnnevol/dsh-semi-ui-showcase`、`@tnnevol/dsh-zcode` 均发布 `10.2.1` 且同步 `latest/next: 10.2.1`。随后通过官方源 `pnpm view <包>@10.2.1 version` 核对 7/7 返回 `10.2.1`，`pnpm view <包> dist-tags --json` 核对 7/7 的 `latest` 与 `next` 均为 `10.2.1`。发布后数分钟内官方源对个别包曾短暂返回旧版本元数据，稍后复核全部一致。
- **索引补同步**：CI 按设计使用 `--skip-market-index`；Release 后在具备上游生成器的维护环境执行 `pnpm exec fnos-dsh-cli market:index` 退出码 0，生成器 `wrote ...: 7 plugin(s), 0 failed source(s)`，7 个插件 entries 均新增 `10.2.1` 版本与 `engines.dsh: 0.3.0-rc.2`。索引提交 `f0923e33` 已推送 `main`，Deploy Documentation run `51570397420` 成功；已部署索引与仓库文件 SHA-256 相同（`a97fb9272cabc42f0d4007b2e55df124422b33afb10cdedb709de83a8044ae06`），7 个插件最高版本均为 `10.2.1`。
- **证据**：[真实发布环境验收记录](/validation/FNOS-083-release-ci-10.2.1-2026-12-24)；[测试用例 FNOS-083](/tests/FNOS-083-ci-publish-npm-plugins)。

## 风险与回滚

- **凭据风险**：`NPM_TOKEN` 是需人工维护的 repository secret，存在到期与 npm 收紧绕过 2FA 令牌直接发布的限制；本次真实 CI 已确认 `NPM_TOKEN` 可用于发布，但日志出现 pnpm 尝试 OIDC 时因工作流未授予 `id-token: write` 而 `Skipped OIDC` 的警告，实际由 token 回退成功。后续仍应轮换 token，并优先评估迁移 npm Trusted Publishing（OIDC）或使用受限专用发布令牌；若将来凭据策略拒绝，Release 会停在草稿，已发布部分可由重跑跳过。
- **部分发布风险**：批量发布逐个包串行进行，中途失败时先前包已公开且不可撤回；用同一 Tag 重跑时 `--skip-existing` 会跳过已存在版本并继续缺失版本。本次 7 个包一次全部发布成功，未触发该分支；需要修正已发布内容时只能发新的 patch 版本。
- **索引滞后**：CI 不运行市场索引生成器，发布后需按文档补同步，否则「插件 → 发现」页仍显示旧版本快照。本次已于 `10.2.1` 发布后补跑生成器、提交索引 `f0923e33` 并确认 GitHub Pages 已提供新索引；今后每个 Tag 发布仍需执行同一收尾。
- **回滚**：未发布前可撤回工作流/CLI 提交并删除本地未推送 Tag；已推送后不重写公开 Tag，必要时回退后续版本中的 `publish-npm` 任务并推送新 patch 版本，已发布 npm 版本不删除，必要时用 `pnpm dist-tag` 修正标签。真实失败通过修正 secret/代码后 `workflow_dispatch` 重跑处理。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-24 | 登记 FNOS-083：为 Tag 发布链路新增 `publish-npm`、CLI `--skip-existing` 与参数还原修复，配置 `NPM_TOKEN` secret，完成本地验证；真实 CI 与 npm 发布待执行 |
| 2026-12-24 | 用户授权推送 `main` 与 Tag `v10.2.1`；真实 Actions run `51568579043` 一次通过（未触发异常 Release 清理/重推），7 个插件 `10.2.1` 已发布并核对，市场索引生成、提交并部署完成，需求验收通过并置为已完成 |
