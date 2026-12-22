---
feature: FNOS-076-09
acceptance: FNOS-076-09 TLS 来源下拉去 keep、来源持久化与恢复、已有材料可复用或成对替换、上传与已保存显示完整 NAS 托管语义路径
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.19
pluginVersion: 10.1.19
verifiedAt: 2026-12-22
status: passed
---

# FNOS-076 Release 10.1.19 TLS 来源记忆与托管路径真机复验（2026-12-22）

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | 内网 NAS 桌面网页 `http://192.168.0.19:5666/`（已登录 Chrome 会话），应用中心 iframe 打开 `http://192.168.0.19:5666/app/fn-deepseek-harness/` |
| 应用 | `fn-deepseek-harness`，从 **10.1.18** 经应用中心「手动安装 → 从电脑上传」升级到 **10.1.19**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.19） |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.19-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.19-dsh-0.3.0-rc.2.fpk`（1,480,100 字节，SHA-256 `373aa3d83629f02889257f0fc7823820d2eb2cbd6a4c67b51d9ebb6566861ddf`） |
| 验收人 | agent 执行页面操作与网关只读/保存观察 |
| 前置配置 | 真实 NAS 原配置：`tls` 未启用，无 `tlsSource`，`webHost=192.168.0.19`、`webPort=33771`、`trustedHosts=xiaomi-cn.fnos.net,192.168.124.181,192.168.0.19,deepseek-xiaomi.tnnevol.cn`、`publicUrl=https://deepseek-xiaomi.tnnevol.cn/` |

## 升级与安装

1. 在应用中心打开「手动安装」，选择存储空间 2，经「从电脑上传」注入上述 FPK（页面内同源 `fetch` 从临时本机文件服务读取 FPK 构造 `File`，该文件服务在验证后已停止并清理）。
2. 点「下一步」后页面显示「更新中 DeepSeek Harness」0% → 35% → 85%，随后弹框自动关闭；短暂 502 Bad Gateway 后刷新应用页正常加载。
3. `GET /app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed` 显示 `@tnnevol/dsh-fnos` 版本 **10.1.19**。`GET /app/fn-deepseek-harness/__fnos-gateway/control/web/config` 返回 `tls:{enabled:false,ready:false,protocol:'http'}`，`tlsManaged` 为 `/vol2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls` 及 `server-cert.pem`/`server-key.pem`，原配置字段保持不变。

## 10.1.19 界面复验

以下均在真实 NAS 的应用中心 iframe 页面中通过页面 DOM 与网关 GET 读取；保存仅使用项目仓库的测试夹具 PEM（`packages/fnos-gateway/tests/fixtures/tls/`），验证结束后已恢复原配置。

### 1. 证书来源下拉去掉「沿用已安装的证书」

- 初始 TLS 关闭时，展开「证书来源」下拉，选项只有 **从电脑上传 / NAS 授权目录 / 关闭**，没有「沿用已安装的证书」。
- 启用 TLS 并保存后（`tls:true, tlsSource:'upload'`, `resolved.tlsMaterialReady:true`, `protocol:'https'`），再次展开下拉仍只有上述三项，没有「沿用已安装的证书」。

### 2. 上传证书显示完整 NAS 托管语义路径，已选后仍可继续替换

- 来源选「从电脑上传」后，「证书」「私钥」两行各有「选择证书」「选择私钥」按钮和 4 个隐藏 file input（正常 + 替换，分别 `.pem,.crt,.cer` 与 `.pem,.key`），均可用。
- 仅注入 `new-cert.pem` 后，证书行立即显示完整路径 `存储空间2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-cert.pem`（不是本地文件名），「保存」因未成对暂时禁用；再次注入 `new-cert-2.pem` 可替换，仍显示同一托管路径，两个按钮保持可用。
- 注入 `new-cert.pem`/`new-key.pem` 成对后两行分别显示 `存储空间2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-cert.pem` 与 `存储空间2/@appdata/fn-deepseek-harness/gateway/dsh-web-tls/server-key.pem`，保存可用；再次注入 `new-key-2.pem` 仍可替换。
- 点「保存」后 Toast 为「已保存，DSH Web 已重启。」；`GET .../control/web/config` 返回 `config.tls:true, config.tlsSource:'upload'`、`resolved.tlsMaterialReady:true`、`tls.protocol:'https'`；保存后两行继续显示上述托管路径，上传按钮仍可用。

### 3. 重新打开设置恢复上次来源；已有托管材料可只保存来源或继续替换

- 重新加载应用页并打开「飞牛 OS → 飞牛设置 → Web 参数」，「证书来源」恢复为 **从电脑上传**（上次保存的 `tlsSource`），两行显示当前托管的证书与私钥完整语义路径，「选择证书」「选择私钥」按钮可用，「放弃」「保存」禁用。
- 切换到「NAS 授权目录」后：两行仍显示已存在的托管路径（不误显示未选择），按钮变为「选择证书」「选择私钥」且可用；点击「选择证书」打开嵌套在弹框内的「文件与文件夹」选择器（只选文件、隐藏外层标题），未选择任何文件即关闭弹框。
- 不重选 PEM 直接点「保存」：Toast 成功，`GET .../control/web/config` 返回 `config.tls:true, config.tlsSource:'nas'`，`resolved.tlsMaterialReady:true`，证明只保存来源并沿用已有托管材料。
- 重新加载应用页再次打开 Web 参数，来源恢复为 **NAS 授权目录**，两行仍显示托管路径，「选择证书」「选择私钥」按钮可用（可继续替换）。

### 4. 关闭 TLS 与恢复原配置

- 在 Web 参数将来源切到「关闭」并保存，Toast 成功；`GET .../control/web/config` 返回 `config` 不再包含 `tls` 与 `tlsSource`，`tls.enabled:false`、`resolved.tls:false`、`tlsMaterialReady:false`、`protocol:'http'`，`tls` 与原配置字段（host/port/trustedHosts/publicUrl）与验证前完全一致。
- 验证用托管证书材料随关闭 TLS 一并由网关删除；刷新应用页正常加载。

## 边界与遗留

- 本次真机验证覆盖：网关环境应用中心 iframe 的证书来源下拉、来源保存与刷新恢复、成对上传/再次替换、NAS 来源只保存来源并保留已有材料、已保存材料托管路径、关闭后清理。
- **未在真机执行**：从 NAS 授权目录实际选中文件读到 PEM 并保存替换（仅打开选择器验证可用）、非中文浏览器语言（界面 `navigator.language` 为中文，en 的 `Storage N/…` 由包级纯函数测试覆盖）、非网关直连/本地独立 `dsh web`、DSH Desktop 与移动端。10.1.19 未部署到 ARM 设备，也未推送远端。
- 回滚：关闭 TLS 后原配置即恢复；版本可通过功能提交与版本提交分别回退。本地 Tag `v10.1.19` 保留未推送。

## 结论

10.1.19 包级单测（插件 74 文件 1124 条、网关 35 文件 260 条）、类型检查、插件构建、网关 `build:app` 与 x86 FPK 构建通过；在真实 x86 fnOS NAS 升级到 10.1.19 后完成上述 TLS 来源与托管路径真机复验，结果通过，验证结束后 NAS 配置已恢复为 TLS 关闭的原状态。
