import assert from 'node:assert/strict'
import test from 'node:test'
import { CAP, addWhatFits, capLine } from '../src/app/model.ts'

// D101 (card 13 Dec 22:48): a message holds up to 15 items; adding more adds what fits, drops nothing already attached, and says so
const items = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ key: 'image:' + (from + i), name: 'shot-' + (from + i) + '.png' }))

test('adds what fits under 15 and keeps what is already attached', () => {
  const had = items(0, 3)
  const next = addWhatFits(had, items(3, 14))
  assert.equal(CAP, 15)
  assert.equal(next.items.length, 15)
  assert.deepEqual(next.items.slice(0, 3), had)
  assert.equal(next.items[14].key, 'image:14')
  assert.equal(next.refused, true)
  assert.equal(capLine, 'Up to 15 per message. Remove one to add another.')
})

test('an item already attached is not added twice, and a full message refuses nothing new only when nothing new came', () => {
  const had = items(0, 15)
  assert.deepEqual(addWhatFits(had, [had[0]]), { items: had, refused: false })
  assert.equal(addWhatFits(had, items(15, 1)).refused, true)
  const two = addWhatFits(items(0, 1), [...items(1, 1), ...items(1, 1)])
  assert.equal(two.items.length, 2)
  assert.equal(two.refused, false)
})

// Recheck 96b6286 (4): several new modes read as a plain list
import { modeValue } from '../shared/changes.ts'
test('a value in several new modes reads as a plain list', () => {
  assert.equal(modeValue(['brand_b_light']), 'a brand_b_light value')
  assert.equal(modeValue(['white', 'g10', 'g90', 'g100']), 'a value in white, g10, g90 and g100')
})

// Recheck 713a29b (2): one surfaces line for Declar's step, the finding and the change page
import { surfacesLine } from '../shared/changes.ts'
test('a surfaces line counts the failing part of one list', () => {
  assert.equal(surfacesLine(4, 3, 4.5, 'Dark dimmed'), '3 of 4 Dark dimmed surfaces below 4.5')
  assert.equal(surfacesLine(4, 4, 4.5), '4 surfaces, all below 4.5')
  assert.equal(surfacesLine(4, 0, 4.5), '4 surfaces, 4.5 or more')
  assert.equal(surfacesLine(1, 1, 3), '1 surface, below 3')
})

// PRD D072 section 4: the first-time Duplicate summary lists every area with tokens, from the review's own count
import { firstSummary } from '../src/app/model.ts'
test('the first-time Duplicate summary names every area that has tokens', () => {
  assert.equal(firstSummary({ color: 1205, typography: 60, spacing: 50, radius: 46, elevation: 13, motion: 30, other: 84 }, ' in 14 themes'),
    '1,205 colors in 14 themes; 60 typography, 50 spacing, 46 radius and border, 13 elevation, 30 motion and 84 other values.')
  assert.equal(firstSummary({ color: 3, typography: 0, spacing: 2, radius: 0 }, ''), '3 colors; 2 spacing values.')
})
