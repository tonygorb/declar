// The true counts on the cleanup page: how many places typed a value, how many got its name, and why the others stay
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { colorsWithStays, namesWithStays } from '../server/coverage.ts'
import { withSizes } from '../server/size-draft.ts'
import { withEdits } from '../server/tailwind-colors.ts'
import { typedPlaces, type ColorRole, type TypedName } from '../shared/color-roles.ts'

const sheet = { path: 'app.css', text: '@import "tailwindcss";\n' }
const cell = { path: 'cell.tsx', text: 'export const Cell = ({ className = "" }) => <td className={` ${className}`} />\n' }
const page = { path: 'page.tsx', text: [
  'export default ({ on }) => <main>',
  '  <p className="text-[11px]">a</p><p className="text-[11px]">b</p>',
  '  <p className="hover:text-[11px]!">c</p>',
  '  <Cell className="text-[11px]" />',
  '  <p className="text-[11px] text-sm">d</p>',
  '  <Chart options={{ font: "text-[11px]" }} />',
  '</main>'].join('\n') }
test('each place that stays typed is counted once, with its reason', () => {
  const files = [sheet, cell, page], draft = withSizes(files, [], { sheet: 'app.css' }, () => false)!
  const edits = new Map(draft.changes.flatMap(c => c.kind === 'code' && c.value ? [[c.id, c.value.edits] as const] : []))
  const names = draft.names.map(({ classes, ...name }) => ({ ...name, places: classes })), after = files.map(f => ({ ...f, text: withEdits(f.text, edits.get(f.path) ?? [])! }))
  const [size] = namesWithStays(names, after)
  assert.deepEqual([size.name, size.places, typedPlaces(size.places, size.stays)], ['text-2xs', 3, 6])
  assert.deepEqual(Object.fromEntries(size.stays!.map(s => [s.why, s.places])), { joined: ['page.tsx:4'], beside: ['page.tsx:5'], unread: ['page.tsx:6'] })
})
test('a value is only itself: another kind, another line and a longer value aren’t counted; a name that reaches every place says nothing', () => {
  const at = (cls: string) => [{ path: 'a.tsx', text: 'export const options = { a: "' + cls + '" }' }]
  const typed = (name: Partial<TypedName>, cls: string) => namesWithStays([{ kind: 'line', name: 'ring-3', value: '3px', places: 5, ...name } as TypedName], at(cls))[0].stays?.[0].places.length ?? 0
  assert.equal(typed({}, 'ring-[3px] focus:ring-[3px]'), 2)
  for (const other of ['border-[3px]', 'ring-offset-[3px]', 'ring-[13px]', 'p-[3px]', 'ring-3']) assert.equal(typed({}, other), 0, other)
  assert.equal(typed({ kind: 'space', name: '0.75' }, 'p-[3px] -mt-[3px] gap-x-[3px] w-[3px] ring-[3px]'), 3)
  assert.equal(typed({ kind: 'corner', name: 'rounded-1.25lg', value: '10px' }, 'rounded-t-[10px] rounded-[length:10px] p-[10px]'), 2)
  assert.equal(typed({ kind: 'shadow', name: 'shadow-card', value: '0 1px 2px rgba(0,0,0,0.1)' }, 'shadow-[0_1px_2px_rgba(0,0,0,0.1)] shadow-[0_1px_3px_rgba(0,0,0,0.1)]'), 1)
  assert.equal('stays' in namesWithStays([{ kind: 'text', name: 'text-2xs', value: '11px', places: 5 }], at('text-sm'))[0], false)
})
test('colors are counted the same way, however they are written', () => {
  const file = { path: 'a.tsx', text: 'export const o = { a: "bg-[#9bdf26]/50 text-[#9BDF26] bg-[#9bdf27] amber" }\nexport const B = () => <Cell className="bg-amber-600/50 bg-amber-60" />' }
  const role = (value: string) => ({ name: 'brand', value, uses: '', classes: 4, css: value }) as ColorRole
  const [hex, own] = colorsWithStays([role('#9BDF26'), role('amber-600')], [cell, file])
  assert.deepEqual(hex.stays, [{ why: 'unread', places: ['a.tsx:1', 'a.tsx:1'] }]); assert.equal(typedPlaces(hex.classes, hex.stays), 6)
  assert.deepEqual(own.stays, [{ why: 'joined', places: ['a.tsx:2'] }])
})
