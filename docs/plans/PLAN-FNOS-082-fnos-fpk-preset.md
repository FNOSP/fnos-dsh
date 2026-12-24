---
id: PLAN-FNOS-082
title: PLAN-FNOS-082 通用飞牛 FPK 开发调试预设
description: 新增一个私有 DSH 配置 bundle，插入独立的飞牛 FPK 预设与通用 fnos-fpk 技能，安装到现有 profile 并记录验证范围。
requirement: /requirements/FNOS-082-fnos-fpk-preset
status: in-review
owner: tnnevol
planDate: 2026-12-24
targetVersion: 10.2.0
lastVerified: 2026-12-24
---

# PLAN-FNOS-082 通用飞牛 FPK 开发调试预设

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-082 |
| 对应需求 | [FNOS-082 通用飞牛 FPK 开发调试预设](/requirements/FNOS-082-fnos-fpk-preset) |
| 目标版本 | 10.2.0（新功能） |

## 设计

新增 `packages/dsh-fnos-fpk-preset`，通过 `dsh.bundle.patch` 声明只包含 `insert` 的 Cordis patch。它插入 `preset-fnos-fpk`：`id: fnos-fpk`、顺序 6，复用标准预设的完整工具配置与隔离组，只更换 persona 与 metadata，并在 skill-filesystem 的 `customSkillDirs` 中追加按声明 baseUrl 解析的包内 `skills` 目录。该路径表达式不在仓库写入开发机绝对路径；包内 `fnos-fpk` 技能通过正常的技能目录扫描发现，不与应用路径、固定设备或特定名称绑定。用户已有的 `fnnas-docs`、`fnos-cli` 技能由原环境提供，不自动安装或登录。

技能按三层组织：项目事实优先；平台依据 `fnnas-docs`/官方文档；真实 NAS 先确认目标与授权，再用包内 `fnos-cli` 的当前帮助和版本做只读检查、预演、获批安装与验证。日志诊断按范围、证据和脱敏要求执行。

## 验证策略

- 包级 Node 测试解析 YAML 与 manifest，核对预设元数据、完整插件清单、表达式、persona 的通用性和技能安全约束。
- 检查文档站索引、SDD 与构建，并核对版本和依赖锁文件变更。
- 用插件管理器安装本地包，读取运行中配置目录/插件条目验证声明加载；不把同版本重启或已有会话当作新会话界面验证。
- 不进行真实 NAS 安装或诊断：用户没有为本预设建设指定设备或授权写入。

## 风险与回滚

预设只定义新的可选行；内置行不被覆盖。回滚可移除本地 bundle 或撤销该包引用，既有会话使用原组合。技能引用外部 `fnnas-docs` 与 `fnos-cli`，缺失时会提示缺口而不臆造操作。

## 任务分解

| 任务 | 内容 | 状态 |
| --- | --- | --- |
| PLAN-FNOS-082-T01 | 实现 bundle、预设和通用技能 | 已完成 |
| PLAN-FNOS-082-T02 | 补测试、文档站与 SDD 索引 | 已完成 |
| PLAN-FNOS-082-T03 | 在 DSH profile 安装并验证声明加载；记录未验证范围 | 已完成（本地） |
| PLAN-FNOS-082-T04 | 功能提交、独立版本提交和收尾汇报 | 已完成 |

## 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-24 | 创建计划并实现本地预设。 |
| 2026-12-24 | 功能提交 `261d86c6`（通用预设、技能、测试与文档），独立版本提交 `6981ff3f` 到 10.2.0，生成仅本地的 tag `v10.2.0`，未推送。 |
