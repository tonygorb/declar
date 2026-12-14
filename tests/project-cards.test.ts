import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cardColors } from '../shared/system.ts'
import { starterSystem } from '../shared/starter.ts'

test('a project card shows four swatches: primary action, ink, muted ink and a quiet surface (sc-projects); Declar Starter has them too', () => {
  const swatches = cardColors(starterSystem)
  assert.equal(swatches.length, 4)
  assert.ok(swatches.every(color => /^(#|rgb|oklch|color\()/.test(color)), swatches.join(', '))
  assert.deepEqual(cardColors({ ...starterSystem, tokens: {} }), [])
})
