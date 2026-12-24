---
id: FNOS-083
title: FNOS-083 v* Tag 自动发布 npm 插件
description: 推送 v* Tag 或手动重跑发布工作流时，在构建 FPK 的同时重新构建并通过 pnpm run publish 将仓库内插件发布到官方 npm，支持同 Tag 安全重跑，并以 npm 发布成功作为 GitHub Release 定稿门禁。
status: in-review
owner: tnnevol
targetVersion: 10.2.1
lastVerified: 2026-12-24
---

# FNOS-083 v* Tag 自动发布 npm 插件

| 项目 | 内容 |
| --- | --- |
| 需求编号 | FNOS-083 |
| 提出日期 | 2026-12-24 |
| 需求状态 | 已实现并通过本地静态、契约与单测验证；待用户确认推送并在首次真实 Actions 运行中验收（未推送 `main`/Tag，未实际发布 npm） |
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
| AC-01 | `publish-npm` 在 `prepare-release` 后运行，先冻结安装、重建插件与 CLI，再执行仓库 publish 命令 | 工作流解析 + `release-workflow.spec.ts` | 本地通过 |
| AC-02 | `NPM_TOKEN` 仅经 `env` 注入，临时 `NPM_CONFIG_USERCONFIG` 只含占位引用且先 `pnpm whoami` 自检；缺失时不发布 | 工作流契约测试 + pnpm 临时配置隔离验证 | 本地通过；真实 Actions 待验收 |
| AC-03 | `publish-release` 的 `needs` 包含 `build-dsh` 与 `publish-npm`；`report-failure` 纳入 `publish-npm.result` 并保持草稿 | 工作流 YAML 解析 + 契约测试 | 本地通过 |
| AC-04 | `--skip-existing` 的跳过/继续/异常分支与 kebab-case 参数还原有自动化用例且通过 | `publish.spec.ts`、`npm-registry.spec.ts` 与 CLI 全量测试 | 本地通过 |
| AC-05 | 推 Tag 后真实 Actions 中 `publish-npm` 与 Release 成功，`published-dsh-plugins.json` 的精确版本可在 npm 取到 | 真实 `v*` Tag / `workflow_dispatch` 运行、Release 页面与官方 registry 校验 | **未执行（待授权推送）** |

## 风险与回滚

- **凭据风险**：`NPM_TOKEN` 是需人工维护的 repository secret，存在到期与 npm 收紧绕过 2FA 令牌直接发布的限制；应纳入轮换，优先评估迁移 npm Trusted Publishing（OIDC）或使用受限专用发布令牌。若真实 CI 因凭据策略失败，Release 会停在草稿，不影响已构建 FPK 的复用或在 npm 侧产生半发布（已发布部分可由重跑跳过）。
- **部分发布风险**：批量发布逐个包串行进行，中途失败时先前包已公开且不可撤回；用同一 Tag 重跑时 `--skip-existing` 会跳过已存在版本并继续缺失版本。需要修正已发布内容时只能发新的 patch 版本。
- **索引滞后**：CI 不运行市场索引生成器，发布后需按文档补同步，否则「插件 → 发现」页仍显示旧版本快照。
- **回滚**：未发布前可撤回工作流/CLI 提交并删除本地未推送 Tag；已推送后不重写公开 Tag，必要时回退后续版本中的 `publish-npm` 任务并推送新 patch 版本，已发布 npm 版本不删除，必要时用 `pnpm dist-tag` 修正标签。真实失败通过修正 secret/代码后 `workflow_dispatch` 重跑处理。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-24 | 登记 FNOS-083：为 Tag 发布链路新增 `publish-npm`、CLI `--skip-existing` 与参数还原修复，配置 `NPM_TOKEN` secret，完成本地验证；真实 CI 与 npm 发布待执行 |
