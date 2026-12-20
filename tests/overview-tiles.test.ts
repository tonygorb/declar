import test from 'node:test'
import assert from 'node:assert/strict'
import { bezierOf, lengthMs, lengthPx, opacityOf, otherGroups, spread } from '../src/app/overview-values.ts'

test('sc-overview-tiles: the values a tile draws read from tokens and from Tailwind code alike', () => {
  assert.equal(lengthPx('40rem'), 640)
  assert.equal(lengthPx('768px'), 768)
  assert.equal(lengthPx(1024), 1024)
  assert.equal(lengthPx('auto'), undefined)
  assert.equal(opacityOf('0.5'), 0.5)
  assert.equal(opacityOf('50%'), 0.5)
  assert.equal(opacityOf('2'), undefined)
  assert.equal(lengthMs('150ms'), 150)
  assert.equal(lengthMs('0.3s'), 300)
  assert.equal(lengthMs('150ms cubic-bezier(0.4, 0, 0.2, 1)'), 150)
  assert.deepEqual(bezierOf('cubic-bezier(0, 0, .2, 1)'), [0, 0, 0.2, 1])
  assert.deepEqual(bezierOf('ease-out'), [0, 0, 0.58, 1])
  assert.deepEqual(bezierOf([0.4, 0, 0.2, 1]), [0.4, 0, 0.2, 1])
  assert.deepEqual(spread([10, 20, 30, 40, 50]), [10, 30, 50])
})

test("sc-overview-tiles: Other shows its three biggest groups with counts, long names whole for the ellipsis to cut", () => {
  const keys = ['Typography-Primitives.Scale.01', 'Typography-Primitives.Scale.02', 'Typography-Primitives.Scale.03', 'Brand.Legacy.a', 'lone', 'X.y']
  assert.deepEqual(otherGroups(keys), [{ name: 'Typography-Primitives.Scale', count: 3 }, { name: 'Brand.Legacy', count: 1 }, { name: 'lone', count: 1 }])
})

test('sc-overview-tiles: the button pair reads on a dark system’s near-white primary', async () => {
  const { inkOn } = await import('../src/app/overview-values.ts')
  assert.equal(inkOn('oklch(0.985 0 0)'), '#1A1A1A')
  assert.equal(inkOn('oklch(0.205 0 0)'), '#fff')
  assert.equal(inkOn('#304EE2'), '#fff')
  assert.equal(inkOn('rgb(245, 245, 245)'), '#1A1A1A')
  assert.equal(inkOn('hsl(0 0% 98%)'), '#1A1A1A')
})

test('inkOn: the app ink fallback gets the window color, so the label shows in Light and in Dark', async () => {
  const { inkOn } = await import('../src/app/overview-values.ts')
  assert.equal(inkOn('var(--ink)'), 'var(--window)')
})
