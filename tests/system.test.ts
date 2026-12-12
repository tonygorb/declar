import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyChanges, emptySystem, hexColor, importTokens, tokenValue, validateSystem, writeCss, writeDtcg, writeResolver } from '../shared/system.ts'
import { starterSystem } from '../shared/starter.ts'

test('round-trips shared tokens and keeps aliases in CSS', () => {
  const output = importTokens(JSON.parse(writeResolver(starterSystem)))
  assert.deepEqual(output.issues, [])
  assert.deepEqual(output.tokens, starterSystem.tokens)
  assert.match(writeCss(starterSystem), /--action-focus: var\(--action-primary\)/)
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

test('reports invalid values and missing or circular references', () => {
  const result = importTokens({
    broken: { $type: 'color', $value: '{missing}' },
    first: { $type: 'color', $value: '{second}' },
    second: { $type: 'color', $value: '{first}' },
    wrong: { $type: 'dimension', $value: { value: 2, unit: 'em' } }
  })
  assert.ok(result.issues.some(issue => issue.includes('Unknown token')))
  assert.ok(result.issues.some(issue => issue.includes('Circular')))
  assert.ok(result.issues.some(issue => issue.includes('unsupported')))
})

test('proposed changes cannot break existing aliases or shadow another CSS variable', () => {
  assert.throws(() => applyChanges(starterSystem, [{ kind: 'token', id: 'action.primary', value: null }]), /Unknown token/)
  assert.throws(() => validateSystem({ ...starterSystem, tokens: { ...starterSystem.tokens, 'action-primary': starterSystem.tokens['action.primary'] } }), /Conflicting CSS/)
  const updated = applyChanges(starterSystem, [{ kind: 'token', id: 'action.primary', value: { type: 'color', value: hexColor('#263caf'), description: 'Updated' } } as const])
  assert.match(writeCss(updated), /--action-primary: #263caf/)
  assert.match(writeCss(starterSystem), /--action-primary: #304ee2/)
})

test('finds components by role words and camelCase names, ranked by match', async () => {
  const { searchSystem } = await import('../shared/system.ts')
  for (const query of ['text field', 'name field', 'form input', 'TextInput', 'textbox']) {
    assert.equal(searchSystem(starterSystem, query, 'component')[0]?.id, 'input', query)
  }
  assert.equal(searchSystem(starterSystem, 'dropdown', 'component')[0]?.id, 'select')
  assert.equal(searchSystem(starterSystem, 'switch', 'component')[0]?.id, 'toggle')
  assert.equal(searchSystem(starterSystem, 'border width', 'token')[0]?.id, 'border.width.default')
  assert.deepEqual(searchSystem(starterSystem, 'zzz-nothing'), [])
  assert.equal(searchSystem(starterSystem, '').length, Object.keys(starterSystem.tokens).length + Object.keys(starterSystem.components).length + Object.keys(starterSystem.guidelines).length)
})

test('ships border-width tokens as CSS variables', () => {
  const css = writeCss(starterSystem)
  assert.match(css, /--border-width-default: 1px;/)
  assert.match(css, /--border-width-focus: 2px;/)
})
