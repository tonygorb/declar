// The before-and-after check for values that got a name (server/value-proof.ts): it lets a true rename through and nothing else
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classesBack, ruleBack, valuesDiffer, type Named, type Rule, type Seen } from '../server/value-proof.ts'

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
