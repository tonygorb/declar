// An edit to .declar/system.json that Declar didn't make (an agent's, by hand): Declar keeps serving the approved system and
// the edit waits in Changes as "Edited outside Declar". Apply keeps it, Reject writes the approved file back (agentic
// validation 17 Dec, fix 2, option A).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-outside-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
function repo(name: string) {
  const path = join(root, name)
  mkdirSync(path)
  git(path, 'init', '-b', 'main')
  const made = store.getRepo(path)
  store.initSystem(made, { mode: 'starter' })
  return made
}
const file = (r: { path: string }) => join(r.path, '.declar', 'system.json')
function edit(r: { path: string }, change: (system: any) => void) {
  const system = JSON.parse(readFileSync(file(r), 'utf8'))
  change(system)
  writeFileSync(file(r), JSON.stringify(system, null, 2) + '\n')
}
const pending = (r: Parameters<typeof store.workspace>[0]) => store.workspace(r).proposals.filter(p => p.status === 'pending')
const draft = { title: 'Tighter radius', rationale: 'test', changes: [{ kind: 'token', id: 'radius.4', value: { type: 'dimension', value: { value: 3, unit: 'px' }, description: '' } }] }

test('an outside edit is a change to review; Declar keeps serving the approved system', () => {
  const r = repo('review')
  const approved = readFileSync(file(r), 'utf8')
  const revision = store.readSystem(r).revision
  edit(r, system => { system.tokens['radius.10'] = { type: 'dimension', value: { value: 10, unit: 'px' }, description: '' } })
  assert.equal(store.readSystem(r).revision, revision, 'the approved system is still the one served')
  assert.equal(store.readSystem(r).system.tokens['radius.10'], undefined)
  const [change] = pending(r)
  assert.equal(change.title, 'Edited outside Declar')
  assert.equal(change.author, 'Outside Declar')
  assert.deepEqual(change.changes.map(c => c.kind + ':' + c.id), ['token:radius.10'])
  // A second edit before review updates the same change, never a second one
  edit(r, system => { system.tokens['radius.12'] = { type: 'dimension', value: { value: 12, unit: 'px' }, description: '' } })
  store.readSystem(r)
  assert.equal(pending(r).length, 1)
  assert.deepEqual(pending(r)[0].changes.map(c => c.id), ['radius.10', 'radius.12'])
  // Nothing else applies over it, and Project settings waits too
  const other = store.draftProposal(r, draft, 'Tom')
  assert.throws(() => store.decideProposal(r, other.id, 'apply'), /edited outside Declar/)
  assert.throws(() => store.saveSettings(r, { name: 'Renamed' }), /edited outside Declar/)
  // Reject writes the approved file back, byte for byte
  store.decideProposal(r, pending(r).find(p => p.outside)!.id, 'reject')
  assert.equal(readFileSync(file(r), 'utf8'), approved)
  store.decideProposal(r, other.id, 'apply')
  assert.equal((store.readSystem(r).system.tokens['radius.4'] as any).value.value, 3)
})

test('Apply keeps the outside edit as it was written, and it is the approved system from then on', () => {
  const r = repo('apply')
  edit(r, system => { system.tokens['r.button'] = { type: 'dimension', value: '{radius.8}', description: 'Buttons' } })
  const edited = readFileSync(file(r), 'utf8')
  store.readSystem(r)
  store.decideProposal(r, pending(r)[0].id, 'apply')
  assert.equal(readFileSync(file(r), 'utf8'), edited)
  assert.equal(pending(r).length, 0)
  assert.ok(store.readSystem(r).system.tokens['r.button'])
  // Undo Reject brings a rejected edit back, and Apply still writes it
  edit(r, system => { delete system.tokens['r.button'] })
  store.readSystem(r)
  const id = pending(r)[0].id
  store.decideProposal(r, id, 'reject')
  assert.ok(store.readSystem(r).system.tokens['r.button'], 'reject put the approved file back')
  store.undoReject(r, id)
  store.decideProposal(r, id, 'apply')
  assert.equal(store.readSystem(r).system.tokens['r.button'], undefined)
})

test('a file that matches the last commit (a pull, a merged pull request) or only reformats is approved as it is', () => {
  const r = repo('git')
  git(r.path, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'add', '-A')
  git(r.path, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'Start')
  edit(r, system => { system.tokens['radius.10'] = { type: 'dimension', value: { value: 10, unit: 'px' }, description: '' } })
  git(r.path, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-qam', 'Teammate change, merged')
  assert.ok(store.readSystem(r).system.tokens['radius.10'])
  assert.equal(pending(r).length, 0)
  writeFileSync(file(r), JSON.stringify(JSON.parse(readFileSync(file(r), 'utf8'))) + '\n')
  assert.ok(store.readSystem(r).system.tokens['radius.10'])
  assert.equal(pending(r).length, 0)
})

test('nothing sends an unreviewed file on, even before its change is drafted (fails closed)', () => {
  const r = repo('closed')
  store.readSystem(r)
  edit(r, system => { system.tokens['radius.11'] = { type: 'dimension', value: { value: 11, unit: 'px' }, description: '' } })
  assert.throws(() => store.assertApprovedOnDisk(r), /edited outside Declar/)
})
