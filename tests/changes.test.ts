import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changesLine, describe, revertDraft, stageOf, statusOf, touches, versionOf } from '../shared/changes.ts'
import { contrastPairs } from '../shared/contrast.ts'
import { starterSystem } from '../shared/starter.ts'
import { applyChanges, makeProposal, type Proposal } from '../shared/system.ts'

// Declar's own system: action.focus points to action.primary in every mode; in Dark it falls below 3 on its dark surfaces
const focus = makeProposal({
  title: 'Focus ring in dark', rationale: 'The ring reads below 3 in Dark.',
  changes: [
    { kind: 'token', id: 'action.focus', value: { ...starterSystem.tokens['action.focus'], modes: { Dark: '{white.a12}' } } },
    { kind: 'code', id: 'src/styles.css', value: { edits: [{ line: 51, before: '  outline: 2px solid var(--blue);', after: '  outline: 2px solid var(--action-focus);' }] } }
  ]
}, starterSystem, 'r1', 'Declar')

test('a change reads as rows: the mode it touches, the modes it leaves, and the lines of code', () => {
  const rows = describe(starterSystem, focus)
  assert.deepEqual(rows.map(row => [row.icon, row.name, row.what]), [
    ['circle-half', 'action.focus', 'Dark: action.primary → white.a12 · Light unchanged'],
    ['file-css', 'src/styles.css', 'line 51']
  ])
  assert.equal(touches(focus), '1 token, 1 line')
  const added = makeProposal({ title: 'Add', rationale: 'r', changes: [{ kind: 'guideline', id: 'g', value: { name: 'Focus', body: 'Keep it visible.' } }] }, starterSystem, 'r1', 'You')
  assert.deepEqual(describe(starterSystem, added).map(row => row.what), ['New guideline'])
})

test('the stage measures a focus ring on every surface, now and after, with the numbers Contrast uses', () => {
  const stage = stageOf(starterSystem, focus)!
  assert.equal(stage.key, 'action.focus')
  assert.equal(stage.mode, 'Dark')
  assert.equal(stage.role, 'ring')
  assert.equal(stage.now!.value, 'action.primary')
  assert.equal(stage.after!.value, 'white.a12')
  const dark = contrastPairs(starterSystem).filter(pair => pair.fg === 'action.focus').map(pair => pair.modes.Dark!.ratio)
  assert.equal(stage.now!.measured!.lo, Math.min(...dark))
  assert.equal(stage.now!.measured!.surfaces, dark.length)
  assert.equal(stage.now!.measured!.need, 3)
  // The page of the applied change reads the same numbers from the system as it is now
  const after = applyChanges(starterSystem, focus.changes)
  const applied = stageOf(after, focus, true)!
  assert.equal(applied.now!.measured!.lo, stage.now!.measured!.lo)
  assert.equal(applied.after!.value, 'white.a12')
})

test('revert is the opposite change: values back, code lines swapped, in reverse order', () => {
  const draft = revertDraft(focus)
  assert.equal(draft.title, 'Revert: Focus ring in dark')
  assert.deepEqual(draft.changes[0], { kind: 'code', id: 'src/styles.css', value: { edits: [{ line: 51, before: '  outline: 2px solid var(--action-focus);', after: '  outline: 2px solid var(--blue);' }] } })
  assert.deepEqual(draft.changes[1], { kind: 'token', id: 'action.focus', value: starterSystem.tokens['action.focus'] })
  const after = applyChanges(starterSystem, focus.changes)
  assert.deepEqual(applyChanges(after, draft.changes).tokens['action.focus'], starterSystem.tokens['action.focus'])
})

test('status, version and the Changes line follow what happened to each change', () => {
  const at = (iso: string, extra: Partial<Proposal>) => ({ ...focus, id: iso, created: iso, ...extra }) as Proposal
  const list: Proposal[] = [
    at('2026-12-10', { status: 'rejected' }),
    at('2026-12-11', { status: 'applied', decided: '2026-12-11', published: { number: 2, url: 'u', state: 'merged' } }),
    at('2026-12-12a', { status: 'applied', decided: '2026-12-12a' }),
    at('2026-12-12b', { status: 'pending' })
  ]
  assert.equal(statusOf(list, list[1]).label, 'Merged · PR #2')
  assert.equal(statusOf(list, list[2]).label, 'Applied · version 3')
  assert.equal(versionOf(list, list[2].id), 3)
  assert.equal(statusOf(list, list[3]).label, 'Pending')
  assert.equal(statusOf(list, list[0]).label, 'Rejected')
  assert.equal(changesLine(list), '1 pending · 1 applied, not published · 1 merged · 1 rejected')
})
