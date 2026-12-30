import assert from 'node:assert/strict'
import test from 'node:test'
import { cornerReader, lineReader, nameCorners, nameLines, nameSpaces, pixelsOf, shadowNameWrong, shadowReader, spaceReader, variablesIn } from '../server/class-steps.ts'
import { otherReader, sizeSwapper, typedSizes } from '../server/class-sizes.ts'
import { stepDraft, typedAgain, withSizes } from '../server/size-draft.ts'
import { withEdits } from '../server/tailwind-colors.ts'
import { cssValue } from '../shared/system.ts'
import { ruleBack, valuesDiffer } from '../server/value-proof.ts'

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
const typedShadow = 'shadow-[0_8px_24px_rgba(0,0,0,0.3)]', shadow = '0 8px 24px rgba(0,0,0,0.3)', pop = [{ value: shadow, name: 'popover' }]
test('shadows: the agent’s name for what it is for; without one it stays typed, and the app’s own comes first', () => {
  const css = four(), files = [page(el(typedShadow + ' p-2', 3)), css], draft = withSizes(files, [], { sheet: css.path }, never, pop)!
  assert.deepEqual(draft.names.map(n => [n.kind, n.name, n.value, n.id, n.classes]), [['shadow', 'shadow-popover', shadow, 'shadow.popover', 3]])
  const now = (id: string, text: string) => { const c = draft.changes.find(c => c.kind === 'code' && c.id === id); return c?.kind === 'code' ? withEdits(text, c.value!.edits)! : '' }
  assert.equal(now('src/a.tsx', files[0].text), page(el('shadow-popover p-2', 3)).text)
  assert.ok(now(css.path, css.text).includes('  --shadow-popover: ' + shadow + ';\n}'))
  const token = draft.changes.find(c => c.kind === 'token')!
  assert.ok(token.kind === 'token' && token.value); assert.equal(cssValue(token.value as never), shadow)
  assert.equal(withSizes(files, [], { sheet: css.path }, never), undefined)
  const own = four('', '  --shadow-panel: ' + shadow + ';\n'), kept = withSizes([files[0], own], [], { sheet: own.path }, never, pop)!
  assert.deepEqual(kept.names.map(n => [n.name, n.own]), [['shadow-panel', 'app']])
})
test('shadows: beside another shadow or a shadow’s color, or where tailwind-merge could drop it, they stay typed', () => {
  const swap = (text: string, ...more: { path: string; text: string }[]) => { const source = page(text, 'src/ui.tsx'); return sizeSwapper([source, ...more], [], shadowReader)(source, new Map([['0_8px_24px_rgba(0,0,0,0.3)', '-popover']])).swapped.size }
  assert.equal(swap(el(typedShadow)), 1); assert.equal(swap(el(typedShadow + ' hover:shadow-lg drop-shadow-md')), 1)
  for (const other of ['shadow-red-500', 'shadow-lg', 'shadow', '[box-shadow:none]']) assert.equal(swap(el(typedShadow + ' ' + other)), 0, other)
  const merges = { path: 'src/utils.ts', text: 'import { clsx } from "clsx"\nimport { twMerge } from "tailwind-merge"\nexport function cn(...inputs) { return twMerge(clsx(inputs)) }\n' }, card = '<div className={cn("' + typedShadow + '", className)} />'
  assert.equal(swap(card, merges), 1, 'nothing else sets a shadow')
  assert.equal(swap(card, merges, { path: 'src/b.tsx', text: 'export const B = () => <Card className="shadow-lg" />' }), 0)
})
test('shadows: what a name can’t be, and what isn’t read as a shadow', () => {
  const wrong = (name: string) => !!shadowNameWrong(name, [four('', '  --color-card: red;\n')], undefined, word => word === 'accent')
  for (const name of ['lg', 'Popover', 'red', 'card', 'accent', 'none', 'a_b', 'large']) assert.ok(wrong(name), name)
  for (const name of ['popover', 'dialog', 'floating-bar']) assert.ok(!wrong(name), name)
  for (const cls of ['shadow-[#fff]', 'shadow-[var(--x)]', 'shadow-[0_1px_2px_var(--x)]', 'shadow-lg', 'shadow-[color:red]']) assert.equal(shadowReader.read(cls, new Set())?.value, undefined, cls)
  assert.equal(shadowReader.read('drop-shadow-[0_1px_2px_#000]', new Set()), undefined)
})
test('a named shadow read back: Tailwind 3’s second line isn’t a difference, another shadow is', () => {
  const two = 'inset 0 1px 0 #fff, 0 4px 30px rgb(0 0 0 / 0.1)', key = 'inset_0_1px_0_#fff,_0_4px_30px_rgb(0_0_0_/_0.1)', names = [{ from: 'shadow-[' + key + ']', to: 'shadow-card', value: two, variable: '--shadow-card' }]
  const box = '--tw-ring-shadow: 0 0 #0000; box-shadow: var(--tw-shadow)', cls = (c: string) => '.' + c.replace(/[^\w-]/g, '\\$&')
  const before = { classes: ['p ' + names[0].from], rules: [{ at: '', text: cls(names[0].from) + ' { --tw-shadow: inset 0 1px 0 #fff,0 4px 30px rgb(0 0 0 / 0.1); --tw-shadow-colored: inset 0 1px 0 var(--tw-shadow-color), 0 4px 30px var(--tw-shadow-color); ' + box + ' }' }], styles: ['--tw-shadow: ' + two.replace(', ', ',') + '\nbox-shadow: a'] }
  const after = (value: string, shows = 'a') => ({ classes: ['p shadow-card'], rules: [{ at: '', text: ':root { --shadow-card: ' + value + '; }' }, { at: '', text: '.shadow-card { --tw-shadow: var(--shadow-card); --tw-shadow-colored: var(--shadow-card); ' + box + ' }' }], styles: ['--shadow-card: ' + value + '\n--tw-shadow: ' + value + '\n--tw-shadow-colored: ' + value + '\nbox-shadow: ' + shows] })
  assert.equal(valuesDiffer(before, after(two), names), undefined)
  assert.ok(valuesDiffer(before, after(two.replace('30px', '31px')), names)); assert.ok(valuesDiffer(before, after(two, 'b'), names))
})
test('spacing: Tailwind counts four pixels to one; Tailwind 3 gets what it hasn’t', () => {
  const names = (files: { path: string; text: string }[], conf?: { path: string; text: string }) => puts(nameSpaces('space', ['7px', '8px', '9px', '1px', '5.3px', '0px', '0.5rem'], files, conf, [16, 16]))
  assert.deepEqual(names([four()]), [['7px', '1.75', 'tailwind'], ['8px', '2', 'tailwind'], ['9px', '2.25', 'tailwind'], ['1px', 'px', 'tailwind']])
  assert.deepEqual(names([three], config()), [['7px', '1.75', 'new'], ['8px', '2', 'tailwind'], ['9px', '2.25', 'new'], ['1px', 'px', 'tailwind']])
  assert.equal(names([four('', '  --spacing: 0.2rem;\n')]), undefined); assert.equal(nameSpaces('space', ['7px'], [four()], undefined, [16, 19]), undefined)
  assert.deepEqual(names([four('', '  --spacing-gutter: 7px;\n')])![0], ['7px', 'gutter', 'app'])
  assert.deepEqual(puts(nameSpaces('leading', ['22px', '24px'], [three], config(), [16, 16])), [['22px', 'leading-5.5', 'new'], ['24px', 'leading-6', 'tailwind']])
})
test('spacing: the classes that take it, and the change it makes', () => {
  const swap = (cls: string, below = false) => sizeSwapper([page(el(cls))], [], spaceReader('space', below))(page(el(cls)), new Map([['7px', '-1.75']])).text.match(/className="([^"]+)"/)![1]
  assert.equal(swap('px-[7px] -mt-[7px] md:gap-[7px] w-[7px] top-[7px] py-2'), 'px-1.75 -mt-1.75 md:gap-1.75 w-[7px] top-[7px] py-2')
  assert.equal(swap('px-[7px] -mt-[7px]', true), 'px-1.75 -mt-[7px]')
  for (const stays of ['p-[7px] p-2', 'mt-[-7px]', 'p-[7%]', 'p-[7px] [padding:2px]']) assert.equal(swap(stays), stays)
  const conf = config(), draft = withSizes([page(el('p-[7px] leading-[24px] gap-[8px]', 3)), three, conf], [], { sheet: three.path, config: conf.path }, never)!
  assert.deepEqual(draft.names.map(n => [n.kind, n.name, n.id, n.own]), [['leading', 'leading-6', undefined, 'tailwind'], ['space', '2', undefined, 'tailwind'], ['space', '1.75', 'spacing.1_75', undefined]])
  assert.ok(draft.named.some(n => n.from === '-mt-[8px]' && n.to === '-mt-2') && !draft.named.some(n => n.from === '-mt-[7px]'))
  const c = draft.changes.find(c => c.id === conf.path); assert.ok(c?.kind === 'code' && /spacing: \{\s*["']1\.75["']: ["']var\(--spacing-1_75\)["']/.test(withEdits(conf.text, c.value!.edits)!))
  const used = page(el('p-[7px]', 3) + el('w-1.75')), none = withSizes([used, three, conf], [], { sheet: three.path, config: conf.path }, never)
  assert.equal(none, undefined, 'w-1.75 would start to work')
})
test('spacing read back, a negative one too, as Tailwind 4 writes them', () => {
  const css = four(), { named } = withSizes([page(el('-mt-[7px] p-[7px]', 3)), css], [], { sheet: css.path }, never)!
  assert.equal(ruleBack('.-mt-1\\.75 { margin-top: calc(var(--spacing) * -1.75); }', named), '.-mt-\\[7px\\] { margin-top: calc(-7px); }')
  assert.equal(ruleBack('.p-1\\.75 { padding: calc(var(--spacing) * 1.75); }', named), '.p-\\[7px\\] { padding: 7px; }')
})
test('a line height read back: Tailwind 4 keeps it in a variable too, written with --spacing', () => {
  const names = [{ from: 'leading-[24px]', to: 'leading-6', value: '24px', written: 'calc(var(--spacing) * 6)' }], seen = (cls: string, rule: string, style: string) => ({ classes: ['p ' + cls], rules: [{ at: '', text: '.' + cls.replace(/[^\w-]/g, '\\$&') + ' { --tw-leading: ' + rule + '; line-height: ' + rule + '; }' }], styles: ['--tw-leading: ' + style + '\nline-height: 24px'] })
  const before = seen('leading-[24px]', '24px', '24px')
  assert.equal(valuesDiffer(before, seen('leading-6', names[0].written, 'calc(0.25rem * 6)'), names), undefined)
  assert.ok(valuesDiffer(before, seen('leading-6', names[0].written, 'calc(0.25rem * 7)'), names))
  // A build writes .25rem (TailAdmin, 23 Dec)
  assert.equal(valuesDiffer(before, seen('leading-6', names[0].written, 'calc(.25rem * 6)'), names), undefined)
  assert.ok(valuesDiffer(before, seen('leading-6', names[0].written, 'calc(.25rem * 7)'), names))
})
test('an edited cleanup typed out again: the edit stays, the names go back to what they stand for now', () => {
  const css = four(), files = [page(el('hover:text-[11px] border-b-[1px] border bg-[#fff]', 3)), css, { path: 'src/b.tsx', text: el('text-sm') }], draft = withSizes(files, [], { sheet: css.path }, never)!
  const edits = new Map(draft.changes.flatMap(c => c.kind === 'code' && c.value ? [[c.id, c.value.edits] as const] : [])), page1 = edits.get('src/a.tsx')!
  const edited = new Map(edits).set('src/a.tsx', page1.map(e => ({ ...e, after: e.after.replaceAll('bg-[#fff]', 'bg-[#eee]') })))
  const again = typedAgain(files, edited, draft.named, id => id === 'text.2xs' ? '12px' : undefined)
  assert.ok(typeof again === 'object')
  const a = again.files.find(f => f.path === 'src/a.tsx')!
  assert.equal(a.before, page(el('hover:text-[12px] border-b-[1px] border bg-[#eee]', 3)).text)
  assert.equal(a.after, page(el('hover:text-2xs border-b border bg-[#eee]', 3)).text)
  assert.ok(again.named.some(n => n.from === 'text-[12px]' && n.to === 'text-2xs' && n.value === '12px'))
  assert.equal(typedAgain(files, new Map(edits).set('src/a.tsx', page1.map(e => ({ ...e, after: e.after.replace('hover:text-2xs', 'mt-2 hover:text-2xs') }))), draft.named, () => undefined), 'more')
  assert.equal(typedAgain([], edited, draft.named, () => undefined), undefined)
})
test('what gets no name is counted: letter spacing, fonts, widths and positions, each value once', () => {
  const left = typedSizes([page(el('tracking-[0.5px] w-[200px] h-[200px] -top-[2px] font-[450] font-[var(--x)] w-[calc(100%-2rem)] h-[60vh] w-[50%] p-[7px]', 2))], otherReader)
  assert.deepEqual([...left.keys()].sort(), ['font 450', 'size 200px', 'size 2px', 'tracking 0.5px'])
})
