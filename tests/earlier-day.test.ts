import test from 'node:test'
import assert from 'node:assert/strict'
import { earlierDay } from '../src/app/dates.ts'

test('sc-review-rejected-old: a turn or a failed redo from an earlier day says its day; today says none', () => {
  const now = new Date('2026-12-20T12:00:00')
  assert.equal(earlierDay('2026-12-14T09:00:00', now), 'Dec 14')
  assert.equal(earlierDay('2026-12-20T08:00:00', now), '')
  assert.equal(earlierDay('not a date', now), '')
})
