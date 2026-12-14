import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tokens } from '../src/app/syntax.ts'

const kinds = (text: string, lang?: string) => tokens(text, lang).map(t => (t.kind ?? '-') + ':' + t.text)

test('JSX takes the design frame’s classes: punctuation, tag, attribute, string, braces, children plain', () => {
  assert.deepEqual(kinds('<Button tone="primary" onClick={ask}>Ask Declar</Button>'), [
    'pu:<', 'tg:Button', '-: ', 'at:tone', 'pu:=', 'st:"primary"', '-: ', 'at:onClick', 'pu:={', '-:ask', 'pu:}>', '-:Ask Declar', 'pu:</', 'tg:Button', 'pu:>'])
})

test('a shell command colors only an agent CLI’s name; npx stays plain', () => {
  assert.deepEqual(kinds('codex mcp add declar -- declar mcp', 'shell'), ['cm:codex', '-: mcp add declar -- declar mcp'])
  assert.deepEqual(kinds('npx declarapp'), ['-:npx declarapp'])
  assert.deepEqual(kinds('claude mcp add declar -- declar mcp'), ['cm:claude', '-: mcp add declar -- declar mcp'])
})

test('keywords, strings and comments in script', () => {
  assert.deepEqual(kinds("const a = 'x' // note"), ['kw:const', '-: a = ', "st:'x'", '-: ', 'pu:// note'])
})

test('every character comes back, in order, for any input', () => {
  for (const text of ['<a b={c{d}}>e</a>', '<x y=', 'é <É ü="ä">', '"unterminated', '{}}{', '']) assert.equal(tokens(text).map(t => t.text).join(''), text)
})
