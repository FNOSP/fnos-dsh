---
title: 测试用例
description: fnOS DSH 需求测试用例、执行结果与最终测试结论的索引。
---

# 测试用例

这里记录各需求的测试用例文档。测试用例文档与需求同编号（`FNOS-###`），关联对应的需求和计划，包含用例定义、执行结果、Bug 记录和最终测试结论；规范统一维护在[开发指南 → 章程规范 → 测试用例文档规范](/charter/tests-spec)。

## 回填规则

- 计划任务完成后，在同一变更中回填对应 `FNOS-###` 测试用例文档。
- 先登记用例，执行后只回填执行结果、Bug 与结论。
- 计划文档不再包含测试用例表，用例只维护在本板块。

## 测试用例文档

| 编号 | 需求 | 关联计划 | 测试状态 | 最终结论 |
| --- | --- | --- | --- | --- |
| FNOS-009 | [DSH 0.2.0-rc.2 插件适配](/tests/FNOS-009-dsh-020-rc2-adaptation) | [PLAN-FNOS-009](/plans/PLAN-FNOS-009-dsh-020-rc2-adaptation) | 规划中 | 尚未执行 |
| FNOS-010 | [三方搜索接入与官方兜底](/tests/FNOS-010-thirdparty-web-search-failover) | [PLAN-FNOS-010](/plans/PLAN-FNOS-010-thirdparty-web-search-failover) | 通过 | 单元、真实网络、会话内三层通过；DSH Web 与 DSH Desktop 双客户端验收通过；随插件 v0.2.0-rc.2.1 发布 |
| FNOS-011 | [凭据文件权限异常的可诊断性](/tests/FNOS-011-credential-permission-diagnostics) | [PLAN-FNOS-011](/plans/PLAN-FNOS-011-credential-permission-diagnostics) | 通过 | 验收通过（2026-10-16）：有效用例 12/12；6 条未执行全部因功能废弃。插件已发布 `0.2.0-rc.2.6` |
| FNOS-012 | [CodeBuddy 模型倍速展示与客户端版本更新](/tests/FNOS-012-codebuddy-model-speed-and-client-version) | [PLAN-FNOS-012](/plans/PLAN-FNOS-012-codebuddy-model-speed-and-client-version) | 通过 | 验收通过（2026-10-18）：28 条通过、0 失败、6 条未执行为环境或权限限制；TC-025 已解包核对线上 `0.2.1-rc.2.2` 产物确认修复 |
| FNOS-013 | [Midscene 浏览器自动化桥接插件](/tests/FNOS-013-midscene-browser-automation-bridge) | [PLAN-FNOS-013](/plans/PLAN-FNOS-013-midscene-browser-automation-bridge) | 通过 | 验收通过（2026-10-18）：58 条通过；2 条失败（TC-042/043）测的是 `@midscene/cli` 运行器，正式用例已改用 `@midscene/test` 不经过该路径，遗留 Bug 0 |
| FNOS-014 | [DSH 0.2.1-rc.2 插件适配与新能力支持](/tests/FNOS-014-dsh-021-rc2-adaptation) | [PLAN-FNOS-014](/plans/PLAN-FNOS-014-dsh-021-rc2-adaptation) | 部分通过 | 52 条中 38 通过、0 失败、5 阻塞（需真实 fnOS NAS）、9 未执行；DSH Web 与 DSH Desktop 双客户端通过 |
| FNOS-015 | [主题缓存写入死循环修复](/tests/FNOS-015-theme-cache-write-loop) | [PLAN-FNOS-015](/plans/PLAN-FNOS-015-theme-cache-write-loop) | 规划中 | 尚未执行（用例已登记 15 条） |
| FNOS-016 | [插件市场索引与插件元数据](/tests/FNOS-016-plugin-market-index) | [PLAN-FNOS-016](/plans/PLAN-FNOS-016-plugin-market-index) | 通过（双客户端） | 19 条全部通过；DSH Web 与 DSH Desktop 的发现页、详情页与兼容性判定均实测正常 |
| FNOS-017 | [fnOS 插件路由 403 误拒修复](/tests/FNOS-017-fnos-route-403) | [PLAN-FNOS-017](/plans/PLAN-FNOS-017-fnos-route-403) | 部分通过 | 10 条中 7 通过、3 待真机 |
| FNOS-018 | [Midscene 桥接使用说明准确性修正](/tests/FNOS-018-midscene-skill-accuracy) | [PLAN-FNOS-018](/plans/PLAN-FNOS-018-midscene-skill-accuracy) | 通过 | 9 条全部通过；发现并修正 4 处与 SDK 实际不符的表述 |
| FNOS-019 | [FPK 版本方案固定前缀与插件基线小尾巴](/tests/FNOS-019-fpk-version-scheme) | [PLAN-FNOS-019](/plans/PLAN-FNOS-019-fpk-version-scheme) | 通过 | 17 条全部通过；含真实 fnOS NAS 设备升级（同基线迭代号覆盖安装、裸 5.9.0 升级路径） |
| FNOS-020 | [CodeBuddy 瞬时 400 终止整轮修复](/tests/FNOS-020-codebuddy-transient-400) | [PLAN-FNOS-020](/plans/PLAN-FNOS-020-codebuddy-transient-400) | 通过 | 11 条全部通过；DSH Web 与 DSH Desktop 双客户端均已验证重试生效与首次 400 后自动恢复 |
| FNOS-021 | [Midscene 库能力对齐与接入简化](/tests/FNOS-021-midscene-library-integration) | [PLAN-FNOS-021](/plans/PLAN-FNOS-021-midscene-library-integration) | 通过 | 整体验收通过（64/75 条通过、11 条未执行且不阻塞；详见测试记录） |
| FNOS-024 | [CodeBuddy 403 纳入账号切换](/tests/FNOS-024-codebuddy-403-failover) | [PLAN-FNOS-024](/plans/PLAN-FNOS-024-codebuddy-403-failover) | 通过 | 9 条全部通过；桩 403 触发换号并完成，提示文本正确 |
| FNOS-023 | [CodeBuddy 受限账号触发自动切换](/tests/FNOS-023-codebuddy-restricted-account-failover) | [PLAN-FNOS-023](/plans/PLAN-FNOS-023-codebuddy-restricted-account-failover) | 通过 | 15 条全部通过；真实受限账号触发自动切换且提示可见；第二轮受限失败 0 次 |
| FNOS-022 | [CodeBuddy 模型调用被内容审核拦截修复](/tests/FNOS-022-codebuddy-content-block-fix) | [PLAN-FNOS-022](/plans/PLAN-FNOS-022-codebuddy-content-block-fix) | 通过 | 17 条全部通过；DSH Web 与 DSH Desktop 双客户端模型调用正常；本地桩注入验证只失败一次、不重试、不换号 |
| FNOS-025 | [CodeBuddy 插件下架](/tests/FNOS-025-codebuddy-plugin-delisting) | [PLAN-FNOS-025](/plans/PLAN-FNOS-025-codebuddy-plugin-delisting) | 通过 | 15 条全部通过；覆盖应用分发、文档站、仓库追踪与发布工具链四条链路 |
| FNOS-026 | [OpenCode Zen 与 OpenCode Go 模型接入及套餐用量](/tests/FNOS-026-dsh-opencode-plugin) | [PLAN-FNOS-026](/plans/PLAN-FNOS-026-dsh-opencode-plugin) | 实施中 | 47 条用例；2026-10-24 合并供应商口径实测已回填（5 条部分通过），完整用例待执行 |
| FNOS-027 | [ZCode Start Plan 模型接入与账号额度](/tests/FNOS-027-dsh-zcode-plugin) | [PLAN-FNOS-027](/plans/PLAN-FNOS-027-dsh-zcode-plugin) | 功能验收 | 37 条用例；2026-10-25 自研 HTTP 通道在 DSH Web 与 DSH Desktop 均实测通过（纯文本 4 秒、工具调用带审批、多轮工具结果、图文、智能体团队、思考等级、限流退避），15 条通过 / 7 条部分通过 / 15 条未执行；插件未发布，市场条目与发布相关项未执行 |
| FNOS-028 | [项目与插件版本统一及发布链路 dsh 基线标注](/tests/FNOS-028-unified-project-version-bumpp) | [PLAN-FNOS-028](/plans/PLAN-FNOS-028-unified-project-version-bumpp) | 验收通过 | 24 条用例（22 通过 / 2 未执行为发布后动作）；2026-10-25 提出人验收通过：版本统一 5.10.0、版本命令直接调用 bumpp（原生菜单+execute 同步钩子）、单条 release 提交实测；4 个实施缺陷已修复回归 |
| FNOS-029 | [DSH 0.2.1-rc.3 插件适配与基线迁移](/tests/FNOS-029-dsh-021-rc3-adaptation) | [PLAN-FNOS-029](/plans/PLAN-FNOS-029-dsh-021-rc3-adaptation) | 执行中 | 22 条用例；覆盖基线迁移、八插件副本、双客户端回归；TC-020/TC-016 已先行通过 |
| FNOS-030 | [飞牛 iOS App 打开 DSH 空白修复](/tests/FNOS-030-app-shell-blank-page) | [PLAN-FNOS-030](/plans/PLAN-FNOS-030-app-shell-blank-page) | 通过 | 15 条用例：包级 10 条全过；真实 NAS 4 通过 / 1 未执行（TC-014 未登录拒绝未单独取证）。2026-10-26 真机装成 v6.0.1，网关产物含 UpstreamSession 且旧 Token 注入为 0，首页 1 次请求即 200、无 token=、浏览器无 dsh-auth-*；**iOS App 实机由提出人验证正常访问** |
| FNOS-031 | [升级迁移 cwd 提示词变量引用](/tests/FNOS-031-cwd-prompt-variable-migration) | [PLAN-FNOS-031](/plans/PLAN-FNOS-031-cwd-prompt-variable-migration) | 部分通过 | 13 条用例：包级 10 条全过（网关 147 条测试全绿）；真机 TC-012 通过（6.0.3／6.0.4 两次安装均记录迁移步骤）、TC-013 部分通过（内容 md5 一致、无备份；mtime 由既有插件重装步骤改写）、TC-006 未执行（SSH 禁令，改由包级覆盖）。同时修复安装自动化 BUG-03/04 |
| FNOS-032 | [OpenCode 辅助调用补齐会话头](/tests/FNOS-032-opencode-aux-session-header) | [PLAN-FNOS-032](/plans/PLAN-FNOS-032-opencode-aux-session-header) | 执行中 | 6 条用例：包级 5 条全过（兜底、会话优先、空串、显式头、真实请求路径）；Auto 权限预设真实会话 1 条待执行 |
| FNOS-033 | [用量胶囊按当前选择即时显隐](/tests/FNOS-033-usage-capsule-selection) | [PLAN-FNOS-033](/plans/PLAN-FNOS-033-usage-capsule-selection) | 通过 | 6 条包级全部通过（opencode 208 条、zcode 169 条）；DSH Web 与 DSH Desktop 各两个切换方向均即时显隐（未发送消息）；BUG-01 已修复，BUG-02（线上 6.0.6 旧构建）按决定改本地打包交付 |
| FNOS-034 | [fnOS 授权目录选择器改为输入卡片宽浮层](/tests/FNOS-034-fnos-input-dock-picker) | [PLAN-FNOS-034](/plans/PLAN-FNOS-034-fnos-input-dock-picker) | 通过 | 52 条用例：包级 36 条全过（369 条测试全绿，含层级、去搜索、新建条目校验、气泡省略判定、取消静默）；真机 2026-10-30 在真实 NAS 验收通过（6.1.15，提出人确认） |
| FNOS-035 | [fnOS iframe 内拦截浏览器快捷键](/tests/FNOS-035-browser-shortcut-interception) | [PLAN-FNOS-035](/plans/PLAN-FNOS-035-browser-shortcut-interception) | 通过 | 11 条用例：包级 11 条全过（369 条测试全绿；含识别边界、只转发不自实现、重入保护）；真机 2026-10-30 在真实 NAS 验收通过（6.1.15，提出人确认） |
| FNOS-036 | [DSH 0.2.1-rc.5 插件适配与基线迁移](/tests/FNOS-036-dsh-021-rc5-adaptation) | [PLAN-FNOS-036](/plans/PLAN-FNOS-036-dsh-021-rc5-adaptation) | 部分通过 | 23 条用例：11 通过 / 8 部分通过 / 1 不适用 / 3 待执行。包级与构建链路全过（catalog 三处 348 条同步、0 残留、门禁变异、29 个 turbo 任务全绿含七插件 1366 条单测）；**双客户端已验**——DSH Web 运行时 `0.2.1-rc.5`（80 入口）、开发态 Desktop `0.2.1-rc.5-b830ec9`（78 入口），六个在范围内插件均加载且插件管理页无异常（唯一「异常」为范围外 CodeBuddy）；代表功能逐项走查、主题切换与 FPK 真机待补 |
| FNOS-037 | [本地构建 FPK 改名定位到错误产物](/tests/FNOS-037-local-fpk-rename-source) | [PLAN-FNOS-037](/plans/PLAN-FNOS-037-local-fpk-rename-source) | 通过 | 7 条用例全过：包级 6 条（含变异验证——缺陷版 3 条变红、还原后全绿）+ 实跑构建 1 条；构建后目录只剩一份产物，包内 `manifest` 为 7.0.0 / rc.5，原先错配文件被覆盖 |
| FNOS-038 | [工作区快捷入口目录名气泡只在省略时出现](/tests/FNOS-038-workspace-shortcut-tooltip) | [PLAN-FNOS-038](/plans/PLAN-FNOS-038-workspace-shortcut-tooltip) | 部分通过 | 包级 5 条守卫用例 + 全量 374 条通过；真机交互 4 条待装 FPK 后补测 |
| FNOS-039 | [新建条目弹框对齐 fnOS 文件管理样式](/tests/FNOS-039-create-dialog-style) | [PLAN-FNOS-039](/plans/PLAN-FNOS-039-create-dialog-style) | 部分通过 | 包级 8 条守卫 + 全量 379 条通过；真机观感 4 条待装 FPK 后补测 |
| FNOS-040 | [面板右键打开与重命名、状态保持与入口文案](/tests/FNOS-040-picker-entry-actions) | [PLAN-FNOS-040](/plans/PLAN-FNOS-040-picker-entry-actions) | 部分通过 | 包级 25 条 + 全量 410 条通过；真机 5 条待装 FPK 后补测 |
| FNOS-041 | [内置 Skill 由 trim-cli 换成 fnos-cli](/tests/FNOS-041-fnos-cli-skill) | [PLAN-FNOS-041](/plans/PLAN-FNOS-041-fnos-cli-skill) | 部分通过 | 包级 10 条 + 产物冒烟（installed→skipped）+ 脚本契约 4 条通过；真机 3 条待装 FPK 后补测 |
| FNOS-042 | [Session 日志菜单对齐官方默认结构](/tests/FNOS-042-session-log-menu) | [PLAN-FNOS-042](/plans/PLAN-FNOS-042-session-log-menu) | 部分通过 | 包级 6 条 + 全量 428 条通过；真机 2 条待装 FPK 后补测 |
| FNOS-043 | [可信访问地址的校验与错误透出](/tests/FNOS-043-trusted-hosts-validation) | [PLAN-FNOS-043](/plans/PLAN-FNOS-043-trusted-hosts-validation) | 部分通过 | 包级 11 条 + shell 冒烟（安装拦截/启动日志）+ 全量 166 条通过；真实 NAS 安装向导待验 |
| FNOS-044 | [FPK 平台产物选择与双包发布](/tests/FNOS-044-fpk-platform-selection) | [PLAN-FNOS-044](/plans/PLAN-FNOS-044-fpk-platform-selection) | 部分通过 | 50 条用例：49 通过 / 1 未执行（终端视觉呈现，由顺序守卫用例钉住）。包级 70 条 FPK 相关用例通过、CLI 全量 158 条全绿；本地实跑双平台：产物落 `apps/fn-deepseek-harness/dist/<主干>/<主干>.fpk`（一平台一子目录）、包内平台声明与名字对应、**只选 arm 构建后仓库清单 md5 逐字节不变**、两份包除平台行外内容一致；只选一个平台时另一平台目录从 dist 消失；根目录历史包被提示但不删；fnpack 校验失败不往产物目录写半份包；CI 核对脚本本地干跑（缺平台时退出码 1）；变异验证三轮分别 8 / 4 / 5 条变红。**ARM 真机装机不做（提出人定案）：只要求发布产物包含 ARM 包，CI 已逐平台核对并上传** |
| FNOS-045 | [应用与插件多语言支持](/tests/FNOS-045-app-plugin-i18n) | [PLAN-FNOS-045](/plans/PLAN-FNOS-045-app-plugin-i18n) | 通过 | 19 条用例：18 通过 / 1 覆盖不全。应用侧 `check --i18n` 通过（9 种语言 × 46 键、占位符全部可解析）、构建产物含 9 个语言文件；插件侧 42 份字典齐全且键集合由类型强制；语言同步 9 条 + 语言包 6 条单测全绿；**真机（x86_64，v7.1.0）九种语言显示与切换正常**，先设语言再安装时安装向导文案正确（向导在安装那一刻取值）。应用中心名称与描述已随语言变化；ARM64 按提出人要求不做真机验收 |
| FNOS-047 | [OpenCode 套餐归属过滤与额度排序](/tests/FNOS-047-opencode-plan-entitlement) | [PLAN-FNOS-047](/plans/PLAN-FNOS-047-opencode-plan-entitlement) | 通过（双客户端） | 43 条用例全部通过（0 失败 / 0 阻塞 / 0 未执行），TC-012/018/027/028 在 DSH Web 与 DSH Desktop 各执行一次：套餐识别「Go · Console 套餐接口」、整侧过滤后 30 条纯 go 侧且选择器一致、额度降序与官方表逐项一致、未知套餐按 Go 口径；亮/暗主题对比度 9.25:1 与 13.34:1 达标。BUG-01（免费压过额度）为评审期修复，BUG-02（上游新上架免费模型沉底）为线上验收后发现并修复，两者均有回归用例锁定 |
| FNOS-048 | [OpenCode 登录授权页自动打开](/tests/FNOS-048-opencode-auto-authorize) | [PLAN-FNOS-048](/plans/PLAN-FNOS-048-opencode-auto-authorize) | 通过（待界面目视） | 15 条用例全部通过（0 失败 / 0 阻塞 / 0 未执行）：浏览器与 Desktop 两条开窗路径各有用例，Desktop 的 `null` 句柄语义单独钉住；真实上游实测授权地址自带 `user_code`；BUG-01（开窗未防御抛错）、BUG-02（复制失败文案错配）均为执行期发现并修复 |
| FNOS-049 | [把 Codex Auth 与 Failover Search 移出 FPK 内置清单](/tests/FNOS-049-unbundle-plugins) | [PLAN-FNOS-049](/plans/PLAN-FNOS-049-unbundle-plugins) | 通过（待真机升级验证） | 10 条用例全部通过：清单只含 fnos 与 dshmarket、白名单收敛、FPK 产物不再内置两个插件；两插件仍在 npm 与市场索引；升级不卸载清单外插件由代码语义与既有用例保证 |
| FNOS-050 | [fnOS 插件「依赖修复」](/tests/FNOS-050-dependency-repair) | [PLAN-FNOS-050](/plans/PLAN-FNOS-050-dependency-repair) | 部分通过（待真机） | 21 条用例 19 条通过、2 条真机写操作待执行：诊断只读性、清单外包不误判、可重建产物守卫、同源校验均已覆盖；BUG-01（断言用 filter 迁就实现）已修复 |
| FNOS-051 | [模型思考能力与上下文对齐真实接口](/tests/FNOS-051-opencode-capability-alignment) | [PLAN-FNOS-051](/plans/PLAN-FNOS-051-opencode-capability-alignment) | 通过（待界面目视） | 11 条用例全部通过：账号清单 30/30 覆盖、`kimi-k3.1-pro` 实测 310,093 tokens、三档 reasoning 长度递增、toggle 型全 null；BUG-01（supported:false 误判）、BUG-02（测试取错 plan 条目）均修复 |
| FNOS-054 | [侧栏底部飞牛 OS 入口与独立浏览器页面能力对齐](/tests/FNOS-054-fnos-footer-entry-standalone) | 部分通过 | 30 条用例：包级全部通过（插件 748 条、网关 182 条）；本地 DSH Web 用槽位探针实测入口渲染；真机全项未执行，授权回调链路待真机确认 |

| FNOS-053 | [拦截官方账号登录，改为粘贴回调地址完成授权](/tests/FNOS-053-account-login-callback-relay) | 部分通过 | 17 条用例：16 条通过（13 条单测 + 3 条真机）；换码闭环需真实账号，未执行 |
| FNOS-055 | [安装向导移除失效的 npm 镜像源](/tests/FNOS-055-invalid-npm-mirror-removal) | [PLAN-FNOS-055](/plans/PLAN-FNOS-055-invalid-npm-mirror-removal) | 部分通过 | 20 条用例：16 条通过 / 4 条真机未执行。网关 188 条、CLI 163 条全绿；三份向导 6 个选项、升级默认空值与按场景回退、归一键与接线、x86 FPK 产物校验通过；真实 NAS 全新安装、旧值升级自愈、失败提示与升级留空待 FPK 后补测 |

| FNOS-057 | [DSH 0.2.2-rc.5 基线升级](/tests/FNOS-057-dsh-022-rc5-adaptation) | 通过 | 33 条用例全部通过。基线承载处三处同步（389 处 rc.5）、改写函数级守卫（含 allowBuilds 不被覆盖）、变异验证、七插件锚定、安装期补丁三锚点；Failover Search 在单元/Web/Desktop 三端确认可用；真实 NAS 上应用 8.3.0 + 基线 rc.5 三处对齐，iframe 下会话头部单菜单、分割线、官方箭头图标与飞牛设置四分组均通过 |

| FNOS-060 | [移动端「智能搜索」按钮只显示图标](/tests/FNOS-060-mobile-icon-only-search-toggle) | [PLAN-FNOS-060](/plans/PLAN-FNOS-060-mobile-icon-only-search-toggle) | 部分通过（DSH Web 通过） | 15 条用例：包级与产物级 10 条通过（插件 22 文件 237 条全绿、typecheck/构建通过），**DSH Web 4 条通过**（移动 UA 390×844 实测图标态 28×28、无文案节点、图标与按钮同心，点击 `toggle-set` 200 且两态翻转，桌面视口 86×28 带文案，CSSOM 确认图标态规则进页面，控制台无报错）；DSH Desktop 1 条待执行（插件兼容基线要求双客户端） |
| FNOS-061 | [平台账号备注名示例跟随序号](/tests/FNOS-061-account-label-placeholder-index) | [PLAN-FNOS-061](/plans/PLAN-FNOS-061-account-label-placeholder-index) | 部分通过（DSH Web 通过） | 8 条用例：包级 5 条通过（模板占位符、渲染序号、两位数边界、两处接线），DSH Web 3 条通过（2 个账号时新增行提示第 3 个、编辑第 2 行提示 `-2`、key placeholder 未受影响）；DSH Desktop 走查待执行 |
| FNOS-062 | [OpenCode 模型目录精简提示与刷新入口](/tests/FNOS-062-opencode-catalog-actions-cleanup) | [PLAN-FNOS-062](/plans/PLAN-FNOS-062-opencode-catalog-actions-cleanup) | 部分通过（DSH Web 通过） | 13 条用例：包级 5 条通过（告警与套餐提示源码移除、九语言键集合、loading 接线），DSH Web 8 条通过（无「目录提示」/「当前套餐」、搜索栏右侧 24×24 图标按钮、header 无刷新、点击 `POST /catalog/refresh` 200、Tooltip 与 `aria-label` 为「刷新」、账号卡套餐信息保留）；DSH Desktop 走查待执行 |
| FNOS-063 | [OpenCode Go 模型目录改用官方 limits 口径](/tests/FNOS-063-opencode-go-limits-catalog) | [PLAN-FNOS-063](/plans/PLAN-FNOS-063-opencode-go-limits-catalog) | 部分通过（DSH Web 通过） | 15 条用例：包级 11 条通过（chat 过滤、31 条、完整官方倒序、公式、三档、清单价、上下文/思考回归），DSH Web 3 条通过（31 条、∞ 置顶、Kimi K3 末尾、额度与能力抽查）；1 条差异：Gemini 4 Argon 插件 283 / 页面 566（API 计费价 4/20 vs 页面促销价 2/10）；DSH Desktop 待执行 |

| FNOS-065 | [插件路由同源判定误拒修复](/tests/FNOS-065-plugin-route-origin-trust) | [PLAN-FNOS-065](/plans/PLAN-FNOS-065-plugin-route-origin-trust) | 部分通过 | 13 条用例：包级 11 条通过（网关改写后放行、转发头不参与、转发头洗白拒绝、cross-site 优先拒绝、回环直连、https 直连；OpenCode 21 文件 384 条、ZCode 16 文件 171 条、Codex Auth 22 文件 139 条全绿，typecheck / eslint / tsdown 通过），本地实例 1 条通过（带转发头的 `POST /auth/logout` 200，外部 Origin 与 cross-site 403）；1 条真实 fnOS 远程域名退出登录待执行 |
| FNOS-066 | [DSH 0.3.0-rc.1 基线升级](/tests/FNOS-066-dsh-030-rc1-adaptation) | [PLAN-FNOS-066](/plans/PLAN-FNOS-066-dsh-030-rc1-adaptation) | 部分通过（DSH Web 交互通过） | 74 条用例：70 条通过（基线承载处、七插件锚定、依赖与接口迁移、attachment-local 三锚点、全仓 typecheck、2614 条单测、`check --all`、文档站与 FPK 构建；DSH Web 与 DSH Desktop 真实交互、OpenCode 会话、Failover 联网搜索、Codex/ZCode 详情、Midscene 桥接、fnOS 复制 Session ID 与日志导出、真实 NAS 升级安装与热替换、头部菜单去重与顺序对齐、连接器相对资源前缀修复、飞牛设置四页签与网关反代卡片真机交互、WS/SSE 转发、自动识别生命周期、授权目录增删、/fn 引用、导出到 NAS、npm 源切换），2 条未通过（Codex/ZCode 会话受上游账号额度或配置限制），0 条待执行（真实 fnOS NAS 升级安装已通过） |
| FNOS-067 | [DSH 0.3.0-rc.2 基线升级](/tests/FNOS-067-dsh-030-rc2-adaptation) | [PLAN-FNOS-067](/plans/PLAN-FNOS-067-dsh-030-rc2-adaptation) | 通过 | 29 条用例全部通过：基线承载、cua-bundle 清理、2625 条单测、`check --all`、DSH Web / DSH Desktop 六个非 fnOS 插件真实交互、真实 fnOS NAS 升级 9.0.7 与 fnOS 插件四页签/复制 Session ID/主题缓存 |
| FNOS-068 | [插件发布 latest 与 next 同指最新版本](/tests/FNOS-068-publish-latest-next-same-version) | [PLAN-FNOS-068](/plans/PLAN-FNOS-068-publish-latest-next-same-version) | 通过 | 8 条用例全部通过：包级 7 条（发布后 latest/next 同指、仅 pnpm CLI、鉴权自检、同步失败降级警告、未登录不发包、发布失败抛出、全仓检查）；真实发布 1 条（七个插件 10.0.1 的 latest 与 next 均为 10.0.1，engines.dsh 为 0.3.0-rc.2） |
| FNOS-069 | [DSH Web 运行参数统一管理](/tests/FNOS-069-dsh-web-runtime-settings) | [PLAN-FNOS-069](/plans/PLAN-FNOS-069-dsh-web-runtime-settings) | 通过 | 29 条用例全部通过：配置解析与探测、控制路由与失败回退、真实子进程 reconfigure、插件客户端与九语言契约，以及真实 fnOS NAS 从 10.0.1 逐级升级到 10.1.2 的向导、默认值、菜单校验/保存生效/回退/恢复默认与升级保留配置 |
| FNOS-070 | [DSH Web 参数菜单反馈迭代](/tests/FNOS-070-dsh-web-settings-feedback) | [PLAN-FNOS-070](/plans/PLAN-FNOS-070-dsh-web-settings-feedback) | 待执行 | 34 条用例待执行（信任统一、全量参数/TLS、保留与多网段、真实回填、Toast/loading/样式、通道显示、真机验收） |
| FNOS-071 | [修改监听地址/端口后官方账号登录回调仍可用](/tests/FNOS-071-account-login-relay-non-loopback) | [PLAN-FNOS-071](/plans/PLAN-FNOS-071-account-login-relay-non-loopback) | 通过 | 包级 64 文件 / 1007 条通过；真实 NAS 10.1.6 验证非回环监听、改端口、TLS 下登录发起与中继到达官方监听器及取消清理；真实账号完整授权闭环待用户确认，会话日志导出到 NAS 真机界面未验证 |
| FNOS-072 | [授权目录选择组件与 Web 参数交互优化](/tests/FNOS-072-web-params-and-authorized-picker) | [PLAN-FNOS-072](/plans/PLAN-FNOS-072-web-params-and-authorized-picker) | 通过（遗留见验收记录） | 10.1.7：semi-ui 20 条、gateway 252 条、dsh-fnos 1019 条全部通过，真实 NAS 验证 TLS/下拉/DshUpload/选择器/Docker 清理；10.1.8：dsh-fnos 1021 条与全仓 27 任务通过，真实 NAS 独立浏览器页面验证授权目录列表/刷新/取消授权入口正常、添加授权/打开/新增授权入口隐藏、内嵌 iframe 不回退；NAS 证书实际读取、工作区提交、取消授权确认点击等遗留见验收记录 |
| FNOS-073 | [统一 fnOS 运行环境判定](/tests/FNOS-073-unified-fnos-environment) | [PLAN-FNOS-073](/plans/PLAN-FNOS-073-unified-fnos-environment) | 部分通过（包级） | 包级 typecheck 与 65 文件 1038 条测试通过：宏观网关判据、三态分类、异步快照与订阅、服务/组件入口静态契约；全仓 check --all 通过，10.1.9 已构建含插件的 x86 FPK；真实 NAS 的 NAS iframe、NAS App、NAS Web 独立页与非网关回归 4 条待安装后验收 |
| FNOS-074 | [运行页接口拆分与日志、实时信息 SSE 化](/tests/FNOS-074-runtime-sse-split) | [PLAN-FNOS-074](/plans/PLAN-FNOS-074-runtime-sse-split) | 待部署验收 | 包级用例 20 条通过，2 条真实 NAS 项等待用户统一部署后复核 |
| FNOS-075 | [全 Web 环境拦截飞牛设置快捷键](/tests/FNOS-075-fnos-settings-shortcut-all-environments) | [PLAN-FNOS-075](/plans/PLAN-FNOS-075-fnos-settings-shortcut-all-environments) | 部分通过（包级与本地浏览器） | 9 条包级与 4 条本地浏览器/平台模拟用例通过；4 条真实 NAS、Linux/Windows 与 Desktop 用例等待统一部署后验收 |
| FNOS-076 | [全 Web 刷新重启、授权与 Web 参数全环境可见](/tests/FNOS-076-fnos-settings-all-web-and-web-actions) | [PLAN-FNOS-076](/plans/PLAN-FNOS-076-fnos-settings-all-web-and-web-actions) | 部分通过（包级、构建与真机升级） | 35 条用例：34 条包级/静态/构建验证通过（插件 75 文件 1142 条、网关 37 文件 269 条、共享包 5 文件 21 条；10.1.21 新增 2 条用例覆盖去除「菜单配置」来源标签与对外访问地址原样保存不补尾斜杠；10.1.22 新增 4 条用例 TC-076-32..35 覆盖可信访问地址多行输入/placeholder/九语言文案、按行拼英文逗号提交、对外访问地址域名端口覆盖检查与确认补充）；10.1.19 已在真实 x86 NAS 应用中心从 10.1.18 升级并复验 TLS 来源与托管路径，10.1.20/10.1.21/10.1.22 真机升级复验、NAS 授权目录实际选文件替换、非中文语言界面、只选文件夹过滤、非网关直连页面与其余真实环境项待补验 |
| FNOS-077 | [飞牛设置菜单更名与高级设置新增出向反向代理](/tests/FNOS-077-fnos-settings-toolbox-rename-outbound-proxy) | [PLAN-FNOS-077](/plans/PLAN-FNOS-077-fnos-settings-toolbox-rename-outbound-proxy) | 通过（包级；真机待验收） | 13 条用例：TC-077-01~11、TC-077-13 包级/静态/构建通过（插件 78 文件 1175 条、共享包 5 文件 21 条、网关 37 文件 269 条、类型检查与构建）；TC-077-12 真实 NAS 待 10.1.24 统一部署后验收 |
新增测试用例文档先登记在本页，并在 `docs/.vitepress/config.mts` 的测试用例 sidebar 加入条目。
| FNOS-056 | [DSH 0.2.2-rc.4 插件适配与基线升级](/tests/FNOS-056-dsh-022-rc4-adaptation) | 部分通过 | 28 条用例：26 条通过 / 2 条未执行。四处基线承载处一致（含变异验证）、七插件锚定、真实 NAS 安装升级、iframe 与独立 DSH Web 双入口均通过；本轮补验更新检测、运行页真实指标、主题跟随与授权目录按设计降级均通过；`/fn` 引用、日志导出到 NAS 与 Desktop 完整走查未执行 |
