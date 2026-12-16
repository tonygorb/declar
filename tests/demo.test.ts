// The browser demo's server (D085, src/demo): every route the app calls answers in the browser or opens the Mac dialog,
// and the two scripted prompts run the shared operations (design answers 1, 3 and 4, 13 Dec 17:15).
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const store = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  location: { origin: 'http://demo.test' },
  dispatchEvent: () => true
})
const { demoRequest, demoStream } = await import('../src/demo/api.ts')
const { MacOnly } = await import('../src/demo/mac.ts')
const { onlyThese, opening } = await import('../src/demo/script.ts')
const { forget, readState } = await import('../src/demo/store.ts')
import type { CheckEvent, CheckRun } from '../shared/check-run.ts'
import type { ComposerEvent, Thread, Workspace } from '../shared/workspace.ts'
import type { Proposal } from '../shared/system.ts'

const ws = '/api/workspace/example'
async function compose(text: string, thread?: string) {
  const events: ComposerEvent[] = []
  await demoStream<ComposerEvent>(ws + '/compose', { text, thread, provider: 'claude' }, e => events.push(e))
  return events
}

test('the demo starts with no change, no conversation and no Check run, and Declar’s line with the two prompts', () => {
  forget()
  const state = readState()
  assert.equal(state.workspace.proposals.length, 0)
  assert.deepEqual(state.threads, [])
  assert.equal(state.check, null)
  assert.equal(demoRequest(ws + '/check'), null)
  assert.equal(opening.text, 'This is Declar Starter, an example system. In the demo I can run two things for you.')
  assert.deepEqual(opening.next?.map(n => n.label), ['Check the system', 'Make cards rounder'])
  assert.equal((demoRequest('/api/boot') as { onboarded: boolean }).onboarded, true)
})

test('every route the app calls is answered in the browser or opens “This runs on your Mac”', () => {
  forget()
  const files = ['src/api.ts', ...readdirSync('src/app').filter(f => /\.tsx?$/.test(f)).map(f => 'src/app/' + f)]
  const actions = new Set<string>()
  for (const file of files) for (const m of readFileSync(file, 'utf8').matchAll(/scope\((?:repo|id)\) \+ '\/([a-z-]+)/g)) actions.add(m[1])
  const local = ['threads', 'check', 'code', 'code-context', 'stop', 'import', 'draft', 'decision', 'check-fix', 'check-fix-all', 'check-keep', 'check-stop', 'revert', 'undo', 'compose']
  const mac = [...actions].filter(a => !local.includes(a))
  assert.ok(mac.includes('publish') && mac.includes('move-in') && mac.includes('import-start') && mac.includes('figma'), mac.join(' '))
  for (const action of mac) assert.throws(() => demoRequest(ws + '/' + action, {}), MacOnly, action)
  for (const path of ['/api/choose-folder', '/api/workspace/open', '/api/folder', '/api/blank', '/api/github/clone', '/api/tokens-read', '/api/sign-in'])
    assert.throws(() => demoRequest(path, {}), MacOnly, path)
})

test('Make cards rounder drafts one change, r.object from {radius.14} to {radius.20}; asking again opens the same one', async () => {
  forget()
  const events = await compose('Make cards rounder')
  const drafted = events.filter(e => e.type === 'proposal')
  assert.equal(drafted.length, 1)
  const ws1 = demoRequest(ws) as Workspace
  const change = ws1.proposals[0] as Proposal
  assert.deepEqual(change.changes.map(c => [c.kind, c.id, c.value && 'value' in c.value ? c.value.value : undefined]), [['token', 'r.object', '{radius.20}']])
  assert.equal((change.before[0] as { value: string }).value, '{radius.14}')
  const thread = (events.at(-1) as { thread: Thread }).thread
  assert.match(thread.messages.at(-1)!.text, /^Drafted it as one change: r\.object/)
  assert.equal(thread.messages.at(-1)!.text, 'Drafted it as one change: r.object points to radius.20 (20px) instead of radius.14 (14px), the same in Light and Dark. It waits in Changes.')
  assert.equal(change.rationale, 'Cards round with r.object. It points to radius.20 (20px) instead of radius.14 (14px), the same in Light and Dark.')
  await compose('Make cards rounder', thread.id)
  assert.equal((demoRequest(ws) as Workspace).proposals.length, 1)
  // Apply makes it the system's; Revert drafts the opposite
  const applied = demoRequest(ws + '/decision', { id: change.id, decision: 'apply' }) as Workspace
  assert.equal(applied.system.tokens['r.object'].value, '{radius.20}')
  const again = await compose('Make cards rounder', thread.id)
  assert.equal((again.at(-1) as { thread: Thread }).thread.messages.at(-1)!.text, 'Cards already use radius.20. Start over to try it again.')
  const back = demoRequest(ws + '/revert', { id: change.id }) as Proposal
  assert.equal((back.changes[0].value as { value: string }).value, '{radius.14}')
})

test('anything else typed gets the one fixed line and the two prompts', async () => {
  forget()
  const events = await compose('Make the buttons blue')
  const last = (events.at(-1) as { thread: Thread }).thread.messages.at(-1)!
  assert.equal(last.text, onlyThese)
  assert.deepEqual(last.next?.map(n => n.action), ['check', 'ask:Make cards rounder'])
  assert.equal((demoRequest(ws) as Workspace).proposals.length, 0)
})

test('Check runs the real steps on Starter: type.code’s finding, and its fix drafts one change that Apply notes', async () => {
  forget()
  const events: CheckEvent[] = []
  await demoStream<CheckEvent>(ws + '/check', { thread: true }, e => events.push(e))
  const run = (events.at(-1) as { run: CheckRun }).run
  assert.ok(events.some(e => e.type === 'step'))
  // ink.4 on Starter's surfaces is 1.8 to 2.2 in Dark: every ink.* is text on every surface (build questions "Contrast pairs")
  assert.deepEqual(run.findings.map(f => f.token), ['ink.4', 'type.code'])
  const thread = (demoRequest(ws + '/threads') as Thread[])[0]
  assert.deepEqual(thread.messages.map(m => m.role), ['user', 'assistant'])
  // sc-check's reply, each finding in plain words with the run's own numbers (ratios cut); ink.4 fails in Light too (3.2 at most)
  // The contrast finding asks first (build questions, "Demo Check, contrast fix"): faint text is allowed if it is only disabled
  assert.equal(thread.messages[1].text, '2 findings, listed on the right. ink.4 is too faint in Light and Dark: 1.8 to 3.2 on the surfaces, and text needs 4.5. If ink.4 is only for disabled or decorative text, that’s allowed. Is it? The other is type.code, which is the same as type.label-strong. Nothing changes until you pick one and apply it.')
  // Make it readable first; Disabled only second, as ink.4 is a low ink step (design, 14 Dec 01:47)
  assert.deepEqual(thread.messages[1].next?.map(n => n.label), ['Make it readable', 'Disabled only', 'Point type.label-strong at type.code'])
  const ink = run.findings.find(f => f.token === 'ink.4')!.id
  // Disabled only: one change, ink.4's description; its value stays
  const disabled = demoRequest(ws + '/check-fix', { id: ink, choice: 'disabled' }) as Proposal
  assert.deepEqual(disabled.changes.map(c => [c.id, (c.value as { description: string }).description]), [['ink.4', 'Disabled and decorative only. Not for text people read.']])
  let messages = (demoRequest(ws + '/threads') as Thread[])[0].messages
  assert.deepEqual(messages.slice(-2).map(m => m.text), ['Disabled only', 'Drafted it: ink.4 for disabled text only.'])
  demoRequest(ws + '/decision', { id: disabled.id, decision: 'reject' })
  // Make it readable: the nearest passing step of its own scale, and Declar says ink.4 then matches ink.3 before Apply
  const contrastFix = demoRequest(ws + '/check-fix', { id: ink, choice: 'readable' }) as Proposal
  assert.equal(contrastFix.changes.length, 1)
  messages = (demoRequest(ws + '/threads') as Thread[])[0].messages
  assert.deepEqual(messages.slice(-2).map(m => m.text), ['Make it readable', 'Drafted it: readable ink.4. ink.4 will then match ink.3.'])
  demoRequest(ws + '/decision', { id: contrastFix.id, decision: 'apply' })
  const fix = demoRequest(ws + '/check-fix', { id: run.findings.find(f => f.token === 'type.code')!.id }) as Proposal
  demoRequest(ws + '/decision', { id: fix.id, decision: 'apply' })
  const after = (demoRequest(ws + '/threads') as Thread[])[0].messages
  assert.match(after.at(-1)!.text, /^Applied, as version 3\.$/)
})
