import assert from 'node:assert/strict'
import { test } from 'node:test'
import { draftedSystem, newTokens, resolveSecond, sideOf } from '../shared/second.ts'
import { applyChanges, emptySystem, type Change, type System } from '../shared/system.ts'

const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255) })
const color = (h: string) => ({ type: 'color', value: hex(h), description: '' })
const yours: System = { ...emptySystem('primer'), modes: ['Light', 'Dark', 'Dimmed'], tokens: {
  'brand.500': color('#304EE2'), 'ink.primary': color('#111111'), 'font.weight.bold': { type: 'fontWeight', value: 700, description: '' },
  'radius.2': { type: 'dimension', value: { value: 4, unit: 'px' }, description: '' } } } as unknown as System
const draft = [
  { kind: 'modes', id: 'modes', value: ['Light', 'Dark'] },
  { kind: 'token', id: 'brand.500', value: color('#000000') },
  { kind: 'token', id: 'surface.page', value: color('#FFFFFF') },
  { kind: 'token', id: 'type.body', value: { type: 'typography', value: { fontFamily: 'Geist', fontSize: { value: 16, unit: 'px' }, fontWeight: '{font.weight.bold}', letterSpacing: { value: 0, unit: 'px' }, lineHeight: 1.4 }, description: '' } }
] as unknown as Change[]

test('K2: the new system on its own is the draft and the tokens of yours it points at, with its themes', () => {
  const next = draftedSystem(yours, draft)
  assert.deepEqual(Object.keys(next.tokens).sort(), ['brand.500', 'font.weight.bold', 'surface.page', 'type.body'])
  assert.deepEqual(next.modes, ['Light', 'Dark'])
  assert.deepEqual(sideOf(next), { colors: 2, themes: 2, themeNames: 'Light, Dark', textStyles: 1, radius: 0 })
  assert.equal(sideOf(yours).themeNames, 'Light, Dark and 1 more')
})

test('K2: Merge adds only the tokens yours doesn’t have and keeps every value and theme', () => {
  assert.deepEqual(newTokens(yours, draft).map(c => (c as { id: string }).id), ['surface.page', 'type.body'])
  const merged = applyChanges(yours, resolveSecond(yours, draft, 'merge'))
  assert.deepEqual(merged.modes, yours.modes)
  for (const id of Object.keys(yours.tokens)) assert.deepEqual(merged.tokens[id], yours.tokens[id])
})

test('K2: Replace leaves the new system: its themes, its tokens, yours that it doesn’t use gone', () => {
  const replaced = applyChanges(yours, resolveSecond(yours, draft, 'replace'))
  assert.deepEqual(replaced.modes, ['Light', 'Dark'])
  assert.deepEqual(Object.keys(replaced.tokens).sort(), ['brand.500', 'font.weight.bold', 'surface.page', 'type.body'])
  assert.deepEqual(replaced.tokens['brand.500'], color('#000000'))
})
