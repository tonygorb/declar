import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { contrast, distance, hexOf, toRgb } from '../shared/color.ts'
import { cssToResolver, readColor } from '../shared/css-tokens.ts'
import { importTokens } from '../shared/system.ts'

test('oklch, oklab and hsl convert to sRGB as CSS Color 4 does', () => {
  assert.equal(hexOf(toRgb({ colorSpace: 'oklch', components: [1, 0, 0] })!), '#FFFFFF')
  assert.equal(hexOf(toRgb({ colorSpace: 'oklch', components: [0.145, 0, 0] })!), '#0A0A0A')
  assert.equal(hexOf(toRgb({ colorSpace: 'oklch', components: [0.577, 0.245, 27.325] })!), '#E7000B')
  assert.equal(hexOf(toRgb({ colorSpace: 'hsl', components: [0, 0, 100] })!), '#FFFFFF')
  assert.equal(hexOf(toRgb({ colorSpace: 'hsl', components: [222.2, 47.4, 11.2] })!), '#0F172A')
})

test('WCAG contrast: black on white is 21, a translucent color is laid over its background', () => {
  const white = toRgb({ colorSpace: 'srgb', components: [1, 1, 1] })!, black = toRgb({ colorSpace: 'srgb', components: [0, 0, 0] })!
  assert.equal(contrast(black, white), 21)
  assert.equal(Number(contrast({ ...black, a: 0.5 }, white).toFixed(2)), 3.98)
  assert.ok(distance(white, white) === 0 && distance(white, black) > 0.9)
})

test('reads CSS color functions as DTCG colors', () => {
  assert.deepEqual(readColor('oklch(1 0 0 / 10%)'), { colorSpace: 'oklch', components: [1, 0, 0], alpha: 0.1 })
  assert.deepEqual(readColor('oklch(62.8% 0.258 29.23deg)'), { colorSpace: 'oklch', components: [0.628, 0.258, 29.23] })
  assert.deepEqual(readColor('hsl(210 40% 96.1%)'), { colorSpace: 'hsl', components: [210, 40, 96.1] })
})

test("shadcn/ui's globals.css: 31 colors and the radius, in Light and Dark", () => {
  const { resolver, modes, issues } = cssToResolver(readFileSync(new URL('./fixtures/shadcn/globals.css', import.meta.url), 'utf8'))
  assert.deepEqual(modes, ['Light', 'Dark'])
  assert.deepEqual(issues, [])
  const result = importTokens(resolver, {}, { modes })
  assert.deepEqual(result.issues, [])
  const tokens = Object.entries(result.tokens)
  assert.equal(tokens.length, 32)
  assert.equal(tokens.filter(([, t]) => t.type === 'color').length, 31)
  assert.deepEqual(result.tokens['border'].modes, { Dark: { colorSpace: 'oklch', components: [1, 0, 0], alpha: 0.1 } })
  // The @theme inline block maps Tailwind names onto these variables; it holds no values of its own.
  assert.ok(!result.tokens['color.background'])
})
