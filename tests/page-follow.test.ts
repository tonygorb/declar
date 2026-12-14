import assert from 'node:assert/strict'
import test from 'node:test'
import { followTo, type RunEnd } from '../src/app/model.ts'

// D069, The page and Declar's work: the page opens the change a run drafted, once, at the end, only when it can't take the page away
const end: RunEnd = { repo: 'r', thread: 't', drafted: ['new'] }
const now = { repo: 'r', thread: 't', before: ['older'], touched: false, dialog: false, compact: false }

test('a run you sent drafts a change and the page was left alone: the page opens it', () => {
  assert.equal(followTo(end, now), 'new')
})
test('several changes in one run: the first one opens', () => {
  assert.equal(followTo({ ...end, drafted: ['older', 'a', 'b'] }, now), 'a')
})
test('the page stays when it was moved, a dialog is open, or on a phone', () => {
  assert.equal(followTo(end, { ...now, touched: true }), undefined)
  assert.equal(followTo(end, { ...now, dialog: true }), undefined)
  assert.equal(followTo(end, { ...now, compact: true }), undefined)
})
test('the page stays when the run only revised the draft already there (D066)', () => {
  assert.equal(followTo({ ...end, drafted: ['older'] }, now), undefined)
})
test('the page stays when the run drafted nothing, stopped or failed', () => {
  assert.equal(followTo({ ...end, drafted: [] }, now), undefined)
  assert.equal(followTo({ ...end, stopped: true }, now), undefined)
  assert.equal(followTo({ ...end, error: 'Declar couldn’t finish this answer.' }, now), undefined)
})
test('another conversation or another project finishing never moves the page', () => {
  assert.equal(followTo(end, { ...now, thread: 'other' }), undefined)
  assert.equal(followTo(end, { ...now, repo: 'other' }), undefined)
})
test('already on that change: nothing to open', () => {
  assert.equal(followTo(end, { ...now, on: 'new' }), undefined)
})
test('a redo stays on the redone screen, where its draft is reviewed (sc-review-redo); durations read "1m 48s"', async () => {
  assert.equal(followTo({ ...end, redo: 'p1-dark' }, now), undefined)
  const { duration } = await import('../src/app/model.ts')
  assert.equal(duration(41), '41s'); assert.equal(duration(108), '1m 48s')
})
