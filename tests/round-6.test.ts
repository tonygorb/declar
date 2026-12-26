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

test('Now and After paint the sign-in screen from the roles a change moves; shadcn primary wins over accent', async () => {
  const { screensOf } = await import('../src/app/preview-roles.ts')
  const hsl = (h: number, s: number, l: number) => ({ colorSpace: 'hsl', components: [h, s, l] })
  const color = (v: object) => ({ type: 'color', value: v })
  const starter = JSON.parse((await import('node:fs')).readFileSync(new URL('../.declar/system.json', import.meta.url), 'utf8'))
  const system = { ...starter, modes: undefined, tokens: { accent: color(hsl(240, 5, 96)), background: color(hsl(0, 0, 100)), foreground: color(hsl(240, 10, 4)), primary: color(hsl(240, 6, 10)), 'primary.foreground': color(hsl(0, 0, 98)) } } as any
  const changes = [{ kind: 'token', id: 'primary', value: color(hsl(235, 70, 60)) }, { kind: 'token', id: 'background', value: color(hsl(240, 20, 98)) }] as any
  const screens = screensOf(system, { changes, before: [system.tokens.primary, system.tokens.background] })!
  assert.deepEqual([screens.now['--p-primary'], screens.after['--p-primary'], screens.after['--p-canvas']], ['HSL(240 6 10)', 'HSL(235 70 60)', 'HSL(240 20 98)'])
  // One token is enough when the screen shows it; a text color alone keeps its close-up, with its contrast
  assert.equal(screensOf(system, { changes: changes.slice(0, 1), before: [system.tokens.primary] })?.after['--p-primary'], 'HSL(235 70 60)')
  assert.equal(screensOf(system, { changes: [{ kind: 'token', id: 'foreground', value: color(hsl(0, 0, 0)) }], before: [system.tokens.foreground] } as any), undefined)
})

test('The Preview’s button takes the text color that goes with the color it is drawn in', async () => {
  const { screensOf } = await import('../src/app/preview-roles.ts')
  const starter = JSON.parse((await import('node:fs')).readFileSync(new URL('../.declar/system.json', import.meta.url), 'utf8')) as System
  const color = (hex: string) => ({ type: 'color' as const, value: { colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), hex }, description: '' })
  const after = (tokens: Record<string, string>, next: Record<string, string>) => {
    const system = { ...starter, modes: undefined, components: {}, tokens: Object.fromEntries(Object.entries({ page: '#ffffff', ink: '#111111', ...tokens }).map(([id, hex]) => [id, color(hex)])) } as unknown as System
    const look = screensOf(system, { changes: Object.entries(next).map(([id, hex]) => ({ kind: 'token' as const, id, value: color(hex) })), before: Object.keys(next).map(id => system.tokens[id]) } as never, { always: true })!
    return [look.now, look.after].flatMap(side => [side['--p-primary'], side['--p-on']].map(value => value.toLowerCase()))
  }
  // An app with accent and on.accent, and no primary
  assert.deepEqual(after({ accent: '#2255ee', 'on.accent': '#ffffff' }, { accent: '#ff6000', 'on.accent': '#0a0a0a' }), ['#2255ee', '#ffffff', '#ff6000', '#0a0a0a'])
  assert.deepEqual(after({ accent: '#2255ee', 'on-accent': '#fefefe' }, { accent: '#ff6000' }), ['#2255ee', '#fefefe', '#ff6000', '#fefefe'])
  // shadcn has a pair for each: the button is primary, and accent's own text never lands on it
  const shadcn = { primary: '#222222', 'primary.foreground': '#fafafa', accent: '#f1f1f1', 'accent.foreground': '#333333' }
  assert.deepEqual(after(shadcn, { primary: '#0044cc', 'accent.foreground': '#444444' }), ['#222222', '#fafafa', '#0044cc', '#fafafa'])
  assert.deepEqual(after(shadcn, { accent: '#0044cc', 'accent.foreground': '#ffffff' }), ['#f1f1f1', '#333333', '#0044cc', '#ffffff'])
})

// Test round 9 (Vera): with Primer taken, primary is button.primary.bgColor.rest, and the sample drew the pale accent as the button
test('The Preview follows the names a Library look renamed, on the change and on its revert, and shows before any pair is picked', async () => {
  const { screensOf } = await import('../src/app/preview-roles.ts')
  const starter = JSON.parse((await import('node:fs')).readFileSync(new URL('../.declar/system.json', import.meta.url), 'utf8')) as System
  const color = (hex: string) => ({ type: 'color' as const, value: { colorSpace: 'srgb', components: [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), hex }, description: '' })
  const app = { ...starter, components: {}, tokens: { background: color('#ffffff'), foreground: color('#111111'), primary: color('#222222'), accent: color('#f1f1f1') } } as unknown as System
  const token = (id: string, value: unknown) => ({ kind: 'token' as const, id, value })
  const pair = (pick: 'use' | 'keep') => ({ app: 'primary', incoming: 'button.main', by: 'role' as const, reason: '', pick, elsewhere: [], look: { app: { text: '' }, incoming: { text: '' } } })
  const taken = (pick: 'use' | 'keep') => ({ kind: 'move-in' as const, from: 'Other', pairs: [pair(pick)], added: [], left: [] })
  const use = { changes: [token('button.main', color('#1f883d')), token('primary', null)], before: [null, app.tokens.primary], origin: taken('use') } as never
  const button = (side?: Record<string, string>) => side?.['--p-primary'].toLowerCase()
  assert.equal(button(screensOf(app, use)?.after), '#1f883d')
  const applied = { ...app, tokens: { ...app.tokens, 'button.main': color('#1f883d') } as Record<string, unknown> }
  delete applied.tokens.primary
  const revert = { changes: [token('primary', app.tokens.primary), token('button.main', null)], before: [null, color('#1f883d')] } as never
  const back = screensOf(applied as never, revert, { reverted: taken('use') as never })
  assert.deepEqual([button(back?.now), button(back?.after)], ['#1f883d', '#222222'])
  const keep = { changes: [token('button.main', color('#1f883d'))], before: [null], origin: taken('keep') } as never
  assert.equal(screensOf(app, keep), undefined)
  assert.equal(button(screensOf(app, keep, { always: true })?.after), '#222222')
  // What the look only adds never draws in the app's place (Vic: borders darkened with every row on Keep)
  const adds = { changes: [token('outline', color('#000000')), token('surface', color('#000000'))], before: [null, null], origin: { ...taken('keep'), added: ['outline', 'surface'] } } as never
  const still = screensOf({ ...app, tokens: { ...app.tokens, border: color('#eeeeee') } } as never, adds, { always: true })
  assert.deepEqual(still?.after, still?.now)
  // The undo of a whole look (Mina): primary before accent, whatever their order; and none when the undo leaves no system
  const all = { ...app, tokens: { accent: color('#f1f1f1'), background: color('#ffffff'), foreground: color('#111111'), primary: color('#222222') } } as never
  const other = { accent: '#eeeeee', background: '#fefefe', foreground: '#121212', primary: '#333333' }
  const undo = (to: (id: keyof typeof other) => unknown) => ({ changes: (Object.keys(other) as (keyof typeof other)[]).map(id => token(id, to(id))), before: [null, null, null, null] }) as never
  assert.equal(button(screensOf(all, undo(id => color(other[id])))?.now), '#222222')
  assert.equal(screensOf(all, undo(() => null)), undefined)
})
