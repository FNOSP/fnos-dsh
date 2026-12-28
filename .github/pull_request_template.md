## 变更说明

- 变更类型：<!-- 新功能 / 行为修复 / 安全或依赖 / 构建发布 / 文档或格式 -->
- backlog 任务：<!-- 关联的 backlog 任务 ID，例如 TASK-001；不适用时说明原因 -->
- 需求/计划/测试用例编号：<!-- FNOS-### / PLAN-FNOS-###；纯文档或豁免项说明原因，详见 backlog/docs/开发/sdd-workflow.md -->

## 变更检查

- [ ] 已在 backlog 任务中记录描述、进度与验收结果，并引用对应 SDD 文档。
- [ ] 新增或修改的用户行为已在 `backlog/docs/需求/` 与 `backlog/docs/计划/` 更新验收条件与实施方案；计划任务完成后在 `backlog/docs/测试/` 回填测试用例。
- [ ] 未回改状态为「已完成」的历史需求与计划；后续变更写入当前开发中的文档。
- [ ] `backlog/docs/` 内互链使用 backlog 文档路由（见 `backlog/docs/开发/doc-links-spec.md`），无 VitePress 根路径或文件相对路径残留。
- [ ] 已说明数据、权限、升级兼容和回滚影响。

## 验证

- [ ] `pnpm run check -- --all`（含 `check --sdd`）
- [ ] `pnpm run docs:build`（主仓公开文档有变更时）
- [ ] 已运行相关插件测试、typecheck、build 或 FPK 构建。
- [ ] 已记录真实 fnOS NAS 验收状态；未验收时明确标记为待验收。

## 备注

<!-- 说明未完成项、环境限制、失败日志或后续任务。 -->
