import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { contrastPairs, contrastRatio, measure, ratioText, roleOf, toRgba } from '../shared/contrast.ts'
import { hexColor, validateSystem, emptySystem } from '../shared/system.ts'

const rgba = (hex: string) => toRgba(hexColor(hex))!

test('black on white is 21 and a color on itself is 1', () => {
  assert.equal(contrastRatio(rgba('#000000'), rgba('#ffffff')).toFixed(2), '21.00')
  assert.equal(contrastRatio(rgba('#336699'), rgba('#336699')).toFixed(2), '1.00')
})

test('matches the WCAG reference values', () => {
  // #777777 on white is the classic 4.48 that misses AA; #767676 is the lightest gray that passes
  assert.equal(contrastRatio(rgba('#777777'), rgba('#ffffff')).toFixed(2), '4.48')
  assert.equal(contrastRatio(rgba('#767676'), rgba('#ffffff')).toFixed(2), '4.54')
  assert.equal(contrastRatio(rgba('#ffffff'), rgba('#767676')).toFixed(2), '4.54')
})

test('a ratio is shown rounded down, so a near miss never reads as a pass', () => {
  assert.equal(ratioText(4.4999), '4.4')
  assert.equal(ratioText(4.5), '4.5')
  assert.equal(ratioText(21), '21.0')
})

test('levels: text AA at 4.5 and AAA at 7, a ring AA at 3, and AAA projects need 7', () => {
  assert.deepEqual(measure(7, 'text'), { ratio: 7, pass: true, level: 'AAA' })
  assert.equal(measure(4.5, 'text').level, 'AA')
  assert.equal(measure(4.49, 'text').level, 'Fails')
  assert.equal(measure(3, 'ring').level, 'AA')
  assert.equal(measure(2.9, 'ring').level, 'Fails')
  assert.equal(measure(5, 'text', 'AAA').level, 'Fails')
})

test('a translucent foreground is measured as it lies on the surface', () => {
  const half = toRgba({ colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.5 })!
  const solid = rgba('#808080')
  assert.ok(Math.abs(contrastRatio(half, rgba('#ffffff')) - contrastRatio(solid, rgba('#ffffff'))) < 0.05)
})

test('other color spaces convert to sRGB', () => {
  assert.deepEqual(toRgba({ colorSpace: 'hsl', components: [0, 100, 50] })!.map(n => Math.round(n * 255)), [255, 0, 0, 255])
  const white = toRgba({ colorSpace: 'oklch', components: [1, 0, 0] })!
  assert.ok(white.slice(0, 3).every(n => Math.abs(n - 1) < 0.001))
  const p3 = toRgba({ colorSpace: 'display-p3', components: [1, 1, 1] })!
  assert.ok(p3.slice(0, 3).every(n => Math.abs(n - 1) < 0.001))
  assert.equal(toRgba({ colorSpace: 'rec2020', components: [0, 0, 0] }), undefined)
})

test('text, surface and focus-ring roles come from the names', () => {
  const color = { type: 'color' as const, value: hexColor('#000000'), description: '' }
  assert.equal(roleOf('surface.panel', color), 'surface')
  assert.equal(roleOf('ink.muted', color), 'text')
  // Role words are matched as words, after camelCase and before a trailing number (follow-ups (d), 14 Dec 00:15)
  assert.equal(roleOf('card-foreground', color), 'text')
  assert.equal(roleOf('colorNeutralForeground1', color), 'text')
  assert.equal(roleOf('card.foreground', color), 'text')
  assert.equal(roleOf('action.focus', color), 'ring')
  assert.equal(roleOf('gray.500', color), undefined)
  assert.equal(roleOf('surface.panel', { type: 'dimension', value: { value: 1, unit: 'px' }, description: '' }), undefined)
})

test('pairs are measured in every mode, following aliases and mode values', () => {
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const system = validateSystem({
    ...emptySystem('Test'), modes: ['Light', 'Dark'], contrast: 'AA',
    tokens: {
      'surface.panel': { ...color('#ffffff'), modes: { Dark: hexColor('#111111') } },
      'ink.primary': { ...color('#111111'), modes: { Dark: hexColor('#eeeeee') } },
      'ink.faint': { ...color('#bbbbbb'), modes: { Dark: hexColor('#333333') } },
      'action.primary': color('#304ee2'),
      'action.focus': { type: 'color', value: '{action.primary}', description: '' }
    }
  })
  const pairs = contrastPairs(system)
  assert.deepEqual(pairs.map(p => p.fg + ' on ' + p.bg), ['action.focus on surface.panel', 'ink.primary on surface.panel', 'ink.faint on surface.panel'])
  const [focus, primary, faint] = pairs
  assert.equal(focus.kind, 'ring'); assert.equal(focus.need, 3)
  assert.equal(focus.modes.Light!.level, 'AA')
  assert.equal(focus.modes.Dark!.level, 'Fails')
  assert.equal(primary.modes.Light!.level, 'AAA'); assert.equal(primary.modes.Dark!.level, 'AAA')
  assert.equal(faint.modes.Light!.level, 'Fails'); assert.equal(faint.modes.Dark!.level, 'Fails')
})

// The pairs Contrast checks (build questions "Contrast pairs", answered 13 Dec 19:35): one function for the Contrast view, Check
// and the references draft
test('Contrast pairs by role: text on surfaces, on-tokens on the fills they name, never a same-value pair', async () => {
  const { draftContrastNote: contrastNote } = await import('../shared/check-run.ts')
  const { applyChanges } = await import('../shared/system.ts')
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  // The references draft of b1-rerun-02fd62c, in its own names
  const draft = validateSystem({ ...emptySystem('Draft'), tokens: {
    'surface.page': color('#ffffff'), 'surface.raised': color('#ffffff'), 'surface.sunken': color('#f5f5f5'),
    'ink.primary': color('#0a0a0a'), 'ink.onAction': color('#ffffff'),
    'action.primary': color('#3d46c2'), 'action.accent': color('#5e6dee'), 'action.text': color('#3d46c2'),
    'feedback.warning': color('#e15100'), 'feedback.warningSoft': color('#fdeee6'), 'line.default': color('#e3e3e3')
  } })
  const pairs = contrastPairs(draft).map(pair => pair.fg + ' on ' + pair.bg)
  assert.ok(!pairs.some(pair => pair.startsWith('ink.onAction on surface.')), 'an on-token never sits on the page')
  assert.deepEqual(pairs.filter(pair => pair.startsWith('ink.onAction')), ['ink.onAction on action.primary', 'ink.onAction on action.accent'])
  assert.ok(pairs.includes('feedback.warning on surface.page') && pairs.includes('action.text on surface.page'))
  assert.ok(!pairs.some(pair => /warningSoft|line\.default/.test(pair)), 'fills and lines are not text')
  assert.match(contrastNote(draft), /feedback\.warning on surface\.page is 3\.9, below 4\.5 for text/)
  assert.doesNotMatch(contrastNote(draft), /1\.0/)
  // Starter: its four inks on its four surfaces
  const { starterSystem } = await import('../shared/starter.ts')
  assert.equal(contrastPairs(starterSystem).length, 16)
  // SDS (figma/sds tokens.json): text on its own backgrounds; on-brand only on the brand fills, which aren't surfaces
  const { readTokensFile } = await import('../shared/figma.ts')
  const { readFileSync } = await import('node:fs')
  const read = readTokensFile({ name: 'tokens.json', text: readFileSync(new URL('./fixtures/figma/sds/tokens.json', import.meta.url), 'utf8') })
  const sds = applyChanges(emptySystem('SDS'), [{ kind: 'modes', id: 'modes', value: read.modes }, ...Object.entries(read.tokens).map(([id, value]) => ({ kind: 'token', id, value }))] as never)
  const sdsPairs = contrastPairs(sds)
  // Overlays (Background.Utilities.Scrim, Blanket, Overlay) are not surfaces text is read on (follow-ups, 13 Dec 20:15)
  // and hover, active and pressed fills carry no text (follow-ups (b), 14 Dec 00:15): 318 pairs before that rule
  // and on-X text whose X names fills goes only on them (family rule, 00:25): text-on-overlay on overlay, text-on-measurement on
  // measurement; 168 before
  // and on-X text also goes on its named fill's hover state (00:50, 5: a state fill pairs with its own text): 162 before
  // 252 before role-first names took the next segment as their family (01:10): color.text.danger.* goes on danger fills only
  assert.equal(sdsPairs.length, 189)
  assert.ok(!sdsPairs.some(pair => pair.fg === 'color.text.danger.default' && pair.bg === 'color.background.default.default'))
  assert.ok(sdsPairs.some(pair => pair.fg === 'color.text.danger.on-danger' && pair.bg === 'color.background.danger.hover'))
  // global text never goes on a hover, active or pressed fill
  assert.ok(!sdsPairs.some(pair => /^color\.text\.default\./.test(pair.fg) && /(^|[^a-z])(hover|active|pressed)/i.test(pair.bg)))
  assert.ok(!sdsPairs.some(pair => /scrim|blanket|overlay/.test(pair.bg) && !/text-on-overlay/.test(pair.fg)))
  assert.deepEqual(sdsPairs.filter(pair => /text-on-(overlay|measurement)/.test(pair.fg)).map(pair => pair.bg), ['color.background.utilities.overlay', 'color.background.utilities.measurement'])
  assert.deepEqual([...new Set(sdsPairs.filter(pair => pair.fg === 'color.text.brand.on-brand').map(pair => pair.bg))], ['color.background.brand.default', 'color.background.brand.hover', 'color.background.brand.secondary', 'color.background.brand.secondary-hover', 'color.background.brand.tertiary', 'color.background.brand.tertiary-hover'])
  assert.ok(!sdsPairs.some(pair => pair.fg === 'color.text.default.default' && pair.bg.startsWith('color.background.brand.')))
  // Primer: the frame's pairs, measured as drawn (fgColor/muted on bgColor/default: 6.1 Light, 5.1 Dark dimmed); onEmphasis
  // on the emphasis fills only; a component's text on its own background in the same state
  process.env.DECLAR_LIBRARY_OFFLINE = '1'
  const primer = (await import('../scripts/library/primer.ts')).convert().system
  const primerPairs = contrastPairs(primer)
  const muted = primerPairs.find(pair => pair.fg === 'fgColor.muted' && pair.bg === 'bgColor.default')!
  assert.deepEqual([ratioText(muted.modes.Light!.ratio), ratioText(muted.modes['Dark dimmed']!.ratio)], ['6.1', '5.1'])
  assert.ok(primerPairs.filter(pair => pair.fg === 'fgColor.onEmphasis').every(pair => /(^|\.)bgColor(\.\w+)?\.emphasis$/.test(pair.bg)))
  assert.ok(primerPairs.some(pair => pair.fg === 'button.danger.fgColor.rest' && pair.bg === 'button.danger.bgColor.rest'))
  // rest text goes on its family's hover fill only when the family has no hover text (01:22, b): control has none, button.danger has
  assert.ok(primerPairs.some(pair => pair.fg === 'control.fgColor.rest' && pair.bg === 'control.bgColor.hover'))
  assert.ok(!primerPairs.some(pair => pair.fg === 'button.danger.fgColor.rest' && /^button\.danger\.bgColor\.(hover|active)$/.test(pair.bg)))
  assert.ok(!primerPairs.some(pair => /disabled/.test(pair.fg)), 'disabled text is exempt')
  // 508 before hover, active and pressed fills stopped carrying text (follow-ups (b), 14 Dec 00:15)
  // 455 before the family rule (00:25): card.bgColor and page.header.bgColor are family fills with no text of their family
  // 421 before Primer's own oracle (192 pairs, borders and focus outlines included) and state fills of a family (00:50)
  // 682 before role-first names took the next segment as their family (01:10)
  // 379 before rest text stayed off state fills its family has text for (01:22, b)
  // 328 before a role-first family with no fill of its own went global (14 Dec 15:30): fgColor.link, with no link fill, now goes
  // on the page's plain fills as quiet pairs (link text on bgColor.default, .muted, .inset)
  // 339 while bgColor.transparent (alpha 0 in every mode) was paired; a fill with alpha 0 isn't measured (14 Dec 16:20)
  // button.invisible.bgColor.rest is alpha 0 too, so its rest text is no longer measured on it
  assert.equal(primerPairs.length, 330)
  assert.deepEqual(primerPairs.filter(pair => pair.fg === 'fgColor.link').map(pair => pair.bg + (pair.confirmed ? '' : ' (quiet)')).sort(), ['bgColor.default (quiet)', 'bgColor.inset (quiet)', 'bgColor.muted (quiet)'])
  // global text never goes on a hover, active or pressed fill
  assert.ok(!primerPairs.some(pair => /^fgColor\./.test(pair.fg) && /(^|[^a-z])(hover|active|pressed)/i.test(pair.bg)))
})

test('a description that says disabled or decorative exempts a token; nothing else does', () => {
  const color = (hex: string, description = '') => ({ type: 'color' as const, value: hexColor(hex), description })
  const system = validateSystem({ ...emptySystem('Exempt'), tokens: {
    'surface.page': color('#ffffff'), 'ink.faint': color('#eeeeee'), 'ink.rule': color('#eeeeee', 'Decorative use only'), 'ink.disabled': color('#eeeeee')
  } })
  assert.deepEqual(contrastPairs(system).map(pair => pair.fg), ['ink.faint'])
})

test('Inverse text goes only on inverse fills, and on-color text only on colored fills (build questions, "Contrast: on-color and inverse text")', () => {
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const system = validateSystem({ ...emptySystem('Carbon-like'), contrast: 'AA', tokens: {
    'background': color('#ffffff'), 'background-inverse': color('#393939'), 'layer-selected-inverse': color('#161616'), 'background-brand': color('#0f62fe'),
    'button-primary': color('#0f62fe'), 'support-error': color('#da1e28'), 'field-01': color('#f4f4f4'), 'border-interactive': color('#0f62fe'), 'icon-on-color': color('#ffffff'),
    'text-primary': color('#161616'), 'text-inverse': color('#ffffff'), 'text-on-color': color('#ffffff'), 'text-on-brand': color('#ffffff')
  } })
  const pairs = contrastPairs(system).map(pair => pair.fg + ' on ' + pair.bg)
  const of = (fg: string) => pairs.filter(pair => pair.startsWith(fg + ' on ')).map(pair => pair.slice(fg.length + 4)).sort()
  // 1. Inverse text only on fills named inverse; plain text never on them
  assert.deepEqual(of('text-inverse'), ['background-inverse', 'layer-selected-inverse'])
  assert.ok(!of('text-primary').some(bg => /inverse/.test(bg)))
  // 2. on-color names no fill: only colored fills, never background, layer, field, text, icon or border tokens
  assert.deepEqual(of('text-on-color'), ['background-brand', 'button-primary', 'support-error'])
  // An on-X whose X names a fill keeps the pairs it had: rule 2 is only for an X that names no fill
  assert.ok(of('text-on-brand').includes('background-brand') && !of('text-on-brand').includes('button-primary'))
})

test('Contrast follow-ups (14 Dec 00:15): layer, field and surface beat a colored word; hover, active and pressed fills carry no text; trailing numbers drop', () => {
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const system = validateSystem({ ...emptySystem('Carbon-like'), contrast: 'AA', tokens: {
    'background': color('#ffffff'), 'background-brand': color('#0f62fe'), 'layer-accent-01': color('#e0e0e0'), 'field-brand': color('#0f62fe'),
    'background-hover': color('#e8e8e8'), 'background-active': color('#c6c6c6'), 'button-primary-pressed': color('#002d9c'), 'background-selected': color('#e0e0e0'),
    'text-primary': color('#161616'), 'text-on-color': color('#ffffff'), 'text-placeholder': color('#a8a8a8')
  } })
  const pairs = contrastPairs(system).map(pair => pair.fg + ' on ' + pair.bg)
  const of = (fg: string) => pairs.filter(pair => pair.startsWith(fg + ' on ')).map(pair => pair.slice(fg.length + 4)).sort()
  // (a) layer-accent-01 and field-brand are plain; background-brand stays colored
  assert.deepEqual(of('text-on-color'), ['background-brand'])
  // (b) transient fills are never paired with text; selected stays a surface
  // (background-brand belongs to text-on-color, 14 Dec 00:18)
  assert.deepEqual(of('text-primary'), ['background', 'background-selected', 'field-brand', 'layer-accent-01'])
  // (c) a placeholder is a real finding
  assert.ok(of('text-placeholder').includes('background'))
  // (d) a trailing number drops before a role word is matched
  assert.equal(roleOf('colorNeutralBackground2', color('#ffffff')), 'surface')
  assert.equal(roleOf('Color.Background.Default2', color('#ffffff')), 'surface')
})

test('A colored fill an on-token covers belongs to it: plain text pairs with it only when no on-token covers it (14 Dec 00:18)', () => {
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const tokens = { 'background': color('#ffffff'), 'background-brand': color('#0f62fe'), 'text-primary': color('#161616') }
  const pairs = (extra: Record<string, unknown>) => contrastPairs(validateSystem({ ...emptySystem('C'), contrast: 'AA', tokens: { ...tokens, ...extra } })).map(pair => pair.fg + ' on ' + pair.bg)
  assert.ok(!pairs({ 'text-on-color': color('#ffffff') }).includes('text-primary on background-brand'))
  assert.ok(pairs({ 'text-on-color': color('#ffffff') }).includes('text-on-color on background-brand'))
  assert.ok(pairs({}).includes('text-primary on background-brand'))
})

test('The family rule (14 Dec 00:25): text pairs only with fills of its own family; the empty family is global', () => {
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const fluent = validateSystem({ ...emptySystem('Fluent-like'), contrast: 'AA', tokens: {
    colorNeutralBackground1: color('#ffffff'), colorNeutralBackground1Selected: color('#ebebeb'), colorNeutralBackground1Hover: color('#f5f5f5'),
    colorNeutralBackgroundInverted: color('#292929'), colorBrandBackground: color('#0f6cbd'), colorBrandBackgroundInverted: color('#ffffff'),
    colorPaletteRedBackground1: color('#fdf6f6'), colorNeutralBackgroundDisabled: color('#f0f0f0'),
    colorNeutralForeground1: color('#242424'), colorNeutralForeground1Selected: color('#242424'), colorNeutralForeground1Hover: color('#242424'),
    colorNeutralForegroundInverted: color('#ffffff'), colorNeutralForegroundOnBrand: color('#ffffff'), colorPaletteRedForeground1: color('#bc2f32'),
    colorNeutralStrokeFocus2: color('#000000')
  } })
  const pairs = contrastPairs(fluent).map(pair => pair.fg + ' on ' + pair.bg)
  const of = (fg: string) => pairs.filter(pair => pair.startsWith(fg + ' on ')).map(pair => pair.slice(fg.length + 4)).sort()
  // the prefix "color" every token shares drops; Neutral text on Neutral fills, never on Brand, PaletteRed or a disabled fill
  // a family's rest text also goes on its own hover fill (00:50, 5, revising (b))
  assert.deepEqual(of('colorNeutralForeground1'), ['colorNeutralBackground1', 'colorNeutralBackground1Hover', 'colorNeutralBackground1Selected'])
  // a family's text in a state goes on its fill in that state, hover too (00:50, 5)
  assert.deepEqual(of('colorNeutralForeground1Selected'), ['colorNeutralBackground1Selected'])
  assert.deepEqual(of('colorNeutralForeground1Hover'), ['colorNeutralBackground1Hover'])
  assert.deepEqual(of('colorPaletteRedForeground1'), ['colorPaletteRedBackground1'])
  // Fluent spells inverse "inverted", and inverse text keeps to its family; on-X goes only on the fills X names
  assert.deepEqual(of('colorNeutralForegroundInverted'), ['colorNeutralBackgroundInverted'])
  assert.deepEqual(of('colorNeutralForegroundOnBrand'), ['colorBrandBackground'])

  const carbon = validateSystem({ ...emptySystem('Carbon-like'), contrast: 'AA', tokens: {
    'background': color('#ffffff'), 'layer-01': color('#f4f4f4'), 'background-brand': color('#0f62fe'), 'tag-background-red': color('#ffd7d9'),
    'chat-prompt-background': color('#ffffff'), 'text-primary': color('#161616'), 'chat-prompt-text': color('#161616'), 'focus': color('#0f62fe')
  } })
  const cpairs = contrastPairs(carbon).map(pair => pair.fg + ' on ' + pair.bg)
  const cof = (fg: string) => cpairs.filter(pair => pair.startsWith(fg + ' on ')).map(pair => pair.slice(fg.length + 4)).sort()
  // a family fill with no text of its family (tag-background-red) isn't paired; chat-prompt text goes on chat-prompt fills
  assert.deepEqual(cof('text-primary'), ['background', 'background-brand', 'layer-01'])
  assert.deepEqual(cof('chat-prompt-text'), ['chat-prompt-background'])
  assert.ok(!cpairs.some(pair => pair.endsWith(' on tag-background-red')))
  // the focus ring pairs only with global plain fills
  assert.deepEqual(cof('focus'), ['background', 'layer-01'])
})

test('Primer\'s own contrast config (192 pairs) is made, confirmed, and measured at 7 and 4.5 in high-contrast themes (14 Dec 00:50)', async () => {
  const { readFileSync } = await import('node:fs')
  process.env.DECLAR_LIBRARY_OFFLINE = '1'
  const primer = (await import('../scripts/library/primer.ts')).convert().system
  const oracle = JSON.parse(readFileSync(new URL('../scripts/library/primer-contrast.json', import.meta.url), 'utf8'))
  const all = [...oracle.sets.base, ...oracle.sets.display, ...oracle.sets.dimmed]
  assert.equal(all.length, 192)
  // the Library build stores them with the system (01:10), and they are the confirmed set: nothing else is
  assert.equal(primer.contrastPairs!.pairs.length, 192)
  const byDash = new Map(Object.keys(primer.tokens).map(key => [key.replace(/\./g, '-'), key]))
  const pairs = contrastPairs(primer)
  const found = (fg: string, bg: string) => pairs.find(pair => pair.fg === byDash.get(fg) && pair.bg === byDash.get(bg))
  for (const pair of all) assert.ok(found(pair.fg, pair.bg)?.confirmed, pair.fg + ' on ' + pair.bg)
  assert.equal(pairs.filter(pair => pair.confirmed).length, 192)
  // without its own pairs, the same tokens are confirmed by Declar's rules
  assert.ok(contrastPairs({ ...primer, contrastPairs: undefined }).filter(pair => pair.confirmed).length > 192)
  assert.equal(found('display-blue-borderColor-emphasis', 'bgColor-default')!.kind, 'border')
  assert.equal(found('focus-outlineColor', 'bgColor-inset')!.kind, 'ring')
  const muted = found('fgColor-muted', 'bgColor-default')!
  assert.equal(muted.need, 4.5)
  assert.equal(muted.modes['Light high contrast']!.pass, muted.modes['Light high contrast']!.ratio >= 7)
})

test('Only confirmed pairs are findings; failing pairs Declar couldn\'t confirm go on one quiet line (14 Dec 00:52)', async () => {
  const { check } = await import('../shared/check.ts')
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const system = validateSystem({ ...emptySystem('Quiet'), contrast: 'AA', tokens: {
    'background': color('#ffffff'), 'background-brand': color('#a0b4ff'), 'text-primary': color('#999999')
  } })
  const pairs = contrastPairs(system)
  // global text on a global plain fill is confirmed; on an uncovered colored fill it is not
  assert.ok(pairs.find(pair => pair.bg === 'background')!.confirmed)
  assert.ok(!pairs.find(pair => pair.bg === 'background-brand')!.confirmed)
  const run = check(system, [])
  assert.deepEqual(run.findings.filter(f => f.kind === 'contrast').flatMap(f => f.pairs!.map(p => p.bg)), ['background'])
  assert.deepEqual(run.unconfirmed!.map(q => q.fg + ' on ' + q.bg), ['text-primary on background-brand'])
})

test('Role-first names take the next segment as their family; default, muted, subtle and inset there are global (14 Dec 01:10)', () => {
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const system = validateSystem({ ...emptySystem('Roles'), tokens: {
    'fgColor.default': color('#111111'), 'fgColor.danger': color('#b00020'),
    'bgColor.default': color('#ffffff'), 'bgColor.muted': color('#f4f4f4'), 'bgColor.danger.muted': color('#ffe5e5')
  } })
  const of = (fg: string) => contrastPairs(system).filter(pair => pair.fg === fg).map(pair => pair.bg).sort()
  assert.deepEqual(of('fgColor.default'), ['bgColor.default', 'bgColor.muted'])
  assert.deepEqual(of('fgColor.danger'), ['bgColor.danger.muted'])
})

test('An oracle says which pairs are confirmed, not which themes are exempt: every mode is measured (14 Dec 01:35)', async () => {
  const { check } = await import('../shared/check.ts')
  process.env.DECLAR_LIBRARY_OFFLINE = '1'
  const primer = (await import('../scripts/library/primer.ts')).convert().system
  const muted = contrastPairs(primer).find(pair => pair.fg === 'fgColor.muted' && pair.bg === 'bgColor.default')!
  assert.ok(muted.confirmed)
  assert.equal(ratioText(muted.modes['Dark dimmed']!.ratio), '5.1')
  // the stored pair keeps the themes Primer's config checks it in, and they hide nothing
  assert.ok(!primer.contrastPairs!.pairs.find(pair => pair.fg === 'fgColor.muted' && pair.bg === 'bgColor.default')!.modes!.includes('Dark dimmed'))
  const run = check(primer, [])
  assert.ok(run.findings.filter(f => f.kind === 'contrast').flatMap(f => f.pairs!).some(p => p.mode === 'Dark dimmed'))
})

test('Rest text goes on its family\'s state fill only when the family has no text in that state (14 Dec 01:22, b)', () => {
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const system = validateSystem({ ...emptySystem('States'), tokens: {
    'control.fgColor.rest': color('#111111'), 'control.bgColor.rest': color('#ffffff'), 'control.bgColor.hover': color('#eeeeee'),
    'danger.fgColor.rest': color('#b00020'), 'danger.fgColor.hover': color('#ffffff'), 'danger.bgColor.rest': color('#ffffff'), 'danger.bgColor.hover': color('#b00020')
  } })
  const of = (fg: string) => contrastPairs(system).filter(pair => pair.fg === fg).map(pair => pair.bg).sort()
  assert.deepEqual(of('control.fgColor.rest'), ['control.bgColor.hover', 'control.bgColor.rest'])
  assert.deepEqual(of('danger.fgColor.rest'), ['danger.bgColor.rest'])
  assert.deepEqual(of('danger.fgColor.hover'), ['danger.bgColor.hover'])
})

test('Ratios come from the source\'s own hex where its hsl is a rounded copy, and pass or fail on the unrounded ratio (14 Dec, Primer recompute)', async () => {
  const { check } = await import('../shared/check.ts')
  // Primer writes hsl(124 38.9 37.8) with hex #3b8640, the value its dark-dimmed.css ships: #ffffff on it is 4.4968, not 4.5037
  assert.equal(contrastRatio(toRgba({ colorSpace: 'hsl', components: [124, 38.9, 37.8], hex: '#3b8640' })!, toRgba({ colorSpace: 'hsl', components: [0, 0, 100], hex: '#ffffff' })!).toFixed(4), '4.4968')
  assert.equal(contrastRatio(toRgba({ colorSpace: 'hsl', components: [123.1, 36.8, 41], hex: '#428f46' })!, toRgba({ colorSpace: 'srgb', components: [1, 1, 1] })!).toFixed(4), '4.0007')
  // a hex that isn't that color (stale) is not used
  assert.equal(contrastRatio(toRgba({ colorSpace: 'hsl', components: [124, 38.9, 37.8], hex: '#000000' })!, toRgba({ colorSpace: 'srgb', components: [1, 1, 1] })!).toFixed(4), '4.5037')
  const color = (h: number, s: number, l: number, hex: string) => ({ type: 'color' as const, value: { colorSpace: 'hsl' as const, components: [h, s, l], hex }, description: '' })
  const system = validateSystem({ ...emptySystem('Edge'), tokens: { 'text': color(0, 0, 100, '#ffffff'), 'background': color(124, 38.9, 37.8, '#3b8640') } })
  const run = check(system, [])
  // 4.4968 fails 4.5, shown cut to 4.49
  assert.deepEqual(run.findings.filter(f => f.kind === 'contrast').flatMap(f => f.pairs!.map(p => p.ratio)), [4.49])
})

test('Fluent sanity: an Inverted fill takes only inverted text, and Static text and Static fills only pair with each other (founder recheck aab2974)', () => {
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const system = validateSystem({ ...emptySystem('Fluentish'), tokens: {
    colorNeutralForeground1: color('#242424'), colorNeutralForegroundOnBrand: color('#ffffff'), colorNeutralForegroundInverted: color('#ffffff'),
    colorNeutralForeground1Static: color('#242424'), colorNeutralForegroundStaticInverted: color('#ffffff'),
    colorNeutralBackground1: color('#ffffff'), colorNeutralBackgroundInverted: color('#292929'), colorNeutralBackgroundStatic: color('#333333'),
    colorBrandBackground: color('#0f6cbd'), colorBrandBackgroundInverted: color('#ffffff')
  } })
  const pairs = contrastPairs(system).filter(pair => pair.kind === 'text')
  assert.ok(!pairs.some(pair => pair.fg === 'colorNeutralForegroundOnBrand' && pair.bg === 'colorBrandBackgroundInverted'))
  assert.ok(pairs.filter(pair => /Inverted$/.test(pair.bg)).every(pair => /Inverted/.test(pair.fg)))
  assert.ok(pairs.filter(pair => /Static/.test(pair.fg) || /Static/.test(pair.bg)).every(pair => /Static/.test(pair.fg) && /Static/.test(pair.bg)))
  assert.ok(!pairs.some(pair => pair.fg === 'colorNeutralForeground1' && pair.bg === 'colorNeutralBackgroundStatic'))
})

test('Make it readable comes first on every contrast finding; Disabled only only on de-emphasized text; Check names a system\'s own pairs once (design, 14 Dec 01:47)', async () => {
  const { check, deEmphasized } = await import('../shared/check.ts')
  const { checkReply } = await import('../shared/check-run.ts')
  const system = validateSystem({ ...emptySystem('Starter'), tokens: {} })
  for (const name of ['fgColor.muted', 'text-subtle', 'placeholder', 'ink.4', 'colorNeutralForegroundDisabled']) assert.ok(deEmphasized(name, system), name)
  for (const name of ['fgColor.accent', 'fgColor.danger', 'fgColor.default', 'ink.1', 'link', 'text-primary']) assert.ok(!deEmphasized(name, system), name)
  process.env.DECLAR_LIBRARY_OFFLINE = '1'
  const primer = (await import('../scripts/library/primer.ts')).convert().system
  const run = check(primer, [])
  assert.deepEqual(run.oracle, { name: 'Primer', pairs: 192 })
  const reply = checkReply({ ...run, at: '', seconds: 0, revision: '', version: 2, fixes: {} })
  assert.equal(reply.text.split('Checked against Primer’s own 192 contrast pairs.').length, 2)
  assert.equal(check(validateSystem({ ...emptySystem('None'), tokens: {} }), []).oracle, undefined)
})

test('On-X names a fill only where a fill family exactly X exists: Fluent BrandForegroundOnLight never goes on PaletteLightGreen (founder recheck 9ca4a63)', () => {
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const system = validateSystem({ ...emptySystem('Fluentish'), tokens: {
    colorBrandForegroundOnLight: color('#0f6cbd'), colorNeutralForeground1: color('#242424'),
    colorNeutralBackground1: color('#ffffff'), colorPaletteLightGreenBackground1: color('#f2fbf2'), colorPaletteLightTealBackground2: color('#a6e9ed'),
    colorBrandBackground: color('#0f6cbd')
  } })
  const pairs = contrastPairs(system)
  assert.ok(!pairs.some(pair => pair.fg === 'colorBrandForegroundOnLight' && /PaletteLight/.test(pair.bg)), JSON.stringify(pairs.filter(pair => pair.fg === 'colorBrandForegroundOnLight').map(pair => pair.bg)))
})

test('Contrast is counted the same way in Check’s reply and the after-Apply line, and the after-Apply line names a system’s own pairs (founder recheck 9ca4a63)', async () => {
  const { checkedLine, checkReply, contrastFails } = await import('../shared/check-run.ts')
  const pair = (bg: string) => ({ fg: 'fgColor.accent', bg, mode: 'Dark dimmed', ratio: 3.8, needs: 4.5 })
  const findings = [
    { id: 'contrast|fgColor.accent', kind: 'contrast', area: 'Contrast', token: 'fgColor.accent', title: 'fgColor.accent too low on 2 surfaces in Dark dimmed', sub: 'Contrast · 3.8, text needs 4.5', pairs: [pair('bgColor.default'), pair('bgColor.muted')] },
    { id: 'contrast|fgColor.danger', kind: 'contrast', area: 'Contrast', token: 'fgColor.danger', title: 'fgColor.danger too low in Dark dimmed', sub: 'Contrast · 3.6, text needs 4.5', pairs: [{ ...pair('bgColor.default'), fg: 'fgColor.danger' }] },
    { id: 'dup|a', kind: 'duplicate', area: 'Color', title: 'a and b look the same', sub: '' }
  ] as never[]
  const modes = ['Light', 'Dark', 'Dark dimmed']
  assert.equal(contrastFails(findings, modes), '2 contrast findings, all in Dark dimmed')
  const oracle = { name: 'Primer', pairs: 192 }
  const reply = checkReply({ findings, clean: [], files: 0, tokens: 0, modes, oracle, at: '', seconds: 0, revision: '', version: 1, fixes: {} } as never).text
  // Past two findings the reply says what Fix all does, as sc-check-many draws it (design 4.4); the after-Apply line still counts
  assert.match(reply, /^3 findings, listed on the right\. Fix all drafts one change for every finding shown/)
  assert.equal(reply.split('Checked against Primer’s own 192 contrast pairs.').length, 2)
  const applied = checkedLine(findings, modes, oracle)
  assert.equal(applied, 'Checked it: 3 findings: 2 contrast, 1 duplicate. Checked against Primer’s own 192 contrast pairs.')
  assert.equal(checkedLine(findings, modes), 'Checked it: 3 findings: 2 contrast, 1 duplicate.')
})

test('Text levels after a role word are global, fills read by the same rule, and a recorded collection is not part of a name (14 Dec 15:30, 16:05): Lightspark’s Figma export', async () => {
  const { readFigma } = await import('../shared/figma.ts')
  const { applyChanges } = await import('../shared/system.ts')
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const file = (path: string) => readFileSync(new URL('./fixtures/figma/lightspark-origin/' + path, import.meta.url), 'utf8')
  const system = (folders: boolean) => {
    // Dropped as loose files (text.primary) or as its folders (origin/, primitives/: origin.text.primary)
    const read = readFigma([{ name: 'Light.tokens.json', text: file('origin/Light.tokens.json'), ...(folders ? { collection: 'origin' } : {}) },
      { name: 'Dark.tokens.json', text: file('origin/Dark.tokens.json'), ...(folders ? { collection: 'origin' } : {}) },
      { name: 'Value.tokens.json', text: file('primitives/Value.tokens.json'), ...(folders ? { collection: 'primitives' } : {}) }] as never)
    return applyChanges(emptySystem('Lightspark'), [{ kind: 'modes', id: 'modes', value: read.modes }, ...Object.entries(read.tokens).map(([id, value]) => ({ kind: 'token', id, value }))] as never)
  }
  const loose = contrastPairs(system(false)), folders = contrastPairs(system(true))
  // Dropped as Figma's zip (Export modes: origin.zip holds Light and Dark; server/figma.ts names the collection from the zip)
  const { decodeUploads } = await import('../server/figma.ts')
  const zip = (path: string) => ({ name: path.split('/').pop()!, path, data: readFileSync(new URL('./fixtures/figma/lightspark-origin/' + path, import.meta.url)).toString('base64') })
  const zipped = readFigma([...decodeUploads([zip('origin.zip')]).files, { name: 'Value.tokens.json', text: file('primitives/Value.tokens.json'), collection: 'primitives' }] as never)
  const fromZip = contrastPairs(applyChanges(emptySystem('Lightspark'), [{ kind: 'modes', id: 'modes', value: zipped.modes }, ...Object.entries(zipped.tokens).map(([id, value]) => ({ kind: 'token', id, value }))] as never))
  const named = (pairs: typeof loose) => pairs.map(pair => pair.fg + ' on ' + pair.bg + (pair.confirmed ? '' : ' (quiet)')).sort()
  // 0 before the text levels (text.primary read as the family "primary"); 352 before fills read by the same rule (16:05); a fill
  // family with no text of its own (handle, panel, control, track, neutral, alpha) is global (16:08)
  // 105 with border.control, the border that marks a control, on the 15 global surfaces (D134, sc-check-border)
  assert.equal(loose.length, 105)
  // Both routes give the same pairs: origin. is the recorded collection, and the pairs keep each token's own key
  assert.deepEqual(named(folders).map(pair => pair.replaceAll('origin.', '')), named(loose))
  assert.deepEqual(named(fromZip).map(pair => pair.replaceAll('origin.', '')), named(loose))
  assert.ok(fromZip.some(pair => pair.fg === 'origin.text.primary'))
  assert.ok(folders.some(pair => pair.fg === 'origin.text.primary' && pair.bg === 'origin.surface.primary'))
  for (const fg of ['text.primary', 'text.secondary', 'text.tertiary']) assert.ok(loose.some(pair => pair.fg === fg && pair.bg === 'surface.primary' && pair.confirmed), fg)
  // A color's text goes only on that color's fills; a fill with no text of its own family (surface.handle) is global, so only global
  // text goes on it
  assert.deepEqual(loose.filter(pair => pair.fg === 'text.purple').map(pair => pair.bg).sort(), ['surface.purple', 'surface.purple-strong'])
  assert.deepEqual(loose.filter(pair => pair.bg === 'surface.handle' && pair.kind === 'text').map(pair => pair.fg).sort(), ['text.critical', 'text.link', 'text.primary', 'text.secondary', 'text.tertiary'])
  assert.ok(!loose.some(pair => pair.fg === 'text.primary' && /purple|red/.test(pair.bg)))
  // The role-first rule only applies when the role word comes first: a component's text keeps its family
  const button = validateSystem({ ...emptySystem('Buttons'), contrast: 'AA', tokens: {
    'bgColor.default': color('#ffffff'), 'button.primary.bgColor.rest': color('#1f883d'), 'button.primary.fgColor.rest': color('#ffffff'), 'fgColor.primary': color('#1f2328')
  } })
  const of = (fg: string) => contrastPairs(button).filter(pair => pair.fg === fg).map(pair => pair.bg)
  assert.deepEqual(of('button.primary.fgColor.rest'), ['button.primary.bgColor.rest'])
  assert.deepEqual(of('fgColor.primary'), ['bgColor.default'])
  // A segment the importer didn't record as a collection is never dropped
  const plain = validateSystem({ ...emptySystem('Plain'), contrast: 'AA', tokens: { 'origin.text.primary': color('#111111'), 'origin.surface.base': color('#ffffff') } })
  assert.deepEqual(contrastPairs(plain).map(pair => pair.fg + ' on ' + pair.bg), [])
})

test('The safety net works both ways (14 Dec 16:08): Declar’s own surfaces with no text of their own family keep their pairs', () => {
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const system = validateSystem({ ...emptySystem('Fix'), contrast: 'AA', tokens: {
    'surface.canvas': color('#ffffff'), 'surface.raised': color('#fafafa'), 'surface.sunken': color('#f2f2f2'), 'surface.panel': color('#f7f7f7'),
    'surface.quiet': color('#efefef'), 'ink.primary': color('#111111')
  } })
  assert.deepEqual(contrastPairs(system).filter(pair => pair.fg === 'ink.primary').map(pair => pair.bg).sort(),
    ['surface.canvas', 'surface.panel', 'surface.quiet', 'surface.raised', 'surface.sunken'])
})

test('A fill with alpha 0 in a mode is skipped in that mode only; a partly transparent fill is still paired (14 Dec 16:20)', () => {
  const color = (hex: string) => ({ type: 'color' as const, value: hexColor(hex), description: '' })
  const clear = { colorSpace: 'srgb', components: [1, 1, 1], alpha: 0 }
  const system = validateSystem({ ...emptySystem('Alpha'), modes: ['Light', 'Dark'], contrast: 'AA', tokens: {
    'bgColor.default': { ...color('#ffffff'), modes: { Dark: hexColor('#000000') } },
    'bgColor.clear': { ...color('#ffffff'), value: clear as never, modes: { Dark: hexColor('#202020') } },
    'bgColor.gone': { ...color('#ffffff'), value: clear as never, modes: { Dark: clear as never } },
    'bgColor.veil': { ...color('#000000'), value: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.5 } as never },
    'fgColor.default': { ...color('#111111'), modes: { Dark: hexColor('#eeeeee') } }
  } })
  const on = (bg: string) => contrastPairs(system).find(pair => pair.fg === 'fgColor.default' && pair.bg === bg)
  assert.equal(on('bgColor.clear')!.modes.Light, undefined)
  assert.ok(on('bgColor.clear')!.modes.Dark)
  assert.equal(on('bgColor.gone'), undefined)
  assert.ok(on('bgColor.veil')!.modes.Light && on('bgColor.veil')!.modes.Dark)
})
