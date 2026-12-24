import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

/**
 * 发布工作流的 npm 插件发布门禁契约。
 *
 * `build-release.yml` 在 `v*` Tag 上既要构建 FPK，也要通过 `pnpm run publish` 把
 * 运行时插件发到 npm；FPK 是瘦包，安装回调按清单精确版本从 npm 拉取插件，如果
 * `publish-release` 在 npm 发布成功前就定稿 Release，就会再次出现 issue #27 / #46
 * 那种「官方发布却装不上」的版本。这个测试钉住关键步骤与依赖关系，防止后续编辑
 * 工作流时悄悄拆掉门禁。
 */

const WORKFLOW = await readFile(new URL('../../../.github/workflows/build-release.yml', import.meta.url), 'utf8')

/** 取出某个 job 的 YAML 块（到下一个同级 job 定义或文件末尾）。 */
function jobBlock(workflow: string, job: string): string {
  const start = workflow.indexOf(`\n  ${job}:\n`)
  if (start < 0) throw new Error(`找不到 job：${job}`)
  const rest = workflow.slice(start + 1)
  const next = /\n {2}[a-zA-Z0-9_-]+:\n/u.exec(rest.slice(1))
  return next === null ? rest : rest.slice(0, next.index + 1)
}

describe('build-release.yml：v* Tag 同时发布 npm 插件并以发布成功作为 Release 门禁', () => {
  it('保留 v* Tag 与 workflow_dispatch 触发，并在 prepare-release 之后运行 publish-npm', () => {
    expect(WORKFLOW).toMatch(/tags:\s*\n\s*- "v\*"/u)
    expect(WORKFLOW).toContain('workflow_dispatch:')
    const block = jobBlock(WORKFLOW, 'publish-npm')
    expect(block).toMatch(/needs: prepare-release/u)
    expect(block).not.toMatch(/uses: \.\/\.github\/workflows/u)
  })

  it('publish-npm 先构建全部插件与 CLI，再调用 pnpm run publish 发布', () => {
    const block = jobBlock(WORKFLOW, 'publish-npm')
    expect(block).toContain('pnpm install --frozen-lockfile')
    expect(block).toContain("pnpm exec turbo run build --filter='./plugins/*...' --filter @tnnevol/fnos-dsh-cli")
    expect(block).toContain('pnpm run publish -- --all --skip-existing --skip-market-index')
  })

  it('publish-npm 使用临时 npmrc 注入 NODE_AUTH_TOKEN，先 whoami 自检再发布', () => {
    const block = jobBlock(WORKFLOW, 'publish-npm')
    const step = (name: string): number => block.indexOf(`- name: ${name}`)
    // 只在 step 环境变量里引用 secret，不把 token 写进文件或命令行。
    expect(block).toContain('NODE_AUTH_TOKEN: $' + '{{ secrets.NPM_TOKEN }}')
    expect(block).toContain('NPM_CONFIG_USERCONFIG=$RUNNER_TEMP/.npmrc')
    expect(block).toContain('//registry.npmjs.org/:_authToken=$' + '{NODE_AUTH_TOKEN}')
    expect(block).toContain('pnpm whoami --registry https://registry.npmjs.org/')
    expect(block).not.toMatch(/echo .*NODE_AUTH_TOKEN/u)
    expect(step('Build plugins and CLI before publishing')).toBeGreaterThan(-1)
    expect(step('Configure npm authentication')).toBeGreaterThan(step('Build plugins and CLI before publishing'))
    expect(step('Verify npm authentication')).toBeGreaterThan(step('Configure npm authentication'))
    expect(step('Publish plugins to npm')).toBeGreaterThan(step('Verify npm authentication'))
  })

  it('publish-release 必须等 publish-npm 与 build-dsh 都成功', () => {
    const block = jobBlock(WORKFLOW, 'publish-release')
    expect(block).toMatch(/needs: \[prepare-release, build-dsh, publish-npm\]/u)
    expect(block).toContain('pnpm run release:notes')
    expect(block).toContain('draft=false')
  })

  it('report-failure 纳入 npm 阶段：任一失败会保持草稿并在摘要列出 npm 状态', () => {
    const block = jobBlock(WORKFLOW, 'report-failure')
    expect(block).toMatch(/needs: \[prepare-release, build-dsh, publish-npm, publish-release\]/u)
    expect(block).toContain('needs.publish-npm.result')
    expect(block).toContain('NPM_RESULT: $' + '{{ needs.publish-npm.result }}')
    expect(block).toContain('| 发布 npm 插件 | $' + '{NPM_RESULT} |')
    expect(block).toContain('-F draft=true')
  })
})
