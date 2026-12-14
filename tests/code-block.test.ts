import assert from 'node:assert/strict'
import { test } from 'node:test'
import { langOf, tokens } from '../src/app/syntax.ts'

const kinds = (text: string, lang?: string) => tokens(text, lang).map(t => (t.kind ?? '-') + ':' + t.text)

test('JSX takes the design frame’s classes: punctuation, tag, attribute, string, braces, children plain', () => {
  assert.deepEqual(kinds('<Button tone="primary" onClick={ask}>Ask Declar</Button>'), [
    'pu:<', 'tg:Button', '-: ', 'at:tone', 'pu:=', 'st:"primary"', '-: ', 'at:onClick', 'pu:={', '-:ask', 'pu:}>', '-:Ask Declar', 'pu:</', 'tg:Button', 'pu:>'])
})

test('a shell command colors its first word, whatever it is; a continued line is not a new command', () => {
  assert.deepEqual(kinds('codex mcp add declar -- declar mcp', 'shell'), ['cm:codex', '-: mcp add declar -- declar mcp'])
  assert.deepEqual(kinds('npx declarapp'), ['cm:npx', '-: declarapp'])
  assert.deepEqual(kinds('git init\nnpm i', 'shell'), ['cm:git', '-: init', '-:\n', 'cm:npm', '-: i'])
  assert.deepEqual(kinds('codex mcp add declar \\\n  -- declar mcp', 'shell'), ['cm:codex', '-: mcp add declar \\', '-:\n', '-:  -- declar mcp'])
})

test('keywords, strings and comments in script', () => {
  assert.deepEqual(kinds("const a = 'x' // note"), ['kw:const', '-: a = ', "st:'x'", '-: ', 'pu:// note'])
})

test('every character comes back, in order, for any input', () => {
  for (const text of ['<a b={c{d}}>e</a>', '<x y=', 'é <É ü="ä">', '"unterminated', '{}}{', '']) assert.equal(tokens(text).map(t => t.text).join(''), text)
})

// D105 for diffs (14 Dec 12:33): each diff line is colored for its file's language, as the design's diffs are (tools/screens.py)
const runs = (text: string, lang: string) => tokens(text, lang).filter(t => t.kind).map(t => t.kind + ':' + t.text)
test('a CSS line: the selector a tag, properties attributes, values strings, punctuation', () => {
  assert.equal(langOf('src/styles.css'), 'css')
  assert.deepEqual(runs('.back-card { color: var(--blue-text); padding: 0 12px }', 'css'),
    ['tg:.back-card', 'pu:{', 'at:color', 'pu::', 'st:--blue-text', 'pu:;', 'at:padding', 'pu::', 'st:0', 'st:12px', 'pu:}'])
  assert.deepEqual(runs('  --brand: #e2304e;', 'css'), ['at:--brand', 'pu::', 'st:#e2304e', 'pu:;'])
})
test('a JSON line: keys attributes, strings and numbers strings', () => {
  assert.equal(langOf('.declar/system.json'), 'json')
  assert.deepEqual(runs('"color": { "$value": "#fff", "n": 4 },', 'json'), ['at:"color"', 'at:"$value"', 'st:"#fff"', 'at:"n"', 'st:4'])
})
test('a JSX and an HTML line: tags, attributes, strings, keywords, punctuation', () => {
  assert.equal(langOf('src/Button.tsx'), 'tsx')
  assert.deepEqual(runs('export const B = () => <button className="btn">Go</button>', 'tsx'),
    ['kw:export', 'kw:const', 'pu:<', 'tg:button', 'at:className', 'pu:=', 'st:"btn"', 'pu:>', 'pu:</', 'tg:button', 'pu:>'])
  assert.equal(langOf('about.html'), 'html')
  assert.deepEqual(runs('<link rel="stylesheet" href="app.css">', 'html'), ['pu:<', 'tg:link', 'at:rel', 'pu:=', 'st:"stylesheet"', 'at:href', 'pu:=', 'st:"app.css"', 'pu:>'])
})
