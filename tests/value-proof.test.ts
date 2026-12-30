// The before-and-after check for values that got a name (server/value-proof.ts): it lets a true rename through and nothing else
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classesBack, ruleBack, valuesDiffer, whereShown, type Look, type Named, type Rule, type Seen , covering, namesOf, namesOn } from '../server/value-proof.ts'

const four: Named[] = [{ from: 'text-[11px]', to: 'text-2xs', variable: '--text-2xs', value: '11px' }]
const three: Named[] = [{ from: 'text-[11px]', to: 'text-2xs' }]
const root = (more = ''): Rule => ({ at: '@layer theme ', text: ':root, :host { ' + more + '--text-sm: 0.875rem; }' })
const rule = (text: string, at = '@layer utilities '): Rule => ({ at, text })
const seen = (cls: string, rules: Rule[], size = '11px'): Seen => ({ classes: ['html ', 'p ' + cls], rules, styles: ['font-size: 16px', 'color: red\nfont-size: ' + size] })
const small = rule('.text-sm { font-size: var(--text-sm); }'), red = rule('.text-red { color: red; }')
const before = seen('text-[11px] text-red', [root(), rule('.text-\\[11px\\] { font-size: 11px; }'), small, red])
const after = (over: Partial<Seen> = {}) => ({ ...seen('text-2xs text-red', [root('--text-2xs: 11px; '), rule('.text-2xs { font-size: var(--text-2xs); }'), small, red]), ...over })

test('a true rename is the same, in Tailwind 4 and 3, and its rule may move', () => {
  assert.equal(valuesDiffer(before, after(), four), undefined)
  assert.equal(valuesDiffer(before, after({ rules: [root('--text-2xs: 11px; '), small, red, rule('.text-2xs { font-size: var(--text-2xs); }')] }), four), undefined)
  assert.equal(valuesDiffer(before, seen('text-2xs text-red', [root(), rule('.text-2xs { font-size: 11px; }'), small, red]), three), undefined)
})
test('classes left as they were beside renamed ones are fine', () => {
  const both = after({ rules: [root('--text-2xs: 11px; '), rule('.text-\\[11px\\] { font-size: 11px; }'), rule('.text-2xs { font-size: var(--text-2xs); }'), small, red] })
  assert.equal(valuesDiffer(before, both, four), undefined)
})
test('variants and marks are read back; names that only look alike are not', () => {
  assert.equal(classesBack('md:text-2xs !text-2xs hover:text-2xs! text-2xs-wide my-text-2xs', four), '!text-[11px] hover:text-[11px]! md:text-[11px] my-text-2xs text-2xs-wide')
  assert.equal(ruleBack('.md\\:text-2xs { font-size: var(--text-2xs); }', four), '.md\\:text-\\[11px\\] { font-size: 11px; }')
  assert.equal(ruleBack('.text-2xs\\! { font-size: 11px !important; }', four), '.text-\\[11px\\]\\! { font-size: 11px !important; }')
  // A variant with a > in it, one that starts with a digit, and both together (TailAdmin's field, 23 Dec)
  const corner = [{ from: 'rounded-[10px]', to: 'rounded-1.25lg', variable: '--radius-1\\.25lg', value: '10px' }]
  const has = String.raw`.has-\[\>\[data-slot\=field\]\]\:`, tail = String.raw`:has(> [data-slot="field"]) { border-radius: 10px; }`
  assert.equal(ruleBack(has + String.raw`rounded-1\.25lg` + tail, corner), has + String.raw`rounded-\[10px\]` + tail)
  assert.equal(ruleBack(String.raw`.\32 xl\:text-2xs { font-size: 11px; }`, four), String.raw`.\32 xl\:text-\[11px\] { font-size: 11px; }`)
  assert.equal(ruleBack(String.raw`.a > .md\:text-2xs { color: red; }`, four), String.raw`.a > .md\:text-\[11px\] { color: red; }`)
  for (const text of ['.text-2xs-wide { color: red; }', '.my-text-2xs { color: red; }', '.text-2xs\\/4 { color: red; }', '.a { x: var(--text-2xs-wide); }']) assert.equal(ruleBack(text, four), text)
})

test('the new variable shows on every element: left out with its exact value, and only then', () => {
  const styles = (value: string) => ['--text-2xs: ' + value + '\nfont-size: 16px', '--text-2xs: ' + value + '\ncolor: red\nfont-size: 11px']
  assert.equal(valuesDiffer(before, after({ styles: styles('11px') }), four), undefined)
  assert.ok(valuesDiffer(before, after({ styles: styles('12px') }), four))
})

const wrong: Record<string, Partial<Seen>> = {
  'a value one pixel off': { rules: [root('--text-2xs: 12px; '), rule('.text-2xs { font-size: var(--text-2xs); }'), small, red] },
  'a line height that came with the name': { rules: [root('--text-2xs: 11px; '), rule('.text-2xs { font-size: var(--text-2xs); line-height: 1; }'), small, red] },
  'a rule that never got written': { rules: [root(), small, red] },
  'a rule that moved into a wider screen': { rules: [root('--text-2xs: 11px; '), rule('.text-2xs { font-size: var(--text-2xs); }', '@layer utilities @media (min-width: 48rem) '), small, red] },
  'another rule that changed': { rules: [root('--text-2xs: 11px; '), rule('.text-2xs { font-size: var(--text-2xs); }'), small, rule('.text-red { color: blue; }')] },
  'other rules that traded places': { rules: [root('--text-2xs: 11px; '), rule('.text-2xs { font-size: var(--text-2xs); }'), red, small] },
  'another variable that changed': { rules: [{ at: '@layer theme ', text: ':root, :host { --text-2xs: 11px; --text-sm: 1rem; }' }, rule('.text-2xs { font-size: var(--text-2xs); }'), small, red] },
  'a rule that came with the name, on nothing this page shows': { rules: [root('--text-2xs: 11px; '), rule('.text-2xs { font-size: var(--text-2xs); }'), small, red, rule('.text-2xs:hover { line-height: 1; }')] },
  'a class that was dropped': { classes: ['html ', 'p text-2xs'] },
  'a class that was added': { classes: ['html ', 'p text-2xs text-red mt-1'] },
  'an element that is gone': { classes: ['html '] },
  'an element that looks different, whatever the rules say': { styles: ['font-size: 16px', 'color: red\nfont-size: 14px'] }
}
for (const [what, over] of Object.entries(wrong)) test('refused: ' + what, () => assert.ok(valuesDiffer(before, after(over), four)))

test('a wrong name on a page that draws nothing is not compared, though nothing differs', () => {
  // The page keeps the class in its markup, draws none of it, and its styles come later: every comparison finds the two alike
  const wrong: Named[] = [{ from: 'text-[11px]', to: 'text-2xs', variable: '--text-2xs', value: '12px' }], blank = (cls: string): Seen => ({ classes: ['html ', 'p ' + cls], rules: [], styles: ['', ''] })
  assert.equal(valuesDiffer(blank('text-[11px]'), blank('text-2xs'), wrong), undefined)
  const look = (over: Partial<Look> = {}): Look => ({ path: '/', mode: 'Light', width: 1440, before: ['html ', 'p text-[11px]'], after: ['html ', 'p text-2xs'], drawn: [], ...over })
  assert.deepEqual(whereShown([look()], wrong), { pages: [], shown: [], painted: [], unseen: ['text-2xs'] })
  // A loader, an error or a sign-in screen: something shows, and none of it is a renamed value
  assert.deepEqual(whereShown([look({ drawn: [0] })], wrong).pages, [])
  assert.deepEqual(whereShown([look({ drawn: [0, 1] }), look({ path: '/login' })], wrong), { pages: ['/'], shown: ['text-2xs'], painted: [], unseen: [] })
})
test('a name shows only where it is new and says something at that look', () => {
  const at = (before: string, after: string, over: Partial<Look> = {}) => whereShown([{ path: '/', mode: 'Light', width: 1440, before: ['p ' + before], after: ['p ' + after], drawn: [0], ...over }], four).shown.length
  assert.equal(at('text-2xs', 'text-2xs'), 0, 'the app had it already')
  assert.equal(at('hover:text-[11px]', 'hover:text-2xs'), 0)
  assert.equal(at('md:text-[11px]', 'md:text-2xs'), 1); assert.equal(at('md:text-[11px]', 'md:text-2xs', { width: 390 }), 0); assert.equal(at('2xl:text-[11px]', '2xl:text-2xs'), 0)
  assert.equal(at('dark:text-[11px]', 'dark:text-2xs'), 0); assert.equal(at('dark:text-[11px]', 'dark:text-2xs', { mode: 'Dark' }), 1)
  assert.equal(at('!text-[11px]', '!text-2xs'), 1); assert.equal(at('text-[11px]!', 'text-2xs!'), 1)
})
test('a color shows where its class is new, whatever its opacity', () => {
  const at = (original: string, after: string) => whereShown([{ path: '/', mode: 'Light', width: 1440, original: ['p ' + original], before: ['p ' + after], after: ['p ' + after], drawn: [0] }], [], ['brand']).painted
  assert.deepEqual(at('bg-[#9BDF26]/50', 'bg-brand/50'), ['brand']); assert.deepEqual(at('bg-brand', 'bg-brand'), []); assert.deepEqual(at('x', 'bg-brand-dark'), [])
})
test('pages are picked so that everything shows at least once, and no more than needed', () => {
  const pages = [{ at: '/', on: [1] }, { at: '/a', on: [1, 2, 3] }, { at: '/b', on: [3, 4] }, { at: '/c', on: [4] }, { at: '/d', on: [] }], at = (shown: number[], room = 9) => covering(pages, p => p.on, shown, room).map(p => p.at)
  assert.deepEqual(at([]), ['/a', '/b']); assert.deepEqual(at([1, 2, 3, 4]), []); assert.deepEqual(at([], 1), ['/a']); assert.deepEqual(at([3]), ['/a', '/b'])
  // Twenty places on twenty pages: all of them, not the first six
  assert.equal(covering(Array.from({ length: 20 }, (_, i) => [i]), p => p, [], 24).length, 20)
})
test('which names a page would show is read from its classes before the change', () => {
  const files = [{ before: '<p className="hover:text-[11px] bg-[#9BDF26]/50 p-4">\n<b className="text-[13px]">', after: '<p className="hover:text-2xs bg-brand/50 p-4">\n<b className="text-[13px]">' }]
  const becomes = namesOf(files, [{ from: 'text-[11px]', to: 'text-2xs' }], ['brand'])
  assert.deepEqual([...becomes], [['text-[11px]', 'text-2xs'], ['bg-[#9BDF26]/50', 'brand']])
  const on = (cls: string, drawn = [0]) => namesOn({ path: '/', mode: 'Light', width: 1440, before: [cls], after: [], drawn }, becomes)
  assert.deepEqual(on('p-4 text-[11px] bg-[#9BDF26]/50'), ['text-2xs', 'brand']); assert.deepEqual(on('hover:text-[11px]'), []); assert.deepEqual(on('text-[11px]', []), [])
})

// Chrome lists the variables first, and ::before stands in front of the first line: a new name's own variable may be that line
test('a new variable is left out on ::before too, and only with its own value', () => {
  const name = [{ from: 'p-[3px]', to: 'p-0.75', variable: '--spacing-0_75', value: '3px' }], page = (style: string): Seen => ({ classes: ['div'], rules: [], styles: [style] })
  const was = page('::before--tw-blur: \ncolor: red')
  assert.equal(valuesDiffer(was, page('::before--spacing-0_75: 3px\n--tw-blur: \ncolor: red'), name), undefined)
  assert.ok(valuesDiffer(was, page('::before--spacing-0_75: 4px\n--tw-blur: \ncolor: red'), name))
  assert.ok(valuesDiffer(was, page('::after--spacing-0_75: 3px\n--tw-blur: \ncolor: red'), name), 'another part of the element')
  assert.ok(valuesDiffer(was, page('::before--spacing-0_75: 3px\n--tw-blur: \ncolor: blue'), name))
})

test('a name below 1 read as a build writes it: .75 is 0.75, and no other number is', () => {
  const name = [{ from: 'p-[3px]', to: 'p-0.75', value: '3px', written: 'calc(var(--spacing) * 0.75)' }], page = (cls: string, padding: string): Seen => ({ classes: [cls], rules: [{ at: '', text: '.' + cls.replace(/[^\w-]/g, '\\$&') + ' { padding: ' + padding + '; }' }], styles: ['padding: 3px'] })
  const was = page('p-[3px]', '3px')
  for (const right of ['calc(var(--spacing) * 0.75)', 'calc(var(--spacing) * .75)']) assert.equal(valuesDiffer(was, page('p-0.75', right), name), undefined)
  for (const wrong of ['.5', '1.75', '10.75', '.755', '75', '-.75', '.0.75']) assert.ok(valuesDiffer(was, page('p-0.75', 'calc(var(--spacing) * ' + wrong + ')'), name), wrong)
  const less = [{ from: '-m-[12px]', to: '-m-3', value: '-12px', written: '-0.75rem' }, { from: 'm-[12px]', to: 'm-3', value: '12px', written: '0.75rem' }]
  assert.equal(ruleBack('.-m-3 { margin: -0.75rem; }', less), '.-m-\\[12px\\] { margin: -12px; }')
  // The app's own variable, defined below 1
  const own = [{ from: 'rounded-[10px]', to: 'rounded-box', variable: '--radius-box', value: '10px', written: '0.625rem' }], root = (size: string): Seen => ({ classes: [''], rules: [], styles: ['--radius-box: ' + size + '\ncolor: red'] }), none: Seen = { classes: [''], rules: [], styles: ['color: red'] }
  assert.equal(valuesDiffer(none, root('.625rem'), own), undefined)
  for (const wrong of ['.6rem', '1.625rem', '.6255rem', '.625em']) assert.ok(valuesDiffer(none, root(wrong), own), wrong)
})

test('a negative margin reads the same however the build writes it', () => {
  const names: Named[] = [{ from: '-ml-[11px]', to: '-ml-2.75', value: 'calc(11px * -1)', written: 'calc(var(--spacing) * -2.75)' }]
  const typed = (css: string) => seen('-ml-[11px]', [rule('.-ml-\\[11px\\] { margin-left: ' + css + '; }')]), named = (css: string) => seen('-ml-2.75', [rule('.-ml-2\\.75 { margin-left: ' + css + '; }')])
  // The dev server writes the first; a finished build writes the second (Vite with Tailwind 4.3.5, 30 Dec)
  for (const css of ['calc(11px * -1)', 'calc(-11px)']) {
    assert.equal(valuesDiffer(typed(css), named('calc(var(--spacing) * -2.75)'), names), undefined)
    for (const wrong of ['calc(var(--spacing) * 2.75)', 'calc(var(--spacing) * -3)', 'calc(12px * -1)', '11px']) assert.ok(valuesDiffer(typed(css), named(wrong), names), css + ' ' + wrong)
  }
  // Two that are both positive, or a minus twice over, are never read as a negative one
  assert.ok(valuesDiffer(typed('calc(-11px * -1)'), named('calc(var(--spacing) * -2.75)'), names))
})

test('the step Tailwind counts by comes with the first name that uses it, and is let through only then and at its own size', () => {
  const names: Named[] = [{ from: 'p-[8px]', to: 'p-2', value: '8px', written: 'calc(var(--spacing) * 2)' }]
  const page = (cls: string, more: string, css: string): Seen => ({ ...seen(cls, [root(more), rule(css)]), styles: [(more ? more.replace(/;\s*$/, '') + '\n' : '') + 'padding: 8px'] })
  const was = (more = '') => page('p-[8px]', more, '.p-\\[8px\\] { padding: 8px; }'), is = (more: string) => page('p-2', more, '.p-2 { padding: calc(var(--spacing) * 2); }')
  for (const own of ['--spacing: .25rem; ', '--spacing: 0.25rem; ', '--spacing: 4px; ']) assert.equal(valuesDiffer(was(), is(own), names), undefined, own)
  assert.ok(valuesDiffer(was(), is('--spacing: 0.3rem; '), names))
  // One the app had already can't change with a name, not even to the same length
  assert.equal(valuesDiffer(was('--spacing: 0.25rem; '), is('--spacing: 0.25rem; '), names), undefined)
  assert.ok(valuesDiffer(was('--spacing: 0.25rem; '), is('--spacing: 4px; '), names))
  // Without a name that counts by it, it is a change like any other
  assert.ok(valuesDiffer(before, after({ rules: [root('--spacing: 0.25rem; --text-2xs: 11px; '), rule('.text-2xs { font-size: var(--text-2xs); }'), small, red] }), four))
})
