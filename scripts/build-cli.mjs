// Bundles the server into dist-cli/main.js for the published package; dist-cli/cli.js, the command, checks Node and then runs it. Node won't strip TypeScript types inside node_modules,
// so `npx declarapp` must run plain JavaScript; dependencies stay external and install with the package.
import { build } from 'esbuild'
import { copyFileSync, cpSync } from 'node:fs'
await build({
  entryPoints: ['server/cli.ts'], outfile: 'dist-cli/main.js', bundle: true, platform: 'node', format: 'esm', target: 'node22',
  packages: 'external', logLevel: 'warning',
})
copyFileSync('scripts/cli-start.js', 'dist-cli/cli.js')
// The JS tokens sandbox runs as files of its own (server/js-tokens.ts), so it isn't in the bundle
cpSync('server/sandbox', 'dist-cli/sandbox', { recursive: true })
