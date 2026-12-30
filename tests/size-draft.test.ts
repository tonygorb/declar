// The change that names an app's typed text sizes: its stylesheet, its Tailwind 3 config and its classes (server/size-draft.ts)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Source } from '../shared/color-roles.ts'
import type { Change } from '../shared/system.ts'
import { rootSizes, sizeDraft, withSizes } from '../server/size-draft.ts'
import { addFontSizes, lineEdits, withEdits } from '../server/tailwind-colors.ts'

const el = (cls: string, n = 1) => ('<p className="' + cls + '" />').repeat(n)
const page = (inner: string): Source => ({ path: 'src/a.tsx', text: '<div>' + inner + '</div>' })
const sheet4 = (text = '@import "tailwindcss";\n\n@theme inline {\n  --color-ink: var(--ink);\n}\n'): Source => ({ path: 'src/app.css', text })
const sheet3 = (): Source => ({ path: 'src/index.css', text: '@tailwind base;\n@tailwind utilities;\n\n@layer base {\n  :root {\n    --ink: 0 0% 0%;\n  }\n}\n' })
const config = (theme = "extend: { colors: { ink: 'hsl(var(--ink))' } }"): Source => ({ path: 'tailwind.config.ts', text: "import type { Config } from 'tailwindcss'\n\nexport default {\n  content: ['./src/**/*.tsx'],\n  theme: { " + theme + ' },\n} satisfies Config\n' })
const never = () => false
/** An app that uses one of Tailwind's words, so its new sizes get words too */
const word: Source = { path: 'src/word.tsx', text: el('text-sm') }
const after = (draft: { changes: Change[] } | undefined, file: Source) => { const c = draft!.changes.find(c => c.kind === 'code' && c.id === file.path); return c?.kind === 'code' ? withEdits(file.text, c.value!.edits)! : file.text }

test('Tailwind 4: the size goes in the @theme block there is, as a token, and its classes read it', () => {
  const css = sheet4(), tsx = page(el('text-[11px]', 3) + el('text-[10px]')), draft = sizeDraft([word, tsx, css], css, undefined, never)!
  assert.deepEqual(draft.sizes, [{ id: 'text.2xs', name: 'text-2xs', value: '11px', classes: 3 }])
  assert.equal(after(draft, css), css.text.replace('--ink);\n}', '--ink);\n  --text-2xs: 11px;\n}'))
  assert.equal(after(draft, tsx), '<div>' + el('text-2xs', 3) + el('text-[10px]') + '</div>')
  assert.equal(draft.left, 1)
  assert.deepEqual(draft.changes[0], { kind: 'token', id: 'text.2xs', value: { type: 'dimension', value: { value: 11, unit: 'px' }, description: 'The text size 11px, typed out in classes until now.' } })
})
test('Tailwind 4 with no @theme gets one, and a dot in a name is an underscore in its variable', () => {
  const css = sheet4('@import "tailwindcss";\n'), draft = sizeDraft([word, page(el('text-[22px]', 3)), css], css, undefined, never)!
  assert.equal(after(draft, css), '@import "tailwindcss";\n\n@theme {\n  --text-1_5xl: 22px;\n}\n')
  assert.deepEqual(draft.named, [{ from: 'text-[22px]', to: 'text-1.5xl', variable: '--text-1_5xl', value: '22px' }])
})
test('Tailwind 3: the name goes in the config, its value in the stylesheet', () => {
  const css = sheet3(), conf = config(), draft = sizeDraft([word, page(el('text-[11px]', 3) + el('text-[10px]', 4)), css], css, conf, never)!
  assert.equal(after(draft, css), css.text.replace('0 0% 0%;\n', '0 0% 0%;\n    --text-3xs: 10px;\n    --text-2xs: 11px;\n'))
  assert.equal(after(draft, conf), conf.text.replace("'hsl(var(--ink))' } }", "'hsl(var(--ink))' }, fontSize: { '3xs': 'var(--text-3xs)', '2xs': 'var(--text-2xs)' } }"))
})
test('Tailwind 3: sizes the config adds are kept, and a config that hides them is refused', () => {
  const own = config("extend: { fontSize: { tiny: '9px' } }")
  assert.match(withEdits(own.text, addFontSizes(own, ['1.5xl']))!, /fontSize: \{ tiny: '9px', '1\.5xl': 'var\(--text-1_5xl\)' \}/)
  assert.match(withEdits(config('').text, addFontSizes(config(''), ['2xs']))!, /fontSize/)
  for (const theme of ["fontSize: { sm: '13px' }", 'extend: { fontSize: sizes }', 'extend: { fontSize: { ...sizes } }']) assert.throws(() => addFontSizes(config(theme), ['2xs']), /Nothing was changed/)
})
test('a name something answers to already is never taken', () => {
  const css = sheet4(), three = page(el('text-[11px]', 3))
  assert.equal(sizeDraft([word, three, css], css, undefined, id => id === 'text.2xs'), undefined)
  assert.equal(sizeDraft([word, page(el('text-[11px]', 3) + el('text-2xs')), css], css, undefined, never), undefined)
  assert.equal(sizeDraft([word, three, css, { path: 'b.css', text: '.a { font-size: var(--text-2xs) }' }], css, undefined, never), undefined)
})
test('left as typed: under three places, code that looks for the class, a cleared scale', () => {
  const css = sheet4()
  assert.equal(sizeDraft([page(el('text-[11px]', 2)), css], css, undefined, never), undefined)
  assert.equal(sizeDraft([page(el('text-[11px]', 3)), css, { path: 'b.ts', text: "document.querySelector('.text-\\\\[11px\\\\]')" }], css, undefined, never), undefined)
  assert.equal(sizeDraft([page(el('text-[11px]', 3)), css, { path: 'b.ts', text: "$('[class*=\"text-[11px]\"]')" }], css, undefined, never), undefined)
  assert.equal(sizeDraft([page(el('text-[11px]', 3)), css, { path: 'b.ts', text: "const all = '[class*=\"text-[\"]' // text-[11px]" }], css, undefined, never), undefined)
  assert.equal(sizeDraft([page(el("text-[11px] [&_svg:not([class*='size-'])]:size-4", 3)), css], css, undefined, never)?.sizes[0].classes, 3)
  // Markup written as a string only uses the class
  assert.equal(sizeDraft([page(el('text-[11px]', 3)), css, { path: 'b.ts', text: 'const tip = `<b class="text-[11px] font-medium">`' }], css, undefined, never)?.sizes[0].classes, 3)
  const cleared = sheet4('@import "tailwindcss";\n@theme { --text-*: initial; --text-s: 1rem; }\n')
  assert.equal(sizeDraft([page(el('text-[11px]', 3)), cleared], cleared, undefined, never), undefined)
})
test('the root size is read from the app, and one that can’t be read stops the names', () => {
  const css = (text: string) => [{ path: 'a.css', text }]
  assert.deepEqual(rootSizes(css('body { font-size: 14px }')), [16, 16])
  assert.deepEqual(rootSizes(css('html { font-size: clamp(16px, calc(16px + (100vw - 1440px) * 3 / 1120), 19px); }')), [16, 19])
  assert.deepEqual(rootSizes(css('html { color: red; font-size: 62.5% }')), [10, 16])
  assert.deepEqual(rootSizes(css('@media (min-width: 100px) { :root { font-size: 18px } }')), [16, 18])
  assert.equal(rootSizes(css('html { font-size: calc(1vw + 10px) }')), undefined)
  assert.equal(rootSizes([{ path: 'a.ts', text: 'document.documentElement.style.fontSize = x' }]), undefined)
})
test('sizes join the colors in one change, on lines that hold both', () => {
  const css = sheet4(), tsx = page(el('text-[11px] text-[#9BDF26]', 3)), other = { path: 'src/b.tsx', text: el('bg-[#9BDF26]') }
  const color = (f: Source, now: string): Change => ({ kind: 'code', id: f.path, value: { edits: lineEdits(f.text, now) } })
  const cssNow = css.text.replace('--ink);\n', '--ink);\n  --color-lime: var(--lime);\n')
  const colors: Change[] = [{ kind: 'token', id: 'lime', value: { type: 'color', value: '#9BDF26' } } as unknown as Change, color(css, cssNow), color(tsx, tsx.text.replaceAll('text-[#9BDF26]', 'text-lime')), color(other, other.text.replace('[#9BDF26]', 'lime'))]
  const draft = withSizes([word, tsx, css, other], colors, { sheet: css.path }, never)!
  assert.deepEqual(draft.changes.map(c => c.id), ['lime', 'text.2xs', 'src/app.css', 'src/a.tsx', 'src/b.tsx'])
  assert.equal(after(draft, tsx), '<div>' + el('text-2xs text-lime', 3) + '</div>')
  assert.equal(after(draft, css), cssNow.replace('--lime);\n', '--lime);\n  --text-2xs: 11px;\n'))
  assert.equal(after(draft, other), el('bg-lime'))
  // A color already called what the size would be: the size stays typed
  assert.equal(withSizes([word, tsx, css], [{ kind: 'token', id: 'text.2xs', value: null } as unknown as Change], { sheet: css.path }, never), undefined)
  assert.throws(() => withSizes([word, { ...tsx, text: 'x' }, css], [colors[2]], { sheet: css.path }, never), /changed since/)
})

test('an app that types every text size gets numbers for all of them, and one that uses a word keeps to words', () => {
  const sheet = (css = '') => ({ path: 'src/index.css', text: '@import "tailwindcss";\n' + css }), three = (...sizes: string[]) => sizes.flatMap(size => [size, size, size])
  const page = (classes: string[], more = '') => ({ path: 'src/App.tsx', text: more + 'export default function App() {\n  return <main>\n' + classes.map(c => '    <p className="' + c + ' font-bold">a</p>').join('\n') + '\n  </main>\n}\n' })
  const names = (css: string, classes: string[], more = '') => { const s = sheet(css), files = [s, page(classes, more)]; return Object.fromEntries((sizeDraft(files, s, undefined, () => false)?.sizes ?? []).map(size => [size.value, size.name])) }
  const typed = three('text-[13px]', 'text-[14px]', 'text-[15px]', 'text-[12.5px]')
  assert.deepEqual(names('', typed), { '13px': 'text-13', '14px': 'text-14', '15px': 'text-15', '12.5px': 'text-12.5' })
  // The next cleanup goes on in the same style
  assert.deepEqual(names('@theme { --text-13: 13px; }', [...three('text-[17px]'), 'text-13']), { '17px': 'text-17' })
  // Words where the app uses one, has one of its own, or has a helper that drops a number beside a color
  for (const [css, classes, more] of [['', [...typed, 'text-sm'], ''], ['@theme { --text-3xs: 10px; }', typed, ''], ['', typed, 'import { twMerge } from "tailwind-merge"\n']] as const) assert.deepEqual(names(css, [...classes], more), { '15px': 'text-md' })
})
