import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-rules-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { rulesOf } = await import('../server/tools.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const thread = '7a1c2e44-0b9d-4c51-9e0f-3d2b8a6c1f20'

// D132: a Reject reason is kept on the change; Save as a rule adds a guideline as an applied change, both agents get it, and
// Undo takes it out again
test('a Reject reason, Save as a rule, the rules both agents get, and Undo', () => {
  const path = join(root, 'ui')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  const before = Object.keys(store.readSystem(repo).system.guidelines ?? {}).length

  const change = store.draftProposal(repo, { title: 'Focus ring in dark', rationale: 'Readable rings.', changes: [{ kind: 'guideline', id: 'focus-note', value: { name: 'Focus note', body: 'A note.' } }] }, 'Declar')
  store.decideProposal(repo, change.id, 'reject')
  store.noteReason(repo, change.id, '  Don’t point focus rings\n at text colors. ')
  assert.equal(store.workspace(repo).proposals.find(item => item.id === change.id)?.reason, 'Don’t point focus rings at text colors.')

  store.saveThread(repo, { id: thread, title: 'Focus rings', provider: 'claude', created: new Date().toISOString(), messages: [
    { role: 'user', text: 'Don’t point focus rings at text colors.' },
    { role: 'assistant', text: 'Got it, nothing changed. Save it as a rule, and every agent follows it.', rule: { name: 'Focus ring colors', body: 'Focus rings use action colors, never text colors.' } }] })

  store.saveRule(repo, thread, 1, 'Declar')
  const guidelines = store.readSystem(repo).system.guidelines ?? {}
  assert.equal(Object.keys(guidelines).length, before + 1)
  assert.deepEqual(guidelines['focus-ring-colors'], { name: 'Focus ring colors', body: 'Focus rings use action colors, never text colors.' })
  const saved = store.workspace(repo).proposals.find(item => item.title === 'Focus ring colors')
  assert.equal(saved?.status, 'applied', 'saved at once, as an applied change')
  let messages = store.threads(repo).find(item => item.id === thread)!.messages
  assert.equal(messages[1].rule?.state, 'saved')
  assert.equal(messages[2].text, 'Save as a rule')
  assert.equal(messages[3].text, 'Saved as a rule.')
  assert.equal(messages[3].savedRule?.change, saved!.id)
  assert.throws(() => store.saveRule(repo, thread, 1, 'Declar'), /already answered/)

  // Both agents get every guideline under one line
  const rules = rulesOf(repo)
  assert.ok(rules.startsWith('Rules for this repo:\n'))
  assert.ok(rules.includes('\nFocus rings use action colors, never text colors.'))

  store.undoRule(repo, thread, 3)
  assert.equal(store.readSystem(repo).system.guidelines?.['focus-ring-colors'], undefined, 'Undo takes the rule out of Guidelines')
  assert.ok(store.workspace(repo).proposals.some(item => item.revertOf === saved!.id && item.status === 'applied'))
  assert.ok(!rulesOf(repo).includes('Focus rings use action colors'))
  messages = store.threads(repo).find(item => item.id === thread)!.messages
  assert.equal(messages.at(-1)?.text, 'Undone. The rule is out of Guidelines.')

  // Undo on the rejected change brings it back without its reason
  store.undoReject(repo, change.id)
  assert.equal(store.workspace(repo).proposals.find(item => item.id === change.id)?.reason, undefined)
})

test('Not now: the offer’s buttons go, nothing saved', () => {
  const path = join(root, 'ui2')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  const count = store.workspace(repo).proposals.length
  store.saveThread(repo, { id: thread, title: 'Black', provider: 'claude', created: new Date().toISOString(), messages: [
    { role: 'assistant', text: 'Done.', rule: { name: 'No pure black', body: 'Never use pure black.' } }] })
  store.dismissRule(repo, thread, 0)
  assert.equal(store.threads(repo).find(item => item.id === thread)!.messages[0].rule?.state, 'dismissed')
  assert.equal(store.workspace(repo).proposals.length, count)
})

// Test round 8, Ravi: saving a rule turned his pending color draft "Out of date"; a rule touches only Guidelines
test('Save as a rule and its Undo leave a pending token draft current', () => {
  const path = join(root, 'current')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  const id = Object.keys(store.readSystem(repo).system.tokens).find(key => store.readSystem(repo).system.tokens[key].type === 'color')!
  const token = store.readSystem(repo).system.tokens[id]
  const draft = store.draftProposal(repo, { title: 'Calmer', rationale: 'Calmer.', changes: [{ kind: 'token', id, value: { ...token, value: { colorSpace: 'srgb', components: [0.5, 0.5, 0.5] } } }] }, 'Declar')
  const t2 = '0c6f1a2b-3d4e-4f50-8a9b-1c2d3e4f5a6b'
  store.saveThread(repo, { id: t2, title: 'Rule', provider: 'claude', created: new Date().toISOString(), messages: [
    { role: 'user', text: 'Keep it calm.' }, { role: 'assistant', text: 'Got it.', rule: { name: 'Calm', body: 'Keep it calm.' } }] })
  store.saveRule(repo, t2, 1, 'Declar')
  const current = () => store.workspace(repo).proposals.find(item => item.id === draft.id)!.base === store.readSystem(repo).revision
  assert.ok(current(), 'current after Save as a rule')
  const saved = store.threads(repo).find(t => t.id === t2)!.messages.findIndex(m => m.savedRule)
  store.undoRule(repo, t2, saved)
  assert.ok(current(), 'current after Undo')
  store.decideProposal(repo, draft.id, 'apply')
  assert.equal(store.workspace(repo).proposals.find(item => item.id === draft.id)?.status, 'applied')
})
