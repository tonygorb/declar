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

test('a new conversation opens on Declar’s line and up to three next steps from the project’s state (D086)', async () => {
  const { opener } = await import('../src/app/model.ts')
  const labels = (m: { next?: { label: string }[] }) => m.next?.map(item => item.label)
  const drawn = opener({ name: 'declar', version: 2, pending: [{ id: 'p1', title: 'Focus ring in dark' }], findings: [{ id: 'f1', label: 'Use spacing.3 for 12px' }], noApp: false })
  assert.equal(drawn.text, 'declar is on version 2. Ask anything, describe a change, or start here.')
  assert.deepEqual(labels(drawn), ['Review Focus ring in dark', 'Use spacing.3 for 12px', 'Check the system'])
  assert.deepEqual(drawn.next?.map(item => item.action), ['review:p1', 'finding:f1', 'check'])
  // Never more than three; Connect to an app takes the last place for a system no app uses yet
  const many = opener({ name: 'x', version: 0, pending: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }], findings: [], noApp: true })
  assert.equal(many.text, 'x has no version yet. Ask anything, describe a change, or start here.')
  assert.deepEqual(labels(many), ['Review A', 'Review B', 'Connect to an app'])
  assert.deepEqual(labels(opener({ name: 'x', version: 1, pending: [], findings: [], noApp: false })), ['Check the system'])
  // Before the first version there is nothing to check: only the draft that waits (sc-first-agent-draft)
  const start = opener({ name: 'pawly', version: 0, pending: [{ id: 'p', title: 'Pawly’s colors and sizes' }], findings: [], noApp: false, first: true })
  assert.equal(start.text, 'pawly has no version yet. Ask anything, describe a change, or start here.')
  assert.deepEqual(labels(start), ['Review Pawly’s colors and sizes'])
})
