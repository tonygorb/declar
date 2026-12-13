// Regenerates shared/open-fonts.json: the families Google Fonts publishes, each with its license, read from a checkout of
// github.com/google/fonts (card, 13 Dec 20:18: "Google Fonts list, from GitHub"). Only the METADATA.pb files are needed:
//   git clone --depth 1 --filter=blob:none --no-checkout https://github.com/google/fonts.git fonts && cd fonts
//   git sparse-checkout init --no-cone
//   printf '/ofl/*/METADATA.pb\n/apache/*/METADATA.pb\n/ufl/*/METADATA.pb\n' > .git/info/sparse-checkout && git checkout
//   node scripts/library/open-fonts.ts <path to that checkout>
// Each family's display name is its METADATA.pb name field; its license is the top folder (ofl, apache, ufl). No font files.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2]
if (!root || !existsSync(join(root, 'ofl'))) throw new Error('Give the path to a google/fonts checkout (see the top of this file).')
const licenses = { ofl: 'OFL', apache: 'Apache-2.0', ufl: 'UFL' } as const
const fonts: Record<string, string> = {}
for (const [folder, license] of Object.entries(licenses)) {
  for (const family of readdirSync(join(root, folder)).sort()) {
    const file = join(root, folder, family, 'METADATA.pb')
    if (!existsSync(file)) continue
    const name = /^name:\s*"([^"]+)"/m.exec(readFileSync(file, 'utf8'))?.[1]
    if (name) fonts[name] = license
  }
}
const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
const out = {
  source: { repo: 'https://github.com/google/fonts', commit: git('rev-parse', 'HEAD'), date: git('log', '-1', '--format=%cI'), note: 'Family names (METADATA.pb name) and their license folder; regenerate with scripts/library/open-fonts.ts' },
  fonts: Object.fromEntries(Object.entries(fonts).sort(([a], [b]) => a.localeCompare(b, 'en')))
}
writeFileSync(new URL('../../shared/open-fonts.json', import.meta.url), JSON.stringify(out, null, 0).replace(/,"/g, ',\n"') + '\n')
console.log(Object.keys(fonts).length + ' families from google/fonts ' + out.source.commit.slice(0, 7))
