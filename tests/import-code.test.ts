// 22 Dec, Declar imported from its own code: an unused stylesheet became its system, no component was found, and the type styles
// lost their letter spacing. Import reads what the app loads and what its code reuses
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { cssToResolver, spacedStyles } from '../shared/css-tokens.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-import-code-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const { codeSystem, scan } = await import('../server/adopt.ts')
const { loadedSheets, unsetVariables } = await import('../server/loaded.ts')
const { componentsOf, standardOf, stylesheetOf } = await import('../server/standard.ts'), { allFrom, foundOf } = await import('../src/app/found.ts')
const { sources } = await import('../server/adopt.ts')
after(() => rmSync(root, { recursive: true, force: true }))

let n = 0
function app(files: Record<string, string>) {
  const path = join(root, 'app' + ++n)
  for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
  return { id: 'x', path, name: 'app' } as never
}
const loaded = (files: Record<string, string>) => { const found = loadedSheets(app(files)); return found && [...found].sort() }
const old = ':root { --ink: #111111; --paper: #eeeeee; --a: 1px; --b: 2px; }'

test('a stylesheet the app does not load is not its system, and Clean up does not write to it', () => {
  const repo = app({ 'src/old.css': old, 'src/app.css': ':root { --ink: #222222; }', 'src/main.tsx': "import './app.css'\n// import './old.css'" })
  assert.deepEqual([scan(repo).file, scan(repo).tokens], ['src/app.css', 1])
  assert.equal(stylesheetOf(repo, sources(repo))?.path, 'src/app.css')
})

test('nothing loaded holds a token: nothing is drafted', () => {
  const repo = app({ 'src/old.css': old, 'src/app.css': '.card { --pad: 8px; } [data-theme="dark"] .code { --word: #ffffff; }', 'src/main.tsx': "import './app.css'" })
  assert.equal(scan(repo).file, undefined)
  assert.equal(codeSystem(repo), undefined)
})

test('every way an app loads a stylesheet counts', () => {
  assert.deepEqual(loaded({ 'a.css': old, 'b.css': old, 'index.html': '<link rel="stylesheet" href="/a.css?v=2">' }), ['a.css'])
  assert.deepEqual(loaded({ 'src/a.css': "@import './deep/b';\n@import url('c.css');", 'src/deep/b.css': old, 'src/c.css': old, 'src/d.css': old, 'src/x.tsx': "import '@/a.css'" }), ['src/a.css', 'src/c.css', 'src/deep/b.css'])
  assert.deepEqual(loaded({ 'packages/ui/src/t.css': old, 'packages/ui/old.css': old, 'apps/web/x.tsx': "import '@acme/ui/t.css'" }), ['packages/ui/src/t.css'])
  assert.deepEqual(loaded({ 'src/in.css': old, 'src/x.css': '', 'src/y.ts': "import './x.css'", 'package.json': '{"scripts":{"css":"tailwindcss -i ./src/in.css -o ./out.css"}}' }), ['src/in.css', 'src/x.css'])
})

test('when the repo does not show what it loads, every stylesheet is read', () => {
  assert.equal(loaded({ 'tokens.css': old }), undefined)
  assert.equal(loaded({ 'x.module.css': '.a {}', 'tokens.css': old, 'x.tsx': "import s from './x.module.css'" }), undefined)
  // The page links a built file that Git leaves out
  assert.equal(loaded({ 'src/in.css': old, 'src/x.css': '', 'src/y.ts': "import './x.css'", '.gitignore': 'dist\n', 'index.html': '<link rel="stylesheet" href="dist/app.css">' }), undefined)
  // A name that is text in code is no built file
  assert.deepEqual(loaded({ 'src/x.css': old, 'src/y.ts': "import './x.css'", 'make.ts': "export const page = `import './ui.css'`" }), ['src/x.css'])
})

test('variables the styles read and nothing sets are named, unless a fallback, code or a package sets them', () => {
  const css = '.a { color: var(--ink); background: var(--ink); margin: var(--gap); top: var(--x, 2px); left: var(--js); }'
  assert.deepEqual(unsetVariables(app({ 'a.css': css, 'a.tsx': "import './a.css'\nel.style.setProperty('--js', '1px')" })), ['--ink', '--gap'])
  // The scan says so only when they outnumber the tokens found
  const part = { 'a.tsx': "import './a.css'\nel.style.setProperty('--js', '1px')" }
  assert.deepEqual(scan(app({ ...part, 'a.css': ':root { --one: 1px; }\n' + css })).unset, ['--ink', '--gap'])
  assert.equal(scan(app({ ...part, 'a.css': ':root { --one: 1px; --two: 2px; }\n' + css })).unset, undefined)
  assert.deepEqual(unsetVariables(app({ 'a.css': css, 'a.tsx': "import './a.css'\nimport '@acme/themes/styles.css'" })), [])
})

test('components: shadcn under src, a ui folder, else what three files draw', () => {
  const names = (files: Record<string, string>) => { const repo = app(files); return componentsOf(repo, sources(repo)).map(c => c.name) }
  const button = 'export function Button() { return <button /> }'
  assert.deepEqual(names({ 'components.json': '{"aliases":{"ui":"@/components/ui"}}', 'src/components/ui/button.tsx': button }), ['Button'])
  assert.deepEqual(names({ 'src/ui/button.tsx': button, 'src/ui/card.tsx': 'export const CardHeader = () => null\nexport const Card = () => null\nexport const CARD_MS = 2' }), ['Button', 'Card'])
  const use = (name: string, from: string) => `import { ${name} } from '${from}'\nexport const Page = () => <${name} />`
  const files = { 'src/shell.tsx': 'export function Dialog() { return null }\nexport function DialogBody() { return null }\nexport function Once() { return null }', 'src/index.ts': "export * from './shell'",
    'src/a.tsx': "import { Dialog, DialogBody } from './shell'\nexport const Page = () => <Dialog><DialogBody /></Dialog>", 'src/b.tsx': use('Dialog', './index'), 'src/c.tsx': use('Dialog', '@/shell'), 'src/d.tsx': use('Once', './shell') }
  assert.deepEqual(names(files), ['Dialog'])
  // They come in with the tokens, each with its own file
  const system = codeSystem(app({ ...files, 'src/a.css': ':root { --ink: #111111; }', 'src/e.ts': "import './a.css'" }))!.system
  assert.deepEqual(Object.entries(system.components).map(([id, c]) => [id, c.source]), [['dialog', 'src/shell.tsx']])
})

test('components: beside the ui folder, any other of the app’s own that three files draw', () => {
  const list = (files: Record<string, string>) => { const repo = app(files); return componentsOf(repo, sources(repo)).map(c => c.name + ' ' + c.importedIn) }
  const page = (line: string, tag: string) => line + '\nexport const Page = () => <' + tag + ' />'
  const ui = { 'components.json': '{"aliases":{"ui":"@/components/ui"}}', 'src/components/ui/button.tsx': 'export function Button() { return <button /> }' }
  const card = { 'src/parts/Card/Card.tsx': 'const Card = () => <div />\nexport default Card', 'src/parts/Card/index.ts': "export { default } from './Card'", 'src/parts/index.ts': "export { default as Tile } from './Card'" }
  // By its own name, through index files, a default import called anything, and a name given on the way
  const drawn = { 'src/a.tsx': page("import Box from './parts/Card'", 'Box'), 'src/b.tsx': page("import { Tile } from './parts'", 'Tile'), 'src/c.tsx': page("import { Tile as Panel } from '@/parts'", 'Panel') }
  assert.deepEqual(list({ ...ui, ...card, ...drawn }), ['Button 0', 'Card 3'])
  // Two files, and a third that only brings it in, only names it, is a test or a story: not three
  const two = { 'src/a.tsx': drawn['src/a.tsx'], 'src/b.tsx': drawn['src/b.tsx'] }
  for (const [file, text] of [['src/c.tsx', "import { Tile } from './parts'\nexport const x = Tile"], ['src/c.tsx', 'const Card = () => <i />\nexport const Page = () => <Card />'], ['src/c.test.tsx', drawn['src/c.tsx']], ['src/c.stories.tsx', drawn['src/c.tsx']]]) assert.deepEqual(list({ ...ui, ...card, ...two, [file]: text }), ['Button 0'], file + ': ' + text)
  // A package's component isn't the app's own, and icons stay out
  const three = (line: string, tag: string) => Object.fromEntries(['a', 'b', 'c'].map(f => ['src/' + f + '.tsx', page(line, tag)]))
  assert.deepEqual(list({ ...ui, ...three("import { Link } from 'next/link'", 'Link') }), ['Button 0'])
  assert.deepEqual(list({ ...ui, 'src/components/icons/star.tsx': 'export const Star = () => <svg />', ...three("import { Star } from './components/icons/star'", 'Star') }), ['Button 0'])
})

test('components: what is listed stays listed beside new ones, and a use counts only for the file its import leads to', () => {
  const list = (files: Record<string, string>) => { const repo = app(files); return componentsOf(repo, sources(repo)).map(c => c.file.replace(/^src\//, '') + ' ' + c.name + ' ' + c.importedIn) }
  const page = (line: string, tag: string) => line + '\nexport default function Page() { return <' + tag + ' /> }', three = (at: string, line: string, tag: string) => Object.fromEntries(['a', 'b', 'c'].map(f => [at + f + '.tsx', page(line, tag)]))
  // No ui folder and none drawn in 3 files by its own name: all that its components folder holds is listed. A Card found through its
  // index file comes beside them, never in their place
  const folder = { 'src/components/Footer.tsx': 'export default function Footer() { return <p /> }', 'src/components/Navbar.tsx': 'const Navbar = () => <p />\nexport default Navbar', 'src/shell.tsx': "import Footer from './components/Footer'\nimport Navbar from './components/Navbar'\nexport default function Shell() { return <><Footer /><Navbar /></> }" }
  assert.deepEqual(list(folder), ['components/Footer.tsx Footer 1', 'components/Navbar.tsx Navbar 1'])
  assert.deepEqual(list({ ...folder, 'src/components/card/index.tsx': 'function Card() { return <div /> }\nexport default Card', ...three('src/', "import Box from 'components/card'", 'Box') }), [...list(folder), 'components/card/index.tsx Card 3'])
  // "@/icons" is src/icons, not a file of that name elsewhere; and icons stay out by a file's name as by a folder's
  const ui = { 'components.json': '{"aliases":{"ui":"@/components/ui"}}', 'src/components/ui/button.tsx': 'export function Button() { return <button /> }' }, button = 'components/ui/button.tsx Button 0'
  const star = 'export const Star = () => <svg />', shape = 'export const Shape = () => <p />'
  assert.deepEqual(list({ ...ui, 'src/marks/index.tsx': shape, 'src/calendar/marks.tsx': shape, ...three('src/', "import { Shape } from '@/marks'", 'Shape') }), [button, 'marks/index.tsx Shape 3'])
  assert.deepEqual(list({ ...ui, 'src/main/icons.tsx': star, ...three('src/', "import { Star } from './main/icons'", 'Star') }), [button])
  // Two files an import could mean: neither is counted
  assert.deepEqual(list({ ...ui, 'src/one/lib/shape.tsx': shape, 'src/two/lib/shape.tsx': shape, ...three('src/', "import { Shape } from '~lib/shape'", 'Shape') }), [button])
  // Three apps in one repo, each with a Card of its own, drawn once in each; and one they share, by its package's name
  const apps = Object.assign({}, ...['x', 'y', 'z'].map(a => ({ [`apps/${a}/package.json`]: `{"name":"${a}","dependencies":{"@acme/ui":"*"}}`, [`apps/${a}/src/parts/card.tsx`]: 'export const Card = () => <p />', [`apps/${a}/src/page.tsx`]: "import { Card } from '@/parts/card'\nimport { Tile } from '@acme/ui'\nexport default function Page() { return <><Card /><Tile /></> }" })))
  const found = list({ ...apps, 'packages/ui/package.json': '{"name":"@acme/ui"}', 'packages/ui/src/index.ts': "export * from './tile'", 'packages/ui/src/tile.tsx': 'export const Tile = () => <p />' })
  assert.ok(found.includes('packages/ui/src/tile.tsx Tile 3'), found.join('\n'))
  assert.deepEqual(found.filter(c => / Card [23]$/.test(c)), [])
})

test('several components in one file each say their own numbers, and one a person renamed is still found by its file', () => {
  const repo = app({ 'components.json': '{"aliases":{"ui":"@/components/ui"}}', 'src/components/ui/button.tsx': 'export function Button() { return <button /> }', 'src/parts.tsx': 'export const Pill = () => <i />\nexport const Row = () => <p />',
    ...Object.fromEntries(['a', 'b', 'c', 'd'].map(f => ['src/' + f + '.tsx', "import { Pill, Row } from './parts'\nexport const Page = () => <>" + (f === 'd' ? '' : '<Row />') + '<Pill /></>'])) })
  const std = standardOf(repo), says = (name: string, source: string) => foundOf(std, { name, source })?.importedIn
  assert.deepEqual([says('Pill', 'src/parts.tsx'), says('Row', 'src/parts.tsx'), says('Main button', 'src/components/ui/button.tsx'), says('Row', 'src/other.tsx')], [4, 3, 0, undefined])
  // The folder is named only when all of them lie in it
  assert.equal(allFrom(std, std.components.map(c => c.file)), undefined)
  assert.equal(allFrom(std, ['src/components/ui/button.tsx']), 'src/components/ui')
})

test('a style takes the letter spacing its rules set beside it, and none is a shadow where the variable is one', () => {
  const css = `:root { --type-h: 600 20px/24px Onest, sans-serif; --type-b: 400 14px/20px Onest, sans-serif; --track-h: -0.02em; --track-b: 0.01em; --tip: none; --float: 0 2px 8px rgb(0 0 0 / 0.2); --display: none; }
[data-theme="dark"] { --tip: var(--float); }
h1 { font: var(--type-h); letter-spacing: var(--track-h); } h2 { font: var(--type-h); }
p { font: var(--type-b); letter-spacing: var(--track-b); } li { font: var(--type-b); letter-spacing: var(--track-h); }`
  assert.deepEqual(spacedStyles([css]), { '--type-h': '--track-h' })
  const { resolver, issues } = cssToResolver(css, { letterSpacing: spacedStyles([css]) })
  const text = JSON.stringify(resolver)
  assert.match(text, /"letterSpacing":\{"value":-0.4,"unit":"px"\}/)
  assert.match(text, /"tip":\{"\$root":\{"\$type":"shadow","\$value":\{"color":\{[^}]*"alpha":0\}/)
  // What isn't known stays listed, never guessed
  assert.deepEqual(issues.map(issue => issue.split(' ')[0]).sort(), ['--display', '--track-b'])
})

test('Finding the components of a 2,000-file app takes no time to speak of', async () => {
  const { resolveIn } = await import('../server/loaded.ts')
  const files = Array.from({ length: 2000 }, (_, i) => 'src/f' + i % 60 + '/C' + i + '.tsx'), endings = ['', '.tsx', '.jsx', '.ts', '.js', '/index.tsx', '/index.jsx', '/index.ts', '/index.js']
  const start = performance.now()
  for (const file of files) for (const name of ['react', '@acme/kit', 'lodash/fp', '../f1/C1']) resolveIn(file, name, files, endings)
  assert.ok(performance.now() - start < 1500)
  assert.deepEqual(resolveIn('src/f2/C2.tsx', '../f1/C1', files, endings), ['src/f1/C1.tsx'])
  assert.deepEqual(resolveIn('src/f2/C2.tsx', '@/f1/C61', files, endings), ['src/f1/C61.tsx'])
})

test('Pages that name hundreds of files the repo lacks are read quickly, and one that Git ignores still counts as built', async () => {
  const { loadedSheets } = await import('../server/loaded.ts')
  const { getRepo } = await import('../server/store.ts')
  const { execFileSync } = await import('node:child_process')
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const path = mkdtempSync(join(tmpdir(), 'declar-pages-'))
  try {
    mkdirSync(join(path, 'site'))
    writeFileSync(join(path, 'site/app.css'), ':root { --ink: #111 }')
    writeFileSync(join(path, 'site/old.css'), ':root { --ink: #222 }')
    writeFileSync(join(path, '.gitignore'), 'dist\n')
    const page = (extra = '') => writeFileSync(join(path, 'site/index.html'), '<link rel="stylesheet" href="app.css">' + Array.from({ length: 600 }, (_, i) => '<link rel="stylesheet" href="gone/' + i + '.css">').join('') + extra)
    page()
    execFileSync('git', ['init', '-q', path])
    const start = performance.now()
    assert.deepEqual([...loadedSheets(getRepo(path))!], ['site/app.css'])
    assert.ok(performance.now() - start < 3000)
    page('<link rel="stylesheet" href="/dist/app.min.css">')
    assert.equal(loadedSheets(getRepo(path)), undefined)
  } finally { rmSync(path, { recursive: true, force: true }) }
})
