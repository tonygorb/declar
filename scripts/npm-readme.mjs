// The npm page can't show the repo's relative images and links or the dark banner, so the package ships README.md with full
// links in its place: swapped in before npm pack, put back after. One README, so the two can't say different things.
// Usage: node scripts/npm-readme.mjs swap | restore
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const readme = root + 'README.md', kept = root + '.README.github.md'
const raw = 'https://raw.githubusercontent.com/tonygorb/declar/main/', blob = 'https://github.com/tonygorb/declar/blob/main/'
const forNpm = text => text.replace(/<picture>[\s\S]*?(<img [^>]*>)\s*<\/picture>/g, '$1')
  // The gallery holds each picture twice, and only GitHub hides the one for the other theme: npm keeps the light ones.
  // npm's column is 730px, too narrow for two at GitHub's 411, so they're 345 there
  .replace(/\s*<img [^>]*#gh-dark-mode-only"[^>]*>/g, '').replaceAll('#gh-light-mode-only', '').replaceAll('width="411"', 'width="345"')
  .replace(/src="(?!https?:)/g, 'src="' + raw).replace(/\]\((?!https?:|#)/g, '](' + blob)
if (process.argv[2] === 'swap') {
  if (existsSync(kept)) throw new Error('README.md is already swapped: run node scripts/npm-readme.mjs restore first.')
  renameSync(readme, kept)
  writeFileSync(readme, forNpm(readFileSync(kept, 'utf8')))
} else if (process.argv[2] === 'restore') {
  if (existsSync(kept)) renameSync(kept, readme)
} else throw new Error('Usage: node scripts/npm-readme.mjs swap | restore')
