import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { clashingFolders } from '../shared/workspace.ts'
import { logoPath, wordPath } from '../src/app/hub/logo.ts'

// Declar's logo files are the design files, byte for byte (D013; 13 Dec 13:17: "make sure it uses the correct
// one everywhere"). tests/fixtures/brand holds copies of the design's files; where the design is on this machine, they are checked too.
const root = fileURLToPath(new URL('..', import.meta.url))
const fixture = (name: string) => readFileSync(join(root, 'tests/fixtures/brand', name))
const hash = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')

test('the favicon and About show the approved app icon', () => {
  assert.equal(hash(readFileSync(join(root, 'public/favicon.svg'))), hash(fixture('declar-app-icon.svg')))
  assert.match(readFileSync(join(root, 'index.html'), 'utf8'), /<link rel="icon" href="\.\/favicon\.svg">/)
  assert.match(readFileSync(join(root, 'src/app/settings.tsx'), 'utf8'), /<span className="av app"><img src="\.\/favicon\.svg"/)
})

test('the flat symbol and the wordmark are the design’s paths', () => {
  assert.ok(fixture('declar-symbol-black.svg').toString().includes(`d="${logoPath}"`))
  assert.ok(fixture('declar-wordmark-black.svg').toString().includes(`d="${wordPath}"`))
})

test('the fixtures match the design, where the design is here', (t) => {
  const hub = join(process.env.HOME ?? '', 'Projects/design/brand/logo')
  if (!existsSync(hub)) return t.skip('no design on this machine')
  for (const name of ['declar-app-icon.svg', 'declar-symbol-black.svg', 'declar-wordmark-black.svg']) assert.equal(hash(fixture(name)), hash(readFileSync(join(hub, name))), name)
})

test('no other copy of a logo is drawn in the source', () => {
  const files: string[] = []
  const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (/\.(tsx?|css|html|svg)$/.test(name)) files.push(path) } }
  walk(join(root, 'src'))
  const holders = files.filter(path => { const text = readFileSync(path, 'utf8'); return text.includes(logoPath.slice(0, 24)) || text.includes(wordPath.slice(0, 24)) || text.includes('feTurbulence') })
  assert.deepEqual(holders.map(path => path.slice(root.length)), ['src/app/hub/logo.ts'])
})

test('two projects with one title each add their folder, and only then', () => {
  const folders = clashingFolders([
    { id: 'a', title: 'Declar Starter', path: '/Users/t/Desktop/declar' },
    { id: 'b', title: 'Declar Starter', path: '/Users/t/Desktop/declar/.claude/worktrees/beta' },
    { id: 'c', title: 'my-system', path: '/Users/t/Projects/my-system' }])
  assert.deepEqual([...folders], [['a', 'declar'], ['b', 'beta']])
})
