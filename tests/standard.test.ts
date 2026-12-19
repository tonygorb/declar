import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readStandard, fontsOf, parts } from '../shared/standard.ts'

const theme = `@theme default {
  --color-gray-900: oklch(21% 0.034 264.665);
  --color-orange-500: oklch(70.5% 0.213 47.604);
  --color-white: #fff;
  --spacing: 0.25rem;
  --breakpoint-lg: 64rem;
  --text-sm: 0.875rem;
  --text-sm--line-height: calc(1.25 / 0.875);
  --font-weight-medium: 500;
  --radius-md: 0.375rem;
  --shadow-xs: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  --default-transition-duration: 150ms;
  --default-transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
}`
const app = `:root { --radius: 0.6rem; --primary: hsl(240 5.9% 10%); }
@theme inline { --color-primary: var(--primary); --radius-md: calc(var(--radius) - 2px); }`
const page = `import { Manrope } from 'next/font/google'
export default () => <div className={\`p-4 text-gray-900 \${on ? 'bg-orange-500/50' : 'hover:bg-white'}\`}>
  <p className="text-sm font-medium lg:p-2 rounded-md shadow-xs bg-primary placeholder:text-gray-900 transition z-50 opacity-50">x</p></div>`

test('the code is read into the parts at exact values; what the app declares is a token', () => {
  const s = readStandard([{ path: 'app/page.tsx', text: page }, { path: 'app/x.ts', text: '"text-orange-500"' }], theme, app, fontsOf([{ path: 'app/layout.tsx', text: page }]))
  assert.deepEqual(s.parts.map(p => p.part), [...parts])
  const color = s.parts[0].groups[0].values
  assert.deepEqual(color.map(v => [v.key, v.uses]), [['gray-900', 2], ['orange-500', 1], ['white', 1]])
  assert.equal(color[0].value, 'oklch(21% 0.034 264.665)')
  assert.deepEqual(color[0].kinds, { text: 2 })
  assert.deepEqual(color[2].kinds, { 'hover fill': 1 })
  const of = (part: string) => s.parts.find(p => p.part === part)!
  assert.equal(of('Typography').family?.name, 'Manrope')
  assert.equal(of('Typography').groups[0].values[0].value, '14/20px')
  assert.deepEqual(of('Spacing').groups[0].values.map(v => [v.key, v.value]), [['2', '8px · 0.5rem'], ['4', '16px · 1rem']])
  // rounded-md reads --radius-md, which the app declares in @theme inline: a token, so not in the code only
  assert.equal(of('Radius and borders').groups.length, 0)
  assert.equal(of('Elevation').groups[0].values[0].key, 'shadow-xs')
  assert.equal(of('Layout').groups[0].values[0].key, 'lg:')
  assert.equal(of('Motion').groups[0].values[0].value, '150ms · cubic-bezier(0.4, 0, 0.2, 1)')
  assert.equal(of('Z-index').groups[0].values[0].key, 'z-50')
  assert.deepEqual(of('Opacity').groups.map(g => g.values.map(v => v.key)), [['opacity-50'], ['/50']])
})

test('rows sort by scale order, never by count', () => {
  const s = readStandard([{ path: 'a.tsx', text: '"p-8 p-8 p-8 p-1 p-0.5"' }], theme, '')
  assert.deepEqual(s.parts.find(p => p.part === 'Spacing')!.groups[0].values.map(v => v.key), ['0.5', '1', '8'])
})

test('no Tailwind installed: nothing is read from classes', () => {
  const s = readStandard([{ path: 'a.tsx', text: '"text-gray-900 p-4"' }], '', '')
  assert.equal(s.tailwind, false)
  assert.equal(s.parts[0].groups.length, 0)
})
