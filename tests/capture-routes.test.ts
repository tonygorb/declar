import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pagePath, withAliases } from '../server/capture.ts'

// design questions, 14 Dec 09:00 (D104): two capture bugs that affect approved behavior
test('"/" and "/#/" are one page, and a hash route keeps its path', () => {
  assert.equal(pagePath(new URL('http://127.0.0.1:5173/')), '/')
  assert.equal(pagePath(new URL('http://127.0.0.1:5173/#/')), '/')
  assert.equal(pagePath(new URL('http://127.0.0.1:5173/#/settings')), '/#/settings')
  assert.equal(pagePath(new URL('http://127.0.0.1:5173/about#team')), '/about')
})

test('an app variable that reads a token variable, through any chain, counts as that token', () => {
  const vars = { '--action-primary': 'action.primary', '--surface-page': 'surface.page' }
  const css = [':root { --blue: var(--action-primary); --link: var(--blue, #00f); /* --x: var(--surface-page); */ --mix: color-mix(in srgb, var(--blue) 40%, white); }',
    '.card { --bg: var(--surface-page) !important; } :root { --action-primary: #304ee2; --loop-a: var(--loop-b); --loop-b: var(--loop-a); }']
  const out = withAliases(vars, css)
  assert.equal(out['--blue'], 'action.primary')
  assert.equal(out['--link'], 'action.primary')
  assert.equal(out['--bg'], 'surface.page')
  assert.equal(out['--action-primary'], 'action.primary')
  assert.equal(out['--x'], undefined)
  assert.equal(out['--mix'], undefined)
  assert.equal(out['--loop-a'], undefined)
})

test('a token that points at another (color.action → color.brand) passes its uses on, through its chain', async () => {
  const { aliasChains } = await import('../server/capture.ts')
  assert.deepEqual(aliasChains({ 'color.action': { value: '{color.brand}' }, 'color.brand': { value: '#c50f1f' }, 'color.link': { value: '{color.action}' }, 'a': { value: '{b}' }, 'b': { value: '{a}' } }),
    { 'color.action': ['color.brand'], 'color.link': ['color.action', 'color.brand'], a: ['b'], b: ['a'] })
})

test('a component\'s variants are its first string-literal union prop, the default from its destructuring', async () => {
  const { variantsIn } = await import('../server/capture.ts')
  assert.deepEqual(variantsIn("type Props = { size?: number; tone?: 'primary' | 'secondary' | 'quiet' | \"danger\"; children: ReactNode }\nexport function Button({ tone = 'secondary', children }: Props) {}"),
    { prop: 'tone', words: ['primary', 'secondary', 'quiet', 'danger'], fallback: 'secondary' })
  assert.equal(variantsIn('export function Card({ children }) {}'), undefined)
})
