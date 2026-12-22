import { test } from 'node:test'
import assert from 'node:assert/strict'
import { typedColors } from '../shared/mess.ts'

test('a literal in code counts with its line; a custom property declaration is a token, not a literal', () => {
  const found = typedColors([{ path: 'src/share.tsx', text: 'const a = 1\n<i className="bg-[#9BDF26]" color="rgb(1 2 3)" />' }, { path: 'src/app.css', text: ':root {\n  --brand: #9BDF26;\n}\n.x { color: #fff; }' }])
  assert.deepEqual(found, [{ value: '#9BDF26', file: 'src/share.tsx', line: 2 }, { value: 'rgb(1 2 3)', file: 'src/share.tsx', line: 2 }, { value: '#fff', file: 'src/app.css', line: 4 }])
})
