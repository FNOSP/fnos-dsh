---
feature: FNOS-086-01、FNOS-086-02、FNOS-086-03、FNOS-086-04
acceptance: FNOS-086-01、FNOS-086-02、FNOS-086-03、FNOS-086-04
environment: 真实 fnOS NAS（192.168.0.19:5666），Chrome MCP 应用页面与 fnOS 桌面 iframe
fnosVersion: 1.2.1301（沿用同设备 FNOS-084 记录，本轮未复测）
dshVersion: 0.3.0-rc.5
appVersion: 11.0.0
pluginVersion: 11.0.2
verifiedAt: 2026-12-25
status: passed
---

# FNOS-086 11.0.2 独立 fnOS 插件真实 NAS 验收（2026-12-25）

> 关联：[需求](/requirements/FNOS-086-nas-export-menu-all-environments)、[计划](/plans/PLAN-FNOS-086-nas-export-menu-all-environments)、[测试](/tests/FNOS-086-nas-export-menu-all-environments)。本轮只上传独立 fnOS 插件 tgz 到既有应用，不重装、不重建 FPK；应用版本保持 11.0.0。

## 环境与边界

- 目标设备是用户指定的 x86 fnOS NAS `http://192.168.0.19:5666/`。`fnos085` 的 fnOS CLI 设备授权由用户本人完成，本轮只用于只读核对与上传 tgz；不记录授权码、令牌或 Cookie。
- 应用保持 `11.0.0 / running`，DSH 运行版本 `0.3.0-rc.5`；插件通过真实应用页的「添加插件」路径安装并启用，不经过 SSH，不修改应用已装文件，不重装 FPK。
- 本轮开始时同源接口读取授权目录 7 项（3 个可取消授权目录 `存储空间2/1000/Files`、`存储空间2/1000/fnos-fpk`、`存储空间2/@team/测试团队文件夹` + 4 个应用共享目录）；本轮验收未修改授权列表，导出测试只在已授权的 `存储空间2/1000/fnos-fpk` 目录新增两份 ZIP，原目录内容保留。
- 非 fnOS 宿主没有 fnOS ACL，不能跨主机写入 NAS；本次只验证其代码/单测失败映射和真实 NAS 上的权限拒绝，不声称在本地 `dsh web` 或 DSH Desktop 上写入了远程 NAS。

## 产物、上传与真实加载

| 检查 | 实际结果 |
| --- | --- |
| 独立插件包 | `@tnnevol/dsh-fnos@11.0.2`，1,242,295 字节，SHA-256 `6681abf1893aa1c81ec2ebd205fe97e2db21a6e3dd375d53acf982db49273c33`；包内 `package.json` 版本 `11.0.2`，引擎 Node `^24.22.3 \|\| >=26.13.1`、DSH `0.3.0-rc.5`，compat 23 个包（含会话控制器）；13 个文件，`lib/client.js` 5,499,113 字节且含 `resolveFnosRouteUrl` 与固定 `nas` 子项，`lib/index.js` 394,856 字节含导出路由。 |
| 上传 | 经 `fnos-cli file upload` 上传到 `/vol2/1000/fnos-fpk/tnnevol-dsh-fnos-11.0.2.tgz`；`file ls` 返回 size `1242295`、属主 `1000`。仓库 `dist` 未重建新 FPK，最新 FPK 仍为既有 11.0.0。 |
| 应用内安装 | 真实应用页输入 `/vol2/1000/fnos-fpk/tnnevol-dsh-fnos-11.0.2.tgz` 并点击「安装」；结果弹框显示「已安装 / 压缩包 / 版本 11.0.2 / 立即启用」。点击「立即启用」后弹框关闭。 |
| 已安装插件接口 | 同源读取 `/app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed`：`@tnnevol/dsh-fnos` 报告 `version: "11.0.2", hasClient: true, bundled: true, enabled: true, pinned: true, uninstallable: false`。 |
| 页面实际加载 | 网关独立页 `http://192.168.0.19:5666/app/fn-deepseek-harness/` 刷新后 `window.__DSH_BOOT__` 中 fnOS 入口 rev 由 `f1d95828a345` 变为 `6bf45a1e4ecf`；取回的客户端包含 resolver。fnOS 桌面应用 iframe 刷新后同一 rev，`<base>` 为 `http://192.168.0.19:5666/app/fn-deepseek-harness/`。 |
| 保留事实 | CLI 应用状态仍 `version: 11.0.0, status: running`；DSH release 仍 `0.3.0-rc.5`、commit `2166715`；原授权目录列表通过同源接口核对仍为 7 项（3 个可取消授权目录 + 4 个应用共享目录；本轮未改变授权列表）。 |

## 菜单与请求验收

| 用例 | 步骤与结果 | 结论 |
| --- | --- | --- |
| TC-086-01/07 网关独立页菜单 | 网关独立页点击会话头部「更多操作」→ 展开「下载 Session 日志」：子菜单实际显示「导出到电脑」「导出到 NAS」；点击「导出到 NAS」打开目录弹框，列出真实授权目录（含 `存储空间2/1000/fnos-fpk`、`存储空间2/@team/测试团队文件夹` 等）。 | **通过**（此前隐藏该入口的环境已显示并可打开） |
| TC-086-01 fnOS 应用 iframe 菜单 | fnOS 桌面页内应用 iframe 初始为安装前旧客户端（rev `f1d95828a345`），刷新 iframe 后加载 `6bf45a1e4ecf`；打开会话「更多操作」→ pointer 触发「下载 Session 日志」子菜单，实际条目含「导出到 NAS」。 | **通过**（应用入口同样可见） |
| TC-086-02/03 请求前缀 | 在网关独立页临时包装 `window.fetch` 观察请求：目录列举请求为 `POST http://192.168.0.19:5666/app/fn-deepseek-harness/plugins/dsh-fnos/authorized-directories/entries`；确认导出请求为 `POST http://192.168.0.19:5666/app/fn-deepseek-harness/plugins/dsh-fnos/session-log/export`。二者均在应用网关前缀下。 | **通过** |
| TC-086-07 真实导出 | 在目录弹框选中 `存储空间2/1000/fnos-fpk` 并点击「导出」；同源目录列举新增 `dsh-session-session-213cee42-4b65-42ee-92b1-99fee58df58b-1798173089586.zip`（20,683 字节，属主 `992`）；随后重复操作新增 `…1798173686744.zip`（同为 20,683 字节，属主 `992`）。 | **通过**（两次真实导出落盘） |
| TC-086-07 独立页目录接口 | 同源 `POST /app/fn-deepseek-harness/plugins/dsh-fnos/authorized-directories/entries` 传 `{"path":"/vol2/@team/测试团队文件夹"}` 返回 HTTP 200，条目列出其子目录「测试」；`GET /app/fn-deepseek-harness/plugins/dsh-fnos/authorized-directories` 返回原有授权。 | **通过** |
| TC-086-08 未授权拒绝 | 对未授权 `POST /app/fn-deepseek-harness/plugins/dsh-fnos/authorized-directories/entries` 传 `{"path":"/vol2/1000/music-meta"}` 返回 HTTP 403 `{"error":"fnos-path-not-authorized"}`。 | **通过**（权限边界未被绕过） |

## 限制与未覆盖

- 导出 ZIP 的临时下载地址经 CLI 返回时被工具脱敏为 `[REDACTED]`，无法在本轮再次读取 ZIP 内条目校验；已通过真实目录列表核对文件大小、属主和时间，且导出接口对无权限路径仍返回 403。
- 未在本地 `dsh web`/DSH Desktop 等非 fnOS 宿主上做完整 UI 走查；该场景由菜单可见性单测与错误映射单测覆盖，实际宿主的“不可用/权限”失败边界没有真机可写入 NAS 的证明，不声称跨主机写入成功。
- 未重装 FPK、未升级 DSH、未发布 npm、未 push。

## 验收结论

**通过（真实 NAS 独立插件上传、全环境菜单显示、网关前缀请求与成功导出回验）**。FNOS-086 实现提交 `86f83923`，版本提交 `f4429255`（本地 tag `v11.0.2`）；真实 NAS 已安装启用 11.0.2，网关独立页与 fnOS 应用入口均显示「导出到 NAS」，目录列举与导出请求带 `/app/fn-deepseek-harness/` 前缀，两次导出真实落盘，未授权路径仍被拒绝。保留限制见上节。
