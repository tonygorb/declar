// D072: an import loses nothing. Source in, Declar's export out, compared value by value in every mode: 0 differences, and every
// token the source has is kept (count in = count kept), its words, $deprecated and $extensions included, and its groups' own.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { applyChanges, emptySystem, importChanges, importTokens, writeResolver } from '../shared/system.ts'

type Flat = Record<string, Record<string, unknown>>
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
// A DTCG tree, flat: each token by path with $type (inherited), $value, $description, $deprecated, $extensions; each group's own words
function flatten(node: Record<string, unknown>, into: Flat = {}, path: string[] = [], type?: unknown): Flat {
  const own = node.$type ?? type
  if ('$value' in node) {
    into[path.join('.')] = Object.fromEntries(Object.entries({ $type: own, $value: node.$value, $description: node.$description, $deprecated: node.$deprecated, $extensions: node.$extensions }).filter(([, v]) => v !== undefined))
    return into
  }
  const group = Object.fromEntries(['$description', '$deprecated', '$extensions'].filter(key => key in node).map(key => [key, node[key]]))
  if (path.length && Object.keys(group).length) into['group:' + path.join('.')] = group
  for (const [key, child] of Object.entries(node)) if (!key.startsWith('$') && isObject(child)) flatten(child, into, [...path, key], own)
  return into
}
// Every mode of a resolver document: the set, then each context's overrides of values
function modes(doc: Record<string, unknown>) {
  const sets = doc.sets as Record<string, { sources: Record<string, unknown>[] }>
  const base: Flat = {}
  for (const set of Object.values(sets)) for (const source of set.sources) flatten(source, base)
  const modifier = Object.values(doc.modifiers as Record<string, { contexts: Record<string, Record<string, unknown>[]> }>)[0]
  return Object.fromEntries(Object.entries(modifier.contexts).map(([mode, sources]) => {
    const values = structuredClone(base)
    for (const source of sources) for (const [key, entry] of Object.entries(flatten(source))) values[key] = { ...values[key], $value: entry.$value }
    return [mode, values]
  }))
}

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
    'space.em': 'Declar can’t read this dimension value yet.',
    'font.body': 'Declar can’t read this typography value yet.',
    'font.style': 'Declar can’t read the fontStyle type yet.',
    orphan: 'It points to base.green.5, which isn’t in the file.',
    chain: 'It points to orphan, which Declar keeps as written.'
  })
  assert.equal(system.tokens['fg.old'].deprecated, 'Use fg.default.')
  assert.equal(system.groups?.base.description, 'Raw palette. Reference only.')
})
