// An app that writes each color as light-dark(a, b) read as "0 colors", and the import filled the system from an image kit's
// stylesheet instead (23 Dec). A pair is read as the page's color-scheme shows it, and one side is written where it stands.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import type { Token } from '../shared/system.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-light-dark-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const adopt = await import('../server/adopt.ts')
const home = await import('../server/home.ts')
const { loadedSheets, pageScheme } = await import('../server/loaded.ts')
const { hexOf, toRgb } = await import('../shared/color.ts')
after(() => rmSync(root, { recursive: true, force: true }))

let n = 0
function app(files: Record<string, string>) {
  const path = join(root, 'app' + n++)
  for (const [file, text] of Object.entries({ 'package.json': '{}', ...files })) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path })
  execFileSync('git', ['add', '-A'], { cwd: path })
  return store.getRepo(path)
}
type Repo = ReturnType<typeof app>
const layout = "import './app.css'\nexport const A = () => <html><body /></html>\n"
const css = (scheme: string, more = '') => ':root {\n  ' + scheme + '\n  --ink: light-dark(#111111, #eeeeee);\n}\n' + more
const hex = (value: unknown) => { const rgb = toRgb(value as Parameters<typeof toRgb>[0])!; return hexOf(rgb).toLowerCase() }
const read = (repo: Repo) => {
  const tokens = Object.fromEntries((adopt.codeSystem(repo)?.changes ?? []).flatMap(c => c.kind === 'token' && c.value ? [[c.id, c.value as Token]] : []))
  return { modes: adopt.scan(repo).modes, of: (id: string) => tokens[id] && [hex(tokens[id].value), ...Object.entries(tokens[id].modes ?? {}).map(([mode, value]) => mode + ' ' + hex(value))].join(', ') }
}
const imported = (repo: Repo) => {
  store.initSystem(repo, { mode: 'blank' })
  store.decideProposal(repo, store.draftProposal(repo, { title: 'Import', rationale: 'r', changes: adopt.codeSystem(repo)!.changes }, 'Declar').id, 'apply')
  return (id: string, set: (token: Token) => Token) => store.draftProposal(repo, { title: 'T', rationale: 'r', changes: [{ kind: 'token', id, value: set(store.readSystem(repo).system.tokens[id]) }] }, 'Claude')
}
const color = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255) })
const dark = (h: string) => (token: Token) => ({ ...token, modes: { ...token.modes, Dark: color(h) } }) as unknown as Token

// ---------- Reading: which side shows is the page's color-scheme's to say (MDN)
const cases: [string, Record<string, string>, string, string[]?][] = [
  ['follows the system setting', { 'src/app.css': css('color-scheme: light dark;') }, '#111111, Dark #eeeeee', ['Light', 'Dark']],
  ['follows it, and pins a theme too', { 'src/app.css': css('color-scheme: light dark;', ':root[data-theme="light"] { color-scheme: light }\n:root[data-theme="dark"] { color-scheme: dark }\n') }, '#111111, Dark #eeeeee', ['Light', 'Dark']],
  ['sets no color-scheme, so the light side always shows', { 'src/app.css': css('') }, '#111111', []],
  ['is light only', { 'src/app.css': css('color-scheme: only light;') }, '#111111', []],
  ['is dark only', { 'src/app.css': css('color-scheme: dark;') }, '#eeeeee', []],
  ['turns dark with a class', { 'src/app.css': css('', '.dark { color-scheme: dark }\n') }, '#111111, Dark #eeeeee', ['Light', 'Dark']],
  ['turns dark with the system setting in a media query', { 'src/app.css': css('', '@media (prefers-color-scheme: dark) { :root { color-scheme: dark } }\n') }, '#111111, Dark #eeeeee', ['Light', 'Dark']],
  ['gives its dark theme a color of its own', { 'src/app.css': css('color-scheme: light dark;', '.dark { color-scheme: dark; --ink: #cccccc }\n') }, '#111111, Dark #cccccc'],
  ['makes one part dark, not the page', { 'src/app.css': css('', '.dark .code { color-scheme: dark }\n') }, '#111111', []],
  ['sets color-scheme in another stylesheet', { 'src/app.css': "@import './base.css';\n" + css(''), 'src/base.css': 'html { color-scheme: light dark }\n' }, '#111111, Dark #eeeeee'],
  ['sets it in the page’s meta tag', { 'src/app.css': css(''), 'index.html': '<head><meta name="color-scheme" content="light dark"></head>' }, '#111111, Dark #eeeeee'],
  ['lets next-themes set it', { 'src/app.css': css(''), 'src/theme.tsx': "import { ThemeProvider } from 'next-themes'\n" }, '#111111, Dark #eeeeee']
]
for (const [name, files, ink, modes] of cases) test('light-dark() in an app that ' + name, () => {
  const found = read(app({ 'src/layout.tsx': layout, ...files }))
  assert.equal(found.of('ink'), ink)
  if (modes) assert.deepEqual(found.modes, modes)
})
test('A color-scheme on one control says nothing about the page', () => {
  assert.equal(pageScheme(app({ 'src/a.tsx': "export const A = () => <input style={{ colorScheme: 'dark' }} />\n" })), '')
})
test('A pair inside a shadow, one of variables and one in @theme are read side by side', () => {
  const found = adopt.codeSystem(app({ 'src/layout.tsx': layout, 'src/app.css': css('color-scheme: light dark;\n  --shadow: 0 1px 2px light-dark(#111111, #000000);\n  --text: light-dark(var(--ink), #ffffff);', '@theme { --color-brand: light-dark(#aa0000, #ff5555) }\n') }))!.system.tokens
  assert.equal(hex((found.shadow.value as unknown as { color: unknown }).color), '#111111')
  assert.equal(hex((found.shadow.modes!.Dark as unknown as { color: unknown }).color), '#000000')
  assert.equal(found.text.value, '{ink}')
  assert.equal(hex(found.text.modes!.Dark), '#ffffff')
  assert.equal(hex(found['color.brand'].value) + hex(found['color.brand'].modes!.Dark), '#aa0000#ff5555')
})

// ---------- Writing
const text = (repo: Repo) => readFileSync(join(repo.path, 'src/app.css'), 'utf8')
test('A new dark color changes the dark side alone, a new light one the light side, and both at once both', () => {
  const repo = app({ 'src/layout.tsx': layout, 'src/app.css': css('color-scheme: light dark;') }), change = imported(repo)
  store.decideProposal(repo, change('ink', dark('#dddddd')).id, 'apply')
  assert.match(text(repo), /--ink: light-dark\(#111111, #dddddd\);/)
  store.decideProposal(repo, change('ink', token => ({ ...token, value: color('#222222') }) as unknown as Token).id, 'apply')
  assert.match(text(repo), /--ink: light-dark\(#222222, #dddddd\);/)
  store.decideProposal(repo, change('ink', token => ({ ...dark('#cccccc')(token), value: color('#333333') }) as unknown as Token).id, 'apply')
  assert.match(text(repo), /--ink: light-dark\(#333333, #cccccc\);/)
  assert.equal(read(repo).of('ink'), '#333333, Dark #cccccc')
})
test('In a dark-only app the one color is the dark side, and transparent takes a color', () => {
  const repo = app({ 'src/layout.tsx': layout, 'src/app.css': css('color-scheme: dark;\n  --glow: light-dark(#ffffff, transparent);') }), change = imported(repo)
  store.decideProposal(repo, change('ink', token => ({ ...token, value: color('#dddddd') }) as unknown as Token).id, 'apply')
  store.decideProposal(repo, change('glow', token => ({ ...token, value: color('#aabbcc') }) as unknown as Token).id, 'apply')
  assert.match(text(repo), /--ink: light-dark\(#111111, #dddddd\);/)
  assert.match(text(repo), /--glow: light-dark\(#ffffff, #aabbcc\);/)
})
test('A theme block’s own color is the one written, not the pair it overrides', () => {
  const repo = app({ 'src/layout.tsx': layout, 'src/app.css': css('color-scheme: light dark;', '.dark { color-scheme: dark; --ink: #cccccc }\n') }), change = imported(repo)
  store.decideProposal(repo, change('ink', dark('#dddddd')).id, 'apply')
  assert.match(text(repo), /light-dark\(#111111, #eeeeee\)/)
  assert.match(text(repo), /--ink: #dddddd \}/)
})
test('A side that can’t be written by itself stops the change, says so, and writes nothing', () => {
  const repo = app({ 'src/layout.tsx': layout, 'src/app.css': css('color-scheme: light dark;\n  --paper: light-dark(\n    #ffffff,\n    #000000\n  );') }), change = imported(repo), was = text(repo)
  assert.throws(() => change('paper', dark('#101010')), /--paper holds its light and dark values together in src\/app\.css, line 3, and Declar can’t change one of them there safely\. Nothing was changed\./)
  assert.equal(text(repo), was)
  // Read again after the person edits the line, the import says what the line says already
  writeFileSync(join(repo.path, 'src/app.css'), was.replace('#000000', '#101010'))
  assert.ok(change('paper', dark('#101010')))
})

// ---------- Stylesheets the app doesn't load
const kit = ':root {\n  --ground: #000000;\n  --ink: #f2f2f2;\n  --accent: #e0624a;\n  --well: #1a1a1a;\n}\n'
const beside = { 'media/kits/base/kit.css': kit, 'media/kits/mono/kit.css': kit, 'scripts/fixture.mjs': 'export const page = \'<link rel="stylesheet" href="kit.css">\'\n', 'media/deck/deck.html': '<link rel="stylesheet" href="shell.css"><script src="lib/a.js"></script>', 'media/deck/shell.css': kit }
test('A stylesheet only a script’s text or a page of its own names isn’t the app’s, and no change edits it', () => {
  const repo = app({ 'src/layout.tsx': layout, 'src/app.css': css('color-scheme: light dark;'), ...beside })
  assert.deepEqual([...loadedSheets(repo)!], ['src/app.css'])
  assert.deepEqual(Object.keys(adopt.codeSystem(repo)!.system.tokens), ['ink'])
  const change = imported(repo)
  store.decideProposal(repo, change('ink', dark('#dddddd')).id, 'apply')
  assert.equal(readFileSync(join(repo.path, 'media/kits/base/kit.css'), 'utf8'), kit)
})
test('Pages are the app where no code imports a stylesheet, and an app’s own root address still counts', () => {
  assert.deepEqual([...loadedSheets(app({ 'site/about.html': '<link rel="stylesheet" href="about.css">', 'site/about.css': kit }))!], ['site/about.css'])
  assert.deepEqual([...loadedSheets(app({ 'app/root.tsx': 'export const A = () => <link rel="stylesheet" href="app.css" />\n', 'public/app.css': kit, 'other/app.css': kit }))!].includes('public/app.css'), true)
})
test('When the app’s own colors can’t be read, the app says so and takes none from another file', () => {
  const mixed = ':root {\n  --ink: color-mix(in srgb, red, blue);\n'
  const repo = app({ 'src/layout.tsx': layout, 'src/app.css': mixed + '}\n', ...beside }), found = adopt.scan(repo)
  assert.equal(found.file, undefined)
  assert.equal(adopt.codeSystem(repo), undefined)
  // The empty system's first turn then says "I found no colors, sizes or fonts I can read"
  store.initSystem(repo, { mode: 'blank' })
  assert.deepEqual(home.homeState(repo).unread, {})
  // With a value it can read, the first run lists the ones it can't by name
  const part = adopt.scan(app({ 'src/layout.tsx': layout, 'src/app.css': mixed + '  --radius: 8px;\n}\n', ...beside }))
  assert.deepEqual([part.file, part.tokens, part.issues.map(issue => issue.split(' ')[0])], ['src/app.css', 1, ['--ink']])
  assert.deepEqual(found.issues.map(issue => issue.split(' ')[0]), ['--ink'])
})
