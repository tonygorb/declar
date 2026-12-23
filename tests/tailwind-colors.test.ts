import assert from 'node:assert/strict'
import test from 'node:test'
import { configColors, configTheme, writeConfig } from '../server/tailwind-colors.ts'

const code = (...classes: string[]) => [{ path: 'src/App.tsx', text: '<div className="' + classes.join(' ') + '" />' }]
const read = (config: string, ...classes: string[]) => Object.fromEntries(configColors(config, code(...classes)).map(color => [color.name, color.value]))
const wrap = (theme: string, head = '') => head + "export default {\n  content: ['./src/**/*.tsx'],\n  theme: {\n" + theme + '\n  },\n}\n'
const write = (config: string, next: Record<string, string>, ...classes: string[]) => {
  const colors = configColors(config, code(...classes))
  return writeConfig(config, Object.entries(next).map(([name, value]) => ({ color: colors.find(color => color.name === name)!, value })))
}

test('A Tailwind 3 app with no colors of its own has the built-in shades its classes use', () => {
  const config = wrap('    extend: {},')
  assert.deepEqual(read(config, 'bg-blue-600', 'hover:text-gray-900/50', 'md:border-t-white', 'text-sm', 'shadow-lg'), { white: '#ffffff', 'gray-900': '#111827', 'blue-600': '#2563eb' })
  assert.match(configTheme(configColors(config, code('bg-blue-600'))), /--color-blue-600: #2563eb;/)
})
test('Colors typed in the config come in by the name their class has', () => {
  assert.deepEqual(read(wrap("    extend: { colors: { brand: { DEFAULT: '#123456', 500: '#abcdef' }, 'soft-ink': 'rgb(1, 2, 3)' } },")), { brand: '#123456', 'brand-500': '#abcdef', 'soft-ink': 'rgb(1, 2, 3)' })
})
test('A config that replaces Tailwind’s colors leaves none of the built-in ones', () => {
  assert.deepEqual(read(wrap("    colors: { ink: '#111111' },"), 'bg-blue-600'), { ink: '#111111' })
})
test('A group given as one of Tailwind’s own keeps its steps under the new name', () => {
  assert.deepEqual(read(wrap('    extend: { colors: { gray: colors.zinc } },', "import colors from 'tailwindcss/colors'\n"), 'bg-gray-900'), { 'gray-900': '#18181b' })
})
test('A color the config works out or brings in is not given a value', () => {
  assert.deepEqual(read(wrap("    extend: { colors: { blue: shades('#123'), brand: 'hsl(var(--brand))', ink: palette.ink } },"), 'bg-blue-600', 'bg-brand', 'text-ink'), {})
  assert.deepEqual(read(wrap('    extend: { colors: palette },'), 'bg-blue-600'), {})
  assert.deepEqual(read(wrap("    extend: { colors: { ...palette } },"), 'bg-blue-600'), {})
  assert.deepEqual(read("module.exports = { presets: [require('./preset')], content: [], theme: {} }", 'bg-blue-600'), {})
  assert.deepEqual(read('export default buildConfig()', 'bg-blue-600'), {})
})
test('A new value is written where the config types the color, and nowhere else', () => {
  const config = wrap("    extend: {\n      // keep me\n      colors: { brand: '#123456', ink: '#123456' },\n    },")
  assert.equal(write(config, { brand: '#7c3aed' }), config.replace("brand: '#123456'", "brand: '#7c3aed'"))
})
test('A new value for a built-in shade is one line under theme.extend.colors', () => {
  const now = write(wrap('    extend: {},'), { 'blue-600': '#7c3aed' }, 'bg-blue-600')!
  assert.match(now, /extend: \{\n\s+colors: \{\n?\s*blue: \{ 600: '#7c3aed' \}/)
  assert.deepEqual(read(now, 'bg-blue-600', 'bg-blue-500'), { 'blue-600': '#7c3aed', 'blue-500': '#3b82f6' })
})
