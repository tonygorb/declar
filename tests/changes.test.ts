import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changesLine, describe, revertDraft, stageOf, statusOf, touches, versionOf } from '../shared/changes.ts'
import { contrastPairs } from '../shared/contrast.ts'
import { starterSystem } from '../shared/starter.ts'
import { applyChanges, makeProposal, validateSystem, type Proposal } from '../shared/system.ts'

// The starter plus a blue action color with no Dark value, and a focus color that follows it: in Dark it falls below 3 on the dark surfaces
const system = validateSystem({ ...starterSystem, tokens: { ...starterSystem.tokens,
  'action.primary': { type: 'color', value: { colorSpace: 'srgb', components: [0.188235, 0.305882, 0.886275] }, description: 'Primary actions and focus.' },
  'action.focus': { type: 'color', value: '{action.primary}', description: 'Focus follows the primary action color.' } } })
// action.focus points to action.primary in every mode; in Dark it falls below 3 on its dark surfaces
const focus = makeProposal({
  title: 'Focus ring in dark', rationale: 'The ring reads below 3 in Dark.',
  changes: [
    { kind: 'token', id: 'action.focus', value: { ...system.tokens['action.focus'], modes: { Dark: '{white.a12}' } } },
    { kind: 'code', id: 'src/styles.css', value: { edits: [{ line: 51, before: '  outline: 2px solid var(--blue);', after: '  outline: 2px solid var(--action-focus);' }] } }
  ]
}, system, 'r1', 'Declar')

test('a change reads as rows: the mode it touches, the modes it leaves, and the lines of code', () => {
  const rows = describe(system, focus)
  assert.deepEqual(rows.map(row => [row.icon, row.name, row.what]), [
    ['circle-half', 'action.focus', 'Dark: action.primary → white.a12 · Light unchanged'],
    ['file-css', 'src/styles.css', 'line 51']
  ])
  assert.equal(touches(focus), '1 token, 1 line')
  const added = makeProposal({ title: 'Add', rationale: 'r', changes: [{ kind: 'guideline', id: 'g', value: { name: 'Focus', body: 'Keep it visible.' } }] }, system, 'r1', 'You')
  assert.deepEqual(describe(system, added).map(row => row.what), ['New guideline'])
})

test('the stage measures a focus ring on every surface, now and after, with the numbers Contrast uses', () => {
  const stage = stageOf(system, focus)!
  assert.equal(stage.key, 'action.focus')
  assert.equal(stage.mode, 'Dark')
  assert.equal(stage.role, 'ring')
  assert.equal(stage.now!.value, 'action.primary')
  assert.equal(stage.after!.value, 'white.a12')
  const dark = contrastPairs(system).filter(pair => pair.fg === 'action.focus').map(pair => pair.modes.Dark!.ratio)
  assert.equal(stage.now!.measured!.lo, Math.min(...dark))
  assert.equal(stage.now!.measured!.surfaces, dark.length)
  assert.equal(stage.now!.measured!.need, 3)
  // The page of the applied change reads the same numbers from the system as it is now
  const after = applyChanges(system, focus.changes)
  const applied = stageOf(after, focus, true)!
  assert.equal(applied.now!.measured!.lo, stage.now!.measured!.lo)
  assert.equal(applied.after!.value, 'white.a12')
})

test('revert is the opposite change: values back, code lines swapped, in reverse order', () => {
  const draft = revertDraft(focus)
  assert.equal(draft.title, 'Revert: Focus ring in dark')
  assert.deepEqual(draft.changes[0], { kind: 'code', id: 'src/styles.css', value: { edits: [{ line: 51, before: '  outline: 2px solid var(--action-focus);', after: '  outline: 2px solid var(--blue);' }] } })
  assert.deepEqual(draft.changes[1], { kind: 'token', id: 'action.focus', value: system.tokens['action.focus'] })
  const after = applyChanges(system, focus.changes)
  assert.deepEqual(applyChanges(after, draft.changes).tokens['action.focus'], system.tokens['action.focus'])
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

test('once everything applied is on GitHub, Changes names the version (sc-publish-focus-done, -merged, -up-to-date, -new-repo-done)', () => {
  const at = (iso: string, extra: Partial<Proposal>) => ({ ...focus, id: iso, created: iso, ...extra }) as Proposal
  const done = (state: 'open' | 'merged' | 'closed') => [at('2026-12-10', { status: 'rejected' }), at('2026-12-11', { status: 'applied', decided: '2026-12-11', published: { number: 2, url: 'u', state: 'merged' } }),
    at('2026-12-12', { status: 'applied', decided: '2026-12-12', published: { number: 3, url: 'u', state } })]
  assert.equal(changesLine(done('open')), 'Version 3 · published as PR #3')
  assert.equal(changesLine(done('merged')), 'Version 3 · merged as PR #3')
  assert.equal(changesLine(done('merged'), 'main'), 'Version 3 · merged as PR #3 · up to date with main')
  // Closed without merging (sc-publish-closed): the row and the line say so
  assert.equal(changesLine(done('closed')), 'Version 3 · PR #3 closed, not merged')
  assert.equal(statusOf(done('closed'), done('closed')[2]).label, 'Closed · PR #3')
  assert.equal(changesLine([at('2026-12-12', { status: 'applied', base: 'empty', decided: '2026-12-12', published: { number: 0, url: 'https://github.com/tonygorb/my-system', state: 'merged' } })]), 'Version 1 · on GitHub as tonygorb/my-system')
  // Anything still waiting keeps the counts
  assert.equal(changesLine([...done('merged'), at('2026-12-13', { status: 'pending' })]), '1 pending · 2 merged · 1 rejected')
})

test('the stage carries what each area draws: a shadow as CSS, a duration and an easing as their resolved values', () => {
  const shadow = { type: 'shadow', value: { color: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.2 }, offsetX: { value: 0, unit: 'px' }, offsetY: { value: 2, unit: 'px' }, blur: { value: 8, unit: 'px' }, spread: { value: 0, unit: 'px' } } }
  const big = { ...shadow, value: { ...shadow.value, blur: { value: 24, unit: 'px' } } }
  const base = { ...system, tokens: { ...system.tokens, 'elevation.1': shadow, 'duration.fast': { type: 'duration', value: { value: 150, unit: 'ms' } }, 'easing.out': { type: 'cubicBezier', value: [0, 0, 0.58, 1] } } } as never as typeof system
  const change = (id: string, value: unknown) => makeProposal({ title: 't', rationale: 'r', changes: [{ kind: 'token', id, value: value as never }] }, base, 'r1', 'Declar')
  const s1 = stageOf(base, change('elevation.1', big))!
  assert.equal(s1.kind, 'shadow')
  assert.match(s1.now!.css!, /8px/); assert.match(s1.after!.css!, /24px/)
  const s2 = stageOf(base, change('duration.fast', { type: 'duration', value: { value: 300, unit: 'ms' } }))!
  assert.deepEqual([s2.now!.resolved, s2.after!.resolved], [{ value: 150, unit: 'ms' }, { value: 300, unit: 'ms' }])
  const s3 = stageOf(base, change('easing.out', { type: 'cubicBezier', value: [0.4, 0, 0.2, 1] }))!
  assert.deepEqual([s3.now!.resolved, s3.after!.resolved], [[0, 0, 0.58, 1], [0.4, 0, 0.2, 1]])
})

// card, 13 Dec 10:29: a failing color is still drafted; the change page marks the failing ratio, the agent names it
test('a ratio under what it needs fails: 3 for a ring, 4.5 for text', async () => {
  const { failsContrast } = await import('../shared/changes.ts')
  const stage = stageOf(system, focus)!
  assert.equal(failsContrast(stage.now!.measured!), stage.now!.measured!.lo < 3)
  assert.equal(failsContrast({ lo: 3.2, hi: 5, surfaces: 2, need: 4.5, failing: 1, worst: 'surface.quiet' }), true)
  assert.equal(failsContrast({ lo: 4.5, hi: 7, surfaces: 2, need: 4.5, failing: 0, worst: 'surface.quiet' }), false)
  const { systemInstructions } = await import('../server/composer.ts')
  const rule = systemInstructions
  assert.match(rule, /still draft it, never refuse/)
  assert.match(rule, /below 4\.5/)
})

test('the card and the page name "All modes" for a token that reads the same in every mode, and the mode for one that doesn’t', () => {
  const card = (id: string, value: unknown) => stageOf(starterSystem, makeProposal({ title: 'T', rationale: 'R', changes: [{ kind: 'token', id, value: { ...starterSystem.tokens[id], value } }] }, starterSystem, 'r', 'Declar'))!
  // r.object has no per-mode value and radius.14 and radius.20 have none either (Make cards rounder, the demo's change)
  assert.equal(card('r.object', '{radius.20}').label, 'All modes')
  assert.equal(describe(starterSystem, makeProposal({ title: 'T', rationale: 'R', changes: [{ kind: 'token', id: 'r.object', value: { ...starterSystem.tokens['r.object'], value: '{radius.20}' } }] }, starterSystem, 'r', 'Declar'))[0].what, 'radius.14 → radius.20 · all modes')
  // danger has a Dark value of its own: the card names the mode it shows
  const danger = card('danger', '{red.400}')
  assert.equal(danger.label, danger.mode)
  assert.notEqual(danger.label, 'All modes')
})
