---
id: FNOS-080
title: FNOS-080 运行日志自动刷新开关测试用例
description: 验证运行日志底部「自动刷新」开关的可见性、默认值、可访问名称与九语言文案，关闭时断开日志 SSE 并保留已显示日志，暂停时筛选不联网，开启时按当前筛选重连并恢复骨架与实时更新。
requirement: /requirements/FNOS-080-runtime-log-auto-refresh
plan: /plans/PLAN-FNOS-080-runtime-log-auto-refresh
status: 执行中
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
| TC-080-01 | 01 | 日志面板底部渲染自动刷新开关、默认开启且标签正确 | 读取 `RuntimeLogPanel.tsx`、样式与共享组件 | 检查 `autoRefresh` 初值、页脚位于日志主体之后、`<label>` 可见文案与 `DshSwitch` 的 `checked`/`aria-label`/`onChange`、页脚布局只使用语义变量 | 开关在列表底部并右对齐；默认 `true`；可见文案与读屏名称均为「自动刷新」；无硬编码颜色、字号为偶数 14px；不使用 `SwitchWithLoading` | P0 | 待执行 |
| TC-080-02 | 02 | 关闭开关时清理函数关闭 SSE、Effect 不新建连接并保留日志 | 读取日志 Effect 与处理函数；SSE 客户端桩 | 检查 `if (!autoRefresh) return undefined` 位于 `subscribeRuntimeLogs(` 之前；清理函数调用 `stream.close()`；依赖含 `autoRefresh`；处理函数同批写 `setAutoRefresh(next)`、`setStreamError(undefined)`、`setLoading(next)`；源码不保存空数组 | 关闭时旧连接被关闭；暂停分支不调用 `new EventSource`；不清空 `entries`、筛选或条数；暂停且无日志时显示 `runtimeLogPaused` 而非空日志提示；已有 SSE 客户端 `close()` 测试仍通过 | P0 | 待执行 |
| TC-080-03 | 02 | 开启时按当前筛选重连，加载优先于旧数据或空态，既有错误分支保留 | 读取 `RuntimeLogPanel.tsx` 与相关契约 | 检查依赖数组覆盖 `limit`、`level`、`query`、`hasQuery`、`t`、`retryTick`、`autoRefresh`；渲染顺序为骨架→流错误→空态→列表；暂停时筛选变化不设置 loading、不订阅 | 开启后 Effect 用最新筛选创建新 SSE；`autoRefresh && loading` 时只骨架，收到 snapshot 后恢复；错误/重试仅开启路径；暂停编辑筛选不新建连接 | P0 | 待执行 |
| TC-080-04 | 01/03 | 九语言开关文案与暂停说明齐全，非中文不含禁用品牌词 | 读取九份语言文件 | 检查每份含 `runtimeLogAutoRefresh` 与 `runtimeLogPaused` 非空文案；中文为「自动刷新」；非中文与英文段不含 fnOS/飞牛；九语言应用 changelog 含本次说明 | 九语言键完整且文案合适；应用 changelog 九份全部追加并能通过 INI/i18n 检查 | P1 | 待执行 |
| TC-080-05 | 01/02/03 | 类型检查、插件全量测试、SDD/i18n、文档构建与差异检查通过 | 代码、测试、文档与语言文案已完成 | 运行 typecheck、插件 test、`check --sdd`、`check --i18n`、`pnpm run build -- --docs`、`git diff --check` | 命令全部退出 0；测试文件与条数按实际结果回填 | P0 | 待执行 |
| TC-080-06 | 01/02/03 | 真实 NAS 应用中心升级 10.1.30 后 Chrome 验证开关默认态、关闭冻结、开启重连 | 已构建 FPK，Chrome 已登录真实 NAS | 应用中心从电脑上传升级；确认插件版本；打开日志，检查开关名称/状态/底部布局与底层 SSE；关闭开关等待并观察连接、日志行与筛选编辑；开启开关观察新连接 URL、骨架与实时追加 | 版本 10.1.30；默认开启且有读屏名称；关闭后原连接 `readyState=2`、无新连接、日志行不变；暂停时编辑筛选不发请求；开启后新连接 URL 带当前筛选，先骨架再恢复更新；运行/指标/进程不受影响 | P0 | 待执行 |
| TC-080-07 | 03 | 10.1.30 一并复核 FNOS-079 的 10.1.29 遗留修复 | 10.1.30 已升级，Chrome 页面可注入当前页临时 mock | 检查清理 agent skill 无清理项时无缺省页且按钮禁用；出向代理读取 500 显示读取失败标题/提示并可重试；NAS 导出目录读取失败描述保留真实原因且不重复；核对相关骨架读屏文案 | 四项修复均在真机页面观察通过，关键菜单回归正常，测试钩子清理后页面恢复真实数据 | P0 | 待执行 |

## 执行结果

- 2026-12-23 初始登记，待实施与执行。

## Bug 记录

| 编号 | 严重度 | 现象 | 根因 | 修复 | 状态 |
| --- | --- | --- | --- | --- | --- |
| BUG-01 | 待记录 | - | - | - | - |

## 结论

尚未执行。实现与包级验证完成后，按用户原始要求在真实 NAS 用 Chrome 逐项验证；真实结果与新证据写入 `docs/validation/` 后再更新本结论与需求验收状态。
