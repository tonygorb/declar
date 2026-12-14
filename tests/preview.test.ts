// Import rows draw their values (coordinator 14 Dec 02:07, as sc-library-replaces): never raw composite text
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { previewOf } from '../shared/preview.ts'
import { emptySystem, hexColor, validateSystem } from '../shared/system.ts'

test('A row reads a text style as weight, size/line and first family, a shadow as a tile, the rest as a number', () => {
  const dim = (value: number, unit = 'px') => ({ value, unit })
  const system = validateSystem({ ...emptySystem('Preview'), tokens: {
    'font.base': { type: 'fontFamily', value: ['Segoe UI', 'system-ui'], description: '' },
    'size.300': { type: 'dimension', value: dim(14), description: '' },
    'body': { type: 'typography', value: { fontFamily: '{font.base}', fontSize: '{size.300}', fontWeight: 400, lineHeight: 1.43, letterSpacing: dim(0) }, description: '' },
    'body.px': { type: 'typography', value: { fontFamily: 'Onest', fontSize: dim(1, 'rem'), fontWeight: 600, lineHeight: 24, letterSpacing: dim(0) }, description: '' },
    'shadow.4': { type: 'shadow', value: { color: hexColor('#00000024'), offsetX: dim(0), offsetY: dim(2), blur: dim(4), spread: dim(0) }, description: '' },
    'border.thin': { type: 'border', value: { color: hexColor('#000000'), width: dim(1), style: 'solid' }, description: '' },
    'ease': { type: 'cubicBezier', value: [0.4, 0, 0.2, 1], description: '' },
    'ink': { type: 'color', value: hexColor('#112233'), description: '' }
  } } as never)
  assert.deepEqual(previewOf(system.tokens, 'body'), { kind: 'type', text: '400 · 14/20 · Segoe UI', family: 'Segoe UI, system-ui', weight: 400 })
  assert.equal(previewOf(system.tokens, 'body.px').text, '600 · 16/24 · Onest')
  assert.equal(previewOf(system.tokens, 'font.base').text, 'Segoe UI')
  const shadow = previewOf(system.tokens, 'shadow.4')
  assert.equal(shadow.kind, 'shadow'); assert.equal(shadow.text, ''); assert.ok(shadow.css)
  assert.equal(previewOf(system.tokens, 'border.thin').text, '1')
  assert.equal(previewOf(system.tokens, 'ease').text, '0.4, 0, 0.2, 1')
  assert.equal(previewOf(system.tokens, 'ink').kind, 'color')
  assert.equal(previewOf(system.tokens, 'size.300').text, '14px')
})
