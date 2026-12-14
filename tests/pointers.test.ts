// DTCG 2025.10 JSON-pointer references in values (Carbon's themes), with their guards (D096 follow-up)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pointerPath, resolvePointers } from '../shared/pointers.ts'
import { importTokens, writeResolver, writeDtcg, type System } from '../shared/system.ts'

const gray = { gray: { 50: { $type: 'color', $value: { colorSpace: 'srgb', components: [0.55, 0.55, 0.55], hex: '#8d8d8d' } } } }

test('A pointer reads from the same document, and the fields beside it are merged over what it points at', () => {
  const read = resolvePointers({ colorSpace: { $ref: '#/gray/50/$value/colorSpace' }, components: { $ref: '#/gray/50/$value/components' }, alpha: 0.5 }, gray)
  assert.deepEqual(read, { value: { colorSpace: 'srgb', components: [0.55, 0.55, 0.55], alpha: 0.5 } })
  assert.deepEqual(resolvePointers({ $ref: '#/gray/50/$value', alpha: 0.2 }, gray), { value: { colorSpace: 'srgb', components: [0.55, 0.55, 0.55], hex: '#8d8d8d', alpha: 0.2 } })
  assert.deepEqual(resolvePointers({ $ref: '#/gray/50/$value/components/1' }, gray), { value: 0.55 })
})

test('Guards: no URL or file, cycles stop, depth 32, RFC 6901 escapes, never through __proto__, constructor or prototype', () => {
  assert.match((resolvePointers({ $ref: 'https://example.com/x.json#/a' }, gray) as { error: string }).error, /not a pointer into this document/)
  assert.match((resolvePointers({ $ref: 'other.json#/a' }, gray) as { error: string }).error, /not a pointer into this document/)
  assert.match((resolvePointers({ $ref: '#/a' }, { a: { $ref: '#/b' }, b: { $ref: '#/a' } }) as { error: string }).error, /points back at itself/)
  const deep: Record<string, unknown> = { n40: 1 }
  for (let i = 0; i < 40; i++) deep['n' + i] = { $ref: '#/n' + (i + 1) }
  assert.match((resolvePointers({ $ref: '#/n0' }, deep) as { error: string }).error, /more than 32 levels/)
  assert.deepEqual(pointerPath('#/a~1b/c~0d/~01'), ['a/b', 'c~d', '~1'])
  assert.deepEqual(resolvePointers({ $ref: '#/a~1b/c~0d' }, { 'a/b': { 'c~d': 7 } }), { value: 7 })
  for (const name of ['__proto__', 'constructor', 'prototype']) assert.match((resolvePointers({ $ref: '#/' + name + '/x' }, gray) as { error: string }).error, /never follows/)
  assert.match((resolvePointers({ $ref: '#/gray/99' }, gray) as { error: string }).error, /points at nothing/)
})

test('A resolver value read through pointers comes in as a token per mode, and export writes its $ref form back', () => {
  const tint = (alpha: number) => ({ $type: 'color', $value: { colorSpace: { $ref: '#/gray/50/$value/colorSpace' }, components: { $ref: '#/gray/50/$value/components' }, alpha } })
  const doc = { version: '2025.10', sets: { palette: { sources: [gray] } }, modifiers: { theme: { contexts: { white: [{ 'background-active': tint(0.5) }], g100: [{ 'background-active': tint(0.4) }] }, default: 'white' } },
    resolutionOrder: [{ $ref: '#/sets/palette' }, { $ref: '#/modifiers/theme' }] }
  const read = importTokens(doc, {})
  assert.deepEqual(Object.keys(read.unread ?? {}), [])
  const token = read.tokens['background-active']
  assert.equal((token.value as { alpha: number }).alpha, 0.5)
  assert.equal((token.modes!.g100 as { alpha: number }).alpha, 0.4)
  const system = { name: 'c', tokens: read.tokens, modes: read.modes } as unknown as System
  const out = writeResolver(system)
  const written = JSON.parse(out)
  assert.deepEqual(written.sets.tokens.sources[0]['background-active'].$value.colorSpace, { $ref: '#/gray/50/$value/colorSpace' })
  assert.deepEqual(written.modifiers.mode.contexts.g100[0]['background-active'].$value, tint(0.4).$value)
  const back = importTokens(JSON.parse(out), {})
  assert.deepEqual(back.tokens['background-active'].value, token.value)
  assert.deepEqual(back.tokens['background-active'].modes, token.modes)
  // A value changed since: the pointers no longer describe it, so the value itself is written
  const changed = { ...system, tokens: { ...system.tokens, 'background-active': { ...token, value: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 0.5 } } } } as System
  assert.deepEqual(JSON.parse(writeDtcg(changed))['background-active'].$value, { colorSpace: 'srgb', components: [1, 0, 0], alpha: 0.5 })
  // A pointer that can't be read keeps the value as written, with the reason
  const bad = importTokens({ x: { $type: 'color', $value: { colorSpace: { $ref: '#/nowhere' }, components: [0, 0, 0] } } }, {})
  assert.ok(bad.unread?.x)
  assert.ok(bad.issues.some(issue => /#\/nowhere points at nothing/.test(issue)))
})
