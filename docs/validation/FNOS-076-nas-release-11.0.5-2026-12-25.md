---
feature: FNOS-076-14、FNOS-076-15
acceptance: FNOS-076-14、FNOS-076-15
environment: 真实 fnOS NAS（192.168.0.19:5666），Chrome MCP 应用 iframe 与 fnOS CLI
fnosVersion: 1.2.1301（沿用同设备 FNOS-084 记录，本轮未复测）
dshVersion: 0.3.0-rc.5
appVersion: 11.0.0
pluginVersion: 11.0.5
verifiedAt: 2026-12-25
status: passed
---

# FNOS-076 11.0.5 fnOS 插件真实 NAS 部署与 changes.summary 验收（2026-12-25）

> 关联：[需求](/requirements/FNOS-076-fnos-settings-all-web-and-web-actions)、[计划](/plans/PLAN-FNOS-076-fnos-settings-all-web-and-web-actions)、[测试](/tests/FNOS-076-fnos-settings-all-web-and-web-actions)。本轮只上传独立 fnOS 插件 tgz 到既有应用，不重装、不重建 FPK；应用版本保持 11.0.0。

## 环境与操作边界

- 目标设备是用户指定的 x86 fnOS NAS `http://192.168.0.19:5666/`，通过已登录的 Chrome MCP 桌面页打开 DeepSeek Harness 应用 iframe；只执行应用页可见操作与同源只读请求，不经过 SSH，不修改应用已装文件或用户数据。
- 应用保持 `11.0.0 / running`，DSH 运行版本 `0.3.0-rc.5`（commit `2166715`），Web 端口 `33771`，进程 PID `3059126`。
- 本轮未创建新模型轮次（测试账号额度限制），因此没有在真机上生成新的 `workspace/changes` 摘要；摘要落盘与新 service 回读由插件包级单测和本地非网关 `dsh web` 的真实 HTTP 请求覆盖。

## 产物、上传与真实加载

| 检查 | 实际结果 |
| --- | --- |
| 独立插件包 | `@tnnevol/dsh-fnos@11.0.5`，1,244,900 字节，SHA-256 `b9dbf280a6382f7167d3993510566fb85e14f2fa75c3df083b43729180fd5831`；包内 `package.json` 版本 `11.0.5`、Node `^24.22.3 \|\| >=26.13.1`、DSH `0.3.0-rc.5`；`lib/index.js` 含 `workspace-changes-cache` 实现。 |
| 上传 | 经 `fnos-cli file upload` 上传到 `/vol2/1000/fnos-fpk/tnnevol-dsh-fnos-11.0.5.tgz`（`file ls` 返回 size `1244900`，属主 `1000`）；仓库 `dist` 未重建 FPK。 |
| 应用内安装 | 真实应用页「插件 → 添加插件」输入 `/vol2/1000/fnos-fpk/tnnevol-dsh-fnos-11.0.5.tgz` 并点击「安装」；结果弹框显示「已安装 / 压缩包 / 版本 11.0.5 / 立即启用」。点击「立即启用」后弹框关闭。 |
| 已安装插件接口 | 同源读取 `/app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed`：`@tnnevol/dsh-fnos` 报告 `version: "11.0.5", hasClient: true, bundled: true, enabled: true, pinned: true, uninstallable: false`。 |
| 页面实际加载 | 刷新应用 iframe 后 `window.__DSH_BOOT__.release` 为 `0.3.0-rc.5`/`2166715`，页面 rev `8e3a184111a2`；`@tnnevol/dsh-fnos` 入口 rev 为 `24557c4e5b6c`（安装前为旧客户端），确认加载 11.0.5 客户端。 |
| 保留事实 | `fnos-cli app status fn-deepseek-harness` 仍为 `version: 11.0.0, status: running`；既有会话与工作区在页面中保留，原授权目录配置未改动。 |

## changes.summary 真机验证

在真实网关 iframe 页面通过同源 `fetch` 读取：

| 用例 | 请求 | 实际结果 | 结论 |
| --- | --- | --- | --- |
| TC-076-38 未命中摘要不再 404 | `GET /app/fn-deepseek-harness/api/changes.summary?sessionId=does-not-exist&seq=1` | HTTP `200` `{"turn":1,"cwd":"","files":[],"total":0,"added":0,"deleted":0}`；安装前同类历史轮次请求为 `404 Change summary unavailable.` | **通过**（插件宿主侧摘要缓存已生效，不再把请求交给上游 404） |
| TC-076-38 已缓存摘要回读 | 包级 `workspace-changes-cache.spec.ts` 与本地非网关 `dsh web` 写入真实格式缓存后请求 | 真机未写入人工缓存数据（遵守不灌数据边界）；包级 5 条与本地 HTTP 回读覆盖 `turn/cwd/files/added/deleted` 原样返回 | **包级/本地通过，真机注入边界未执行** |

**证据与脱敏**：以上为 2026-12-25 在真实 NAS 的 Chrome MCP 页面/同源接口与 `fnos-cli` 只读结果。未记录或提交授权码、Cookie、令牌、会话正文或用户隐私；未修改授权目录、应用文件或用户数据。

## 测试结论

**通过（真实 NAS 独立插件上传、启用与 changes.summary 空摘要回退）。** 功能提交 `36410963`，版本提交 `bd5e9719`（本地 tag `v11.0.5`），未推送、未发布 npm。真实 NAS 确认 11.0.5 插件已安装并启用、应用仍为 11.0.0/running、客户端入口 rev 更新；未命中摘要的 `api/changes.summary` 已返回 200 有效空摘要。未覆盖：真机新摘要生成（模型额度限制）、升级前已丢失旧摘要的恢复（上游内存限制）与逐文件 diff 快照持久化。
