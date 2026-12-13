// Bundles the server into dist-cli/cli.js for the published package. Node won't strip TypeScript types inside node_modules,
// so `npx declarapp` must run plain JavaScript; dependencies stay external and install with the package.
import { build } from 'esbuild'
await build({
  entryPoints: ['server/cli.ts'], outfile: 'dist-cli/cli.js', bundle: true, platform: 'node', format: 'esm', target: 'node22',
  packages: 'external', logLevel: 'warning',
})
