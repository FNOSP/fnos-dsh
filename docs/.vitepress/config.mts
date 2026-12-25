import { defineConfig } from 'vitepress'
import type { MarkdownOptions } from 'vitepress'
import { back2topPlugin } from 'vitepress-plugin-back2top'
import packageJson from '../package.json'

// markdown.config 回调的参数类型：从 MarkdownOptions['config'] 推导，与
// defineConfig 的 markdown 字段同源，vitepress 升级时类型自动跟随。
type MarkdownConfig = NonNullable<MarkdownOptions['config']>
type MarkdownIt = Parameters<MarkdownConfig>[0]

/**
 * vite 双实例垫片。
 *
 * vitepress 与 vitepress-plugin-back2top 各自 `import { PluginOption } from 'vite'`，
 * pnpm 按 peer 组合解析出两份 vite（@types/node 22 / 26 两个副本），两个 `Plugin`
 * 因 `apply` 回调的 `UserConfig` 来源不同而互不兼容。任何 vite 插件都有 `name`，
 * 收敛成结构化类型后两侧均可赋值；运行时对象原样传递，vite 的真实检查不受影响。
 */
type StructuredVitePlugin = { name: string } & Record<string, unknown>
const asVitePlugin = (plugin: StructuredVitePlugin): StructuredVitePlugin => plugin

const repositoryName = process.env.GITHUB_REPOSITORY?.split('/')[1] || 'fn-os-apps'
const base = process.env.DOCS_BASE || (process.env.GITHUB_ACTIONS === 'true' ? `/${repositoryName}/` : '/')

const markStatusTableColumns = (md: MarkdownIt) => {
  md.core.ruler.after('block', 'status-table-columns', (state) => {
    const { tokens } = state

    for (let tableStart = 0; tableStart < tokens.length; tableStart += 1) {
      if (tokens[tableStart].type !== 'table_open') continue

      const tableEnd = tokens.findIndex((token, index) => index > tableStart && token.type === 'table_close')
      if (tableEnd === -1) continue

      let headerColumn = 0
      let statusColumn = -1

      for (let index = tableStart + 1; index < tableEnd; index += 1) {
        const token = tokens[index]
        if (token.type === 'thead_close') break
        if (token.type !== 'th_open') continue

        const content = tokens[index + 1]?.type === 'inline' ? tokens[index + 1].content.trim() : ''
        if (content === '状态') statusColumn = headerColumn
        headerColumn += 1
      }

      if (statusColumn === -1) {
        tableStart = tableEnd
        continue
      }

      let cellColumn = 0
      for (let index = tableStart + 1; index < tableEnd; index += 1) {
        const token = tokens[index]
        if (token.type === 'tr_open') cellColumn = 0
        if (token.type !== 'th_open' && token.type !== 'td_open') continue

        if (cellColumn === statusColumn) token.attrJoin('class', 'status-column')
        cellColumn += 1
      }

      tableStart = tableEnd
    }
  })
}

/**
 * 给每个表格套一层滚动容器。
 *
 * 表格需要同时满足两件事：宽度撑满正文栏，且列也跟着撑满（不留右侧空白）；
 * 列很多时又要在表格内部横向滚动而不是撑破正文栏。
 *
 * 这两件事无法用单个元素的 CSS 同时做到：
 *
 * - `display: block` 的表格能在自身内部滚动，但它不是表格布局，`width: 100%`
 *   只撑开盒子，列仍按内容宽度排列，右侧留出空白。
 * - `display: table` 的表格列会随容器撑满，但它自身不能滚动；内容超宽时会把
 *   整页撑出横向滚动条。
 *
 * 因此把表格包进一层容器：外层 `overflow-x: auto` 负责滚动，内层保持
 * `display: table` 与 `width: 100%` 负责撑满。
 */
const wrapTablesForScroll = (md: MarkdownIt) => {
  md.core.ruler.after('block', 'wrap-tables-for-scroll', (state) => {
    const { tokens } = state

    for (let index = tokens.length - 1; index >= 0; index -= 1) {
      if (tokens[index].type !== 'table_open') continue

      const closeIndex = tokens.findIndex((token, i) => i > index && token.type === 'table_close')
      if (closeIndex === -1) continue

      const open = new state.Token('html_block', '', 0)
      open.content = '<div class="docs-table-scroll">'
      const close = new state.Token('html_block', '', 0)
      close.content = '</div>'

      tokens.splice(closeIndex + 1, 0, close)
      tokens.splice(index, 0, open)
    }
  })
}

const configureMarkdown = (md: MarkdownIt) => {
  markStatusTableColumns(md)
  wrapTablesForScroll(md)
}

const appItems = [
  { text: 'DeepSeek Harness', link: '/apps/fn-deepseek-harness' },
  { text: '应用适配说明', link: '/apps/adaptation' }
]

// 三个 Semi UI 条目的性质不同，命名需能区分：
// 「共享包」可被插件依赖，另两个分别是文档站预览页与运行时展示插件。
const pluginItems = [
  { text: '插件总览', link: '/plugins/' },
  { text: '飞牛 FPK 开发预设', link: '/plugins/dsh-fnos-fpk-preset' },
  { text: 'dsh-fnos', link: '/plugins/dsh-fnos' },
  { text: 'dsh-codex-auth', link: '/plugins/dsh-codex-auth' },
  { text: 'dsh-opencode', link: '/plugins/dsh-opencode' },
  { text: 'dsh-zcode', link: '/plugins/dsh-zcode' },
  { text: 'dsh-failover-search', link: '/plugins/dsh-failover-search' },
  { text: 'dsh-midscene', link: '/plugins/dsh-midscene' },
  { text: 'DSH 0.2.1 新增能力支持结论', link: '/plugins/dsh-021-capabilities' },
  { text: '插件市场索引', link: '/plugins/market' }
]

const sharedUiItems = [
  { text: 'DSH Semi UI 共享包', link: '/plugins/dsh-semi-ui' },
  { text: '组件预览（文档站）', link: '/plugins/semi-ui' },
  { text: '组件总览（展示插件）', link: '/plugins/dsh-semi-ui-showcase' }
]

// `/apps/` 与 `/plugins/` 路由共用同一组条目，避免维护两份菜单。
const appSidebar = [
  {
    text: '应用文档',
    items: appItems
  },
  {
    text: 'Harness 插件',
    items: pluginItems
  },
  {
    text: '共享 UI',
    items: sharedUiItems
  }
]

// 「开始使用」和「章程规范」并入「开发指南」作为前两个子模块；`/guide/`、
// `/charter/` 路由仍可直达，因此复用同一组 sidebar，避免出现重复菜单。
const gettingStartedItems = [
  { text: '快速开始', link: '/guide/quick-start' },
  { text: '仓库结构', link: '/guide/repository-structure' },
  { text: '从电脑上传 FPK 到 NAS 并安装', link: '/guide/nas-fpk-install' },
  { text: '热替换 NAS 上的插件包', link: '/guide/nas-plugin-hot-deploy' }
]

const charterItems = [
  { text: 'SDD 维护规范', link: '/charter/sdd-workflow' },
  { text: '需求文档规范', link: '/charter/requirements-spec' },
  { text: '计划文档规范', link: '/charter/plans-spec' },
  { text: '测试用例文档规范', link: '/charter/tests-spec' },
  { text: 'VitePress 文档菜单规范', link: '/charter/vitepress-document-menu' },
  { text: '插件 UI 规范', link: '/charter/plugin-ui-standards' },
  { text: '目录结构规范', link: '/charter/directory-structure' },
  { text: '应用上架规范', link: '/charter/app-listing-spec' }
]

// 开发指南按主题分组：环境与工具、应用开发、插件开发、任务与构建、协作与规范。
// 单页承担三个以上互不相关主题、或篇幅超过约 300 行时按主题拆分。
const developmentSidebar = [
  {
    text: '开始使用',
    items: gettingStartedItems
  },
  {
    text: '章程规范',
    items: charterItems
  },
  {
    text: '环境与工具',
    items: [
      { text: '开发环境', link: '/development/environment' },
      { text: '命令与脚本', link: '/development/commands-and-scripts' }
    ]
  },
  {
    text: '应用开发',
    items: [
      { text: '应用结构', link: '/development/app-structure' },
      { text: 'Manifest 配置', link: '/development/manifest' },
      { text: '生命周期脚本', link: '/development/lifecycle' },
      { text: '权限与入口', link: '/development/permissions' },
      { text: '用户向导', link: '/development/wizard' }
    ]
  },
  {
    text: '插件开发',
    items: [
      { text: '插件开发', link: '/development/plugin-development' },
      { text: '本地 DSH Web', link: '/development/local-dsh-web' }
    ]
  },
  {
    text: '任务与构建',
    items: [
      { text: 'Turbo 任务', link: '/development/turbo-tasks' },
      { text: 'CLI 命令参考', link: '/development/cli-commands' }
    ]
  },
  {
    text: '协作与规范',
    items: [
      { text: '路径与编码', link: '/development/conventions' },
      { text: 'GitHub Workflow', link: '/development/github-workflows' },
      { text: '社区值班', link: '/development/community-duty' },
      { text: '贡献指南', link: '/contributing' },
      { text: 'SDD 模式转换报告（历史）', link: '/charter/sdd-transition-report' }
    ]
  },
  {
    text: '构建发布',
    items: [
      { text: 'fnpack 打包', link: '/build/fnpack' },
      { text: '版本管理', link: '/build/versioning' },
      { text: 'CI 构建', link: '/build/ci' },
      { text: '发布流程', link: '/build/release' }
    ]
  },
  {
    text: '问题排查',
    items: [{ text: '常见问题', link: '/troubleshooting' }]
  }
]

const requirementsSidebar = [
  {
    text: '需求清单',
    items: [
      { text: '需求清单', link: '/requirements/' },
      {
        text: 'FNOS-001 DSH 飞牛 NAS 适配',
        link: '/requirements/FNOS-001-dsh-fnos-adaptation'
      },
      {
        text: 'FNOS-002 DSH 应用与插件优化',
        link: '/requirements/FNOS-002-dsh-app-plugin-optimization'
      },
      {
        text: 'FNOS-003 FPK 应用运行设置统一',
        link: '/requirements/FNOS-003-fpk-runtime-settings'
      },
      {
        text: 'FNOS-004 DSH 0.1.5-rc.2 适配',
        link: '/requirements/FNOS-004-dsh-015-rc2-adaptation'
      },
      {
        text: 'FNOS-005 CodeBuddy 成长任务与本地 DSH',
        link: '/requirements/FNOS-005-codebuddy-and-local-dsh'
      },
      {
        text: 'FNOS-006 安装脚本与安装流程优化',
        link: '/requirements/FNOS-006-installation-script-optimization'
      },
      {
        text: 'FNOS-007 DSH 0.1.7-rc.2 适配',
        link: '/requirements/FNOS-007-dsh-017-rc2-adaptation'
      },
      {
        text: 'FNOS-008 插件配置统一迁入插件管理页',
        link: '/requirements/FNOS-008-plugin-config-in-plugin-manager'
      },
      {
        text: 'FNOS-009 DSH 0.2.0-rc.2 插件适配',
        link: '/requirements/FNOS-009-dsh-020-rc2-adaptation'
      },
      {
        text: 'FNOS-010 三方搜索接入与官方兜底',
        link: '/requirements/FNOS-010-thirdparty-web-search-failover'
      },
      {
        text: 'FNOS-011 凭据文件权限异常的可诊断性',
        link: '/requirements/FNOS-011-credential-permission-diagnostics'
      },
      {
        text: 'FNOS-012 CodeBuddy 模型倍速展示与客户端版本更新',
        link: '/requirements/FNOS-012-codebuddy-model-speed-and-client-version'
      },
      {
        text: 'FNOS-013 Midscene 浏览器自动化桥接插件',
        link: '/requirements/FNOS-013-midscene-browser-automation-bridge'
      },
      {
        text: 'FNOS-014 DSH 0.2.1-rc.2 插件适配与新能力支持',
        link: '/requirements/FNOS-014-dsh-021-rc2-adaptation'
      },
      {
        text: 'FNOS-015 主题缓存写入死循环修复',
        link: '/requirements/FNOS-015-theme-cache-write-loop'
      },
      {
        text: 'FNOS-016 插件市场索引与插件元数据',
        link: '/requirements/FNOS-016-plugin-market-index'
      },
      {
        text: 'FNOS-017 fnOS 插件路由 403 误拒修复',
        link: '/requirements/FNOS-017-fnos-route-403'
      },
      {
        text: 'FNOS-018 Midscene 桥接使用说明准确性修正',
        link: '/requirements/FNOS-018-midscene-skill-accuracy'
      },
      {
        text: 'FNOS-019 FPK 版本方案固定前缀与插件基线小尾巴',
        link: '/requirements/FNOS-019-fpk-version-scheme'
      },
      {
        text: 'FNOS-020 CodeBuddy 瞬时 400 终止整轮修复',
        link: '/requirements/FNOS-020-codebuddy-transient-400'
      },
      {
        text: 'FNOS-021 Midscene 库能力对齐与接入简化',
        link: '/requirements/FNOS-021-midscene-library-integration'
      },
      {
        text: 'FNOS-022 CodeBuddy 模型调用被内容审核拦截修复',
        link: '/requirements/FNOS-022-codebuddy-content-block-fix'
      },
      {
        text: 'FNOS-023 CodeBuddy 受限账号触发自动切换',
        link: '/requirements/FNOS-023-codebuddy-restricted-account-failover'
      },
      {
        text: 'FNOS-024 CodeBuddy 403 纳入账号切换',
        link: '/requirements/FNOS-024-codebuddy-403-failover'
      },
      {
        text: 'FNOS-025 CodeBuddy 插件下架',
        link: '/requirements/FNOS-025-codebuddy-plugin-delisting'
      },
      {
        text: 'FNOS-026 OpenCode Zen 与 OpenCode Go 模型接入及套餐用量',
        link: '/requirements/FNOS-026-dsh-opencode-plugin'
      },
      {
        text: 'FNOS-027 ZCode Start Plan 模型接入与账号额度',
        link: '/requirements/FNOS-027-dsh-zcode-plugin'
      },
      {
        text: 'FNOS-028 项目与插件版本统一 5.10.0 及发布链路 dsh 基线标注',
        link: '/requirements/FNOS-028-unified-project-version-bumpp'
      },
      {
        text: 'FNOS-029 DSH 0.2.1-rc.3 插件适配与基线迁移',
        link: '/requirements/FNOS-029-dsh-021-rc3-adaptation'
      },
      {
        text: 'FNOS-030 飞牛 iOS App 打开 DSH 空白修复',
        link: '/requirements/FNOS-030-app-shell-blank-page'
      },
      {
        text: 'FNOS-031 升级迁移 {{cwd}} 提示词变量引用',
        link: '/requirements/FNOS-031-cwd-prompt-variable-migration'
      },
      {
        text: 'FNOS-032 OpenCode 辅助调用补齐会话头',
        link: '/requirements/FNOS-032-opencode-aux-session-header'
      },
      {
        text: 'FNOS-033 用量胶囊按当前选择即时显隐',
        link: '/requirements/FNOS-033-usage-capsule-selection'
      },
      {
        text: 'FNOS-034 fnOS 授权目录选择器改为输入卡片宽浮层',
        link: '/requirements/FNOS-034-fnos-input-dock-picker'
      },
      {
        text: 'FNOS-035 fnOS iframe 内拦截浏览器快捷键',
        link: '/requirements/FNOS-035-browser-shortcut-interception'
      },
      {
        text: 'FNOS-036 DSH 0.2.1-rc.5 插件适配与基线迁移',
        link: '/requirements/FNOS-036-dsh-021-rc5-adaptation'
      },
      {
        text: 'FNOS-037 本地构建 FPK 改名定位到错误产物',
        link: '/requirements/FNOS-037-local-fpk-rename-source'
      },
      {
        text: 'FNOS-038 工作区快捷入口目录名气泡只在省略时出现',
        link: '/requirements/FNOS-038-workspace-shortcut-tooltip'
      },
      {
        text: 'FNOS-039 新建条目弹框对齐 fnOS 文件管理样式',
        link: '/requirements/FNOS-039-create-dialog-style'
      },
      {
        text: 'FNOS-040 面板右键打开与重命名、状态保持与入口文案',
        link: '/requirements/FNOS-040-picker-entry-actions'
      },
      {
        text: 'FNOS-041 内置 Skill 由 trim-cli 换成 fnos-cli',
        link: '/requirements/FNOS-041-fnos-cli-skill'
      },
      {
        text: 'FNOS-042 Session 日志菜单对齐官方默认结构',
        link: '/requirements/FNOS-042-session-log-menu'
      },
      {
        text: 'FNOS-043 可信访问地址的校验与错误透出',
        link: '/requirements/FNOS-043-trusted-hosts-validation'
      },
      {
        text: 'FNOS-044 FPK 平台产物选择与双包发布',
        link: '/requirements/FNOS-044-fpk-platform-selection'
      },
      {
        text: 'FNOS-045 应用与插件多语言支持',
        link: '/requirements/FNOS-045-app-plugin-i18n'
      },
      {
        text: 'FNOS-052 侧栏底部飞牛 OS 入口与独立浏览器页面能力对齐',
        link: '/requirements/FNOS-052-fnos-footer-entry-standalone'
      },
      {
        text: 'FNOS-053 拦截官方账号登录，改为粘贴回调地址完成授权',
        link: '/requirements/FNOS-053-account-login-callback-relay'
      },
      {
        text: 'FNOS-046 DSH 0.2.2-rc.1 插件适配与基线升级',
        link: '/requirements/FNOS-046-dsh-022-rc1-adaptation'
      },
      {
        text: 'FNOS-055 安装向导移除失效的 npm 镜像源',
        link: '/requirements/FNOS-055-invalid-npm-mirror-removal'
      },
      {
        text: 'FNOS-056 DSH 0.2.2-rc.4 插件适配与基线升级',
        link: '/requirements/FNOS-056-dsh-022-rc4-adaptation'
      },
      {
        text: 'FNOS-057 DSH 0.2.2-rc.5 基线升级',
        link: '/requirements/FNOS-057-dsh-022-rc5-adaptation'
      },
      {
        text: 'FNOS-058 运行日志持久化与导出',
        link: '/requirements/FNOS-058-runtime-log-persistence'
      },
      {
        text: 'FNOS-059 功能执行日志汇入总日志与右下角浮层',
        link: '/requirements/FNOS-059-feature-log-feedback-panel'
      },
      {
        text: 'FNOS-060 移动端「智能搜索」按钮只显示图标',
        link: '/requirements/FNOS-060-mobile-icon-only-search-toggle'
      },
      {
        text: 'FNOS-061 平台账号备注名示例跟随序号',
        link: '/requirements/FNOS-061-account-label-placeholder-index'
      },
      {
        text: 'FNOS-062 OpenCode 模型目录精简提示与刷新入口',
        link: '/requirements/FNOS-062-opencode-catalog-actions-cleanup'
      },
      {
        text: 'FNOS-063 OpenCode Go 模型目录改用官方 limits 口径',
        link: '/requirements/FNOS-063-opencode-go-limits-catalog'
      },
      {
        text: 'FNOS-065 插件路由同源判定误拒修复',
        link: '/requirements/FNOS-065-plugin-route-origin-trust'
      },
      {
        text: 'FNOS-066 DSH 0.3.0-rc.1 基线升级',
        link: '/requirements/FNOS-066-dsh-030-rc1-adaptation'
      },
      {
        text: 'FNOS-067 DSH 0.3.0-rc.2 基线升级',
        link: '/requirements/FNOS-067-dsh-030-rc2-adaptation'
      },
      {
        text: 'FNOS-068 插件发布 latest 与 next 同指最新版本',
        link: '/requirements/FNOS-068-publish-latest-next-same-version'
      },
      {
        text: 'FNOS-069 DSH Web 运行参数统一管理',
        link: '/requirements/FNOS-069-dsh-web-runtime-settings'
      },
      {
        text: 'FNOS-070 DSH Web 参数菜单反馈迭代',
        link: '/requirements/FNOS-070-dsh-web-settings-feedback'
      },
      {
        text: 'FNOS-071 修改监听地址/端口后官方账号登录回调仍可用',
        link: '/requirements/FNOS-071-account-login-relay-non-loopback'
      },
      {
        text: 'FNOS-072 授权目录选择组件与 Web 参数交互优化',
        link: '/requirements/FNOS-072-web-params-and-authorized-picker'
      },
      {
        text: 'FNOS-073 统一 fnOS 运行环境判定',
        link: '/requirements/FNOS-073-unified-fnos-environment'
      },
      {
        text: 'FNOS-074 运行页接口拆分与日志、实时信息 SSE 化',
        link: '/requirements/FNOS-074-runtime-sse-split'
      },
      {
        text: 'FNOS-075 全 Web 环境拦截飞牛设置快捷键',
        link: '/requirements/FNOS-075-fnos-settings-shortcut-all-environments'
      },
      {
        text: 'FNOS-076 全 Web 刷新重启、授权与 Web 参数全环境可见',
        link: '/requirements/FNOS-076-fnos-settings-all-web-and-web-actions'
      },
      {
        text: 'FNOS-077 飞牛设置菜单更名与高级设置新增出向反向代理',
        link: '/requirements/FNOS-077-fnos-settings-toolbox-rename-outbound-proxy'
      },
      {
        text: 'FNOS-078 运行日志代理请求前缀清理',
        link: '/requirements/FNOS-078-runtime-log-request-prefix'
      },
      {
        text: 'FNOS-079 设置菜单统一加载骨架与空态互斥',
        link: '/requirements/FNOS-079-settings-menu-loading-states'
      },
      {
        text: 'FNOS-080 运行日志自动刷新开关',
        link: '/requirements/FNOS-080-runtime-log-auto-refresh'
      },
      {
        text: 'FNOS-082 通用飞牛 FPK 开发调试预设',
        link: '/requirements/FNOS-082-fnos-fpk-preset'
      },
      {
        text: 'FNOS-083 v* Tag 自动发布 npm 插件',
        link: '/requirements/FNOS-083-ci-publish-npm-plugins'
      },
      {
        text: 'FNOS-084 DSH 0.3.0-rc.5 基线升级',
        link: '/requirements/FNOS-084-dsh-030-rc5-adaptation'
      },
      {
        text: 'FNOS-085 fnOS 目录选择器支持团队文件',
        link: '/requirements/FNOS-085-team-file-directory-picker'
      },
      {
        text: 'FNOS-086 「导出到 NAS」菜单全环境可见',
        link: '/requirements/FNOS-086-nas-export-menu-all-environments'
      }
    ]
  }
]

const plansSidebar = [
  {
    text: '详细计划',
    items: [
      { text: '计划清单', link: '/plans/' },
      {
        text: 'PLAN-FNOS-001 DSH 飞牛 NAS 适配',
        link: '/plans/PLAN-FNOS-001-dsh-fnos-adaptation'
      },
      {
        text: 'PLAN-FNOS-002 DSH 应用与插件优化',
        link: '/plans/PLAN-FNOS-002-dsh-app-plugin-optimization'
      },
      {
        text: 'PLAN-FNOS-003 FPK 应用运行设置统一',
        link: '/plans/PLAN-FNOS-003-fpk-runtime-settings'
      },
      {
        text: 'PLAN-FNOS-004 DSH 0.1.5-rc.2 适配与 FPK 运行修复',
        link: '/plans/PLAN-FNOS-004-dsh-015-rc2-adaptation'
      },
      {
        text: 'PLAN-FNOS-005 CodeBuddy 成长任务与本地 DSH',
        link: '/plans/PLAN-FNOS-005-codebuddy-and-local-dsh'
      },
      {
        text: 'PLAN-FNOS-006 安装脚本与安装流程优化',
        link: '/plans/PLAN-FNOS-006-installation-script-optimization'
      },
      {
        text: 'PLAN-FNOS-007 DSH 0.1.7-rc.2 适配与插件错误修复',
        link: '/plans/PLAN-FNOS-007-dsh-017-rc2-adaptation'
      },
      {
        text: 'PLAN-FNOS-008 插件配置统一迁入插件管理页',
        link: '/plans/PLAN-FNOS-008-plugin-config-in-plugin-manager'
      },
      {
        text: 'PLAN-FNOS-009 DSH 0.2.0-rc.2 插件适配',
        link: '/plans/PLAN-FNOS-009-dsh-020-rc2-adaptation'
      },
      {
        text: 'PLAN-FNOS-010 三方搜索接入与官方兜底',
        link: '/plans/PLAN-FNOS-010-thirdparty-web-search-failover'
      },
      {
        text: 'PLAN-FNOS-011 凭据文件权限异常的可诊断性',
        link: '/plans/PLAN-FNOS-011-credential-permission-diagnostics'
      },
      {
        text: 'PLAN-FNOS-012 CodeBuddy 模型倍速展示与客户端版本更新',
        link: '/plans/PLAN-FNOS-012-codebuddy-model-speed-and-client-version'
      },
      {
        text: 'PLAN-FNOS-013 Midscene 浏览器自动化桥接插件',
        link: '/plans/PLAN-FNOS-013-midscene-browser-automation-bridge'
      },
      {
        text: 'PLAN-FNOS-014 DSH 0.2.1-rc.2 插件适配与新能力支持',
        link: '/plans/PLAN-FNOS-014-dsh-021-rc2-adaptation'
      },
      {
        text: 'PLAN-FNOS-015 主题缓存写入死循环修复',
        link: '/plans/PLAN-FNOS-015-theme-cache-write-loop'
      },
      {
        text: 'PLAN-FNOS-016 插件市场索引与插件元数据',
        link: '/plans/PLAN-FNOS-016-plugin-market-index'
      },
      {
        text: 'PLAN-FNOS-017 fnOS 插件路由 403 误拒修复',
        link: '/plans/PLAN-FNOS-017-fnos-route-403'
      },
      {
        text: 'PLAN-FNOS-018 Midscene 桥接使用说明准确性修正',
        link: '/plans/PLAN-FNOS-018-midscene-skill-accuracy'
      },
      {
        text: 'PLAN-FNOS-019 FPK 版本方案固定前缀与插件基线小尾巴',
        link: '/plans/PLAN-FNOS-019-fpk-version-scheme'
      },
      {
        text: 'PLAN-FNOS-020 CodeBuddy 瞬时 400 终止整轮修复',
        link: '/plans/PLAN-FNOS-020-codebuddy-transient-400'
      },
      {
        text: 'PLAN-FNOS-021 Midscene 库能力对齐与接入简化',
        link: '/plans/PLAN-FNOS-021-midscene-library-integration'
      },
      {
        text: 'PLAN-FNOS-022 CodeBuddy 模型调用被内容审核拦截修复',
        link: '/plans/PLAN-FNOS-022-codebuddy-content-block-fix'
      },
      {
        text: 'PLAN-FNOS-023 CodeBuddy 受限账号触发自动切换',
        link: '/plans/PLAN-FNOS-023-codebuddy-restricted-account-failover'
      },
      {
        text: 'PLAN-FNOS-024 CodeBuddy 403 纳入账号切换',
        link: '/plans/PLAN-FNOS-024-codebuddy-403-failover'
      },
      {
        text: 'PLAN-FNOS-025 CodeBuddy 插件下架',
        link: '/plans/PLAN-FNOS-025-codebuddy-plugin-delisting'
      },
      {
        text: 'PLAN-FNOS-026 OpenCode Zen 与 OpenCode Go 模型接入及套餐用量',
        link: '/plans/PLAN-FNOS-026-dsh-opencode-plugin'
      },
      {
        text: 'PLAN-FNOS-027 ZCode Start Plan 模型接入与账号额度',
        link: '/plans/PLAN-FNOS-027-dsh-zcode-plugin'
      },
      {
        text: 'PLAN-FNOS-028 项目与插件版本统一 5.10.0 及发布链路 dsh 基线标注',
        link: '/plans/PLAN-FNOS-028-unified-project-version-bumpp'
      },
      {
        text: 'PLAN-FNOS-029 DSH 0.2.1-rc.3 插件适配与基线迁移',
        link: '/plans/PLAN-FNOS-029-dsh-021-rc3-adaptation'
      },
      {
        text: 'PLAN-FNOS-030 飞牛 iOS App 打开 DSH 空白修复',
        link: '/plans/PLAN-FNOS-030-app-shell-blank-page'
      },
      {
        text: 'PLAN-FNOS-031 升级迁移 {{cwd}} 提示词变量引用',
        link: '/plans/PLAN-FNOS-031-cwd-prompt-variable-migration'
      },
      {
        text: 'PLAN-FNOS-032 OpenCode 辅助调用补齐会话头',
        link: '/plans/PLAN-FNOS-032-opencode-aux-session-header'
      },
      {
        text: 'PLAN-FNOS-033 用量胶囊按当前选择即时显隐',
        link: '/plans/PLAN-FNOS-033-usage-capsule-selection'
      },
      {
        text: 'PLAN-FNOS-034 fnOS 授权目录选择器改为输入卡片宽浮层',
        link: '/plans/PLAN-FNOS-034-fnos-input-dock-picker'
      },
      {
        text: 'PLAN-FNOS-035 fnOS iframe 内拦截浏览器快捷键',
        link: '/plans/PLAN-FNOS-035-browser-shortcut-interception'
      },
      {
        text: 'PLAN-FNOS-036 DSH 0.2.1-rc.5 插件适配与基线迁移',
        link: '/plans/PLAN-FNOS-036-dsh-021-rc5-adaptation'
      },
      {
        text: 'PLAN-FNOS-037 本地构建 FPK 改名定位到错误产物',
        link: '/plans/PLAN-FNOS-037-local-fpk-rename-source'
      },
      {
        text: 'PLAN-FNOS-038 工作区快捷入口目录名气泡只在省略时出现',
        link: '/plans/PLAN-FNOS-038-workspace-shortcut-tooltip'
      },
      {
        text: 'PLAN-FNOS-039 新建条目弹框对齐 fnOS 文件管理样式',
        link: '/plans/PLAN-FNOS-039-create-dialog-style'
      },
      {
        text: 'PLAN-FNOS-040 面板右键打开与重命名、状态保持与入口文案',
        link: '/plans/PLAN-FNOS-040-picker-entry-actions'
      },
      {
        text: 'PLAN-FNOS-041 内置 Skill 由 trim-cli 换成 fnos-cli',
        link: '/plans/PLAN-FNOS-041-fnos-cli-skill'
      },
      {
        text: 'PLAN-FNOS-042 Session 日志菜单对齐官方默认结构',
        link: '/plans/PLAN-FNOS-042-session-log-menu'
      },
      {
        text: 'PLAN-FNOS-043 可信访问地址的校验与错误透出',
        link: '/plans/PLAN-FNOS-043-trusted-hosts-validation'
      },
      {
        text: 'PLAN-FNOS-044 FPK 平台产物选择与双包发布',
        link: '/plans/PLAN-FNOS-044-fpk-platform-selection'
      },
      {
        text: 'PLAN-FNOS-045 应用与插件多语言支持',
        link: '/plans/PLAN-FNOS-045-app-plugin-i18n'
      },
      {
        text: 'PLAN-FNOS-046 DSH 0.2.2-rc.1 插件适配与基线升级',
        link: '/plans/PLAN-FNOS-046-dsh-022-rc1-adaptation'
      },
      {
        text: 'PLAN-FNOS-055 安装向导移除失效的 npm 镜像源',
        link: '/plans/PLAN-FNOS-055-invalid-npm-mirror-removal'
      },
      {
        text: 'PLAN-FNOS-056 DSH 0.2.2-rc.4 插件适配与基线升级',
        link: '/plans/PLAN-FNOS-056-dsh-022-rc4-adaptation'
      },
      {
        text: 'PLAN-FNOS-057 DSH 0.2.2-rc.5 基线升级',
        link: '/plans/PLAN-FNOS-057-dsh-022-rc5-adaptation'
      },
      {
        text: 'PLAN-FNOS-058 运行日志持久化与导出',
        link: '/plans/PLAN-FNOS-058-runtime-log-persistence'
      },
      {
        text: 'PLAN-FNOS-059 功能执行日志汇入总日志与右下角浮层',
        link: '/plans/PLAN-FNOS-059-feature-log-feedback-panel'
      },
      {
        text: 'PLAN-FNOS-060 移动端「智能搜索」按钮只显示图标',
        link: '/plans/PLAN-FNOS-060-mobile-icon-only-search-toggle'
      },
      {
        text: 'PLAN-FNOS-061 平台账号备注名示例跟随序号',
        link: '/plans/PLAN-FNOS-061-account-label-placeholder-index'
      },
      {
        text: 'PLAN-FNOS-062 OpenCode 模型目录精简提示与刷新入口',
        link: '/plans/PLAN-FNOS-062-opencode-catalog-actions-cleanup'
      },
      {
        text: 'PLAN-FNOS-063 OpenCode Go 模型目录改用官方 limits 口径',
        link: '/plans/PLAN-FNOS-063-opencode-go-limits-catalog'
      },
      {
        text: 'PLAN-FNOS-065 插件路由同源判定误拒修复',
        link: '/plans/PLAN-FNOS-065-plugin-route-origin-trust'
      },
      {
        text: 'PLAN-FNOS-066 DSH 0.3.0-rc.1 基线升级',
        link: '/plans/PLAN-FNOS-066-dsh-030-rc1-adaptation'
      },
      {
        text: 'PLAN-FNOS-067 DSH 0.3.0-rc.2 基线升级',
        link: '/plans/PLAN-FNOS-067-dsh-030-rc2-adaptation'
      },
      {
        text: 'PLAN-FNOS-068 插件发布 latest 与 next 同指最新版本',
        link: '/plans/PLAN-FNOS-068-publish-latest-next-same-version'
      },
      {
        text: 'PLAN-FNOS-069 DSH Web 运行参数统一管理',
        link: '/plans/PLAN-FNOS-069-dsh-web-runtime-settings'
      },
      {
        text: 'PLAN-FNOS-070 DSH Web 参数菜单反馈迭代',
        link: '/plans/PLAN-FNOS-070-dsh-web-settings-feedback'
      },
      {
        text: 'PLAN-FNOS-071 修改监听地址/端口后官方账号登录回调仍可用',
        link: '/plans/PLAN-FNOS-071-account-login-relay-non-loopback'
      },
      {
        text: 'PLAN-FNOS-072 授权目录选择组件与 Web 参数交互优化',
        link: '/plans/PLAN-FNOS-072-web-params-and-authorized-picker'
      },
      {
        text: 'PLAN-FNOS-073 统一 fnOS 运行环境判定',
        link: '/plans/PLAN-FNOS-073-unified-fnos-environment'
      },
      {
        text: 'PLAN-FNOS-074 运行页接口拆分与日志、实时信息 SSE 化',
        link: '/plans/PLAN-FNOS-074-runtime-sse-split'
      },
      {
        text: 'PLAN-FNOS-075 全 Web 环境拦截飞牛设置快捷键',
        link: '/plans/PLAN-FNOS-075-fnos-settings-shortcut-all-environments'
      },
      {
        text: 'PLAN-FNOS-076 全 Web 刷新重启、授权与 Web 参数全环境可见',
        link: '/plans/PLAN-FNOS-076-fnos-settings-all-web-and-web-actions'
      },
      {
        text: 'PLAN-FNOS-077 飞牛设置菜单更名与高级设置新增出向反向代理',
        link: '/plans/PLAN-FNOS-077-fnos-settings-toolbox-rename-outbound-proxy'
      },
      {
        text: 'PLAN-FNOS-078 运行日志代理请求前缀清理',
        link: '/plans/PLAN-FNOS-078-runtime-log-request-prefix'
      },
      {
        text: 'PLAN-FNOS-079 设置菜单统一加载骨架与空态互斥',
        link: '/plans/PLAN-FNOS-079-settings-menu-loading-states'
      },
      {
        text: 'PLAN-FNOS-080 运行日志自动刷新开关',
        link: '/plans/PLAN-FNOS-080-runtime-log-auto-refresh'
      },
      {
        text: 'PLAN-FNOS-082 通用飞牛 FPK 开发调试预设',
        link: '/plans/PLAN-FNOS-082-fnos-fpk-preset'
      },
      {
        text: 'PLAN-FNOS-083 v* Tag 自动发布 npm 插件',
        link: '/plans/PLAN-FNOS-083-ci-publish-npm-plugins'
      },
      {
        text: 'PLAN-FNOS-084 DSH 0.3.0-rc.5 基线升级',
        link: '/plans/PLAN-FNOS-084-dsh-030-rc5-adaptation'
      },
      {
        text: 'PLAN-FNOS-085 fnOS 目录选择器支持团队文件',
        link: '/plans/PLAN-FNOS-085-team-file-directory-picker'
      },
      {
        text: 'PLAN-FNOS-086 「导出到 NAS」菜单全环境可见优化',
        link: '/plans/PLAN-FNOS-086-nas-export-menu-all-environments'
      }
    ]
  }
]

// 测试用例文档与需求同编号（FNOS-###），每个需求一个条目，便于多个需求并列查看。
const testsSidebar = [
  {
    text: '测试用例',
    items: [
      { text: '测试用例清单', link: '/tests/' },
      {
        text: 'FNOS-009 DSH 0.2.0-rc.2 插件适配',
        link: '/tests/FNOS-009-dsh-020-rc2-adaptation'
      },
      {
        text: 'FNOS-010 三方搜索接入与官方兜底',
        link: '/tests/FNOS-010-thirdparty-web-search-failover'
      },
      {
        text: 'FNOS-011 凭据文件权限异常的可诊断性',
        link: '/tests/FNOS-011-credential-permission-diagnostics'
      },
      {
        text: 'FNOS-012 CodeBuddy 模型倍速展示与客户端版本更新',
        link: '/tests/FNOS-012-codebuddy-model-speed-and-client-version'
      },
      {
        text: 'FNOS-013 Midscene 浏览器自动化桥接插件',
        link: '/tests/FNOS-013-midscene-browser-automation-bridge'
      },
      {
        text: 'FNOS-014 DSH 0.2.1-rc.2 插件适配与新能力支持',
        link: '/tests/FNOS-014-dsh-021-rc2-adaptation'
      },
      {
        text: 'FNOS-015 主题缓存写入死循环修复',
        link: '/tests/FNOS-015-theme-cache-write-loop'
      },
      {
        text: 'FNOS-016 插件市场索引与插件元数据',
        link: '/tests/FNOS-016-plugin-market-index'
      },
      {
        text: 'FNOS-017 fnOS 插件路由 403 误拒修复',
        link: '/tests/FNOS-017-fnos-route-403'
      },
      {
        text: 'FNOS-018 Midscene 桥接使用说明准确性修正',
        link: '/tests/FNOS-018-midscene-skill-accuracy'
      },
      {
        text: 'FNOS-019 FPK 版本方案固定前缀与插件基线小尾巴',
        link: '/tests/FNOS-019-fpk-version-scheme'
      },
      {
        text: 'FNOS-020 CodeBuddy 瞬时 400 终止整轮修复',
        link: '/tests/FNOS-020-codebuddy-transient-400'
      },
      {
        text: 'FNOS-021 Midscene 库能力对齐与接入简化',
        link: '/tests/FNOS-021-midscene-library-integration'
      },
      {
        text: 'FNOS-022 CodeBuddy 模型调用被内容审核拦截修复',
        link: '/tests/FNOS-022-codebuddy-content-block-fix'
      },
      {
        text: 'FNOS-023 CodeBuddy 受限账号触发自动切换',
        link: '/tests/FNOS-023-codebuddy-restricted-account-failover'
      },
      {
        text: 'FNOS-024 CodeBuddy 403 纳入账号切换',
        link: '/tests/FNOS-024-codebuddy-403-failover'
      },
      {
        text: 'FNOS-025 CodeBuddy 插件下架',
        link: '/tests/FNOS-025-codebuddy-plugin-delisting'
      },
      {
        text: 'FNOS-026 OpenCode Zen 与 OpenCode Go 模型接入及套餐用量',
        link: '/tests/FNOS-026-dsh-opencode-plugin'
      },
      {
        text: 'FNOS-027 ZCode Start Plan 模型接入与账号额度',
        link: '/tests/FNOS-027-dsh-zcode-plugin'
      },
      {
        text: 'FNOS-028 项目与插件版本统一及发布链路 dsh 基线标注',
        link: '/tests/FNOS-028-unified-project-version-bumpp'
      },
      {
        text: 'FNOS-029 DSH 0.2.1-rc.3 插件适配与基线迁移',
        link: '/tests/FNOS-029-dsh-021-rc3-adaptation'
      },
      {
        text: 'FNOS-030 飞牛 iOS App 打开 DSH 空白修复',
        link: '/tests/FNOS-030-app-shell-blank-page'
      },
      {
        text: 'FNOS-031 升级迁移 cwd 提示词变量引用',
        link: '/tests/FNOS-031-cwd-prompt-variable-migration'
      },
      {
        text: 'FNOS-032 OpenCode 辅助调用补齐会话头',
        link: '/tests/FNOS-032-opencode-aux-session-header'
      },
      {
        text: 'FNOS-033 用量胶囊按当前选择即时显隐',
        link: '/tests/FNOS-033-usage-capsule-selection'
      },
      {
        text: 'FNOS-034 fnOS 授权目录选择器改为输入卡片宽浮层',
        link: '/tests/FNOS-034-fnos-input-dock-picker'
      },
      {
        text: 'FNOS-035 fnOS iframe 内拦截浏览器快捷键',
        link: '/tests/FNOS-035-browser-shortcut-interception'
      },
      {
        text: 'FNOS-036 DSH 0.2.1-rc.5 插件适配与基线迁移',
        link: '/tests/FNOS-036-dsh-021-rc5-adaptation'
      },
      {
        text: 'FNOS-037 本地构建 FPK 改名定位到错误产物',
        link: '/tests/FNOS-037-local-fpk-rename-source'
      },
      {
        text: 'FNOS-038 工作区快捷入口目录名气泡只在省略时出现',
        link: '/tests/FNOS-038-workspace-shortcut-tooltip'
      },
      {
        text: 'FNOS-039 新建条目弹框对齐 fnOS 文件管理样式',
        link: '/tests/FNOS-039-create-dialog-style'
      },
      {
        text: 'FNOS-040 面板右键打开与重命名、状态保持与入口文案',
        link: '/tests/FNOS-040-picker-entry-actions'
      },
      {
        text: 'FNOS-041 内置 Skill 由 trim-cli 换成 fnos-cli',
        link: '/tests/FNOS-041-fnos-cli-skill'
      },
      {
        text: 'FNOS-042 Session 日志菜单对齐官方默认结构',
        link: '/tests/FNOS-042-session-log-menu'
      },
      {
        text: 'FNOS-043 可信访问地址的校验与错误透出',
        link: '/tests/FNOS-043-trusted-hosts-validation'
      },
      {
        text: 'FNOS-044 FPK 平台产物选择与双包发布',
        link: '/tests/FNOS-044-fpk-platform-selection'
      },
      {
        text: 'FNOS-045 应用与插件多语言支持',
        link: '/tests/FNOS-045-app-plugin-i18n'
      },
      {
        text: 'FNOS-052 侧栏底部飞牛 OS 入口与独立浏览器页面能力对齐',
        link: '/tests/FNOS-052-fnos-footer-entry-standalone'
      },
      {
        text: 'FNOS-053 拦截官方账号登录，改为粘贴回调地址完成授权',
        link: '/tests/FNOS-053-account-login-callback-relay'
      },
      {
        text: 'FNOS-055 安装向导移除失效的 npm 镜像源',
        link: '/tests/FNOS-055-invalid-npm-mirror-removal'
      },
      {
        text: 'FNOS-056 DSH 0.2.2-rc.4 插件适配与基线升级',
        link: '/tests/FNOS-056-dsh-022-rc4-adaptation'
      },
      {
        text: 'FNOS-057 DSH 0.2.2-rc.5 基线升级',
        link: '/tests/FNOS-057-dsh-022-rc5-adaptation'
      },
      {
        text: 'FNOS-060 移动端「智能搜索」按钮只显示图标',
        link: '/tests/FNOS-060-mobile-icon-only-search-toggle'
      },
      {
        text: 'FNOS-061 平台账号备注名示例跟随序号',
        link: '/tests/FNOS-061-account-label-placeholder-index'
      },
      {
        text: 'FNOS-062 OpenCode 模型目录精简提示与刷新入口',
        link: '/tests/FNOS-062-opencode-catalog-actions-cleanup'
      },
      {
        text: 'FNOS-063 OpenCode Go 模型目录改用官方 limits 口径',
        link: '/tests/FNOS-063-opencode-go-limits-catalog'
      },
      {
        text: 'FNOS-065 插件路由同源判定误拒修复',
        link: '/tests/FNOS-065-plugin-route-origin-trust'
      },
      {
        text: 'FNOS-066 DSH 0.3.0-rc.1 基线升级',
        link: '/tests/FNOS-066-dsh-030-rc1-adaptation'
      },
      {
        text: 'FNOS-067 DSH 0.3.0-rc.2 基线升级',
        link: '/tests/FNOS-067-dsh-030-rc2-adaptation'
      },
      {
        text: 'FNOS-068 插件发布 latest 与 next 同指最新版本',
        link: '/tests/FNOS-068-publish-latest-next-same-version'
      },
      {
        text: 'FNOS-069 DSH Web 运行参数统一管理',
        link: '/tests/FNOS-069-dsh-web-runtime-settings'
      },
      {
        text: 'FNOS-070 DSH Web 参数菜单反馈迭代',
        link: '/tests/FNOS-070-dsh-web-settings-feedback'
      },
      {
        text: 'FNOS-071 修改监听地址/端口后官方账号登录回调仍可用',
        link: '/tests/FNOS-071-account-login-relay-non-loopback'
      },
      {
        text: 'FNOS-072 授权目录选择组件与 Web 参数交互优化',
        link: '/tests/FNOS-072-web-params-and-authorized-picker'
      },
      {
        text: 'FNOS-073 统一 fnOS 运行环境判定',
        link: '/tests/FNOS-073-unified-fnos-environment'
      },
      {
        text: 'FNOS-074 运行页接口拆分与日志、实时信息 SSE 化',
        link: '/tests/FNOS-074-runtime-sse-split'
      },
      {
        text: 'FNOS-075 全 Web 环境拦截飞牛设置快捷键',
        link: '/tests/FNOS-075-fnos-settings-shortcut-all-environments'
      },
      {
        text: 'FNOS-076 全 Web 刷新重启、授权与 Web 参数全环境可见',
        link: '/tests/FNOS-076-fnos-settings-all-web-and-web-actions'
      },
      {
        text: 'FNOS-077 飞牛设置菜单更名与高级设置新增出向反向代理',
        link: '/tests/FNOS-077-fnos-settings-toolbox-rename-outbound-proxy'
      },
      {
        text: 'FNOS-078 运行日志代理请求前缀清理',
        link: '/tests/FNOS-078-runtime-log-request-prefix'
      },
      {
        text: 'FNOS-079 设置菜单统一加载骨架与空态互斥',
        link: '/tests/FNOS-079-settings-menu-loading-states'
      },
      {
        text: 'FNOS-080 运行日志自动刷新开关',
        link: '/tests/FNOS-080-runtime-log-auto-refresh'
      },
      {
        text: 'FNOS-082 通用飞牛 FPK 开发调试预设',
        link: '/tests/FNOS-082-fnos-fpk-preset'
      },
      {
        text: 'FNOS-083 v* Tag 自动发布 npm 插件',
        link: '/tests/FNOS-083-ci-publish-npm-plugins'
      },
      {
        text: 'FNOS-084 DSH 0.3.0-rc.5 基线升级',
        link: '/tests/FNOS-084-dsh-030-rc5-adaptation'
      },
      {
        text: 'FNOS-085 fnOS 目录选择器支持团队文件',
        link: '/tests/FNOS-085-team-file-directory-picker'
      },
      {
        text: 'FNOS-086 「导出到 NAS」菜单全环境可见',
        link: '/tests/FNOS-086-nas-export-menu-all-environments'
      }
    ]
  }
]

// 项目内置的 DeepSeek Harness 图标，供标签 favicon、导航栏 logo 和首页 hero 图共用。
const DSH_LOGO = '/icons/dsh-logo.svg'

// Mermaid 图由 vitepress-mermaid-renderer 在客户端主题中挂载，并自动跟随明暗主题切换；
// 这里不再需要构建期插件，配置保持纯 VitePress。
export default defineConfig({
  lang: 'zh-CN',
  title: 'fnOS DeepSeek Harness',
  description: '飞牛 fnOS 的 DeepSeek Harness 应用与 DSH 插件开发文档。',
  base,
  vite: {
    plugins: [
      // 回到顶部：向默认主题 Layout 的 doc-after slot 注入按钮；
      // top 与导航阈值对齐，marginBottom 抬高避开页脚遮挡。
      // 经结构化垫片转换，绕开两份 vite 类型的 Plugin 不兼容（见上）。
      asVitePlugin(back2topPlugin({ top: 320, marginBottom: 96 }) as StructuredVitePlugin)
    ],
    server: {
      port: 8876
    }
  },
  head: [['link', { rel: 'icon', href: `${base}icons/dsh-logo.svg` }]],
  cleanUrls: true,
  lastUpdated: true,
  markdown: {
    config: configureMarkdown
  },
  themeConfig: {
    siteTitle: 'fnOS DeepSeek Harness',
    logo: {
      src: DSH_LOGO,
      alt: 'DeepSeek Harness'
    },
    // 自定义扩展字段：VitePress 1.6 的主题类型没有 version（消费端
    // VersionBadge.vue 以 `as { version?: string }` 读取），写入端对称断言。
    ...( { version: packageJson.version } as { version: string } ),
    nav: [
      {
        text: '开发指南',
        link: '/development/environment',
        activeMatch: '^/(guide|charter|development|build|troubleshooting|contributing)(/|$)'
      },
      {
        text: '应用文档',
        link: '/apps/fn-deepseek-harness',
        activeMatch: '^/(apps|plugins)(/|$)'
      },
      {
        text: '需求清单',
        link: '/requirements/',
        activeMatch: '^/requirements(/|$)'
      },
      {
        text: '详细计划',
        link: '/plans/',
        activeMatch: '^/plans(/|$)'
      },
      {
        text: '测试用例',
        link: '/tests/',
        activeMatch: '^/tests(/|$)'
      }
    ],
    sidebar: {
      '/guide/': developmentSidebar,
      '/charter/': developmentSidebar,
      '/apps/': appSidebar,
      '/plugins/': appSidebar,
      '/development/': developmentSidebar,
      '/build/': developmentSidebar,
      '/troubleshooting': developmentSidebar,
      '/requirements/': requirementsSidebar,
      '/plans/': plansSidebar,
      '/tests/': testsSidebar,
      '/contributing': developmentSidebar
    },
    outline: {
      level: [2, 3],
      label: '本页目录'
    },
    search: {
      provider: 'local'
    },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/FNOSP/fnos-dsh' }
    ],
    footer: {
      message: '基于 VitePress 构建',
      copyright: '© fnOS Apps Contributors'
    },
    docFooter: {
      prev: '上一页',
      next: '下一页'
    },
    lastUpdatedText: '最后更新'
  }
})
