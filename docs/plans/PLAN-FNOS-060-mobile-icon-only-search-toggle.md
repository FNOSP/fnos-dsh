---
id: PLAN-FNOS-060
title: PLAN-FNOS-060 移动端「智能搜索」按钮只显示图标
description: 用宿主移动设备判定在消息框开关上做条件渲染：移动端不渲染「智能搜索」文案、按钮收成 28×28 图标态；桌面端与开关行为不变。
status: in-progress
owner: tnnevol
planDate: 2026-11-25
targetVersion: 8.3.18
lastVerified: 2026-11-25
---

# PLAN-FNOS-060 移动端「智能搜索」按钮只显示图标

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-060 |
| 计划日期 | 2026-11-25 |
| 对应需求 | [FNOS-060 移动端「智能搜索」按钮只显示图标](/requirements/FNOS-060-mobile-icon-only-search-toggle) |
| 计划状态 | 实施完成（包级 237 条用例、typecheck、构建与产物检查通过；DSH Web 运行时两种形态与切换已实测；DSH Desktop 走查待执行） |

## 计划目标

按 [FNOS-060](/requirements/FNOS-060-mobile-icon-only-search-toggle) 把消息框左下角的「智能搜索」开关在移动设备上收成图标态：不渲染可见文案，按钮几何收成 28×28，图标居中，配色与开关行为不变。

技术边界：只改控件自身的呈现推导、组件渲染与按钮几何样式；不动会话级状态读写、端点、乐观更新/回滚链路，也不动其它控件。

## 当前实现与目标设计

| 领域 | 当前实现 | 目标实现 | 迁移影响 |
| --- | --- | --- | --- |
| 控件形态 | 固定渲染地球图标 + 「智能搜索」文本节点 | 判为移动设备时不渲染文案，只留图标位 | 桌面端渲染结果与改动前一致 |
| 呈现推导 | 类名在 `className` 三元里内联拼接 | 抽到纯函数 `togglePresentation`，返回类名与文案可见性 | 单测有了真正的行为落点（不再是源码字符串断言） |
| 设备判定 | 无 | 取宿主 `@deepseek-ai/dsh-client-ui-primitives` 的 `isMobileDevice()` | 与官方控件同一口径；页面生命周期内缓存，无重复开销 |
| 几何 | 28px 高、`0 8px` 内距、宽度随文案 | 新增 `--iconOnly` 修饰类：`width: 28px`、`padding: 0`、图标居中 | 命中区仍是 28×28，行高不变 |
| 可访问名称 | `aria-label` 由纯函数按状态生成 | 不变 | 收起文案不影响名称 |

## 影响范围分析

| 范围 | 内容 |
| --- | --- |
| 插件源码 | `src/client/toggle-view.ts`、`src/client/smart-search-toggle.tsx`、`src/client/styles.scss` |
| 插件用例 | `tests/client/toggle-control.spec.ts`：类名断言改为纯函数断言，新增 FNOS-060 四条 |
| 产物 | `lib/client.js`（含 `isMobileDevice` 与 `--iconOnly` 分支）、`lib/style.css`（含图标态规则） |
| 用户文档 | `docs/plugins/dsh-failover-search.md` 补一条移动端形态说明 |
| 宿主契约 | 只用到 primitives 既有导出；不新增宿主依赖、不改 peer 范围 |
| 目标环境 | 手机浏览器 / fnOS App 内的 DSH Web；桌面端行为不变，无需迁移 |

## 架构与数据流

控件仍是 `conversation.input.left` 座位上的一个按钮，数据流未变：

1. 座位按会话注入 `sessionId`，组件经插件端点读取该会话的开关状态（失败保持默认开启）。
2. 点击先乐观更新，再用端点返回值校正，失败回滚。
3. 新增的只有**呈现层**：渲染时调用 `isMobileDevice()` 得到设备判定，与当前状态一起交给 `togglePresentation`，得到「类名 + 是否渲染文案」。

设备判定不参与状态存储，也不改变任何请求；它只决定 DOM 里有没有那段文案、按钮用哪套几何。

## 分阶段任务

| 任务 ID | 对应需求/验收 | 修改内容 | 前置条件 | 验证方式 |
| --- | --- | --- | --- | --- |
| PLAN-FNOS-060-T01 | FNOS-060-01 / AC-01 | 复核宿主移动设备判定契约与官方图标态基准 | `@deepseek-ai/dsh-client-ui-primitives` 0.2.2-rc.5 可读 | 读到公共导出 `isMobileDevice` 与实现注释；官方 chip 收起文案时保留 28px 与图标位 |
| PLAN-FNOS-060-T02 | FNOS-060-01 / AC-01 | 在 `toggle-view.ts` 抽出 `togglePresentation`（类名 + `showLabel`） | T01 | 纯函数单测覆盖两种设备与两种状态组合 |
| PLAN-FNOS-060-T03 | FNOS-060-01~03 / AC-01~03 | 组件改为条件渲染文案，类名取自纯函数，设备判定取宿主能力 | T02 | typecheck 通过；桌面端渲染路径与改动前等价 |
| PLAN-FNOS-060-T04 | FNOS-060-01 / AC-01 | `styles.scss` 增加 `--iconOnly` 几何（28×28、内距 0、图标居中），不覆盖高度与配色 | T03 | 样式断言 + 真实产物 `lib/style.css` 规则存在 |
| PLAN-FNOS-060-T05 | AC-01~03 | 用例：纯函数行为、设备判定来源、无媒体/容器查询翻转、几何规则 | T03、T04 | `vitest run` 全绿 |
| PLAN-FNOS-060-T06 | AC-03 | 用户文档补移动端形态与桌面端不受影响 | T04 | 文档构建与链接检查 |
| PLAN-FNOS-060-T07 | AC-01、AC-02 | 移动端运行时形态与几何：移动 UA 下确认只有图标、28×28、图标同心，点击切换成功 | 插件链接进本地 profile | Chrome MCP + DSH Web：量取几何、读 DOM 与计算样式、核对 `toggle-set` 端点（**已完成**） |
| PLAN-FNOS-060-T07-01 | AC-01 ~ AC-03 | DSH Web 桌面视口走查：文案仍在、两态切换正常、产物样式真进页面 | T07 同环境 | 桌面视口量取 `86×28`、点击两次核对两态；读 `sheet.cssRules`（**已完成**） |
| PLAN-FNOS-060-T08 | AC-01 ~ AC-03 | DSH Desktop 走查（插件兼容基线要求双客户端） | 开发态 Desktop（`fork-pj/deepseek-harness`）+ 同一 profile 基线 | 移动与桌面两种形态目视 + 切换（**待执行**） |

## 交互和行为设计

- **入口**：消息框左下角控件行，与「工作区内修改」「深度思考」同一行；位置不变。
- **移动端状态**：只有 14px 地球图标。开启（默认）时浅蓝底 + 蓝色图标，关闭时透明底 + 次级灰图标。按钮 28×28，与官方 `+` 控件同尺寸，图标居中。
- **桌面端状态**：地球图标 + 「智能搜索」文案，几何与配色与改动前一致。
- **点击**：命中区与之前相同（至少 28×28），点击仍切换该会话开关；写入期间禁用与 60% 透明度沿用。
- **键盘与读屏**：`tab` 可达，名称仍为「智能搜索：已开启，点击关闭」/「智能搜索：已关闭，点击开启」，`aria-pressed` 表达状态。
- **升级前后**：无配置、无持久化字段变化；桌面端用户看不到任何差异，移动端用户看到同一按钮变成图标。
- **破坏性操作**：不涉及。

## 数据、权限和错误处理

- 不新增持久化数据、不新增请求、不涉及凭据；开关状态仍只存宿主内存。
- 读取状态失败保持默认开启（既有行为）；写入失败回滚（既有行为）。
- 移动设备判定失败或识别不了 UA 时按桌面处理：显示文案，等于回退到旧形态，不阻塞使用，也不产生错误提示。

## 依赖、风险和决策

| 项 | 说明 | 处置 |
| --- | --- | --- |
| 依赖 | 宿主 primitives 的 `isMobileDevice` 公共导出（0.2.2-rc.5 已核实；插件 `engines.dsh` 基线即是 rc.5） | 不新增依赖、不加兼容垫片 |
| 决策：设备级 vs 视口级 | 采用设备级判定：桌面窄窗口保持文案，与官方控件的移动行为同口径；横竖屏切换不抖动 | 视口/容器规则列为明确不在本次范围 |
| 风险：极少数内嵌浏览器识别不出移动 UA | 仍显示文案（旧形态），功能可用 | 不阻塞；如需要另立需求用容器宽度兜底 |
| 风险：图标态信息量下降 | 新用户可能不认得地球图标代表什么 | 沿用官方地球图标与既有配色；名称与交互不变 |
| 回退 | 删除条件渲染分支与 `--iconOnly` 类即可，两处互不影响；不涉及数据回退 |

## 测试、打包、发布和回滚

- **包级**：`pnpm --filter @tnnevol/dsh-failover-search test`（22 文件 237 条）、`typecheck`。
- **构建**：`tsdown` 产物 `lib/client.js` 含设备判定与图标态分支，`lib/style.css` 含 `--iconOnly` 几何规则。
- **应用级**：插件不随 FPK 内置（[FNOS-049](/requirements/FNOS-049-unbundle-plugins)），从插件市场 / npm 安装，无需 FPK 重建。
- **目标环境**：移动端真机或移动视口目视 + 点击一次；桌面端确认文案仍在。
- **文档**：VitePress 构建与内部链接检查。
- **回滚**：回退到上一版插件即可；无数据迁移，回滚不影响开关语义。

## 参考资料

| 资料 | 用途 |
| --- | --- |
| `@deepseek-ai/dsh-client-ui-primitives` 0.2.2-rc.5（`focus.ts` / 公共导出） | 移动设备判定口径 |
| `@deepseek-ai/dsh-client-ui-permission-presets` 0.2.2-rc.5（`PermissionSelect.module.css`） | 官方窄容器图标态的视觉基准 |
| [FNOS-012](/requirements/FNOS-012-codebuddy-model-speed-and-client-version) | 药丸按钮形态与可访问名称的既有约定 |

## 完成状态

| 阶段 | 状态 |
| --- | --- |
| T01–T06 | 已完成 |
| T07、T07-01（DSH Web 运行时，两形态） | 已完成 |
| T08（DSH Desktop 走查） | 待执行 |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-11-25 | 建立计划并实施：纯函数呈现推导 + 条件渲染文案 + `--iconOnly` 几何；用例、文档与产物验证完成 |
| 2026-11-26 | 回填 DSH Web 运行结论：移动 UA 下 28×28 仅图标、点击写端点成功、桌面视口 86×28 带文案；新增 T08 覆盖 DSH Desktop 走查 |