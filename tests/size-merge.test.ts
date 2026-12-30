// Near-identical sizes made one in the classes themselves (server/size-merge.ts), and the stylesheet rules that did it before refused
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mergeSizes, type SizeMerge } from '../server/size-merge.ts'
import { overridden } from '../server/tools.ts'

const app = (css: string, ...classes: string[]) => [{ path: 'src/index.css', text: '@import "tailwindcss";\n' + css }, { path: 'src/App.tsx', text: 'export default function App() {\n  return <main>\n' + classes.map(c => '    <p className="' + c + '">a</p>').join('\n') + '\n  </main>\n}\n' }]
const classesOf = (files: { path: string; text: string }[]) => [...files[1].text.matchAll(/className="([^"]*)"/g)].map(m => m[1])
const run = (files: ReturnType<typeof app>, ...merge: SizeMerge[]) => { const out = mergeSizes(files, undefined, merge); assert.equal(out.files[0].text, files[0].text, 'the stylesheet stays'); return { classes: classesOf(out.files), merged: out.merged } }

test('a text size becomes another, and takes the name that one has', () => {
  const merge: SizeMerge = { kind: 'text size', value: '14.5px', into: '15px' }
  assert.deepEqual(run(app('', 'text-[14.5px] font-bold', 'md:text-[14.5px]', 'text-[15px]'), merge).classes, ['text-[15px] font-bold', 'md:text-[15px]', 'text-[15px]'])
  assert.deepEqual(run(app('@theme { --text-md: 15px; }', 'text-[14.5px]', 'text-md'), merge).classes, ['text-md', 'text-md'])
  // Tailwind's text-sm sets a line height too, and so does a name of the app's with one beside it
  assert.deepEqual(run(app('', 'text-[13.5px]'), { ...merge, value: '13.5px', into: '14px' }).classes, ['text-[14px]'])
  assert.deepEqual(run(app('@theme { --text-md: 15px; --text-md--line-height: 1.2; }', 'text-[14.5px]'), merge).classes, ['text-[15px]'])
})
test('spacing and corners take the step they fall on, a negative margin too', () => {
  const out = run(app('', 'mt-[13px] -ml-[13px] px-[13px]', 'rounded-[19px] gap-[13px]', 'rounded-t-[19px]'), { kind: 'spacing', value: '13px', into: '12px' }, { kind: 'corner', value: '19px', into: '20px' })
  assert.deepEqual(out.classes, ['mt-3 -ml-3 px-3', 'rounded-[20px] gap-3', 'rounded-t-[20px]'])
  assert.deepEqual(out.merged.map(m => [m.now, m.classes, m.left]), [['3', 4, 0], ['[20px]', 2, 0]])
  assert.deepEqual(run(app('', 'rounded-[15px]'), { kind: 'corner', value: '15px', into: '16px' }).classes, ['rounded-2xl'])
})
test('a size that a cleanup named can still be merged', () => {
  assert.deepEqual(run(app('@theme { --text-md: 15px; --text-3_5xl: 34px; }', 'text-3.5xl', 'text-[33px]'), { kind: 'text size', value: '34px', into: '33px' }).classes, ['text-[33px]', 'text-[33px]'])
  assert.deepEqual(run(app('', 'p-3.25 mt-[13px]', 'p-3'), { kind: 'spacing', value: '13px', into: '12px' }).classes, ['p-3 mt-3', 'p-3'])
})
test('two sizes on one element stay, and are counted', () => {
  const out = run(app('', 'text-[13.5px] text-[20px]', 'text-[13.5px]'), { kind: 'text size', value: '13.5px', into: '13px' })
  assert.deepEqual(out.classes, ['text-[13.5px] text-[20px]', 'text-[13px]'])
  assert.deepEqual([out.merged[0].classes, out.merged[0].left], [1, 1])
})
test('refused with a reason: a size no class types, one that is merged and stays, and no size at all', () => {
  const files = app('', 'text-[13.5px] p-[8px]')
  assert.throws(() => run(files, { kind: 'text size', value: '12.5px', into: '13px' }), /No class here types 12\.5px as a text size\. The text sizes typed in classes: 13\.5px ×1\./)
  assert.throws(() => run(files, { kind: 'text size', value: '13.5px', into: '13px' }, { kind: 'text size', value: '13px', into: '14px' }), /can’t be merged itself/)
  assert.throws(() => run(files, { kind: 'text size', value: 'small', into: '13px' }), /isn’t a size/)
})
test('a rule over a class with a typed value is found, and any other rule is not', () => {
  assert.equal(overridden('}', '}\n.text-\\[13\\.5px\\] {\n  font-size: var(--text-13) !important;\n}'), 'text-[13.5px]')
  assert.equal(overridden('', '.md\\:rounded-\\[19px\\], .card { border-radius: 20px }'), 'md:rounded-[19px]')
  for (const css of ['.card { padding: 8px }', '.w-1\\/2 { width: 50% }', '/* .text-\\[13px\\] */ .a { color: red }', '[data-size="a-[b]"] { color: red }']) assert.equal(overridden('', css), undefined, css)
  // One that is there already can be edited or taken out
  assert.equal(overridden('.text-\\[13\\.5px\\] { font-size: 13px }', '.text-\\[13\\.5px\\] { font-size: 14px }'), undefined)
})
test('the change page shows only the classes that changed in a line of markup', async () => {
  const { cssEditCells } = await import('../src/app/model.ts')
  assert.deepEqual(cssEditCells({ before: '<div className="mt-[11px] rounded-[18px] px-[17px]">', after: '<div className="mt-3 rounded-[20px] px-[17px]">' }), { rule: '', sets: '', now: ['mt-[11px]', 'rounded-[18px]'], after: ['mt-3', 'rounded-[20px]'] })
  assert.equal(cssEditCells({ before: '<p className="a-b">One</p>', after: '<p className="a-b">Two words</p>' }), undefined)
  assert.equal(cssEditCells({ before: 'const a = one', after: 'const a = two' }), undefined)
})
test('a list a component keeps is not a search for a class, and a search for one still is', async () => {
  const { looksFor } = await import('../shared/color-roles.ts')
  const cls = 'bg-[#1ecc6b]'
  for (const line of ["className={`h-8 ${on.includes(id) ? 'justify-end bg-[#1ecc6b]' : 'bg-gray-200'}`}", "<i className={state.open?.includes(item.id) ? 'bg-[#1ecc6b]' : ''} />", "className={ids.indexOf(id) > -1 ? 'bg-[#1ecc6b]' : ''}"])
    assert.equal(looksFor(line, cls), false, line)
  for (const line of ["if (names.includes('bg-[#1ecc6b]')) return", "el.className.includes(on) ? 'bg-[#1ecc6b]' : ''", "['bg-[#1ecc6b]', 'p-2'].includes(name)", "const all = ['bg-[#1ecc6b]']; all.includes(name)", "const c = 'bg-[#1ecc6b]'; list.includes(c)",
    "on.includes(id) && el.classList.add('bg-[#1ecc6b]')", "on.includes(id) || html.indexOf('bg-[#1ecc6b]')", "document.querySelector('.bg-\\\\[\\\\#1ecc6b\\\\]')"])
    assert.equal(looksFor(line, cls), true, line)
})
test('near-identical shadows become one, spaces or underscores, and one the app has a name for takes it', async () => {
  const near = ['shadow-[0_2px_6px_rgb(11_32_22/0.05)]', 'hover:shadow-[0_2px_7px_rgb(11_32_22/0.04)] p-2', 'shadow-[0_8px_20px_rgb(11_32_22/0.12)]']
  const merge: SizeMerge = { kind: 'shadow', value: '0 2px 7px rgb(11 32 22/0.04)', into: '0_2px_6px_rgb(11_32_22/0.05)' }
  assert.deepEqual(run(app('', ...near), merge).classes, [near[0], 'hover:shadow-[0_2px_6px_rgb(11_32_22/0.05)] p-2', near[2]])
  assert.deepEqual(run(app('@theme { --shadow-card: 0 2px 6px rgb(11 32 22/0.05); }', near[1], 'shadow-card'), merge).classes, ['hover:shadow-card p-2', 'shadow-card'])
  // On a component the merge still reaches it: a typed value for a typed value
  const linked = { path: 'src/L.tsx', text: "import { Link } from 'react-router'\nexport const L = () => <Link className=\"shadow-[0_2px_7px_rgb(11_32_22/0.04)] p-2\"><i className=\"shadow-[0_8px_20px_rgb(0_0_0/0.1)]\" /></Link>" }
  const { sizeSwapper } = await import('../server/class-sizes.ts'), { shadowReader } = await import('../server/class-steps.ts')
  const swapped = (to: string) => sizeSwapper([linked], [], shadowReader)(linked, new Map([['0_2px_7px_rgb(11_32_22/0.04)', to]])).swapped.size
  assert.equal(swapped('-[0_2px_6px_rgb(11_32_22/0.05)]'), 1); assert.equal(swapped('-card'), 0)
  assert.throws(() => run(app('', ...near), { ...merge, into: 'soft' }), /isn’t a shadow/)
  // What it becomes is written into the code
  for (const into of ['0_1px`+alert(1)+`', '0_1px_$x', "0_1px'_a", '0_1px"_a', '0_1px_<b>', '0_1px]_a', '0_1px;_a', '0_1px\\_a', '0_1px&&_a']) assert.throws(() => run(app('', ...near), { ...merge, into }), /isn’t a shadow/, into)
})
test('colors in a page\u2019s drawings read the name, and another brand\u2019s logo stays', async () => {
  const { drawingSwap } = await import('../server/class-colors.ts')
  const names = new Map([['#1fcb6b', '--brand'], ['#d8f7e4', '--brand-soft']]), draw = (jsx: string, path = 'src/A.tsx') => drawingSwap({ path, text: 'export const A = () => <p title="#1fcb6b">' + jsx + '</p>' }, names)
  const ring = draw('<svg fill="none"><circle stroke="#D8F7E4" /><circle stroke={"#1fcb6b"} strokeWidth="2" /></svg>')
  assert.match(ring.text, /title="#1fcb6b"><svg fill="none"><circle stroke="var\(--brand-soft\)" \/><circle stroke=\{"var\(--brand\)"\}/)
  assert.deepEqual([...ring.painted], [['#d8f7e4', 1], ['#1fcb6b', 1]])
  for (const jsx of ['<svg><path fill="#1fcb6b" /><path fill="#ea4335" /><path fill="#4285f4" /></svg>', '<Chart fill="#1fcb6b" />', '<svg><Dot fill="#1fcb6b" /></svg>', '<b color="#1fcb6b" />']) assert.equal(draw(jsx).painted.size, 0, jsx)
  assert.equal(draw('<svg fill="#1fcb6b" />', 'emails/a.tsx').painted.size, 0)
})
test('a link that styles itself by its state is read', async () => {
  const { classSwapper } = await import('../server/class-colors.ts')
  const file = { path: 'src/Tab.tsx', text: "import { NavLink } from 'react-router'\nexport const Tab = () => <NavLink to=\"/\" className={({ isActive }) => `flex ${isActive ? 'text-[#0b2016]' : 'text-[#5d7268]'}`}>Home</NavLink>" }
  const out = classSwapper([file])(file, new Map([['[#0b2016]', 'foreground'], ['[#5d7268]', 'quiet']]))
  assert.match(out.text, /'text-foreground' : 'text-quiet'/)
})
