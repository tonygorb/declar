// D072: an import loses nothing. Source in, Declar's export out, compared value by value in every mode: 0 differences, and every
// token the source has is kept (count in = count kept), its words, $deprecated and $extensions included, and its groups' own.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { applyChanges, emptySystem, importChanges, importTokens, writeCss, writeDtcg, writeResolver, type Change } from '../shared/system.ts'

import { flatten, modes } from './dtcg-compare.ts'

test('a DTCG resolver document round-trips with 0 differences in every mode, unreadable values included', () => {
  const source = JSON.parse(readFileSync(new URL('./fixtures/roundtrip/kitchen.resolver.json', import.meta.url), 'utf8'))
  const result = importTokens(source)
  assert.deepEqual(result.issues, [], 'the import never aborts and reports nothing as lost')
  const system = applyChanges(emptySystem('Kitchen sink'), importChanges(result, emptySystem()))
  const before = modes(source), after = modes(JSON.parse(writeResolver(system)))
  assert.deepEqual(Object.keys(after), Object.keys(before))
  for (const mode of Object.keys(before)) assert.deepEqual(after[mode], before[mode], mode + ': 0 differences')
  const tokensIn = Object.keys(before.Light).filter(key => !key.startsWith('group:')).length
  assert.equal(Object.keys(system.tokens).length + Object.keys(system.unread ?? {}).length, tokensIn, 'count in = count kept')
  // What Declar can't read yet is listed with why
  assert.deepEqual(Object.fromEntries(Object.entries(system.unread ?? {}).map(([key, item]) => [key, item.reason])), {
    'space.em': 'Declar can’t read this value yet',
    'font.body': 'Declar can’t read this value yet',
    'font.style': 'Declar can’t show this type yet',
    orphan: 'The value it points to isn’t in the file',
    chain: 'It points to a value kept as written'
  })
  // Groups and tokens keep the source's order, through the system and back out
  assert.deepEqual(Object.keys(after.Light), Object.keys(before.Light), 'source order')
  assert.equal(system.tokens['fg.old'].deprecated, 'Use fg.default.')
  assert.equal(system.groups?.base.description, 'Raw palette. Reference only.')
})

test('source order: groups and tokens keep it; a later import adds its new ones after; a system in name order stays so', () => {
  const doc = { z: { $type: 'color', b: { $value: '#000000' }, a: { $value: '#ffffff' } }, m: { $type: 'dimension', $value: { value: 4, unit: 'px' } }, a: { $type: 'number', $value: 1 } }
  const system = applyChanges(emptySystem('Ordered'), importChanges(importTokens(doc), emptySystem()))
  assert.deepEqual(system.order, ['z.b', 'z.a', 'm', 'a'])
  const keys = (text: string) => Object.keys(flatten(JSON.parse(text)))
  assert.deepEqual(keys(writeDtcg(system)), ['z.b', 'z.a', 'm', 'a'])
  // A second file adds what it alone has, after what the system already keeps
  const more = applyChanges(system, importChanges(importTokens({ y: { $type: 'number', $value: 2 }, z: { $type: 'color', c: { $value: '#ff0000' } } }), system))
  assert.deepEqual(more.order, ['z.b', 'z.a', 'm', 'a', 'y', 'z.c'])
  assert.deepEqual(keys(writeDtcg(more)), ['z.b', 'z.a', 'z.c', 'm', 'a', 'y'], 'a token joins its group')
  // A system built before order was kept stays in name order
  const named = applyChanges(emptySystem('Named'), [{ kind: 'token', id: 'b', value: { type: 'number', value: 1 } }, { kind: 'token', id: 'a', value: { type: 'number', value: 2 } }] as Change[])
  const after = applyChanges(named, importChanges(importTokens({ c: { $type: 'number', $value: 3 } }), named))
  assert.equal(after.order, undefined)
  assert.deepEqual(keys(writeDtcg(after)), ['a', 'b', 'c'])
})

test('a second resolver modifier is a setting: its contexts kept as written, written back, and its @media in the CSS (D075)', () => {
  const doc = {
    version: '2025.10', sets: { tokens: { sources: [{ size: { $type: 'dimension', small: { $value: { value: 4, unit: 'px' } }, target: { $value: '{size.small}' } } }] } },
    modifiers: {
      mode: { contexts: { Light: [], Dark: [] }, default: 'Light' },
      pointer: { contexts: { fine: [{ size: { target: { $type: 'dimension', $value: '{size.small}', $description: 'Mouse' } } }], coarse: [{ size: { target: { $type: 'dimension', $value: { value: 44, unit: 'px' }, $description: 'Touch' } } }] },
        default: 'fine', $extensions: { 'org.declar.media': { fine: '(pointer: fine)', coarse: '(pointer: coarse)' } } }
    },
    resolutionOrder: [{ $ref: '#/sets/tokens' }, { $ref: '#/modifiers/mode' }, { $ref: '#/modifiers/pointer' }]
  }
  const result = importTokens(doc)
  assert.deepEqual(result.issues, [])
  const system = applyChanges(emptySystem('Pointer'), importChanges(result, emptySystem()))
  assert.deepEqual(system.modes, ['Light', 'Dark'])
  assert.deepEqual(system.settings?.pointer.contexts.coarse, { values: { 'size.target': { $type: 'dimension', $value: { value: 44, unit: 'px' }, $description: 'Touch' } }, media: '(pointer: coarse)' })
  assert.equal(system.tokens['size.target'].value, '{size.small}', 'the default context leaves the token as it is')
  const again = JSON.parse(writeResolver(system))
  assert.deepEqual(again.modifiers.pointer, doc.modifiers.pointer)
  assert.deepEqual(again.resolutionOrder, doc.resolutionOrder)
  assert.match(writeCss(system), /@media \(pointer: coarse\) \{\n  :root \{\n    --size-target: 44px;\n  \}\n\}/)
  // Read again: the same system
  assert.deepEqual(applyChanges(emptySystem('Pointer'), importChanges(importTokens(again), emptySystem())).settings, system.settings)
})
