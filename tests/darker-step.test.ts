// card 17 Dec 14:48, "Add a darker step of that color": when no step of a color's own scale passes contrast, the draft
// pass adds the next step of that scale, the same OKLCH hue and chroma at a lightness that passes, and points the failing token
// at it in that mode only. my-system-17's feedback.error and feedback.info sat on one-step scales and stayed failing.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { check, fixDraftContrast } from '../shared/check.ts'
import { toOklch, toRgb, type DtcgColor } from '../shared/color.ts'
import { applyChanges, emptySystem, hexColor, validateSystem, type Change } from '../shared/system.ts'

const my17 = () => validateSystem(JSON.parse(readFileSync(new URL('./fixtures/preview/my-system-17.json', import.meta.url), 'utf8')))
const contrastOf = (system: ReturnType<typeof my17>) => check(system, [], { only: { areas: ['Contrast'] } }).findings.filter(f => f.kind === 'contrast')
const hue = (value: unknown) => toOklch(toRgb(value as DtcgColor)!)

test('a color whose scale has no passing step gets the next step, darker on light surfaces, lighter on dark ones', () => {
  const system = my17()
  assert.deepEqual(contrastOf(system).map(f => f.token).sort(), ['feedback.error', 'feedback.info'])
  const changes = fixDraftContrast(system, [], { every: true })
  const after = applyChanges(system, changes)
  assert.deepEqual(contrastOf(after).map(f => f.token), [], 'no contrast findings after the pass')
  // feedback.error fails in Light only: pink.600, its Dark value unchanged
  assert.equal(after.tokens['feedback.error'].value, '{color.pink.600}')
  assert.equal(after.tokens['feedback.error'].modes?.Dark, '{color.peach.200}')
  // feedback.info fails on Light's subtle surface and on Dark's surfaces: blue.600 in Light, blue.400 in Dark
  assert.equal(after.tokens['feedback.info'].value, '{color.blue.600}')
  assert.equal(after.tokens['feedback.info'].modes?.Dark, '{color.blue.400}')
  for (const [made, from] of [['color.pink.600', 'color.pink.500'], ['color.blue.600', 'color.blue.500'], ['color.blue.400', 'color.blue.500']]) {
    const a = hue(after.tokens[made].value), b = hue(system.tokens[from].value)
    assert.ok(Math.abs(a.h - b.h) < 1, made + ' keeps ' + from + '’s hue: ' + a.h + ' vs ' + b.h)
    assert.ok(a.c <= b.c + 0.002, made + ' keeps or lowers the chroma')
    assert.equal(after.tokens[made].modes, undefined, made + ' is one value')
  }
  assert.ok(hue(after.tokens['color.pink.600'].value).l < hue(system.tokens['color.pink.500'].value).l)
  assert.ok(hue(after.tokens['color.blue.400'].value).l > hue(system.tokens['color.blue.500'].value).l)
})

test('no numbered scale, or no free step: the token stays and Check reports it', () => {
  const color = (id: string, hex: string): Change => ({ kind: 'token', id, value: { type: 'color', value: hexColor(hex), description: '' } })
  const alias = (id: string, to: string): Change => ({ kind: 'token', id, value: { type: 'color', value: '{' + to + '}', description: '' } })
  const base = [color('surface.page', '#ffffff'), color('ink.primary', '#111111')]
  // A named, not numbered, scale
  const named = [...base, color('brand.soft', '#9db4ff'), alias('ink.link', 'brand.soft')]
  assert.deepEqual(fixDraftContrast(emptySystem('Draft'), named), named)
  // Every darker step taken (and failing)
  const full = [...base, ...[500, 600, 700, 800, 900, 950].map(n => color('color.sky.' + n, '#c8ddff')), alias('ink.link', 'color.sky.500')]
  assert.deepEqual(fixDraftContrast(emptySystem('Draft'), full), full)
})
