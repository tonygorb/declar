// Guards on a references draft's revision (usability b1-redo-return-96dfbe0), and the contrast counts Declar states itself
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { revisionAsk, revisionIssues } from '../shared/revision.ts'
import { contrastChangeNote, contrastPairs } from '../shared/contrast.ts'
import { applyChanges, emptySystem, hexColor, validateSystem, type Change } from '../shared/system.ts'

const color = (id: string, light: string, dark?: string): Change => ({ kind: 'token', id, value: { type: 'color', value: hexColor(light), ...(dark ? { modes: { Dark: hexColor(dark) } } : {}), description: '' } })
const radius = (id: string, px: number): Change => ({ kind: 'token', id, value: { type: 'dimension', value: { value: px, unit: 'px' }, description: '' } })
const modes: Change = { kind: 'modes', id: 'modes', value: ['Light', 'Dark'] }

test('the asks Declar reads from the person’s words', () => {
  assert.deepEqual(revisionAsk('Redo the colors.'), { scope: 'color', merge: false })
  assert.deepEqual(revisionAsk('Redo the type.'), { scope: 'typography', merge: false })
  assert.deepEqual(revisionAsk('less Linear, keep everything else'), { merge: false })
  assert.equal(revisionAsk('merge surface.canvas and surface.sunken').merge, true)
})

test('a revision that collapses distinct colors goes back to the agent, unless the person asked to merge', () => {
  const before = [modes, color('surface.canvas', '#ffffff', '#08090a'), color('surface.sunken', '#f5f5f5', '#101112'), color('surface.raised', '#ffffff', '#1c1d1f')]
  const after = [modes, color('surface.canvas', '#ffffff', '#000000'), color('surface.sunken', '#f5f5f5', '#000000'), color('surface.raised', '#ffffff', '#333333')]
  const [issue] = revisionIssues(before, after, { merge: false })
  assert.equal(issue, 'This revision makes colors that were different the same: surface.canvas, surface.sunken are all #000000 in Dark now; before they were 2 different values. Keep them distinct; the person didn’t ask to merge them.')
  assert.deepEqual(revisionIssues(before, after, { merge: true }), [])
  // Light canvas and raised were already the same: not a new merge
  assert.deepEqual(revisionIssues(before, before, { merge: false }), [])
})

test('a scoped redo may only change its scope; other changes go back to the agent', () => {
  const before = [modes, color('action.primary', '#3d46c2'), radius('radius.control', 8), radius('radius.panel', 12)]
  const after = [modes, color('action.primary', '#5e6ad2'), radius('radius.control', 6)]
  assert.deepEqual(revisionIssues(before, after, { scope: 'color', merge: false }), ['The person asked to redo the colors only, but this revision also changes radius.control, radius.panel. Keep every other token exactly as it was.'])
  assert.deepEqual(revisionIssues(before, [modes, color('action.primary', '#5e6ad2'), radius('radius.control', 8), radius('radius.panel', 12)], { scope: 'color', merge: false }), [])
})

test('after a revision Declar states the real contrast counts, before and after', () => {
  const system = (link: string) => validateSystem(applyChanges(emptySystem('Draft'), [modes, color('surface.page', '#ffffff', '#08090a'), color('surface.raised', '#ffffff', '#1c1d1f'), color('ink.primary', '#111111', '#f5f5f5'), color('action.link', '#3d46c2', link)]))
  const note = contrastChangeNote(system('#9aa3ff'), system('#4b52a8'))
  assert.match(note, /^Contrast: 2 pairs fail now, 0 before this revision\. The lowest: action\.link on surface\.raised in Dark is 2\.\d, below 4\.5 for text/)
  assert.equal(contrastChangeNote(system('#9aa3ff'), system('#9aa3ff')), '')
})

// build questions, "Contrast: action fills vs action text": text when a name part says text, link, fg, foreground or ink
test('action.link is text on surfaces, never a fill an on-token goes on', () => {
  const system = validateSystem(applyChanges(emptySystem('Draft'), [color('surface.page', '#ffffff'), color('action.primary', '#3d46c2'), color('action.link', '#3d46c2'), color('ink.onAction', '#ffffff'), color('action.focus', '#3d46c2')]))
  const pairs = contrastPairs(system).map(pair => pair.fg + ' on ' + pair.bg + ' ' + pair.need)
  assert.deepEqual(pairs.sort(), ['action.focus on surface.page 3', 'action.link on surface.page 4.5', 'ink.onAction on action.primary 4.5'])
})
