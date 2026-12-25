---
id: FNOS-085
title: FNOS-085 fnOS 目录选择器支持团队文件测试用例
description: 验证三处目录选择器均启用原生 team 分组、不改变既有权能，并通过真实 NAS 独立插件上传确认可选择的团队文件夹与授权行为。
requirement: /requirements/FNOS-085-team-file-directory-picker
plan: /plans/PLAN-FNOS-085-team-file-directory-picker
status: 通过
owner: tnnevol
targetVersion: 11.0.1
lastVerified: 2026-12-25
verifiedAt: 2026-12-25
---

# FNOS-085 fnOS 目录选择器支持团队文件测试用例

> 关联需求：[FNOS-085](/requirements/FNOS-085-team-file-directory-picker)；关联计划：[PLAN-FNOS-085](/plans/PLAN-FNOS-085-team-file-directory-picker)。问题来源：[issue #47](https://github.com/FNOSP/fnos-dsh/issues/47)。

## 测试范围

| 功能 | 重点 |
| --- | --- |
| FNOS-085-01 | 统一分组清单与三入口传参（设置授权、输入区/工作区共用直调、独立网关系统授权）；原有五分组顺序与没有误授权 |
| FNOS-085-02 | 既有成功/取消/权限拒绝、可变数组隔离、回归与版本/i18n/文档检查 |
| FNOS-085-03 | 独立 11.0.1 fnOS 插件 tgz 上传、实际加载版本与保留；不重装 FPK |
| FNOS-085-04 | 真实 NAS 原生团队下拉、团队目录授权及实际读取；可访问性、权限边界和证据脱敏 |

## 测试用例

| 用例ID | 覆盖功能 | 前置条件 | 步骤与预期 | 结果 |
| --- | --- | --- | --- | --- |
| TC-085-01 | FNOS-085-01 | 源码与 fnOS SDK 类型契约可读 | 检查共享清单精确为 `myFiles, team, otherShare, external, remote, favorites`；三入口均使用共享清单且每次复制；SDK `FilePickerParams`/AppAuth 类型允许 `team` | 通过（`sidebar-groups.ts` 与 `team-file-picker.spec.ts`；SDK 不变量回归通过） |
| TC-085-02 | FNOS-085-01、02 | 测试可 mock sdk/授权接口 | 真实执行共用 picker 直调，核对传入 `sidebarGroup` 有 team、既有 title/okText 与 SDK 回参→picked/error/cancel 语义不变；重复调用列表可变隔离 | 通过（`team-file-picker.spec.ts` 8 条，覆盖 picked/权限拒绝/取消/可变数组） |
| TC-085-03 | FNOS-085-01、02 | 独立页系统授权与设置卡片可用测试驱动 | 核对 openFnosAppAuth/buildAppAuthUrl 参数含 team，原五分组顺序及 state/redirect 不泄露；设置页和既有入口接入同一清单、成功刷新/取消/拒绝不越权 | 通过（设置卡片、直调、独立页授权路径接入同一清单；既有授权状态机回归通过） |
| TC-085-04 | FNOS-085-02 | 实现和发布文案完成 | 运行插件 typecheck、定向与全量测试、SDD/i18n/文档构建/差异检查；版本补丁通道和九语言 changelog 同步，未生成新 FPK 或执行发布 | 通过（提交 `a90d3273`、版本提交 `22a8ec77`；插件 82 文件 1209 条、类型检查与文档/i18n 检查通过；未重打 FPK、未 push/publish） |
| TC-085-05 | FNOS-085-03 | 独立 fnOS 11.0.1 tgz 已构建；现有真实 NAS 应用可用 | 校验 tgz 包名、版本、引擎/兼容、host/client、哈希；以真实应用内插件管理入口上传该唯一 tgz；确认新版本启用且服务就绪，已授权项目/会话仍在；应用中心 FPK 版本不变 | 通过（1,241,250 字节、SHA-256 `bcee08c3…62630` 上传为 `/vol2/1000/fnos-fpk/tnnevol-dsh-fnos-11.0.1.tgz`；真实应用内「添加插件」安装并「立即启用」；`installed` 返回 11.0.1/bundled/enabled；刷新后加载客户端 rev `6d7c27455eea`；应用仍 11.0.0/running、数据保留） |
| TC-085-06 | FNOS-085-04 | 已加载新插件；有可用团队空间与权限 | 在真实 NAS 打开原生目录选择器，检查「团队文件」可选且旧五组仍在；挑选受权限约束的团队文件夹完成授权并从插件实际读取目录/文本；如为工作区入口验证所选路径与边界 | 通过（真实 NAS iframe 原生下拉显示「我的文件 / 团队文件 / 外接存储 / 远程挂载 / 他人共享 / 我的收藏」；「测试团队文件夹」授权成功；`entries` 200 空目录、`paths/convert` 200、`paths/open/validate` 200；未授权目录 `open/validate`、`entries`、导出均 403；未实际新建工作区） |
| TC-085-07 | FNOS-085-04 | 真机权限/目录可控 | 核对无权限/不可用团队内容不会被插件绕过或在未确认时自动授权；取消不增授权、既有授权不丢；测试仅最小新增项可恢复，记录真实限制 | 通过（取消前后授权列表一致；撤销确认后恢复原 2 用户 + 4 共享目录，团队目录 `entries` 返回 403；唯一团队目录对当前用户可读，未构造无权限团队目录；证据见[验收记录](/validation/FNOS-085-nas-plugin-upload-2026-12-25)） |

## 执行结果

最终结果（2026-12-25）：本地包级回归与真实 NAS 验证均通过，详见[真实 NAS 验收记录](/validation/FNOS-085-nas-plugin-upload-2026-12-25)。真实 NAS 上插件实际版本 11.0.1（bundled/enabled），应用保持 11.0.0/running；原生选择器显示团队文件分组并可完成授权、读取、取消不新增与撤销恢复；未授权路径被 403 拒绝。未实际新建工作区、未重装 FPK、未推送或发布。

## Bug 记录

| 编号 | 发现与原因 | 处置与证据 | 状态 |
| --- | --- | --- | --- |
| — | 本轮未发现需登记的产品缺陷。首次请求 `/plugins/dsh-fnos/path/open-validation` 返回 405 是探测路径拼写错误（实际契约为 `/plugins/dsh-fnos/paths/open/validate`），不是产品缺陷。 | — | — |

## 结论

**通过（真实 NAS 独立插件上传与团队文件验收；2026-12-25）。** 7 条用例全部通过；详见[真实 NAS 验收记录](/validation/FNOS-085-nas-plugin-upload-2026-12-25)。未覆盖：实际新建工作区、团队目录文本读取（测试团队文件夹为空）、无权限团队文件夹场景（当前用户唯一团队目录可读）。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-25 | 按 issue #47 建立计划与七条测试用例，区分直接授权页、设置卡片、独立页回调与真实 NAS 插件上传验收。 |
| 2026-12-25 | 回填执行结果：本地回归与真实 NAS 11.0.1 上传、团队分组授权/读取/边界/取消/撤销恢复通过；详见验收记录。 |
