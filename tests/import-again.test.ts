// Importing again from code, into a project that has a system: it says the components it adds, and keeps the captured screens until
// new ones are taken (24 Dec)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-import-again-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const adopt = await import('../server/adopt.ts')
const { importLine, touches } = await import('../shared/changes.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const path = join(root, 'app')
const put = (file: string, text: string) => { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
const component = (name: string) => put('src/components/ui/' + name.toLowerCase() + '.tsx', `export function ${name}() { return <div className="p-2">${name}</div> }\n`)
put('package.json', JSON.stringify({ name: 'app', dependencies: { react: '19.0.0' } }))
put('components.json', JSON.stringify({ aliases: { ui: '@/components/ui' } }))
put('src/index.css', ':root { --brand: #2255ff; --ink: #111111; }\n')
component('Button')
component('Card')
execFileSync('git', ['init', '-q', path])
const repo = store.getRepo(path)
const drafted = (id?: string) => store.workspace(repo).proposals.find(p => p.id === id)!

test('A first import says its tokens and its components', () => {
  const run = adopt.startImport(repo), proposal = drafted(run.proposal)
  assert.equal(importLine(proposal.changes), '2 from the file · 2 tokens · 2 components')
  assert.match(run.summary, /I’d bring them in as 2 tokens, and add 2 components\./)
  adopt.answerImport(repo, { choice: 'skip' })
  store.decideProposal(repo, proposal.id, 'apply')
})

const shot = { id: 'p0-light', name: 'Home', path: '/', mode: 'Light', status: 'done' as const, file: 'p0-light.png', at: '2026-01-01T00:00:00.000Z' }
const added = [{ path: '/pricing', name: 'Pricing' }]

test('A second import that finds only new components says how many, not 0 tokens', () => {
  store.writeData(repo, 'import.json', { ...adopt.importRun(repo)!, captures: [shot], added })
  component('Badge')
  const run = adopt.startImport(repo), { changes } = drafted(run.proposal)
  assert.deepEqual(changes.map(c => [c.kind, c.id]), [['component', 'badge']])
  assert.equal(importLine(changes), '1 component')
  assert.equal(touches({ changes }), '1 component')
  assert.match(run.summary, /2 match\. It adds 1 component\./)
})

test('The screens there were come back when the import takes none, also after a second Import nobody answered', () => {
  adopt.startImport(repo)
  assert.equal(adopt.importRun(repo)!.status, 'asking')
  adopt.answerImport(repo, { choice: 'skip' })
  const run = adopt.importRun(repo)!
  assert.deepEqual([run.captures, run.held, run.added], [[shot], undefined, added])
})

test('New tokens and new components are both said', () => {
  put('src/index.css', ':root { --brand: #2255ff; --ink: #111111; --line: #dddddd; }\n')
  const run = adopt.startImport(repo)
  assert.equal(importLine(drafted(run.proposal).changes), '1 from the file · 1 token · 1 component')
  assert.match(run.summary, /It adds 1 token and 1 component\./)
})

test('A description written in Declar stays when the source has none, on a token, a value kept as written and one of another type', async () => {
  const { emptySystem, importPlan } = await import('../shared/system.ts')
  const color = { type: 'color' as const, value: '#000000' }, words = 'Main text'
  const system = { ...emptySystem(), tokens: { ink: { ...color, description: words }, line: { ...color, description: words } }, unread: { gap: { value: 'a', reason: 'x', description: words } } }
  const read = (ink: string) => ({ tokens: { ink: { ...color, description: ink }, line: { type: 'number' as const, value: 1, description: '' } }, unread: { gap: { value: 'a', reason: 'x' } } })
  const plan = importPlan(read(''), system)
  assert.deepEqual([plan.changes, plan.matching, plan.clashes[0].to.description], [[], 1, words])
  // A new value comes in with the words that were there
  const next = importPlan({ ...read(''), unread: { gap: { value: 'b', reason: 'x' } } }, system)
  assert.deepEqual(next.changes, [{ kind: 'unread', id: 'gap', value: { value: 'b', reason: 'x', description: words } }])
  // Words the source has do come in
  assert.equal((importPlan(read('Ink'), system).changes[0].value as { description: string }).description, 'Ink')
})

test('Importing again after a description was written in Declar brings nothing, and says so', () => {
  const again = store.workspace(repo).proposals.find(p => p.status === 'pending')!
  store.decideProposal(repo, again.id, 'apply')
  const { system } = store.readSystem(repo), id = Object.keys(system.tokens)[0]
  const draft = store.draftProposal(repo, { title: 'Edit', rationale: 'Edit', changes: [{ kind: 'token', id, value: { ...system.tokens[id], description: 'Main text' } }] }, 'You')
  store.decideProposal(repo, draft.id, 'apply')
  assert.throws(() => adopt.startImport(repo), /already has every token/)
  assert.equal(store.readSystem(repo).system.tokens[id].description, 'Main text')
})
