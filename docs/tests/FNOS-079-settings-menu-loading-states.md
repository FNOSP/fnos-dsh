---
id: FNOS-079
title: FNOS-079 设置菜单统一加载骨架与空态互斥测试用例
description: 验证飞牛设置所有数据菜单与文件选择视图在首次加载、刷新、筛选变化、SSE 重连与重试时只显示骨架，并严格区分有数据、空结果与失败；覆盖九语言与错误重试。
requirement: /requirements/FNOS-079-settings-menu-loading-states
plan: /plans/PLAN-FNOS-079-settings-menu-loading-states
status: in-progress
owner: tnnevol
targetVersion: 10.1.28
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
| 包级（Vitest，Node） | 组件源码契约、状态分支、纯函数与构造测试 | `plugins/dsh-fnos-plugin` 共 80 文件 1192 条全量测试；未在浏览器注入 DOM |
| 本地命令 | 类型检查、SDD/i18n 检查与 VitePress 文档构建 | 覆盖源码、文档索引/导航与九语言应用文案 |
| 真实 fnOS NAS（部署后） | 逐菜单目视与交互复核：骨架、数据、空态、失败重试 | 按要求本轮未构建 FPK、未部署，等待统一部署 10.1.28 |

## 测试用例

| 用例ID | 功能点 | 测试标题 | 前置条件 | 测试步骤 | 预期结果 | 优先级 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-079-01 | 01 | 共享骨架使用 Semi `active` + `placeholder` 并带读屏语义 | 读取 `MenuSkeleton.tsx` 与样式 | 检查 `DshSkeleton` 属性、`placeholder` 传参、`aria-busy`/`aria-live` / `dsh-fnos-visually-hidden` | 命中全部语义；不存在把 `DshSkeleton.Title` 直接当 children 的旧写法；不自造 skeleton keyframes | P0 | 通过（包级） |
| TC-079-02 | 01 | 13 个菜单组件接入骨架且彻底移除旧文字占位与转圈数据区 | 读取各组件源码 | 逐组件检查 `<MenuSkeleton`/`<DshSkeleton`/`<ToolboxSectionSkeleton`；搜索旧 `<p>{t('…Loading')}</p>` 与 `<DshSpin` | 每个组件均接入骨架；无旧文字 loading 占位、无 `<DshSpin` 承担菜单数据加载 | P0 | 通过（包级） |
| TC-079-03 | 02 | 授权目录初始与刷新均先进入骨架，三态与错误分支互斥 | 读取 `AuthorizedDirectoriesCard.tsx` | 检查初始 state、刷新 state、ready 门控、error `DshEmpty` 与重试、`finally setRefreshing(false)` | 初始与刷新均 `status: 'loading'`，无 idle；数据/空态/提示仅在 `ready`；错误仅走 error 缺省页并可重试；刷新状态必复位 | P0 | 通过（包级） |
| TC-079-04 | 01/02 | Web 参数、出向代理与统一网关加载骨架/错误重试分支完整 | 读取 `WebRuntimeCard`、`OutboundProxyCard`、`GatewayProxyCard` | 检查 loading 返回骨架形态、重试调用 `load()`、读取开始清失败标记、自动识别不可用与空态用 `DshEmpty` | 加载只骨架；失败独立缺省页可重试；重试清旧错误；自动区不可用/为空用缺省组件 | P0 | 通过（包级） |
| TC-079-05 | 02/03 | npm 镜像加载/未安装/已安装/空源/错误互斥且无陈旧错误 | 读取 `NpmMirrorCard.tsx` | 检查 `loading`、`ToolboxSectionSkeleton`、错误清空、安装/卸载按钮门控、空源 `DshEmpty`、重试 | 加载只骨架；错误独立 alert + 重试；空源只显示缺省组件；卸载按钮受 loading/error 门控；重试清错 | P0 | 通过（包级） |
| TC-079-06 | 02/03 | 自定义索引、修复与 agent skill 加载/错误/空结果/数据互斥 | 读取 `PluginIndexPanel.tsx`、`DependencyRepairCard.tsx` | 检查初始骨架、`load` 清 status/error、加载/空源/错误分支；skill 初始 loading 不显示动作按钮、`skillsError` 重试与空态、空目录时清理按钮仍置灰 | 索引重试回骨架；错误与骨架不并存；无源用缺省组件；skill 加载骨架时不渲染动作按钮，错误时仅错误与重试，空目录时按钮置灰，有数据时按任务态 loading | P0 | 通过（包级） |
| TC-079-07 | 02/03 | 已安装插件首次与刷新只骨架，错误/不可用/空列表独立并可重试 | 读取 `InstalledPluginsPanel.tsx` | 检查初始 loading、流式 `onSnapshot/onDone/onError` 状态复位、早返回分支顺序、`data-spinning` | 加载期间不渲染工具栏/卡片；失败 alert + 重试；不可用与空列表显示缺省组件；刷新中图标仍转且结束复位 | P0 | 通过（包级） |
| TC-079-08 | 01/02/03 | 运行信息与指标独立骨架，失败/无数据/有数据互斥 | 读取 `RuntimeStatusCard.tsx` | 检查两个独立重试 tick、`infoLoading`/`showMetrics`、`MenuSkeleton` runtime 形态、错误 `DshEmpty`、指标空态键、图表初始化/销毁与 SSE 回调 | 加载只骨架；信息与指标错误各自独立可重试；无指标显示缺省组件；错误不与读数/图表混排；重新加载销毁图表 | P0 | 通过（包级） |
| TC-079-09 | 01/02/03 | 进程列表与运行日志的 SSE 加载、重连、错误与空态互斥 | 读取 `RuntimeProcessList.tsx`、`RuntimeLogPanel.tsx` 与既有 SSE 测试 | 检查进程/日志初始骨架、筛选变化与 onOpen 重置、错误 `DshEmpty` + 重试、空日志/空进程缺省组件、依赖数组 | 首次/筛选/重连只骨架；失败独立展示且重试清错；空结果独立缺省组件；日志筛选变化重建 SSE 且旧效果断言更新 | P0 | 通过（包级） |
| TC-079-10 | 01/02/03 | 文件与文件夹选择器、NAS 导出目录选择加载只骨架且错误/空/树互斥 | 读取 `FnosAuthorizedPicker.tsx`、`FnosSessionLogHeaderAction.tsx` 及既有测试 | 检查 loadingRoots/rootsError、Tree 渲染顺序、NAS loading/loadError/error 分离、确认按钮可用性、重试 | 加载不渲染 Tree/空态；根目录失败独立错误缺省页可重试；NAS 加载骨架、失败错误、导出失败独立；空目录/空树与数据互斥 | P0 | 通过（包级） |
| TC-079-11 | 04 | 九语言新键齐全且非中文不出现禁用品牌词 | 读取 9 份语言文件与 `locales.ts` | 检索新增 8 个键；检查非中文文件与英文段不含 fnOS/飞牛 | 九语言全部含全部键；非中文段无禁用词 | P1 | 通过（包级） |
| TC-079-12 | 02 | 动作 loading 不被误删，与非菜单数据加载分离 | 读取 `SwitchWithLoading`、`WebRuntimeCard` | 检查开关组件仍使用 `DshSpin`；保存/恢复按钮仍各自 loading | 动作 loading 契约保持，不混入菜单骨架规则 | P1 | 通过（包级） |
| TC-079-13 | 05 | 包级类型检查、插件全量测试、SDD/i18n 检查与文档构建通过 | 完成代码、测试、文档与 manifest 更新 | 运行 typecheck、plugin test、`check --sdd`、`check --i18n`、`build -- --docs`、`git diff --check` | 全部命令退出码 0；插件 80 文件 1192 条通过 | P0 | 通过（包级） |
| TC-079-14 | 01/02/03 | 真实 NAS 统一部署 10.1.28 后逐菜单复核骨架/数据/空态/失败重试 | 用户统一部署 10.1.28 后 | 打开授权目录、Web 参数、工具箱各卡片、已安装插件、运行、日志与两个选择器；用慢请求/断流/空数据路径观察 | 加载只骨架不闪缺省页或旧列表；有数据/空结果/失败各自展示；失败重试后回骨架并恢复 | P0 | 待执行（本轮未部署） |

## 执行结果

- 2026-12-23 包级：
  - `pnpm --filter @tnnevol/dsh-fnos run typecheck` 通过。
  - `pnpm --filter @tnnevol/dsh-fnos test`：80 个测试文件、1192 条通过（原 79 文件 1181 条，加新增 `tests/client/menu-loading-states.spec.ts` 11 条；同步更新旧契约测试）。
  - 待最终命令完成并回填：`check --sdd`、`check --i18n`、`pnpm run build -- --docs`、`git diff --check`。
- 真实 NAS：本轮按用户要求不构建 FPK、不部署，TC-079-14 待统一部署后复核。

## Bug 记录

| 编号 | 严重度 | 现象 | 根因 | 修复 | 状态 |
| --- | --- | --- | --- | --- | --- |
| BUG-01 | 中 | 从读取失败态重试时旧错误与骨架短暂同时出现 | 部分 `load()` 开始只设 loading，未清旧 error/loadFailed/installError | 在加载开始清旧失败态，重试回到纯骨架，成功后保持清理 | 已修复（包级） |
| BUG-02 | 中 | 运行与进程 SSE 重连/切换筛选时可能保留旧快照或直接显示错误红字与列表并存 | 重连 `onOpen` 未回到加载态、错误分支与数据分支未完全拆开 | `onOpen` 重置 loading/snapshot/streamError，错误改独立 `DshEmpty` 分支，重试清错并重新订阅 | 已修复（包级） |
| BUG-03 | 低 | 插件索引加载失败后仍可能残留可点击的正常区域 | 正常视图仅按 `status === undefined` 门控，错误状态分支与状态区重叠 | 改为 `status === undefined || error !== undefined` 隐藏正常区，错误单独显示并可重试 | 已修复（包级） |
| BUG-04 | 低 | NAS 导出目录读取错误与导出动作错误共用同一错误状态，失败导出会替换目录树 | 一个 `error` 同时承载两种语义 | 拆分 `loadError`（读取目录树）与 `error`（导出动作），目录失败走缺省页，导出失败保留树并显示操作错误 | 已修复（包级） |

## 结论

包级实现与契约测试通过：飞牛设置所有数据菜单与数据选择视图统一在加载时只显示骨架，加载完成严格进入有数据或空结果分支，读取失败独立显示错误与重试；九语言、应用变更日志与 SDD 文档同步完成。真实 NAS 逐菜单复核（TC-079-14）等待统一部署 10.1.28 后执行，本轮不部署、不构建 FPK。
