import { readFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { UserConfig } from 'tsdown'
import { dshSemiClientDeps } from '../../packages/dsh-semi-ui/tsdown-client-deps.ts'

// DSH 的客户端模块表以 npm 包名为键，模块 id 必须与 package.json 完全一致。
const PLUGIN_ID = '@tnnevol/dsh-connector'
const PACKAGE_VERSION = (JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string }).version
/** 把组件库样式内联进客户端产物，避免 DSH 加载时再请求 CSS 文件。 */
async function inlineClientStyles(config: { cwd: string }): Promise<void> {
  const clientPath = join(config.cwd, 'lib', 'client.js')
  const stylePath = join(config.cwd, 'lib', 'style.css')
  let client = ''
  let styles = ''
  try {
    client = await readFile(clientPath, 'utf8')
    styles = await readFile(stylePath, 'utf8')
  } catch {
    return
  }
  const marker = 'dsh-plugin-style-dsh-connector'
  if (client.includes(marker)) return
  const styleLoader = [
    '(() => {',
    "  if (typeof document === 'undefined') return;",
    `  const ID = '${marker}';`,
    '  const existing = document.getElementById(ID);',
    '  if (existing !== null) { existing.textContent = ' + JSON.stringify(styles) + '; return; }',
    "  const style = document.createElement('style');",
    '  style.id = ID;',
    '  style.dataset.dshPluginStyle = ID;',
    '  style.textContent = ' + JSON.stringify(styles) + ';',
    '  document.head.append(style);',
    '})();',
    '',
  ].join('\n')
  await writeFile(clientPath, `${styleLoader}${client}`, 'utf8')
}

const CLIENT_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-ui-slots',
] as const

export default [
  {
    entry: { index: 'src/index.ts' },
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    fixedExtension: false,
    dts: true,
    clean: true,
    define: {
      __DSH_CONNECTOR_VERSION__: JSON.stringify(PACKAGE_VERSION),
    },
    deps: {
      // 管理权限判定共享包必须内联，避免 host 产物残留不可解析的 workspace 依赖。
      alwaysBundle: ['@tnnevol/dsh-plugin-kit'],
    },
  },
  {
    entry: { client: 'src/client/index.tsx' },
    outDir: 'lib',
    format: 'cjs',
    platform: 'browser',
    dts: false,
    clean: false,
    deps: {
      ...dshSemiClientDeps.deps,
      // 宿主运行时没有 npm 解析路径：任何留在产物里的 require 都会让整层插件加载失败。
      // color-hash 必须内联，否则会留下 require("color-hash")。
      alwaysBundle: [
        ...dshSemiClientDeps.deps.alwaysBundle,
        /^color-hash(?:\/|$)/u,
        // Markdown 渲染与代码注释识别：宿主没有 npm 解析路径，必须内联。
        /^(?:marked|dompurify|p-limit|marked-frontmatter|json-to-frontmatter-html|tree-to-html|js-yaml)(?:\/|$)/u,
        /^prismjs(?:\/|$)/u,
      ],
      neverBundle: [...CLIENT_EXTERNALS],
    },
    alias: dshSemiClientDeps.alias,
    onSuccess: inlineClientStyles,
    define: {
      'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
      __DSH_CONNECTOR_VERSION__: JSON.stringify(PACKAGE_VERSION),
    },
    outputOptions: {
      entryFileNames: 'client.js',
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(PLUGIN_ID)}, factory: (require) => {`,
      footer: 'return module.exports; } });',
      intro: 'var module = { exports: {} }; var exports = module.exports;',
    },
  },
] satisfies UserConfig[]
