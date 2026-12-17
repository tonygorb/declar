// A person's own token edit (QA batch 1, 17 Dec; sc-entry-saved, sc-entry-publish, sc-elevation-edit): Save applies it at once
// as a version by them; saves in a row join that one version; Undo puts the value back; a shadow or text style is edited by
// the fields of its Add dialog
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-own-edit-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { editTokenDraft, partsOf, valueToText } = await import('../shared/edits.ts')
const { unpublished } = await import('../server/publish.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255), hex: h })
const px = (value: number) => ({ value, unit: 'px' })
function repoWith(name: string) {
  const path = join(root, name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'action.soft': { type: 'color', value: hex('#EEF0FF'), modes: { Dark: hex('#2C3555') }, description: '' },
    'ink.primary': { type: 'color', value: hex('#111111'), modes: { Dark: hex('#F2F2F2') }, description: '' },
    'elevation.2': { type: 'shadow', value: { color: { ...hex('#253888'), alpha: 0.2 }, offsetX: px(0), offsetY: px(2), blur: px(6), spread: px(0) }, description: '' },
    'text.body': { type: 'typography', value: { fontFamily: 'Onest', fontSize: px(16), fontWeight: 400, lineHeight: 1.5, letterSpacing: px(0) }, description: '' } } }, null, 2))
  return store.getRepo(path)
}
const fileOf = (repo: { path: string }) => JSON.parse(readFileSync(join(repo.path, '.declar/system.json'), 'utf8'))
const inFile = (repo: { path: string }, id: string, mode?: string) => valueToText(fileOf(repo).tokens[id], mode)
const edit = (repo: ReturnType<typeof repoWith>, id: string, values: Record<string, string>) =>
  editTokenDraft(store.workspace(repo).system, id, { description: '', values })!

test('Save applies a person’s edit at once as one version by them, and saves in a row join that version', () => {
  const repo = repoWith('own')
  const first = store.saveOwnEdit(repo, edit(repo, 'action.soft', { Light: '#EEF0FF', Dark: '#333E66' }), 'Tom')
  assert.equal(inFile(repo, 'action.soft', 'Dark').toUpperCase(), '#333E66')
  const applied = store.workspace(repo).proposals.filter(item => item.status === 'applied')
  assert.equal(applied.length, 1)
  assert.equal(applied[0].author, 'Tom')
  assert.equal(applied[0].title, 'action.soft in Dark')
  assert.deepEqual(unpublished(store.workspace(repo).proposals).map(item => item.id), [first.version])
  // A second save, nothing between: the same version, now with both tokens and the first value it replaced
  const second = store.saveOwnEdit(repo, edit(repo, 'ink.primary', { Light: '#222222', Dark: '#F2F2F2' }), 'Tom')
  assert.equal(second.version, first.version)
  const one = store.workspace(repo).proposals.filter(item => item.status === 'applied')
  assert.equal(one.length, 1)
  assert.deepEqual(one[0].changes.map(change => (change as { id: string }).id), ['action.soft', 'ink.primary'])
  assert.equal(one[0].title, 'action.soft and 1 more token')
  // The same token again keeps the value from before the version, so the version still reads from the first one
  store.saveOwnEdit(repo, edit(repo, 'action.soft', { Light: '#EEF0FF', Dark: '#444E77' }), 'Tom')
  const again = store.workspace(repo).proposals.find(item => item.status === 'applied')!
  assert.equal(again.changes.length, 2)
  assert.equal(valueToText(again.before[0] as never, 'Dark').toUpperCase(), '#2C3555')
})

test('A change drafted and applied between two saves starts a new version', () => {
  const repo = repoWith('between')
  const first = store.saveOwnEdit(repo, edit(repo, 'action.soft', { Light: '#EEF0FF', Dark: '#333E66' }), 'Tom')
  const other = store.draftProposal(repo, edit(repo, 'ink.primary', { Light: '#222222', Dark: '#F2F2F2' }), 'Declar')
  store.decideProposal(repo, other.id, 'apply')
  const next = store.saveOwnEdit(repo, edit(repo, 'action.soft', { Light: '#EEF0FF', Dark: '#444E77' }), 'Tom')
  assert.notEqual(next.version, first.version)
  assert.equal(store.workspace(repo).proposals.filter(item => item.status === 'applied').length, 3)
})

test('Undo puts the value back; undoing the only edit leaves no version', () => {
  const repo = repoWith('undo')
  const saved = store.saveOwnEdit(repo, edit(repo, 'action.soft', { Light: '#EEF0FF', Dark: '#333E66' }), 'Tom')
  store.saveOwnEdit(repo, saved.undo, 'Tom')
  assert.equal(inFile(repo, 'action.soft', 'Dark').toUpperCase(), '#2C3555')
  assert.equal(store.workspace(repo).proposals.filter(item => item.status === 'applied').length, 0)
  // Undo of the second of two saves keeps the first
  const a = store.saveOwnEdit(repo, edit(repo, 'action.soft', { Light: '#EEF0FF', Dark: '#333E66' }), 'Tom')
  const b = store.saveOwnEdit(repo, edit(repo, 'ink.primary', { Light: '#222222', Dark: '#F2F2F2' }), 'Tom')
  store.saveOwnEdit(repo, b.undo, 'Tom')
  const left = store.workspace(repo).proposals.filter(item => item.status === 'applied')
  assert.equal(left.length, 1)
  assert.equal(left[0].id, a.version)
  assert.deepEqual(left[0].changes.map(change => (change as { id: string }).id), ['action.soft'])
  assert.equal(inFile(repo, 'ink.primary'), '#111111')
})

test('A shadow and a text style are edited by the fields of their Add dialog', () => {
  const repo = repoWith('parts')
  const { system } = store.workspace(repo)
  assert.deepEqual(partsOf(system.tokens['elevation.2']), { offsetX: '0px', offsetY: '2px', blur: '6px', spread: '0px', color: '#25388833' })
  const shadow = editTokenDraft(system, 'elevation.2', { description: '', values: {}, parts: { Light: { ...partsOf(system.tokens['elevation.2'])!, blur: '12px' } } })!
  assert.equal((shadow.changes[0] as { value: { value: { blur: { value: number } } } }).value.value.blur.value, 12)
  const style = editTokenDraft(system, 'text.body', { description: '', values: {}, parts: { Light: { ...partsOf(system.tokens['text.body'])!, fontSize: '17px' } } })!
  assert.equal((style.changes[0] as { value: { value: { fontSize: { value: number } } } }).value.value.fontSize.value, 17)
  // Left as they are, nothing changes
  assert.equal(editTokenDraft(system, 'elevation.2', { description: '', values: {}, parts: { Light: partsOf(system.tokens['elevation.2'])! } }), undefined)
})
