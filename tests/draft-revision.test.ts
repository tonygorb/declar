import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-revise-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const px = (value: number) => ({ type: 'dimension', value: { value, unit: 'px' } })
const token = (id: string, value: number) => ({ kind: 'token', id, value: px(value) })

// D066: a follow-up on the pending draft revises that same change; Undo revision puts it back
test('a follow-up folds into the pending draft, and Undo revision restores it', () => {
  const path = join(root, 'ui')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  const draft = store.draftProposal(repo, { title: 'Draft from 3 references', rationale: 'From the references.', changes: [token('space.1', 4), token('space.2', 8)] }, 'Declar')
  const newer = store.draftProposal(repo, { title: 'Revision', rationale: 'Wider steps.', changes: [token('space.1', 4), token('space.2', 10), token('space.3', 12)] }, 'Declar')
  store.saveThread(repo, { id: '1b0c8e42-77f3-4e4a-9a3c-2f6c1d9e0b11', title: 'Start from a.com', provider: 'claude', created: new Date().toISOString(),
    messages: [{ role: 'assistant', text: 'Revised.', proposals: [draft.id], next: [{ icon: 'check', label: 'Apply', action: 'apply' }, { icon: 'arrow-counter-clockwise', label: 'Undo revision', action: 'undo-revision' }] }] })

  // A references draft keeps Declar's own title
  store.foldIntoDraft(repo, draft.id, newer.id, true)
  let all = store.workspace(repo).proposals
  assert.equal(all.length, 1, 'still one change')
  assert.deepEqual(all[0].changes.map(change => [change.id, (change.value as ReturnType<typeof px>).value.value]), [['space.1', 4], ['space.2', 10], ['space.3', 12]])
  assert.ok(all[0].revised?.at)
  assert.equal(all[0].id, draft.id, 'the same change')
  assert.equal(all[0].title, 'Draft from 3 references')
  assert.equal(all[0].rationale, 'Wider steps.', 'the description follows the latest take')

  store.undoRevision(repo, draft.id)
  all = store.workspace(repo).proposals
  assert.deepEqual(all[0].changes.map(change => change.id), ['space.1', 'space.2'])
  assert.equal(all[0].revised, undefined)
  assert.equal(all[0].rationale, 'From the references.')
  // The revision's reply stays as history; Declar answers with a new turn and the draft reply's own next steps (13 Dec 20:25)
  const messages = store.threads(repo)[0].messages
  assert.equal(messages[0].text, 'Revised.')
  assert.equal(messages[0].next, undefined, 'only the latest turn keeps next steps')
  assert.deepEqual(messages.slice(1).map(message => [message.role, message.text]), [['user', 'Undo revision'], ['assistant', 'Undone. The draft is back to before the revision. Still one change, nothing applied.']])
  assert.deepEqual(messages[2].next?.map(step => step.label), ['Apply', 'Redo colors', 'Redo type'])
  assert.throws(() => store.undoRevision(repo, draft.id), /no revision/)
})

// Journey sims round 2 (Kai): a contrast fix added a change to the references draft and kept its old record, so Revert
// after Apply failed with a schema error. Every redraw of the changes keeps one record per change.
test('a redrawn draft keeps one before per change, so its Revert works after Apply', () => {
  const path = join(root, 'kai')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  const draft = store.draftProposal(repo, { title: 'Draft from 2 references', rationale: 'From the references.', changes: [token('kai.gap', 4)] }, 'Declar')
  const next = store.updateProposal(repo, draft.id, item => ({ ...item, changes: [...item.changes, token('kai.wide', 40) as (typeof item.changes)[number]] }))
  assert.equal(next.before.length, 2)
  store.decideProposal(repo, draft.id, 'apply')
  const revert = store.draftRevert(repo, draft.id, 'You')
  assert.deepEqual(revert.changes.map(change => [change.id, change.value]), [['kai.wide', null], ['kai.gap', null]])
})

// Test round 6 (Theo): a tool that revises a draft in place answers with the draft's own id; folding it into itself kept nothing
test('a draft revised in place, folded into itself, stays', () => {
  const path = join(root, 'self')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  const draft = store.draftProposal(repo, { title: 'Brand orange as tokens', rationale: 'Names it.', changes: [token('space.1', 4)] }, 'Declar')
  store.foldIntoDraft(repo, draft.id, draft.id)
  const all = store.workspace(repo).proposals
  assert.deepEqual(all.map(item => [item.id, item.status]), [[draft.id, 'pending']])
})

// Test round 6 (Nia): the page's Now/After table kept the first take's stylesheet values after a revision
test('a fold takes the newer take’s stylesheet lines, and Undo revision puts the old ones back', () => {
  const path = join(root, 'lines')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  const row = (after: string) => [{ path: 'app/globals.css', rows: [{ line: 1, variable: '--primary', token: 'primary', mode: 'Light', now: 'a', after }], left: [] }]
  const draft = store.draftProposal(repo, { title: 'Warmer primary', rationale: 'Brown.', changes: [token('space.1', 4)] }, 'Declar')
  const newer = store.draftProposal(repo, { title: 'Revision', rationale: 'Terracotta.', changes: [token('space.1', 6)] }, 'Declar')
  store.updateProposal(repo, draft.id, item => ({ ...item, writeBack: row('brown') }))
  store.updateProposal(repo, newer.id, item => ({ ...item, writeBack: row('terracotta') }))
  store.foldIntoDraft(repo, draft.id, newer.id)
  assert.equal(store.workspace(repo).proposals[0].writeBack?.[0].rows[0].after, 'terracotta')
  store.undoRevision(repo, draft.id)
  assert.equal(store.workspace(repo).proposals[0].writeBack?.[0].rows[0].after, 'brown')
})

// D131 (test round 7, Maya): a follow-up adds to the draft and never drops what it held
test('a follow-up adds to the pending draft: kept, changed, added, taken out, and a file\'s lines merged', () => {
  const path = join(root, 'adds')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  const code = (line: number, after: string) => ({ kind: 'code', id: 'app/globals.css', value: { edits: [{ line, before: 'old ' + line, after }] } })
  const draft = store.draftProposal(repo, { title: 'Calmer, less orange look', rationale: 'Calmer.', changes: [token('gap.a', 4), token('gap.b', 8), code(3, 'calm 3')] }, 'Declar')
  const newer = store.draftProposal(repo, { title: 'Orange classes as tokens', rationale: 'Brand from the classes.', changes: [token('gap.b', 10), token('gap.c', 12), code(9, 'brand 9')] }, 'Declar', undefined, { kind: 'color-roles', roles: [], questions: [], stay: [] })
  const revised = store.foldIntoDraft(repo, draft.id, newer.id, false, true)
  const ids = revised.changes.map(change => change.id)
  assert.deepEqual(ids, ['gap.a', 'gap.b', 'app/globals.css', 'gap.c'])
  assert.equal(revised.title, 'Calmer, less orange look', 'tokens made from classes name only their part')
  assert.equal((revised.changes[2] as { value: { edits: { line: number }[] } }).value.edits.map(edit => edit.line).join(), '3,9')
  assert.deepEqual(revised.revised?.summary, { added: ['gap.c'], changed: ['gap.b'], kept: ['gap.a'], removed: [] })
  assert.equal(store.workspace(repo).proposals.filter(item => item.status === 'pending').length, 1)
  // Undo revision puts back the draft as it was
  store.undoRevision(repo, draft.id)
  assert.deepEqual(store.workspace(repo).proposals.find(item => item.id === draft.id)!.changes.map(change => change.id), ['gap.a', 'gap.b', 'app/globals.css'])
})

test('a follow-up that drafts again all the draft held, at the same values, is a whole new take and brings its title', () => {
  const path = join(root, 'widened')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  const draft = store.draftProposal(repo, { title: 'Calmer chart colors', rationale: 'Charts.', changes: [token('gap.a', 4), token('gap.b', 8)] }, 'Declar')
  const newer = store.draftProposal(repo, { title: 'Calmer app colors', rationale: 'The whole app.', changes: [token('gap.a', 4), token('gap.b', 8), token('gap.c', 12)] }, 'Declar')
  const revised = store.foldIntoDraft(repo, draft.id, newer.id, false, true)
  assert.equal(revised.title, 'Calmer app colors')
  assert.deepEqual(revised.changes.map(change => change.id), ['gap.a', 'gap.b', 'gap.c'])
})
