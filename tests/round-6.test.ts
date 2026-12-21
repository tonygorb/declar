import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keepAliases, type System } from '../shared/system.ts'

const color = (hex: string) => ({ colorSpace: 'srgb', components: [0, 0, 0], hex })
const system = {
  tokens: {
    'Gray.100': { type: 'color', value: color('#F5F5F5') },
    'Gray.800': { type: 'color', value: color('#2C2C2C') },
    'Bg.Secondary': { type: 'color', value: '{Gray.100}', modes: { Dark: '{Gray.800}' } }
  }
} as unknown as System

test('a mode re-sent as the value its alias gives keeps the alias', () => {
  const [change] = keepAliases(system, [{ kind: 'token', id: 'Bg.Secondary', value: { type: 'color', value: color('#f5f5f5'), modes: { Dark: color('#262626') } } } as never])
  const value = (change as { value: { value: unknown; modes: Record<string, unknown> } }).value
  assert.equal(value.value, '{Gray.100}')
  assert.deepEqual(value.modes.Dark, color('#262626'))
})

test('a real change in that mode stays as drafted', () => {
  const [change] = keepAliases(system, [{ kind: 'token', id: 'Bg.Secondary', value: { type: 'color', value: color('#eeeeee') } } as never])
  assert.deepEqual((change as { value: { value: unknown } }).value.value, color('#eeeeee'))
})

test('a bare HSL triple the stylesheet wraps in hsl(var()) reads as a color and writes back bare', async () => {
  const { cssToResolver } = await import('../shared/css-tokens.ts')
  const { colorLike } = await import('../shared/css-writeback.ts')
  const css = '@theme { --color-sidebar: hsl(var(--sidebar-background)); }\n:root { --sidebar-background: 0 0% 98%; --loose: 1 2% 3%; }'
  const read = cssToResolver(css)
  assert.equal(read.issues.length, 1)
  assert.match(read.issues[0], /--loose/)
  assert.equal(colorLike('0 0% 98%', { colorSpace: 'srgb', components: [0, 0, 0], hex: '#000000' } as never), '0 0% 0%')
})
