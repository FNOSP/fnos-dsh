---
id: FNOS-083
title: FNOS-083 v* Tag 自动发布 npm 插件测试用例
description: 验证 publish-npm 的构建与发布顺序、临时 npmrc 与 NPM_TOKEN 注入、Release 定稿和失败汇报门禁，以及 --skip-existing 和 CLI kebab-case 参数还原；记录真实 GitHub Actions、Release 与 npm 发布验收及市场索引补同步结果。
requirement: /requirements/FNOS-083-ci-publish-npm-plugins
plan: /plans/PLAN-FNOS-083-ci-publish-npm-plugins
status: 通过
owner: tnnevol
targetVersion: 10.2.1
lastVerified: 2026-12-24
verifiedAt: 2026-12-24
---

# FNOS-083 v* Tag 自动发布 npm 插件测试用例

> 关联需求：[FNOS-083 v* Tag 自动发布 npm 插件](/requirements/FNOS-083-ci-publish-npm-plugins)；关联计划：[PLAN-FNOS-083](/plans/PLAN-FNOS-083-ci-publish-npm-plugins)。

## 测试范围与需求分析

被测对象为 `.github/workflows/build-release.yml` 的 Tag 发布链路与 `tooling/fnos-dsh-cli` 的 `publish` 命令。关键风险是：FPK 定稿早于 npm 发布成功导致瘦包装不上、重复 Tag 运行重复发布或误动 dist-tag、npm 凭据进入日志/文件或缺失时仍发起发布、registry 查询异常被误判为可发布、Commander 布尔选项名还原错误导致跳过参数失效。

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-083-01 | `publish-npm` 在 `v*` Tag / 手动入口触发，先构建插件与 CLI 再调用 `pnpm run publish -- --all --skip-existing --skip-market-index` | 未重建陈旧 `lib/`、漏掉 CLI 构建、发布参数遗漏或写入错误 |
| FNOS-083-02 | `publish-release` 依赖 `build-dsh` + `publish-npm`；`report-failure` 含 npm result 并保持草稿；`NPM_TOKEN` 仅 env 注入、临时 npmrc 与 whoami 自检先于发布 | Release 在 npm 失败时被定稿、secret 泄漏、空 secret 时仍尝试发布、job 权限过大 |
| FNOS-083-03 | `--skip-existing` 的已存在跳过/缺失继续/不可读拒绝/异常中止；`publishArgs` 还原 `--skip-existing` 与 `--skip-market-index` | 网络故障误发、旧 Tag 重跑把 `latest`/`next` 拉回、kebab-case 参数被忽略 |
| FNOS-083-04 | CLI 全量测试/typecheck、工作流 YAML、SDD、文档构建与差异检查；文档描述一致 | 旧「必须先手工发布 npm」流程或三个 job 旧描述残留 |

## 测试环境

| 对象 | 环境 | 执行方式 |
| --- | --- | --- |
| CLI 发布逻辑、registry 查询、工作流契约 | 开发工作区，Node 24，pnpm 11.16.0 | `pnpm --filter @tnnevol/fnos-dsh-cli test`、`pnpm --filter @tnnevol/fnos-dsh-cli run typecheck`、`pnpm run publish -- --help`；网络与 `runCommand` 均用测试桩，不触发真实发布 |
| 工作流 YAML 结构 | Ruby Psych 解析器 | `ruby -ryaml -e '... YAML.load_file(".github/workflows/build-release.yml") ...'` |
| pnpm 临时 npmrc 注入机制 | 隔离 `HOME` 与临时 `NPM_CONFIG_USERCONFIG`，使用故意无效的测试 token | 只读 `pnpm config list` / `pnpm whoami` 验证读取路径与拒绝结果；不向真实 npm 发起发布 |
| GitHub secret 名称 | `FNOSP/fnos-dsh` GitHub API（管理员身份） | `gh secret list` 只核对 `NPM_TOKEN` 存在；不读取或输出值 |
| GitHub Actions 真实发布 | GitHub Actions Ubuntu runner / 官方 npm registry / GitHub Pages | 经用户授权推送 `main`（`d0d5bb9e`）与 Tag `v10.2.1`，观察 run `51568579043`；官方源核对 7 个精确版本与 `latest`/`next`；补跑 `market:index`、推送 `f0923e33` 并核对部署 run `51570397420` 与线上索引 |

## 测试用例

| 用例ID | 功能 | 测试标题 | 前置条件 | 测试步骤 | 预期结果 | 结果 |
| --- | --- | --- | --- | --- | --- | --- |
| TC-083-01 | FNOS-083-01 | 保留 Tag/手动触发并新增 publish-npm 依赖关系 | 工作流已修改 | Ruby 解析 YAML；读取 workflow 文本 | 仍含 `tags: v*` 与 `workflow_dispatch`；jobs 含 `publish-npm`；其 `needs` 指向 `prepare-release` | 通过（YAML jobs = prepare-release, build-dsh, publish-npm, publish-release, report-failure） |
| TC-083-02 | FNOS-083-01 | `publish-npm` 先冻结安装并按过滤集构建插件与 CLI，再发布 | 工作流已修改 | 阅读/断言 `release-workflow.spec.ts` | 含 `pnpm install --frozen-lockfile`、`pnpm exec turbo run build --filter='./plugins/*...' --filter @tnnevol/fnos-dsh-cli`、`pnpm run publish -- --all --skip-existing --skip-market-index`，构建先于发布 | 通过 |
| TC-083-03 | FNOS-083-02 | npm 鉴权仅用 env 与临时占位 npmrc，先 whoami 后发布，不 echo secret | 工作流已修改 | 运行工作流契约测试；核对部署权限 | 步骤顺序为构建 → 配置 → whoami → 发布；<code v-pre>NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}</code> 仅 env；`umask 077`；`NPM_CONFIG_USERCONFIG=$RUNNER_TEMP/.npmrc`；空值即退出；`publish-npm` 权限 `contents: read`；无真实 token/日志输出 | 通过 |
| TC-083-04 | FNOS-083-02 | Release 定稿与失败汇报必须覆盖 npm 阶段 | 工作流已修改 | Ruby 解析 `publish-release`/`report-failure` 的 `needs`；运行契约测试 | `publish-release.needs` 含 `prepare-release`、`build-dsh`、`publish-npm`；`report-failure.needs` 含 npm；条件检查 `needs.publish-npm.result != 'success'`；summary 含 `NPM_RESULT` 与「发布 npm 插件」行；失败时 PATCH `draft=true` | 通过 |
| TC-083-05 | FNOS-083-03 | `--skip-existing` 已在 npm 存在的版本跳过发布与 dist-tag 同步 | 单测桩 `isVersionPublished=true` | `runPublish(['--plugin','alpha','--skip-existing'])` | 调用查询 `('@tnnevol/dsh-codebuddy','1.2.3')`；不调用 `pnpm pack/publish`、`syncReleaseTags`；日志提示已存在跳过且不动标签 | 通过 |
| TC-083-06 | FNOS-083-03 | 仅跳过已存在版本，缺失版本继续 pack、发布和同步标签 | 两个插件，首个存在、第二个不存在 | `runPublish(['--skip-existing'])` | 查询顺序对应两包；只对第二个（`dsh-codex-auth`）执行 `pnpm publish`；`syncReleaseTags` 仅调用一次且带正确包/版本 | 通过 |
| TC-083-07 | FNOS-083-03 | 不传 `--skip-existing` 保持原发布语义，不查询 registry | 不传该参数 | `runPublish(['--all'])` | `isVersionPublished` 未调用；仍发布并同步标签 | 通过 |
| TC-083-08 | FNOS-083-03 | 开启 `--skip-existing` 但读不到版本号时拒绝继续 | `package.json` 无 version | `runPublish(['--plugin','alpha','--skip-existing'])` | 抛出中文版本号错误；不查 registry、不 pack/publish | 通过 |
| TC-083-09 | FNOS-083-03 | registry 查询抛错时中止，不能当作未发布 | 桩查询抛 registry 503 类错误 | `runPublish(['--plugin','alpha','--skip-existing'])` | 抛出且不调用任何发布命令 | 通过 |
| TC-083-10 | FNOS-083-03 | registry 精确版本查询仅把 200/404 当确定结果 | 桩 `fetch` | 调用 `isVersionPublished('@tnnevol/dsh-fnos','10.0.1')` 与 `'10.1.33'`；模拟 401/503、`fetch` reject | 200→true、404→false；其它 HTTP 状态抛 `HTTP <code>`；网络异常抛「无法查询 npm registry 上的 包@版本」；URL 编码 scope/slash；带 JSON Accept 与 AbortSignal | 通过 |
| TC-083-11 | FNOS-083-03 | CLI 参数还原保留 kebab-case，`--help` 展示新选项 | 构建 CLI 并调用帮助 | `publishArgs({...})` 单测；`pnpm run publish -- --help` | `--all`、`--skip-existing`、`--skip-market-index`、`--plugin <name>` 正确传入；帮助列出 `--skip-existing` 与 `--skip-market-index` | 通过 |
| TC-083-12 | FNOS-083-02 | pnpm 临时 npmrc 使用占位符并与开发机登录隔离 | 隔离 `HOME`，临时配置含占位 token；无效 token 场景配测试 registry 并运行 `pnpm whoami`；本地回环 mock registry 返回模拟身份 | `pnpm config get registry`、`pnpm config list`、`pnpm whoami --registry <测试或回环地址>` | registry 读取临时文件值；token 显示为 `(protected)`；无效测试 token 得到 401 且退出码 1，未回退到开发机有效凭据；回环 mock 收到带 `${MOCK_AUTH_TOKEN}` 展开值的 `Authorization: Bearer` 后返回模拟身份（未向 npm 发起 whoami，脚本随后终止挂起子进程） | 通过（真实 pnpm 配置隔离与占位符展开验证） |
| TC-083-13 | FNOS-083-01 | `FNOSP/fnos-dsh` 的 `NPM_TOKEN` repository secret 已配置 | GitHub CLI 已认证 | `gh secret list --repo FNOSP/fnos-dsh` | 列表中包含 `NPM_TOKEN`（只核对名称，不读取值） | 通过 |
| TC-083-14 | FNOS-083-04 | CLI 全量单测与类型检查通过 | 本地实现完成，无正在进行的外部发布 | `pnpm --filter @tnnevol/fnos-dsh-cli test`、`pnpm --filter @tnnevol/fnos-dsh-cli run typecheck` | 全部测试文件/用例通过，typecheck 退出码 0 | 通过（19 文件 183 条） |
| TC-083-15 | FNOS-083-04 | 仓内 SDD、文档构建、差异与全量检查通过 | 新 SDD 文档与索引已登记 | `git diff --check`、`pnpm run check -- --sdd`、`pnpm run build -- --docs`、`pnpm run check -- --all`、改动文件 ESLint | 全部退出码 0；文档无断链或 Vue SSR 渲染错误；SDD 为 81 需求 / 81 计划 / 70 测试文档；`check --all` 28/28 任务成功；改动文件 ESLint 0 错误 | 通过（最终 `check --all` 退出码 0；`build --docs` 18.77s；Turborepo 构建 11/11） |
| TC-083-16 | FNOS-083-01、02、05 | 推送 Tag 后真实 GitHub Actions 发布 npm 插件并核对 Release/registry | 已推送包含新工作流的 `main` 与 `v10.2.1` Tag，`NPM_TOKEN` 有效 | 观察 Actions `Build FPK & Release` run `51568579043`：`prepare-release`、`build-dsh`、`publish-npm` → `publish-release`；核对 Release 非 draft、7 个插件精确版本 GET 200、`latest`/`next` 正确；补跑 `market:index` 提交索引并核对部署 | `publish-npm` 与 `publish-release` 成功；清单中各精确版本可在官方 npm 取得（200 且版本一致）；索引同步；若 token 策略拒绝则停在草稿且无半发布误判 | 通过（run `51568579043` success，`report-failure` skipped；Release `v10.2.1` 定稿且为 Latest；7/7 插件 `10.2.1` 已发布，`latest`/`next` 均为 `10.2.1`；索引 `f0923e33` 已部署且线上与本地一致；未执行真实 NAS 安装） |

## 执行结果

- **定向用例**：`pnpm --filter @tnnevol/fnos-dsh-cli exec vitest run --config vitest.config.ts tests/publish.spec.ts tests/npm-registry.spec.ts tests/release-workflow.spec.ts tests/npm-auth.spec.ts tests/publish-tags.spec.ts` → 5 文件、29 条通过（首轮曾因测试本身误匹配注释失败，见 BUG-02）。
- **CLI 全量**：`pnpm --filter @tnnevol/fnos-dsh-cli test` → 19 文件、183 条全部通过（包含新增 `npm-registry.spec.ts`、`release-workflow.spec.ts` 与扩充的 `publish.spec.ts`）。`pnpm --filter @tnnevol/fnos-dsh-cli run typecheck` → `tsc -p tsconfig.json` 退出码 0。
- **工作流结构**：Ruby `YAML.load_file('.github/workflows/build-release.yml')` 解析得到 jobs `["prepare-release","build-dsh","publish-npm","publish-release","report-failure"]`；`publish-npm.needs` 为 `"prepare-release"`，`publish-release.needs` 为 `["prepare-release","build-dsh","publish-npm"]`。
- **CLI 帮助**：`pnpm run publish -- --help` 列出 `--plugin`、`--all`、`--skip-existing`、`--skip-market-index` 与描述；未触发发布。
- **鉴权隔离与占位符展开**：在隔离 `HOME` 的临时配置下，`pnpm config get registry` 返回测试配置中的 `https://example.invalid/`，`pnpm config list` 显示 token 为 `(protected)`，使用故意无效 token 的 `pnpm whoami --registry https://registry.npmjs.org/` 返回 `ERR_PNPM_WHOAMI_FAILED`（401）且退出码 1，未回退到开发环境原有有效登录。另用本地回环 HTTP mock registry 收到 pnpm 请求 `/pnpm` 且 `Authorization` 为 `Bearer <mock-secret-123>`，确认 `.npmrc` 里的 `${MOCK_AUTH_TOKEN}` 在运行时从环境变量展开；仅使用模拟值，没有向 npm 发起 whoami。
- **GitHub secret**：`gh secret list --repo FNOSP/fnos-dsh` 已确认存在 `NPM_TOKEN`（及既有的其它 secret），未读取值、未在日志或文档写入凭据。
- **仓库门禁与构建**：`git diff --check` 通过；`pnpm run check -- --all` 退出码 0，输出 `SDD docs check passed: 81 requirement document(s), 81 plan document(s), 70 test document(s)`、`i18n check passed: 9 locale(s) × 22 key(s), 6 plugin(s)`、Turbo `28 successful, 28 total`；VitePress `build complete in 43.92s`。完整检查过程中先发现并修复文档 Vue 插值 SSR 错误（BUG-03）。改动文件 ESLint 0 错误（BUG-04 修复后）。执行 CI 同款 `pnpm exec turbo run build --filter='./plugins/*...' --filter @tnnevol/fnos-dsh-cli` 退出码 0、`11 successful, 11 total`（全缓存）。本地回环 mock 与无效 token 验证未执行任何 npm 发布。
- **收尾门禁与版本**：功能改动提交 `ee476745`（`feat(ci): v* Tag 发布自动推送 npm 插件`），随后独立版本提交 `d0d5bb9e`（`chore: release v10.2.1`，Tag `v10.2.1` 指向该提交）；pre-commit 的 catalog-drift 与 staged-lint、commit-msg 的 commitlint 全部通过，版本同步 7 个插件、清单、manifest 与文档到 10.2.1。用户授权后推送 `main`（`7c5f663f..d0d5bb9e`，途中修正过本地未推送 Tag 后重新指向最终版本提交）与 Tag `v10.2.1`，随后发布并验收真实 CI。
- **真实 GitHub Actions（2026-12-24）**：推送 `v10.2.1` 触发 [`Build FPK & Release` run `51568579043`](https://github.com/FNOSP/fnos-dsh/actions/runs/51568579043)，整体 `completed/success`：`Create draft release` success、`Build DeepSeek Harness FPK` success、`Publish npm plugins` success（10:46:19Z → 10:47:55Z）、`Publish release` success、`Report failed release` skipped。CI 未失败，没有需要删除异常 Release 或修复后重推的情况。`Publish npm plugins` 日志：`pnpm whoami` 输出 `better-vae`；Turbo 构建 `11 successful, 11 total`（0 cached）；7 个包逐个 `✅ Published package ...@10.2.1` 并输出 `latest/next: 10.2.1`；末尾 `已跳过插件市场索引同步（--skip-market-index）`。发布阶段每个包均出现 `[WARN] Skipped OIDC ... Incorrect permissions for idToken` 后使用 `NPM_TOKEN` 发布成功。
- **Release 与 FPK**：[Release `v10.2.1`](https://github.com/FNOSP/fnos-dsh/releases/tag/v10.2.1) `draft=false`、`prerelease=false`、`published_at=2026-12-24T10:48:35Z`，`gh release list` 标记 `Latest`；`changelogithub` 生成正文并包含 `ee476745` 的 `ci: V* Tag 发布自动推送 npm 插件` 条目；两份附件 `fn-deepseek-harness-x86-v10.2.1-dsh-0.3.0-rc.2.fpk` 与 `fn-deepseek-harness-arm-v10.2.1-dsh-0.3.0-rc.2.fpk` 各 239,892 字节，状态 `uploaded`。
- **npm 官方源复核**：CI 发布后用 `pnpm view <包>@10.2.1 version --registry https://registry.npmjs.org/` 检查 7/7 输出 `10.2.1`；`pnpm view <包> dist-tags --json` 与 `pnpm dist-tag ls` 核对 7/7 均为 `latest: 10.2.1`、`next: 10.2.1`；`pnpm view @tnnevol/dsh-failover-search@10.2.1 version dist.tarball` 确认 tarball 为 `https://registry.npmjs.org/@tnnevol/dsh-failover-search/-/dsh-failover-search-10.2.1.tgz`。发布后最早一轮只读 GET 曾有 `@tnnevol/dsh-failover-search`、`@tnnevol/dsh-fnos`、`@tnnevol/dsh-zcode` 短暂返回 `404`/旧 dist-tags，绕过缓存重查后全部消失且一致。
- **市场索引补同步（发布后维护动作）**：`pnpm exec fnos-dsh-cli market:index` 退出码 0，生成器输出 `wrote .../docs/public/plugins/market/index.json: 7 plugin(s), 0 failed source(s)`；7 个插件均新增版本 `10.2.1`（`engines: {"dsh":"0.3.0-rc.2"}`）和对应 `publishTimestamp`，标题/图标本地覆盖 2 个插件（文件图标路径未变）。生成前后索引 `77 insertions(+), 7 deletions(-)`，提交 `f0923e33 chore(market): 同步插件市场索引到 10.2.1` 推送 `main`；`Deploy Documentation` run `51570397420` success（10:57:22Z → 10:58:52Z）。部署后拉取 `https://fndsh-doc.tnnevol.cn/plugins/market/index.json` 对应 HTTP 200、7 个插件最高版本均 `10.2.1`，文件 SHA-256 与本仓相同：`a97fb9272cabc42f0d4007b2e55df124422b33afb10cdedb709de83a8044ae06`。`pnpm --filter @tnnevol/fnos-dsh-cli exec vitest run --config vitest.config.ts tests/plugin-market-index.spec.ts` 3 条通过。
- **证据**：[真实发布环境验收记录 FNOS-083 Release 10.2.1](/validation/FNOS-083-release-ci-10.2.1-2026-12-24)。

## Bug 记录

| 编号 | 问题 | 级别 | 状态 | 处置与证据 |
| --- | --- | --- | --- | --- |
| BUG-01 | 原 Commander action 用属性名 `skipMarketIndex` 拼出 `--skipMarketIndex`，而 `runPublish` 只认 `--skip-market-index`，导致该选项被静默忽略 | 中 | 已修复 | 抽出 `publishArgs` 显式还原 kebab-case 选项，TC-083-11 覆盖；同时新增 `--skip-existing` 正确还原 |
| BUG-02 | 首轮 `release-workflow.spec.ts` 用裸字符串 `indexOf('pnpm run publish')` 检查顺序，误命中 `publish-npm` 任务上方注释中的同名字符串导致 1 条测试失败（29 条中 28 通过） | 低（测试缺陷） | 已修复 | 改为按 `- name: <步骤名>` 定位各 step 再比较顺序；重跑 5 文件 29 条通过 |
| BUG-03 | 新增 SDD 文档中的 GitHub Actions <code v-pre>${{ ... }}</code> 被 VitePress 当作 Vue 插值求值，首轮文档构建出现 3 个 SSR `TypeError` 页面 | 低（文档构建缺陷） | 已修复 | 改用仓内既有 `<code v-pre>...</code>` 写法；`pnpm run build -- --docs` 重建成功（18.77s），`check -- --all` 文档任务通过；后续回填测试结论时该行内代码再次引入原始插值并在版本提交后检查触发 BUG-05，已改用同样转义 |
| BUG-04 | 新增工作流契约测试触发 ESLint `no-regex-spaces` 与 `no-template-curly-in-string` 共 5 处错误 | 低（测试代码风格） | 已修复 | 正则改为显式 `{2}`、字面量字符串避免模板插值告警；改动文件 ESLint 退出码 0，重跑定向测试通过 |
| BUG-05 | 回填测试结论时再次写入未转义 Vue 插值，提交后 `check --all` 的文档任务构建失败（`tests/FNOS-083-ci-publish-npm-plugins.md` 解析 JavaScript expression 报错），其余 28 任务成功 | 低（文档构建缺陷） | 已修复 | BUG-03 与 BUG-05 行内示例均改为 <code v-pre>${{ ... }}</code>；重新执行完整 `pnpm run check -- --all` 与文档构建验证 |

发布后观察（非失败）：官方 registry 边缘节点短暂返回旧版本元数据，不影响 CI 发布完成；稍后复核所有包精确版本与 dist-tags 一致。pnpm 尝试 OIDC 时因工作流未授予 `id-token: write` 产生 skips 警告，本次实际由 `NPM_TOKEN` 成功发布，后续可评估迁移 Trusted Publishing。无未关闭 Bug。

## 最终结论

本地包级、静态、文档与契约验证通过，真实 GitHub Actions 验收也通过：推送 `main` 与 `v10.2.1` Tag 后，run `51568579043` 一次成功（`publish-npm`、`build-dsh`、`publish-release` 均 success），未出现需删除异常 Release 或修复重推的失败；Release `v10.2.1` 已定稿且标记 `Latest`，两份 FPK 已上传；7 个随仓插件 `10.2.1` 已从官方 npm 取得且 `latest`/`next` 均为 `10.2.1`。CI 跳过索引后已补跑生成器、提交 `f0923e33` 并通过 Deploy Documentation `51570397420` 部署，线上索引与仓库一致。遗留事项为 `NPM_TOKEN` 到期前轮换/迁移 OIDC 以及今后每次发布后的索引补同步；结论**通过**。
