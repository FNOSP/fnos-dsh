---
feature: FNOS-085-01、FNOS-085-03、FNOS-085-04
acceptance: FNOS-085-01、FNOS-085-02、FNOS-085-03、FNOS-085-04
environment: 真实 fnOS NAS（192.168.0.19:5666），Chrome MCP 浏览器与 fnOS 插件管理页
fnosVersion: 1.2.1301（沿用同设备 FNOS-084 记录，本轮未复测）
dshVersion: 0.3.0-rc.5
appVersion: 11.0.0
pluginVersion: 11.0.1
verifiedAt: 2026-12-25
status: passed
---

# FNOS-085 11.0.1 fnOS 插件真实 NAS 上传与团队文件验收（2026-12-25）

> 关联：[需求](/requirements/FNOS-085-team-file-directory-picker)、[计划](/plans/PLAN-FNOS-085-team-file-directory-picker)、[测试](/tests/FNOS-085-team-file-directory-picker)。本轮只上传独立 fnOS 插件 tgz 到既有应用，不重装、不重建 FPK；应用版本保持 11.0.0。

## 环境与操作边界

- 目标设备是用户指定的 x86 fnOS NAS `http://192.168.0.19:5666/`。`fnos085` 的 fnOS CLI 设备授权由用户本人在浏览器完成，登录结果仅用于本轮上传与只读核对；不记录授权码或令牌。
- 应用保持 `11.0.0 / running`、DSH 运行版本 `0.3.0-rc.5`、进程 PID `3059126`、Web 端口 `33771`。通过既有应用页的「添加插件」输入 NAS 上的本地 tgz 路径安装并启用，不经过 SSH，不修改应用已装文件，不重装 FPK。
- 所有授权与撤销均经真实 fnOS 原生目录选择器及插件设置页的可见按钮完成；测试只新增/撤销「测试团队文件夹」这一项，完成后恢复原授权列表。

## 产物、上传与真实加载

| 检查 | 实际结果 |
| --- | --- |
| 独立插件包 | `@tnnevol/dsh-fnos@11.0.1`，1,241,250 字节，SHA-256 `bcee08c3e7966e99a8a5825edff8bc3a59d9fd1854568d494b47432cb4572630`；包内 `package.json` 引擎为 Node `^24.22.3 \|\| >=26.13.1`、DSH `0.3.0-rc.5`，compat 列 23 个包（含会话控制器）；`lib/index.js` 与 `lib/client.js` 存在。 |
| 上传 | 经 `fnos-cli file upload` 上传到 `/vol2/1000/fnos-fpk/tnnevol-dsh-fnos-11.0.1.tgz`（`file ls` 返回 size `1241250`，属主 `1000`）。仓库 `dist` 未重建 FPK。 |
| 应用内安装 | 真实应用页输入 `/vol2/1000/fnos-fpk/tnnevol-dsh-fnos-11.0.1.tgz` 并点击「安装」；结果弹框显示「已安装 / 压缩包 / 版本 11.0.1 / 立即启用」。点击「立即启用」后弹框关闭。 |
| 已安装插件接口 | 同源读取 `/app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed`：`@tnnevol/dsh-fnos` 报告 `version: "11.0.1", hasClient: true, bundled: true, enabled: true, pinned: true, uninstallable: false`；其余已装插件未变化。 |
| 页面实际加载 | 刷新真实应用页后 `window.__DSH_BOOT__.release` 仍为 `0.3.0-rc.5`、commit `2166715`；`@tnnevol/dsh-fnos` 入口 rev 由 `f1d95828a345` 变为 `6d7c27455eea`，取回的客户端包 5,387,323 字节且包含共享「团队文件」分组实现。 |
| 保留事实 | 应用中心/CLI 状态为 `version: 11.0.0, status: running, manualInstall: true, source: thirdparty`；原工作区、历史会话标题与原有授权目录（2 个用户授权 + 4 个应用共享目录）均保留。 |

## 团队文件真机验收

以下交互在真实 fnOS 桌面中应用 iframe 内完成（外层页面 → 底部「飞牛 OS」→「飞牛设置」→「授权目录」→「添加授权目录」）：

| 用例 | 实际步骤与结果 | 结论 |
| --- | --- | --- |
| TC-085-06 团队分组与授权读取 | 原生选择器（宿主外层弹框）打开后侧栏实际显示「我的文件 / 团队文件 / 外接存储 / 远程挂载 / 他人共享 / 我的收藏」。展开「团队文件」列出「测试团队文件夹」（uid 0）。选中后点「确认授权」，插件授权目录新增 `存储空间2/@team/测试团队文件夹`，带「打开」「取消授权」操作。同源 `POST /plugins/dsh-fnos/authorized-directories/entries` 传该路径返回 HTTP 200、`directory.semanticPath: "存储空间2/@team/测试团队文件夹"`、`entries: []`、`truncated: false`；fnos-cli 只读列举同一路径返回空目录，列举 `/vol2/@team` 返回该文件夹。 | **通过**（原生下拉含团队分组，可选、可授权、可实际读取；该文件夹当前为空） |
| TC-085-06 工作区路径与边界 | `POST /plugins/dsh-fnos/paths/convert` 对团队目录返回 `semanticPath: "存储空间2/@team/测试团队文件夹"`；`POST /plugins/dsh-fnos/paths/open/validate` 对团队目录返回 HTTP 200 `{"ok":true}`。对未授权目录 `/vol2/1000/music-meta` 的 `open/validate` 与 `entries` 请求分别返回 HTTP 403 `fnos-path-not-authorized`；对未授权目录调用 `/plugins/dsh-fnos/session-log/export` 返回 HTTP 403 `fnos-path-not-authorized`。未实际新建工作区或写入文件。 | **通过（路径校验与拒绝边界；新建工作区未执行）** |
| TC-085-07 取消与恢复 | 再次打开原生选择器并点「取消」，关闭后授权列表条目前后一致（没有重复或新增项）。在插件设置页对刚授权的「测试团队文件夹」点击「取消授权」并在确认框点「确认」，列表恢复原来的 2 个用户授权 + 4 个共享目录；随后对团队目录的 `entries` 请求返回 HTTP 403 `authorized-directory-not-readable`。重新执行一次授权、上述路径校验与读取后再次撤销，列表再次恢复为原六项。 | **通过**（取消不增授权、撤销后恢复原列表、无权限路径被拒；唯一团队目录对当前用户可读，故未构造无权限团队目录场景） |

**证据与脱敏**：以上为 2026-12-25 在真实 NAS 的 Chrome MCP 页面/交互、应用同源接口与 `fnos-cli` 只读结果。未记录或提交授权码、Cookie、令牌、会话正文或用户隐私；测试文件夹为空，未修改其内容。

## 测试结论

**通过（真实 NAS 独立插件上传与团队文件验收）。** FNOS-085 的代码/回归在提交 `a90d3273`，独立版本提交为 `22a8ec77`（本地 tag `v11.0.1`），未推送、未发布 npm。真实 NAS 确认 11.0.1 插件已安装并启用、应用仍为 11.0.0/running，团队文件分组可见、可授权、可读且撤销可恢复。未重装 FPK、未修改其他六个插件、未覆盖或删除用户数据。保留观察：唯一团队文件夹当前为空，未创建工作区；无已确认的本需求真机缺陷。
