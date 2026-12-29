import { homedir } from 'node:os'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

/** 技能目录所属的基准目录。 */
type BaseKey = 'home' | 'config' | 'claude' | 'autohand' | 'vibe' | 'hermes' | 'grok' | 'reasonix' | 'openclaw'

interface AgentDefinition {
  id: string
  name: string
  base: BaseKey
  path: string
}

/**
 * `npx skills`（vercel-labs/skills）支持的 agent 全局技能目录。
 *
 * 表来自 skills CLI 的 `src/agents/definitions.ts`（2026-12-04 核对）；只收
 * 有全局技能目录的 agent。DSH 自身不在该表中，单独放在最前面。
 */
const AGENTS: AgentDefinition[] = [
  { id: "aider-desk", name: "AiderDesk", base: "home", path: ".aider-desk/skills" },
  { id: "amp", name: "Amp", base: "config", path: "agents/skills" },
  { id: "antigravity", name: "Antigravity", base: "home", path: ".gemini/config/skills" },
  { id: "antigravity-cli", name: "Antigravity CLI", base: "home", path: ".gemini/config/skills" },
  { id: "astrbot", name: "AstrBot", base: "home", path: ".astrbot/data/skills" },
  { id: "autohand-code", name: "Autohand Code CLI", base: "autohand", path: "skills" },
  { id: "augment", name: "Augment", base: "home", path: ".augment/skills" },
  { id: "bob", name: "IBM Bob", base: "home", path: ".bob/skills" },
  { id: "claude-code", name: "Claude Code", base: "claude", path: "skills" },
  { id: "openclaw", name: "OpenClaw", base: "openclaw", path: "" },
  { id: "cline", name: "Cline", base: "home", path: ".agents/skills" },
  { id: "codearts-agent", name: "CodeArts Agent", base: "home", path: ".codeartsdoer/skills" },
  { id: "codebuddy", name: "CodeBuddy", base: "home", path: ".codebuddy/skills" },
  { id: "codemaker", name: "Codemaker", base: "home", path: ".codemaker/skills" },
  { id: "codestudio", name: "Code Studio", base: "home", path: ".codestudio/skills" },
  { id: "codex", name: "Codex", base: "home", path: ".agents/skills" },
  { id: "command-code", name: "Command Code", base: "home", path: ".commandcode/skills" },
  { id: "continue", name: "Continue", base: "home", path: ".continue/skills" },
  { id: "cortex", name: "Cortex Code", base: "home", path: ".snowflake/cortex/skills" },
  { id: "crush", name: "Crush", base: "home", path: ".config/crush/skills" },
  { id: "cursor", name: "Cursor", base: "home", path: ".cursor/skills" },
  { id: "deepagents", name: "Deep Agents", base: "home", path: ".deepagents/agent/skills" },
  { id: "devin", name: "Devin for Terminal", base: "config", path: "devin/skills" },
  { id: "dexto", name: "Dexto", base: "home", path: ".agents/skills" },
  { id: "droid", name: "Droid", base: "home", path: ".factory/skills" },
  { id: "firebender", name: "Firebender", base: "home", path: ".firebender/skills" },
  { id: "forgecode", name: "ForgeCode", base: "home", path: ".forge/skills" },
  { id: "fx", name: "fx", base: "home", path: ".agents/skills" },
  { id: "gemini-cli", name: "Gemini CLI", base: "home", path: ".gemini/skills" },
  { id: "github-copilot", name: "GitHub Copilot", base: "home", path: ".copilot/skills" },
  { id: "goose", name: "Goose", base: "config", path: "goose/skills" },
  { id: "grok", name: "Grok Build", base: "grok", path: "skills" },
  { id: "hermes-agent", name: "Hermes Agent", base: "hermes", path: "skills" },
  { id: "inference-sh", name: "inference.sh", base: "home", path: ".inferencesh/skills" },
  { id: "jazz", name: "Jazz", base: "home", path: ".jazz/skills" },
  { id: "junie", name: "Junie", base: "home", path: ".junie/skills" },
  { id: "iflow-cli", name: "iFlow CLI", base: "home", path: ".iflow/skills" },
  { id: "kilo", name: "Kilo Code", base: "home", path: ".kilo/skills" },
  { id: "kimchi", name: "Kimchi", base: "home", path: ".config/kimchi/harness/skills" },
  { id: "kimi-code-cli", name: "Kimi Code CLI", base: "home", path: ".agents/skills" },
  { id: "kiro-cli", name: "Kiro CLI", base: "home", path: ".kiro/skills" },
  { id: "kode", name: "Kode", base: "home", path: ".kode/skills" },
  { id: "lingma", name: "Lingma", base: "home", path: ".lingma/skills" },
  { id: "loaf", name: "Loaf", base: "home", path: ".agents/skills" },
  { id: "mcpjam", name: "MCPJam", base: "home", path: ".mcpjam/skills" },
  { id: "minimax-code", name: "MiniMax Code", base: "home", path: ".minimax/skills" },
  { id: "mistral-vibe", name: "Mistral Vibe", base: "vibe", path: "skills" },
  { id: "moxby", name: "Moxby", base: "home", path: ".moxby/skills" },
  { id: "mux", name: "Mux", base: "home", path: ".mux/skills" },
  { id: "opencode", name: "OpenCode", base: "config", path: "opencode/skills" },
  { id: "openhands", name: "OpenHands", base: "home", path: ".openhands/skills" },
  { id: "ona", name: "Ona", base: "home", path: ".ona/skills" },
  { id: "pi", name: "Pi", base: "home", path: ".agents/skills" },
  { id: "posit-assistant", name: "Posit Assistant", base: "home", path: ".posit/assistant/skills" },
  { id: "qoder", name: "Qoder", base: "home", path: ".qoder/skills" },
  { id: "qoder-cn", name: "Qoder CN", base: "home", path: ".qoder-cn/skills" },
  { id: "qwen-code", name: "Qwen Code", base: "home", path: ".qwen/skills" },
  { id: "replit", name: "Replit", base: "config", path: "agents/skills" },
  { id: "reasonix", name: "Reasonix", base: "reasonix", path: "skills" },
  { id: "rovodev", name: "Rovo Dev", base: "home", path: ".rovodev/skills" },
  { id: "roo", name: "Roo Code", base: "home", path: ".roo/skills" },
  { id: "sarvam-code", name: "Sarvam Code", base: "home", path: ".agents/skills" },
  { id: "tabnine-cli", name: "Tabnine CLI", base: "home", path: ".tabnine/agent/skills" },
  { id: "terramind", name: "Terramind", base: "home", path: ".terramind/skills" },
  { id: "tinycloud", name: "Tinycloud", base: "home", path: ".tinycloud/skills" },
  { id: "trae", name: "Trae", base: "home", path: ".trae/skills" },
  { id: "trae-cn", name: "Trae CN", base: "home", path: ".trae-cn/skills" },
  { id: "warp", name: "Warp", base: "home", path: ".agents/skills" },
  { id: "windsurf", name: "Windsurf", base: "home", path: ".codeium/windsurf/skills" },
  { id: "zed", name: "Zed", base: "home", path: ".agents/skills" },
  { id: "zcode", name: "ZCode", base: "home", path: ".zcode/skills" },
  { id: "zencoder", name: "Zencoder", base: "home", path: ".zencoder/skills" },
  { id: "zenflow", name: "Zenflow", base: "home", path: ".zencoder/skills" },
  { id: "neovate", name: "Neovate", base: "home", path: ".neovate/skills" },
  { id: "pochi", name: "Pochi", base: "home", path: ".pochi/skills" },
  { id: "adal", name: "AdaL", base: "home", path: ".adal/skills" },
  { id: "universal", name: "Universal", base: "config", path: "agents/skills" },
]

/** 一条可安装/可扫描的技能根。 */
export interface AgentSkillRoot {
  id: string
  label: string
  path: string
  /** 同一目录被多个 agent 共享时，记录共享者名称。 */
  agents: string[]
  defaultSelected: boolean
}

function configHome(): string {
  const xdg = process.env.XDG_CONFIG_HOME?.trim()
  return xdg !== undefined && xdg.length > 0 ? xdg : join(homedir(), '.config')
}

function openclawHome(): string {
  const home = homedir()
  for (const name of ['.openclaw', '.clawdbot', '.moltbot']) {
    if (existsSync(join(home, name))) return join(home, name, 'skills')
  }
  return join(home, '.openclaw', 'skills')
}

function baseDirectory(base: BaseKey): string {
  switch (base) {
    case 'home': return homedir()
    case 'config': return configHome()
    case 'claude': return process.env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), '.claude')
    case 'autohand': return process.env.AUTOHAND_HOME?.trim() || join(homedir(), '.autohand')
    case 'vibe': return process.env.VIBE_HOME?.trim() || join(homedir(), '.vibe')
    case 'hermes': return process.env.HERMES_HOME?.trim() || join(homedir(), '.hermes')
    case 'grok': return process.env.GROK_HOME?.trim() || join(homedir(), '.grok')
    case 'reasonix': return process.env.REASONIX_HOME?.trim() || join(homedir(), '.reasonix')
    case 'openclaw': return openclawHome()
  }
}

/** 返回按目录去重后的全局技能根。 */
export function agentSkillRoots(): AgentSkillRoot[] {
  const roots = new Map<string, AgentSkillRoot>()
  const add = (id: string, label: string, path: string, defaultSelected: boolean) => {
    const existing = roots.get(path)
    if (existing !== undefined) {
      existing.agents.push(label)
      // 同一目录被多个 agent 共享时，只要任一 agent 需要默认安装，就保持默认。
      existing.defaultSelected = existing.defaultSelected || defaultSelected
      return
    }
    roots.set(path, { id, label, path, agents: [label], defaultSelected })
  }
  // 默认安装位置回退到 DSH 自己的技能根；其它 agent 根仍可扫描/展示。
  add('dsh', 'DSH', join(process.env.DSH_HOME?.trim() || join(homedir(), '.dsh'), 'skills'), true)
  for (const agent of AGENTS) {
    const path = agent.base === 'openclaw' ? openclawHome() : join(baseDirectory(agent.base), agent.path)
    add(agent.id, agent.name, path, false)
  }
  return [...roots.values()]
}
