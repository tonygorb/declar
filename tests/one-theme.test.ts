// An app whose stylesheet has one theme, set through a selector ([data-theme="paper"], or ":root, .dark" together): the import brings its
// colors in as the system's only values. A new color was then saved in the system file alone, and the app stayed as it was, unsaid
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import type { Token } from '../shared/system.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-one-theme-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { codeSystem } = await import('../server/adopt.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), hex: h })
const block = (selector: string, page: string, ink = '#222222') => selector + ' {\n  --page: ' + page + ';\n  --ink: ' + ink + ';\n  --line: var(--ink);\n}\n'
let n = 0
/** An app with these stylesheets, and the system its import makes */
function app(sheets: Record<string, string>) {
  const path = join(root, 'app' + n++), files: Record<string, string> = { ...sheets, 'src/main.ts': Object.keys(sheets).map(file => "import './" + file.slice(4) + "'\n").join('') }
  for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path })
  const repo = store.getRepo(path), { system } = codeSystem(repo)!
  mkdirSync(join(path, '.declar')); writeFileSync(join(path, '.declar/system.json'), JSON.stringify(system))
  execFileSync('git', ['add', '-A'], { cwd: path })
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'app'], { cwd: path })
  const change = (id: string, value: unknown) => ({ title: 'T', rationale: 'r', changes: [{ kind: 'token', id, value: { ...system.tokens[id], value } as unknown as Token }] })
  return { system, write: (file: string, text: string) => writeFileSync(join(path, file), text), css: (file = Object.keys(sheets)[0]) => readFileSync(join(path, file), 'utf8'),
    saveDark: (id: string, value: unknown) => { const token = store.readSystem(repo).system.tokens[id]; store.saveOwnEdit(repo, { title: 'T', rationale: 'r', changes: [{ kind: 'token', id, value: { ...token, modes: { Dark: value } } as unknown as Token }] }, 'You') },
    save: (id: string, value: unknown) => store.saveOwnEdit(repo, change(id, value), 'You'),
    apply: (id: string, value: unknown) => { const item = store.draftProposal(repo, change(id, value), 'Claude'); store.decideProposal(repo, item.id, 'apply'); return item } }
}

for (const selector of ['[data-theme="paper"]', ':root, [data-theme="paper"]', ':root,\n[data-theme="paper"]', ':root,\n.dark', '.dark']) test('A color of an app’s only theme, ' + JSON.stringify(selector) + ', is written on its own line, by hand and by Apply', () => {
  const css = block(selector, '#f5ede4')
  const own = app({ 'src/theme.css': css })
  assert.deepEqual([own.system.modes ?? [], Object.keys(own.system.tokens).sort()], [[], ['ink', 'line', 'page']])
  own.save('page', hex('#ffeedd'))
  assert.equal(own.css(), css.replace('#f5ede4', '#ffeedd'))
  const drafted = app({ 'src/theme.css': css }), item = drafted.apply('page', hex('#ffeedd'))
  assert.equal(drafted.css(), css.replace('#f5ede4', '#ffeedd'))
  assert.deepEqual(item.writeBack!.map(file => [file.path, file.rows.map(row => [row.variable, row.now, row.after])]), [['src/theme.css', [['--page', '#f5ede4', '#ffeedd']]]])
  // A color that follows another keeps following
  drafted.apply('line', '{page}')
  assert.match(drafted.css(), /--line: var\(--page\);/)
})

test('A theme class on the page itself, :root.light or html.dark, is that theme, and its line is the one written', () => {
  const night = block(':root', '#101010', '#eeeeee'), css = night + block(':root.light', '#ffffff')
  const own = app({ 'src/theme.css': css })
  assert.deepEqual(own.system.modes, ['Default', 'Light'])
  own.save('page', hex('#202020'))
  assert.equal(own.css(), css.replace('#101010', '#202020'))
  const dark = block(':root', '#ffffff') + block('html.dark', '#101010', '#eeeeee'), item = app({ 'src/theme.css': dark })
  assert.deepEqual([item.system.modes, item.system.tokens.ink.modes?.Dark !== undefined], [['Light', 'Dark'], true])
})

test('A color one part of a page sets in a theme is left alone', () => {
  const css = block(':root', '#ffffff') + block('.dark', '#101010') + block('.dark .code', '#333333')
  const own = app({ 'src/theme.css': css })
  own.save('page', hex('#fafafa'))
  own.saveDark('page', hex('#202020'))
  assert.equal(own.css(), css.replace('#ffffff', '#fafafa').replace('#101010', '#202020'))
})

test('With a stylesheet for each theme, only the one whose colors came in is written', () => {
  const paper = block('[data-theme="paper"]', '#f5ede4') + '[data-theme="paper"] {\n  --gap: 8px;\n}\n', night = block('[data-theme="night"]', '#101010', '#eeeeee')
  const own = app({ 'src/night.css': night, 'src/paper.css': paper })
  assert.equal((own.system.tokens.page.value as { hex?: string; components: number[] }).components[0], 0xf5 / 255)
  own.save('page', hex('#ffeedd'))
  assert.deepEqual([own.css('src/paper.css'), own.css('src/night.css')], [paper.replace('#f5ede4', '#ffeedd'), night])
})

test('A theme beside a :root that sets the same color is not written in :root’s place', () => {
  const base = block(':root', '#ffffff') + ':root {\n  --gap: 8px;\n}\n', paper = block('[data-theme="paper"]', '#f5ede4')
  const own = app({ 'src/base.css': base, 'src/paper.css': paper })
  own.save('page', hex('#fafafa'))
  assert.deepEqual([own.css('src/base.css'), own.css('src/paper.css')], [base.replace('#ffffff', '#fafafa'), paper])
  // Nor once the theme's stylesheet has grown past it
  const grown = paper + '[data-theme="paper"] {\n' + Array.from({ length: 9 }, (_, i) => '  --more-' + i + ': 1px;\n').join('') + '}\n'
  own.write('src/paper.css', grown)
  own.save('page', hex('#f0f0f0'))
  assert.deepEqual([own.css('src/base.css'), own.css('src/paper.css')], [base.replace('#ffffff', '#f0f0f0'), grown])
})
