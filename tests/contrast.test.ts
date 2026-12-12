import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contrastPairs, contrastRatio, measure, ratioText, roleOf, toRgba } from '../shared/contrast.ts'
import { hexColor, validateSystem, emptySystem } from '../shared/system.ts'

const rgba = (hex: string) => toRgba(hexColor(hex))!

test('black on white is 21 and a color on itself is 1', () => {
  assert.equal(contrastRatio(rgba('#000000'), rgba('#ffffff')).toFixed(2), '21.00')
  assert.equal(contrastRatio(rgba('#336699'), rgba('#336699')).toFixed(2), '1.00')
})

test('matches the WCAG reference values', () => {
  // #777777 on white is the classic 4.48 that misses AA; #767676 is the lightest gray that passes
  assert.equal(contrastRatio(rgba('#777777'), rgba('#ffffff')).toFixed(2), '4.48')
  assert.equal(contrastRatio(rgba('#767676'), rgba('#ffffff')).toFixed(2), '4.54')
  assert.equal(contrastRatio(rgba('#ffffff'), rgba('#767676')).toFixed(2), '4.54')
})

test('a ratio is shown rounded down, so a near miss never reads as a pass', () => {
  assert.equal(ratioText(4.4999), '4.4')
  assert.equal(ratioText(4.5), '4.5')
  assert.equal(ratioText(21), '21.0')
})

test('levels: text AA at 4.5 and AAA at 7, a ring AA at 3, and AAA projects need 7', () => {
  assert.deepEqual(measure(7, 'text'), { ratio: 7, pass: true, level: 'AAA' })
  assert.equal(measure(4.5, 'text').level, 'AA')
  assert.equal(measure(4.49, 'text').level, 'Fails')
  assert.equal(measure(3, 'ring').level, 'AA')
  assert.equal(measure(2.9, 'ring').level, 'Fails')
  assert.equal(measure(5, 'text', 'AAA').level, 'Fails')
})

test('a translucent foreground is measured as it lies on the surface', () => {
  const half = toRgba({ colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.5 })!
  const solid = rgba('#808080')
  assert.ok(Math.abs(contrastRatio(half, rgba('#ffffff')) - contrastRatio(solid, rgba('#ffffff'))) < 0.05)
})

test('other color spaces convert to sRGB', () => {
  assert.deepEqual(toRgba({ colorSpace: 'hsl', components: [0, 100, 50] })!.map(n => Math.round(n * 255)), [255, 0, 0, 255])
  const white = toRgba({ colorSpace: 'oklch', components: [1, 0, 0] })!
  assert.ok(white.slice(0, 3).every(n => Math.abs(n - 1) < 0.001))
  const p3 = toRgba({ colorSpace: 'display-p3', components: [1, 1, 1] })!
  assert.ok(p3.slice(0, 3).every(n => Math.abs(n - 1) < 0.001))
  assert.equal(toRgba({ colorSpace: 'rec2020', components: [0, 0, 0] }), undefined)
})

test('text, surface and focus-ring roles come from the names', () => {
  const color = { type: 'color' as const, value: hexColor('#000000'), description: '' }
  assert.equal(roleOf('surface.panel', color), 'surface')
  assert.equal(roleOf('ink.muted', color), 'text')
  assert.equal(roleOf('card-foreground', color), undefined)
  assert.equal(roleOf('card.foreground', color), 'text')
  assert.equal(roleOf('action.focus', color), 'ring')
  assert.equal(roleOf('gray.500', color), undefined)
  assert.equal(roleOf('surface.panel', { type: 'dimension', value: { value: 1, unit: 'px' }, description: '' }), undefined)
})

test('pairs are measured in every mode, following aliases and mode values', () => {
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const system = validateSystem({
    ...emptySystem('Test'), modes: ['Light', 'Dark'], contrast: 'AA',
    tokens: {
      'surface.panel': { ...color('#ffffff'), modes: { Dark: hexColor('#111111') } },
      'ink.primary': { ...color('#111111'), modes: { Dark: hexColor('#eeeeee') } },
      'ink.faint': { ...color('#bbbbbb'), modes: { Dark: hexColor('#333333') } },
      'action.primary': color('#304ee2'),
      'action.focus': { type: 'color', value: '{action.primary}', description: '' }
    }
  })
  const pairs = contrastPairs(system)
  assert.deepEqual(pairs.map(p => p.fg + ' on ' + p.bg), ['action.focus on surface.panel', 'ink.primary on surface.panel', 'ink.faint on surface.panel'])
  const [focus, primary, faint] = pairs
  assert.equal(focus.kind, 'ring'); assert.equal(focus.need, 3)
  assert.equal(focus.modes.Light!.level, 'AA')
  assert.equal(focus.modes.Dark!.level, 'Fails')
  assert.equal(primary.modes.Light!.level, 'AAA'); assert.equal(primary.modes.Dark!.level, 'AAA')
  assert.equal(faint.modes.Light!.level, 'Fails'); assert.equal(faint.modes.Dark!.level, 'Fails')
})
