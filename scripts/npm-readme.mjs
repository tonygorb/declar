// The npm page can't show the repo's relative images or the dark banner, so the package ships the beta kit's npm README
// (docs/release/npm-README.md, absolute image links) in place of README.md: swapped in before npm pack, put back after.
// Usage: node scripts/npm-readme.mjs swap | restore
import { copyFileSync, existsSync, renameSync } from 'node:fs'

const root = new URL('..', import.meta.url).pathname
const readme = root + 'README.md', kept = root + '.README.github.md', npm = root + 'docs/release/npm-README.md'
if (process.argv[2] === 'swap') {
  if (existsSync(kept)) throw new Error('README.md is already swapped: run node scripts/npm-readme.mjs restore first.')
  renameSync(readme, kept)
  copyFileSync(npm, readme)
} else if (process.argv[2] === 'restore') {
  if (existsSync(kept)) renameSync(kept, readme)
} else throw new Error('Usage: node scripts/npm-readme.mjs swap | restore')
