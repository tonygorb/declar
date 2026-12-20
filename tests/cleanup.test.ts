import { test } from 'node:test'
import assert from 'node:assert/strict'
import { colorRolesDraft } from '../shared/color-roles.ts'

// D124 (sc-clean-change): one change that names what is typed out, names the pixel text sizes, and merges copies onto the
// app's own component, with every value exact
const sheet = { path: 'src/app/globals.css', text: ':root {\n  --background: #fff;\n}\n.dark {\n  --background: #000;\n}\n@theme inline {\n  --color-background: var(--background);\n}\n' }
const share = { path: 'src/app/share.tsx', text: [
  'export function Share() {',
  '  return <div>',
  '    <button className="rounded-full px-3 text-[11px] bg-[#9BDF26]">Made with</button>',
  '    <Logo color="#9bdf26" />',
  '    <p className="text-[11px] md:text-[11px]">a</p>',
  '  </div>',
  '}'].join('\n') }
const mail = { path: 'src/emails/welcome.tsx', text: 'export const Mail = () => <td style={{ color: "#9BDF26" }} />' }
const button = { path: 'src/components/ui/button.tsx', text: 'const variants = {\n  ghost: "hover:bg-accent",\n}' }
const files = [sheet, share, mail, button]

test('typed-out colors and pixel sizes get names and one home; copies become the component; the email keeps its hex', () => {
  const { draft, origin } = colorRolesDraft({
    names: [], questions: [{ value: 'text-[8px] and text-[11px]', text: 'one small size, or two?', sizes: ['text-[11px]'] }],
    typed: [{ value: '#9BDF26', name: 'brand', uses: 'logo and pill', keep: ['src/emails/welcome.tsx'] }],
    sizes: [{ value: 'text-[11px]', name: 'caption' }],
    copies: [{ title: 'Made with pill', where: '1 copy', into: 'Button, new variant pill', edits: [{ path: 'src/app/share.tsx', line: 3, before: share.text.split('\n')[2], after: '    <Button variant="pill" className="text-[11px]">Made with</Button>' }] }],
    component: [{ path: 'src/components/ui/button.tsx', what: 'one new variant, pill', unit: '+1 variant', edits: [{ line: 2, before: '  ghost: "hover:bg-accent",', after: '  ghost: "hover:bg-accent",\n  pill: "rounded-full px-3 bg-[#9BDF26]",' }] }],
    note: 'The email template keeps its hex.', title: 'Clean up share'
  }, [], files, sheet, ['Light', 'Dark'], () => false)
  assert.equal(draft.title, 'Clean up share')
  const code = Object.fromEntries(draft.changes.flatMap(c => c.kind === 'code' && c.value ? [[c.id, c.value.edits]] : []))
  assert.deepEqual(code['src/app/globals.css'].map(e => e.after.split('\n').slice(1)), [['  --brand: #9BDF26;', '  --caption: 11px;'], ['  --brand: #9BDF26;'], ['  --color-brand: var(--brand);', '  --text-caption: var(--caption);']])
  // The copy is the agent's edit, with the swaps run over it; the other lines are swapped in place
  assert.deepEqual(code['src/app/share.tsx'].map(e => e.line + ' ' + e.after.trim()), ['3 <Button variant="pill" className="text-caption">Made with</Button>', '4 <Logo color="var(--brand)" />', '5 <p className="text-caption md:text-caption">a</p>'])
  assert.equal(code['src/components/ui/button.tsx'][0].after.split('\n')[1], '  pill: "rounded-full px-3 bg-brand",')
  assert.ok(!code['src/emails/welcome.tsx'], 'a kept file keeps its hex')
  assert.deepEqual(origin.roles.map(r => [r.name, r.value, r.classes, r.typed]), [['brand', '#9BDF26', 2, true]])
  assert.deepEqual(origin.sizes, [{ name: 'caption', value: 'text-[11px]', px: '11px', classes: 3 }])
  assert.deepEqual(origin.copies, [{ title: 'Made with pill', where: '1 copy', into: 'Button, new variant pill', places: 1 }])
  assert.equal(origin.note, 'The email template keeps its hex.')
  assert.deepEqual(origin.components, [{ path: 'src/components/ui/button.tsx', what: 'one new variant, pill', unit: '+1 variant' }])
  const brand = draft.changes.find(c => c.kind === 'token' && c.id === 'brand')
  assert.ok(brand?.kind === 'token' && brand.value?.modes?.Dark, 'the same value in every mode')
})

test('an edit that doesn’t read as the code does, or a size used once or twice, is refused in words the agent can act on', () => {
  const base = { names: [], questions: [] }
  assert.throws(() => colorRolesDraft({ ...base, copies: [{ title: 'x', where: 'y', into: 'Button', edits: [{ path: 'src/app/share.tsx', line: 3, before: 'nope', after: 'x' }] }] }, [], files, sheet, [], () => false), /doesn’t read as before says/)
  assert.throws(() => colorRolesDraft({ ...base, sizes: [{ value: 'text-[13px]', name: 'small' }] }, [], files, sheet, [], () => false), /used 0 times/)
  assert.throws(() => colorRolesDraft({ ...base, typed: [{ value: '#123456', name: 'x', uses: 'y' }] }, [], files, sheet, [], () => false), /isn’t typed out/)
})
