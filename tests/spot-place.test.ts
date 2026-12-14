import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeOf, tagLeft } from '../src/app/spot-place.ts'

// A box that reaches the capture's edge is ringed up to the edge, never past it, and its tag stays on the picture (usability spotlight-3494e04)
test('a full-width box is clamped to the picture', () => {
  const header = placeOf({ x: 0, y: 0, w: 1440, h: 64 })
  assert.equal(header.left, 'max(0px, calc(0% - 2px))')
  assert.equal(header.width, 'calc(min(100%, calc(100% + 2px)) - max(0px, calc(0% - 2px)))')
  assert.equal(placeOf({ x: 144, y: 90, w: 144, h: 90 }).height, 'calc(min(100%, calc(20% + 2px)) - max(0px, calc(10% - 2px)))')
})

test('the tag sits on the ring’s outer edge, right-aligns at the right edge, and never leaves the picture', () => {
  assert.equal(tagLeft(100, 80, 120, 1152), -1.5)        // as drawn: 1.5px left of the ring
  assert.equal(tagLeft(0, 942, 120, 942), 0)             // a full-width ring: the tag starts at the picture's edge, not 1.5px outside
  assert.equal(tagLeft(1100, 40, 120, 1152), 40 + 1.5 - 120)  // too wide for the right: its right edge meets the ring's
  assert.equal(tagLeft(1100, 52, 120, 1152), 1152 - 120 - 1100)  // and never past the picture's right edge
})
