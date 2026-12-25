---
title: PLAN-FNOS-085 fnOS 目录选择器支持团队文件
description: 用共享白名单为三处 fnOS 目录选择器增加团队文件分组，完成回归、独立插件上传与真实团队目录授权验收。
id: PLAN-FNOS-085
status: in-progress
owner: tnnevol
targetVersion: 11.0.1
lastVerified: 2026-12-25
---

# PLAN-FNOS-085 fnOS 目录选择器支持团队文件

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-085 |
| 计划日期 | 2026-12-25 |
| 对应需求 | [FNOS-085 fnOS 目录选择器支持团队文件](/requirements/FNOS-085-team-file-directory-picker) |
| 实施策略 | 集中常量 + 三处调用；行为契约回归；独立 tgz 上传现有 NAS 应用 |
| 目标版本 | `11.0.1`（patch；仅本地提交与 tag） |

## 当前实现与目标设计

目前设置卡片、`pickAuthorizedDirectory` 与 `openFnosAppAuth` 各自声明五项 `sidebarGroup`。选择器只显示宿主认可且用户有访问权限的条目；确认后的回参、ACL 授权与目录持久化由既有链路负责。

目标是将 fnOS 官方 `team` 加入共享分组列表并让三处只消费这一来源。可选方案：复制三个新列表改动最小但会再次漏改；替换为另一选择器或自行实现团队文件浏览会改变权限边界且超出需求；因此采用**共享六分组清单**，在直调与异步授权回调之间保持相同顺序和语义。只生成 `@tnnevol/dsh-fnos` 独立包，使用现有应用内插件管理上传，不构建或重装 FPK。

数据流：`共用分组清单 → 设置页/共用直调/独立页系统授权 → fnOS 原生选择器（API 声明的 team 白名单，实际分组由宿主权限决定） → 既有结果与回调处理 → ACL/目录列表/工作区路径`。不复制团队数据、不在插件中保存额外授权。

## 影响范围

| 模块 | 位置 | 改动/约束 |
| --- | --- | --- |
| 分组契约 | `plugins/dsh-fnos-plugin/src/client/services/sidebar-groups.ts`（或等价独立客户端模块） | 定义单一 `string[]` 清单；仅增加 `team`，保持已有分组相对顺序；不引入宿主 SDK 执行副作用 |
| 三处接入 | `authorized-directory-picker.ts`、`app-auth.ts`、`AuthorizedDirectoriesCard.tsx` | 消费共享分组，每次取可变副本；`pickSharedFile`/`buildAppAuthUrl` 的既有调用、状态机、回调校验和目录持久化保留 |
| 回归 | 插件既有 client tests | 分组精确顺序、三入口一致性、直调与独立页授权、成功/失败/取消不改变；原有防护测试仍通过 |
| 版本与发布 | 插件/根/文档/应用 manifest 与相关现行说明由版本工具同步 | 只本地 `patch --yes` 到 11.0.1；9 语言 changelog 有本轮团队分组变更；FPK 不重打；不 npm publish、不 push |
| 真机证据 | `docs/validation/FNOS-085-nas-plugin-upload-2026-12-25.md`（日期实际） | 只上传插件 tgre；核对运行版本、源 tgz/哈希、服务重启与旧数据；用可用团队空间实测 |

## 任务分解

| 任务 | 对应需求 | 内容 | 验证 | 状态 |
| --- | --- | --- | --- | --- |
| PLAN-FNOS-085-T01 | FNOS-085-01 | 落盘需求/计划/测试与导航索引，固定团队分组在既有白名单追加 | SDD/i18n 与增量检查 | 进行中 |
| PLAN-FNOS-085-T02 | FNOS-085-01、02 | 集中共享分组并接入三处，补齐回归与用户可见版本说明 | 定向、插件类型/全量回归、差异与 ESLint | 待开始 |
| PLAN-FNOS-085-T03 | FNOS-085-03 | 独立版本 11.0.1、构建并核验唯一 fnOS 插件 tgz | 版本元数据、包内文件/哈希、无 FPK 重建、本地 tag/不推送 | 待开始 |
| PLAN-FNOS-085-T04 | FNOS-085-03、04 | 经真实应用的插件管理上传新 fnOS 插件，实测分组、授权读写、工作区可用性与保留 | Chrome MCP 页面与只读同源响应、追加证据 | 待开始 |
| PLAN-FNOS-085-T05 | FNOS-085-03、04 | 回填真机结论与 SDD/索引；仅本地提交文档，核对版本/工作树/产物 | 文档/i18n/差异检查、Git 状态 | 待开始 |

## 测试、打包、发布和回滚

- 单元与静态：插件 typecheck、选择器/授权/卡片相关定向回归、插件全量测试、受影响工具链/文档检查与 diff-check；对外只新增 `team` 显示分组，无文案、依赖、存储格式或网络协议变更。
- 打包：先用 `pnpm run build -- --plugin fnos` 构建并定位其输出 tgz；不运行带 `--fpk` 的构建。核对版本、文件名、关键 host/client 文件及完整性，并记录 SHA-256。
- 真实 NAS：先确认真实应用/DSH/fnOS 版本与可用用户权限；上传唯一的新 fnOS 插件 tgz，按平台原生加载/重启流程验证。若没有团队空间、相应权限或上传被平台拒绝，记录情况不改设备强装。
- 边界与回滚：保留旧配置、授权与数据，不修改团队文件。失败仅通过正常插件管理回装上一版已备份的原 tgz 或停止新上传的构建，不删除团队内容、不卸载应用；不把未真机验证的项记作通过。只本地版本/提交，不推/不发。
