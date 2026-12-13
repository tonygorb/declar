// D077: pairing an incoming system with an app's tokens: the same name, then the same value in every mode; "Not a pair"
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pairUp, unpair } from '../shared/merge.ts'
import type { System, Token } from '../shared/system.ts'

const hex = (h: string) => ({ colorSpace: 'srgb' as const, components: [1, 2, 3].map(i => parseInt(h.slice(i * 2 - 1, i * 2 + 1), 16) / 255) as [number, number, number], hex: h })
const color = (h: string, modes?: Record<string, string>): Token => ({ type: 'color', value: hex(h), description: '', ...(modes ? { modes: Object.fromEntries(Object.entries(modes).map(([m, v]) => [m, hex(v)])) } : {}) })
const sys = (tokens: Record<string, Token>, modes?: string[]): System => ({ version: 2, name: 's', description: '', tokens, components: {}, guidelines: {}, ...(modes ? { modes } : {}) })

test('pairs by name first, then by the same value, and sorts the rest into added and left', () => {
  const app = sys({ page: color('#FFFFFF'), 'surface.quiet': color('#F5F5F5'), 'brand.blue': color('#304EE2'), 'only.app': color('#111111') })
  const incoming = sys({ page: color('#FAFAFA'), window: color('#f5f5f5'), accent: color('#304EE2'), warn: color('#B25E09') })
  const result = pairUp(app, incoming)
  assert.deepEqual(result.pairs, [
    { app: 'page', incoming: 'page', by: 'name' },
    { app: 'surface.quiet', incoming: 'window', by: 'value' },
    { app: 'brand.blue', incoming: 'accent', by: 'value' }
  ])
  assert.deepEqual(result.added, ['warn'])
  assert.deepEqual(result.left, ['only.app'])
})

test('the same value means every mode, with aliases followed', () => {
  const app = sys({ base: color('#FFFFFF', { Dark: '#000000' }), page: { type: 'color', value: '{base}', description: '', modes: { Dark: '{base}' } }, card: color('#FFFFFF', { Dark: '#111111' }) }, ['Light', 'Dark'])
  const incoming = sys({ surface: color('#FFFFFF', { Dark: '#000000' }) }, ['Light', 'Dark'])
  const result = pairUp(app, incoming)
  assert.deepEqual(result.pairs, [{ app: 'base', incoming: 'surface', by: 'value' }], 'card differs in Dark, so it is no pair')
})

test('each token pairs once, a shared value pairs nothing, and role pairs only fill what is still free', () => {
  const app = sys({ ink: color('#0A0A0A'), 'ink.primary': color('#0A0A0A'), danger: color('#A12F3C') })
  const incoming = sys({ text: color('#0a0a0a'), red: color('#CF2F36') })
  const result = pairUp(app, incoming, [{ app: 'danger', incoming: 'red', by: 'role', reason: 'Both mark an error' }, { app: 'ink.primary', incoming: 'text', by: 'role', reason: 'x' }])
  // ink and ink.primary share text's value, so neither pairs by value; the pass by use decides
  assert.deepEqual(result.pairs, [{ app: 'danger', incoming: 'red', by: 'role', reason: 'Both mark an error' }, { app: 'ink.primary', incoming: 'text', by: 'role', reason: 'x' }])
  assert.deepEqual(result.left, ['ink'])
})

test('Not a pair moves both sides out: theirs stays, ours comes in under its own name', () => {
  const result = unpair(pairUp(sys({ page: color('#FFFFFF') }), sys({ surface: color('#FFFFFF') })), 'page')
  assert.deepEqual(result, { pairs: [], added: ['surface'], left: ['page'] })
})

test('only the modes both have are compared', () => {
  const app = sys({ page: color('#FFFFFF', { Dark: '#000000' }) }, ['Light', 'Dark'])
  const incoming = sys({ surface: color('#FFFFFF', { Dim: '#222222' }) }, ['Light', 'Dim'])
  assert.deepEqual(pairUp(app, incoming).pairs, [{ app: 'page', incoming: 'surface', by: 'value' }])
  assert.deepEqual(pairUp(sys({ page: color('#FFFFFF') }), incoming).pairs, [{ app: 'page', incoming: 'surface', by: 'value' }], 'no shared names: first modes')
})

test('the move-in changes: Keep leaves the app as it is, Use renames, added comes in, aliases follow', async () => {
  const { mergeChanges } = await import('../shared/merge.ts')
  const app = sys({ 'surface.canvas': color('#F8F7F4'), card: { type: 'color', value: '{surface.canvas}', description: '' }, ink: color('#1D211F') })
  const incoming = sys({ page: color('#FFFFFF', { Dark: '#000000' }), text: color('#0A0A0A', { Dark: '#FAFAFA' }), muted: { type: 'color', value: '{text}', description: '', modes: { Dark: '{text}' } } }, ['Light', 'Dark'])
  const changes = mergeChanges(app, incoming, [
    { app: 'surface.canvas', incoming: 'page', by: 'role', pick: 'use' },
    { app: 'ink', incoming: 'text', by: 'role', pick: 'keep' }
  ], ['muted'])
  assert.deepEqual(changes.map(c => [c.kind, c.id, c.value === null ? null : (c.value as { value?: unknown }).value ?? c.value]), [
    ['modes', 'modes', ['Light', 'Dark']],
    ['token', 'surface.canvas', null],
    ['token', 'page', hex('#FFFFFF')],
    ['token', 'card', '{page}'],
    ['token', 'muted', '{ink}']
  ])
  assert.deepEqual((changes.at(-1)!.value as Token).modes, { Dark: '{ink}' })
})

test('a rename edits every CSS variable use, and finds the uses that need the agent', async () => {
  const { renameEdits } = await import('../shared/merge.ts')
  const files = [
    { path: 'src/app.css', text: ':root {\n  --surface-canvas: #F8F7F4;\n  --surface-canvas-2: #eee;\n}\nbody { background: var(--surface-canvas); }' },
    { path: 'src/theme.ts', text: 'export const page = tokens.surface.canvas' },
    { path: 'src/card.tsx', text: '<div className="bg-surface-canvas" />' },
    { path: 'src/ok.tsx', text: '<div style={{ color: "var(--surface-canvas)" }} />' }
  ]
  const { changes, elsewhere } = renameEdits(files, 'surface.canvas', 'page')
  assert.deepEqual(changes, [
    { kind: 'code', id: 'src/app.css', value: { edits: [
      { line: 2, before: '  --surface-canvas: #F8F7F4;', after: '  --page: #F8F7F4;' },
      { line: 5, before: 'body { background: var(--surface-canvas); }', after: 'body { background: var(--page); }' }] } },
    { kind: 'code', id: 'src/ok.tsx', value: { edits: [{ line: 1, before: '<div style={{ color: "var(--surface-canvas)" }} />', after: '<div style={{ color: "var(--page)" }} />' }] } }
  ])
  assert.deepEqual(elsewhere, ['src/theme.ts', 'src/card.tsx'])
})

test('a pair by name renames nothing', async () => {
  const { renameEdits } = await import('../shared/merge.ts')
  assert.deepEqual(renameEdits([{ path: 'a.css', text: 'a { color: var(--ink); }' }], 'ink', 'ink'), { changes: [], elsewhere: [] })
})
