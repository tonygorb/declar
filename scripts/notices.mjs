// Writes THIRD-PARTY-NOTICES.txt: the license of everything the published package carries inside it. It builds the app in memory
// and lists the npm packages the browser bundle really holds, then the fonts, icons, brand marks and Library systems.
// The server's own dependencies install from npm with their licenses, so they aren't listed.   npm run notices
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'vite'

const root = new URL('..', import.meta.url).pathname
const packages = new Set(['@fontsource-variable/onest', '@fontsource-variable/geist'])
await build({ root, logLevel: 'error', build: { write: false }, plugins: [{ name: 'notices', moduleParsed({ id }) {
  const name = id.split('/node_modules/').at(-1)?.match(/^(@[^/]+\/[^/]+|[^/]+)\//)?.[1]
  if (id.includes('/node_modules/') && name) packages.add(name)
} }] })

const part = (title, text) => '='.repeat(80) + '\n' + title + '\n' + '='.repeat(80) + '\n\n' + text.trim() + '\n'
const parts = [...packages].sort().map(name => {
  const dir = join(root, 'node_modules', name), { version, license } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const file = existsSync(dir) && readdirSync(dir).find(entry => /^licen[cs]e/i.test(entry))
  if (!file) throw new Error(name + ' ' + version + ' (' + license + ') ships no license file: add its text by hand.')
  return part(name + ' ' + version + ' · ' + license, readFileSync(join(dir, file), 'utf8'))
})
const extra = join(root, 'scripts/notices')
for (const file of readdirSync(extra).sort()) { const [title, ...text] = readFileSync(join(extra, file), 'utf8').split('\n'); parts.push(part(title, text.join('\n'))) }
writeFileSync(join(root, 'THIRD-PARTY-NOTICES.txt'), 'Declar is AGPL-3.0 (see LICENSE). It includes the work below, each under its own license.\n\n' + parts.join('\n'))
console.log(parts.length + ' notices: ' + [...packages].sort().join(', '))
