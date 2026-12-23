---
id: FNOS-080
title: FNOS-080 运行日志自动刷新开关测试用例
description: 验证运行日志底部「自动刷新」开关的可见性、默认值、可访问名称与九语言文案，关闭时断开日志 SSE 并保留已显示日志，暂停时筛选不联网，开启时按当前筛选重连并恢复骨架与实时更新。
requirement: /requirements/FNOS-080-runtime-log-auto-refresh
plan: /plans/PLAN-FNOS-080-runtime-log-auto-refresh
status: 通过
owner: tnnevol
targetVersion: 10.1.30
lastVerified: 2026-12-23
verifiedAt: 2026-12-23
---

# FNOS-080 运行日志自动刷新开关测试用例

> 关联需求：[FNOS-080](/requirements/FNOS-080-runtime-log-auto-refresh)；关联计划：[PLAN-FNOS-080](/plans/PLAN-FNOS-080-runtime-log-auto-refresh)。

## 测试范围与需求分析

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-080-01 | 日志面板底部页脚、共享 `DshSwitch`、默认开启、label「自动刷新」、可访问名称与暂停说明 | 开关被日志列表挤出、缺少标签、默认关闭、用远程 action loading 假暂停 |
| FNOS-080-02 | 关闭时 Effect 清理关闭连接、暂停分支不新建 SSE、当前日志保留、其它通道不重连；开启时按当前筛选新建连接、等待骨架、更新数据 | 仅隐藏界面未关闭连接、暂停后筛选或重连反复建立 SSE、关闭时清空日志、开启后残留旧连接或跳过骨架 |
| FNOS-080-03 | 九语言键与禁用品牌词、既有日志 SSE 与加载契约兼容、包级/文档/真实 NAS Chrome 验收 | 非中文缺键或品牌词泄漏、旧契约断言未同步、真机仅看开关外观未查底层连接 |

## 测试环境

| 环境 | 用途 | 说明 |
| --- | --- | --- |
| 包级（Vitest，Node） | 源码契约、SSE 客户端关闭与连接生命周期、语言键与样式约束 | `plugins/dsh-fnos-plugin` 全量测试；UI 行为在浏览器验收 |
| 本地命令 | 类型检查、SDD/i18n 检查、文档构建与差异检查 | 发布前与最终文档回填后执行 |
| 真实 fnOS NAS（Chrome） | 升级 10.1.30 后验证真实日志 SSE 断开/重连、冻结与恢复、读屏与九语言可见文案 | 通过 Chrome 操作 `192.168.0.19` 页面；临时捕获 `EventSource` 只读观察当前页面，结束刷新清除，不改 NAS 配置/授权数据 |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-080-01 | 01 | 日志面板底部渲染自动刷新开关、默认开启且标签正确 | 读取 `RuntimeLogPanel.tsx`、样式与共享组件 | 检查 `autoRefresh` 初值、页脚位于日志主体之后、`<label>` 可见文案与 `DshSwitch` 的 `checked`/`aria-label`/`onChange`、页脚布局只使用语义变量 | 开关在列表底部并右对齐；默认 `true`；可见文案与读屏名称均为「自动刷新」；无硬编码颜色、字号为偶数 14px；不使用 `SwitchWithLoading` | P0 | 通过（包级） |
| TC-080-02 | 02 | 关闭开关时清理函数关闭 SSE、Effect 不新建连接并保留日志 | 读取日志 Effect 与处理函数；SSE 客户端桩 | 检查 `if (!autoRefresh) return undefined` 位于 `subscribeRuntimeLogs(` 之前；清理函数调用 `stream.close()`；依赖含 `autoRefresh`；处理函数同批写 `setAutoRefresh(next)`、`setStreamError(undefined)`、`setLoading(next)`；源码不保存空数组 | 关闭时旧连接被关闭；暂停分支不调用 `new EventSource`；不清空 `entries`、筛选或条数；暂停且无日志时显示 `runtimeLogPaused` 而非空日志提示；已有 SSE 客户端 `close()` 测试仍通过 | P0 | 通过（包级） |
| TC-080-03 | 02 | 开启时按当前筛选重连，加载优先于旧数据或空态，既有错误分支保留 | 读取 `RuntimeLogPanel.tsx` 与相关契约 | 检查依赖数组覆盖 `limit`、`level`、`query`、`hasQuery`、`t`、`retryTick`、`autoRefresh`；渲染顺序为骨架→流错误→空态→列表；暂停时筛选变化不设置 loading、不订阅 | 开启后 Effect 用最新筛选创建新 SSE；`autoRefresh && loading` 时只骨架，收到 snapshot 后恢复；错误/重试仅开启路径；暂停编辑筛选不新建连接 | P0 | 通过（包级） |
| TC-080-04 | 01/03 | 九语言开关文案与暂停说明齐全，非中文不含禁用品牌词 | 读取九份语言文件 | 检查每份含 `runtimeLogAutoRefresh` 与 `runtimeLogPaused` 非空文案；中文为「自动刷新」；非中文与英文段不含 fnOS/飞牛；九语言应用 changelog 含本次说明 | 九语言键完整且文案合适；应用 changelog 九份全部追加并能通过 INI/i18n 检查 | P1 | 通过（包级） |
| TC-080-05 | 01/02/03 | 类型检查、插件全量测试、SDD/i18n、文档构建与差异检查通过 | 代码、测试、文档与语言文案已完成 | 运行 typecheck、插件 test、`check --sdd`、`check --i18n`、`pnpm run build -- --docs`、`git diff --check` | 命令全部退出 0；测试文件与条数按实际结果回填 | P0 | 通过（包级） |
| TC-080-06 | 01/02/03 | 真实 NAS 应用中心升级 10.1.30 后 Chrome 验证开关默认态、关闭冻结、开启重连 | 已构建 FPK，Chrome 已登录真实 NAS | 应用中心从电脑上传升级；确认插件版本；打开日志，检查开关名称/状态/底部布局与底层 SSE；关闭开关等待并观察连接、日志行与筛选编辑；开启开关观察新连接 URL、骨架与实时追加 | 版本 10.1.30；默认开启且有读屏名称；关闭后原连接 `readyState=2`、无新连接、日志行不变；暂停时编辑筛选不发请求；开启后新连接 URL 带当前筛选，先骨架再恢复更新；运行/指标/进程不受影响 | P0 | 通过（10.1.30 真机） |
| TC-080-07 | 03 | 10.1.30 一并复核 FNOS-079 的 10.1.29 遗留修复 | 10.1.30 已升级，Chrome 页面可注入当前页临时 mock | 检查清理 agent skill 无清理项时无缺省页且按钮禁用；出向代理读取 500 显示读取失败标题/提示并可重试；NAS 导出目录读取失败描述保留真实原因且不重复；核对相关骨架读屏文案 | 四项修复均在真机页面观察通过，关键菜单回归正常，测试钩子清理后页面恢复真实数据 | P0 | 通过（10.1.30 真机） |

## 执行结果

- 2026-12-23 包级（`@tnnevol/dsh-fnos`，10.1.30 功能提交 `a5a7f960` 前）：
  - `pnpm --filter @tnnevol/dsh-fnos run typecheck` 通过。
  - `pnpm --filter @tnnevol/dsh-fnos test`：**81 个测试文件、1200 条通过**（原 80 文件 1193 条，加新增 `tests/client/log-auto-refresh.spec.ts` 7 条，并更新 `menu-loading-states.spec.ts` 空态断言与日志 Effect 依赖）；新增用例覆盖默认 `autoRefresh=true`、页脚位于主体后、共享 `DshSwitch` 的 `aria-label`、`if (!autoRefresh) return undefined` 在订阅前、清理函数 `stream.close()`、处理函数同批清错与 loading 映射、暂停说明选择、九语言键与九份应用 changelog、页脚仅语义变量与 14px 偶数字号。
  - `pnpm exec fnos-dsh-cli check --sdd`（79 需求/79 计划/68 测试文档）与 `check --i18n`（9 语言 × 22 键，6 插件）通过；`pnpm run build -- --docs` 退出 0；`git diff --check` 通过。
  - 功能提交 `a5a7f960`，版本提交 `ae0d988d`（本地 tag `v10.1.30` 未推送）；x86 FPK 1,539,575 字节，SHA-256 `0ee2174a7e1671e359d6ade5d97bd5553304803dd38881efc2b026fa0e4fdd17`。
- 2026-12-23 真实 NAS（`192.168.0.19`，x86_64，fnOS 1.1.3100+）Chrome 验收，详见 `docs/validation/FNOS-080-nas-release-10.1.30-2026-12-23.md`：
  - 应用中心从电脑上传 10.1.30，向导「更新中」35%→55%→完成；应用驱动重启短暂 502 后恢复；`plugins/installed` 返回 `@tnnevol/dsh-fnos 10.1.30`（独立页与 iframe）。
  - **TC-080-06**：真实页面打开「飞牛设置 → 日志」，底部 `.dsh-fnos-logs-footer` 内 `<label>` 可见文案「自动刷新」，共享开关为 `input[type=checkbox][role=switch]`、`aria-label="自动刷新"`、`aria-checked="true"`、`checked=true`（40×24）；页脚在面板底内（footer.bottom 645 ≤ panel.bottom 661）。默认实时 31 行且首行持续刷新。用临时包装 `EventSource` 只读追踪：关闭后约 300ms 开关 `aria-checked=false`，当日志 SSE `readyState` 由 1→2、`close()` 调用 1 次，无骨架/alert/暂停占位，31 行内容与点击前一致；3.5 秒后追踪的日志 SSE 仍只有 1 条且 CLOSED、行内容不变。暂停期间将搜索改为 `dsh-pet`、级别改为「错误」：值保留，SSE 仍 1 条且 CLOSED，31 行冻结（与快照完全一致）。点开启约 80ms 后开关 `aria-checked=true`、只显示骨架、无旧行；约 3 秒后出现新连接 `/runtime/logs/stream?limit=200&level=error&q=dsh-pet&scope=files`、`readyState=1`，旧连接 CLOSED 且 `closeCalls=1`，筛选为空时显示「暂无日志。」。开启状态把级别改回「全部」后出现第三条连接 `/runtime/logs/stream?limit=200&q=dsh-pet&scope=files` 并恢复 34 行；2.2 秒后首部时间由 18:09:04→18:09:07 更新，证明恢复实时追加。
  - **TC-080-06（空态、弹框与回归）**：开启搜索无匹配词 `no-such-log-needle-fnos080` 时新 URL 带 `q=no-such-log-needle-fnos080&scope=files`，骨架结束显示「暂无日志。」；此空态关闭开关后显示「自动刷新已关闭，开启后继续接收日志。」，最后连接 CLOSED，等待 1.8 秒无新连接；再开启 60ms 内只骨架、空态提示消失，随后新连接 URL 仍保留当前搜索词且回到「暂无日志。」。清空搜索恢复 31 行真实日志。开启状态点弹框关闭按钮后最后 SSE 变 CLOSED；重新打开日志页开关默认 `checked=true`、搜索为空、级别「全部」、新建 SSE OPEN 并恢复 33 行。运行信息/指标/进程恢复原生 EventSource 后真实加载无 alert，证明开关只控日志通道。
  - **TC-080-07（10.1.29 修复在 10.1.30 真机复验）**：独立页与 iframe 的「清理 agent skill」真实无清理项时无缺省组件、无插画 SVG、无「没有需要清理的 skill。」文本，仅标题、说明与 `disabled=true` 的清理按钮。出向代理 GET mock 500 时显示「无法读取代理配置 / 读取代理配置失败，请稍后重试。/ 重试」，不含环境不可用或 `.env` 文案；延迟重试期间缺省页消失、显示「正在读取代理配置…」表单骨架，延迟后再次显示同一错误；清空 mock 点重试恢复真实双字段表单。另 mock `available:false` 时仍显示原「当前环境无法配置代理 / 无法定位 DSH 主目录的 .env 文件。/ 重试」，证明两分支分开。NAS 导出目录在 iframe 对 `authorized-directories/entries` POST 注入 503（延迟 900ms）：先只 5 行骨架与「正在加载授权目录…」，随后标题「无法加载授权目录。」只出现一次，描述保留真实原因「HTTP 503 backend down (mock)」+重试，无重复标题、无 Tree、导出禁用；点重试延迟 1000ms 仍先骨架再显示同一单标题+原因。运行页对 info 延迟、metrics/processes 挂起时三个骨架标签分别为「正在读取运行信息…」「正在读取实时指标…」「正在读取进程列表…」，不含授权目录；真实 info 返回显示端口 33771、NAS 应用网关与进程号。索引 status 延迟时骨架文本与隐藏标签为「正在读取插件索引源…」，不带授权目录，完成后恢复「两个推荐源都已配置。」。恢复原生 fetch/EventSource 并刷新页面，iframe 真实导出目录树加载 6 个真实节点；未执行真实导出或配置写入。
  - 全部注入只在当前页面/iframe 生效并在结束清除；临时 FPK 文件服务已停止（8792 端口空闲）；NAS 配置/凭据/授权未改。

## Bug 记录

| 编号 | 严重度 | 现象 | 根因 | 修复 | 状态 |
| --- | --- | --- | --- | --- | --- |
| BUG-01 | 无 | 本次包级与 10.1.30 真机验收未发现功能缺陷 | - | - | 不适用 |

## 结论

验收通过（包级与 10.1.30 真实 NAS Chrome）。实现、发布与测试：功能提交 `a5a7f960`、版本提交 `ae0d988d`（tag `v10.1.30` 仅本地），typecheck 通过、插件 81 文件 1200 条测试通过、`check --sdd`/`check --i18n`、文档构建与差异检查通过；x86 FPK 1,539,575 字节，SHA-256 `0ee2174a7e1671e359d6ade5d97bd5553304803dd38881efc2b026fa0e4fdd17`。真实 NAS 经应用中心从电脑上传升级 10.1.30 成功并用 Chrome 验证：开关位于日志页底部、默认开启、可见文案和读屏名称均为「自动刷新」；关闭后当前日志 SSE 关闭（`readyState=2`、`close()` 调用），已显示日志冻结保留，暂停期间改搜索/级别不新建连接；空态暂停显示专用说明；开启先骨架并按当前筛选重连，恢复实时追加；关闭弹框清理连接，重开默认开启。TC-080-07 在同一真实页面复核 10.1.29 四项修复（skill 无缺省页、代理错误分支、NAS 导出错误不重复且保留原因、运行/索引骨架读屏文案）全部通过。未改 NAS 配置、未发送真实模型请求、未执行真实导出；页面临时 hook 已清除。证据见 `docs/validation/FNOS-080-nas-release-10.1.30-2026-12-23.md`。
