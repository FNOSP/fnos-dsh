---
id: FNOS-079
title: FNOS-079 设置菜单统一加载骨架与空态互斥测试用例
description: 验证飞牛设置所有数据菜单与文件选择视图在首次加载、刷新、筛选变化、SSE 重连与重试时只显示骨架，并严格区分有数据、空结果与失败；覆盖九语言与错误重试。
requirement: /requirements/FNOS-079-settings-menu-loading-states
plan: /plans/PLAN-FNOS-079-settings-menu-loading-states
status: 通过
owner: tnnevol
targetVersion: 10.1.29
lastVerified: 2026-12-23
verifiedAt: 2026-12-23
---

# FNOS-079 设置菜单统一加载骨架与空态互斥测试用例

> 关联需求：[FNOS-079](/requirements/FNOS-079-settings-menu-loading-states)；关联计划：[PLAN-FNOS-079](/plans/PLAN-FNOS-079-settings-menu-loading-states)。

## 测试范围与需求分析

| 功能 | 覆盖点 | 关键风险 |
| --- | --- | --- |
| FNOS-079-01 | 共享骨架组件、表单/列表/运行形态与读屏语义；13 个菜单/选择视图加载态替换 | 仍残留文字加载占位、转圈替代数据区、骨架写在 `children` 导致空白 |
| FNOS-079-02 | 首次加载、刷新、筛选/条数变化、SSE 重连、重试都只骨架；数据/空态/错误互斥 | 刷新保留旧列表、先闪缺省页、错误与骨架或旧数据并存、重试未清错 |
| FNOS-079-03 | 空结果统一 `DshEmpty` + `FnosEmptyIllustration`，失败单独错误与重试 | 空态仍是灰字、失败与无数据混淆、运行/日志不同子区域互相影响 |
| FNOS-079-04 | 九语言新增键与禁用品牌词约束 | 非中文语言缺键或出现 fnOS/飞牛 |
| FNOS-079-05 | 全量回归、类型检查、SDD/i18n 检查、文档构建与本地发版 | 旧契约测试未更新、文档/导航缺失、提交与版本分段不清 |

## 测试环境

| 环境 | 用途 | 说明 |
| --- | --- | --- |
| 包级（Vitest，Node） | 组件源码契约、状态分支、纯函数与构造测试 | `plugins/dsh-fnos-plugin` 10.1.28 时 80 文件 1192 条；10.1.29 修复后 80 文件 1193 条全部通过；未在浏览器注入 DOM |
| 本地命令 | 类型检查、SDD/i18n 检查与 VitePress 文档构建 | 覆盖源码、文档索引/导航与九语言应用文案 |
| 真实 fnOS NAS（10.1.28 已部署） | 逐菜单目视与交互复核：骨架、数据、空态、失败重试 | 通过 Chrome 操作 `192.168.0.19` 页面的应用中心 iframe 与 NAS Web 独立页；慢请求/断流/空数据路径用页面内临时 fetch/SSE mock，验证后清理；未改 NAS 配置 |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-079-01 | 01 | 共享骨架使用 Semi `active` + `placeholder` 并带读屏语义 | 读取 `MenuSkeleton.tsx` 与样式 | 检查 `DshSkeleton` 属性、`placeholder` 传参、`aria-busy`/`aria-live` / `dsh-fnos-visually-hidden` | 命中全部语义；不存在把 `DshSkeleton.Title` 直接当 children 的旧写法；不自造 skeleton keyframes | P0 | 通过（包级） |
| TC-079-02 | 01 | 13 个菜单组件接入骨架且彻底移除旧文字占位与转圈数据区 | 读取各组件源码 | 逐组件检查 `<MenuSkeleton`/`<DshSkeleton`/`<ToolboxSectionSkeleton`；搜索旧 `<p>{t('…Loading')}</p>` 与 `<DshSpin` | 每个组件均接入骨架；无旧文字 loading 占位、无 `<DshSpin` 承担菜单数据加载 | P0 | 通过（包级） |
| TC-079-03 | 02 | 授权目录初始与刷新均先进入骨架，三态与错误分支互斥 | 读取 `AuthorizedDirectoriesCard.tsx` | 检查初始 state、刷新 state、ready 门控、error `DshEmpty` 与重试、`finally setRefreshing(false)` | 初始与刷新均 `status: 'loading'`，无 idle；数据/空态/提示仅在 `ready`；错误仅走 error 缺省页并可重试；刷新状态必复位 | P0 | 通过（包级） |
| TC-079-04 | 01/02 | Web 参数、出向代理与统一网关加载骨架/错误重试分支完整 | 读取 `WebRuntimeCard`、`OutboundProxyCard`、`GatewayProxyCard` | 检查 loading 返回骨架形态、重试调用 `load()`、读取开始清失败标记、自动识别不可用与空态用 `DshEmpty`；出向代理读取失败与 `available:false` 分开 | 加载只骨架；读取失败显示读取失败标题与重试，能力不可用单独显示环境不可用提示；自动区不可用/为空用缺省组件 | P0 | 通过（包级）；10.1.29 修复，10.1.30 真机复验通过（读取失败与不可用分支分开、重试先骨架） |
| TC-079-05 | 02/03 | npm 镜像加载/未安装/已安装/空源/错误互斥且无陈旧错误 | 读取 `NpmMirrorCard.tsx` | 检查 `loading`、`ToolboxSectionSkeleton`、错误清空、安装/卸载按钮门控、空源 `DshEmpty`、重试 | 加载只骨架；错误独立 alert + 重试；空源只显示缺省组件；卸载按钮受 loading/error 门控；重试清错 | P0 | 通过（包级） |
| TC-079-06 | 02/03 | 自定义索引、修复与 agent skill 加载/错误/空结果/数据互斥 | 读取 `PluginIndexPanel.tsx`、`DependencyRepairCard.tsx` | 检查初始骨架、`load` 清 status/error、加载/空源/错误分支；skill 初始 loading 不显示动作按钮、`skillsError` 重试、空目录时不渲染内容区、清理按钮置灰 | 索引重试回骨架；错误与骨架不并存；无源用缺省组件；skill 加载骨架时不渲染动作按钮，错误时仅错误与重试，无待清理项时不显示缺省插画/空态句并置灰按钮（10.1.29 用户反馈），有数据时按任务态 loading | P0 | 通过（包级）；10.1.29 修复，10.1.30 真机复验通过（无待清理项不渲染缺省页/插画/提示，保留置灰按钮） |
| TC-079-07 | 02/03 | 已安装插件首次与刷新只骨架，错误/不可用/空列表独立并可重试 | 读取 `InstalledPluginsPanel.tsx` | 检查初始 loading、流式 `onSnapshot/onDone/onError` 状态复位、早返回分支顺序、`data-spinning` | 加载期间不渲染工具栏/卡片；失败 alert + 重试；不可用与空列表显示缺省组件；刷新中图标仍转且结束复位 | P0 | 通过（包级） |
| TC-079-08 | 01/02/03 | 运行信息与指标独立骨架，失败/无数据/有数据互斥 | 读取 `RuntimeStatusCard.tsx` | 检查两个独立重试 tick、`infoLoading`/`showMetrics`、`MenuSkeleton` runtime 形态与各自读屏键、错误 `DshEmpty`、指标空态键、图表初始化/销毁与 SSE 回调 | 加载只骨架；信息与指标错误各自独立可重试；无指标显示缺省组件；错误不与读数/图表混排；重新加载销毁图表 | P0 | 通过（包级）；10.1.29 修复，10.1.30 真机复验通过（运行信息/指标/进程专用骨架读屏文案） |
| TC-079-09 | 01/02/03 | 进程列表与运行日志的 SSE 加载、重连、错误与空态互斥 | 读取 `RuntimeProcessList.tsx`、`RuntimeLogPanel.tsx` 与既有 SSE 测试 | 检查进程/日志初始骨架与读屏键、筛选变化与 onOpen 重置、错误 `DshEmpty` + 重试、空日志/空进程缺省组件、依赖数组 | 首次/筛选/重连只骨架；失败独立展示且重试清错；空结果独立缺省组件；日志筛选变化重建 SSE 且旧效果断言更新 | P0 | 通过（包级）；10.1.29 修复，10.1.30 真机复验通过（进程读屏专用文案，日志仍为正在读取运行日志…） |
| TC-079-10 | 01/02/03 | 文件与文件夹选择器、NAS 导出目录选择加载只骨架且错误/空/树互斥 | 读取 `FnosAuthorizedPicker.tsx`、`FnosSessionLogHeaderAction.tsx` 及既有测试 | 检查 loadingRoots/rootsError、Tree 渲染顺序、NAS loading/loadError/error 分离、读取失败保留实际原因且标题与描述不重复、确认按钮可用性、重试 | 加载不渲染 Tree/空态；根目录失败独立错误缺省页可重试；NAS 加载骨架、失败错误（标题「无法加载授权目录。」一次，描述保留实际原因）、导出失败独立；空目录/空树与数据互斥 | P0 | 通过（包级）；10.1.29 修复，10.1.30 真机复验通过（entries 503 保留真实原因，标题不重复，重试先骨架） |
| TC-079-11 | 04 | 九语言新键齐全且非中文不出现禁用品牌词 | 读取 9 份语言文件与 `locales.ts` | 检索 10.1.28 新增 8 个键与 10.1.29 新增 6 个键；确认移除 `agentSkillsNone`；检查非中文文件与英文段不含 fnOS/飞牛 | 九语言全部含全部键且无残留已删键；非中文段无禁用词 | P1 | 通过（包级） |
| TC-079-12 | 02 | 动作 loading 不被误删，与非菜单数据加载分离 | 读取 `SwitchWithLoading`、`WebRuntimeCard` | 检查开关组件仍使用 `DshSpin`；保存/恢复按钮仍各自 loading | 动作 loading 契约保持，不混入菜单骨架规则 | P1 | 通过（包级） |
| TC-079-13 | 05 | 包级类型检查、插件全量测试、SDD/i18n 检查与文档构建通过 | 完成代码、测试、文档与 manifest 更新 | 运行 typecheck、plugin test、`check --sdd`、`check --i18n`、`build -- --docs`、`git diff --check` | 全部命令退出码 0；10.1.28 插件 80 文件 1192 条通过，10.1.29 修复后 80 文件 1193 条通过 | P0 | 通过（包级） |
| TC-079-14 | 01/02/03 | 真实 NAS 10.1.28 全菜单首验；10.1.30 复验 BUG-05～08 修复项与相关真实数据 | 10.1.28 已从 10.1.27 升级；10.1.30 已从 10.1.28 升级 | 10.1.28：打开授权目录、Web 参数、工具箱各卡片、已安装插件、运行、日志与两个选择器，用慢请求/断流/空数据观察；10.1.30：打开清理 agent skill、出向代理、NAS 导出目录、运行与索引、真实日志与导出目录树 | 10.1.28 首验暴露 BUG-05～08，其余菜单/选择器四态通过；10.1.30 四项修复复验通过、相关真实数据正常；10.1.30 未重复全部菜单 mock 注入 | P0 | 通过（10.1.28 首验发现缺陷；10.1.30 真机复验修复通过） |

## 执行结果

- 2026-12-23 包级：
  - `pnpm --filter @tnnevol/dsh-fnos run typecheck` 通过。
  - `pnpm --filter @tnnevol/dsh-fnos test`：80 个测试文件、1192 条通过（原 79 文件 1181 条，加新增 `tests/client/menu-loading-states.spec.ts` 11 条；同步更新旧契约测试）。
  - `check --sdd`、`check --i18n`、`pnpm run build -- --docs`、`git diff --check` 全部通过。
- 2026-12-23 10.1.28 真实 NAS（`192.168.0.19`）Chrome 验收（用户指令「部署到nas，没有测的每一项都需要使用chrome 测试」）：
  - 应用中心从 10.1.27 经「手动安装 → 从电脑上传」升级到 10.1.28；`GET /app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed` 返回 `@tnnevol/dsh-fnos` 10.1.28；构建产物 FPK 1,534,823 字节，SHA-256 `cbe9c61d7e2b0b9ce255a554727a830e45bbd2514193859129569c726ea9bbb9`。
  - 授权目录：初始/刷新只骨架不保留旧列表、空态 `当前应用尚未授权 NAS 目录。`、503 独立错误可重试、重试回骨架并恢复 2 用户 + 4 共享目录。
  - Web 参数：慢读取仅 3 字段表单骨架；503 独立缺省页可重试；重试回骨架并恢复真实值；未执行保存/恢复默认。
  - 工具箱高级设置：npm 镜像（慢读三行骨架、空源/未安装 nrm 缺省页、500 alert 重试、真实 7 源）、依赖修复与 agent skill（骨架、503 独立错误重试、无待清理项缺省页）、自定义索引（慢读骨架、空源缺省页、500 错误重试、真实两推荐源）、出向代理（慢读表单骨架、500 误报环境不可用——BUG-07、重试回骨架与真实空表单）。
  - 已安装插件：首次与点刷新只 4 行骨架，SSE `snapshot/updates/done` 驱动卡片与 spinning，500 错误重试，空列表与不可用缺省页；最终恢复 6 张真实卡片。
  - 统一网关：慢读三行骨架、503 缺省页重试、自动识别不可用与空态分支、手动 textarea 恢复；真实测到 7 个自动前缀分组。
  - 运行：信息/指标/进程三区互修为骨架，信息 500 仅信息区错误重试，指标与进程 SSE 中断各自独立错误与重试，重连回骨架清旧快照；模拟帧恢复指标与进程及图表；空进程/不可用分支；未实际结束进程。
  - 日志：首屏 6 行骨架，筛选/搜索与 SSE 重连只骨架且旧 SSE 关闭，空/错误/重试互斥，高级别与条数分支保持。
  - 文件与文件夹选择器：延迟返回仅 8 行骨架、空目录缺省页、503 错误保留真实原因与重试、真实 6 根节点；未做目录写操作。
  - NAS 导出目录（应用中心 iframe）：展开菜单「下载 Session 日志 → 导出到 NAS」；延迟读取 5 行骨架、空目录缺省页、选择目录后导出按钮启用、模拟导出 500 时仅动作 alert 保留目录树；entries 503 时标题与描述重复同一句且丢失真实原因——BUG-06；未真实写导出文件。
  - 真实 NAS 日志复核（TC-078-08）：新代理请求行无 `[proxy]`/来源列；搜索 `proxy`、历史旧记录同样无前缀；其它来源 `@tnnevol/dsh-fnos` 仍显示来源与正文，`authorized-directories` 可检索；无结果为空态。
  - 10.1.29 修复：按上述缺陷与用户截图反馈（去除「清理 agent skill」缺省页）修改代码与九语言文案；修复提交 `fed29eb5`，版本提交 `e3934d0e`（本地 tag `v10.1.29`），x86 FPK 构建成功（1,537,499 字节，SHA-256 `ece385b2ab59d10102a72ed96a0aafdf8463833f83eefcb6f9e7bd18bec57aff`）。插件类型检查通过、80 文件 1193 条测试通过、`check --sdd` 与 `check --i18n` 通过。10.1.29 发布后未单独部署验证；随后 10.1.30 真机合并交付并复验。

## Bug 记录

| 编号 | 严重度 | 现象 | 根因 | 修复 | 状态 |
| --- | --- | --- | --- | --- | --- |
| BUG-01 | 中 | 从读取失败态重试时旧错误与骨架短暂同时出现 | 部分 `load()` 开始只设 loading，未清旧 error/loadFailed/installError | 在加载开始清旧失败态，重试回到纯骨架，成功后保持清理 | 已修复（包级） |
| BUG-02 | 中 | 运行与进程 SSE 重连/切换筛选时可能保留旧快照或直接显示错误红字与列表并存 | 重连 `onOpen` 未回到加载态、错误分支与数据分支未完全拆开 | `onOpen` 重置 loading/snapshot/streamError，错误改独立 `DshEmpty` 分支，重试清错并重新订阅 | 已修复（包级） |
| BUG-03 | 低 | 插件索引加载失败后仍可能残留可点击的正常区域 | 正常视图仅按 `status === undefined` 门控，错误状态分支与状态区重叠 | 改为 `status === undefined || error !== undefined` 隐藏正常区，错误单独显示并可重试 | 已修复（包级） |
| BUG-04 | 低 | NAS 导出目录读取错误与导出动作错误共用同一错误状态，失败导出会替换目录树 | 一个 `error` 同时承载两种语义 | 拆分 `loadError`（读取目录树）与 `error`（导出动作），目录失败走缺省页，导出失败保留树并显示操作错误 | 已修复（包级） |
| BUG-05 | 中 | 10.1.28 真机：运行信息、实时指标、进程列表、自定义索引面板的加载骨架读屏/隐藏文本显示「正在加载授权目录…」 | 这些组件复用授权目录专用键 `t('loading')`；该键文案为「正在加载授权目录…」 | 新增 `indexLoading`/`runtimeInfoLoading`/`runtimeMetricsLoading`/`runtimeProcessLoading` 九语言键并替换；授权目录与文件选择器保留 `loading`；契约测试同步更新 | 已修复并真机复验通过（10.1.29 修复；10.1.30 真机） |
| BUG-06 | 中 | 10.1.28 真机：NAS 导出目录读取失败缺省页标题和描述同显「无法加载授权目录。」两次，真实错误被丢弃 | 捕获分支忽略实际错误并固定 `setLoadError(t('sessionLogNasLoadFailed'))`，而缺省页标题同用该键 | 捕获 `error` 并通过 `describeLoadError` 保留非空 `message`（空则回退标题文案）；描述仅在不同于标题文案时显示详情，不再重复；重试与导出动作错误分支保持；契约测试新增断言 | 已修复并真机复验通过（10.1.29 修复；10.1.30 真机） |
| BUG-07 | 中 | 10.1.28 真机：出向代理 GET 500 时显示「当前环境无法配置代理」及「无法定位 DSH 主目录的 .env 文件」误导提示 | `OutboundProxyCard` 把 `loadFailed` 与 `snapshot === undefined` 合并渲染为环境不可用，且未单独处理 `snapshot.available === false` | 拆分读取失败（`outboundProxyLoadFailedTitle`/`...Hint` 可重试）与 `!snapshot.available` 分支（保留原环境不可用标题/提示/重试）；九语言新增 2 键，单测新增契约 | 已修复并真机复验通过（10.1.29 修复；10.1.30 真机） |
| BUG-08 | 低 | 10.1.28 真机/用户截图：工具箱「清理 agent skill」在没有待清理项时仍显示一块带插画的缺省页与「没有需要清理的 skill。」占位 | 空结果分支渲染 `DshEmpty + FnosEmptyIllustration` | 按用户截图要求移除该空态：`skillsPresent.length === 0` 时不渲染内容区，保留模块标题/说明与置灰清理按钮；加载骨架与错误重试分支不变；删除已无引用的 `agentSkillsNone` 九语言键并更新测试 | 已修复并真机复验通过（10.1.29 修复；10.1.30 真机） |

## 结论

10.1.28 包级实现与真实 NAS 首轮 Chrome 验收：飞牛设置所有数据菜单与数据选择视图在加载时只显示骨架，加载完成进入有数据、空结果或失败分支，大多数菜单通过。真机发现并记录 BUG-05～08；10.1.29 完成四项修复及九语言文案，并同步应用九语言 changelog。插件类型检查与 80 文件 1193 条测试通过，`check --sdd`、`check --i18n` 通过；10.1.29 修复真机复验于 10.1.30 完成，见上；证据见 `docs/validation/FNOS-080-nas-release-10.1.30-2026-12-23.md`。
| 2026-12-23 | 10.1.30 真实 NAS Chrome 复验：应用中心升级 10.1.30；BUG-05（运行/指标/进程/索引读屏专用文案）、BUG-06（NAS 导出目录 entries 503 标题单次+真实原因、重试先骨架）、BUG-07（出向代理 GET 500 只显示读取失败提示+重试，`available:false` 仍原环境不可用）、BUG-08（清理 agent skill 无待清理项无缺省组件/插画/提示，仅置灰按钮）均通过；运行信息真实值与代理真实表单/导出目录真实树等回归正常。测试文档 `status: 通过`，证据见 `docs/validation/FNOS-080-nas-release-10.1.30-2026-12-23.md`。 |
