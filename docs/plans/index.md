---
title: 详细计划
description: fnOS DSH 当前实施计划及需求到计划的追踪入口。
---

# 详细计划

这里记录已经进入当前实施阶段的技术计划。计划文档负责说明如何实现、影响哪些模块、如何迁移、如何验证和如何回滚；计划规范统一维护在[开发指南 → 章程规范 → 计划文档规范](/charter/plans-spec)。

## 计划与需求的关系

```mermaid
flowchart TD
  feature["需求功能"]
  decision{"是否进入当前实施？"}
  requirement["保留在需求文档"]
  plan["写入当前计划：技术分析、影响范围、任务和验证"]
  validation["目标环境验收"]
  status["回写需求状态"]

  feature --> decision
  decision -->|否| requirement
  decision -->|是| plan
  plan --> validation --> status
```

规则摘要：

- 一篇计划对应一篇需求，编号使用 `PLAN-FNOS-###`，并链接到对应 `FNOS-###`。
- 计划只展开已经进入当前实施阶段的功能。
- 每个任务必须关联需求功能和验收条件。
- 计划需要分析当前实现、目标实现、影响范围、迁移方式、风险、验证和回滚。
- 计划状态只表示实施进度，功能是否完成以需求文档中的目标环境验收为准。
- 已完成计划作为历史记录，不回改正文；后续变更写入当前开发中的计划。

完整规则见：[计划文档规范](/charter/plans-spec) 和 [SDD 维护规范](/charter/sdd-workflow)。

## 当前计划文档

| 编号 | 计划文档 | 状态 |
| --- | --- | --- |
| PLAN-FNOS-001 | [DSH 飞牛 NAS 适配](/plans/PLAN-FNOS-001-dsh-fnos-adaptation) | 已完成 |
| PLAN-FNOS-002 | [DSH 应用与插件优化](/plans/PLAN-FNOS-002-dsh-app-plugin-optimization) | 已完成 |
| PLAN-FNOS-003 | [FPK 应用运行设置统一](/plans/PLAN-FNOS-003-fpk-runtime-settings) | 已完成 |
| PLAN-FNOS-004 | [DSH 0.1.5-rc.2 适配与 FPK 运行修复](/plans/PLAN-FNOS-004-dsh-015-rc2-adaptation) | 已完成 |
| PLAN-FNOS-005 | [CodeBuddy 成长任务与本地 DSH](/plans/PLAN-FNOS-005-codebuddy-and-local-dsh) | 已完成 |
| PLAN-FNOS-006 | [安装脚本与安装流程优化](/plans/PLAN-FNOS-006-installation-script-optimization) | 规划中 |
| PLAN-FNOS-007 | [DSH 0.1.7-rc.2 适配与插件错误修复](/plans/PLAN-FNOS-007-dsh-017-rc2-adaptation) | 已完成 |
| PLAN-FNOS-008 | [插件配置统一迁入插件管理页](/plans/PLAN-FNOS-008-plugin-config-in-plugin-manager) | 已完成 |
| PLAN-FNOS-009 | [DSH 0.2.0-rc.2 插件适配](/plans/PLAN-FNOS-009-dsh-020-rc2-adaptation) | 规划中（含授权目录持久化阶段五） |
| PLAN-FNOS-010 | [三方搜索接入与官方兜底](/plans/PLAN-FNOS-010-thirdparty-web-search-failover) | 已完成（T01–T16 全部完成：三方搜索与故障转移、官方兜底、配置管理、用量展示与探测、抓取兜底、会话级开关；端到端验收通过） |
| PLAN-FNOS-011 | [凭据文件权限异常的可诊断性](/plans/PLAN-FNOS-011-credential-permission-diagnostics) | 已完成（随 0.2.0-rc.2.6 发布） |
| PLAN-FNOS-012 | [CodeBuddy 模型倍速展示与客户端版本更新](/plans/PLAN-FNOS-012-codebuddy-model-speed-and-client-version) | 已完成（随 0.2.0-rc.2.6 发布） |
| PLAN-FNOS-013 | [Midscene 浏览器自动化桥接插件](/plans/PLAN-FNOS-013-midscene-browser-automation-bridge) | 已完成（随 0.2.0-rc.2.6 发布） |
| PLAN-FNOS-014 | [DSH 0.2.1-rc.2 插件适配与新能力支持](/plans/PLAN-FNOS-014-dsh-021-rc2-adaptation) | 已完成 |
| PLAN-FNOS-015 | [主题缓存写入死循环修复](/plans/PLAN-FNOS-015-theme-cache-write-loop) | 阶段一完成；目标环境验收待执行 |
| PLAN-FNOS-016 | [插件市场索引与插件元数据](/plans/PLAN-FNOS-016-plugin-market-index) | 已完成 |
| PLAN-FNOS-017 | [fnOS 插件路由 403 误拒修复](/plans/PLAN-FNOS-017-fnos-route-403) | 阶段一完成；真机验收待执行 |
| PLAN-FNOS-018 | [Midscene 桥接使用说明准确性修正](/plans/PLAN-FNOS-018-midscene-skill-accuracy) | 已完成（单阶段 4 个任务） |
| PLAN-FNOS-019 | [FPK 版本方案固定前缀与插件基线小尾巴](/plans/PLAN-FNOS-019-fpk-version-scheme) | 已完成（三阶段全部完成） |
| PLAN-FNOS-020 | [CodeBuddy 瞬时 400 终止整轮修复](/plans/PLAN-FNOS-020-codebuddy-transient-400) | 已完成（两个阶段均完成，双客户端已验） |
| PLAN-FNOS-021 | [Midscene 库能力对齐与接入简化](/plans/PLAN-FNOS-021-midscene-library-integration) | 已完成（四阶段实施任务完成，2026-10-23 整体验收通过） |
| PLAN-FNOS-024 | [CodeBuddy 403 纳入账号切换](/plans/PLAN-FNOS-024-codebuddy-403-failover) | 已完成（阶段一完成；阶段二以适配器级集成验证执行） |
| PLAN-FNOS-023 | [CodeBuddy 受限账号触发自动切换](/plans/PLAN-FNOS-023-codebuddy-restricted-account-failover) | 已完成（阶段一完成；阶段二 Web 已验、Desktop 待补） |
| PLAN-FNOS-022 | [CodeBuddy 模型调用被内容审核拦截修复](/plans/PLAN-FNOS-022-codebuddy-content-block-fix) | 已完成（两阶段 10 个任务，双客户端已验） |
| PLAN-FNOS-025 | [CodeBuddy 插件下架](/plans/PLAN-FNOS-025-codebuddy-plugin-delisting) | 已完成（三阶段全部完成；真实 NAS 验收不在本轮范围） |
| PLAN-FNOS-026 | [OpenCode Zen 与 OpenCode Go 模型接入及套餐用量](/plans/PLAN-FNOS-026-dsh-opencode-plugin) | 已完成（插件已发布到 npm，任务全部完成并通过验收） |
| PLAN-FNOS-027 | [ZCode Start Plan 模型接入与账号额度](/plans/PLAN-FNOS-027-dsh-zcode-plugin) | 已完成（自研 HTTP 通道在 DSH Web 与 DSH Desktop 均验证通过；发布相关任务按插件未发布单列） |
| PLAN-FNOS-028 | [项目与插件版本统一 5.10.0 及发布链路 dsh 基线标注](/plans/PLAN-FNOS-028-unified-project-version-bumpp) | 已完成（四阶段收尾；测试证据见 /tests/FNOS-028-unified-project-version-bumpp） |
| PLAN-FNOS-029 | [DSH 0.2.1-rc.3 插件适配与基线迁移](/plans/PLAN-FNOS-029-dsh-021-rc3-adaptation) | 规划中（四阶段：基线改写 → 包级验证 → 双客户端回归 → 文档与版本） |
| PLAN-FNOS-030 | [飞牛 iOS App 打开 DSH 空白修复](/plans/PLAN-FNOS-030-app-shell-blank-page) | 已完成（四阶段；132 条包级测试全绿；v6.0.1 真机装成并验证网关会话行为） |
| PLAN-FNOS-031 | [升级迁移 cwd 提示词变量引用](/plans/PLAN-FNOS-031-cwd-prompt-variable-migration) | 已完成（四阶段：迁移实现 → 包级验证 → 真机验收 → 文档与版本） |
| PLAN-FNOS-032 | [OpenCode 辅助调用补齐会话头](/plans/PLAN-FNOS-032-opencode-aux-session-header) | 实施中（四阶段：兜底实现 → 包级验证 → 真实会话验证 → 文档与版本） |
| PLAN-FNOS-033 | [用量胶囊按当前选择即时显隐](/plans/PLAN-FNOS-033-usage-capsule-selection) | 已完成（三阶段；包级 opencode 208 条 / zcode 169 条全绿） |
| PLAN-FNOS-034 | [fnOS 授权目录选择器改为输入卡片宽浮层](/plans/PLAN-FNOS-034-fnos-input-dock-picker) | 已完成（四阶段全部完成；真实 NAS 验收 2026-10-30 通过） |
| PLAN-FNOS-035 | [fnOS iframe 内拦截浏览器快捷键](/plans/PLAN-FNOS-035-browser-shortcut-interception) | 已完成（四阶段全部完成；真实 NAS 验收 2026-10-30 通过） |
| PLAN-FNOS-036 | [DSH 0.2.1-rc.5 插件适配与基线迁移](/plans/PLAN-FNOS-036-dsh-021-rc5-adaptation) | 实施中（四阶段：基线改写 → 包级验证 → 双客户端回归 → 文档与版本） |
| PLAN-FNOS-037 | [本地构建 FPK 改名定位到错误产物](/plans/PLAN-FNOS-037-local-fpk-rename-source) | 已完成（四阶段：实现改造 → 回归防护 → 构建验证 → 文档与版本） |
| PLAN-FNOS-038 | [工作区快捷入口目录名气泡只在省略时出现](/plans/PLAN-FNOS-038-workspace-shortcut-tooltip) | 实施完成（五阶段：替换实现 → 去 title → 守卫用例 → 包级验证 → 真机验收待执行） |
| PLAN-FNOS-039 | [新建条目弹框对齐 fnOS 文件管理样式](/plans/PLAN-FNOS-039-create-dialog-style) | 实施完成（七阶段：调研 → 组件 → 样式 → 文案 → 守卫 → 包级验证 → 真机验收待执行） |
| PLAN-FNOS-040 | [面板右键打开与重命名、状态保持与入口文案](/plans/PLAN-FNOS-040-picker-entry-actions) | 实施完成（九阶段：契约 → 宿主 → 客户端 → 打开分流 → 菜单与弹框 → 状态保持 → 文案 → 包级验证 → 真机验收待执行） |
| PLAN-FNOS-041 | [内置 Skill 由 trim-cli 换成 fnos-cli](/plans/PLAN-FNOS-041-fnos-cli-skill) | 实施完成（七阶段：随包内置 → 帮助器 → 安装回调 → 用例 → 产物冒烟 → 文档 → 真机验收待执行） |
| PLAN-FNOS-042 | [Session 日志菜单对齐官方默认结构](/plans/PLAN-FNOS-042-session-log-menu) | 实施完成（六阶段：调研 → 菜单改造 → 文案 → 守卫用例 → 包级验证 → 真机验收待执行） |
| PLAN-FNOS-043 | [可信访问地址的校验与错误透出](/plans/PLAN-FNOS-043-trusted-hosts-validation) | 实施完成（七阶段：校验器 → 子命令 → 向导正则 → 安装拦截 → 启动日志 → 用例 → 真机验收待执行） |
| PLAN-FNOS-044 | [FPK 平台产物选择与双包发布](/plans/PLAN-FNOS-044-fpk-platform-selection) | 实施完成（七阶段：核心实现 → 交互与参数 → 构建与等价性验证 → CI 双包 → 用例与变异验证 → 文档与索引 → 产物目录 dist 化；ARM 真机验收无设备） |
| PLAN-FNOS-045 | [应用与插件多语言支持](/plans/PLAN-FNOS-045-app-plugin-i18n) | 实施中（四阶段：应用包本地化 → 插件语言包 → 语言同步 → 文档与验证） |
| PLAN-FNOS-046 | [DSH 0.2.2-rc.1 插件适配与基线升级](/plans/PLAN-FNOS-046-dsh-022-rc1-adaptation) | 待完成（五阶段 22 个任务全部完成：前置取证与契约比对 → 锚定改写 → 契约适配 → 验证 → 文档与版本；仅剩 FNOS-046 需求侧的用户确认收口） |
| PLAN-FNOS-047 | [OpenCode 套餐归属过滤与额度排序](/plans/PLAN-FNOS-047-opencode-plan-entitlement) | 待完成（T1–T7 全部落地；执行期间两次口径变更已回写需求与计划：未知套餐按 Go 处理、新上架免费模型按不限量置顶；43 条用例全绿，待用户确认收口） |
| PLAN-FNOS-048 | [OpenCode 登录授权页自动打开](/plans/PLAN-FNOS-048-opencode-auto-authorize) | 待完成（T1–T6 全部落地：开窗编排 → 剪贴板 → 账号卡接线 → 复制兜底 → 九语言文案 → 测试与文档；仅剩双客户端界面目视与用户确认） |
| PLAN-FNOS-049 | [把 Codex Auth 与 Failover Search 移出 FPK 内置清单](/plans/PLAN-FNOS-049-unbundle-plugins) | 待完成（T1–T5 全部落地：清单与白名单收敛 → 基线测试跟随 → 文档同步 → 用例登记；仅剩真机升级验证与用户确认） |
| PLAN-FNOS-050 | [fnOS 插件「依赖修复」](/plans/PLAN-FNOS-050-dependency-repair) | 待完成（T1–T8 全部落地：契约 → 宿主诊断与修复 → 路由 → 客户端 → 卡片与 tip → 九语言 → 用例 → Manifest 文案；仅剩真机写操作验收与用户确认） |
| PLAN-FNOS-051 | [模型思考能力与上下文对齐真实接口](/plans/PLAN-FNOS-051-opencode-capability-alignment) | 待完成（T1–T7 全部落地：账号清单解析 → 回落链调整 → toggle 语义 → 命名统一 → 测试；仅剩界面目视与用户确认） |

| PLAN-FNOS-053 | [拦截官方账号登录，改为粘贴回调地址完成授权](/plans/PLAN-FNOS-053-account-login-callback-relay) | 待验收（功能已落地并真机验证三段链路；换码闭环待真实账号） |

| PLAN-FNOS-054 | [侧栏底部飞牛 OS 入口与独立浏览器页面能力对齐](/plans/PLAN-FNOS-054-fnos-footer-entry-standalone) | 部分通过（入口与下拉菜单已本地实测；独立浏览器回显待真机补验） |

| PLAN-FNOS-055 | [安装向导移除失效的 npm 镜像源](/plans/PLAN-FNOS-055-invalid-npm-mirror-removal) | 实施完成（T01–T04-01 完成，包级全绿；真实 NAS 安装/升级与版本提交待执行） |
| PLAN-FNOS-056 | [DSH 0.2.2-rc.4 插件适配与基线升级](/plans/PLAN-FNOS-056-dsh-022-rc4-adaptation) | 实施中（六阶段 18 个任务：前置取证 → 四处承载同步 → 插件锚定 → 守卫与验证 → 文案与发版 → 双客户端与真机验收；T01–T04 已完成，含头部遮蔽失效的契约修正） |

| PLAN-FNOS-057 | [DSH 0.2.2-rc.5 基线升级](/plans/PLAN-FNOS-057-dsh-022-rc5-adaptation) | 实施中（六阶段 18 个任务：承载处改写 → 插件锚定 → 安装期补丁与文案 → 本地验证 → 真机验收 → 发版回填；T07 已完成，rc.5 产物上三锚点各命中一次） |

| PLAN-FNOS-058 | [运行日志持久化与导出](/plans/PLAN-FNOS-058-runtime-log-persistence) | 规划中（八阶段 16 个任务：契约常量 → 落盘与回填 → 敏感信息遮蔽 → 状态模型与查询 → 导出与清空路由 → 日志页与九语言文案 → 用例与文档 → 真机验收与回填） |

| PLAN-FNOS-059 | [功能执行日志汇入总日志与右下角浮层](/plans/PLAN-FNOS-059-feature-log-feedback-panel) | 规划中（八阶段 15 个任务：契约 → 任务通道与文件拆分 → 三条执行链接入 → 浮层/拖动/状态机/吸附入口 → 内联区改造 → 九语言文案 → 用例与文档 → 真机验收与回填；以 FNOS-058 的 T01～T04 为前置，串行实施） |

| PLAN-FNOS-060 | [移动端「智能搜索」按钮只显示图标](/plans/PLAN-FNOS-060-mobile-icon-only-search-toggle) | 实施完成（T01–T06 交付源码/用例/文档/产物；T07、T07-01 已完成 DSH Web 两形态与切换实测；仅剩 T08 DSH Desktop 走查） |
| PLAN-FNOS-061 | [平台账号备注名示例跟随序号](/plans/PLAN-FNOS-061-account-label-placeholder-index) | 实施完成（T01–T05：语言包模板化 → 纯函数渲染 → 新增行/编辑行接线 → 用例与 DSH Web 实测；DSH Desktop 走查待执行） |
| PLAN-FNOS-062 | [OpenCode 模型目录精简提示与刷新入口](/plans/PLAN-FNOS-062-opencode-catalog-actions-cleanup) | 实施完成（T01–T08：移除目录解析告警与套餐口径提示、刷新图标化；DSH Web 实测通过；随 8.3.29 收口；仅剩 DSH Desktop 走查） |
| PLAN-FNOS-063 | [OpenCode Go 模型目录改用官方 limits 口径](/plans/PLAN-FNOS-063-opencode-go-limits-catalog) | 实施完成（T01–T08 交付源码/用例/产物/DSH Web；随 8.3.30 收口；仅剩 DSH Desktop 走查） |

| PLAN-FNOS-065 | [插件路由同源判定误拒修复](/plans/PLAN-FNOS-065-plugin-route-origin-trust) | 实施完成（T1–T3：三插件判定改为只比网关改写后的 host、补回归用例并改正 ZCode 固化期望；包级 384 / 171 / 139 条与 typecheck、lint、构建通过；本地实例网关形态退出登录 200；T4 真实 fnOS 远程域名验证待执行） |
| PLAN-FNOS-066 | [DSH 0.3.0-rc.1 基线升级](/plans/PLAN-FNOS-066-dsh-030-rc1-adaptation) | 实施完成（T01–T20 完成；T17 DSH Web Chrome 真实交互通过并修复 failover 路由 400；T21 真实 NAS 与 DSH Desktop 等待用户通知） |
| PLAN-FNOS-067 | [DSH 0.3.0-rc.2 基线升级](/plans/PLAN-FNOS-067-dsh-030-rc2-adaptation) | 已完成（2026-12-15 提出人验收通过；T01–T12 全部完成：真实 NAS 升级 9.0.7 与 fnOS 插件测试通过，T11 文档与版本收尾，T12 推送 main 与 v10.0.1） |
| PLAN-FNOS-068 | [插件发布 latest 与 next 同指最新版本](/plans/PLAN-FNOS-068-publish-latest-next-same-version) | 已完成（2026-12-15 提出人验收通过；T01–T05 全部完成；七个插件已发布 10.0.1，latest 与 next 同指 10.0.1） |
| PLAN-FNOS-069 | [DSH Web 运行参数统一管理](/plans/PLAN-FNOS-069-dsh-web-runtime-settings) | 已完成（T01–T06 全部完成；网关 221 条、插件 984 条、CLI 168 条通过；真实 NAS 10.0.1 → 10.1.2 验收通过，版本 10.1.2） |
| PLAN-FNOS-070 | [DSH Web 参数菜单反馈迭代](/plans/PLAN-FNOS-070-dsh-web-settings-feedback) | 实施中（T01 信任统一、T02 配置模型、T03 HTTPS 上游、T04 保留与多网段、T05 界面、T06 通道显示、T07 检查、T08 真机验收） |
| PLAN-FNOS-071 | [修改监听地址/端口后官方账号登录回调仍可用](/plans/PLAN-FNOS-071-account-login-relay-non-loopback) | 已完成（包级 + 真实 NAS 10.1.6 验证；完整真实账号授权闭环待用户确认） |
| PLAN-FNOS-072 | [授权目录选择组件与 Web 参数交互优化](/plans/PLAN-FNOS-072-web-params-and-authorized-picker) | 已完成（10.1.7 与 10.1.8 包级与真实 NAS 验证；遗留补验项见验收记录） |
| PLAN-FNOS-073 | [统一 fnOS 运行环境判定](/plans/PLAN-FNOS-073-unified-fnos-environment) | 实施中（统一分类、异步快照与组件接入已完成；包级 typecheck 与 1038 条测试、全仓 check --all、10.1.9 版本与含插件的 x86 FPK 已通过；真实 NAS 验收待执行） |
| PLAN-FNOS-074 | [运行页接口拆分与日志、实时信息 SSE 化](/plans/PLAN-FNOS-074-runtime-sse-split) | 实施完成待部署（运行信息/指标/进程/日志接口拆分与 SSE、专业库替换、网关反代 SSE 加固与包级测试；10.1.10；真机验收等用户统一部署） |
| PLAN-FNOS-075 | [全 Web 环境拦截飞牛设置快捷键](/plans/PLAN-FNOS-075-fnos-settings-shortcut-all-environments) | 实施完成待部署（移除网关放行；Linux Web 用官方固定操作兜底；包级与本地浏览器检查通过；10.1.11；真实设备验收等用户统一部署） |
| PLAN-FNOS-076 | [全 Web 刷新重启、授权与 Web 参数全环境可见](/plans/PLAN-FNOS-076-fnos-settings-all-web-and-web-actions) | 真机复核修复中（T01–T08：全 Web 刷新/重启与自定义菜单、宿主 Web 参数代理与只读快照、授权按钮网关限定与 openURL 授权、移除 @tnnevol/* 清理、移动端气泡/选择器与 TLS 细节；10.1.18 统一选择器命名/禁用样式与非网关右键并复验；10.1.19 去掉 keep、`tlsSource` 记忆与恢复、已有材料复用/成对替换、`tlsManaged` 快照与完整托管语义路径展示；插件 1124 条/网关 260 条、x86 FPK 与真实 NAS 升级复验通过）；10.1.20 非网关直连保存改为宿主先 202 再由网关后台保存并记录结果、页面轮询，保留同步保存与 422 回滚；插件 1133 条/网关 269 条与真实进程回归通过；10.1.21 去掉「菜单配置」来源文案、对外访问地址不自动补尾斜杠；10.1.22 共享包新增 `DshTextArea`，可信访问地址多行输入并按行拼英文逗号提交，保存前检查对外访问地址域名与端口覆盖并在缺失时弹框辅助补充，包级单测/类型检查/构建通过，真机待复验；10.1.31 移除 Web 参数卡片顶部静态保存说明与旧样式、九语言删除 `webConfigIntro`，保存/重启/TLS 读取失败继续 Toast；补静态契约断言，包级检查通过，按用户要求暂不部署，真机待通知后验收；11.0.5 追加 T13/T14：授权目录刷新全环境显示与降级提示移除、会话改动摘要跨重启缓存（插件 84 文件 1223 条、typecheck、本地非网关 DSH Web 与真实 NAS 11.0.5 插件安装启用验证通过；11.0.7 日志开关小号修复真机实测 26×16、页脚/工具条 24） |
| PLAN-FNOS-077 | [飞牛设置菜单更名与高级设置新增出向反向代理](/plans/PLAN-FNOS-077-fnos-settings-toolbox-rename-outbound-proxy) | 已完成（T01–T07：10.1.26 真机验证「代理」卡片、保存即自动重启；0.19 独立页/iframe/移动视口/直连 33771 与测试代理 `http://192.168.0.15:7897` 对照验证；tag 仅本地未推送） |
| PLAN-FNOS-078 | [运行日志代理请求前缀清理](/plans/PLAN-FNOS-078-runtime-log-request-prefix) | 已完成（T01–T05：去掉 `[proxy]` 前缀、独立短来源与面板归一、兼容旧日志；dsh-pet `/state` 排查为插件长轮询；10.1.28 真实 NAS 日志页 Chrome 复核通过） |
| PLAN-FNOS-079 | [设置菜单统一加载骨架与空态互斥](/plans/PLAN-FNOS-079-settings-menu-loading-states) | 已完成（T01–T06：10.1.28 真实 NAS 首验发现 BUG-05～08，10.1.29 修复并提交 `fed29eb5`/`e3934d0e`，10.1.30 真机 Chrome 复验四项修复通过、真实运行信息/日志/导出目录树正常，未重复全部菜单注入项；验收记录见 `docs/validation/FNOS-080-nas-release-10.1.30-2026-12-23.md`） |
| PLAN-FNOS-080 | [运行日志自动刷新开关](/plans/PLAN-FNOS-080-runtime-log-auto-refresh) | 已完成（T01–T05：底部共享 Switch 默认开启；关闭清理函数断开日志 SSE、保留当前日志、暂停筛选不重连；开启先骨架并按当前条件重连；10.1.30 已发布并经应用中心升级真实 NAS，Chrome 实测开关、断开/冻结/重连/实时追加与空态暂停说明通过；tag 仅本地） |

| PLAN-FNOS-082 | [通用飞牛 FPK 开发调试预设](/plans/PLAN-FNOS-082-fnos-fpk-preset) | 本地实现与声明加载通过，待界面/真实 NAS 使用验证（独立可选预设、通用技能、profile 本地安装） |
| PLAN-FNOS-083 | [v* Tag 自动发布 npm 插件](/plans/PLAN-FNOS-083-ci-publish-npm-plugins) | 已完成（T01–T07：本地验证、推送 `main`/`v10.2.1`、真实 CI run `51568579043` 通过、Release 定稿与 npm 7 包校验、补同步市场索引 `f0923e33` 并部署验证） |
| PLAN-FNOS-084 | [DSH 0.3.0-rc.5 基线升级](/plans/PLAN-FNOS-084-dsh-030-rc5-adaptation) | 已完成（T01–T15：本地代码/资料/最终 x86 FPK 和独立 11.0.0 提交/本地 tag；T12/T13 按用户 Chrome MCP 授权正常升级并过 fnOS iframe 项，无 push/publish） |

| PLAN-FNOS-085 | [fnOS 目录选择器支持团队文件](/plans/PLAN-FNOS-085-team-file-directory-picker) | 已完成（T01–T05：共享分组与回归、独立插件 11.0.1、真实 NAS 应用内上传并完成团队文件授权/读取/边界验收） |
| PLAN-FNOS-086 | [「导出到 NAS」菜单全环境可见优化](/plans/PLAN-FNOS-086-nas-export-menu-all-environments) | 已完成（T01–T04：菜单显隐、base 前缀解析与回归、11.0.2 独立插件、真实 NAS 应用内启用与两次真实导出；网关既有 test 时序失败单列） |

只有进入当前实施阶段的需求功能才应在本页建立计划。未排期的 P2、后续计划和待确认功能保留在需求清单中。
