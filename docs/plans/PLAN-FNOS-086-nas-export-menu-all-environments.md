---
title: PLAN-FNOS-086 「导出到 NAS」菜单全环境可见优化
description: 统一移除导出到 NAS 菜单的环境隐藏，按页面 base 解析插件路由，补齐真实失败反馈、回归、独立插件上传与真机验收。
id: PLAN-FNOS-086
status: completed
owner: tnnevol
targetVersion: 11.0.2
lastVerified: 2026-12-25
---

# PLAN-FNOS-086 「导出到 NAS」菜单全环境可见优化

| 项目 | 内容 |
| --- | --- |
| 计划编号 | PLAN-FNOS-086 |
| 计划日期 | 2026-12-25 |
| 对应需求 | [FNOS-086 「导出到 NAS」菜单全环境可见](/requirements/FNOS-086-nas-export-menu-all-environments) |
| 实施策略 | 解耦菜单显隐；客户端统一 base 前缀解析；补错误映射与回归；独立插件 11.0.2 上传真机 |
| 目标版本 | `11.0.2`（patch；仅本地构建独立插件 tgz，不重装 FPK） |

## 当前实现与目标设计

当前 `FnosSessionLogHeaderAction` 用 `showsFnosFileManagerEntry(environment)` 同时控制「在应用中打开」和「导出到 NAS」子项，导致无 fnOS 宿主桥的 NAS Web 独立页、直连 DSH Web 与本地 `dsh web` 看不到导出项。同时客户端 `session-log-export-client.ts` 与 `authorized-directories-client.ts` 直接 `fetch('/plugins/dsh-fnos/...')`，在 fnOS 网关独立页 `/app/<应用名>/` 下可能落到站点根而被 404。

目标：`导出到 NAS` 固定渲染；`在应用中打开` 保持宿主桥判定。新增 `resolveFnosRouteUrl(path)`：在存在 `/app/...` 网关注入 `<base>` 时基于该 base 生成同源前缀 URL，并保留查询串；非网关环境保持原相对路径。导出弹框读取目录失败与导出失败经错误映射给出权限、来源、环境不可用或通用失败的可读文案。非 fnOS 宿主没有 fnOS ACL，无法真实写入 NAS 路径；这是产品/权限边界，以真实失败提示交付而非伪成功。

```mermaid
sequenceDiagram
  participant U as 用户
  participant M as 会话更多操作菜单
  participant C as 客户端目录/导出请求
  participant H as DSH 插件宿主路由
  participant A as fnOS ACL 与授权目录
  U->>M: 点击「导出到 NAS」
  Note over M: 变更点：不再按宿主桥隐藏，所有 DSH Web 可见
  M->>C: 打开目录弹框并请求列举
  C->>H: base 前缀 + /plugins/dsh-fnos/authorized-directories/entries
  H->>A: 校验授权根与当前用户 ACL
  alt 有权限
    A-->>H: 目录条目
    H-->>C: 200 entries
    C-->>U: 显示目录树并允许导出
  else 无权限或非 fnOS 宿主
    A-->>H: 403/503 或环境缺失
    H-->>C: JSON error code
    C-->>U: 可读失败原因，不假成功
  end
```

## 影响范围

| 模块 | 位置 | 改动/约束 |
| --- | --- | --- |
| 菜单组件 | `plugins/dsh-fnos-plugin/src/components/FnosSessionLogHeaderAction.tsx` | `nas` 子项固定显示；保留下载层级、图标、移动端 tooltip；权限/环境失败文案经映射显示 |
| 路由地址解析 | `plugins/dsh-fnos-plugin/src/client/services/fnos-route-url.ts` | 新增纯函数，仅 `/app/` 网关 base 解析，保留 query，非网关原路径 |
| 客户端请求 | `authorized-directories-client.ts`、`session-log-export-client.ts` | 统一使用 `resolveFnosRouteUrl`；不改响应解析与请求体 |
| 错误映射 | `session-log-nas-errors.ts` | 区分 permissionDenied、unavailable、originNotTrusted 与通用失败；不泄露敏感信息 |
| 测试 | `tests/client/nas-export-menu-routes.spec.ts`、`config-dialog.spec.ts`、`menu-loading-states.spec.ts` | 菜单显隐、URL 解析、请求路径、错误映射；保持既有 1209+ 条回归 |
| 版本与文档 | `package.json`、插件/应用/文档版本、九语言 changelog、需求/计划/测试/验收 | patch 到 11.0.2；只构建独立插件，不重打 FPK、不推送/发布 |

## 任务分解

| 任务 | 对应需求 | 内容 | 验证 | 状态 |
| --- | --- | --- | --- | --- |
| PLAN-FNOS-086-T01 | FNOS-086-01、02 | 新增需求/计划/测试与索引，明确全环境可见与真实权限边界 | SDD/i18n/文档构建 | 完成（三份规格与索引/侧栏已登记；SDD 84/84/73 与 i18n 9 语言通过；文档站构建通过） |
| PLAN-FNOS-086-T02 | FNOS-086-01、02、03 | 放开菜单显隐，统一目录/导出按 base 解析，补错误映射 | 定向 + 插件全量类型/测试 | 已完成（插件 83 文件 1216 条、typecheck 通过） |
| PLAN-FNOS-086-T03 | FNOS-086-03 | 更新应用/插件文档与九语言 changelog，回填测试记录 | SDD/i18n/差异检查 | 完成（九语言 changelog 保留上一轮并追加导出变化；`docs/plugins/dsh-fnos.md` 与插件 README 更新；测试与验收记录回填） |
| PLAN-FNOS-086-T04 | FNOS-086-04 | patch 到 11.0.2，构建独立 fnOS 插件 tgz，上传真实 NAS 应用内验证 | 版本提交、prod tgz 哈希、真实 NAS 菜单/独立页/导出回执 | 完成（提交 `f4429255` 与本地 tag `v11.0.2`；tgz 1,242,295 字节 SHA-256 `6681abf1…2c33`；真实应用内安装启用 11.0.2，网关独立页可见并两次导出 20,683 字节 ZIP，菜单与入口保留） |

## 测试、打包、发布和回滚

- 单元/静态：新增 URL、导出请求与错误映射回归，运行插件 typecheck 与全量 vitest；全仓 typecheck/test、SDD/i18n/文档构建与差异检查按最终范围执行。
- 独立产物：`pnpm run version -- patch --yes` 生成 11.0.2 本地版本提交与 tag，再生产插件 tgz；核对包名/版本/引擎/兼容清单/关键 host 与 client 文件及 SHA-256；不构建新 FPK。
- 真实 NAS：经应用内「添加插件」上传 `/vol2/1000/fnos-fpk/tnnevol-dsh-fnos-11.0.2.tgz` 安装启用；刷新应用确认加载新客户端；在 fnOS 应用入口与网关独立页打开菜单并核对「导出到 NAS」可见；确认目录列举/导出路由带 `/app/fn-deepseek-harness/` 前缀，对真实授权目录完成一次导出并核对返回路径；无权限/非 fnOS 宿主不声称成功。
- 回滚：仅通过真实应用内插件管理重新上传上一版 11.0.1 原 tgz；不清空数据、不卸载应用、不改 NAS 状态。仅本地提交与本地 tag，不推送、不发布 npm。

## 执行结论

实现提交 `86f83923`（含规格与测试），本地版本提交 `f4429255`（tag `v11.0.2`）。插件 typecheck 与全量 vitest（83 文件、1216 条）通过；文档 SDD/i18n 与文档构建通过；全仓 typecheck 12/12 通过。全仓 test 在 `@tnnevol/fnos-gateway` 并行运行时 `web-process.spec.ts` 的先后两次不同时序用例失败（一次 `start` 返回 error，一次并发计数为 0）；该文件单独运行 8/8 通过、网关包单独全量运行仍出现 1 条并发时序失败，判定为与本次插件改动无直接关系的外部/既有测试稳定性问题，记录而不声称全仓 test 通过。真实 NAS 验收细节见 [FNOS-086 11.0.2 真机记录](/validation/FNOS-086-nas-export-11.0.2-2026-12-25)。
