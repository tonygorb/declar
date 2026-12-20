import assert from 'node:assert/strict'
import { test } from 'node:test'
import { duration } from '../src/app/model.ts'

// Journey sims round 5, F5: a retried capture read "306m 21s". Past an hour a run's length reads as Settings' usage writes it.
test('a run under an hour reads in minutes and seconds, an hour or more in hours and minutes', () => {
  assert.equal(duration(41), '41s')
  assert.equal(duration(108), '1m 48s')
  assert.equal(duration(3599), '59m 59s')
  assert.equal(duration(3600), '1h 0m')
  assert.equal(duration(306 * 60 + 21), '5h 6m')
})
