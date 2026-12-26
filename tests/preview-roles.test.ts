// Preview's role rule (design questions 17 Dec 13:10): which token fills each part of the sample screens
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { System } from '../shared/system.ts'
import { matchesPattern, onFor, previewRoles, lightDark, screensOf } from '../src/app/preview-roles.ts'

const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const color = (h: string, dark?: string) => ({ type: 'color', value: hex(h), ...(dark ? { modes: { Dark: hex(dark) } } : {}), description: '' })
const px = (value: number, unit = 'px') => ({ type: 'dimension', value: { value, unit }, description: '' })
const system = (tokens: Record<string, unknown>, modes?: string[]) => ({ version: 2, name: 't', description: '', modes, components: {}, guidelines: {}, tokens }) as unknown as System

test('names match as words: camelCase and - _ / are separators, a one-word pattern only at the top or under color', () => {
  assert.ok(matchesPattern('primary-foreground', 'primary.foreground'))
  assert.ok(matchesPattern('primaryForeground', 'primary.foreground'))
  assert.ok(matchesPattern('color.surface.canvas', 'surface.canvas'))
  assert.ok(matchesPattern('colors.primary', 'primary'))
  assert.ok(matchesPattern('primary', 'primary'))
  assert.ok(!matchesPattern('ink.primary', 'primary'))
  assert.ok(!matchesPattern('brand.colors.primary', 'primary'))
})

test('the first pattern that matches wins, then the first token in the file', () => {
  const roles = previewRoles(system({
    'ink.primary': color('#1D211F'), foreground: color('#000000'), 'text.primary': color('#111111'),
    'surface.panel': color('#FFFFFF'), card: color('#FAFAFA'), 'brand.primary': color('#E8693F'), 'action.primary': color('#304EE2')
  }))
  assert.equal(roles.colors.ink, 'foreground')
  assert.equal(roles.colors.panel, 'card')
  assert.equal(roles.colors.primary, 'action.primary')
  assert.equal(roles.colors.canvas, undefined)
})

test('the frame systems fill the roles the frames draw', () => {
  const full = previewRoles(system({
    'surface.canvas': color('#F8F7F4'), 'surface.panel': color('#FFFFFF'), 'surface.quiet': color('#F0EFE9'), 'surface.hover': color('#F2F2ED'),
    'ink.primary': color('#1D211F'), 'ink.muted': color('#626961'), 'line.subtle': color('#E7E6DF'), 'action.primary': color('#304EE2'),
    'action.soft': color('#EEF0FF'), 'action.text': color('#2D47BD'), 'feedback.success': color('#26714B'), 'feedback.danger': color('#A12F3C'),
    'font.ui': { type: 'fontFamily', value: 'Geist', description: '' }, 'font.code': { type: 'fontFamily', value: 'Geist Mono', description: '' },
    'radius.control': px(8), 'radius.panel': px(12), 'border.2': px(2),
    'spacing.1': px(4), 'spacing.2': px(8), 'spacing.3': px(12), 'spacing.4': px(16), 'spacing.6': px(24)
  }))
  assert.deepEqual(full.colors, { canvas: 'surface.canvas', panel: 'surface.panel', quiet: 'surface.quiet', hover: 'surface.hover', ink: 'ink.primary', muted: 'ink.muted',
    line: 'line.subtle', primary: 'action.primary', soft: 'action.soft', atext: 'action.text', ok: 'feedback.success', bad: 'feedback.danger' })
  assert.equal(full.font, 'font.ui')
  assert.deepEqual(full.corners, ['radius.control', 'radius.panel'])
  assert.deepEqual(full.gaps, ['spacing.1', 'spacing.2', 'spacing.3', 'spacing.4', 'spacing.6'])
  const few = previewRoles(system({ 'brand.primary': color('#E8693F') }))
  assert.deepEqual(few, { colors: { primary: 'brand.primary' }, font: undefined, corners: undefined, gaps: undefined })
})

test('each slot takes the nearest size, a tie goes to the smaller, and one token may fill two slots', () => {
  const roles = previewRoles(system({ 'space.a': px(6), 'space.b': px(10), 'space.c': px(1.5, 'rem'), 'radius.s': px(10) }))
  // 4: a · 8: a and b both 2 off, the smaller wins · 12: b · 16: b (6 off) before c (8 off) · 24: c (1.5rem)
  assert.deepEqual(roles.gaps, ['space.a', 'space.a', 'space.b', 'space.b', 'space.c'])
  assert.deepEqual(roles.corners, ['radius.s', 'radius.s'])
})

test('On primary with no token is white or black, whichever contrasts more with Primary', () => {
  const s = system({ a: color('#304EE2'), b: color('#E8693F') })
  assert.equal(onFor(s, 'a'), '#FFFFFF')
  assert.equal(onFor(s, 'b'), '#000000')
})

test('a system follows Declar’s appearance only when its modes name light and dark', () => {
  assert.deepEqual(lightDark(system({}, ['Light', 'Dark'])), { light: 'Light', dark: 'Dark' })
  assert.deepEqual(lightDark(system({}, ['Day light', 'Night dark'])), { light: 'Day light', dark: 'Night dark' })
  assert.equal(lightDark(system({}, ['Default', 'Compact'])), undefined)
})

test('a real system (my-system-17, QA 17 Dec) fills every role in Light and Dark, and every text role reads at 4.5:1 on its surface', async () => {
  const { readFileSync } = await import('node:fs')
  const { contrastRatio, over } = await import('../shared/contrast.ts')
  const { previewColors, colorRoles } = await import('../src/app/preview-roles.ts')
  // As it lands now: the draft pass gives feedback.error and feedback.info a passing step (card 17 Dec 14:48), and the
  // 14:50 patterns map feedback.error to Danger
  const { fixDraftContrast } = await import('../shared/check.ts')
  const { applyChanges, validateSystem } = await import('../shared/system.ts')
  const raw = validateSystem(JSON.parse(readFileSync(new URL('./fixtures/preview/my-system-17.json', import.meta.url), 'utf8')))
  const s = applyChanges(raw, fixDraftContrast(raw, [], { every: true })) as System
  const roles = previewRoles(s)
  assert.equal(roles.colors.bad, 'feedback.error')
  const rgba = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).concat(hex.length > 7 ? parseInt(hex.slice(7, 9), 16) / 255 : 1) as [number, number, number, number]
  for (const [mode, dark] of [['Light', false], ['Dark', true]] as const) {
    const c = previewColors(s, roles, mode, dark)
    for (const role of colorRoles) assert.match(c[role], /^#[0-9A-F]{6}([0-9A-F]{2})?$/, mode + ' ' + role)
    const panel = over(rgba(c.panel), rgba(c.canvas)), soft = over(rgba(c.soft), panel)
    const pairs: [string, ReturnType<typeof rgba>, ReturnType<typeof rgba>][] = [['ink on panel', rgba(c.ink), panel], ['quiet text on panel', rgba(c.muted), panel],
      ['on primary', rgba(c.on), rgba(c.primary)], ['selected text on panel', rgba(c.atext), panel], ['selected text on selected', rgba(c.atext), soft],
      ['success on panel', rgba(c.ok), panel], ['danger on panel', rgba(c.bad), panel]]
    for (const [name, fg, bg] of pairs) assert.ok(contrastRatio(fg, bg) >= 4.5, mode + ' ' + name + ' ' + contrastRatio(fg, bg).toFixed(2))
  }
})

test('the 14:50 additions: a Declar-made system maps quiet text, lines and danger', () => {
  const named = (keys: string[]) => system(Object.fromEntries(keys.map(key => [key, color('#777777')])))
  const sys = named(['surface.page', 'ink.primary', 'ink.secondary', 'line.default', 'feedback.error'])
  const { colors } = previewRoles(sys)
  assert.equal(colors.muted, 'ink.secondary')
  assert.equal(colors.line, 'line.default')
  assert.equal(colors.bad, 'feedback.error')
  // status.error too; "error" alone still only at the top level
  assert.equal(previewRoles(named(['status.error'])).colors.bad, 'status.error')
  assert.equal(previewRoles(named(['alert.error'])).colors.bad, undefined)
})

test('unused tokens leaving the system draw no Now and After: nothing looks different (sc-fix-unused)', () => {
  const held = system({ canvas: color('#FFFFFF'), ink: color('#111111'), primary: color('#304EE2'), 'ink.2': color('#666666') })
  const gone = (...ids: string[]) => ({ changes: ids.map(id => ({ kind: 'token' as const, id, value: null })), before: ids.map(id => held.tokens[id]) })
  assert.equal(screensOf(held, gone('primary', 'ink.2')), undefined)
  // Beside a color that does move, only the color that moves is drawn
  const both = gone('ink.2')
  const change = { changes: [...both.changes, { kind: 'token' as const, id: 'primary', value: color('#AA0000') }], before: [...both.before, held.tokens.primary], origin: { kind: 'check' } }
  const screens = screensOf(held, change as never)
  assert.ok(screens && screens.now['--p-primary'] !== screens.after['--p-primary'])
})
