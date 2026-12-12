import assert from 'node:assert/strict'
import { test } from 'node:test'
import { check, checkAreas, codeValues, areaOf } from '../shared/check.ts'
import { areaOf as appAreaOf } from '../src/app/model.ts'
import { emptySystem } from '../shared/system.ts'

const css = `.menu { border: 1px solid var(--line); box-shadow: 0 10px 32px #12171319; }
.card { border: 1px solid var(--line); box-shadow: 0 1px 2px var(--shadow); transition: background .12s ease, color .12s ease; }
.field { border-bottom: 1px solid #ddd; outline: 2px solid var(--ink); outline-offset: 2px; }
.empty { border: 1px dashed var(--line); }
.spin { animation: spin .9s linear infinite }
@keyframes spin { from { transform: rotate(0) } to { transform: rotate(360deg); box-shadow: 0 0 4px #000 } }
@media (prefers-reduced-motion: reduce) { *, *::before { animation-duration: .001ms !important; transition: none } }
`

test('reads shadows, motion and borders with their selector and line', () => {
  const found = codeValues([{ path: 'src/styles.css', text: css }])
  // a shadow that reads a variable already comes from a token; a shadow inside @keyframes belongs to its animation
  assert.deepEqual(found.shadows.map(s => [s.selector, s.line, s.value]), [['.menu', 1, '0 10px 32px #12171319']])
  assert.deepEqual(found.motion.map(m => [m.kind, m.selector, m.line, m.detail]), [
    ['transition', '.card', 2, '0.12s ease'], ['animation', '.spin', 5, '0.9s linear, repeats'], ['reduced', '*, *::before', 7, '']])
  const borders = Object.fromEntries(found.borders.map(b => [b.id, b]))
  assert.equal(borders['1px solid'].places, 3)
  assert.deepEqual(borders['1px solid'].color, { value: '--line', count: 2 })
  assert.equal(borders['1px solid'].first.line, 1)
  assert.equal(borders['1px dashed'].places, 1)
  assert.equal(borders['2px outline, offset 2px'].places, 1)
  assert.equal(found.borderPlaces, 5)
})

test('areas: shadow is Elevation, durations and easing are Motion, border widths join Radius and borders', () => {
  assert.ok(checkAreas.includes('Radius and borders') && checkAreas.includes('Elevation') && checkAreas.includes('Motion'))
  const shadow = { type: 'shadow' as const, value: '{x}' }
  assert.equal(areaOf('elev.card', shadow), 'Elevation')
  assert.equal(areaOf('dur.fast', { type: 'duration' }), 'Motion')
  assert.equal(areaOf('ease', { type: 'cubicBezier' }), 'Motion')
  assert.equal(areaOf('border.width.default', { type: 'dimension' }), 'Radius and borders')
  assert.equal(areaOf('radius.md', { type: 'dimension' }), 'Radius and borders')
  const token = (type: string) => ({ type, value: '{x}', description: '' }) as never
  assert.equal(appAreaOf('elev.card', token('shadow')), 'elevation')
  assert.equal(appAreaOf('shimmer', token('transition')), 'motion')
  assert.equal(appAreaOf('border.width.focus', token('dimension')), 'radius')
  assert.equal(appAreaOf('radius.md', token('dimension')), 'radius')
  assert.equal(appAreaOf('spacing.3', token('dimension')), 'spacing')
})

test('Check never calls Elevation or Motion clean: it checks neither yet', () => {
  const result = check(emptySystem('x'), [])
  assert.ok(!result.clean.includes('Elevation') && !result.clean.includes('Motion') && !result.clean.includes('Other'))
})
