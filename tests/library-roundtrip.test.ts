// D072: each Library system is checked against its published package. Source in (the converter's DTCG document, read
// from the package), Declar's export out, 0 differences in every mode and count in = kept; and every color Primer publishes
// for each of its themes comes out of Declar's system with the same value. The default suite reads the pinned package files
// in tests/fixtures/packages and never the network; npm run test:registry checks the same against the registry.
import assert from 'node:assert/strict'
if (!process.env.DECLAR_LIBRARY_REGISTRY) process.env.DECLAR_LIBRARY_OFFLINE = '1'
import { test } from 'node:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyChanges, cssName, emptySystem, importChanges, importTokens, resolveToken, writeCss, writeDtcg, writeResolver, type System } from '../shared/system.ts'
import { fetchPackage } from '../scripts/library/fetch.ts'
import { variables } from '../scripts/library/css.ts'
import * as primer from '../scripts/library/primer.ts'
import * as tailwind from '../scripts/library/tailwind.ts'
import { flatten, modes } from './dtcg-compare.ts'

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
// Key order in a JSON object isn't data
const canon = (value: unknown): unknown => Array.isArray(value) ? value.map(canon) : isObject(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canon(value[key])])) : value
const hex2 = (n: number) => Math.round(n * 255).toString(16).padStart(2, '0')
function hexOf(value: unknown): string {
  if (typeof value === 'string') return value.toLowerCase()
  const color = value as { hex?: string; colorSpace: string; components: number[]; alpha?: number }
  let hex = color.hex?.toLowerCase()
  if (!hex) {
    let [r, g, b] = color.components
    if (color.colorSpace === 'hsl') { const s = g / 100, l = b / 100, h = r, a = s * Math.min(l, 1 - l), f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }; [r, g, b] = [f(0), f(8), f(4)] }
    hex = '#' + [r, g, b].map(hex2).join('')
  }
  return color.alpha === undefined || color.alpha === 1 ? hex : hex.slice(0, 7) + hex2(color.alpha)
}

test('Primer in full: its package round-trips with 0 differences in all 14 themes, and every published color matches', { timeout: 120000 }, () => {
  const { doc, published, count } = primer.source()
  const result = importTokens(doc)
  assert.deepEqual(result.issues, [], 'nothing is reported as lost')
  const system = applyChanges(emptySystem('Primer'), importChanges(result, emptySystem()))
  assert.equal(Object.keys(system.tokens).length + Object.keys(system.unread ?? {}).length, count, 'count in = count kept')
  assert.equal(system.modes?.length, 14)
  const before = modes(doc), after = modes(JSON.parse(writeResolver(system)))
  assert.deepEqual(Object.keys(after), Object.keys(before))
  for (const mode of Object.keys(before)) {
    const differ = Object.keys(before[mode]).filter(key => JSON.stringify(canon(after[mode][key])) !== JSON.stringify(canon(before[mode][key])))
    assert.deepEqual(differ, [], mode + ': 0 differences')
  }
  // Against what the package publishes for each theme
  for (const [mode, colors] of Object.entries(published)) {
    const wrong = Object.entries(colors).filter(([id, value]) => { try { return hexOf(resolveToken(system.tokens, id, mode).value) !== value } catch { return true } })
    assert.deepEqual(wrong.slice(0, 5), [], mode + ': every published color matches')
  }
  assert.ok(Object.values(system.tokens).some(token => isObject(token.extensions) && 'org.primer.llm' in token.extensions), '$extensions kept verbatim')
  assert.ok(Object.values(system.tokens).some(token => token.deprecated !== undefined), '$deprecated kept')
  // The pointer sizes: a second modifier beside the themes, each context as size-fine and size-coarse write it, back exactly
  const pointer = (resolver: Record<string, unknown>) => {
    const modifier = (resolver.modifiers as Record<string, { contexts: Record<string, Record<string, unknown>[]>; default: string; $extensions?: unknown }>).pointer
    return { default: modifier.default, media: modifier.$extensions, contexts: Object.fromEntries(Object.entries(modifier.contexts).map(([name, sources]) => [name, sources.map(source => flatten(source))])) }
  }
  assert.deepEqual(canon(pointer(JSON.parse(writeResolver(system)))), canon(pointer(doc)))
  assert.deepEqual(Object.keys(system.settings?.pointer.contexts.coarse.values ?? {}), ['control.minTarget.auto', 'controlStack.large.gap.auto', 'controlStack.medium.gap.auto', 'controlStack.small.gap.auto'])
  assert.equal(system.settings?.pointer.default, 'fine')
})

// Primer's docs, file by file, as the package publishes them
function primerDocs() {
  const docs = join(fetchPackage('@primer/primitives', primer.version).root, 'dist/docs')
  return readdirSync(docs, { recursive: true }).map(file => String(file).replaceAll('\\', '/')).filter(file => file.endsWith('.json') && (!file.startsWith('functional/themes/') || file.endsWith('/light.json')))
    .map(file => ({ file, entries: Object.entries(JSON.parse(readFileSync(join(docs, file), 'utf8')) as Record<string, { path: string[]; value: unknown; original: { $value: unknown } }>) }))
}

test('Primer: all 1,020 aliases its docs write stay aliases, every name is Primer’s, and the CSS writes both pointer blocks', { timeout: 120000 }, () => {
  const { system } = primer.convert()
  const docs = primerDocs()
  const aliased = (value: unknown): value is string => typeof value === 'string' && /^\{.+\}$/.test(value)
  let aliases = 0, withAlpha = 0
  for (const { file, entries } of docs) for (const [key, entry] of entries) {
    const id = entry.path.join('.')
    // Every name is Primer's own: its docs key, and its CSS name with the dashes
    const token = system.tokens[id] ?? system.unread?.[id]
    assert.ok(token, id + ' is kept')
    assert.equal(token.name, key)
    assert.equal(cssName(id), '--' + key)
    if (!aliased(entry.original.$value)) continue
    aliases++
    const pointer = /size-(fine|coarse)\.json$/.exec(file)?.[1]
    if (pointer) { assert.equal(system.settings!.pointer.contexts[pointer].values[id].$value, entry.original.$value, file + ' ' + id); continue }
    if (system.tokens[id]?.value === entry.original.$value || system.unread?.[id]?.value === entry.original.$value) continue
    // An alias with an alpha beside it: the color Primer publishes, with what Primer wrote kept beside it
    const source = (system.tokens[id]?.extensions as Record<string, { $value?: unknown }> | undefined)?.['org.declar.source']
    assert.equal(source?.$value, entry.original.$value, id + ' keeps its alias')
    withAlpha++
  }
  assert.equal(aliases, 1020)
  assert.equal(withAlpha, 37)
  // Both @media blocks, in Primer's order, each value Primer's (its rem, as the base size it points at)
  const css = writeCss(system)
  for (const pointer of ['fine', 'coarse']) {
    const block = new RegExp('@media \\(pointer: ' + pointer + '\\) \\{\\n  :root \\{\\n([^}]*)\\}').exec(css)?.[1] ?? ''
    const ours = [...block.matchAll(/(--[\w-]+): var\((--[\w-]+)\)/g)].map(([, name, target]) => [name, target])
    const theirs = docs.find(({ file }) => file.endsWith('size-' + pointer + '.json'))!.entries.map(([key, entry]) => ['--' + key, entry.value])
    assert.deepEqual(ours.map(([name]) => name), theirs.map(([name]) => name), pointer + ': the same variables, in order')
    for (const [index, [, target]] of ours.entries()) {
      const size = resolveToken(system.tokens, target.slice(2).replace(/-/g, '.')).value as { value: number; unit: string }
      assert.equal((size.unit === 'rem' ? size.value * 16 : size.value) + 'px', parseFloat(String(theirs[index][1])) * 16 + 'px')
    }
  }
})

test('Tailwind in full: every variable of theme.css round-trips with 0 differences, the neutral ramp included', { timeout: 120000 }, () => {
  const { doc, count } = tailwind.source()
  const result = importTokens(doc)
  assert.deepEqual(result.issues, [])
  const system = applyChanges(emptySystem('Tailwind CSS'), importChanges(result, emptySystem()))
  assert.equal(Object.keys(system.tokens).length + Object.keys(system.unread ?? {}).length, count, 'count in = count kept')
  const before = flatten(doc), after = flatten(JSON.parse(writeDtcg(system)))
  assert.deepEqual(Object.keys(after), Object.keys(before), 'every variable, in theme.css order')
  assert.deepEqual(Object.keys(before).filter(key => JSON.stringify(canon(after[key])) !== JSON.stringify(canon(before[key]))), [], '0 differences')
  // oklch(98.5% 0 none) is a color (hue none), not a dropped value
  assert.equal(Object.keys(system.tokens).filter(id => id.startsWith('color.neutral-')).length, 11)
  // Every name as theme.css writes it
  const converted = tailwind.convert().system
  const theme = [...variables(readFileSync(join(fetchPackage('tailwindcss', tailwind.version).root, 'theme.css'), 'utf8')).keys()].map(name => name.slice(2))
  assert.deepEqual([...Object.values(converted.tokens), ...Object.values(converted.unread ?? {})].map(item => item.name).sort(), theme.sort())
})

test('D072 PRD acceptance 4: Primer 11.10.1 onto a repo with 11.0.0, counted from the store (only real value changes)', { timeout: 120000 }, async () => {
  const { updatePlan } = await import('../shared/update.ts')
  const older = primer.convert('11.0.0').system, newer = primer.convert().system
  const plan = updatePlan(older, newer)
  // The frame's 41 / 136 / 782 / 1 came from Primer's docs JSON; the store wins (PRD section 3). Every one of 11.10.1's
  // 1,488 unique entries (1,447 tokens + 41 kept as written) is replaced, new or unchanged, and 11.0.0's own are kept
  // PRD section 4 ruling (13 Dec 21:07): each token's own source definition, in every theme. Color 19, Typography 10 (7 line
  // heights, 3 font stacks), Radius and borders 1 (focus.outline), Elevation 6, Other 1 (viewportRange.narrowLandscape)
  assert.deepEqual([plan.replaces.length, plan.added.length, plan.unchanged.length, plan.kept.length], [37, 201, 1250, 7])
  // A token that only points at a changed value hasn't changed: fgColor.closed is still {fgColor.danger}, the border composites
  // still name their color, the typography composites their font stack
  for (const id of ['fgColor.closed', 'button.danger.fgColor.rest', 'border.danger.muted', 'text.body.shorthand.large', 'button.danger.shadow.selected']) assert.ok(plan.unchanged.includes(id), id)
  // A definition rewritten as an alias to the same value is formatting: 16px to {base.text.size.md}
  assert.ok(plan.unchanged.includes('text.body.size.large'))
  for (const id of ['focus.outline', 'viewportRange.narrowLandscape', 'shadow.floating.large', 'fontStack.sansSerif', 'text.display.lineHeight']) assert.ok(plan.replaces.some(item => item.id === id), id)
  assert.equal(plan.replaces.length + plan.added.length + plan.unchanged.length, 1488)
  assert.deepEqual(plan.kept, ['text.display.lineBoxHeight', 'shadow.floating.legacy', 'control.large.lineBoxHeight', 'control.medium.lineBoxHeight', 'control.small.lineBoxHeight', 'control.xlarge.lineBoxHeight', 'control.xsmall.lineBoxHeight'])
  const of = (id: string) => plan.replaces.find(item => item.id === id)!
  // The frame's rows: one theme, and "and N more themes"
  assert.deepEqual([of('fgColor.danger').modes, of('fgColor.danger').before, of('fgColor.danger').after], [['Light high contrast'], '"{base.color.red.6}"', '"#960d1eff"'])
  assert.equal(of('controlKnob.borderColor.rest').modes.length, 7)
  assert.equal(of('color.prettylights.syntax.invalid.illegal.bg').modes.length, 14)
  // Formatting is never a change: sRGB in 11.0.0 and HSL in 11.10.1, px and rem, a value and an alias to it
  for (const id of ['base.color.blue.0', 'base.color.black', 'text.body.size.large', 'base.size.16', 'base.duration.100']) assert.ok(plan.unchanged.includes(id), id)
  // The row values, aliases followed: the theme it changes in, before and after
  const { replaceRows } = await import('../shared/update.ts')
  const rows = replaceRows(older, newer, plan)
  assert.deepEqual(rows.find(row => row.id === 'fgColor.danger'), { id: 'fgColor.danger', type: 'color', modes: ['Light high contrast'], before: '#86061dff', after: '#960d1eff' })
  // As the frame draws them: a shadow from its layer objects, a line height as its number, a font stack as written
  assert.equal(rows.find(row => row.id === 'shadow.floating.small')!.before, '0px 0px 0px 1px rgba(209,217,224,0.251), 0px 6px 12px -3px rgba(37,41,46,0.04), 0px 6px 18px 0px rgba(37,41,46,0.12)')
  assert.deepEqual([rows.find(row => row.id === 'text.body.lineHeight.medium')!.before, rows.find(row => row.id === 'text.body.lineHeight.medium')!.after], ['1.4285', '1.5'])
})

test('The receipt (sc-library-proposal): totals and the deprecated and own-type line, counted from the store', { timeout: 120000 }, async () => {
  const { aliasCount, receiptLine } = await import('../shared/changes.ts')
  const { counts } = await import('../src/app/model.ts')
  const index = JSON.parse(readFileSync(join(import.meta.dirname, '../library/index.json'), 'utf8')) as { id: string; roundTrip: { values: number; differences: number } }[]
  const system = primer.convert().system
  assert.deepEqual(index.find(entry => entry.id === 'primer')!.roundTrip, { values: 1488, differences: 0 })
  assert.deepEqual(index.find(entry => entry.id === 'tailwind')!.roundTrip, { values: 419, differences: 0 })
  // 1,016 tokens alias in some theme and 8 pointer values: the docs' 1,020, plus the 4 they write resolved and 7 aliased in a theme they don't show
  assert.equal(aliasCount(system), 1031)
  assert.equal(receiptLine(system, 'Primer'), '60 deprecated colors and 2 deprecated dimensions come in marked as deprecated. Also kept as written: 3 box shadows and 6 viewport ranges in Primer’s own types, listed in Tokens.')
  const n = counts({ system, proposals: [] } as never)
  // The cards count by Declar's areas: colors 1,205 (PRD), 13 shadows and 30 motion values as the frame; breakpoints and viewport
  // ranges are Layout and layers Z-index (area rule, 17 Dec 11:50); Primer's sizes and text values no area takes are Other
  assert.deepEqual([n.color, n.typography, n.spacing, n.radius, n.elevation, n.motion, n.layout, n['z-index'], n.opacity, n.other], [1205, 60, 50, 46, 13, 30, 12, 15, 0, 57])
  assert.equal(receiptLine(tailwind.convert().system, 'Tailwind CSS'), '')
})

// A font stack written as one string exports as a CSS list, quoted only where CSS needs it: Primer 11.10.1's own published
// line, dist/css/functional/typography/typography.css, line 2
test('a font stack written as one string exports as Primer publishes it', async () => {
  process.env.DECLAR_LIBRARY_OFFLINE = '1'
  const { writeCss, validateSystem, emptySystem } = await import('../shared/system.ts')
  const primer = (await import('../scripts/library/primer.ts')).convert().system
  assert.ok(writeCss(primer).includes('  --fontStack-monospace: ui-monospace, SFMono-Regular, SF Mono, Menlo, Consolas, Liberation Mono, monospace;'))
  const font = (value: string) => validateSystem({ ...emptySystem('Fonts'), tokens: { 'font.body': { type: 'fontFamily', value, description: '' } } })
  assert.match(writeCss(font('"Mona Sans VF", -apple-system, Segoe UI, 2000 Sans, sans-serif')), /--font-body: "Mona Sans VF", -apple-system, Segoe UI, "2000 Sans", sans-serif;/)
})

test('a font stack string can never close its declaration: a broken quote is quoted again, control characters escaped', async () => {
  const { writeCss, validateSystem, emptySystem } = await import('../shared/system.ts')
  const line = (value: string) => writeCss(validateSystem({ ...emptySystem('Fonts'), tokens: { 'font.body': { type: 'fontFamily', value, description: '' } } })).split('\n').find(l => l.includes('--font-body'))
  assert.equal(line('"a;} body{color:red}/*, serif'), '  --font-body: "a;} body{color:red}/*", serif;')
  assert.equal(line('x, "b\\"c", y\nz'), '  --font-body: x, "b\\"c", "y\\a z";')
})

// The area rule (PRD d072 section 3, "Area rule (exact)", 13 Dec 19:55): one areaOf for every Overview, receipt and count
test('the area rule splits Primer, Tailwind, SDS and Starter the same everywhere', async () => {
  process.env.DECLAR_LIBRARY_OFFLINE = '1'
  const { tokensIn, keptIn } = await import('../src/app/model.ts')
  const { areaOf } = await import('../shared/check.ts')
  const { starterSystem } = await import('../shared/starter.ts')
  const { readTokensFile } = await import('../shared/figma.ts')
  const { applyChanges, emptySystem } = await import('../shared/system.ts')
  const { readFileSync } = await import('node:fs')
  const read = readTokensFile({ name: 'tokens.json', text: readFileSync(new URL('./fixtures/figma/sds/tokens.json', import.meta.url), 'utf8') })
  const sds = applyChanges(emptySystem('SDS'), [{ kind: 'modes', id: 'modes', value: read.modes }, ...Object.entries(read.tokens).map(([id, value]) => ({ kind: 'token', id, value }))] as never)
  const systems = {
    primer: (await import('../scripts/library/primer.ts')).convert().system, tailwind: (await import('../scripts/library/tailwind.ts')).convert().system, sds, starter: starterSystem
  }
  const count = (system: System) => (['color', 'typography', 'spacing', 'radius', 'elevation', 'motion', 'layout', 'z-index', 'opacity', 'other'] as const).map(area => tokensIn(system, area).length + keptIn(system, area).length)
  assert.deepEqual(count(systems.primer), [1205, 60, 50, 46, 13, 30, 12, 15, 0, 57])
  assert.deepEqual(count(systems.tailwind), [288, 38, 1, 9, 24, 11, 18, 0, 0, 30])
  assert.deepEqual(count(systems.sds), [226, 28, 18, 6, 0, 0, 0, 0, 0, 48])
  // Starter's 51 colors and 6 elevations count tip, tip-ink and elev.tip (tooltip tokens, design questions 17 Dec 14:40)
  assert.deepEqual(count(systems.starter), [51, 11, 19, 7, 6, 5, 0, 0, 0, 15])
  // A segment or a camelCase part (or a part between hyphens or underscores, as CSS and Figma names write words: SDS's
  // Responsive.Root-Font-Size, Primer's focus.outline-width); Typography before Radius before Spacing
  const dim = { type: 'dimension' as const }
  assert.deepEqual(['text.lineHeight.tight', 'letterSpacing.wide', 'borderRadius.md', 'control.medium.gap', 'size.4', 'zIndex.modal', 'breakpoint.lg'].map(key => areaOf(key, dim)),
    ['Typography', 'Typography', 'Radius and borders', 'Spacing', 'Other', 'Z-index', 'Layout'])
  // Z-index, then Opacity, then Layout words, all before Spacing (PRD d072 area rule, updated 17 Dec 11:50)
  const num = { type: 'number' as const }
  assert.deepEqual(['z-index.overlay', 'zIndex.modal', 'z-index-popover', 'opacity.medium', 'opacity-low', 'layout.md.margin', 'grid.gutter', 'space.gutter', 'screens.md', 'breakpoint-md',
    'viewportRange.narrowLandscape', 'layout.columns.sm', 'container.max', 'focus.outline-offset', 'Responsive.Root-Font-Size', 'index.page', 'size.control'].map(key => areaOf(key, key.includes('columns') || key.startsWith('opacity') || key.includes('index') ? num : dim)),
    ['Z-index', 'Z-index', 'Z-index', 'Opacity', 'Opacity', 'Layout', 'Layout', 'Spacing', 'Layout', 'Layout', 'Layout', 'Layout', 'Layout', 'Radius and borders', 'Typography', 'Other', 'Other'])
})
