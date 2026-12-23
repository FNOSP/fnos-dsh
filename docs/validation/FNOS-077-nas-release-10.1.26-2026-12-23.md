---
feature: FNOS-077
acceptance: 飞牛设置「代理」卡片更名、保存即自动重启（去掉独立重启按钮/待重启提示），并使用测试代理 192.168.0.15:7897 在 0.19 多环境验证
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.26
pluginVersion: 10.1.26
verifiedAt: 2026-12-23
status: passed
---

# FNOS-077 Release 10.1.26 真实 fnOS NAS 升级与「代理」保存即重启验证（2026-12-23）

> 前序记录：[10.1.24](</validation/FNOS-077-nas-release-10.1.24-2026-12-23>)、[10.1.25](</validation/FNOS-077-nas-release-10.1.25-2026-12-23>)。

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | `http://192.168.0.19:5666/` 桌面（已登录 Chrome 会话）、应用页 `http://192.168.0.19:5666/app/fn-deepseek-harness/`（独立页 `isTop=true` 与应用中心 iframe `isTop=false` 两种容器） |
| 应用 | `fn-deepseek-harness`，从 **10.1.25** 经应用中心「手动安装 → 从电脑上传」升级到 **10.1.26**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.26） |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.26-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.26-dsh-0.3.0-rc.2.fpk`（1,528,391 字节，SHA-256 `1ca1db8e999614594803c69883b3cfce5f3e2d11803ab5eac604d695af3d6945`） |
| 验收人 | agent 通过 Chrome DevTools 操作 0.19 页面并读取接口；未用 SSH 改动 NAS 文件 |
| 测试代理 | `http://192.168.0.15:7897`（0.19 可达：TCP 端口开放，经其访问 `https://api.ipify.org/` 返回 200） |
| 升级结果 | 向导下一步后显示「更新中 DeepSeek Harness」25% → 55% → 完成；`GET /app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed` 返回 `@tnnevol/dsh-fnos` **10.1.26** |

## 10.1.26 真机验证结果

### 1. 卡片更名为「代理」，九语言同步，去掉重启按钮与待重启提示

- 独立页打开「飞牛 OS → 飞牛设置 → 工具箱 → 高级设置」，卡片标题为 **代理**，说明为「让模型请求、插件接口与插件安装进程通过 HTTP(S) 代理访问网络；保存即写入配置并重启 DSH Web 立即生效。」；页签为 高级设置 / 插件管理 / 统一网关。
- 卡片内仅「放弃」「保存」两个按钮，**没有**独立「重启 DSH Web」按钮，**没有**「重启 DSH Web 后生效」待重启提示；保存按钮旁不再出现重启按钮。
- 应用中心 iframe（`isTop=false`，带宿主桥）中同样显示「代理」卡片、回填 `http://192.168.0.15:7897`、无待重启提示和重启按钮。

### 2. 保存与重启合并为同一动作（保存即自动重启）

- 初始状态：`GET /app/fn-deepseek-harness/plugins/dsh-fnos/outbound-proxy` 返回 `config: { proxyUrl: "http://192.168.0.15:7897", noProxy: [] }`、`overridden: []`、`pendingRestart: false`；`/runtime/info` PID `444510`。
- 在卡片「不走代理的地址」填入 `api.deepseek.com` 并点「保存」：页面立即进入「重新连接中…」并出现 502（重启过渡），无独立重启按钮可点；新实例 PID 变为 `444510 → 450208`，页面自动重载（`performance.getEntriesByType('navigation')[0].type === 'reload'`），弹框已关闭。
- 重启后 `GET outbound-proxy` 返回 `{"available":true,"config":{"proxyUrl":"http://192.168.0.15:7897","noProxy":["api.deepseek.com"]},"overridden":[],"pendingRestart":false}`；重新打开卡片回填 `http://192.168.0.15:7897` 与 `api.deepseek.com`，不显示任何待重启提示/重启按钮。
- 再清空「不走代理的地址」并保存：再次自动重启（PID 450208 → 455017），页面自动重载；`GET outbound-proxy` 返回 `config.proxyUrl: "http://192.168.0.15:7897", noProxy: []`。

### 3. 代理确实生效（对照实验）

- **反证（代理不可用时出网失败）**：把代理地址保存为已关闭的 `http://127.0.0.1:1`（保存即自动重启，PID → 455017），此时 `GET /app/fn-deepseek-harness/plugins/dsh-fnos/plugins/index-status` 的 `sources` 只有 `url`、**没有 `label`**（宿主无法经该代理取到推荐索引标题）。
- **正证（配置 `http://192.168.0.15:7897` 后出网成功）**：恢复代理地址 `http://192.168.0.15:7897` 并保存（自动重启，PID → 459180，页面自动重载），`GET .../plugins/index-status` 返回：
  `sources: [{url:"https://fndsh-doc.tnnevol.cn/plugins/market/index.json", label:"飞牛 fnOS DSH 插件"}, {url:"https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json", label:"Awesome DSH Plugin 插件精选"}]`
  —— 宿主的 `fetch` 经所配代理成功访问外网；同一进程内 `GET .../plugins/installed?updates=1` 返回 200 且 6 个插件均带更新判定字段。
- 结论：出向代理对 DSH 进程内出网请求生效；`overridden: []` 与 `pendingRestart: false` 在每次自动重启后成立，上游追加的回环 `no_proxy` 条目未被误报。

### 4. 多环境覆盖（均在 0.19）

- **NAS Web 网关独立页**（`isTop=true`、`base=/app/fn-deepseek-harness/`、无宿主桥）：上述保存→自动重启→回读→清空、对照实验全部通过；授权管理按钮隐藏符合预期。
- **应用中心 iframe**（`isTop=false`、有宿主桥）：菜单/页签/「代理」卡片/回填值/无待重启提示与重启按钮通过；保存清空代理地址触发自动重启（PID → 463801、`proxyUrl: ""`、`noProxy: []`、`overridden: []`、`pendingRestart: false`），iframe 重新加载后正常。
- **移动视口**（390×844，`deviceScaleFactor=2`）：弹框 390×844 无横向溢出；页签「高级设置 / 插件管理 / 统一网关」宽 60/64/64px、高 52px；npm 镜像源列表 353×180px 可内部滚动；「代理」卡片 353px 宽，代理地址输入 351×30px、不走代理文本域 351×70px，按钮「放弃」「保存」各 52×24px，均可见可操作。
- **直连 DSH Web 端口 `http://192.168.0.19:33771/`**：返回 401「连接到此 Host」配对登录页（需要登录令牌或配对码，非本插件缺陷）；未登录无法进入，不在此入口操作。
- **本机 `http://127.0.0.1:8070/`（non-gateway，非 0.19）**：能打开五页签与工具箱（页签文案为「高级设置/插件管理/统一网关」），该进程 PID 741 自 12-21 起运行、仍加载旧插件代码，`/plugins/dsh-fnos/outbound-proxy` 返回 404；需重启该本地 dsh web 才会加载 10.1.26 的新路由。

## 收尾状态

- 验证结束后已通过卡片清空代理地址并保存（自动重启到新 PID），`GET .../outbound-proxy` 返回 `{"available":true,"config":{"proxyUrl":"","noProxy":[]},"overridden":[],"pendingRestart":false}`；NAS 上无代理配置残留，`@tnnevol/dsh-fnos` 仍为 **10.1.26** 且应用正常加载。
- 未实测：真实模型生成请求经该代理访问模型 API 的端到端链路（仅验证宿主出网经代理）、插件安装子进程经 `NODE_USE_ENV_PROXY` 出网、DSH Desktop、非中文界面；`v10.1.26` tag 仅本地未推送。

## 结论

10.1.26 包级验证（插件 78 文件 1176 条、tsc、构建、`check --sdd`、`check --i18n`、`git diff --check`）与 `192.168.0.19` 真机验证通过：卡片标题为「代理」，保存与重启合并为一次动作（无独立重启按钮与待重启提示），保存后立即自动重启并重载页面；使用 `http://192.168.0.15:7897` 证明宿主的出网请求确实经所配代理（换为关闭端口时同请求失败）。
