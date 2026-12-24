---
feature: FNOS-084-01、FNOS-084-02、FNOS-084-06
acceptance: FNOS-084-01-AC-01、FNOS-084-01-AC-03、FNOS-084-02-AC-02、FNOS-084-06-AC-02
environment: macOS arm64 开发工作区、Git 本地提交/标签与 x86 FPK 构建产物；非真实 fnOS NAS 验收
dshVersion: 0.3.0-rc.5
pluginVersion: 11.0.0
appVersion: 11.0.0
verifiedAt: 2026-12-24
status: partial
---

# FNOS-084 11.0.0 本地版本与最终 x86 FPK 核验（2026-12-24）

> 关联：[需求](/requirements/FNOS-084-dsh-030-rc5-adaptation)、[计划](/plans/PLAN-FNOS-084-dsh-030-rc5-adaptation)、[测试](/tests/FNOS-084-dsh-030-rc5-adaptation)。这是本地版本与产物证据，**不是真实 NAS 的预演、安装或运行记录**；开发机未验收 fnOS 插件功能。

## 提交、配置和版本

| 项目 | 事实 |
| --- | --- |
| 功能提交 | `61fdeca145b2032cfafec64188ec76b0332ddd87` `feat(fnos): 适配 DSH 0.3.0-rc.5 基线`，50 个文件；保留独立于版本提交 |
| 本地版本提交 | `f97fb66a27551e1c686ddc6254bb1de5d92d05ae` `chore: release v11.0.0`，32 个文件，仅版本/安装命令/发布清单与当前文档表头同步；由受支持的 `pnpm run version -- major --yes` 生成，`version-sync` 报告七个插件与基线同步到 11.0.0 |
| 本地标签 | 附注标签 `v11.0.0`（对象 `8ce2c0ba…`）解引用到上述版本提交；仅本地，无 push、无 npm publish、无远程 Release（远端跟踪 `origin/main` 仍为 `02868956…`） |
| 版本 | 根 `package.json`、文档包、CLI、七个入库插件及私有开发预设为 `11.0.0`；七插件 `engines.dsh`、catalog 与发布配置保持 rc.5；随包清单仅 `@tnnevol/dsh-fnos@11.0.0`，其它六插件不随 FPK 分发、保持独立发布 |
| 九语言与现行文档 | `version-sync` 将安装命令和当前文档版本同步到 11.0.0；九份 locale 的 `desc` 与 `changelog` 反映 `0.3.0-rc.5`，无旧 rc.2 更新日志/描述残留。历史需求、计划、验收记录未回改 |

## 最终 x86 FPK

- 构建入口：`pnpm run build -- --fpk --app fn-deepseek-harness --platform x86 --bundle-dsh-plugins`（使用显式随包参数避免交互选择），退出码 0；日志 `tmp/fnos084-final-fpk-build.log`。完成后受 Git 管理的工作区保持干净，忽略区产物和归档检查摘要保留。
- 产物（相对仓库）：`apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v11.0.0-dsh-0.3.0-rc.5/fn-deepseek-harness-x86-v11.0.0-dsh-0.3.0-rc.5.fpk`
- 字节数与摘要：**1,529,330 bytes**；SHA-256 **`61a889bea5c340cd7b29dd937bf623c2953f7b5ad3212351e8ef8cd3e54f3b88`**。
- 外层归档（gzip tar，36 个成员）：`manifest` 的 `version=11.0.0`、`platform=x86`、`install_dep_apps=nodejs_v24`、`os_min_version=1.1.3100`；`META-INF/signature.json`、`META-INF/developer.crt`、`META-INF/checksums.json` 存在，构建入口的 `assertFpkSigned` 已通过。未用 `--nosign`，此处未另执行开发者密码学验证。
- 内层 `app.tgz`（23 个成员）：`published-dsh-plugins.json` 为 `{"version":1,"plugins":[{"name":"@tnnevol/dsh-fnos","version":"11.0.0"}]}`，未混入其它六个独立插件、预设或旧 rc.2 随包件。实际唯一插件路径为根相对 `bundled-dsh-plugins/@tnnevol/dsh-fnos.tgz`。
- 内嵌插件 tgz：1,241,117 bytes（归档成员原始解压大小）；SHA-256 **`4dccf9d632545e90c4736f800a01c141c74d2ee7f903264105aaa2b988165452`**，与工作区 `apps/fn-deepseek-harness/app/bundled-dsh-plugins/@tnnevol/dsh-fnos.tgz` 逐字节相同。`package/package.json` 为 `@tnnevol/dsh-fnos@11.0.0`，`engines.dsh=0.3.0-rc.5`，Node 保持 `^24.22.3 || >=26.13.1`；`compatibility.json#dshPluginApi.version=0.3.0-rc.5`，23 个兼容包仍含 `@deepseek-ai/dsh-api-session-controller`。`package/lib/index.js` 与 `package/lib/client.js` 均在归档中。
- 只读排查先把内层成员误加 `app/` 前缀、随后用带前导 `/` 的字符串筛选，均为一次性检查脚本假设错误，已按归档实际成员从 `tarfile.getnames()` 重新核验。最终证据为 `tmp/fnos084-final-artifact-inspection.json` 与原始归档；没有修改设备或伪造成产物错误/成功。

## 本地复验与边界

- rc.5 仓库 Node `v24.23.0`，`./node_modules/.bin/dsh --version` 输出 `0.3.0-rc.5`。最终源码全仓 `pnpm run typecheck` 12/12、`pnpm run test` 26/26 全过；12 个含 Vitest 输出的包共 242 文件 2951 条全过，另有私有预设 6 条通过。最终 `check --all` 28/28、ESLint 改动文件与 docs 配置 exit 0、`git diff --check` exit 0，详细日志/回执见测试文档；已知安装第三方 peer 警告保留，不声称零警告。
- 本地 Web、上游开发态 Desktop 的实测与 ZCode 外部额度限制见[本地/上游记录](/validation/FNOS-084-rc5-local-2026-12-24)；本记录不复用它作为 NAS 或 fnOS 插件验收。
- 资料回填在版本提交之后以单独中文 `docs(validation)` 本地提交保存，不移动 `v11.0.0`，不触发发布工作流；`git status` 应保持干净。
- **未执行**：用户指定 NAS `192.168.0.19:5666` 的登录认证、只读系统/已装版本采集、`app install-fpk --dry-run`、正常应用中心/CLI 安装升级、真实 iframe 与 fnOS 插件功能、升级后数据保留。原因：定向 `fnos084` 授权已请求，尚待用户在浏览器批准并发回一次性 code；未复用其它目标会话，未写凭据/登录码到受管文件或日志。取得授权后先只读核对目标并完整预演，再向用户展示风险与影响取得安装授权。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-24 | 追加登记 11.0.0 的独立功能/版本提交、本地标签、最终 x86 FPK 归档与内嵌插件哈希/引擎核验；明确真实 NAS 未授权验收与下一步，记录仅本地。 |
