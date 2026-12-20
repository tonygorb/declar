import { test } from 'node:test'
import assert from 'node:assert/strict'
import { measureMess, copiesOf, placesOf } from '../shared/mess.ts'

// D124 (sc-clean-report): what is written by hand, with file and line
const page = `export function Share() {
  return <div>
    <button onClick={() => open()} className="inline-flex rounded-full px-3 text-[11px]">Made with</button>
    <a href="/" className="inline-flex rounded-full px-3 text-[11px]">Made with</a>
    <button className="p-1 rounded-md">x</button>
    <button>plain</button>
    <a href="/docs">Docs</a>
    <Button variant="ghost" />
    <input className="border px-2" />
    <svg fill="#9BDF26" />
  </div>
}`
const css = `:root {\n  --brand: #9BDF26;\n}\n.pill { color: #9bdf26; background: oklch(0.6 0.2 125); }`

test('copies are the same class written in more than one place; a styled anchor is a button look, a plain link is not', () => {
  const m = measureMess([{ path: 'src/share.tsx', text: page }, { path: 'src/other.tsx', text: page }], { components: ['Button'] })
  const buttons = m.looks.get('button')!
  assert.equal(placesOf(buttons), 8)
  const pill = copiesOf(buttons).find(look => look.className.includes('rounded-full'))!
  assert.deepEqual(pill.places.map(p => p.file + ':' + p.line), ['src/share.tsx:3', 'src/share.tsx:4', 'src/other.tsx:3', 'src/other.tsx:4'])
  assert.ok(!copiesOf(buttons).some(look => !look.className), 'an unstyled button is no look')
  assert.equal(m.uses.get('Button'), 2)
  assert.equal(placesOf(m.looks.get('input')), 2)
  assert.deepEqual([...m.textSizes].map(([k, v]) => k + '×' + v.length), ['11px×4'])
})

test('a literal in code counts with its line; a custom property declaration is a token, not a literal', () => {
  const m = measureMess([{ path: 'src/share.tsx', text: page }, { path: 'src/app.css', text: css }])
  assert.deepEqual(m.literals.map(l => l.file + ':' + l.line + ' ' + l.value), ['src/share.tsx:10 #9BDF26', 'src/app.css:4 #9bdf26', 'src/app.css:4 oklch(0.6 0.2 125)'])
})
