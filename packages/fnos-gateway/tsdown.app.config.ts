import type { UserConfig } from 'tsdown'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { bridgeSourcePlugin } from './plugins/bridge-plugin.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))

export default {
  entry: {
    'gateway-proxy': 'src/cli.ts',
    'scripts/install-callback-helper': 'src/install-callback-helper/index.ts',
  },
  outDir: resolve(__dirname, '../../apps/fn-deepseek-harness/app'),
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  fixedExtension: false,
  dts: false,
  clean: false,
  plugins: [bridgeSourcePlugin()],
  noExternal: ['commander', 'connect', 'http-proxy-middleware', 'semver', 'better-sse', '@tnnevol/dsh-plugin-kit'],
  outExtension: () => ({ js: '.mjs' }),
} satisfies UserConfig
