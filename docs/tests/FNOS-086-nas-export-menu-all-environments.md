---
id: FNOS-086
title: FNOS-086 「导出到 NAS」菜单全环境可见测试用例
description: 验证导出到 NAS 子菜单在所有 DSH Web 环境显示、目录与导出请求在网关前缀下可达、失败原因真实可读，以及真实 NAS 11.0.2 上传后的独立页与导出回验。
requirement: /requirements/FNOS-086-nas-export-menu-all-environments
plan: /plans/PLAN-FNOS-086-nas-export-menu-all-environments
status: 执行中
owner: tnnevol
targetVersion: 11.0.2
lastVerified: 2026-12-25
verifiedAt: 2026-12-25
---

# FNOS-086 「导出到 NAS」菜单全环境可见测试用例

> 关联需求：[FNOS-086](/requirements/FNOS-086-nas-export-menu-all-environments)；关联计划：[PLAN-FNOS-086](/plans/PLAN-FNOS-086-nas-export-menu-all-environments)。

## 测试范围

| 功能 | 重点 |
| --- | --- |
| FNOS-086-01 | 所有 DSH Web 环境「导出到 NAS」子菜单显隐与「在应用中打开」宿主桥判定分离 |
| FNOS-086-02 | 页面 `<base>` 前缀解析、目录列举/导出/路径转换/持久化请求地址与查询串 |
| FNOS-086-03 | 权限拒绝、环境不可用、来源不可信、未知失败的可读反馈；真实导出成功不回退 |
| FNOS-086-04 | 11.0.2 独立插件真实 NAS 上传启用、页面加载、网关独立页菜单与导出回验 |

## 测试用例

| 用例ID | 覆盖功能 | 前置条件 | 步骤与预期 | 结果 |
| --- | --- | --- | --- | --- |
| TC-086-01 | FNOS-086-01 | 读取组件源码；任意环境枚举 | 检查菜单中 `nas` 子项固定于下载子菜单；不再受 `showsFileManagerEntry` 条件约束；「在应用中打开」仍只在宿主桥显示；DSH Desktop 仍不注册自定义菜单 | 待执行 |
| TC-086-02 | FNOS-086-02 | 可 stub `document.querySelector('base')` 与 fetch | 有 `/app/<应用>/` base 时 `resolveFnosRouteUrl('/plugins/...?...')` 返回带应用前缀同源 URL；无 base/其它 base 返回原路径；协议相对地址不改写 | 待执行 |
| TC-086-03 | FNOS-086-02 | 可 stub base 与 fetch | `exportSessionLogToNas` 与 `requestAuthorizedEntries` 在网关 base 下请求带 `/app/fn-deepseek-harness/` 前缀；非网关保持 `/plugins/dsh-fnos/...`；保留 POST/JSON/同源凭据与错误码 | 待执行 |
| TC-086-04 | FNOS-086-03 | 可 stub DirectoryRequestError/SessionLogExportRequestError | 权限拒绝→permissionDenied；环境/权限服务不可用→unavailable；来源不可信→originNotTrusted；未知错误保留原因或退回对应失败文案；错误原件不被当作成功 | 待执行 |
| TC-086-05 | FNOS-086-01、02 | 实现完成 | 插件 typecheck 与全量 vitest 通过；全仓 typecheck/test/check 与文档构建通过；无类型或旧契约断言遗漏 | 待执行 |
| TC-086-06 | FNOS-086-04 | 11.0.2 独立插件 tgz 已构建；真实 NAS 应用可用 | 核对 tgz 包名/版本/引擎/兼容/关键文件与 SHA-256；通过真实应用内「添加插件」安装并启用；刷新后加载新客户端；应用仍 11.0.0/running、DSH rc.5、原授权与数据保留 | 待执行 |
| TC-086-07 | FNOS-086-01、04 | 11.0.2 已在真实 NAS 启用 | 在 fnOS 真实桌面应用 iframe 与会话页打开「更多操作 → 下载 Session 日志 → 导出到 NAS」，确认子项可见、弹框枚举真实授权目录、选择目标后实际导出返回新 ZIP 路径并落盘可选；核对独立网关页可访问目录接口 | 待执行 |
| TC-086-08 | FNOS-086-03、04 | 真实 NAS 可用 | 对未授权目录或非 fnOS 场景验证真实失败反馈，不声称跨主机写入；核对取消/不改授权、已有授权不丢；记录未覆盖环境边界 | 待执行 |

## 执行结果

待真实执行后回填。

## Bug 记录

| 编号 | 发现与原因 | 处置与证据 | 状态 |
| --- | --- | --- | --- |
| — | 待验证 | — | — |

## 结论

执行中；尚未完成真实 NAS 上传与验收，无通过结论。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-25 | 新增 FNOS-086 规格与 8 条用例：全环境菜单可见、base 前缀解析、失败反馈与真实 NAS 独立插件上传验收。 |
