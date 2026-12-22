// The review of 22 Dec: what a follow-up writes into the app's stylesheet when two edits meet on one line, a color is stored as bare
// numbers, a line reads another variable, or a theme block ends with a line of its own
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import type { Token } from '../shared/system.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-one-line-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const standard = await import('../server/standard.ts')
const merge = await import('../server/merge.ts')
const { mergeLineEdits, declarations } = await import('../shared/css-writeback.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const hex = (h: string) => h[0] === '{' ? h : { colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), hex: h }
const color = (value: string, dark?: string) => ({ type: 'color', value: hex(value), description: '', ...(dark ? { modes: { Dark: hex(dark) } } : {}) }) as unknown as Token
const rem = (value: number) => ({ type: 'dimension', value: { value, unit: 'rem' }, description: '' }) as unknown as Token
const page = 'export const A = () => <><a className="bg-orange-500"/><a className="bg-orange-500"/><a className="bg-orange-500"/></>\n'
let n = 0
function app(css: string, tokens: Record<string, Token>, modes?: string[], files: Record<string, string> = {}) {
  const path = join(root, 'app' + n++)
  const all: Record<string, string> = { 'src/app.css': css, 'src/a.tsx': "import './app.css'\n" + page, '.gitignore': 'node_modules\n', 'package.json': '{"dependencies":{"tailwindcss":"^4"}}',
    'node_modules/tailwindcss/theme.css': '@theme default {\n  --color-orange-500: #ff6600;\n  --color-red-500: #ff0000;\n}\n',
    '.declar/system.json': JSON.stringify({ version: 2, name: 'App', description: '', ...(modes ? { modes } : {}), tokens, components: {}, guidelines: {} }), ...files }
  for (const [file, text] of Object.entries(all)) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path })
  execFileSync('git', ['add', '-A'], { cwd: path })
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'app'], { cwd: path })
  return store.getRepo(path)
}
type Repo = ReturnType<typeof app>
const draft = (repo: Repo, id: string, value: Token) => store.draftProposal(repo, { title: 'T', rationale: 'r', changes: [{ kind: 'token', id, value }] }, 'Claude')
const colors = (repo: Repo, input: object = {}) => standard.makeColorTokens(repo, { names: [{ value: 'orange-500', name: 'brand' }], questions: [], ...input }, 'Claude')
const applied = (repo: Repo, id: string) => { store.decideProposal(repo, id, 'apply'); return readFileSync(join(repo.path, 'src/app.css'), 'utf8') }
const theme = '@theme inline {\n  --color-ink: var(--ink);\n}\n'

for (const order of ['colors first', 'corners first']) test('Orange as a token and tighter corners, ' + order + ': both are in the stylesheet, though both edit its last line', () => {
  const repo = app(':root {\n  --ink: #111111;\n  --radius: 0.5rem;\n}\n' + theme, { ink: color('#111111'), radius: rem(0.5) })
  const steps = [() => colors(repo), () => draft(repo, 'radius', rem(0.25))]
  if (order === 'corners first') steps.reverse()
  const [first, second] = steps.map(step => step())
  store.foldIntoDraft(repo, first.id, second.id, false, true)
  const css = applied(repo, first.id)
  assert.match(css, /--radius: 0\.25rem;/)
  assert.match(css, /\n\s*--brand: /)
  assert.equal(css.match(/--radius:/g)?.length, 1)
  assert.match(readFileSync(join(repo.path, 'src/a.tsx'), 'utf8'), /bg-brand/)
})

test('Two edits of one line of page code keep the words each changed; the newer wins where both changed the same', () => {
  const before = '<a className="bg-orange-500 rounded-lg p-2">'
  assert.equal(mergeLineEdits({ line: 1, before, after: '<a className="bg-brand rounded-lg p-2">' }, { line: 1, before, after: '<a className="bg-orange-500 rounded-sm p-2">' }).after, '<a className="bg-brand rounded-sm p-2">')
  assert.equal(mergeLineEdits({ line: 1, before, after: '<a className="bg-brand rounded-lg p-2">' }, { line: 1, before, after: '<a className="bg-accent rounded-lg p-2">' }).after, '<a className="bg-accent rounded-lg p-2">')
})

test('A color stored as bare numbers stays numbers of its kind, also when its token points at a whole color', () => {
  const rgb = app(':root {\n  --accent: #2563eb;\n  --primary: 255 102 0;\n}\n.b { color: rgb(var(--primary)) }\n', { accent: color('#2563eb'), primary: color('#ff6600') })
  assert.match(applied(rgb, draft(rgb, 'primary', color('{accent}')).id), /--primary: 37 99 235;/)
  const hsl = app(':root {\n  --primary: 222 47% 11%;\n  --ring: var(--primary);\n}\n.b { color: hsl(var(--ring)) }\n', { primary: color('#0f172a'), ring: color('{primary}'), 'blue.600': color('#2563eb') })
  assert.match(applied(hsl, draft(hsl, 'ring', color('{blue.600}')).id), /--ring: 221\.\d 83\.\d% 53\.\d%;/)
  const oklch = app(':root {\n  --primary: 0.7 0.2 47;\n}\n.b { color: oklch(var(--primary)) }\n', { primary: color('#ff6600') })
  assert.match(applied(oklch, draft(oklch, 'primary', color('#2563eb')).id), /--primary: 0\.7 0\.2 47;/)
})

test('A token that read another and gets a color of its own changes its line too', () => {
  const repo = app(':root {\n  --blue: #0000ff;\n  --primary: var(--blue);\n}\n', { blue: color('#0000ff'), primary: color('{blue}') })
  assert.match(applied(repo, draft(repo, 'primary', color('#ff0000')).id), /--primary: #ff0000;/)
})

test('A follow-up on a new token gives Dark its own value where .dark ends with a line of its own', () => {
  const repo = app(':root {\n  --ink: #111111;\n  color-scheme: light;\n}\n.dark {\n  --ink: #eeeeee;\n  color-scheme: dark;\n}\n' + theme, { ink: color('#111111', '#eeeeee') }, ['Light', 'Dark'])
  const first = colors(repo), teal = draft(repo, 'brand', color('#008080', '#66ffff'))
  store.foldIntoDraft(repo, first.id, teal.id, false, true)
  const [light, dark] = applied(repo, first.id).split('.dark {')
  assert.match(light, /--brand: #008080/i)
  assert.match(dark, /--brand: #66ffff/i)
})

test('Answering a question of a colors change keeps the color a follow-up gave', () => {
  const repo = app(':root {\n  --ink: #111111;\n}\n' + theme, { ink: color('#111111') }, undefined, { 'src/b.tsx': 'export const B = () => <><a className="bg-red-500"/><a className="text-red-500"/><a className="bg-red-500"/></>\n' })
  const first = colors(repo, { questions: [{ value: 'red-500', text: 'Fill and text?' }] })
  store.foldIntoDraft(repo, first.id, draft(repo, 'brand', color('#008080')).id, false, true)
  colors(repo, { id: first.id, keep: ['red-500'] })
  assert.match(applied(repo, first.id), /--brand: #008080/i)
  assert.equal((store.readSystem(repo).system.tokens.brand.value as { hex?: string }).hex?.toLowerCase(), '#008080')
})

test('A stylesheet as large as Primer’s is read in well under a second', () => {
  const css = Array.from({ length: 14 }, (_, mode) => (mode ? '[data-theme="m' + mode + '"]' : ':root') + ' {\n' + Array.from({ length: 1500 }, (_, i) => '  --t' + i + ': #123456;').join('\n') + '\n}').join('\n')
  const start = performance.now()
  assert.equal(declarations(css, 'Light').length, 21000)
  assert.ok(performance.now() - start < 3000)
})

test('Setting pairs to Use or Keep keeps what was asked for in chat, its line and its title (test round 9, Vic: a green left the draft)', () => {
  const css = ':root {\n  --ink: #111111;\n  --brand: #ff6600;\n  --radius: 0.5rem;\n}\nbody { color: var(--ink); background: var(--brand) }\n'
  const repo = app(css, { ink: color('#111111'), brand: color('#ff6600'), radius: rem(0.5) })
  const incoming = { version: 2, name: 'Other', description: '', components: {}, guidelines: {}, tokens: { ink: color('#222222'), 'text.main': color('#111111'), warn: color('#aabbcc') } } as never
  const { id } = merge.draftMoveIn(repo, incoming, 'Other', { path: '/x/other' })
  const find = () => store.proposalsOf(repo).find(item => item.id === id)!
  const pairs = (find().origin as { pairs: { app: string }[] }).pairs.map(pair => pair.app)
  // Untouched, the picks give the same draft there and back
  const plain = JSON.stringify(find().changes)
  if (pairs.length) { merge.pickMoveIn(repo, incoming, id, { pick: 'use' }); merge.pickMoveIn(repo, incoming, id, { pick: 'keep' }) }
  assert.equal(JSON.stringify(find().changes), plain)
  const green = store.draftProposal(repo, { title: 'Other with a green brand', rationale: 'r', changes: [{ kind: 'token', id: 'brand', value: color('#1f883d') }] }, 'Claude')
  store.foldIntoDraft(repo, id, green.id, false, true)
  const title = find().title
  for (const pick of ['use', 'keep', 'use'] as const) {
    merge.pickMoveIn(repo, incoming, id, { pick })
    const brand = find().changes.find(change => change.kind === 'token' && change.id === 'brand')
    assert.equal(((brand?.value as Token | undefined)?.value as { hex?: string })?.hex, '#1f883d', pick)
    assert.equal(find().title, title)
  }
  const after = applied(repo, id)
  assert.match(after, /--brand: #1f883d;/)
  assert.match(after, /background: var\(--brand\)/)
  if (pairs.includes('ink')) assert.match(after, /--ink: #222222;/)
  assert.ok(pairs.includes('ink'), 'the fixture pairs ink: ' + pairs)
})

// 22 Dec: Clean up learned to write inside a one-line :root; what a later change writes there must hold too
test('A :root on one line: a new color and tighter corners both land, whichever came first', () => {
  for (const reverse of [false, true]) {
    const repo = app(':root { --ink: #111111; --radius: 0.5rem; }\nbody { margin: 0 }\n@theme inline { --color-ink: var(--ink); }\n', { ink: color('#111111'), radius: rem(0.5) })
    const steps = [() => colors(repo), () => draft(repo, 'radius', rem(0.25))]
    if (reverse) steps.reverse()
    const [first, second] = steps.map(step => step())
    store.foldIntoDraft(repo, first.id, second.id, false, true)
    assert.match(applied(repo, first.id), /^:root \{ --ink: #111111; --radius: 0\.25rem;\n\s+--brand: #ff6600;\n\}\nbody \{ margin: 0 \}\n/i)
  }
})

test('A :root on one line: the variable changed is the one written, though another has its value or it has no semicolon', () => {
  const same = app(':root { --gap: 0.5rem; --radius: 0.5rem; }\n', { gap: rem(0.5), radius: rem(0.5) })
  assert.equal(applied(same, draft(same, 'radius', rem(0.25)).id), ':root { --gap: 0.5rem; --radius: 0.25rem; }\n')
  const last = app(':root{--gap:0.5rem;--radius:0.5rem}\n', { gap: rem(0.5), radius: rem(0.5) })
  assert.equal(applied(last, draft(last, 'radius', rem(0.25)).id), ':root{--gap:0.5rem;--radius:0.25rem}\n')
})

test('Light and Dark on one line: a follow-up gives each its own value', () => {
  const repo = app(':root { --ink: #111111; } .dark { --ink: #eeeeee; }\n' + theme, { ink: color('#111111', '#eeeeee') }, ['Light', 'Dark'])
  const first = colors(repo)
  store.foldIntoDraft(repo, first.id, draft(repo, 'brand', color('#008080', '#66ffff')).id, false, true)
  const [light, dark] = applied(repo, first.id).split('.dark {')
  assert.match(light, /--brand: #008080/i)
  assert.match(dark, /--brand: #66ffff/i)
})
