import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addModeDraft, addTokenDraft, componentDraft, editTokenDraft, guidelineDraft, parseValue, removeTokenDraft, slugOf, valueToText } from '../shared/edits.ts'
import { applyChanges, hexColor, makeProposal, validateSystem, emptySystem, valueIn } from '../shared/system.ts'

const color = (hex: string, description = '') => ({ type: 'color' as const, value: hexColor(hex), description })
const system = validateSystem({
  ...emptySystem('Test'), modes: ['Light', 'Dark'],
  tokens: {
    'surface.panel': { ...color('#ffffff'), modes: { Dark: hexColor('#111111') } },
    'action.primary': color('#304ee2'),
    'action.focus': { type: 'color', value: '{action.primary}', description: 'Focus follows the primary action.' },
    'space.2': { type: 'dimension', value: { value: 8, unit: 'px' }, description: '' },
    'type.body': { type: 'typography', value: { fontFamily: 'Geist', fontSize: { value: 13, unit: 'px' }, fontWeight: 400, letterSpacing: { value: 0, unit: 'px' }, lineHeight: 1.4 }, description: '' }
  }
})

test('typed values become DTCG values', () => {
  assert.deepEqual(parseValue('color', '#fff'), hexColor('#ffffff'))
  assert.deepEqual(parseValue('color', '{action.primary}'), '{action.primary}')
  assert.deepEqual(parseValue('dimension', '12'), { value: 12, unit: 'px' })
  assert.deepEqual(parseValue('dimension', '0.75rem'), { value: 0.75, unit: 'rem' })
  assert.deepEqual(parseValue('fontFamily', 'Geist, system-ui'), ['Geist', 'system-ui'])
  assert.equal(parseValue('fontWeight', '500'), 500)
  assert.equal(parseValue('fontWeight', 'bold'), 'bold')
  assert.deepEqual(parseValue('duration', '200'), { value: 200, unit: 'ms' })
  assert.throws(() => parseValue('color', 'blue'), /hex color/)
  assert.throws(() => parseValue('dimension', '12em'), /size/)
  assert.throws(() => parseValue('color', '{oops'), /hex color/)
  assert.throws(() => parseValue('color', ''), /Enter a value/)
})

test('values read back as typed', () => {
  assert.equal(valueToText(system.tokens['action.focus']), '{action.primary}')
  assert.equal(valueToText(system.tokens['surface.panel'], 'Dark'), '#111111')
  assert.equal(valueToText(system.tokens['surface.panel'], 'Light'), '#ffffff')
})

test('editing a mode value drafts one token change that applies cleanly', () => {
  const draft = editTokenDraft(system, 'surface.panel', { description: '', values: { Light: '#ffffff', Dark: '#222222' } })!
  assert.equal(draft.title, 'Edit surface.panel')
  assert.equal(draft.rationale, 'surface.panel Dark: #111111 to #222222')
  const next = applyChanges(system, draft.changes)
  assert.deepEqual(valueIn(next.tokens['surface.panel'], 'Dark'), hexColor('#222222'))
  assert.deepEqual(valueIn(next.tokens['surface.panel'], 'Light'), hexColor('#ffffff'))
  assert.equal(makeProposal(draft, system, 'rev', 'you').status, 'pending')
})

test('a value left as it was keeps its exact numbers', () => {
  const exact = validateSystem({ ...emptySystem('Exact'), modes: ['Light', 'Dark'], tokens: { 'action.primary': { type: 'color', value: { colorSpace: 'srgb', components: [0.188235294, 0.305882353, 0.886274509] }, description: '' } } })
  assert.equal(editTokenDraft(exact, 'action.primary', { description: '', values: { Light: '#304ee2', Dark: '' } }), undefined)
  const draft = editTokenDraft(exact, 'action.primary', { description: '', values: { Light: '#304ee2', Dark: '#3452E2' } })!
  const token = applyChanges(exact, draft.changes).tokens['action.primary']
  assert.deepEqual(token.value, exact.tokens['action.primary'].value)
  assert.deepEqual(token.modes, { Dark: hexColor('#3452e2') })
})

test('an empty mode follows the first', () => {
  const draft = editTokenDraft(system, 'surface.panel', { description: '', values: { Light: '#eeeeee', Dark: '' } })!
  const token = applyChanges(system, draft.changes).tokens['surface.panel']
  assert.equal(token.modes, undefined)
  assert.deepEqual(token.value, hexColor('#eeeeee'))
})

test('a mode whose value matches the first keeps it when the first changes again', () => {
  const save = (from: typeof system, values: Record<string, string>) => applyChanges(from, editTokenDraft(from, 'surface.panel', { description: '', values })!.changes)
  const equal = save(system, { Light: '#111111', Dark: '#111111' })
  assert.deepEqual(equal.tokens['surface.panel'].modes, { Dark: hexColor('#111111') })
  const moved = save(equal, { Light: '#eeeeee', Dark: '#111111' }).tokens['surface.panel']
  assert.deepEqual([moved.value, moved.modes], [hexColor('#eeeeee'), { Dark: hexColor('#111111') }])
})

test('nothing changed, no draft; a bad value says what is wrong, with the mode', () => {
  assert.equal(editTokenDraft(system, 'surface.panel', { description: '', values: { Light: '#ffffff', Dark: '#111111' } }), undefined)
  assert.throws(() => editTokenDraft(system, 'surface.panel', { description: '', values: { Light: '#ffffff', Dark: 'dark' } }), /^Error: Dark: Enter a hex color/)
  assert.throws(() => editTokenDraft(system, 'action.focus', { description: '', values: { Light: '{nothing}', Dark: '' } }), /There is no token called nothing\./)
})

test('an alias can be pointed at another token; a composite token changes only its description', () => {
  const alias = editTokenDraft(system, 'action.focus', { description: 'Focus follows the primary action.', values: { Light: '{action.primary}', Dark: '#3452E2' } })!
  assert.deepEqual(applyChanges(system, alias.changes).tokens['action.focus'].modes, { Dark: hexColor('#3452e2') })
  const type = editTokenDraft(system, 'type.body', { description: 'Body text', values: {} })!
  assert.equal(applyChanges(system, type.changes).tokens['type.body'].description, 'Body text')
})

test('adding a token needs a free name and a first-mode value', () => {
  const draft = addTokenDraft(system, { key: 'feedback.success', type: 'color', description: '', values: { Light: '#26714B', Dark: '#57C98C' } })
  assert.equal(draft.title, 'Add feedback.success')
  const added = applyChanges(system, draft.changes).tokens['feedback.success']
  assert.deepEqual(added.modes, { Dark: hexColor('#57c98c') })
  assert.throws(() => addTokenDraft(system, { key: 'action.primary', type: 'color', description: '', values: { Light: '#000' } }), /already exists/)
  assert.throws(() => addTokenDraft(system, { key: 'a b', type: 'color', description: '', values: { Light: '#000' } }), /./)
  assert.throws(() => addTokenDraft(system, { key: 'x.y', type: 'color', description: '', values: { Light: '' } }), /Light: Enter a value/)
  const same = addTokenDraft(system, { key: 'feedback.warn', type: 'color', description: '', values: { Light: '#B45309', Dark: '' } })
  assert.equal(applyChanges(system, same.changes).tokens['feedback.warn'].modes, undefined)
})

test('adding a mode starting from the first mode writes only the new list; from another mode it copies what differs', () => {
  const fromFirst = addModeDraft(system, { name: 'High contrast', from: 'Light' })
  assert.deepEqual(fromFirst.changes.map(c => c.kind), ['modes'])
  const fromDark = addModeDraft(system, { name: 'High contrast', from: 'Dark' })
  assert.deepEqual(fromDark.changes.map(c => c.id), ['modes', 'surface.panel'])
  const next = applyChanges(system, fromDark.changes)
  assert.deepEqual(next.modes, ['Light', 'Dark', 'High contrast'])
  assert.deepEqual(valueIn(next.tokens['surface.panel'], 'High contrast'), hexColor('#111111'))
  assert.throws(() => addModeDraft(system, { name: 'dark' }), /already a mode/)
  assert.throws(() => addModeDraft(system, { name: '' }), /Name the mode/)
})

// sc-change-new-mode: "Add High contrast mode", "What changes · 16 tokens" and one row for the mode, never a row per token
test('a new mode reads as one row on its change page, the copy it starts from named', async () => {
  const { describe, newModeOf } = await import('../shared/changes.ts')
  for (const from of ['Light', 'Dark']) {
    const draft = addModeDraft(system, { name: 'High contrast', from })
    assert.equal(draft.title, 'Add High contrast mode')
    const proposal = makeProposal(draft, structuredClone(system), 'r1', 'you')
    assert.deepEqual(newModeOf(proposal), { mode: 'High contrast', from })
    assert.deepEqual(describe(system, proposal).map(row => [row.icon, row.name, row.what]), [['circle-half', 'High contrast', 'New mode · every token starts as a copy of ' + from]])
  }
  // A draft that says it adds a mode but also edits a value, or drops a mode, shows every change (security review of 6f75a8c)
  const honest = makeProposal(addModeDraft(system, { name: 'High contrast', from: 'Dark' }), structuredClone(system), 'r1', 'agent')
  const edited = structuredClone(honest)
  const token = edited.changes.find(c => c.kind === 'token')!
  token.value = { ...(token.value as object), description: 'changed on the side' } as typeof token.value
  const dropped = structuredClone(honest)
  dropped.changes[0].value = ['Light', 'High contrast']
  const extra = makeProposal(addModeDraft(system, { name: 'High contrast', from: 'Light' }), structuredClone(system), 'r1', 'agent')
  extra.changes.push({ kind: 'token', id: 'surface.panel', value: color('#000000') })
  extra.before.push(system.tokens['surface.panel'])
  for (const p of [edited, dropped, extra]) {
    assert.equal(newModeOf(p), undefined)
    assert.ok(describe(system, p).length > 1)
  }
})

test('a system with one implicit mode names it when it gains a second', () => {
  const single = validateSystem({ ...emptySystem('One'), tokens: { ink: color('#111111') } })
  assert.throws(() => addModeDraft(single, { name: 'Dark' }), /Name the mode this system has now/)
  const draft = addModeDraft(single, { name: 'Dark', first: 'Light' })
  assert.deepEqual(applyChanges(single, draft.changes).modes, ['Light', 'Dark'])
})

test('removing a token that another token refers to is refused', () => {
  assert.throws(() => removeTokenDraft(system, 'action.primary'), /There is no token called action.primary\./)
  assert.equal(removeTokenDraft(system, 'space.2').changes[0].kind, 'token')
})

test('components and guidelines draft edits and additions', () => {
  const base = validateSystem({
    ...system, components: { button: { name: 'Button', description: 'Use a button to act.', source: 'src/ui.tsx', example: '<Button />', story: '' } },
    guidelines: { 'action-hierarchy': { name: 'Action hierarchy', body: 'One primary action per region.' } }
  })
  const fields = { name: 'Button', description: 'Use a button to perform an action.', source: 'src/ui.tsx', example: '<Button />', story: '' }
  const edit = componentDraft(base, 'button', fields)!
  assert.equal(edit.title, 'Edit Button'); assert.equal(edit.rationale, 'Changed description of Button.')
  assert.equal(applyChanges(base, edit.changes).components.button.description, fields.description)
  assert.equal(componentDraft(base, 'button', { ...fields, description: 'Use a button to act.' }), undefined)
  assert.equal(componentDraft(base, undefined, { ...fields, name: 'Text input' })!.changes[0].id, 'text-input')
  assert.throws(() => componentDraft(base, undefined, fields), /already a component called Button/)
  assert.throws(() => componentDraft(base, 'button', { ...fields, story: 'nope' }), /http/)
  assert.throws(() => componentDraft(base, undefined, { ...fields, name: ' ' }), /Name the component/)
  const guide = guidelineDraft(base, 'action-hierarchy', { name: 'Action hierarchy', body: 'One primary action.' })!
  assert.equal(applyChanges(base, guide.changes).guidelines['action-hierarchy'].body, 'One primary action.')
  assert.equal(guidelineDraft(base, undefined, { name: 'Color roles', body: 'Use roles.' })!.changes[0].id, 'color-roles')
  assert.equal(slugOf(' Focus & keyboard! '), 'focus-keyboard')
})
