// The line numbers a change's diff shows (README clip, 22 Dec: globals.css read 10, 15, 14, 15, 16, 19)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diffLines, type CodeEdit } from '../src/app/diff-lines.ts'

const file = Array.from({ length: 20 }, (_, i) => 'line ' + (i + 1))
/** The file with every edit in it, as Apply writes it: from the last edit to the first */
const applied = (edits: CodeEdit[]) => {
  const lines = [...file]
  for (const edit of [...edits].sort((a, b) => b.line - a.line)) lines.splice(edit.line - 1, edit.before.split('\n').length, ...edit.after.split('\n'))
  return lines
}
const edits: CodeEdit[] = [
  { line: 3, before: 'line 3', after: 'line 3\nnew a\nnew b' }, // adds two after a line that stays
  { line: 6, before: 'line 6', after: 'changed 6' }, // one for one
  { line: 9, before: 'line 9\nline 10\nline 11\nline 12', after: 'line 9\nline 12' }, // takes two away between lines that stay
  { line: 14, before: 'line 14\nline 15\nline 16', after: 'one line' }, // three become one
  { line: 18, before: 'line 18', after: 'new c\nline 18' } // adds one before a line that stays
]

test('each line has the number it has in the file, before and after, with several edits in one file', () => {
  const after = applied(edits)
  for (const line of diffLines(edits).flat()) {
    if (line.a !== undefined) assert.equal(file[line.a - 1], line.text, 'before, line ' + line.a)
    if (line.b !== undefined) assert.equal(after[line.b - 1], line.text, 'after, line ' + line.b)
  }
  assert.deepEqual(diffLines(edits).flat().filter(l => l.mark === '+').map(l => l.b), [4, 5, 8, 14, 16])
  assert.deepEqual(diffLines(edits).flat().filter(l => l.mark === '-').map(l => l.a), [6, 10, 11, 14, 15, 16])
})
test('edits that aren’t in the file’s order keep their order and still get the right numbers', () => {
  const mixed = [edits[3], edits[0], edits[4], edits[2], edits[1]]
  const inOrder = diffLines(edits)
  assert.deepEqual(diffLines(mixed), [inOrder[3], inOrder[0], inOrder[4], inOrder[2], inOrder[1]])
  assert.equal(diffLines(mixed)[2].find(l => l.mark === '+')?.b, 16)
})
