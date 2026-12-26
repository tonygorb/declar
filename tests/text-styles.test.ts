import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { test } from 'node:test'
import { areaOf } from '../shared/check.ts'
import { readFigma } from '../shared/figma.ts'
import { emptySystem, type System } from '../shared/system.ts'
import { fontLabel, fontsOf, joinedLine, styleGroups, textStyles, typeSizes } from '../shared/text-styles.ts'

const px = (value: number) => ({ type: 'dimension', value: { value, unit: 'px' } })
const make = (tokens: Record<string, unknown>, unread?: Record<string, unknown>) => ({ ...emptySystem(), tokens, ...(unread ? { unread } : {}) }) as unknown as System
const rows = (system: System) => textStyles(system).map(s => [s.label, s.size + (s.line === undefined ? '' : ' / ' + s.line), s.weights.join('/')].filter(Boolean).join(' · '))
const library = (name: string) => { const data = JSON.parse(gunzipSync(readFileSync(new URL('../library/' + name + '.json.gz', import.meta.url))).toString()); return (data.system ?? data) as System }

test('a Figma file with h1 to h6 reads as Heading 1 to Heading 6, then body, largest first', () => {
  const read = readFigma([['base.tokens.json', 'base'], ['responsive/desktop.tokens.json', 'responsive'], ['responsive/mobile.tokens.json', 'responsive']]
    .map(([path, collection]) => ({ name: path.split('/').pop()!, text: readFileSync(new URL('fixtures/figma/usds/' + path, import.meta.url), 'utf8'), collection })))
  const system = { ...emptySystem(), modes: read.modes, tokens: read.tokens, unread: read.unread } as System
  const before = JSON.stringify(system), styles = textStyles(system)
  assert.deepEqual(rows(system), ['Heading 1 · 60 / 72', 'Heading 2 · 48 / 56', 'Heading 3 · 40 / 48', 'Heading 4 · 32 / 40', 'Heading 5 · 24 / 28', 'Heading 6 · 20 / 24',
    'Body large · 18 / 28', 'Body medium · 16 / 24', 'Body small · 14 / 20', 'Body extra small · 12 / 18'])
  assert.deepEqual(styleGroups(styles).map(group => group.title + ' ' + group.styles.length), ['Headings 6', 'Text 4'])
  assert.equal(joinedLine(styles), 'Size and line height joined by name')
  assert.deepEqual(fontsOf(system, styles).map(font => font.name), ['geist', 'space mono'])
  assert.equal(JSON.stringify(system), before, 'reading the styles changes nothing in the system')
})

test('Primer’s own text styles, kept as written, read with their own names, caption before code', () => {
  const system = library('primer'), styles = textStyles(system)
  assert.deepEqual(styleGroups(styles).map(group => [group.title, ...group.styles.map(style => style.label)]), [
    ['Headings', 'Display', 'Title large', 'Title medium', 'Title small', 'Subtitle'], ['Text', 'Body large', 'Body medium', 'Body small'], ['Caption and code', 'Caption', 'Code block']])
  assert.equal(joinedLine(styles), '', 'its own styles are not joined by name')
  assert.deepEqual(fontsOf(system, styles).map(font => fontLabel(font.name) + ' ' + font.keys.length), ['Mona Sans VF 3', 'System mono 1'])
})

test('a system with sizes only has no text styles, and lists its sizes by their own names', () => {
  const system = library('tailwind')
  assert.deepEqual(textStyles(system), [])
  const sizes = typeSizes(system)
  assert.deepEqual(sizes.map(size => size.label), ['9xl', '8xl', '7xl', '6xl', '5xl', '4xl', '3xl', '2xl', 'xl', 'lg', 'base', 'sm', 'xs'])
  assert.deepEqual([sizes.at(-1)!.size, sizes.at(-1)!.line], [12, 16])
})

test('several weights of one style are all named, and a weight a level up counts', () => {
  assert.deepEqual(rows(make({ 'Typography.Body.Size-Large': { type: 'number', value: 20 }, 'Typography.Body.Font-Weight-Regular': { type: 'fontWeight', value: 400 }, 'Typography.Body.Font-Weight-Strong': { type: 'fontWeight', value: 600 },
    'Typography.Code.Size-Base': { type: 'number', value: 16 }, 'Typography.Code.Font-Weight': { type: 'fontWeight', value: 400 } })), ['Body large · 20 · 400/600', 'Code base · 16 · 400'])
})

test('nothing is joined by guessing', () => {
  assert.deepEqual(rows(make({ 'p-font-size-300': px(12), 'p-font-line-height-300': px(16), 'p-font-size-400': px(16), 'p-font-line-height-400': px(20) })), [], 'steps with no role in their name')
  assert.deepEqual(rows(make({ 'primitives.font.size.lg': px(16), 'primitives.font.size.sm': px(13), 'primitives.font.weight.bold': { type: 'fontWeight', value: 700 } })), [], 'a shared first word is no role')
  assert.deepEqual(rows(make({ 'button.size.small': px(28), 'button.size.large': px(40), 'button.weight': { type: 'fontWeight', value: 500 } })), [], 'a button’s size is not a text size')
  assert.deepEqual(rows(make({ 'font.size.body': px(16), 'font.size.title': px(28), 'font.weight.title': { type: 'fontWeight', value: 700 } })), ['Title · 28 · 700'], 'a size with no line height or weight stays a size')
})

test('headings numbered by step keep their role', () => {
  assert.deepEqual(rows(make({ 'font-size-heading-1': px(40), 'line-height-heading-1': px(48), 'font-size-heading-2': px(32), 'line-height-heading-2': px(40) })), ['Heading 1 · 40 / 48', 'Heading 2 · 32 / 40'])
})

test('a style whose name doesn’t say its group is placed by its size against the body text, under its own name', () => {
  const style = (size: number, fontWeight = 400) => ({ type: 'typography', value: { fontFamily: ['Inter'], fontSize: { value: size, unit: 'px' }, fontWeight, lineHeight: 1.4, letterSpacing: { value: 0, unit: 'px' } } })
  const groups = (sizes: Record<string, number>) => styleGroups(textStyles(make(Object.fromEntries(Object.entries(sizes).map(([name, size]) => ['type.' + name, style(size)]))))).map(group => [group.title, ...group.styles.map(s => s.label + ' ' + s.size)])
  assert.deepEqual(groups({ body: 13, reading: 15, heading: 15, dialog: 18, title: 24, page: 34, display: 40, label: 12, code: 12 }), [
    ['Headings', 'Display 40', 'Page 34', 'Title 24', 'Dialog 18', 'Heading 15'], ['Text', 'Reading 15', 'Body 13', 'Label 12'], ['Caption and code', 'Code 12']])
  assert.deepEqual(groups({ body: 17, callout: 16, headline: 17, lead: 22, button: 24 }), [['Headings', 'Headline 17'], ['Text', 'Button 24', 'Lead 22', 'Body 17', 'Callout 16']], 'a name that says its group keeps it at any size')
  assert.deepEqual(groups({ page: 34, dialog: 20, row: 14 }), [['Headings', 'Page 34', 'Dialog 20'], ['Text', 'Row 14']], 'no body text: against 16px')
})

test('a part a text style already uses is not a second style', () => {
  const system = make({ 'font.size.body': px(16), 'font.weight.body': { type: 'fontWeight', value: 400 }, 'font.ui': { type: 'fontFamily', value: ['Inter', 'sans-serif'] },
    'text.body': { type: 'typography', value: { fontFamily: '{font.ui}', fontSize: '{font.size.body}', fontWeight: '{font.weight.body}', lineHeight: 1.5, letterSpacing: { value: 0, unit: 'px' } } } })
  assert.deepEqual(rows(system), ['Body · 16 / 24 · 400'])
  assert.equal(joinedLine(textStyles(system)), '')
})

test('a line height or letter spacing written with a hyphen is on the Typography page, as lineHeight is', () => {
  const area = (key: string) => areaOf(key, { type: 'number' })
  for (const key of ['responsive.line-height.heading.h1', 'lineHeightBase300', 'letter-spacing-tight', 'text.lineHeight.tight']) assert.equal(area(key), 'Typography', key)
  assert.equal(area('space.4'), 'Spacing'); assert.equal(area('border.line'), 'Radius and borders')
})

test('a font this computer may not have falls back to its own kind', () => {
  const font = (value: unknown) => fontsOf(make({ 'font.a': { type: 'fontFamily', value } }), []).map(f => [f.name, f.css])[0]
  assert.deepEqual(font('Inter'), ['Inter', '"Inter", system-ui, sans-serif'])
  assert.deepEqual(font('Roboto Mono'), ['Roboto Mono', '"Roboto Mono", ui-monospace, monospace'])
  assert.deepEqual(font(['Noto Serif']), ['Noto Serif', '"Noto Serif", ui-serif, serif'])
  assert.deepEqual(font("'Mona Sans VF', -apple-system, sans-serif"), ['Mona Sans VF', '"Mona Sans VF", -apple-system, sans-serif'])
  assert.deepEqual(font("Suisse Int'l Mono"), ["Suisse Int'l Mono", '"Suisse Int\'l Mono", ui-monospace, monospace'])
})
