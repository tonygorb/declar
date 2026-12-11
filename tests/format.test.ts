import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { formatLike } from '../server/format.ts'
import { validateSystem } from '../shared/system.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-format-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const starter = readFileSync(new URL('../.declar/system.json', import.meta.url), 'utf8')
function repo(name: string) {
  const path = join(root, name)
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  return store.getRepo(path)
}
const changedLines = (before: string, after: string) => {
  const a = before.split('\n'), b = after.split('\n')
  return { sameLength: a.length === b.length, changed: b.filter((line, index) => line !== a[index]) }
}

test('a validated system is written back byte for byte in its own layout', () => {
  assert.equal(formatLike(validateSystem(JSON.parse(starter)), starter), starter)
  const custom = '{\r\n    "b": 1.50,\r\n    "a": [ 1e2, "\\u00e9" ]\r\n}'
  assert.equal(formatLike({ a: [100, 'é'], b: 1.5 }, custom), '{\r\n    "b": 1.50,\r\n    "a": [\r\n        1e2,\r\n        "\\u00e9"\r\n    ]\r\n}')
  assert.equal(formatLike({ a: 1, b: undefined }), JSON.stringify({ a: 1 }, null, 2) + '\n')
})

test('approving a proposal changes only the lines it touches', () => {
  const a = repo('approve')
  store.initSystem(a, { mode: 'starter' })
  const file = join(a.path, '.declar/system.json')
  assert.equal(readFileSync(file, 'utf8'), starter)

  const token = store.workspace(a).system.tokens['surface.panel']
  const edit = store.draftProposal(a, { title: 'Reword panel', rationale: 'Clearer.', changes: [{ kind: 'token', id: 'surface.panel', value: { ...token, description: 'Main reading surface.' } }] }, 'Tester')
  store.decideProposal(a, edit.id, 'apply')
  const after = readFileSync(file, 'utf8')
  assert.deepEqual(changedLines(starter, after), { sameLength: true, changed: ['      "description": "Main reading surface."'] })
  assert.match(after, /1\.0,/)
  assert.equal(store.workspace(a).proposals[0].status, 'applied')

  const added = store.draftProposal(a, { title: 'Add accent', rationale: 'Needed.', changes: [{ kind: 'token', id: 'accent.new', value: { description: 'New accent.', type: 'color', value: { colorSpace: 'srgb', components: [0.5, 0.25, 1] } } }] }, 'Tester')
  store.decideProposal(a, added.id, 'apply')
  const entry = readFileSync(file, 'utf8').split('"accent.new": ')[1]
  assert.ok(entry.indexOf('"type"') < entry.indexOf('"value"') && entry.indexOf('"value"') < entry.indexOf('"description"'), 'new tokens follow the key order of their siblings')
  assert.ok(readFileSync(file, 'utf8').startsWith(after.split('\n').slice(0, 20).join('\n')))
})

test('a hand-formatted system file keeps its layout after approval', () => {
  const a = repo('hand')
  const file = join(a.path, '.declar/system.json')
  mkdirSync(join(a.path, '.declar'))
  const original = '{\n\t"version": 1,\n\t"name": "Hand",\n\t"tokens": {\n\t\t"space.1": {\n\t\t\t"type": "dimension",\n\t\t\t"value": { "value": 4.0, "unit": "px" }\n\t\t}\n\t},\n\t"components": {},\n\t"guidelines": {},\n\t"description": ""\n}'
  writeFileSync(file, original)
  const proposal = store.draftProposal(a, { title: 'Guide', rationale: 'Add one.', changes: [{ kind: 'guideline', id: 'g', value: { name: 'G', body: 'Body' } }] }, 'Tester')
  store.decideProposal(a, proposal.id, 'apply')
  const after = readFileSync(file, 'utf8')
  assert.match(after, /^\{\n\t"version": 1,\n\t"name": "Hand",/)
  assert.match(after, /"value": 4\.0,/)
  assert.match(after, /"guidelines": \{\n\t\t"g": \{/)
  assert.ok(after.endsWith('\t"description": ""\n}'), 'keeps key order and the missing final newline')
})
