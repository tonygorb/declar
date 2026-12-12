import assert from 'node:assert/strict'
import { test } from 'node:test'
import { showsNext } from '../src/app/model.ts'

// D066 item 6: next steps only under Declar's latest reply, gone once the person sends anything
test('next steps show under the latest reply only, and go when the person sends', () => {
  const thread = [{ role: 'user' }, { role: 'assistant' }, { role: 'user' }, { role: 'assistant' }]
  assert.equal(showsNext(thread, 1, false), false, 'an older reply keeps no buttons')
  assert.equal(showsNext(thread, 3, false), true, 'the latest reply has them')
  assert.equal(showsNext(thread, 3, true), false, 'they go while the next answer runs')
  assert.equal(showsNext([...thread, { role: 'user' }], 3, false), false, 'they go once a later message exists')
  assert.equal(showsNext(thread, 2, false), false, 'a person’s message has none')
})
