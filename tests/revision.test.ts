// Guards on a references draft's revision (usability b1-redo-return-96dfbe0), and the contrast counts Declar states itself
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromReference, refusedLine, revisionAsk, revisionIssues, withoutRefusals } from '../shared/revision.ts'
import { contrastPairs } from '../shared/contrast.ts'
import { revisionContrastNote as contrastChangeNote } from '../shared/check-run.ts'
import { applyChanges, emptySystem, hexColor, validateSystem, type Change } from '../shared/system.ts'

const color = (id: string, light: string, dark?: string): Change => ({ kind: 'token', id, value: { type: 'color', value: hexColor(light), ...(dark ? { modes: { Dark: hexColor(dark) } } : {}), description: '' } })
const radius = (id: string, px: number): Change => ({ kind: 'token', id, value: { type: 'dimension', value: { value: px, unit: 'px' }, description: '' } })
const modes: Change = { kind: 'modes', id: 'modes', value: ['Light', 'Dark'] }

test('the asks Declar reads from the person’s words', () => {
  assert.deepEqual(revisionAsk('Redo the colors.'), { scope: ['Color'], merge: false })
  assert.deepEqual(revisionAsk('Redo the type.'), { scope: ['Typography'], merge: false })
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
  assert.deepEqual(revisionIssues(before, after, { scope: ['Color'], merge: false }), ['The person asked to change the colors only, but this revision also changes radius.control, radius.panel. Keep every other value exactly as it was.'])
  assert.deepEqual(revisionIssues(before, [modes, color('action.primary', '#5e6ad2'), radius('radius.control', 8), radius('radius.panel', 12)], { scope: ['Color'], merge: false }), [])
})

test('after a revision Declar states the real contrast counts, before and after', () => {
  const system = (link: string) => validateSystem(applyChanges(emptySystem('Draft'), [modes, color('surface.page', '#ffffff', '#08090a'), color('surface.raised', '#ffffff', '#1c1d1f'), color('ink.primary', '#111111', '#f5f5f5'), color('action.link', '#3d46c2', link)]))
  // Only when the revision adds failures, in one sentence (build questions, "Revision contrast line and scope")
  const note = contrastChangeNote(system('#9aa3ff'), system('#4b52a8'))
  // D100: findings as Check counts them, one per token, not pairs (QA 17 Dec): action.link fails on two surfaces, one finding
  assert.match(note, /^This revision adds 1 contrast finding: action\.link on surface\.(page|raised) in Dark is 2\.\d, below 4\.5 for text\.$/)
  assert.equal(contrastChangeNote(system('#4b52a8'), system('#9aa3ff')), '', 'fewer failures: nothing said')
  assert.equal(contrastChangeNote(system('#9aa3ff'), system('#9aa3ff')), '')
  const one = validateSystem(applyChanges(emptySystem('Draft'), [color('surface.page', '#ffffff'), color('ink.primary', '#111111')]))
  const faint = validateSystem(applyChanges(emptySystem('Draft'), [color('surface.page', '#ffffff'), color('ink.primary', '#bbbbbb')]))
  assert.match(contrastChangeNote(one, faint), /^This revision adds 1 contrast finding: ink\.primary on surface\.page is 1\.\d, below 4\.5 for text\.$/)
  // Two tokens: "adds 2 contrast findings (2 now)"
  const two = validateSystem(applyChanges(emptySystem('Draft'), [color('surface.page', '#ffffff'), color('ink.primary', '#bbbbbb'), color('ink.muted', '#cccccc')]))
  assert.match(contrastChangeNote(one, two), /^This revision adds 2 contrast findings \(2 now\)\. The lowest: ink\.muted on surface\.page is 1\.\d, below 4\.5 for text\.$/)
})

const sourced = (change: Change, from: string | null, modes?: Record<string, string | null>): Change => ({ ...change, value: { ...(change.value as object), extensions: { 'org.declar.reference': { from, ...(modes ? { modes: Object.fromEntries(Object.entries(modes).map(([m, f]) => [m, { from: f }])) } : {}) } } } } as Change)

test('the asks: keep, only and just lock what the request doesn’t name; a reference by its first word', () => {
  assert.deepEqual(revisionAsk('Rounder corners, keep everything else'), { scope: ['Radius and borders'], merge: false })
  assert.deepEqual(revisionAsk('just the colors and the type'), { scope: ['Color', 'Typography'], merge: false })
  assert.deepEqual(revisionAsk('colors and type, warmer'), { merge: false }, 'two areas without keep: as today')
})

// build questions, "Check asks first, build calls" 4, and usability redo-guard-ca6d3cb (Are.na split at its dot)
test('a reference counts only as less/more/like X, X’s, or its full address, dots included; several make a union', () => {
  const refs = ['https://www.are.na/', 'https://linear.app/', 'https://teenage.engineering/']
  const names = (text: string) => revisionAsk(text, refs).references?.map(item => item.from + '=' + item.name)
  assert.deepEqual(names('Less Linear please. I like the warm Are.na feel more. Keep everything else.'), ['https://www.are.na/=Are.na', 'https://linear.app/=Linear'])
  assert.deepEqual(names('less linear'), ['https://linear.app/=Linear'])
  assert.deepEqual(names('like Teenage'), ['https://teenage.engineering/=Teenage'])
  assert.deepEqual(names('more like teenage.engineering'), ['https://teenage.engineering/=Teenage.engineering'])
  assert.deepEqual(names('Linear’s corners'), ['https://linear.app/=Linear'])
  assert.deepEqual(names('drop linear.app'), ['https://linear.app/=Linear.app'])
  // Several asks that name a site as the look wanted hold nothing (test round 9, Jo)
  assert.equal(names('I want one accent, Linear’s indigo, in both. The light grays are too blue, make them calmer. Fix the contrast problems. Keep the rest.'), undefined)
  assert.equal(names('a linear type scale'), undefined, 'the bare name never counts')
  assert.equal(names('are you sure? are na'), undefined)
})

test('"less Linear" changes only the values whose source is Linear, in any area', () => {
  const before = [modes, sourced(color('surface.page', '#f5f1f0', '#08090a'), 'are.na', { Dark: 'linear.app' }), sourced(radius('radius.control', 6), 'linear.app'), sourced(radius('radius.panel', 12), 'are.na')]
  const ask = { references: [{ from: 'linear.app', name: 'Linear' }], merge: false }
  // Linear's 6px corner and Linear's dark page may change
  assert.deepEqual(revisionIssues(before, [modes, color('surface.page', '#f5f1f0', '#1a1a1a'), radius('radius.control', 4), radius('radius.panel', 12)], ask), [])
  // Are.na's 12px panel radius and Are.na's light page stay
  assert.deepEqual(revisionIssues(before, [modes, color('surface.page', '#ffffff', '#1a1a1a'), radius('radius.control', 4), radius('radius.panel', 8)], ask), ['The person asked to change the values from Linear only, but this revision also changes surface.page, radius.panel. Keep every other value exactly as it was.'])
  assert.equal(fromReference(before, 'linear.app'), true)
  assert.equal(fromReference(before, 'vercel.com'), false)
})

// build questions, "Contrast: action fills vs action text": text when a name part says text, link, fg, foreground or ink
test('action.link is text on surfaces, never a fill an on-token goes on', () => {
  const system = validateSystem(applyChanges(emptySystem('Draft'), [color('surface.page', '#ffffff'), color('action.primary', '#3d46c2'), color('action.link', '#3d46c2'), color('ink.onAction', '#ffffff'), color('action.focus', '#3d46c2')]))
  const pairs = contrastPairs(system).map(pair => pair.fg + ' on ' + pair.bg + ' ' + pair.need)
  assert.deepEqual(pairs.sort(), ['action.focus on surface.page 3', 'action.link on surface.page 4.5', 'ink.onAction on action.primary 4.5'])
})

test('values from either named reference may change; a refused revision gets Declar’s plain line', () => {
  const before = [modes, sourced(color('surface.page', '#f5f1f0', '#08090a'), 'are.na', { Dark: 'linear.app' }), sourced(radius('radius.control', 6), 'linear.app'), sourced(radius('radius.panel', 12), 'are.na'), sourced(radius('radius.chip', 4), null)]
  const ask = { references: [{ from: 'linear.app', name: 'Linear' }, { from: 'are.na', name: 'Are.na' }], merge: false }
  assert.deepEqual(revisionIssues(before, [modes, color('surface.page', '#faf6f2', '#1a1918'), radius('radius.control', 4), radius('radius.panel', 10), radius('radius.chip', 4)], ask), [])
  const refused = [modes, color('surface.page', '#faf6f2', '#1a1918'), radius('radius.control', 4), radius('radius.panel', 10), radius('radius.chip', 8)]
  assert.equal(revisionIssues(before, refused, ask).length, 1)
  const many = [modes, color('surface.page', '#ffffff', '#1a1918'), radius('radius.control', 4), radius('radius.panel', 10), radius('radius.chip', 8)]
  assert.equal(refusedLine(before, many, { scope: ['Color'], merge: false }), 'The draft is unchanged. I couldn’t do that without also changing radius.control, radius.panel and 1 more, which you asked to keep.')
  assert.equal(refusedLine(before, refused, ask), 'The draft is unchanged. I couldn’t do that without also changing radius.chip, which you asked to keep.')
})

test('a reply never speaks of Declar’s checks, even after a try passed', () => {
  assert.equal(withoutRefusals('I warmed the page. Declar wouldn’t let me change the plain white page to Are.na’s warm off-white, so it stays. The corners are 6px now.'), 'I warmed the page. The corners are 6px now.')
  assert.equal(withoutRefusals('My first try was rejected because it touched radius.panel.\n\n- Page: #faf6f2'), '- Page: #faf6f2')
  assert.equal(withoutRefusals('The draft keeps Declar’s default radius. Linear’s blue is gone.'), 'The draft keeps Declar’s default radius. Linear’s blue is gone.')
})

test('a reply never explains what the agent was shown before (pending-0d6c3e9)', () => {
  assert.equal(withoutRefusals('I made the same “less Linear” revision again, because the draft I was shown was still the original. The page is warmer now.'), 'The page is warmer now.')
  assert.equal(withoutRefusals('I made the same revision again. Corners are 6px.'), 'Corners are 6px.')
  assert.equal(withoutRefusals('The same off-white is on both pages.'), 'The same off-white is on both pages.')
})
