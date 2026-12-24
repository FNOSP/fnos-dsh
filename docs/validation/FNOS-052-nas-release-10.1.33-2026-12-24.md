---
feature: FNOS-052
acceptance: 10.1.33 x86 FPK 经应用中心升级 0.19 NAS 后，确认硬编码插件归属名单与按插件名归组展示已还原，网关自动识别、展开明细、手动区与自动前缀代理转发无回归
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.33
pluginVersion: 10.1.33
verifiedAt: 2026-12-24
status: passed
---

# FNOS-052 10.1.33 还原硬编码归属改动后的真实 NAS Chrome 验收记录（2026-12-24）

> 关联：[需求 FNOS-052](/requirements/FNOS-052-gateway-auto-proxy)、[计划 PLAN-FNOS-052](/plans/PLAN-FNOS-052-gateway-auto-proxy)。本次不新增需求，只记录按用户要求回退 FNOS-081（10.1.32）硬编码归属改动并重新构建 10.1.33 部署后的真实环境结果。

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64，真实 fnOS NAS `192.168.0.19:5666`（已登录 Chrome 会话）；DSH Web 独立页 `http://192.168.0.19:5666/app/fn-deepseek-harness/`。升级前该设备安装的是 10.1.32，本次覆盖为 10.1.33。 |
| 版本来源 | 以 `5c796d12`（`chore: release v10.1.31`）作为还原基线：原 `v10.1.32` 的 FNOS-081 实现、测试、文档与版本提交均已撤出 `main`；因 10.1.32 已被设备占用，执行 `pnpm run version -- 10.1.33 --yes` 生成版本提交 `d13d9883`（`chore: release v10.1.33`）与本地 tag `v10.1.33`（未 push）。旧内容保留在本地备份分支 `backup/fnos-081-hardcoded`，未推送。 |
| 升级方式 | 应用中心 → 手动安装（存储空间 2）→ 从电脑上传：本机临时静态文件服务 `127.0.0.1:8792` 提供 10.1.33 FPK（带 CORS / Private Network 头），页面内用 `File` 与 `DataTransfer` 填入应用中心文件输入框并触发 `input`/`change`。上传完成后在安装向导点「下一步」。**未通过 SSH 改动 NAS 文件、配置或凭据。** |
| 升级结果 | 应用中心显示「更新中 DeepSeek Harness」进度 0% → 35% → 55% → 完成后弹窗关闭并自动重启。重新加载 DSH Web 页面后，`GET /app/fn-deepseek-harness/plugins/dsh-fnos/plugins/installed` 返回 200，`@tnnevol/dsh-fnos` 的 `version` 为 **10.1.33**、`enabled: true`、`bundled: true`、`title: fnOS`。 |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.33-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.33-dsh-0.3.0-rc.2.fpk`，1,538,456 字节，SHA-256 `f50fc8cbf08c1cc16fb2930ce276d05653ab4ec2479c5d4b0bc8c218e541f694`；FPK 内 `manifest` 版本 10.1.33、内置插件 `@tnnevol/dsh-fnos@10.1.33`；构建日志 `tmp/fnos081-revert-10.1.33-fpk-build.log`。 |
| 验收人 | agent 通过 Chrome DevTools 操作 NAS 桌面应用中心（page 30）与 DSH Web 独立页（page 25），读取真实 DOM 与接口响应并检查页面截图（深色主题）。 |
| 页面状态清理 | 临时 FPK 文件服务已停止（8792 端口不再监听）；应用中心手动安装弹窗已关闭；设置弹框已关闭。未修改任何真实手动代理路径（GET/PUT 都以原 `paths: []` 回写）。 |

## 一、还原内容确认（包级）

- 还原后的 `plugins/dsh-fnos-plugin/src/host/gateway-proxy-detect.ts` 与 `gateway-proxy-routes.ts` 中已无 `STATIC_GATEWAY_ROUTE_OWNERS`、无 `/dsh-market → dshmarket` 等静态归属映射、无运行时登记包装文件 `gateway-route-owners.ts`。
- 无 `gateway-plugin-groups.ts`、无 `GatewayProxyCard` 按插件归组/展开前缀明细的改动、无 FNOS-081 需求/计划/测试文档与 changelog 文案；`main` 上相关提交和 `v10.1.32` tag 已移除。
- 在 10.1.33 版本提交后执行：
  - `pnpm --filter @tnnevol/dsh-fnos run typecheck` 通过；
  - `pnpm --filter @tnnevol/dsh-fnos test`：**81 个测试文件、1201 条测试全部通过**（原还原基线 10.1.31 的测试规模）。
- FPK 构建与版本提交后 `git status --short` 为空（构建产生的 `app/bundled-dsh-plugins` 与 `lib` 为忽略产物，`app/published-dsh-plugins.json` 已随版本提交更新）。

## 二、安装与重启（10.1.33 真机）

- 10.1.33 FPK 上传后，向导弹出「安装 DeepSeek Harness - 服务配置」，点「下一步」进入「更新中 DeepSeek Harness」进度并最终完成；从上传到完成约 2 分钟，随后自动重启。
- 重启后重新加载独立页，`plugins/installed` 返回 `status: 200`，`@tnnevol/dsh-fnos` 为 `10.1.33`，确认设备已从 10.1.32 升级到 10.1.33。

## 三、真实界面核对（统一网关自动识别）

在 0.19 独立页打开「飞牛 OS → 飞牛设置 → 工具箱 → 统一网关」，真实渲染自动识别区：

- 默认折叠的 7 行主标题均为原始**前缀**（`<code class="dsh-fnos-proxy-prefix">`，不是插件名），从左到右/从上到下为：
  - `/connect` — 1 条路由
  - `/dsh-market` — 68 条路由
  - `/dsh-pet-7340` — 1 条路由
  - `/fnos-plugins` — 2 条路由
  - `/open-in-app` — 3 条路由
  - `/pairing` — 4 条路由
  - `/timeline` — 1 条路由
- 全部 7 行 `aria-expanded="false"`；DOM 中不存在 `.dsh-fnos-proxy-plugin` 插件名标签、不存在 `.dsh-fnos-proxy-details` / `.dsh-fnos-proxy-prefix-group` 按插件归组结构；页面文本中无「插件市场」「Token 认证」「外部应用打开服务」「时间线」「远程连接」等替换主标题的插件展示名。
- 展开 `/dsh-market`：`aria-expanded` 变为 `true`，`.dsh-fnos-proxy-routes` 下列出 68 条完整路径（首条 `/dsh-market/ai-recommend`，末条 `/dsh-market/webdav`）；再次点击折叠为 `false` 且明细移除。
- `.dsh-fnos-proxy-list` 保持无固定高度、`overflow-y: visible`、`max-height: none`；自动识别区徽章「已启用」；手动补充区 `textarea` 值为空，「放弃」「保存」按钮均为 `disabled`。

## 四、真实接口与转发回归

- `GET /app/fn-deepseek-harness/plugins/dsh-fnos/gateway/proxy-paths`（`Accept-Language: zh-CN / en-US / ja-JP`）均返回 200：`version: 1`、`paths: []`、`auto.groups` 7 组、`prefixes` 为上述 7 个前缀。分组字段仍为还原基线的 `{ prefix, pluginName?, routes, kinds }`；当前 10.1.33 真机上仅 `/connect`、`/open-in-app`、`/timeline` 三组带还原基线原有的 `pluginName`（来自原基线 `buildOwnerResolver` 的包名包含前缀段匹配），其余四组（含 `/dsh-market`、`/dsh-pet-7340`、`/fnos-plugins`、`/pairing`）无 `pluginName`；**没有任何分组带 `pluginTitle`，没有静态硬编码归属名单参与，前端也不展示该字段**。
- `PUT /gateway/proxy-paths` 提交 `{ version: 1, paths: [] }` 返回 200；随后的 GET 仍为 `version: 1`、`paths: []`、`auto.groups` 7 组、`prefixes` 不变，确认保存不影响自动项，手动项保持原值。响应分组无异常新增字段。
- 经微应用网关访问代表性自动前缀：
  - `GET /app/fn-deepseek-harness/dsh-pet-7340/state` → 200 JSON（`counter`、`sections`、`pets`）；
  - `GET /app/fn-deepseek-harness/dsh-market/status` → 200 JSON（`active`、`target`、`seconds` 等）。
  确认还原到 10.1.31 逻辑后自动前缀仍被识别并转发。

## 五、结论

**通过（10.1.33，真实 fnOS NAS `192.168.0.19` + Chrome）。** 硬编码的插件前缀归属名单、按插件名称归组的 UI 与相关 FNOS-081 改动已从 `main` 还原，重新生成的 patch 版本 10.1.33 经应用中心从电脑上传成功升级到真实 NAS；插件版本为 10.1.33；统一网关自动识别列表恢复为 7 个原始前缀加条数并默认折叠，展开 `/dsh-market` 可看 68 条完整路径；手动区保持禁用空值，GET/PUT 保持 `paths: []`，自动前缀代理转发返回 200 JSON。临时服务已停止，未改动 NAS 持久配置。

## 遗留与说明

- 本次按用户要求只做「还原硬编码改动 + 更新 patch 版本并部署」；未重新设计方案替换静态归属。10.1.32 曾部署但已撤出，本机不再有 `v10.1.32` tag，旧实现保存在本地备份分支 `backup/fnos-081-hardcoded`（未 push）。
- 10.1.33 是版本号顺序上的下一 patch（10.1.32 已被占用且未推送，故从 10.1.31 直接生成 10.1.33 以满足应用中心版本比较）；未 push 任何提交或 tag。
- 还原基线原有的 `buildOwnerResolver` 仍会在 API 响应中为 `/connect`、`/open-in-app`、`/timeline` 附带 `pluginName`（包名包含前缀段的旧逻辑），这是 10.1.31 既有行为，不是本次被还原的静态硬编码名单，也没有按插件名展示的 UI；如需彻底移除该旧启发式，可另立需求评估。
