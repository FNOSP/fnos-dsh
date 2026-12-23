---
feature: FNOS-077
acceptance: FNOS-077 飞牛设置更名、npm 镜像列表三行上限与高级设置出向反向代理 10.1.25 真机复验（no_proxy 回环误报修复）
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.25
pluginVersion: 10.1.25
verifiedAt: 2026-12-23
status: passed
---

# FNOS-077 Release 10.1.25 真实 fnOS NAS 升级与出向代理复验（2026-12-23）

> 前序记录：[10.1.24 真机部署验证](/validation/FNOS-077-nas-release-10.1.24-2026-12-23)（菜单/列表/卡片/读写/重启通过，真机发现 `no_proxy` 回环条目误报）。

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | 内网 NAS 桌面网页 `http://192.168.0.19:5666/`（已登录 Chrome 会话），应用页 `http://192.168.0.19:5666/app/fn-deepseek-harness/` |
| 应用 | `fn-deepseek-harness`，从 **10.1.24** 经应用中心「手动安装 → 从电脑上传」升级到 **10.1.25**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.25） |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.25-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.25-dsh-0.3.0-rc.2.fpk`（1,528,685 字节，SHA-256 `8224672208ca643536cc4cec29e38d9e6d00b8d8e943e3a0058c551f56d9da56`） |
| 验收人 | agent 通过 Chrome DevTools 在 `192.168.0.19` 页面操作并读取接口；未用 SSH 改动 NAS 文件 |
| 升级结果 | 向导下一步后进度 `更新中 DeepSeek Harness` 0% → 35% → 55% → 85% → 完成；`GET /app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed` 返回 `@tnnevol/dsh-fnos` 版本 **10.1.25**；应用页正常加载 |

## 复验结果

1. **菜单/页签与卡片**：升级后打开「飞牛 OS → 飞牛设置 → 工具箱」，页签依次为 **高级设置 / 插件管理 / 统一网关**；「高级设置」中「出向反向代理」卡片可见（代理地址、不走代理的地址、放弃、保存）。初始 GET 返回 `{"available":true,"config":{"proxyUrl":"","noProxy":[]},"overridden":[],"pendingRestart":false}`。
2. **保存 → 待重启 → 重启**：通过卡片填入 `http://127.0.0.1:7890` 与 `*.corp.example.com` / `192.168.1.10:8080` 保存，Toast「出向代理配置已保存，重启 DSH Web 后生效。」；GET 返回 `config.proxyUrl`/`config.noProxy` 为保存值，`overridden: []`、`pendingRestart: true`；卡片显示常驻重启提示与「重启 DSH Web」按钮。点击按钮后重启路由返回 202（`gateway-restart`），旧实例短暂 502，新实例恢复 200。
3. **重启后修复生效**：等待新实例上线后 `GET /app/fn-deepseek-harness/plugins/dsh-fnos/outbound-proxy` 返回：
   `{"available":true,"config":{"proxyUrl":"http://127.0.0.1:7890","noProxy":["*.corp.example.com","192.168.1.10:8080"]},"overridden":[],"pendingRestart":false}`
   ——上游 `dsh-http-proxy` 追加的回环 `no_proxy` 条目不再被误报为继承覆盖，也不再把已重启的配置判为待重启。重新打开飞牛设置「高级设置」，卡片回填 `http://127.0.0.1:7890` 与两行绕过条目，**不再显示**「重启 DSH Web 后生效」提示与重启按钮，也不显示继承环境提示。
4. **清空保存并重启收尾**：通过 `PUT /app/fn-deepseek-harness/plugins/dsh-fnos/outbound-proxy` 提交 `{"proxyUrl":"","noProxy":[]}` 返回 200（`config` 为空、`pendingRestart:false`），再 POST 重启路由 202；新实例恢复后 GET 返回 `{"available":true,"config":{"proxyUrl":"","noProxy":[]},"overridden":[],"pendingRestart":false}`，`@tnnevol/dsh-fnos` 仍为 **10.1.25**。NAS 上无 `127.0.0.1:7890` 测试配置残留（凭据 `.env` 其它内容未受影响，写盘逻辑由宿主单测覆盖）。

## 边界与遗留

- 本次验证覆盖：10.1.25 真机升级、菜单/tab 文案、出向代理卡片保存/重启/回读/清空、修复后的 `overridden`/`pendingRestart` 判定、重启路由与页面恢复；10.1.24 已验证的 npm 镜像源列表三行内部滚动（180px，7 源）未回归破坏（同一代码路径，升级后页签与卡片正常加载）。
- **未在真机执行**：使用真实可用的外网 HTTP(S) 代理验证模型请求、插件接口与插件安装子进程实际经代理出网（本轮测试地址 `127.0.0.1:7890` 仅用于配置写入与重启回读）；非中文浏览器语言界面；DSH Desktop；未推送到远端仓库。
- 回滚：通过飞牛设置「高级设置 → 出向反向代理」清空代理地址保存并重启即可回到直连；版本可通过提交 `b4d40f23`（修复）与 `5d055919`（10.1.25 版本提交）回退，tag `v10.1.25` 仅本地。

## 结论

10.1.25 包级验证（插件 78 文件 1175 条、共享包 5 文件 21 条、网关 37 文件 269 条、类型检查与 ESLint）通过；在真实 x86 fnOS NAS 上从 10.1.24 升级到 10.1.25 后，飞牛设置「工具箱」页签、出向反向代理卡片保存/重启/回读/清空与 `no_proxy` 回环误报修复均复验通过，NAS 已恢复无代理配置的干净状态。
