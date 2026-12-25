import test from 'node:test'
import assert from 'node:assert/strict'
import { hexFrom, hsvOf, pickerHex } from '../src/app/picker-color.ts'
import { emptySystem, hexColor, validateSystem } from '../shared/system.ts'

const system = validateSystem({ ...emptySystem('Picker'), modes: ['Light', 'Dark'], tokens: {
  ink: { type: 'color', description: '', value: { colorSpace: 'oklch', components: [0.21, 0.006, 285.885] }, modes: { Dark: { colorSpace: 'hsl', components: [0, 0, 98] } } },
  text: { type: 'color', description: '', value: '{ink}' },
  wide: { type: 'color', description: '', value: { colorSpace: 'display-p3', components: [1, 0, 0] } },
  flat: { type: 'color', description: '', value: hexColor('#304EE2') } } })
const start = (text: string, mode = 'Light') => pickerHex(system, text, mode)
// What the opacity field and bar do: everything but the opacity stays
const atOpacity = (text: string, a: number) => { const [h, s, v] = hsvOf(start(text)!); return hexFrom(h, s, v, a) }

test('the color picker starts from the color as it is, in every notation Declar reads', () => {
  for (const [text, hex] of [['#18181b', '#18181B'], ['#fff', '#FFFFFF'], ['#304EE280', '#304EE280'], ['rgb(24 24 27)', '#18181B'], ['rgba(24, 24, 27, 0.5)', '#18181B80'],
    ['hsl(240 5.9% 10%)', '#18181B'], ['hsl(240 5.9 10)', '#18181B'], ['hsl(240 5.9% 10% / 0.5)', '#18181B80'], ['oklch(0.21 0.006 285.885)', '#18181B'], ['oklch(0.21 0.006 285.885 / 50%)', '#18181B80'], ['oklab(1 0 0)', '#FFFFFF']])
    assert.equal(start(text)?.toUpperCase(), hex, text)
})
test('a reference starts from the color it points to, in the mode being edited', () => {
  assert.equal(start('{ink}'), '#18181B')
  assert.equal(start('{text}'), '#18181B')
  assert.equal(start('{text}', 'Dark'), '#FAFAFA')
  assert.equal(start('{flat}'), '#304EE2')
})
test('changing only the opacity of an hsl or oklch color keeps the color', () => {
  assert.equal(atOpacity('hsl(240 5.9% 10%)', 0.5), '#18181B80')
  assert.equal(atOpacity('oklch(0.21 0.006 285.885)', 0.5), '#18181B80')
  assert.equal(atOpacity('oklch(0.637 0.237 25.331)', 0.2), '#FB2C3633')
})
test('a color that can’t be converted is never read as black', () => {
  for (const text of ['{wide}', '{gone}', 'color(display-p3 1 0 0)', 'lab(50 20 30)', '#12', '']) assert.equal(start(text), undefined, text)
})
