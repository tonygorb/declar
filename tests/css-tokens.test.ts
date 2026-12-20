import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cssToResolver, readValue, tokenKey } from '../shared/css-tokens.ts'
import { importTokens, validateSystem, emptySystem, writeCss } from '../shared/system.ts'

test('a CSS variable name maps to a token key that writes back to the same variable', () => {
  assert.equal(tokenKey('--gray-0'), 'gray.0')
  assert.equal(tokenKey('--primary-fill-hover'), 'primary.fill-hover')
  assert.equal(tokenKey('--ink'), 'ink')
})

test('reads colors, sizes, motion, type and shadows from CSS values', () => {
  assert.deepEqual(readValue('rgb(0 0 0 / 0.06)'), { type: 'color', value: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.06 } })
  assert.deepEqual(readValue('0'), { type: 'dimension', value: { value: 0, unit: 'px' } })
  assert.deepEqual(readValue('1.6s'), { type: 'duration', value: { value: 1.6, unit: 's' } })
  assert.deepEqual(readValue('cubic-bezier(0, 0, 0.2, 1)'), { type: 'cubicBezier', value: [0, 0, 0.2, 1] })
  assert.equal((readValue('500 15px/22px var(--sans)') as { value: { lineHeight: number } }).value.lineHeight, 1.4667)
  const shadow = readValue('0 0 0 0.5px var(--ring), 0 1px 2px var(--black-a4)') as { type: string; value: { color: string; spread: { value: number } }[] }
  assert.equal(shadow.type, 'shadow')
  assert.equal(shadow.value[0].color, '{ring}')
  assert.equal(shadow.value[0].spread.value, 0.5)
  assert.ok('issue' in readValue('-0.03em'))
})

test('a stylesheet with a dark block becomes Light and Dark modes', () => {
  const css = `:root, [data-theme="light"] { --gray-0: #fff; --gray-9: #111; --page: var(--gray-0); --type-h: 500 20px/24px "Onest", sans-serif; --track-h: -0.02em; }
  [data-theme="dark"] { --page: var(--gray-9); }
  @media (prefers-color-scheme: dark) { :root { --page: var(--gray-9); } }`
  const { resolver, modes, issues } = cssToResolver(css, { letterSpacing: { '--type-h': '--track-h' } })
  assert.deepEqual(issues, [])
  assert.deepEqual(modes, ['Light', 'Dark'])
  const result = importTokens(resolver)
  assert.deepEqual(result.issues, [])
  const system = validateSystem({ ...emptySystem(), modes: result.modes, tokens: result.tokens })
  const out = writeCss(system)
  assert.match(out, /\[data-theme="dark"\] \{\n  --page: var\(--gray-9\);\n\}/)
  assert.match(out, /--type-h-letter-spacing: -0.4px;/)
})

test('a dark media query alone makes Light and Dark modes', () => {
  const { modes, resolver } = cssToResolver(':root { --page: #ffffff; } @media (prefers-color-scheme: dark) { :root { --page: #000000; } }')
  assert.deepEqual(modes, ['Light', 'Dark'])
  assert.deepEqual(importTokens(resolver).issues, [])
})

test('a bare HSL triple another block of the same theme sets readably is not an unread value (shadcn’s older @layer base block)', () => {
  const css = ':root { --background: hsl(0 0% 100%); --odd: 0 0% 50%; }\n.dark { --background: hsl(0 0% 4%); }\n@layer base { :root { --background: 0 0% 100%; } .dark { --background: 0 0% 4%; } }'
  const { issues } = cssToResolver(css)
  assert.deepEqual(issues, ['--odd has a value Declar cannot read as a token: 0 0% 50%.'])
})
