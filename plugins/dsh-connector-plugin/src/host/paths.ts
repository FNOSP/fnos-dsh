import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { agentSkillRoots } from './skill-agents.ts'

/** DSH 用户目录（DSH_HOME 优先）。 */
export function dshHomePath(...segments: string[]): string {
  const override = process.env.DSH_HOME
  const home = resolve(override !== undefined && override.length > 0 ? override : join(homedir(), '.dsh'))
  return join(home, ...segments)
}

/**
 * 插件包根目录。
 *
 * 内置专家资产随包发布在 `<package>/assets/experts`。`import.meta.url` 在源码与
 * bundle 产物里指向不同层级（`src/host/` 与 `lib/`），直接拼相对路径会在其中
 * 一种形态下指错；这里统一按 `package.json` 的位置回溯包根。
 */
export function packageRoot(): string {
  let current = dirname(fileURLToPath(import.meta.url))
  for (let depth = 0; depth < 6; depth += 1) {
    if (existsSync(join(current, 'package.json')) && existsSync(join(current, 'assets'))) return current
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return dirname(fileURLToPath(import.meta.url))
}

/** 连接器自有数据目录。 */
export function connectorHome(...segments: string[]): string {
  return dshHomePath('connector', ...segments)
}

/** 一个可安装技能的全局目录。 */
export interface SkillRoot {
  id: string
  label: string
  path: string
  defaultSelected: boolean
  /** 同一目录被多个 agent 共享时的 agent 名称。 */
  agents?: string[]
}

/**
 * 全量 agent 全局技能根矩阵。
 *
 * 目录表与 `npx skills`（vercel-labs/skills）对齐；DSH 自身的 `~/.dsh/skills`
 * 单独放在最前面。同一目录被多个 agent 共用时只保留一条，避免重复写入。
 */
export function skillRoots(): SkillRoot[] {
  return agentSkillRoots().map(root => ({
    id: root.id,
    label: root.agents.length > 1 ? `${root.agents[0]} 等 ${root.agents.length} 个 agent` : root.label,
    path: root.path,
    defaultSelected: root.defaultSelected,
    ...(root.agents.length > 1 ? { agents: root.agents } : {}),
  }))
}
