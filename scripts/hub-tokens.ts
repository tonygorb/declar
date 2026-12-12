// Prints Declar's own interface tokens, read from the design's system/tokens.css, as one DTCG resolver document.
// Usage: node scripts/hub-tokens.ts ~/Projects/design/system/tokens.css > declar-tokens.json
// Then import the file in Declar (Import, or drop it on the composer) and review it as one change.
import { readFileSync } from 'node:fs'
import { cssToResolver } from '../shared/css-tokens.ts'

const file = process.argv[2]
if (!file) { process.stderr.write('Usage: node scripts/hub-tokens.ts <path to tokens.css>\n'); process.exit(1) }
const { resolver, issues } = cssToResolver(readFileSync(file, 'utf8'), {
  name: 'Declar',
  // The design keeps these older names only so its own old pages keep working (see the comments in tokens.css).
  skip: ['--shell', '--canvas', '--panel', '--raise', '--line-2', '--r-xs', '--r-s', '--r', '--r-m', '--r-l', '--r-xl', '--mono', '--accent', '--accent-ink', '--on-accent'],
  // The design pairs each type style with its tracking in components.css.
  letterSpacing: { '--type-display': '--track-display', '--type-page': '--track-display', '--type-title': '--track-title', '--type-heading': '--track-heading' }
})
for (const issue of issues) process.stderr.write(issue + '\n')
process.stdout.write(JSON.stringify(resolver, null, 2) + '\n')
