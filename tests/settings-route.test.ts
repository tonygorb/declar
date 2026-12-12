import assert from 'node:assert/strict'
import { test } from 'node:test'
// route.ts reads the viewport when it loads: give it a desktop one
Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) })
const { href, parse, slugOf } = await import('../src/app/route.ts')

// Settings is a page (D064): every tab has its own address, deep links and Back/Forward work
test('settings tabs round-trip through the address', () => {
  for (const tab of ['profile', 'agents', 'usage', 'outside-agents', 'appearance', 'about'] as const) {
    assert.deepEqual({ sub: undefined, ...parse(href({ page: 'settings', tab })) }, { page: 'settings', tab, sub: undefined })
  }
  assert.equal(href({ page: 'settings', tab: 'outside-agents', sub: 'connect' }), '#/settings/outside-agents/connect')
  assert.deepEqual(parse('#/settings/outside-agents/connect'), { page: 'settings', tab: 'outside-agents', sub: 'connect' })
})
test('a bare or unknown settings address opens Profile', () => {
  assert.equal((parse('#/settings') as { tab: string }).tab, 'profile')
  assert.equal((parse('#/settings/nope') as { tab: string }).tab, 'profile')
  assert.equal(slugOf('Outside agents'), 'outside-agents')
})
