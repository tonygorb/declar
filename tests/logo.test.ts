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

// D102 beta kit (design): below 32 px the favicon is the flat graphite tile; About, at 180 px and up, shows the app icon
test('the tab shows the design’s favicon set and About shows the approved app icon', () => {
  assert.equal(hash(readFileSync(join(root, 'public/app-icon.svg'))), hash(fixture('declar-app-icon.svg')))
  const html = readFileSync(join(root, 'index.html'), 'utf8')
  for (const line of ['<link rel="icon" href="/favicon.ico" sizes="48x48">', '<link rel="icon" href="/favicon.svg" type="image/svg+xml">', '<link rel="apple-touch-icon" href="/apple-touch-icon.png">', '<link rel="manifest" href="/site.webmanifest">']) assert.ok(html.includes(line), line)
  for (const file of ['favicon.svg', 'favicon.ico', 'favicon-16.png', 'favicon-32.png', 'favicon-48.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'site.webmanifest']) assert.ok(existsSync(join(root, 'public', file)), file)
  assert.match(readFileSync(join(root, 'public/favicon.svg'), 'utf8'), /fill="#282828"/)
  assert.match(readFileSync(join(root, 'src/app/settings.tsx'), 'utf8'), /<span className="av app"><img src="\.\/app-icon\.svg"/)
})

test('the flat symbol and the wordmark are the design’s paths', () => {
  assert.ok(fixture('declar-symbol-black.svg').toString().includes(`d="${logoPath}"`))
  assert.ok(fixture('declar-wordmark-black.svg').toString().includes(`d="${wordPath}"`))
})

test('the fixtures match the design, where the design is here', (t) => {
  const design = join(process.env.DECLAR_DESIGN_FILES || 'none', 'logo')
  if (!existsSync(design)) return t.skip('DECLAR_DESIGN_FILES doesn’t name the design’s files')
  for (const name of ['declar-app-icon.svg', 'declar-symbol-black.svg', 'declar-wordmark-black.svg']) assert.equal(hash(fixture(name)), hash(readFileSync(join(design, name))), name)
})

test('no other copy of a logo is drawn in the source', () => {
  const files: string[] = []
  const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (/\.(tsx?|css|html|svg)$/.test(name)) files.push(path) } }
  walk(join(root, 'src'))
  const holders = files.filter(path => { const text = readFileSync(path, 'utf8'); return text.includes(logoPath.slice(0, 24)) || text.includes(wordPath.slice(0, 24)) || text.includes('feTurbulence') })
  assert.deepEqual(holders.map(path => path.slice(root.length).replaceAll('\\', '/')), ['src/app/hub/logo.ts'])
})

test('every D drawn in the source is the D013 path, and no older mark is left', () => {
  const files: string[] = []
  const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (/\.(tsx?|html|svg)$/.test(name)) files.push(path) } }
  walk(join(root, 'src'))
  for (const path of files) {
    const text = readFileSync(path, 'utf8')
    // A D is a path in the logo's 140 by 124 box, or a path that starts as the D does; either must be logoPath
    for (const m of text.matchAll(/viewBox="0 0 140 124"[^>]*>\s*<path d=(?:"([^"]*)"|\{(\w+)\})/g)) assert.ok(m[1] === logoPath || m[2] === 'logoPath', path.slice(root.length) + ': ' + (m[1] ?? m[2]))
    for (const m of text.matchAll(/d="(M0 0H\d[^"]*)"/g)) assert.equal(m[1], logoPath, path.slice(root.length))
    // The three skewed bars (the mark before D013)
    assert.ok(!/className="logo"[^>]*>\s*<span \/><span \/><span \/>/.test(text), path.slice(root.length) + ' draws the old mark')
  }
})

test('every Declar tile is the graphite tile in Light and Dark (D013; 13 Dec 23:14: gray-800 tile, light D, faint top rim; never ink or white)', () => {
  const tsx: string[] = []
  const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (/\.tsx$/.test(name)) tsx.push(path) } }
  walk(join(root, 'src/app'))
  // The class of each element that holds the D: <span className="x"><Logo …/> or <Icon name="logo" …/>
  const tiles = new Set<string>()
  for (const path of tsx) for (const m of readFileSync(path, 'utf8').matchAll(/className="([\w-]+)"[^>]*>\s*<(?:Logo\b|Icon name="logo")/g)) tiles.add(m[1])
  assert.ok(tiles.size >= 4, [...tiles].join(', '))
  const css = readFileSync(join(root, 'src/app/hub/components.css'), 'utf8')
  const rule = /\n:is\(([^)]*)\) \{ background: #282828; color: #f5f5f5; box-shadow: inset 0 \.5px 0 rgb\(255 255 255 \/ \.14\); \}/.exec(css)
  assert.ok(rule, 'the tile rule, with no theme selector')
  const listed = rule![1].split(',').map(item => item.trim().split(' ').pop()!.replace(/^\./, ''))
  for (const tile of tiles) assert.ok(listed.includes(tile), tile + ' has no graphite tile')
})

test('two projects with one title each add their folder, and only then', () => {
  const folders = clashingFolders([
    { id: 'a', title: 'Declar Starter', path: '/Users/t/Desktop/declar' },
    { id: 'b', title: 'Declar Starter', path: '/Users/t/Desktop/declar/.claude/worktrees/beta' },
    { id: 'c', title: 'my-system', path: '/Users/t/Projects/my-system' }])
  assert.deepEqual([...folders], [['a', 'declar'], ['b', 'beta']])
})

test('the favicon files are the design’s, where the design is here (D102)', (t) => {
  const design = join(process.env.DECLAR_DESIGN_FILES || 'none', 'favicon')
  if (!existsSync(design)) return t.skip('DECLAR_DESIGN_FILES doesn’t name the design’s files')
  for (const name of ['favicon.svg', 'favicon.ico', 'favicon-16.png', 'favicon-32.png', 'favicon-48.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'site.webmanifest']) assert.equal(hash(readFileSync(join(root, 'public', name))), hash(readFileSync(join(design, name))), name)
})
