---
feature: FNOS-077
acceptance: FNOS-077 飞牛设置更名、npm 镜像列表三行上限与高级设置出向反向代理真机部署验证（10.1.24）
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.24
pluginVersion: 10.1.24
verifiedAt: 2026-12-23
status: partial
---

# FNOS-077 Release 10.1.24 真实 fnOS NAS 升级与界面/接口验证（2026-12-23）

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | 内网 NAS 桌面网页 `http://192.168.124.181:5666/`（已登录 Chrome 会话），经应用中心升级后打开 `http://192.168.124.181:5666/app/fn-deepseek-harness/` |
| 应用 | `fn-deepseek-harness`，从 **10.1.23** 经应用中心「手动安装 → 从电脑上传」升级到 **10.1.24**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.24） |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.24-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.24-dsh-0.3.0-rc.2.fpk`（1,528,417 字节，SHA-256 `11b3d2f7e222c35e033f8a4b4a9c4f6bfef665895fd89b3d7ae9c477b57e9ac1`） |
| 验收人 | agent 通过 Chrome DevTools 操作 NAS 页面并读取接口；未用 SSH 改动 NAS 文件 |
| 升级结果 | 向导下一步后进度 5% → 85% 完成；`GET /app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed` 返回 `@tnnevol/dsh-fnos` 版本 **10.1.24**；应用页 `__DSH_BOOT__.release = 0.3.0-rc.2` 正常加载 |

## 10.1.24 真机验证通过项

1. **菜单/页签更名**：打开「飞牛 OS → 飞牛设置」，左侧一级菜单为 **授权目录 / 工具箱 / Web 参数 / 运行 / 日志**；进入「工具箱」后内部页签依次为 **高级设置 / 插件管理 / 统一网关**（`aria-selected` 分别为 true/false/false）。
2. **npm 镜像源列表三行上限**：高级设置中 `.dsh-fnos-mirror-list` 实有 7 个源、每项高 56px；容器 `max-height: 180px`、`overflow-y: auto`、`clientHeight: 180`、`scrollHeight: 428`；可内部滚动（`scrollTop` 0 → 248）；视口内恰好可见 3 行；「修复插件安装异常」「清理 agent skill」紧跟其后可见。
3. **出向反向代理卡片与接口**：卡片位于高级设置末尾，含「代理地址」「不走代理的地址」「放弃」「保存」；`GET /app/fn-deepseek-harness/plugins/dsh-fnos/outbound-proxy` 返回 `{"available":true,"config":{"proxyUrl":"","noProxy":[]},"overridden":[],"pendingRestart":false}`。填入 `http://127.0.0.1:7890` 与 `*.corp.example.com` / `192.168.1.10:8080` 点保存，Toast「出向代理配置已保存，重启 DSH Web 后生效。」，GET 返回保存值且 `pendingRestart: true`；卡片显示常驻提示「重启 DSH Web 后生效：模型请求、插件接口与插件安装都会经该代理出网。」与「重启 DSH Web」按钮。点击重启按钮后接口返回 202（`gateway-restart`），页面短暂 502 后新实例恢复 200，重启后 GET 仍返回托管配置（`proxyUrl` 与 `noProxy` 已落盘）。

## 真机发现的问题（10.1.24 未修复，10.1.25 修复）

- 重启后 GET 快照为 `overridden: ["no_proxy"], pendingRestart: true`，与「已重启」的事实不符。核对上游 `@deepseek-ai/dsh-http-proxy@0.3.0-rc.2` 的 `applyPolicyEnv` / `withLoopback`：启动时会把 `localhost,127.0.0.1,::1,[::1]` 追加进 `no_proxy` 并同时写回 `no_proxy` 与 `NO_PROXY` 环境变量。原比较逻辑（`overriddenOutboundProxyEnv` / `outboundProxyPendingRestart`）按字面比较 `no_proxy` 与保存值，把上游追加的回环条目误判成「继承环境覆盖」或「配置未生效」。
- 修复（10.1.25）：比较前剔除这 4 个上游回环条目，并按不区分大小写的集合比较（忽略顺序差异）；`overridden` 同时检查 `no_proxy`/`NO_PROXY` 两套大小写变量名；用户自己填写的其它条目或代理地址不同仍如实报告。另：空配置清除对不存在的 `.env` 不再创建空文件。单测补充回环条目与集合比较断言。

## 验证收尾

- 验证用测试代理配置已通过 `PUT /app/fn-deepseek-harness/plugins/dsh-fnos/outbound-proxy` 清空并重启 DSH Web，重启后 GET 返回 `{"available":true,"config":{"proxyUrl":"","noProxy":[]},"overridden":[],"pendingRestart":false}`，NAS 上不残留 `127.0.0.1:7890` 测试配置。
- 未执行：真实外网代理出网（模型请求/插件安装实际经代理连通）、DSH Desktop、非中文浏览器界面；待 10.1.25 部署后复验 `no_proxy` 误报修复与实际代理连通性。
- 本记录 `status: partial`：10.1.24 的菜单/列表/卡片/读写/重启通过。后续已在同一 NAS 升级到 10.1.25 并复验 `no_proxy` 误报修复，结论见 [`FNOS-077-nas-release-10.1.25-2026-12-23`](/validation/FNOS-077-nas-release-10.1.25-2026-12-23)。
