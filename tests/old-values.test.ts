// A saved value whose stylesheet line Declar can't write: the change says which values the app still has as they were, and never says
// so of a value the app took, or of one its stylesheets don't set
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import type { Token } from '../shared/system.ts'
import { oldRequest, oldValue, wroteNote } from '../src/app/model.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-old-values-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), hex: h })
const color = (value: string, dark?: string) => ({ type: 'color', value: hex(value), description: '', ...(dark ? { modes: { Dark: hex(dark) } } : {}) }) as unknown as Token
let n = 0
function app(css: string, tokens: Record<string, Token>, modes?: string[]) {
  const path = join(root, 'app' + n++)
  for (const [file, text] of Object.entries({ 'src/app.css': css, 'src/main.ts': "import './app.css'\n", '.declar/system.json': JSON.stringify({ version: 2, name: 'App', description: '', ...(modes ? { modes } : {}), tokens, components: {}, guidelines: {} }) })) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path })
  execFileSync('git', ['add', '-A'], { cwd: path })
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'app'], { cwd: path })
  const repo = store.getRepo(path), input = (changes: Record<string, Token>) => ({ title: 'T', rationale: 'r', changes: Object.entries(changes).map(([id, value]) => ({ kind: 'token', id, value })) })
  return { write: (text: string) => writeFileSync(join(path, 'src/app.css'), text), css: () => readFileSync(join(path, 'src/app.css'), 'utf8'),
    save: (changes: Record<string, Token>) => store.saveOwnEdit(repo, input(changes), 'You'),
    apply: (changes: Record<string, Token>) => { const { id } = store.draftProposal(repo, input(changes), 'Claude'); store.decideProposal(repo, id, 'apply'); return id },
    revert: (id: string) => { const back = store.draftRevert(repo, id, 'You'); store.decideProposal(repo, back.id, 'apply'); return back.id },
    change: (id?: string) => store.workspace(repo).proposals.find(item => id ? item.id === id : item.status === 'applied')! }
}
const own = ':root[data-preset="ink"] {\n  --page: #ffffff;\n}\n:root {\n  --ink: #111111;\n}\n'

test('Saved by hand, a value whose line Declar can’t write is named, and goes once the stylesheet has it', () => {
  const it = app(own, { page: color('#ffffff'), ink: color('#111111') })
  const { missed } = it.save({ page: color('#ffeedd') })
  assert.deepEqual(missed, [{ path: 'src/app.css', line: 2, variable: '--page', token: 'page', mode: 'Default', now: '#ffffff', after: '#ffeedd' }])
  assert.equal(it.css(), own)
  assert.equal(oldValue(missed!, []), 'your app still has the old value')
  assert.equal(wroteNote(it.change()), 'Wrote .declar/system.json. Publish sends it for review.')
  // Saved again over it: the app still has the first one
  assert.deepEqual(it.save({ page: color('#ffddcc') }).missed!.map(value => [value.now, value.after]), [['#ffffff', '#ffddcc']])
  assert.equal(it.change().missed!.length, 1)
  // An agent, or the person, writes the line
  it.write(own.replace('#ffffff', '#ffddcc'))
  assert.equal(it.change().missed, undefined)
})

test('Applied, the values that were written are said, except the ones that weren’t', () => {
  const it = app(own, { page: color('#ffffff'), ink: color('#111111') })
  const id = it.apply({ page: color('#ffeedd'), ink: color('#222222') }), change = it.change(id)
  assert.equal(it.css(), own.replace('#111111', '#222222'))
  assert.equal(wroteNote(change), 'Wrote src/app.css, except 1 value. Declar didn’t build it or compare its screens, so look at it before you publish.')
  assert.equal(oldRequest(change.missed!, []), 'Some values in my design system didn’t reach my app’s stylesheet. Set only these, and keep how the file writes its themes:\n- --page, src/app.css line 2, from #ffffff to #ffeedd\nChange nothing else.')
  // Taken back, the app has the value the system has
  assert.equal(it.change(it.revert(id)).missed, undefined)
  assert.equal(it.change(id).missed, undefined)
})

test('Only the mode whose line wasn’t written is named', () => {
  const css = ':root {\n  --page: #ffffff;\n}\n.dark {\n  --page:\n    #111111;\n}\n'
  const it = app(css, { page: color('#ffffff', '#111111') }, ['Light', 'Dark']), { missed } = it.save({ page: color('#fafafa', '#222222') })
  assert.deepEqual(missed!.map(value => [value.mode, value.line, value.now, value.after]), [['Dark', 5, '#111111', '#222222']])
  assert.equal(oldValue(missed!, ['Light', 'Dark']), 'your app still has the old Dark value')
})

test('A value the app took, and one its stylesheet doesn’t set, are never called old', () => {
  const it = app(own, { ink: color('#111111'), extra: color('#333333') })
  assert.equal(it.save({ ink: color('#222222') }).missed, undefined)
  assert.equal(it.save({ extra: color('#444444') }).missed, undefined)
  const change = it.change(it.apply({ extra: color('#555555') }))
  assert.equal(wroteNote(change), 'Wrote .declar/system.json. Your app’s code isn’t touched; Publish sends it for review.')
  // A Dark value where the stylesheet has no Dark: there is no old one
  const light = app(':root {\n  --page: #ffffff;\n}\n', { page: color('#ffffff') }, ['Light', 'Dark'])
  assert.equal(light.save({ page: color('#ffffff', '#111111') }).missed, undefined)
})
