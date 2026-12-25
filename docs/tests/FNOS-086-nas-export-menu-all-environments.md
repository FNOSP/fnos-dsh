---
id: FNOS-086
title: FNOS-086 「导出到 NAS」菜单全环境可见测试用例
description: 验证导出到 NAS 子菜单在所有 DSH Web 环境显示、目录与导出请求在网关前缀下可达、失败原因真实可读，以及真实 NAS 11.0.2 上传后的独立页与导出回验。
requirement: /requirements/FNOS-086-nas-export-menu-all-environments
plan: /plans/PLAN-FNOS-086-nas-export-menu-all-environments
status: 通过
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
| TC-086-01 | FNOS-086-01 | 读取组件源码；真实网关页与 fnOS 应用 iframe | `nas` 子项固定在下载子菜单，不受 `showsFileManagerEntry` 门控（旧契约断言已改为 1 处使用宿主桥判定并检查固定子项）；「在应用中打开」仍按宿主桥显示。真实 NAS 网关独立页与刷新后的 fnOS 应用 iframe 子菜单均含「导出到 NAS」 | 通过 |
| TC-086-02 | FNOS-086-02 | 可 stub `document.querySelector('base')` | 有 `/app/<应用>/` base 时补应用前缀且保留查询串；无 base、其它 base、协议相对地址与非法 base 保持原行为（非法 base 返回原路径）；`resolveFnosRouteUrl` 不硬编码主机 | 通过（`nas-export-menu-routes.spec.ts`） |
| TC-086-03 | FNOS-086-02 | 可 stub base 与 fetch | `exportSessionLogToNas` 与 `requestAuthorizedEntries` 在网关 base 下请求带 `/app/fn-deepseek-harness/` 前缀；非网关保持 `/plugins/dsh-fnos/...`；保留 POST/JSON/同源凭据与错误码；目录客户端 9 个 fetch 调用全部经 `resolveFnosRouteUrl` | 通过 |
| TC-086-04 | FNOS-086-03 | 可 stub DirectoryRequestError/SessionLogExportRequestError | 权限拒绝→permissionDenied；环境/权限服务不可用→unavailable；来源不可信→originNotTrusted；未知错误保留原因或退回对应失败文案；错误码不被改写为成功 | 通过（`nas-export-menu-routes.spec.ts` 错误映射覆盖） |
| TC-086-05 | FNOS-086-01、02 | 实现完成 | 插件 typecheck 与全量 vitest（83 文件 1216 条）通过；SDD 84/84/73 与 i18n 9 语言通过；文档构建通过；全仓 typecheck 12/12 通过；全仓 test 的网关 `web-process.spec.ts` 出现既有并行时序失败（单文件 8/8、包全量仍偶发 1 条），如实记录不作为通过项 | 部分通过（插件与文档全通过；网关既有测试稳定性问题见执行结果） |
| TC-086-06 | FNOS-086-04 | 11.0.2 独立插件 tgz 已构建；真实 NAS 应用可用 | 包名 `@tnnevol/dsh-fnos`、版本 `11.0.2`、引擎 Node `^24.22.3 || >=26.13.1` / DSH `0.3.0-rc.5`、compat 23 包、13 个文件、1,242,295 字节、SHA-256 `6681abf1…2c33`；上传到 `/vol2/1000/fnos-fpk` 后经应用内「添加插件」安装并启用；installed 路由返回 `version: "11.0.2", hasClient: true, bundled: true, enabled: true, pinned: true`；页面客户端 rev `6bf45a1e4ecf`；应用仍 `11.0.0 / running`、DSH `0.3.0-rc.5`、原授权目录保留 | 通过 |
| TC-086-07 | FNOS-086-01、04 | 11.0.2 已在真实 NAS 启用 | 网关独立页打开「更多操作 → 下载 Session 日志 → 导出到 NAS」子菜单可见；弹框枚举真实授权目录（含 7 项）；抓包确认目录列举与导出请求均以 `http://192.168.0.19:5666/app/fn-deepseek-harness/plugins/dsh-fnos/...` 发出；选择 `存储空间2/1000/fnos-fpk` 执行两次真实导出，均落盘 20,683 字节 ZIP（属主 `992`）；fnOS 应用 iframe 刷新后同菜单可见 | 通过（ZIP 下载链接被工具脱敏为 `[REDACTED]`，未做内部解包，仅验证目录落盘元数据与两次成功导出） |
| TC-086-08 | FNOS-086-03、04 | 真实 NAS 可用 | 对未授权路径 `/vol2/1000/music-meta` 的 entries 请求返回 HTTP 403 `fnos-path-not-authorized`；不声称非 fnOS 宿主可跨主机写入 NAS；已保留原授权目录；未构造无权限团队目录与非 fnOS 宿主上的完整 UI 走查，按代码/单测与真实 403 记录 | 部分通过（真实 403 与授权保留已验；非 fnOS 宿主仅单元/静态覆盖） |

## 执行结果

本地与真实 NAS 均执行。插件全量 83 文件 1216 条通过、typecheck 通过、SDD/i18n 通过、文档站构建通过；真实 NAS 11.0.2 安装启用与菜单/导出见验收记录。全仓 test 在 `@tnnevol/fnos-gateway` 的 `tests/web-process.spec.ts` 存在并行时序失败（先 `replaces the persisted token after an internal restart` 的 start 返回 error，后 `coalesces concurrent starts that share the gateway lock` 计数为 0）；该文件单跑 8/8 通过，网关包全量单跑仍有 1 条并发时序失败，与本次 fnOS 客户端/文档改动无直接关系，未修改该模块。

## Bug 记录

| 编号 | 发现与原因 | 处置与证据 | 状态 |
| --- | --- | --- | --- |
| BUG-086-01 | 全仓并行 test 下 `@tnnevol/fnos-gateway` 的 `tests/web-process.spec.ts` 时序断言偶发失败 | 已复跑：单文件 8/8 通过；网关包全量仍出现 1 条不同步断言，判定为外部/既有测试稳定性问题，未在本需求改动 | 已记录，非本需求引入；未修改网关进程实现 |

## 结论

**通过（本地回归与真实 NAS 接受验收）**。FNOS-086 在提交 `86f83923`（版本提交 `f4429255`，本地 tag `v11.0.2`）实现并打包，真实 NAS 应用内安装启用 11.0.2；网关独立页与 fnOS 应用 iframe 均显示「导出到 NAS」，目录列举与导出请求按 `/app/fn-deepseek-harness/` 前缀发出，两次真实导出成功落盘；未授权路径返回 403。全仓 test 的网关 `web-process` 并发时序失败如实保留为既有测试稳定性问题，不影响本需求插件/文档验证结论。仅本地提交与 tag，未推送、未发布 npm。

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-25 | 新增 FNOS-086 规格与 8 条用例：全环境菜单可见、base 前缀解析、失败反馈与真实 NAS 独立插件上传验收。 |
| 2026-12-25 | 回填本地回归、全仓检查与真实 NAS 11.0.2 验收结果；非 fnOS 宿主写入边界与 ZIP 下载链接脱敏限制如实记录。 |
