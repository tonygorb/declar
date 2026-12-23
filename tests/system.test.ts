import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyChanges, emptySystem, hexColor, importTokens, tokenValue, validateSystem, writeCss, writeDtcg, writeResolver } from '../shared/system.ts'
import { starterSystem } from '../shared/starter.ts'

test('round-trips shared tokens and keeps aliases in CSS', () => {
  const output = importTokens(JSON.parse(writeResolver(starterSystem)))
  assert.deepEqual(output.issues, [])
  assert.deepEqual(output.tokens, starterSystem.tokens)
  assert.match(writeCss(starterSystem), /--ink: var\(--gray-1000\)/)
})

test('imports inherited types, aliases and nested groups with root tokens', () => {
  const input = {
    colors: { $type: 'color', root: { $root: { $value: '#123456' }, soft: { $value: '#abcdefaa' } } },
    alias: { $value: '{colors.root}' }
  }
  const result = importTokens(input)
  assert.deepEqual(result.issues, [])
  assert.equal(tokenValue(result.tokens['colors.root.soft']), '#abcdefaa')
  const roundTrip = importTokens(JSON.parse(writeDtcg({ ...emptySystem(), tokens: result.tokens })))
  assert.deepEqual(roundTrip.tokens, result.tokens)
})

test('D072: invalid values and missing or circular references come in as written, with why; nothing aborts', () => {
  const result = importTokens({
    broken: { $type: 'color', $value: '{missing}' },
    first: { $type: 'color', $value: '{second}' },
    second: { $type: 'color', $value: '{first}' },
    wrong: { $type: 'dimension', $value: { value: 2, unit: 'em' } }
  })
  assert.deepEqual(result.issues, [])
  assert.deepEqual(Object.keys(result.tokens), [])
  assert.equal(result.unread.broken.reason, 'The value it points to isn’t in the file')
  assert.equal(result.unread.first.reason, 'These aliases point at each other')
  assert.equal(result.unread.second.reason, 'These aliases point at each other')
  assert.equal(result.unread.wrong.reason, 'Declar can’t read this value yet')
  assert.deepEqual(result.unread.wrong.value, { value: 2, unit: 'em' }, 'kept exactly as written')
})

test('proposed changes cannot break existing aliases or shadow another CSS variable', () => {
  assert.throws(() => applyChanges(starterSystem, [{ kind: 'token', id: 'gray.1000', value: null }]), /There is no token called gray\.1000\./)
  assert.throws(() => validateSystem({ ...starterSystem, tokens: { ...starterSystem.tokens, 'gray-1000': starterSystem.tokens['gray.1000'] } }), /Conflicting CSS/)
  const updated = applyChanges(starterSystem, [{ kind: 'token', id: 'gray.600', value: { type: 'color', value: hexColor('#263caf'), description: 'Updated' } } as const])
  assert.match(writeCss(updated), /--gray-600: #263caf/)
  assert.match(writeCss(starterSystem), /--gray-600: #525252/)
})

test('finds components by role words and camelCase names, ranked by match', async () => {
  const { searchSystem } = await import('../shared/system.ts')
  for (const query of ['text field', 'name field', 'form input', 'TextInput', 'textbox']) {
    assert.equal(searchSystem(starterSystem, query, 'component')[0]?.id, 'input', query)
  }
  assert.equal(searchSystem(starterSystem, 'dropdown', 'component')[0]?.id, 'select')
  assert.equal(searchSystem(starterSystem, 'switch', 'component')[0]?.id, 'toggle')
  assert.equal(searchSystem(starterSystem, 'card shadow', 'token')[0]?.id, 'elev.card')
  assert.deepEqual(searchSystem(starterSystem, 'zzz-nothing'), [])
  assert.equal(searchSystem(starterSystem, '').length, Object.keys(starterSystem.tokens).length + Object.keys(starterSystem.components).length + Object.keys(starterSystem.guidelines).length)
})

// The starter's roles hold a value for Dark; only the palette steps they point at are the same in every mode
test('every color role in the starter has a Dark value', () => {
  const palette = /^(gray|black|white|red|green|amber)\./
  const missing = Object.entries(starterSystem.tokens).filter(([key, token]) => token.type === 'color' && !palette.test(key) && !token.modes?.Dark).map(([key]) => key)
  assert.deepEqual(missing, [])
})
