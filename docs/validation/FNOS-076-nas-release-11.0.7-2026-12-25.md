---
feature: FNOS-076-16
acceptance: FNOS-076-16
environment: 真实 fnOS NAS（192.168.0.19:5666），Chrome MCP 应用 iframe 与 fnOS CLI
fnosVersion: 1.2.1301（沿用同设备 FNOS-084 记录，本轮未复测）
dshVersion: 0.3.0-rc.5
appVersion: 11.0.0
pluginVersion: 11.0.7
verifiedAt: 2026-12-25
status: passed
---

# FNOS-076 11.0.7 fnOS 插件真实 NAS 日志开关尺寸验收（2026-12-25）

> 关联：[需求](/requirements/FNOS-076-fnos-settings-all-web-and-web-actions)、[计划](/plans/PLAN-FNOS-076-fnos-settings-all-web-and-web-actions)、[测试](/tests/FNOS-076-fnos-settings-all-web-and-web-actions)。本轮只上传独立 fnOS 插件 tgz 到既有应用，不重装、不重建 FPK；应用版本保持 11.0.0。

## 环境与操作边界

- 目标设备是用户指定的 x86 fnOS NAS `http://192.168.0.19:5666/`，通过已登录的 Chrome MCP 桌面页打开 DeepSeek Harness 应用 iframe；只执行应用页可见操作与同源只读请求，不经过 SSH，不修改应用已装文件或用户数据。
- 应用保持 `11.0.0 / running`，DSH 运行版本 `0.3.0-rc.5`（commit `2166715`），Web 端口 `33771`，进程 PID `3059126`。
- 11.0.6 为中间修复版本，最终验证版本为 11.0.7；本轮实际安装、启用并刷新页面后测量。

## 产物、上传与真实加载

| 检查 | 实际结果 |
| --- | --- |
| 独立插件包 | `@tnnevol/dsh-fnos@11.0.7`，1,244,907 字节，SHA-256 `52f5d4eccb487f7f4ca1ff8a81e30f8138a6daeab9b39e981051355696224dd8`；包内 `package.json` 版本 `11.0.7`、Node `^24.22.3 \|\| >=26.13.1`、DSH `0.3.0-rc.5`；`lib/index.js` 含摘要缓存实现，`lib/style.css` 含小号开关规则。 |
| 上传 | 经 `fnos-cli file upload` 上传到 `/vol2/1000/fnos-fpk/tnnevol-dsh-fnos-11.0.7.tgz`（`file ls` 返回 size `1244907`，属主 `1000`）。 |
| 应用内安装 | 真实应用页「插件 → 添加插件」输入 `/vol2/1000/fnos-fpk/tnnevol-dsh-fnos-11.0.7.tgz` 并点击「安装」；结果弹框显示「已安装 / 压缩包 / 版本 11.0.7 / 立即启用」。点击「立即启用」后弹框关闭。 |
| 已安装插件接口 | 同源读取 `/app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed`：`@tnnevol/dsh-fnos` 报告 `version: "11.0.7", hasClient: true, bundled: true, enabled: true, pinned: true, uninstallable: false`。 |
| 页面实际加载 | 刷新应用 iframe 后 `window.__DSH_BOOT__.release` 为 `0.3.0-rc.5`/`2166715`，页面 rev `b1ffaebc9983`；`@tnnevol/dsh-fnos` 入口 rev `eb64a2985aaf`。 |
| 保留事实 | `fnos-cli app status fn-deepseek-harness` 仍为 `version: 11.0.0, status: running`；原有授权目录、会话与工作区保留。 |

## 日志开关尺寸验收

在真实网关 iframe 打开「飞牛设置 → 日志」，通过同源 DOM 测量：

| 用例 | 选择器 | 实际尺寸/结果 |
| --- | --- | --- |
| TC-076-39 开关小号 | `.dsh-fnos-logs-auto-refresh .semi-switch` | `26×16px`，class 含 `semi-switch-small`；计算样式 `width:26px;height:16px` |
| TC-076-39 页脚行高 | `.dsh-fnos-logs-footer` | `579×24px`（`min-height:24px` 生效） |
| TC-076-39 工具条对照 | `.dsh-fnos-logs-bar` | `579×24px`，页脚与工具条同高，开关在行内垂直居中 |
| 回归 | `api/changes.summary` 未知会话 | HTTP `200` 空摘要（11.0.5 修复保持） |

**证据与脱敏**：以上为 2026-12-25 在真实 NAS 的 Chrome MCP 页面/同源接口与 `fnos-cli` 只读结果。未记录或提交授权码、Cookie、令牌、会话正文或用户隐私；未修改授权目录、应用文件或用户数据。

## 测试结论

**通过（真实 NAS 独立插件上传、启用与日志开关尺寸验收）。** 功能提交 `53c71e4d`/`92eca997`，版本提交 `58b825fd`（本地 tag `v11.0.7`），未推送、未发布 npm。真实 NAS 确认 11.0.7 插件已安装并启用、应用仍为 11.0.0/running；日志开关为 26×16，页脚与工具条均 24px。未覆盖：新模型轮次生成、逐文件 diff 持久化（沿用上游临时快照）。
