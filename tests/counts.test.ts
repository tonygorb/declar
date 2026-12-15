import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gotReferences, plural } from '../src/app/model.ts'

// Counts read as English: one reference, two references (QA 15 Dec: "Draft from 1 references")
test('one reads singular, more read plural', () => {
  assert.deepEqual(gotReferences(1, 'one'), { line: 'Got it, one reference.', them: 'it' })
  assert.deepEqual(gotReferences(2, 'two'), { line: 'Got it, two references.', them: 'them' })
  for (const [n, word] of [[1, 'picture'], [1, 'file'], [1, 'PDF'], [1, 'page'], [1, 'token']] as const) assert.equal(plural(n, word), '1 ' + word)
  assert.equal(plural(3, 'page'), '3 pages')
})
