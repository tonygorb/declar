import assert from 'node:assert/strict'
import test from 'node:test'
import { cornerReader, lineReader, nameCorners, nameLines, variablesIn, pixelsOf } from '../server/class-steps.ts'
import { sizeSwapper, typedSizes } from '../server/class-sizes.ts'
import { stepDraft, withSizes } from '../server/size-draft.ts'
import { withEdits } from '../server/tailwind-colors.ts'
import { ruleBack } from '../server/value-proof.ts'

const el = (cls: string, n = 1) => ('<p className="' + cls + '">a</p>').repeat(n)
const page = (text: string, path = 'src/a.tsx') => ({ path, text: 'export const A = () => <div>' + text + '</div>' })
const four = (more = '', theme = '') => ({ path: 'src/app.css', text: '@import "tailwindcss";\n:root {\n  --ink: #000;\n' + more + '}\n@theme inline {\n  --color-ink: var(--ink);\n' + theme + '}\n' })
const three = { path: 'src/app.css', text: '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n' }
const config = (extend = '', theme = '') => ({ path: 'tailwind.config.js', text: 'export default {\n  content: ["./src/**/*.tsx"],\n  theme: {\n' + theme + '    extend: {\n' + extend + '    },\n  },\n}\n' })
const never = () => false
const puts = (found: ReturnType<typeof nameCorners>) => found?.map(n => [n.key, n.name, n.own ?? 'new'])

test('widths: Tailwind’s own name where it writes the same, a number where it has none', () => {
  assert.deepEqual(puts(nameLines(['border 1px', 'border 3px', 'border 1.5px', 'ring 3px', 'ring 1px', 'outline 3px'], [four()], undefined)), [['border 1px', 'border', 'tailwind'], ['border 3px', 'border-3', 'tailwind'], ['border 1.5px', 'border-1.5', 'new'], ['ring 3px', 'ring-3', 'tailwind'], ['ring 1px', 'ring-1', 'tailwind'], ['outline 3px', 'outline-3', 'tailwind']])
  assert.deepEqual(puts(nameLines(['border 1px', 'border 3px', 'border 4px', 'ring 3px', 'ring 1px', 'outline 3px'], [three], config())), [['border 1px', 'border', 'tailwind'], ['border 3px', 'border-3', 'new'], ['border 4px', 'border-4', 'tailwind'], ['ring 3px', 'ring', 'tailwind'], ['ring 1px', 'ring-1', 'tailwind'], ['outline 3px', 'outline-3', 'new']])
})
test('widths: the app’s own names come first, and one it changed isn’t taken for Tailwind’s', () => {
  assert.deepEqual(puts(nameLines(['border 1.5px', 'border 3px'], [four('', '  --border-width-thin: 1.5px;\n  --border-width-3: 5px;\n')], undefined)), [['border 1.5px', 'border-thin', 'app']])
  assert.deepEqual(puts(nameLines(['border 1px'], [four('', '  --default-border-width: 2px;\n')], undefined)), [['border 1px', 'border-1', 'tailwind']])
  assert.deepEqual(puts(nameLines(['ring 3px', 'ring 2px'], [three], config("      ringWidth: { DEFAULT: '2px' },\n"))), [['ring 3px', 'ring-3', 'new'], ['ring 2px', 'ring', 'app']])
  assert.deepEqual(nameLines(['border 1px'], [three], config('', "    borderWidth: { thin: '1px' },\n")), [])
})
test('widths: colors, spacing and the class alone are read for what they are', () => {
  const swap = (cls: string) => sizeSwapper([page(el(cls))], [], lineReader({ border: ['thin'] }))(page(el(cls)), new Map([['border 1.5px', '-1.5'], ['border 1px', ''], ['ring 3px', '-3']])).text.match(/className="([^"]+)"/)![1]
  assert.equal(swap('border-[1.5px] border-red-500 border-spacing-[1.5px]'), 'border-1.5 border-red-500 border-spacing-[1.5px]')
  assert.equal(swap('border-b-[1.5px] border-t'), 'border-b-1.5 border-t')
  assert.equal(swap('focus-visible:ring-[3px] ring-1 md:border-[length:1px]!'), 'focus-visible:ring-3 ring-1 md:border!')
  for (const stays of ['border border-[1.5px]', 'border-2 border-[1.5px]', 'border-thin border-[1.5px]', 'border-[1.5px] [border-width:2px]', 'ring-[#fff]', 'border-[1.5px]/50']) assert.equal(swap(stays), stays)
  assert.deepEqual([...typedSizes([page(el('border-[1.5px] divide-x-[1.5px] ring-[3px]'))], lineReader())], [['border 1.5px', 2], ['ring 3px', 1]])
})
test('corners: between two steps, and the step itself when it is exactly the same', () => {
  assert.deepEqual(puts(nameCorners(['10px', '20px', '5px', '8px', '3px', '1rem', '40px'], [four()], undefined, [16, 16])), [['10px', 'rounded-1.25lg', 'new'], ['20px', 'rounded-2.5xl', 'new'], ['5px', 'rounded-1.25sm', 'new'], ['8px', 'rounded-lg', 'tailwind'], ['3px', 'rounded-1.5xs', 'new'], ['1rem', 'rounded-2xl', 'tailwind']])
  assert.deepEqual(puts(nameCorners(['20px', '5px', '4px', '9999px'], [three], config(), [16, 16])), [['20px', 'rounded-2.5xl', 'new'], ['5px', 'rounded-2.5sm', 'new'], ['4px', 'rounded', 'tailwind'], ['9999px', 'rounded-full', 'tailwind']])
})
test('corners: shadcn’s steps follow --radius, and nothing is named when a step can’t be worked out', () => {
  const steps = '  --radius-sm: calc(var(--radius) - 4px);\n  --radius-md: calc(var(--radius) - 2px);\n  --radius-lg: var(--radius);\n  --radius-xl: calc(var(--radius) + 4px);\n'
  assert.deepEqual(puts(nameCorners(['10px', '12px'], [four('  --radius: 0.625rem;\n', steps)], undefined, [16, 16])), [['10px', 'rounded-lg', 'app'], ['12px', 'rounded-1.2lg', 'new']])
  assert.equal(nameCorners(['12px'], [four('  --radius: 0.625rem;\n', steps), { path: 'b.css', text: '.square { --radius: 0; }' }], undefined, [16, 16]), undefined)
  assert.equal(nameCorners(['12px'], [four()], undefined, [16, 19]), undefined)
  const set = variablesIn([{ path: 'a.css', text: ':root { --a: 1rem; --b: calc(var(--a) * 0.5); }' }])
  assert.equal(pixelsOf('var(--b)', set), 8); assert.equal(pixelsOf('clamp(1px, 2vw, 3px)', set), undefined)
})
test('the draft: what is new goes in the stylesheet and the config, what Tailwind has only changes classes', () => {
  const css = four(), files = [page(el('border-b-[1.5px] ring-[3px] rounded-[10px]', 3) + el('rounded-[13.37px]')), css], draft = withSizes(files, [], { sheet: css.path }, never)!
  const now = (id: string, file: { text: string }) => { const c = draft.changes.find(c => c.id === id); return c?.kind === 'code' ? withEdits(file.text, c.value!.edits)! : '' }
  assert.equal(now('src/a.tsx', files[0]), page(el('border-b-1.5 ring-3 rounded-1.25lg', 3) + el('rounded-[13.37px]')).text)
  assert.match(now(css.path, css), /--color-ink: var\(--ink\);\n {2}--radius-1_25lg: 10px;\n {2}--border-width-1_5: 1\.5px;\n\}/)
  assert.deepEqual(draft.names.map(n => [n.kind, n.name, n.id, n.own]), [['corner', 'rounded-1.25lg', 'radius.1_25lg', undefined], ['line', 'ring-3', undefined, 'tailwind'], ['line', 'border-1.5', 'border.width-1_5', undefined]])
  assert.deepEqual(draft.changes.filter(c => c.kind === 'token').map(c => c.id), ['radius.1_25lg', 'border.width-1_5'])
  assert.equal(draft.leftValues, 1)
  const conf = config(), both = withSizes([page(el('border-[1.5px] ring-[1.5px] rounded-[20px]', 3)), three, conf], [], { sheet: three.path, config: conf.path }, never)!, c = both.changes.find(c => c.id === conf.path)
  const written = c?.kind === 'code' ? withEdits(conf.text, c.value!.edits)! : ''
  for (const line of ["borderRadius: { '2.5xl': 'var(--radius-2_5xl)' }", "borderWidth: { '1.5': 'var(--border-width-1_5)' }", "ringWidth: { '1.5': 'var(--ring-width-1_5)' }"]) assert.ok(written.replace(/\s+/g, ' ').replace(/,? \}/g, ' }').replaceAll('"', "'").includes(line), written)
})
test('the draft: corners stay typed, and say why, where sizes grow; a name in use, or two places, stay typed too', () => {
  const grows = { path: 'src/app.css', text: four().text + 'html { font-size: clamp(16px, 1vw, 19px); }\n' }
  assert.deepEqual(withSizes([page(el('text-[11px] rounded-[10px]', 3)), grows], [], { sheet: grows.path }, never)?.grows, ['corner'])
  const css = four()
  assert.ok('none' in stepDraft('line', [page(el('border-[1.5px]', 2)), css], css, undefined, never)!)
  assert.ok('none' in stepDraft('line', [page(el('border-[1.5px]', 3) + el('border-t-1.5')), css], css, undefined, never)!)
  assert.ok('none' in stepDraft('corner', [page(el('rounded-[10px]', 3)), css], css, undefined, id => id === 'radius.1_25lg')!)
})
test('a rule read back: a step the app had writes its own value, only in its own class', () => {
  const lg = [{ from: 'rounded-[8px]', to: 'rounded-lg', value: '8px', written: '0.5rem' }]
  assert.equal(ruleBack('.rounded-lg { border-radius: 0.5rem; }', lg), '.rounded-\\[8px\\] { border-radius: 8px; }')
  assert.equal(ruleBack('.p-2 { padding: 0.5rem; }', lg), '.p-2 { padding: 0.5rem; }')
  assert.equal(ruleBack(':root { --radius-lg: 0.5rem; --x: 1px; }', [{ ...lg[0], variable: '--radius-lg' }]), ':root { --x: 1px; }')
})
test('a component that takes classes: its ring gets the name only when the app sets no other there', () => {
  const button = page('<Switch.Root className={cn("focus-visible:ring-[3px] border", className)} />', 'src/ui.tsx'), more = (cls: string) => ({ path: 'src/b.tsx', text: 'export const B = () => <Button className="' + cls + '" />' })
  const swap = (other: string) => sizeSwapper([button, more(other)], [], lineReader())(button, new Map([['ring 3px', '-3']])).swapped.size
  assert.equal(swap('ring-1 p-2'), 1); assert.equal(swap('focus-visible:ring-[3px]'), 1); assert.equal(swap('focus-visible:ring-0'), 0)
})
