// Text sizes typed in classes: which name each gets, and where a class may take it (server/class-sizes.ts)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nameSizes, sizeSwapper, tailwindText, typedSizes } from '../server/class-sizes.ts'

const page = (text: string) => ({ path: 'src/a.tsx', text })
const names = new Map([['11px', '2xs'], ['10px', '3xs']])
const swap = (text: string, more: { path: string; text: string }[] = [], steps = tailwindText) => { const file = page(text); return sizeSwapper([file, ...more], steps)(file, names) }
const el = (cls: string) => '<p className="' + cls + '" />'

test('a size gets the next free size name, in order, and says how big it is by where it stands', () => {
  assert.deepEqual([...nameSizes(['10px', '11px', '9px'], tailwindText)], [['11px', '2xs'], ['10px', '3xs'], ['9px', '4xs']])
  assert.deepEqual([...nameSizes(['13px', '15px', '17px', '22px', '28px'], tailwindText)], [['15px', 'md'], ['22px', '1.5xl'], ['28px', '2.5xl']])
})
test('a size that matches a normal step stays: text-sm sets a line height too', () => assert.equal(nameSizes(['12px', '14px', '0.875rem', '16px'], tailwindText).size, 0))
test('names the app has are never taken, and a new one still stands in order', () => {
  const own = [...tailwindText, { name: '2xs', value: '10px' }]
  assert.deepEqual([...nameSizes(['11px', '9px'], own)], [['9px', '3xs']])
  assert.equal(nameSizes(['15px'], [...tailwindText, { name: 'md', value: '18.5px' }]).size, 0)
})
test('two sizes in one gap: the first one given gets the name', () => assert.deepEqual([...nameSizes(['22px', '21px'], tailwindText)], [['22px', '1.5xl']]))
test('an app that grows its root size keeps a typed size when its name would stop being true', () => {
  // An app we tested on goes from 16 to 19: 15px would be smaller than text-sm there, and 0.5625rem larger than 10px
  assert.deepEqual([...nameSizes(['11px', '10px', '15px', '0.5625rem'], tailwindText, [16, 19])], [['11px', '2xs'], ['10px', '3xs']])
  assert.deepEqual([...nameSizes(['11px'], tailwindText, [12, 16])], [])
})
test('a unit is never changed, and what has no fixed size gets no name', () => {
  assert.deepEqual([...nameSizes(['0.6875rem', '11px'], tailwindText)], [['0.6875rem', '2xs']])
  assert.equal(nameSizes(['1.2em', '3vw', 'clamp(1px,2vw,3px)'], tailwindText).size, 0)
})

test('a typed size takes its name, with its variants and its mark', () => {
  assert.equal(swap(el('text-[11px] md:text-[10px] !text-[11px] hover:text-[11px]! text-red-500')).text, el('text-2xs md:text-3xs !text-2xs hover:text-2xs! text-red-500'))
  assert.equal(swap(el('text-[length:11px]')).text, el('text-2xs'))
  assert.deepEqual(swap(el('text-[11px] md:text-[10px]')).swapped, new Map([['11px', 1], ['10px', 1]]))
})
test('two sizes that can meet are both left', () => {
  for (const cls of ['text-[11px] text-sm', 'text-sm text-[11px]', 'text-[11px] text-[10px]', 'text-[11px] text-[length:var(--x)]', 'text-[11px] [font-size:12px]', 'md:text-[11px] md:text-base/6']) assert.equal(swap(el(cls)).text, el(cls), cls)
  assert.equal(swap('<p className={`text-[11px] ${big ? "text-lg" : ""}`} />').text, '<p className={`text-[11px] ${big ? "text-lg" : ""}`} />')
  const own = [...tailwindText, { name: 'body', value: '15px' }]
  assert.equal(swap(el('text-[11px] text-body'), [], own).text, el('text-[11px] text-body'))
})
test('two sides of one condition never meet, and another breakpoint is another place', () => {
  assert.equal(swap('<p className={big ? "text-lg" : "text-[11px]"} />').text, '<p className={big ? "text-lg" : "text-2xs"} />')
  assert.equal(swap(el('text-[11px] md:text-sm')).text, el('text-2xs md:text-sm'))
})
test('a size with a line height of its own, and half a class, are left', () => {
  assert.equal(swap(el('text-[11px]/4')).text, el('text-[11px]/4'))
  assert.equal(swap('<p className={`text-[${n}px] text-[11px]${x}`} />').text, '<p className={`text-[${n}px] text-[11px]${x}`} />')
})
test('classes that may join others are left; tailwind-merge settles them by itself', () => {
  const card = { path: 'src/card.tsx', text: 'export function Card({ className }) { return <div className={"text-sm " + className} /> }' }
  assert.equal(swap('<Card className="text-[11px]" />', [card]).text, '<Card className="text-[11px]" />')
  const cn = { path: 'src/cn.ts', text: "import { twMerge } from 'tailwind-merge'\nexport function cn(...a) { return twMerge(a) }" }
  assert.equal(swap('<p className={cn("text-sm", "text-[11px]", className)} />', [cn]).text, '<p className={cn("text-sm", "text-2xs", className)} />')
  assert.equal(swap('<p className={cn("text-sm text-[11px]")} />', [cn]).text, '<p className={cn("text-sm text-[11px]")} />')
})
test('only classes: not text, a comparison, a color or an email', () => {
  const text = 'const a = x === "text-[11px]"; const b = <p title="text-[11px]">text-[11px]</p>'
  assert.equal(swap(text).text, text)
  assert.equal(swap('import { Html } from "@react-email/components"\n' + el('text-[11px]')).text, 'import { Html } from "@react-email/components"\n' + el('text-[11px]'))
})
test('typed sizes are counted by what is written, the most used first', () => {
  assert.deepEqual([...typedSizes([page('<div>' + el('text-[10px] md:text-[11px]') + el('text-[11px] text-sm') + '</div>'), { path: 'b.html', text: '<i class="text-[length:11px]">' }])], [['11px', 3], ['10px', 1]])
})
