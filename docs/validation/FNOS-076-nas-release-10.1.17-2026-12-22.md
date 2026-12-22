---
feature: FNOS-076
acceptance: 主题缓存回摆重发修复（10.1.17 真机复验；挂靠进行中的 FNOS-076，原 FNOS-015 已完成不回改）
environment: fnOS NAS
fnosVersion: 1.1.3100+
appVersion: 10.1.17
pluginVersion: 10.1.17
verifiedAt: 2026-12-22
status: passed
---

# FNOS-076 Release 10.1.17 主题缓存回摆重发修复与真机复验（2026-12-22）

| 项目 | 内容 |
| --- | --- |
| 设备架构 | x86_64 |
| 设备入口 | 内网 NAS 桌面网页 `http://192.168.0.19:5666/`（同机入口 `http://192.168.124.181:5666/`，已登录 Chrome 会话） |
| 应用 | `fn-deepseek-harness`，从 **10.1.13** 经应用中心「手动安装 → 从电脑上传」升级到 **10.1.17**（DSH 0.3.0-rc.2 / `@tnnevol/dsh-fnos` 10.1.17） |
| 产物 | `apps/fn-deepseek-harness/dist/fn-deepseek-harness-x86-v10.1.17-dsh-0.3.0-rc.2/fn-deepseek-harness-x86-v10.1.17-dsh-0.3.0-rc.2.fpk`（1,466,908 字节，SHA-256 `6ae8f7108abeb940c1dac329365109cdc1526a68571f6fc6b16605088c4ec943`，含内置 `@tnnevol/dsh-fnos` 10.1.17 归档） |

## 现象与定位（升级前 10.1.13）

排查用户日志截图中 `POST /api/cotTranslation/limits`、`/api/models/catalog`、`/api/settings/describe`、`/api/credentials/describe` 高频出现的问题。Chrome Performance ResourceTiming 与 Network 实测：

- 新开活跃页 reload 后约 36 秒内出现 **15 次** `POST /api/settings/mutate`（起始时间 899 / 3973 / 6804 / 9188 / 11744 / 14313 / 16740 / 19157 / 21579 / 24099 / 26497 / 28921 / 31354 / 33831 / 36165 ms），约每 2.3–2.6 秒一次，累计约 314 秒时：`models/catalog` 60、`cotTranslation/limits` 58、`settings/describe` 45、`credentials/describe` 30、`settings/mutate` 15，其余接口均只有首屏 1–3 次。
- 请求体反复是同一操作：`settings/mutate`，`ns: "dsh-fnos"`，`ops: [{ op: "unset", path: ["systemTheme"] }]`，响应 200、`ok: true` 且 `revision` 递增；但紧接的 `settings/describe` 中 `dsh-fnos.value.systemTheme` 在 `"light"` 与缺失之间回摆，`ui-theme.value.preference = "system"`。
- 同一浏览器中旧的后台标签页 6 秒内 API 增量为 0，说明循环由当前活跃页的插件客户端驱动；`[proxy] POST … → 200` 只是网关对浏览器发出请求的记录，不是代理重试，也不是定时器主动调用。
- 放大链路：`theme-persistence.sync()` 重发 `unset` → 宿主接受后发出 `settings/document-updated` → `ui-model-selection` 重拉 `models/catalog`、`experimental/client-ui-cot-translation` 重拉 `cotTranslation/limits`、`ui-settings` 的 mirror 重拉 `settings/describe`、`ui-settings-models` 重拉 `credentials/describe`。

### 根因

`plugins/dsh-fnos-plugin/src/client/services/theme-persistence.ts` 原先以「宿主 revision 已越过写入点（`isSettled`）」或「快照值已等于目标」来解除同一操作的抑制。真机上 unset 被接受且每轮 revision 都增长，但读回的值会回摆成 `light`，于是每次通知刷新都重新满足写入条件，同一个 `unset systemTheme` 永不收敛。既有 `theme-persistence.spec.ts` 只模拟了「请求解决但快照未更新」且值不变的场景，未覆盖「revision 增长 + 值回摆」。

## 10.1.17 修复

- 提交 `32daa2ed fix(fnos): 主题缓存按会话目标抑制回摆重发`，发布提交 `fc3a17d7 chore: release v10.1.17`。
- `theme-persistence.ts` 改为按**本会话已发出的目标值**抑制：目标值为 `light` / `dark` / `undefined`（清缓存），同一目标值只写一次；不再依据 revision 增长或快照回摆解除抑制。快照已等于目标时不写，但也不清除已发出的标记。只有目标真实变化（用户切主题、fnOS 主题变化）才允许新写入。
- 保留在途写入抑制与单字段降级（拒绝、同步抛出、传输失败均标记不可写并停止重试）；在途期间若目标变化，结算后按最新输入补写一次，不丢失真实变化。抑制状态不持久化，页面刷新后重新允许尝试一次。
- `theme-persistence.spec.ts` 新增回归：宿主推进 revision 但 `systemTheme` 在缺失与 `light` 间回摆 10 轮，`unset` 仍只调用 1 次；补充目标真实变化可写与在途期间目标变化结算后补写的断言。
- 未改动网关代理、上游任何设置/模型/翻译模块的行为。

## 本地验证

| 范围 | 命令 | 结果 |
| --- | --- | --- |
| 插件单测 | `pnpm --filter @tnnevol/dsh-fnos test` | **74 文件 / 1115 条全部通过** |
| 类型检查 | `pnpm --filter @tnnevol/dsh-fnos exec tsc -p tsconfig.json --noEmit` | 通过 |
| Lint | `pnpm exec eslint plugins/dsh-fnos-plugin/src/client/services/theme-persistence.ts plugins/dsh-fnos-plugin/tests/client/theme-persistence.spec.ts` | 通过 |
| 插件构建 | `pnpm --filter @tnnevol/dsh-fnos build` | 通过；`lib/client.js` 5.05 MB、`lib/style.css` 313.78 kB |
| FPK 构建 | `pnpm run build -- --fpk --app fn-deepseek-harness --bundle-dsh-plugins --platform x86` | 通过；产出 10.1.17 x86 FPK 及 `tnnevol-dsh-fnos-10.1.17.tgz`；归档内 `lib/client.js` 已不含旧 `requestedRevision` 实现 |
| 空白检查 | `git diff --check` | 通过 |

## 真实 NAS 升级

1. 在 `http://192.168.0.19:5666/` 应用中心打开「手动安装」，保持预填存储空间 2 与 npm 官方源，经 Chrome DevTools MCP 向页面注入 10.1.17 FPK，界面进入「安装 DeepSeek Harness - 服务配置」向导后点「下一步」。
2. 界面依次显示「更新中 DeepSeek Harness 25% → 55%」并结束；`fnos-cli app status fn-deepseek-harness` 由 `upgrading` 经 `starting` 变为 **`version: 10.1.17`、`status: running`**。
3. `fnos-cli logger list` 顶部新增「应用 DeepSeek Harness 更新成功」「应用 DeepSeek Harness 启用成功」。

## 升级后复验（10.1.17）

- 新开独立活跃标签页 `http://192.168.0.19:5666/app/fn-deepseek-harness/`，加载后约 36 秒的首屏统计：`settings/mutate` **0 次**；`models/catalog` 4、`cotTranslation/limits` 3、`settings/describe` 2、`credentials/describe` 3，均为首屏/初始化量级；`dsh-market/update-notifications` 2（每 30 秒一次的低频设计轮询）。
- 清空 ResourceTiming 后继续观察约 **33 秒**：API 请求增量为 **0**；仅 `GET /dsh-market/update-notifications` 1 次。未再出现周期性的 `unset systemTheme` 与整组设置/模型/翻译/凭据重读。
- 页面内同源 `POST /api/settings/describe` 核对：`ui-theme.value.preference = "system"`、`user.preference = "system"`；`dsh-fnos.value` 仅 `{ gatewayProxyPaths: [], authorizedDirectories: [...] }`，不含 `systemTheme`，`revision: 1`；整个观察窗口内 `settings/mutate` 未再发出。
- 运行时主题：`document.documentElement.dataset.dsThemeSource = "system"`，`body` 带 `data-ds-dark-theme`，`document.documentElement.style.colorScheme = "dark"`；页面 boot 脚本的缓存偏好为 `"system"`。原有飞牛设置入口「飞牛 OS」可见，进入「飞牛设置」弹框五个页签正常显示，授权目录列表可读。
- 观察结束后关闭测试页与临时上传副本，未改动 NAS 上的业务配置。

## 遗留与说明

- 宿主为什么会在 `unset systemTheme` 后周期性把 `systemTheme` 重新投影为 `light`，本次未定位到上游设置层源码，也未修改上游；本次修复只保证客户端不再对同一目标重复写入，因此循环被切断。若后续上游修复该回摆，本抑制逻辑仍保持同一目标只写一次，不影响主题跟随。
- 主题跟随的真实变化（切换 DSH 偏好、fnOS 主题变更）由新增单测覆盖，未在真机上逐一实测；本次仅复验稳态请求量与当前主题呈现。
- 仅验证 x86 NAS 与内置 fnOS 插件；其他平台/客户端未测。

## 结论

10.1.17 已在真实 x86 fnOS NAS 上经应用中心从 10.1.13 升级成功并运行；活跃页稳态 33 秒内 `settings/mutate` 归零，其余高频接口回落至首屏/轮询量级，主题运行时状态正常。修复有效，待用户确认。
