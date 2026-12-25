---
title: 需求清单
description: fnOS DSH 当前正式需求、功能状态和需求与计划的关联入口。
---

# 需求清单

这里记录本项目的正式需求。需求文档只描述用户问题、功能范围、可观察结果和验收条件；需求文档规范统一维护在[开发指南 → 章程规范 → 需求文档规范](/charter/requirements-spec)。

## 需求与计划的关系

```mermaid
flowchart TD
  requirement["需求文档：功能范围、优先级、用户行为、验收条件"]
  plan["计划文档：技术分析、影响范围、迁移设计、任务、验证和回滚"]
  validation["目标环境验收"]
  status["回写需求和计划状态"]

  requirement -->|进入实施计划| plan
  plan --> validation
  validation --> status
  status -.-> requirement
```

规则摘要：

- 需求记录完整范围，包括已完成、正在规划、待验证和暂未排期的功能。
- 计划只展开已经进入当前实施阶段的功能。
- 未进入计划的 P2、后续计划或待确认功能，不得出现在计划任务和测试清单中。
- 需求范围变化时，先更新当前开发中的需求，再同步调整计划。
- 目标环境未完成验收时，需求不能标记为“已完成”。

完整规则见：[需求文档规范](/charter/requirements-spec) 和 [SDD 维护规范](/charter/sdd-workflow)。

## 当前需求整合结果

历史上明确标记为规划、后续或待评估的 fnOS/DSH 适配内容已统一纳入 `FNOS-001`：

| 历史内容 | 当前归属 | 状态 |
| --- | --- | --- |
| fnOS 主题桥接 | FNOS-001-02 | 已完成验证 |
| fnOS 应用入口、统一网关和访问权限 | FNOS-001-01 | 已完成验证 |
| FPK 安装阶段集成 DSH 插件 | FNOS-001-09 | 已完成验证 |
| 授权目录展示、添加、删除和刷新 | FNOS-001-04 | 已完成验证 |
| 工作区快捷跳转已授权 fnOS 目录 | FNOS-001-10 | 已完成验证 |
| 内容输入框选择 NAS 目录和文件 | FNOS-001-11 | 已完成验证 |
| 上下文文件访问适配 | FNOS-001-12 | 已完成验证 |
| 后续 fnOS JS SDK 能力 | FNOS-001-08 | 后续计划 |

已完成需求作为历史验收记录，不回改正文；后续变更登记到当前开发中的需求，并通过变更记录说明关系。

## 当前需求文档

| 编号 | 需求文档 | 状态 |
| --- | --- | --- |
| FNOS-001 | [DSH 飞牛 NAS 适配](/requirements/FNOS-001-dsh-fnos-adaptation) | P0/P1 已完成验证 |
| FNOS-002 | [DSH 应用与插件优化](/requirements/FNOS-002-dsh-app-plugin-optimization) | 已完成 |
| FNOS-003 | [FPK 应用运行设置统一](/requirements/FNOS-003-fpk-runtime-settings) | 已完成 |
| FNOS-004 | [DSH 0.1.5-rc.2 适配与 FPK 运行修复](/requirements/FNOS-004-dsh-015-rc2-adaptation) | 已完成 |
| FNOS-005 | [CodeBuddy 成长任务移植与仓库内 DSH 开发环境](/requirements/FNOS-005-codebuddy-and-local-dsh) | 已完成 |
| FNOS-006 | [安装脚本与安装流程优化](/requirements/FNOS-006-installation-script-optimization) | 规划中 |
| FNOS-007 | [DSH 0.1.7-rc.2 适配与插件错误修复](/requirements/FNOS-007-dsh-017-rc2-adaptation) | 已完成 |
| FNOS-008 | [插件配置统一迁入插件管理页](/requirements/FNOS-008-plugin-config-in-plugin-manager) | 已完成 |
| FNOS-009 | [DSH 0.2.0-rc.2 插件适配](/requirements/FNOS-009-dsh-020-rc2-adaptation) | 规划中（含授权目录持久化 FNOS-009-09/10） |
| FNOS-010 | [三方搜索接入与官方兜底](/requirements/FNOS-010-thirdparty-web-search-failover) | 已完成（随插件 v0.2.0-rc.2.1 发布；DSH Web 与 DSH Desktop 验收通过） |
| FNOS-011 | [凭据文件权限异常的可诊断性](/requirements/FNOS-011-credential-permission-diagnostics) | 已完成（随 0.2.0-rc.2.6 发布） |
| FNOS-012 | [CodeBuddy 模型倍速展示与客户端版本更新](/requirements/FNOS-012-codebuddy-model-speed-and-client-version) | 已完成（随 0.2.0-rc.2.6 发布） |
| FNOS-013 | [Midscene 浏览器自动化桥接插件](/requirements/FNOS-013-midscene-browser-automation-bridge) | 已完成（随 0.2.0-rc.2.6 发布） |
| FNOS-014 | [DSH 0.2.1-rc.2 插件适配与新能力支持](/requirements/FNOS-014-dsh-021-rc2-adaptation) | 已完成（52 条用例全部通过，含真机验收） |
| FNOS-015 | [主题缓存写入死循环修复](/requirements/FNOS-015-theme-cache-write-loop) | 实现完成（本地验证通过）；目标环境验收待执行 |
| FNOS-016 | [插件市场索引与插件元数据](/requirements/FNOS-016-plugin-market-index) | 待完成（双客户端已验；干净 profile 安装链路待复验） |
| FNOS-017 | [fnOS 插件路由 403 误拒修复](/requirements/FNOS-017-fnos-route-403) | 修复完成；真机验收待执行 |
| FNOS-018 | [Midscene 桥接使用说明准确性修正](/requirements/FNOS-018-midscene-skill-accuracy) | 已完成（说明已修正并实测通过） |
| FNOS-019 | [FPK 版本方案固定前缀与插件基线小尾巴](/requirements/FNOS-019-fpk-version-scheme) | 已完成（本地单测、打包一致性与真实设备升级均通过） |
| FNOS-020 | [CodeBuddy 瞬时 400 终止整轮修复](/requirements/FNOS-020-codebuddy-transient-400) | 已完成（11 条用例全部通过，含 DSH Web 与 DSH Desktop 双客户端运行时验证） |
| FNOS-021 | [Midscene 库能力对齐与接入简化](/requirements/FNOS-021-midscene-library-integration) | 已完成（2026-10-23 整体验收通过） |
| FNOS-024 | [CodeBuddy 403 纳入账号切换](/requirements/FNOS-024-codebuddy-403-failover) | 已完成（403 触发换号；适配器级集成验证通过） |
| FNOS-023 | [CodeBuddy 受限账号触发自动切换](/requirements/FNOS-023-codebuddy-restricted-account-failover) | 已完成（受限账号自动切换；DSH Web 已验，Desktop 待补） |
| FNOS-022 | [CodeBuddy 模型调用被内容审核拦截修复](/requirements/FNOS-022-codebuddy-content-block-fix) | 已完成（17 条用例全部通过，DSH Web 与 DSH Desktop 双客户端已验；原参考项目对齐项因来源项目停更已取消） |
| FNOS-025 | [CodeBuddy 插件下架](/requirements/FNOS-025-codebuddy-plugin-delisting) | 已完成（上游收紧非官方客户端通道风控，插件停止维护并下架；源码保留在本机但不再由仓库追踪；15 条用例全部通过） |
| FNOS-026 | [OpenCode Zen 与 OpenCode Go 模型接入及套餐用量](/requirements/FNOS-026-dsh-opencode-plugin) | 已完成验证（插件已发布到 npm，DSH Web 与 DSH Desktop 验收通过） |
| FNOS-027 | [ZCode Start Plan 模型接入与账号额度](/requirements/FNOS-027-dsh-zcode-plugin) | 已完成（登录、目录、能力、额度、对话、图文、智能体团队与限流退避已实测；DSH Web 与 DSH Desktop 均通过功能验收；插件未发布） |
| FNOS-028 | [项目与插件版本统一 5.10.0 及发布链路 dsh 基线标注](/requirements/FNOS-028-unified-project-version-bumpp) | 已完成（2026-10-25 提出人验收通过；版本命令直接调用 bumpp，版本统一 5.10.0；npm 发布与真机升级为发布后动作） |
| FNOS-029 | [DSH 0.2.1-rc.3 插件适配与基线迁移](/requirements/FNOS-029-dsh-021-rc3-adaptation) | 规划中（锚定迁移 + 契约复核 + 双客户端回归；FPK 真机验证列为后续） |
| FNOS-030 | [飞牛 iOS App 打开 DSH 空白修复](/requirements/FNOS-030-app-shell-blank-page) | 已完成（包级 10/10；真实 NAS 装成 v6.0.1 且 iOS App 实机正常访问；i18n 不在本需求范围） |
| FNOS-031 | [升级迁移 cwd 提示词变量引用](/requirements/FNOS-031-cwd-prompt-variable-migration) | 已完成（升级回调自动移除 profile 中的该变量引用；不加确认，只处理该变量；真实 NAS 已装成 6.0.4 并记录迁移步骤） |
| FNOS-032 | [OpenCode 辅助调用补齐会话头](/requirements/FNOS-032-opencode-aux-session-header) | 实施中（自动审查等无会话身份的调用补稳定 `x-opencode-session`，避免 400 中断工具调用） |
| FNOS-033 | [用量胶囊按当前选择即时显隐](/requirements/FNOS-033-usage-capsule-selection) | 已完成（包级 + DSH Web/Desktop 运行时）：OpenCode 改读投影 `next`，切走模型立即隐藏；ZCode 实测同样正确 |
| FNOS-034 | [fnOS 授权目录选择器改为输入卡片宽浮层](/requirements/FNOS-034-fnos-input-dock-picker) | 已完成（真实 NAS 验收通过）：卡片宽浮层 + 层级低于指令面板 + 去搜索 + 面板内新建文件夹/空文件 + 气泡仅省略时提示 + 取消授权静默 |
| FNOS-035 | [fnOS iframe 内拦截浏览器快捷键](/requirements/FNOS-035-browser-shortcut-interception) | 已完成（真实 NAS 验收通过）：刷新三键只刷新 DSH Web + 「打开设置」组合转发给 DSH 官方命令 |
| FNOS-036 | [DSH 0.2.1-rc.5 插件适配与基线迁移](/requirements/FNOS-036-dsh-021-rc5-adaptation) | 实施中（锚定迁移 + 契约复核 + 双客户端回归；CodeBuddy 副本按提出人要求排除；FPK 真机验证列为后续） |
| FNOS-037 | [本地构建 FPK 改名定位到错误产物](/requirements/FNOS-037-local-fpk-rename-source) | 已完成（改名按 fnpack 固定产物名取源；同名旧产物被覆盖、命名不同者告警；变异验证 + 实跑构建通过） |
| FNOS-038 | [工作区快捷入口目录名气泡只在省略时出现](/requirements/FNOS-038-workspace-shortcut-tooltip) | 实施中（包级用例、typecheck、lint 与 client 产物重建通过；真实 NAS 验收待执行） |
| FNOS-039 | [新建条目弹框对齐 fnOS 文件管理样式](/requirements/FNOS-039-create-dialog-style) | 实施中（包级用例、typecheck、lint 与 client 产物重建通过；真实 NAS 验收待执行） |
| FNOS-040 | [面板右键打开与重命名、状态保持与入口文案](/requirements/FNOS-040-picker-entry-actions) | 实施中（包级用例、typecheck、lint 与 client 产物重建通过；真实 NAS 验收待执行） |
| FNOS-041 | [内置 Skill 由 trim-cli 换成 fnos-cli](/requirements/FNOS-041-fnos-cli-skill) | 实施中（包级用例与产物冒烟通过；老用户 trim-cli skill 保留；真实 NAS 验收待执行） |
| FNOS-042 | [Session 日志菜单对齐官方默认结构](/requirements/FNOS-042-session-log-menu) | 实施中（包级用例与产物构建通过；真实 NAS 验收待执行） |
| FNOS-043 | [可信访问地址的校验与错误透出](/requirements/FNOS-043-trusted-hosts-validation) | 实施中（包级用例通过；真实 NAS 安装向导验收待执行） |
| FNOS-044 | [FPK 平台产物选择与双包发布](/requirements/FNOS-044-fpk-platform-selection) | 实施中（包级 160 条与本地双平台实跑通过，产物落 `apps/<app>/dist/<主干>/`（一平台一子目录）并每次清空、仓库清单全程未被写入；ARM 侧按提出人定案不做真机验收，只要求发布产物包含） |
| FNOS-045 | [应用与插件多语言支持](/requirements/FNOS-045-app-plugin-i18n) | 已完成（2026-11-05 真实 fnOS NAS 验收：九种语言在 DSH 与插件内显示与切换正常，安装向导文案随语言；应用中心名称与描述同步随语言变化；ARM64 只要求发布产物包含，不做真机验收） |
| FNOS-046 | [DSH 0.2.2-rc.1 插件适配与基线升级](/requirements/FNOS-046-dsh-022-rc1-adaptation) | 待验收（27 条结论全部核实：26 已核实、1 部分核实；八轮提交已发布 8.0.0，DSH Web / Desktop / 真实 NAS 三端通过，插件已发 npm；剩用户确认收口） |
| FNOS-047 | [OpenCode 套餐归属过滤与额度排序](/requirements/FNOS-047-opencode-plan-entitlement) | 待验收（上游 Zen→Console 更名与 `/console/api/go/status` 套餐接口均已核实；整侧过滤 + 按档位额度降序 + 未知套餐按 Go 口径已实现；**双客户端验收通过**：43 条用例全绿，亮/暗主题达标；线上发现的免费模型沉底缺陷已修复并补回归用例） |
| FNOS-048 | [OpenCode 登录授权页自动打开](/requirements/FNOS-048-opencode-auto-authorize) | 待验收（点登录即自动打开授权页并预填验证码；移除「打开验证页面」链接，改为复制授权地址与失败兜底；15 条用例全绿） |
| FNOS-049 | [把 Codex Auth 与 Failover Search 移出 FPK 内置清单](/requirements/FNOS-049-unbundle-plugins) | 待验收（两个插件不再随 FPK 内置，改为从插件市场自行安装；仍发布到 npm 并保留市场索引；CLI 161 条与 gateway 179 条用例通过） |
| FNOS-050 | [fnOS 插件增加「依赖修复」](/requirements/FNOS-050-dependency-repair) | 待验收（插件详情页提供只读检查与一键修复，清理失效的发布龄期豁免并重建 profile 依赖；含 tip 气泡说明用途与安全边界；467 条插件用例通过） |
| FNOS-051 | [OpenCode 模型思考能力与上下文对齐真实接口](/requirements/FNOS-051-opencode-capability-alignment) | 待验收（能力取自账号接口，覆盖 30/30；toggle 型不再显示档位；zen 统一改名 console；367 条用例通过） |
| FNOS-054 | [侧栏底部飞牛 OS 入口与独立浏览器页面能力对齐](/requirements/FNOS-054-fnos-footer-entry-standalone) | 部分通过（包级 748+182 条全绿；入口与下拉菜单已在本地 DSH Web 实测；真机待验，授权回调链路只有真机能证） |

| FNOS-053 | [拦截官方账号登录，改为粘贴回调地址完成授权](/requirements/FNOS-053-account-login-callback-relay) | 部分通过（真机确认官方框被收起、授权页正常打开、对话框切到粘贴态；换码闭环需真实账号，未验） |
| FNOS-055 | [安装向导移除失效的 npm 镜像源](/requirements/FNOS-055-invalid-npm-mirror-removal) | 实施中（三份向导移除指向只读存档站的 `npmMirror`；旧地址归一与失败诊断已落地；网关 188 条、CLI 163 条与全仓检查通过；真实 NAS 的安装、升级自愈与失败提示验收待执行） |
| FNOS-056 | [DSH 0.2.2-rc.4 插件适配与基线升级](/requirements/FNOS-056-dsh-022-rc4-adaptation) | 实施中（28 条调研结论：27 已核实、1 部分核实；跨 rc.2/rc.3/rc.4 累积升级；实现已完成：四处基线承载 373+14+1 处同步、typecheck 12/12 通过、插件用例与双客户端验收待执行） |

| FNOS-057 | [DSH 0.2.2-rc.5 基线升级](/requirements/FNOS-057-dsh-022-rc5-adaptation) | 实施中（产物级比对确认 rc.4→rc.5 改动面 7 文件、全为文档与版本号，无代码变更；唯一行为变更为网页搜索提供方默认值，经核实对本仓库无影响；四处承载处与七插件锚定待改写） |

| FNOS-058 | [运行日志持久化与导出](/requirements/FNOS-058-runtime-log-persistence) | 规划中（日志页现为纯内存环形缓冲，重启即清空且无导出出口；六项功能：跨重启保留、占用上限、导出、清空、敏感信息不入盘、写入状态可见；顺带补记日志分组上线时未做 SDD 登记的历史事实） |

| FNOS-059 | [功能执行日志汇入总日志与右下角浮层](/requirements/FNOS-059-feature-log-feedback-panel) | 规划中（根因是插件安装、nrm、依赖修复三条执行链的日志都不进总日志：前两者写同一文件且互相清空，后者只走 `console.log` 与 SSE；六项功能：汇入总日志、右下角浮层、可拖动、收起吸附、新一轮覆盖、文件不再互踩） |

| FNOS-060 | [移动端「智能搜索」按钮只显示图标](/requirements/FNOS-060-mobile-icon-only-search-toggle) | 实施中（移动端收起「智能搜索」文案、只留地球图标并保持 28×28 命中区；名称与状态不降级、桌面端形态不变；包级 237 条、产物与 **DSH Web 运行通过**——移动 UA 实测 28×28 无文案、点击写端点成功，桌面视口 86×28 带文案；DSH Desktop 走查待执行） |
| FNOS-061 | [平台账号备注名示例跟随序号](/requirements/FNOS-061-account-label-placeholder-index) | 实施中（新增行示例取「已有数量 + 1」、编辑行取行号，九种语言统一模板；包级 241 条与 DSH Web 实测通过，DSH Desktop 待验） |
| FNOS-062 | [OpenCode 模型目录精简提示与刷新入口](/requirements/FNOS-062-opencode-catalog-actions-cleanup) | 待验收（移除目录解析告警与套餐口径提示；刷新按钮移到原模型总数位置并改为图标 + Tooltip；包级 363 条与 **DSH Web 运行通过**——无「目录提示」/「当前套餐」、搜索栏右侧 24×24 图标按钮、Tooltip 与 `aria-label` 为「刷新」、点击刷新 200，账号卡仍显示套餐与判定依据；DSH Desktop 待走查） |
| FNOS-063 | [OpenCode Go 模型目录改用官方 limits 口径](/requirements/FNOS-063-opencode-go-limits-catalog) | 待验收（只收 31 个 chat 模型；按官方 console/go#limits 预计 5 小时请求数倒序；删除内置额度快照；包级 375 条与 **DSH Web 运行通过**——31 条、∞ 置顶、Kimi K3 末尾，额度 30/31 与官方一致；Gemini 4 Argon 促销价差异已记录；DSH Desktop 待走查） |

| FNOS-065 | [插件路由同源判定误拒修复](/requirements/FNOS-065-plugin-route-origin-trust) | 待验收（经 fnOS 远程域名访问时 OpenCode / ZCode / Codex Auth 插件写路由 403 误拒；同源判定改为只按网关改写后的 `host` 比较权威，`x-forwarded-*` 不再参与，并保留 cross-site 拒绝；OpenCode 384 条、ZCode 171 条、Codex Auth 139 条、typecheck/lint/构建通过；本地实例网关形态退出登录 200；真实 fnOS 远程域名待验证） |
| FNOS-066 | [DSH 0.3.0-rc.1 基线升级](/requirements/FNOS-066-dsh-030-rc1-adaptation) | 已验收（基线、七插件锚定、Node 24.22.3、React 19、插件配置页迁移；全仓 typecheck、2614 条单测、`check --all`、文档站与 FPK 构建通过；**DSH Web、DSH Desktop 与真实 fnOS NAS 升级安装均通过**） |
| FNOS-067 | [DSH 0.3.0-rc.2 基线升级](/requirements/FNOS-067-dsh-030-rc2-adaptation) | 已完成（2026-12-15 提出人验收通过；基线、七插件锚定、cua-bundle 清理、2625 条单测与 check --all 通过；**DSH Web、DSH Desktop 六个非 fnOS 插件与真实 fnOS NAS 升级及 fnOS 插件全部通过**） |
| FNOS-068 | [插件发布 latest 与 next 同指最新版本](/requirements/FNOS-068-publish-latest-next-same-version) | 已完成（2026-12-15 提出人验收通过；发布后 latest 与 next 同指最新版本；发布/鉴权/dist-tag 全部使用 pnpm CLI；已发布七个插件 10.0.1，npm 上 latest 与 next 均为 10.0.1） |
| FNOS-069 | [DSH Web 运行参数统一管理](/requirements/FNOS-069-dsh-web-runtime-settings) | 已完成（2026-12-16 真实 NAS 验收通过；10.1.2：飞牛设置新增 Web 参数菜单，默认值菜单配置 > 环境变量 > 内置默认；向导移除监听端口与可信地址；安装/升级探测内网 IP 与随机端口；网关保存即重启、失败回退） |
| FNOS-070 | [DSH Web 参数菜单反馈迭代](/requirements/FNOS-070-dsh-web-settings-feedback) | 实施中（10.1.2 十条反馈：插件信任统一、全量参数含 public-url/TLS 上传、升级保留、多网段默认、真实值回填、Toast/loading/禁用态、网关通道显示、登录回调结论） |
| FNOS-071 | [修改监听地址/端口后官方账号登录回调仍可用](/requirements/FNOS-071-account-login-relay-non-loopback) | 待用户确认（10.1.6 真机验证内网监听、改端口与 TLS 下登录发起/中继到达官方监听器/取消清理；完整真实账号授权闭环待确认；会话日志取数仅包级验证） |
| FNOS-072 | [授权目录选择组件与 Web 参数交互优化](/requirements/FNOS-072-web-params-and-authorized-picker) | 待验收（10.1.7 真机验证 TLS 来源化/下拉视觉/共享上传/选择器接入/Docker IP 过滤；10.1.8 真机验证独立 Web 授权目录列表/刷新/取消授权入口正常、添加授权/打开/新增授权入口隐藏、内嵌 iframe 不回退；证书文件实际读取与少量补验见验收记录） |
| FNOS-073 | [统一 fnOS 运行环境判定](/requirements/FNOS-073-unified-fnos-environment) | 待验收（唯一网关宏观判据 + ready 后 SDK 标志三态；包级 typecheck 与 1038 条测试通过；真实 NAS 验收待 10.1.9） |
| FNOS-074 | [运行页接口拆分与日志、实时信息 SSE 化](/requirements/FNOS-074-runtime-sse-split) | 待部署验收（包级检查通过；运行接口拆分、日志/指标/进程 SSE、专业库替换与网关反代加固；10.1.10，等待用户统一部署） |
| FNOS-075 | [全 Web 环境拦截飞牛设置快捷键](/requirements/FNOS-075-fnos-settings-shortcut-all-environments) | 待部署验收（包级 70 文件 1070 条与本地非网关浏览器检查通过；移除网关放行，macOS/Windows 保留可编辑命令、Linux Web 用官方固定操作兜底；10.1.11，等待统一部署与真实设备验收） |
| FNOS-076 | [全 Web 刷新重启、授权与 Web 参数全环境可见](/requirements/FNOS-076-fnos-settings-all-web-and-web-actions) | 真机复核修复中（10.1.18 统一选择器命名/只选文件禁用样式/非网关右键并复验；10.1.19 去掉「沿用已安装的证书」、`dsh-web.json` 持久化 `tlsSource` 恢复上传/NAS 来源、已有材料可只保存来源或成对替换、上传/已保存显示完整 NAS 托管语义路径，插件 74 文件 1124 条/网关 35 文件 260 条与 x86 FPK 通过；真实 NAS 从 10.1.18 升级到 10.1.19 并复验来源下拉、上传路径、再次替换、刷新恢复、只改来源与关闭清理，NAS 实际选文件替换与非网关直连等待补验）；10.1.20 修复非网关直连保存因旧宿主同步等待网关重启被停而断流误报 404：新增网关管理员异步保存与结果查询、宿主先 202 后触发并代理状态、客户端轮询结果（重启期 404/502/503/断网继续重试，最终失败保留 422 回滚快照，超时不假成功）；插件 74 文件 1133 条、网关 37 文件 269 条与真实进程回归通过；10.1.21 去掉「菜单配置」来源文案并让对外访问地址保存/回显按输入原样保留（不自动补尾斜杠）；10.1.22 可信访问地址改为多行输入（一行一个 host[:port]，提交时拼英文逗号），保存前检查对外访问地址的域名与端口是否被可信地址覆盖，缺失时弹框确认追加并继续保存，包级单测/类型检查/构建通过，真实 NAS 升级复验待补；10.1.31 去掉 Web 参数卡片顶部「保存后重启 DSH Web，失败自动回滚。」静态说明、对应样式与九语言键，保存/重启/TLS 读取失败继续用 Toast（包级静态契约与类型检查通过；按用户要求暂不部署，真机待通知后验收）；11.0.5 新增 FNOS-076-14/15：授权目录刷新全环境显示并移除校验降级提示；会话改动摘要跨 Host 重启保留，`api/changes.summary` 未命中返回有效空摘要（包级 84 文件 1223 条、typecheck、本地非网关 DSH Web 与真实 NAS 11.0.5 插件安装启用验证通过；11.0.7 日志开关小号修复真机实测 26×16、页脚/工具条 24） |
| FNOS-077 | [飞牛设置菜单更名与高级设置新增出向反向代理](/requirements/FNOS-077-fnos-settings-toolbox-rename-outbound-proxy) | 已实现并真机验证通过（10.1.26：「代理」卡片、保存即自动重启；0.19 多环境与测试代理 `http://192.168.0.15:7897` 出网对照验证；真实模型请求端到端经代理未实测） |
| FNOS-078 | [运行日志代理请求前缀清理](/requirements/FNOS-078-runtime-log-request-prefix) | 真机验证通过（10.1.28 已在真实 NAS 用 Chrome 复核：新代理请求与历史旧记录无 `[proxy]`/来源列，其它来源与搜索正常，无结果为空态；dsh-pet `/state` 为插件自身每秒长轮询；包级网关 269 条、插件 1181 条通过） |
| FNOS-079 | [设置菜单统一加载骨架与空态互斥](/requirements/FNOS-079-settings-menu-loading-states) | 真机验证通过（10.1.28 首验发现 BUG-05～08；10.1.29 修复；10.1.30 经应用中心升级真实 NAS，Chrome 复验：运行/索引骨架专用读屏文案、出向代理读取失败与不可用分支分开且重试先骨架、NAS 导出目录失败保留真实原因且标题不重复、清理 agent skill 无待清理项不显示缺省页且清理按钮置灰；10.1.30 复核真实运行信息、日志与导出目录树正常，未重复 10.1.28 其余菜单注入项；插件 80 文件 1193 条与 typecheck 通过） |
| FNOS-080 | [运行日志自动刷新开关](/requirements/FNOS-080-runtime-log-auto-refresh) | 真机验证通过（10.1.30：日志面板底部共享「自动刷新」开关默认开启；Chrome 实测关闭后当前日志 SSE `readyState=2`、保留下来的 31 行记录冻结、暂停时改搜索/级别无新连接；开启先骨架并按当前 `level/q/limit` 重连，空态暂停显示专用说明；关闭弹框断开、重开默认开启；typecheck、插件 81 文件 1200 条测试、SDD/i18n/文档构建通过） |

| FNOS-082 | [通用飞牛 FPK 开发调试预设](/requirements/FNOS-082-fnos-fpk-preset) | 本地实现并安装到当前 DSH Desktop profile，待新会话与真实 NAS 使用验证（通用独立预设与 `fnos-fpk` 技能；保留标准工具、不绑定具体项目） |
| FNOS-083 | [v* Tag 自动发布 npm 插件](/requirements/FNOS-083-ci-publish-npm-plugins) | 已完成（真实 Actions run `51568579043` 成功，Release `v10.2.1` 定稿且为 Latest，两份 FPK 已上传；7 个插件 `10.2.1` 已发布到 npm，`latest`/`next` 均 `10.2.1`；市场索引 `f0923e33` 已同步部署） |
| FNOS-084 | [DSH 0.3.0-rc.5 基线升级](/requirements/FNOS-084-dsh-030-rc5-adaptation) | 已完成（本地、双客户端与 11.0.0/FPK 产物；2026-12-25 真实 NAS 经 Chrome MCP 上传升级、随包 fnOS 插件/主题/设置/日志/会话实测通过，Chrome 日志改名收尾为非阻断观察；`v11.0.0` 仅本地；ZCode 套餐额度为外部限制） |

| FNOS-085 | [fnOS 目录选择器支持团队文件](/requirements/FNOS-085-team-file-directory-picker) | 已完成（真实 NAS 应用内上传 11.0.1 并启用；团队文件分组可见、授权可读、未授权 403、取消/撤销恢复均实测；应用保持 11.0.0/running，不重装 FPK） |
| FNOS-086 | [「导出到 NAS」菜单全环境可见](/requirements/FNOS-086-nas-export-menu-all-environments) | 已完成（菜单全环境可见；目录/导出请求按网关 base 解析并实测；独立 11.0.2 插件真实 NAS 应用内启用，独立页与 iframe 均可见、两次真实导出落盘；非 fnOS 宿主仅单元/静态边界） |

新增需求先登记在本页和对应需求文档，确认进入实施后再创建或调整对应计划。
