// The project's areas as real pages (design flow "Areas", tools/system.py): Color, Typography, Spacing and Radius with their
// overviews and token tables (D022 blocks, one column per mode), Color's Contrast, and the docked editor (D042).
// Components and Guidelines are in areas-items.tsx. Everything reads the repo's own system file.
import { ModesShown, SideScroll, useShownModes } from './modes.tsx'
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { keptModesOf, modesOf, referenceLine, resolveToken, sourceParts, tokenValue, valueIn, type System, type Token } from '../../shared/system.ts'
import { isAlias } from '../../shared/tokens.ts'
import { firstFont, fontLabel, fontsOf, joinedLine, styleGroups, textStyles, typeSizes, type TextStyle } from '../../shared/text-styles.ts'
import { contrastPairs, needed, pageGround, ratioText, type Pair } from '../../shared/contrast.ts'
import { QuietPairs } from './check.tsx'
import { removeTokenDraft } from '../../shared/edits.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { api, request } from '../api.ts'
import { Icon } from './icons.tsx'
import { Empty } from './states.tsx'
import { css, cssFlat, isBreakpoint, keptIn, keptText, modesLine, plural, sameText, settingLabel, settingLine, tokensIn, variesBy, type Kept, type Varies } from './model.ts'
import { areas, go, type Area, type Route } from './route.ts'
import { Dialog, PageHead, cx } from './shell.tsx'
import { AddModeDialog, AddTokenDialog, Editor, useUsage } from './editor.tsx'
import { useOwnMode } from './changes.tsx'
import { MotionCard, motionOf, ShadowCard, shadowOf, systemDuration, Tile } from './previews.tsx'
import { ComponentPage, Components, GuidelinePage, Guidelines } from './areas-items.tsx'
import { BorderTiles, EmptyRow, MotionTiles, ShadowTiles, bordersEmpty, elevationEmpty, motionEmpty, motionIn, shadowsIn } from './areas-code.tsx'
import { useCode, whereOf } from './code.ts'
import { CodeOnly, codeLine, partOf, useStandard } from './standard.tsx'
import type { Part } from '../../shared/standard.ts'
import { DurationBar, EasingCurve, RadiusCorner, ShadowSpecimen, SpacingBar, WidthBar, isCorner, msOf } from './specimens.tsx'
import { Frame, ModePick, More, Table, TokenName, Toolbar, colsFor, useNarrow, copy, matches, pendingLine, pendingOf, type AreaProps, type AreaUi, type ProjectRoute } from './areas-parts.tsx'
import { ColorSections, imported } from './color-sections.tsx'
import './areas.css'

export type { AreaProps, AreaUi, ProjectRoute }
type Entry = [string, Token]

// ---------- State the shell keeps for the areas: what is being edited, and which dialog is open
export function useAreaUi(route: Route): AreaUi {
  const [editing, setEditing] = useState('')
  const [dialog, setDialog] = useState('')
  const place = route.page === 'project' ? route.id + '/' + route.area + '/' + (route.view ?? '') : ''
  useEffect(() => { setEditing('') }, [place])
  return useMemo(() => ({ editing, setEditing, dialog, setDialog }), [editing, dialog])
}
// Frame-scoped design styles (hub/frames.css) the open area needs: the docked editor makes room (entry), Color's swatches, Typography's specimens
export function areaFrames(route: Route, ui: AreaUi) {
  if (route.page !== 'project') return ''
  return [ui.editing && 'f-entry', route.area === 'radius' && 'f-radius', route.area === 'elevation' && 'f-elevation', route.area === 'motion' && 'f-motion', route.area === 'color' && (route.view ?? 'overview') === 'overview' && 'f-color', route.area === 'typography' && 'f-typography',
    ui.dialog.startsWith('add-token') && 'f-add-token'].filter(Boolean).join(' ')
}

// ---------- Naming and grouping
const head = (key: string) => key.includes('.') ? key.slice(0, key.indexOf('.')) : ''
type Group<T> = { id: string; name: string; rows: T[] }
function groupRows<T>(rows: T[], by: (row: T) => string, label: (id: string) => string): Group<T>[] {
  const found = new Map<string, T[]>()
  for (const row of rows) { const id = by(row); found.set(id, [...(found.get(id) ?? []), row]) }
  const out = [...found].map(([id, items]) => ({ id, name: label(id), rows: items }))
  return [...out.filter(group => group.id), ...out.filter(group => !group.id)]
}
const byName = (key: string) => head(key)
// A group's name as its source writes it (D072, sc-library-pointer: "controlStack"); a token with no group is under Other
const nameOf = (id: string) => id || 'Other'
const typeGroup = (token: Token) => token.type === 'fontFamily' ? 'Families' : token.type === 'fontWeight' ? 'Weights' : token.type === 'dimension' ? 'Sizes' : 'Styles'
export const isAreaPage = (area: Area) => ['color', 'typography', 'spacing', 'radius', 'elevation', 'motion', 'layout', 'z-index', 'opacity', 'other', 'components', 'guidelines'].includes(area)
export const kindLabel: Partial<Record<Area, string>> = { color: 'Color', typography: 'Typography', spacing: 'Spacing', radius: 'Radius and borders', elevation: 'Elevation', motion: 'Motion' }

// ---------- Values the way people read them
const toPx = (dimension: { value: number; unit: string }) => dimension.unit === 'rem' ? dimension.value * 16 : dimension.value
function concrete(system: System, key: string, mode?: string) { try { return resolveToken(system.tokens, key, mode) } catch { return undefined } }
const familyCss = (value: unknown) => [value].flat().map(name => /^(serif|sans-serif|monospace|system-ui|ui-[a-z-]+|cursive|fantasy)$/.test(String(name)) ? String(name) : '"' + String(name).replace(/"/g, '') + '"').join(', ')
// A type style's parts, with references followed
export function typeSpec(system: System, key: string, mode?: string) {
  const token = concrete(system, key, mode)
  if (!token || token.type !== 'typography') return undefined
  const value = token.value as Record<string, unknown>
  const part = (item: unknown) => isAlias(item) ? concrete(system, item.slice(1, -1), mode)?.value : item
  const size = part(value.fontSize) as { value: number; unit: string } | undefined
  return { family: familyCss(part(value.fontFamily)), size: size ? toPx(size) : undefined, weight: part(value.fontWeight) as number | string, lineHeight: part(value.lineHeight) as number }
}
// Hex colors read in capitals, as the design draws them
const hex = (text: string) => /^#[0-9a-f]{6,8}$/i.test(text) ? text.toUpperCase() : text
const weightText = (weight: unknown) => String(weight)
// A weight's name as the type scale reads it (sc-typography-scale: "Geist · Medium · 40 / 55")
const weightNames: Record<number, string> = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' }
const weightName = (weight: unknown) => typeof weight === 'number' ? weightNames[weight] ?? String(weight) : typeof weight === 'string' ? weight.charAt(0).toUpperCase() + weight.slice(1).replace(/-/g, ' ') : ''
export const cssWeight = (weight: unknown) => typeof weight === 'number' ? weight : ({ thin: 100, hairline: 100, 'extra-light': 200, light: 300, normal: 400, regular: 400, book: 400, medium: 500, 'semi-bold': 600, bold: 700, 'extra-bold': 800, black: 900, heavy: 900 } as Record<string, number>)[String(weight)] ?? 400

const Alias = ({ name, color }: { name: string; color?: string }) =>
  <span className="d-alias">{color ? <span className="d-sw" style={{ background: color }} /> : <Icon name="link-simple" size={12} />}<span className="an">{name}</span></span>

// A text style read from parts says where its line height ratio came from (D072 PRD section 2): "line height 20px
// (lineHeightBase300)" for Fluent's var(--lineHeightBase300)
function lineFrom(system: System, token: Token, mode?: string) {
  const name = /^var\(--([\w-]+)\)$/.exec(sourceParts(token, mode)?.lineHeight?.trim() ?? '')?.[1]
  const key = name && Object.keys(system.tokens).find(id => id === name || (system.tokens[id].extensions?.['org.declar.code'] as { variable?: string } | undefined)?.variable === '--' + name)
  return key ? 'line height ' + tokenValue(system.tokens[key], mode) + ' (' + name + ')' : ''
}

// One cell: a token's value in a mode
function Value({ system, tokenKey, token, mode, first, plain }: { system: System; tokenKey: string; token: Token; mode?: string; first?: string; plain?: boolean }) {
  // A mode kept as written on this token (D091 edge): its text verbatim, no preview
  const part = mode ? keptModesOf(system, tokenKey)?.modes : undefined
  if (mode && part && Object.hasOwn(part, mode)) return <span className="kv">{keptText(part[mode])}</span>
  if (!plain && mode && mode !== first && !(token.modes && Object.hasOwn(token.modes, mode))) return <span className="m">Same as {first}</span>
  const raw = valueIn(token, mode)
  // An alias shows its target by the name the target shows (D072)
  const alias = isAlias(raw) ? system.tokens[raw.slice(1, -1)]?.name ?? raw.slice(1, -1) : undefined
  if (token.type === 'color') {
    const color = css(system, tokenKey, mode)
    return alias ? <Alias name={alias} color={color} /> : <span className="hx"><i style={{ background: color }} />{hex(tokenValue(token, mode))}</span>
  }
  if (token.type === 'fontFamily') {
    return <span className="vfam"><span className="pill" style={{ fontFamily: css(system, tokenKey, mode) }}>Ag</span>{alias ? <Alias name={alias} /> : <span className="m">{tokenValue(token, mode)}</span>}</span>
  }
  if (token.type === 'typography') {
    const spec = typeSpec(system, tokenKey, mode)
    return <span className="vfam"><span className="pill" style={spec ? { fontFamily: spec.family, fontWeight: cssWeight(spec.weight) } : undefined}>Ag</span>
      {spec ? <span className="m">{weightText(spec.weight)} · {spec.size}px{lineFrom(system, token, mode) && <span className="lh">{lineFrom(system, token, mode)}</span>}</span> : <span className="m">{tokenValue(token, mode)}</span>}</span>
  }
  return alias ? <Alias name={alias} /> : <span className="m">{tokenValue(token, mode)}</span>
}

// ---------- Values kept as written (D072; build questions, D072 part 1): an ordinary row in its own group's table. The value is
// the source's text verbatim, no preview; under the name, "Kept as written · <reason>"; the source's own type name rides with it.
type TableRow = { key: string; removed?: boolean; cells: ReactNode[] }
function keptRow([key, kept]: [string, Kept], shown: string[], first: string | undefined, preview: boolean, varies?: Varies, compact = false): TableRow {
  const type = typeof kept.type === 'string' ? kept.type : ''
  const name = <span className="k kept" key="k" title={key}><TokenName text={kept.name ?? key} /><small>Kept as written · {kept.reason}{type ? ' · ' + type : ''}</small></span>
  // In a group that varies by a setting, a kept value has the setting's columns too, each context's text as written
  if (varies) {
    const cell = (context: string) => {
      const value = varies.at(key, context)
      return context !== varies.contexts[0] && value === undefined ? <span className="m dim">{sameText(varies)}</span> : <span className="kv">{keptText(value)}</span>
    }
    if (compact) return { key, cells: [name, <span key="v" className="blk">{varies.contexts.map(context => <span key={context} style={{ display: 'block' }}><span className="m">{settingLabel(context)} </span>{cell(context)}</span>)}</span>] }
    return { key, cells: [name, ...varies.contexts.map(context => <span key={context}>{cell(context)}</span>)] }
  }
  const at = (mode: string) => {
    if (mode && mode !== first) return kept.modes && Object.hasOwn(kept.modes, mode) ? <span className="kv">{keptText(kept.modes[mode])}</span> : <span className="m">Same as {first}</span>
    return <span className="kv" title={keptText(kept.value)}>{keptText(kept.value)}</span>
  }
  return { key, cells: [name,
    ...shown.map(mode => <span key={mode || 'v'}>{at(mode)}</span>), ...(preview ? [<span key="p" />] : [])] }
}
// Kept rows join the group of the same name, or open their own after the others
// Where the system keeps its source order (D072), a kept row takes its source position in the group
// A token's cells in a group that varies by a setting (sc-library-pointer): one column per context, the default first; a
// context that gives no other value says so. On a phone the contexts stack in one cell, as Contrast stacks its modes.
function settingCells(system: System, key: string, token: Token, varies: Varies, compact: boolean) {
  const cell = (context: string) => {
    const value = varies.at(key, context)
    if (context !== varies.contexts[0] && value === undefined) return <span className="m dim">{sameText(varies)}</span>
    return <Value system={system} tokenKey={key} token={{ ...token, value, modes: undefined } as Token} plain />
  }
  if (compact) return [<span key="v" className="blk">{varies.contexts.map(context => <span key={context} style={{ display: 'block' }}><span className="m">{settingLabel(context)} </span>{cell(context)}</span>)}</span>]
  return varies.contexts.map(context => <span key={context}>{cell(context)}</span>)
}
const settingLabels = (varies: Varies | undefined, compact: boolean) => varies ? (compact ? ['Value'] : varies.contexts.map(settingLabel)) : undefined

function withKept(groups: { name: string; rows: TableRow[]; labels?: string[] }[], kept: [string, Kept][], groupOf: (key: string) => string, row: (entry: [string, Kept]) => TableRow, order?: string[]) {
  const out = groups.map(group => ({ ...group, rows: [...group.rows] }))
  for (const entry of kept) {
    const name = groupOf(entry[0])
    const into = out.find(group => group.name === name)
    if (into) into.rows.push(row(entry)); else out.push({ name, rows: [row(entry)] })
  }
  if (order && kept.length) {
    const at = new Map(order.map((id, index) => [id, index]))
    for (const group of out) group.rows.sort((a, b) => (at.get(a.key) ?? Infinity) - (at.get(b.key) ?? Infinity))
  }
  return out
}
const keptMenu = (p: AreaProps, kept: Kept, key: string, close: () => void) => <>
  <button className="it" onClick={() => { close(); p.ui.setEditing('token:' + key) }}><Icon name="pencil-simple" /><span>Edit</span><span className="sp" style={{ flex: 1 }} /><small>E</small></button>
  <button className="it" onClick={() => { close(); copy(keptText(kept.value)) }}><Icon name="copy" /><span>Copy value</span></button>
  <div className="sep" /><button className="it danger" onClick={() => { close(); p.ui.setDialog('remove-token:' + key) }}><Icon name="trash" /><span>Remove token</span></button></>

// ---------- Other: tokens and groups no area takes (Primer's control sizes), and those kept as written (its viewport ranges)
function OtherPage(p: AreaProps) {
  const { system } = p.workspace
  const [q, setQ] = useState('')
  const modes = modesOf(system)
  // Up to three modes side by side, picked as on Tokens and Contrast
  const columns = useShownModes(modes)
  const shown = p.compact && modes.length > 1 ? [modes[0]] : modes.length ? columns.shown : ['']
  const tokens = tokensIn(system, 'other'), all = keptIn(system, 'other')
  const kept = all.filter(([key, item]) => matches(q, key, item.name ?? key, keptText(item.value)))
  const rows = (group: Group<Entry>, varies?: Varies) => group.rows.map(([key, token]) => ({ key, cells: varies ? [<span className="k" key="k" title={key}><TokenName text={token.name ?? key} /></span>, ...settingCells(system, key, token, varies, p.compact)] : [<span className="k" key="k" title={key}><TokenName text={token.name ?? key} /></span>,
    ...shown.map(mode => <span key={mode || 'v'}><Value system={system} tokenKey={key} token={token} mode={mode || undefined} first={modes[0]} /></span>)] }))
  const readable = groupRows(tokens.filter(([key, token]) => matches(q, key, token.name ?? key, tokenValue(token))), ([key]) => head(key), nameOf)
  const varied = new Map(readable.map(group => [group.name, variesBy(system, [...group.rows.map(([key]) => key), ...kept.filter(([key]) => nameOf(head(key)) === group.name).map(([key]) => key)])]))
  const groups = withKept(readable.map(group => { const varies = varied.get(group.name); return { name: group.name, rows: rows(group, varies), labels: settingLabels(varies, p.compact) } }), kept, key => nameOf(head(key)), entry => keptRow(entry, shown, modes[0], false, varied.get(nameOf(head(entry[0]))), p.compact), system.order)
  const menu = (key: string, close: () => void) => system.tokens[key] ? <>
    <button className="it" onClick={() => { close(); p.ui.setEditing('token:' + key) }}><Icon name="pencil-simple" /><span>Edit</span><span className="sp" style={{ flex: 1 }} /><small>E</small></button>
    <button className="it" onClick={() => { close(); copy(tokenValue(system.tokens[key])) }}><Icon name="copy" /><span>Copy value</span></button>
    <div className="sep" /><button className="it danger" onClick={() => { close(); p.ui.setDialog('remove-token:' + key) }}><Icon name="trash" /><span>Remove token</span></button></> : keptMenu(p, system.unread![key], key, close)
  // On a phone a tap opens the token's sheet; its action adds it to the composer (sc-phone-token)
  const onSelect = (key: string) => { if (p.route.entry !== key) go({ ...p.route, entry: key }); if (p.compact && p.workspace.system.tokens[key]) p.ui.setEditing('token:' + key); else p.onEntry('token:' + key) }
  const editable = !(p.readOnly || p.workspace.library)
  return <Frame p={p}>{p.bar}
    <PageHead title="Other" line={[plural(tokens.length + all.length, 'token'), settingLine(variesBy(system, tokens.map(([key]) => key)))].filter(Boolean).join(' · ')} tools={<Toolbar placeholder="Search other" q={q} setQ={setQ} more={<>{!p.compact && <ModesShown state={columns} label="Modes" />}<More onExport={p.onExport} /></>} />} />
    <div className="body"><SideScroll on={columns.all && !p.compact} n={shown.length}><Table editing={p.ui.editing.startsWith('token:') ? p.ui.editing.slice(6) : undefined} cols={colsFor(shown.length, p.compact)} labels={shown.map(m => m || 'Value')} groups={groups} selected={p.route.entry} onSelect={onSelect}
      empty={q ? <Empty icon="magnifying-glass" text={'No tokens match “' + q + '”.'} action="Clear" onAction={() => setQ('')} /> : 'Nothing here yet.'}
      {...(editable ? { onEdit: (key: string) => p.ui.setEditing('token:' + key), menu } : {})} /></SideScroll></div></Frame>
}

// ---------- Layout, Z-index, Opacity (sc-layout, sc-z-index, sc-opacity, -empty, -tablet, sc-phone-*; build questions 17 Dec 12:00,
// 11:50, 12:25): search, Add token and a Name | Value table, as Radius draws. Layout splits its breakpoints from its grid values;
// Z-index and Layout put the value at the row's end; Opacity keeps a value column and an 8px checkerboard swatch with ink on top
const flatEmpty: Record<string, string> = {
  layout: 'No layout tokens yet. Add your breakpoints, then grid values such as columns, gutter and margin.',
  'z-index': 'No z-index tokens yet. Add one per layer, from the page to the top.',
  opacity: 'No opacity tokens yet. Add the steps your app uses, from 0 to 1.'
}
const flatIcon: Record<string, string> = { layout: 'layout', 'z-index': 'stack-simple', opacity: 'drop-half' }
function OpacitySwatch({ value }: { value: number }) {
  return <span className="opsw"><span style={{ opacity: value }} /></span>
}
function FlatPage(p: AreaProps & { area: 'layout' | 'z-index' | 'opacity' }) {
  const { system } = p.workspace
  const { area } = p
  const [q, setQ] = useState('')
  const title = areas[area].title
  const all = tokensIn(system, area)
  const entries = all.filter(([key, token]) => matches(q, key, token.name ?? key, tokenValue(token)))
  const editable = !(p.readOnly || p.workspace.library)
  const onSelect = (key: string) => { if (p.route.entry !== key) go({ ...p.route, entry: key }); if (p.compact) p.ui.setEditing('token:' + key); else p.onEntry('token:' + key) }
  const menu = (key: string, close: () => void) => <>
    <button className="it" onClick={() => { close(); p.ui.setEditing('token:' + key) }}><Icon name="pencil-simple" /><span>Edit</span><span className="sp" style={{ flex: 1 }} /><small>E</small></button>
    <button className="it" onClick={() => { close(); copy(tokenValue(system.tokens[key])) }}><Icon name="copy" /><span>Copy value</span></button>
    <div className="sep" /><button className="it danger" onClick={() => { close(); p.ui.setDialog('remove-token:' + key) }}><Icon name="trash" /><span>Remove token</span></button></>
  const sections: { name: string; label: string; rows: Entry[] }[] = area === 'layout'
    ? [{ name: 'Breakpoints', label: 'Min width', rows: entries.filter(([key]) => isBreakpoint(key)) }, { name: 'Grid', label: 'Value', rows: entries.filter(([key]) => !isBreakpoint(key)) }].filter(section => section.rows.length)
    : [{ name: title, label: 'Value', rows: entries }]
  const opacity = area === 'opacity'
  const cell = ([key, token]: Entry) => opacity
    ? [<span className="k" key="k" title={key}><TokenName text={token.name ?? key} /></span>, <span className="m" key="v">{tokenValue(token)}</span>, <span key="s"><OpacitySwatch value={Number(valueIn(token)) || 0} /></span>]
    : [<span className="k" key="k" title={key}><TokenName text={token.name ?? key} /></span>, <span className="m" key="v">{tokenValue(token)}</span>]
  const add = () => p.ui.setDialog('add-token:' + area)
  const code = useCodeOnly(p, area, all.length)
  const body = !all.length
    ? code.has ? null : <EmptyRow icon={flatIcon[area]} text={flatEmpty[area]} action={editable ? 'Add token' : undefined} onAction={add} />
    : !entries.length ? <Empty icon="magnifying-glass" text={'No tokens match “' + q + '”.'} action="Clear" onAction={() => setQ('')} />
    // A phone: name left, value right, one row each (sc-phone-layout, -z-index, -opacity)
    : p.compact ? <>{sections.map(section => <Fragment key={section.name}><div data-lh="">{section.name}<small>{section.rows.length}</small></div>
      {section.rows.map(([key, token]) => <div data-lr="" key={key} role="button" tabIndex={0} onClick={() => onSelect(key)}><b>{token.name ?? key}</b><small>{tokenValue(token)}</small></div>)}</Fragment>)}</>
    : <div className={cx('flat', !opacity && 'end')}>{sections.map((section, i) => <Fragment key={section.name}>{i > 0 && <div style={{ height: 'var(--space-10)' }} />}
      <Table editing={p.ui.editing.startsWith('token:') ? p.ui.editing.slice(6) : undefined} cols={opacity ? 'minmax(160px,1fr) minmax(0,240px) minmax(0,320px)' : 'minmax(160px,1fr) auto'}
        labels={opacity ? ['Value', ''] : [section.label]} groups={[{ name: section.name, rows: section.rows.map(entry => ({ key: entry[0], cells: cell(entry) })) }]} selected={p.route.entry} onSelect={onSelect}
        {...(editable ? { onEdit: (key: string) => p.ui.setEditing('token:' + key), menu } : {})} /></Fragment>)}</div>
  return <Frame p={p}>{p.bar}
    <PageHead title={title} line={[all.length ? plural(all.length, 'token') : 'No tokens yet', code.line].filter(Boolean).join(' · ')} tools={all.length ? <Toolbar placeholder={'Search ' + title.toLowerCase()} q={q} setQ={setQ} more={<More onExport={p.onExport} />} onAdd={editable ? add : undefined} add="Add token" /> : undefined} />
    <div className="body">{code.node}{code.has && all.length > 0 && <h2 className="ovs std-h">Tokens<small>{all.length}</small></h2>}{body}</div></Frame>
}

// ---------- D118: the part's values in the code only, and Make tokens from them, asked of Declar (sc-std-color)
const partFor: Partial<Record<Area, Part>> = { color: 'Color', typography: 'Typography', spacing: 'Spacing', radius: 'Radius and borders', elevation: 'Elevation', motion: 'Motion', layout: 'Layout', 'z-index': 'Z-index', opacity: 'Opacity' }
// An area that shows what the code holds above its tokens heads the tokens "Tokens N" (sc-std-color, sc-std-radius), so the
// token tiles never read as part of the code's last row (visual QA, 20 Dec)
function useCodeOnly(p: AreaProps, area: Area, tokens: number) {
  const reading = partOf(useStandard(p.workspace), partFor[area]!)
  const has = !!reading?.groups.length
  const onMake = p.onAsk && !p.readOnly && !p.workspace.library ? () => p.onAsk!('Make tokens from them.', ['part:' + partFor[area]]) : undefined
  return { has, line: codeLine(reading, tokens), node: <CodeOnly reading={reading} tokens={tokens} onMake={onMake} /> }
}

// ---------- The page the area shows
export function AreaPage(p: AreaProps) {
  const { area, view } = p.route
  return <Page key={area + '/' + (view ?? '')} {...p} />
}
function Page(p: AreaProps) {
  const { area } = p.route
  const view = p.route.view
  if (area === 'color') return view === 'tokens' ? <TokensPage {...p} area="color" /> : view === 'contrast' ? <ContrastPage {...p} /> : <ColorOverview {...p} />
  if (area === 'typography') return view === 'tokens' ? <TokensPage {...p} area="typography" /> : <TypographyOverview {...p} />
  if (area === 'spacing' || area === 'radius' || area === 'elevation' || area === 'motion') return <ScalePage {...p} area={area} />
  if (area === 'other') return <OtherPage {...p} />
  if (area === 'layout' || area === 'z-index' || area === 'opacity') return <FlatPage {...p} area={area} />
  if (area === 'components') return view ? <ComponentPage {...p} id={view} /> : <Components {...p} />
  return view ? <GuidelinePage {...p} id={view} /> : <Guidelines {...p} />
}
// ---------- Color, Overview: swatches by group, one mode at a time (the picker; 2 or 12 modes read the same). A system on
// Declar's own roles is sc-color's cards; any other (imported, Library) is the sections layout (color-sections.tsx)
function ColorOverview(p: AreaProps) {
  const { system } = p.workspace
  const modes = modesOf(system)
  // It opens in the mode Declar is shown in and follows it, as Preview does (D072); the picker shows any other until then
  const follow = useOwnMode(system) ?? modes[0] ?? ''
  const [picked, setMode] = useState<string>()
  useEffect(() => setMode(undefined), [follow])
  const mode = picked && modes.includes(picked) ? picked : follow
  const [copied, setCopied] = useState('')
  const pending = pendingOf(p.workspace)
  const entries = tokensIn(system, 'color')
  const groups = groupRows(entries, ([key]) => head(key), nameOf)
  const timer = useRef<number>(0)
  const grab = (key: string, text: string) => { copy(text); setCopied(key); clearTimeout(timer.current); timer.current = window.setTimeout(() => setCopied(''), 1200) }
  const swatch = ([key, token]: Entry) => {
    // A mode whose value couldn't be read has no color to show: it drew the first mode's, a brand that isn't there (test round 9, Rosa)
    const missing = keptModesOf(system, key)?.modes, gone = (m: string) => !!missing && Object.hasOwn(missing, m)
    if (gone(mode)) return <div className="csw" key={key}><span className="t1 gone" title={'Kept as written · ' + keptModesOf(system, key)!.reason} />
      <div className="cm"><div><b title={key}>{token.name ?? key}</b><small title={keptText(missing![mode])}>Kept as written</small></div></div></div>
    const color = css(system, key, mode || undefined)
    const raw = valueIn(token, mode || undefined)
    const text = hex(tokenValue(token, mode || undefined))
    const changed = pending.tokens.has(key) && pending.view.tokens[key] && modes.filter(m => JSON.stringify(valueIn(token, m)) !== JSON.stringify(valueIn(pending.view.tokens[key], m)))
    return <div className={cx('csw', copied === key && 'is-copied')} key={key}>
      <button className="t1" style={{ background: color }} aria-label={'Copy ' + key + ' ' + text} onClick={() => grab(key, isAlias(raw) ? color : text)}>
        <span className="cp"><span className="go"><Icon name="copy" size={12} />{text}</span><span className="ok"><Icon name="check" size={12} />Copied</span></span></button>
      <div className="cm"><div><b title={key}>{token.name ?? key}</b>{isAlias(raw) ? <small>→ {system.tokens[raw.slice(1, -1)]?.name ?? raw.slice(1, -1)}</small> : <small className="v" onClick={() => grab(key, text)}>{text}</small>}
        {!!changed && changed.length > 0 && <span className="pd"><Icon name="circle-dashed" size={12} />Pending in {changed.join(', ')}</span>}</div>
        {modes.length > 1 && <span className="ms">{modes.map(m => <i key={m} className={m === mode ? 'on' : ''} title={m} style={gone(m) ? { background: 'none', boxShadow: 'inset 0 0 0 1px var(--ink-4)' } : { background: css(system, key, m) }} />)}</span>}</div>
    </div>
  }
  // sc-library-color-tailwind: an imported system with no modes says so ("288 tokens · no modes")
  const code = useCodeOnly(p, 'color', entries.length)
  const line = [plural(entries.length, 'token'), modes.length > 1 ? modes.length === 2 ? modes.join(' and ') : plural(modes.length, 'mode') : !modes.length && entries.length && imported(system) ? 'no modes' : '', code.line, pendingLine(pending.list.length)].filter(Boolean).join(' · ')
  return <Frame p={p}>{p.bar}
    <PageHead title="Color" line={line} keep={!!entries.length && imported(system) && modes.length > 1} acts={<ModePick modes={modes} mode={mode} setMode={setMode} />} />
    <div className="body">{code.node}{code.has && entries.length > 0 && <h2 className="ovs std-h">Tokens<small>{entries.length}</small></h2>}{entries.length && imported(system)
      ? <ColorSections system={system} entries={entries} mode={mode || undefined} onEntry={p.onEntry} onTokens={() => go({ ...p.route, view: 'tokens' })} />
      : groups.length ? groups.map(group => <div key={group.id || 'other'}><h3 className="cgh">{group.name}<small>{group.rows.length}</small></h3><div className="cgr">{group.rows.map(swatch)}</div></div>)
      : code.has ? null : <Empty icon="palette" text="No color tokens yet." action={(p.readOnly || p.workspace.library) ? undefined : 'Add token'} onAction={() => p.ui.setDialog('add-token:color')} />}</div></Frame>
}

// ---------- Tokens: Color and Typography, one column per mode
function TokensPage(p: AreaProps & { area: 'color' | 'typography' }) {
  const { workspace, route, area, compact } = p
  const { system } = workspace
  const modes = modesOf(system)
  const pending = pendingOf(workspace)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('All')
  const [showing, setShowing] = useState(false)
  const narrow = useNarrow()
  const inline = showing || narrow
  const [phoneMode, setPhoneMode] = useState(modes[0] ?? '')
  const columns = useShownModes(modes)
  const view = showing ? pending.view : system
  const base = tokensIn(system, area)
  // A pending change can add or remove a token: shown only while "Show pending" is on
  const added = showing ? tokensIn(pending.view, area).filter(([key]) => !system.tokens[key]) : []
  const entries: Entry[] = [...base, ...added].filter(([key, token]) => matches(q, key, token.name ?? key, tokenValue(token)))
  const grouper = area === 'color' ? { by: ([key]: Entry) => head(key), label: nameOf } : { by: ([, token]: Entry) => typeGroup(token), label: (id: string) => id }
  const groups = groupRows(entries, grouper.by, grouper.label)
  const allGroups = groupRows([...base, ...added], grouper.by, grouper.label)
  const shown = compact && modes.length > 1 ? [phoneMode] : modes.length ? columns.shown : ['']
  const first = modes[0]
  const onSelect = (key: string) => { if (route.entry !== key) go({ ...route, entry: key }); if (p.compact && p.workspace.system.tokens[key]) p.ui.setEditing('token:' + key); else p.onEntry('token:' + key) }
  const changedIn = (key: string, mode?: string) => !!system.tokens[key] && !!pending.view.tokens[key] && JSON.stringify(valueIn(system.tokens[key], mode)) !== JSON.stringify(valueIn(pending.view.tokens[key], mode))
  const cell = ([key, token]: Entry, mode: string) => {
    const now = system.tokens[key]
    const next = pending.view.tokens[key]
    const m = mode || undefined
    if (!now && next) return <span className="cellpend"><Value system={pending.view} tokenKey={key} token={next} mode={m} first={first} /><span className="d-status">Pending</span></span>
    if (now && !next && showing) return <span className="cellpend"><span className="rm"><Value system={system} tokenKey={key} token={now} mode={m} first={first} /></span><span className="d-status">Pending</span></span>
    if (changedIn(key, m)) {
      const after = <Value system={pending.view} tokenKey={key} token={next} mode={m} first={first} plain />
      return inline
        ? <span className="cellpend"><s className="old">{(() => { const raw = valueIn(now, m); return isAlias(raw) ? raw.slice(1, -1) : hex(tokenValue(now, m)) })()}</s><Icon name="arrow-right" size={12} />{after}<span className="d-status">Pending</span></span>
        : <span className="cellpend"><Value system={system} tokenKey={key} token={now} mode={m} first={first} /><span className="d-status">Pending</span></span>
    }
    return <Value system={showing ? view : system} tokenKey={key} token={(showing ? next : now) ?? token} mode={m} first={first} />
  }
  const rows = (group: Group<Entry>) => group.rows.map(entry => ({ key: entry[0], removed: false, cells: [<span className={cx('k', (keptModesOf(system, entry[0]) || (p.readOnly && referenceLine(entry[1]))) && 'kept')} key="k" title={entry[0]}><TokenName text={entry[1].name ?? entry[0]} />{keptModesOf(system, entry[0]) ? <small>Kept as written · {keptModesOf(system, entry[0])!.reason}</small>
      // A draft's row says where its value came from (D079, sc-references-draft-color)
      : p.readOnly && referenceLine(entry[1]) ? <small>{referenceLine(entry[1])}</small> : null}</span>, ...shown.map(mode => <span key={mode || 'v'}>{cell(entry, mode)}</span>)] }))
  const set = (key: string) => p.ui.setEditing('token:' + key)
  const menu = (key: string, close: () => void) => <>
    <button className="it" onClick={() => { close(); set(key) }}><Icon name="pencil-simple" /><span>Edit</span><span className="sp" style={{ flex: 1 }} /><small>E</small></button>
    <button className="it" onClick={() => { close(); copy(tokenValue(system.tokens[key], modes[0])) }}><Icon name="copy" /><span>Copy value</span></button>
    <div className="sep" /><button className="it danger" onClick={() => { close(); p.ui.setDialog('remove-token:' + key) }}><Icon name="trash" /><span>Remove token</span></button></>
  // Long lists load 50 rows at a time; search covers all of them (sc-states-3, Long list)
  const [more, setMore] = useState(1)
  const visible = groups.filter(g => compact || filter === 'All' || g.name === filter)
  const total = visible.reduce((n, g) => n + g.rows.length, 0)
  const picked = route.entry ? visible.flatMap(g => g.rows).findIndex(([key]) => key === route.entry) + 1 : 0
  const limit = Math.max(more * 50, Math.ceil(picked / 50) * 50)
  const paged = total > limit
  let left = limit
  const page = paged ? visible.map(g => { const take = Math.max(0, Math.min(g.rows.length, left)); left -= take; return { ...g, rows: g.rows.slice(0, take) } }).filter(g => g.rows.length) : visible
  const title = area === 'color' ? 'Color tokens' : 'Typography tokens'
  const keptAll = keptIn(system, area)
  const keptGroup = (key: string) => area === 'color' ? nameOf(head(key)) : 'Styles'
  const kept = keptAll.filter(([key, item]) => matches(q, key, item.name ?? key, keptText(item.value)) && (compact || filter === 'All' || keptGroup(key) === filter))
  const tableGroups = withKept(page.map(g => ({ name: g.name, rows: rows(g) })), kept, keptGroup, entry => keptRow(entry, shown, first, false), system.order)
  const keptNames = [...new Set(keptAll.map(([key]) => keptGroup(key)))].filter(name => !allGroups.some(g => g.name === name))
  const rowMenu = (key: string, close: () => void) => system.tokens[key] ? menu(key, close) : keptMenu(p, system.unread![key], key, close)
  const line = [plural(base.length + keptAll.length, 'token'), paged ? 'showing ' + limit : area === 'color' ? (columns.many && !compact ? modes.length + ' modes, ' + columns.shown.length + ' shown' : modesLine(system)) : '', pendingLine(pending.list.length)].filter(Boolean).join(' · ')
  const pendingGroup = showing && !compact && filter !== 'All' && groups.some(g => g.name === filter && g.rows.some(([key]) => pending.tokens.has(key)))
  // Showing the pending change hides the group bar: the note under the table says what is shown (sc-color-proposed)
  const seg = compact ? (modes.length > 1 ? modes : undefined) : !pendingGroup && allGroups.length + keptNames.length > 1 ? ['All', ...allGroups.map(g => g.name), ...keptNames] : undefined
  return <Frame p={p} seg={seg} on={compact ? phoneMode : filter} onSeg={compact ? setPhoneMode : setFilter}>{p.bar}
    <PageHead title={title} line={line} tools={<Toolbar placeholder={'Search ' + area} q={q} setQ={setQ} more={<>{!compact && <ModesShown state={columns} label="Modes" />}<More onExport={p.onExport} /></>} onAdd={(p.readOnly || p.workspace.library) ? undefined : () => p.ui.setDialog('add-token:' + area)} add="Add token">
      {pending.tokens.size > 0 && <button className={cx('d-btn', showing && 'is-on')} aria-pressed={showing} onClick={() => { const g = allGroups.find(group => group.rows.some(([key]) => pending.tokens.has(key))); if (!showing && g && !compact) setFilter(g.name); setShowing(!showing) }}><Icon name="eye" size={14} /><span className="lt">{showing ? 'Showing ' + pending.tokens.size + ' pending' : 'Show pending'}</span></button>}</Toolbar>} />
    <div className="body">
      <SideScroll on={columns.all && !compact} n={shown.length}><Table editing={p.ui.editing.startsWith('token:') ? p.ui.editing.slice(6) : undefined} cols={colsFor(shown.length, compact)} labels={shown.map(m => m || 'Value')} empty={q ? <Empty icon="magnifying-glass" text={'No tokens match “' + q + '”.'} action="Clear" onAction={() => setQ('')} /> : <Empty icon="palette" text={'No ' + area + ' tokens yet.'} action={(p.readOnly || p.workspace.library) ? undefined : 'Add token'} onAction={() => p.ui.setDialog('add-token:' + area)} />}
        groups={tableGroups} selected={route.entry} onSelect={onSelect} {...((p.readOnly || p.workspace.library) ? {} : { onEdit: set, menu: rowMenu })} /></SideScroll>
      {paged && <div className="more50"><button className="d-btn quiet" onClick={() => setMore(Math.ceil(limit / 50) + 1)}>Show 50 more</button></div>}
      {pendingGroup && <p className="pendnote">Showing the group with the pending change. The other {plural(base.length - (groups.find(g => g.name === filter)?.rows.length ?? 0), 'token is', 'tokens are')} unchanged.</p>}
    </div></Frame>
}

// ---------- Spacing, Radius and borders, Elevation and Motion: one page each, the scale drawn, then the tokens (D039, D053).
// Where a system has no tokens for an area, the page opens empty and lists what the repo's CSS writes out.
function ScalePage(p: AreaProps & { area: 'spacing' | 'radius' | 'elevation' | 'motion' }) {
  const { workspace, route, area, compact } = p
  const { system } = workspace
  const pending = pendingOf(workspace)
  const code = useCode(workspace)
  const [q, setQ] = useState('')
  const [making, setMaking] = useState(false), [problem, setProblem] = useState('')
  const entries = tokensIn(system, area)
  const px = (key: string) => { const token = concrete(system, key); const v = token?.value as { value: number; unit: string } | number | undefined; return v === undefined || typeof v === 'object' && !('unit' in v) ? undefined : typeof v === 'number' ? v : toPx(v) }
  const shown = entries.filter(([key, token]) => matches(q, key, token.name ?? key, tokenValue(token)))
  const corners = shown.filter(([key]) => isCorner(key))
  const groups = groupRows(shown, ([key]) => head(key), nameOf)
  const onSelect = (key: string) => { if (route.entry !== key) go({ ...route, entry: key }); if (p.compact && p.workspace.system.tokens[key]) p.ui.setEditing('token:' + key); else p.onEntry('token:' + key) }
  const set = (key: string) => p.ui.setEditing('token:' + key)
  const preview = (key: string) => {
    const token = system.tokens[key]
    if (area === 'elevation') { const value = cssFlat(system, key); return value ? <ShadowSpecimen css={value} /> : null }
    if (area === 'motion') {
      const resolved = concrete(system, key)
      if (resolved?.type === 'duration') { const ms = msOf(resolved.value); return ms === undefined ? null : <DurationBar ms={ms} /> }
      if (resolved?.type === 'cubicBezier' && Array.isArray(resolved.value)) return <EasingCurve bezier={resolved.value as number[]} />
      return null
    }
    if (token.type === 'strokeStyle') return <span style={{ display: 'block', width: 96, height: 0, borderTop: '2px ' + (typeof token.value === 'string' && !isAlias(token.value) ? token.value : 'solid') + ' var(--ink-3)' }} />
    const value = px(key)
    if (value === undefined) return null
    if (area === 'radius' && isCorner(key)) return <RadiusCorner px={value} />
    if (area === 'radius') return <WidthBar px={value} />
    return <SpacingBar px={value} />
  }
  const rows = (group: Group<Entry>, varies?: Varies) => group.rows.map(([key, token]) => ({ key, cells: varies ? [<span className="k" key="k" title={key}><TokenName text={token.name ?? key} /></span>, ...settingCells(system, key, token, varies, compact)] : [
    <span className={cx('k', p.readOnly && referenceLine(token) && 'kept')} key="k" title={key}><TokenName text={token.name ?? key} />{p.readOnly && referenceLine(token) && <small>{referenceLine(token)}</small>}</span>,
    area === 'elevation' || area === 'motion'
      ? <span key="v" className="vt" title={tokenValue(token)}><Value system={system} tokenKey={key} token={token} /></span>
      : <span key="v" className="cellpend"><Value system={system} tokenKey={key} token={token} /> {(() => { const v = px(key); return isAlias(token.value) && v !== undefined ? <span className="m">{v}px</span> : null })()}{pending.tokens.has(key) && <span className="d-status">Pending</span>}</span>,
    ...(compact ? [] : [<span key="p">{preview(key)}</span>])] }))
  const menu = (key: string, close: () => void) => <>
    <button className="it" onClick={() => { close(); set(key) }}><Icon name="pencil-simple" /><span>Edit</span><span className="sp" style={{ flex: 1 }} /><small>E</small></button>
    <button className="it" onClick={() => { close(); copy(tokenValue(system.tokens[key])) }}><Icon name="copy" /><span>Copy value</span></button>
    <div className="sep" /><button className="it danger" onClick={() => { close(); p.ui.setDialog('remove-token:' + key) }}><Icon name="trash" /><span>Remove token</span></button></>
  const rad = area === 'radius' && corners.length > 0 && <div className="rads">{corners.map(([key]) => { const size = px(key); return size === undefined ? null :
    <div key={key} style={{ display: 'grid', gap: 10, justifyItems: 'start' }}><span className="rad" style={{ borderRadius: size }} />
      <span><b style={{ font: 'var(--type-body-strong)', display: 'block' }}>{system.tokens[key].name ?? key}</b><small style={{ font: 'var(--type-label)', color: 'var(--ink-3)' }}>{size}px</small></span></div> })}</div>
  // "Make tokens from them": the code's values as one pending change, opened on the change page (D055)
  const make = async () => {
    setMaking(true); setProblem('')
    try { const proposal = await request<{ id: string }>('/api/workspace/' + workspace.repo.id + '/code-tokens', { area }); await p.onRefresh(); p.onReview(proposal.id) }
    catch (e) { setProblem((e as Error).message) } finally { setMaking(false) }
  }
  const title = areas[area].title
  const none = entries.length === 0 && !keptIn(system, area).length
  const shadows = shadowsIn(code), motion = motionIn(code)
  const borderTokens = entries.some(([key]) => !isCorner(key))
  const borders = code?.borders ?? []
  const where = (items: { file: string }[]) => whereOf(items)
  const std = useCodeOnly(p, area, entries.length + keptIn(system, area).length)
  // The line under the title: how many tokens, and for an empty area what the code holds instead
  const line = area === 'elevation' || area === 'motion'
    ? [none ? 'No tokens yet' : plural(entries.length, 'token'), none && area === 'elevation' && shadows.length ? plural(shadows.length, 'shadow') + ' in the code' : '',
      none && std.has ? std.line : '', !std.has && none && area === 'motion' && motion.length ? [motion.filter(m => m.kind === 'animation').length && plural(motion.filter(m => m.kind === 'animation').length, 'animation'), motion.filter(m => m.kind === 'transition').length && plural(motion.filter(m => m.kind === 'transition').length, 'transition')].filter(Boolean).join(', ') + ' in the code' : '', pendingLine(pending.list.length)].filter(Boolean).join(' · ')
    : [none && std.has ? 'No tokens yet' : plural(entries.length + keptIn(system, area).length, 'token'), std.line, settingLine(variesBy(system, entries.map(([key]) => key))), area === 'radius' && !borderTokens ? 'no border tokens yet' : '', pendingLine(pending.list.length)].filter(Boolean).join(' · ')
  const empty = q ? <Empty icon="magnifying-glass" text={'No tokens match “' + q + '”.'} action="Clear" onAction={() => setQ('')} />
    : <Empty icon="palette" text={'No ' + area + ' tokens yet.'} action={(p.readOnly || p.workspace.library) ? undefined : 'Add token'} onAction={() => p.ui.setDialog('add-token:' + area)} />
  // Elevation and Motion get Add token once they hold tokens, as every area does (build questions 16 Dec 19:45)
  const tools = none && (area === 'elevation' || area === 'motion') ? undefined
    : <Toolbar placeholder={'Search ' + (area === 'radius' ? 'radius and borders' : area)} q={q} setQ={setQ} more={<More onExport={p.onExport} />} onAdd={!(p.readOnly || p.workspace.library) ? () => p.ui.setDialog('add-token:' + area) : undefined} add="Add token" />
  const kept = keptIn(system, area).filter(([key, item]) => matches(q, key, item.name ?? key, keptText(item.value)))
  const rowMenu = (key: string, close: () => void) => system.tokens[key] ? menu(key, close) : keptMenu(p, system.unread![key], key, close)
  const varied = new Map(groups.map(g => [g.name, variesBy(system, [...g.rows.map(([key]) => key), ...kept.filter(([key]) => nameOf(head(key)) === g.name).map(([key]) => key)])]))
  const table = <Table editing={p.ui.editing.startsWith('token:') ? p.ui.editing.slice(6) : undefined} cols={compact ? 'minmax(0,1fr) auto' : 'minmax(260px,1fr) minmax(0,220px) minmax(0,260px)'} labels={compact ? ['Value'] : ['Value', '']} empty={empty}
    groups={withKept(groups.map(g => { const varies = varied.get(g.name); return { name: g.name, rows: rows(g, varies), labels: settingLabels(varies, compact) } }), kept, key => nameOf(head(key)), entry => keptRow(entry, [''], undefined, !compact, varied.get(nameOf(head(entry[0]))), compact), system.order)} {...(area === 'elevation' || area === 'motion' ? {} : { selected: route.entry, onSelect, ...((p.readOnly || p.workspace.library) ? {} : { onEdit: set, menu: rowMenu }) })} />
  return <Frame p={p}>{p.bar}
    <PageHead title={title} line={line} tools={tools} />
    <div className="body">{std.node}{std.has && !none && <h2 className="ovs std-h">Tokens<small>{entries.length + keptIn(system, area).length}</small></h2>}{rad}
      {problem && <div className="d-banner"><Icon name="warning" size={14} /><span>{problem}</span></div>}
      {std.has && none && !q ? null : area === 'elevation' && none && !q ? <>{shadows.length > 0 ? <EmptyRow icon="stack" title={elevationEmpty(shadows)} action="Make tokens from them" onAction={() => void make()} busy={making} /> : <Empty icon="stack" text="No elevation tokens yet." />}<ShadowTiles shadows={shadows} /></>
        : area === 'motion' && none && !q ? <>{motion.length > 0 ? <EmptyRow icon="wave-sine" title={motionEmpty(motion)} action="Make tokens from them" onAction={() => void make()} busy={making} /> : <Empty icon="wave-sine" text="No motion tokens yet." />}<MotionTiles motion={code?.motion ?? []} /></>
          : (area === 'elevation' || area === 'motion') && !kept.length && !q ? <TokenTiles system={system} keys={groups.flatMap(g => g.rows.map(([key]) => key))} onEdit={(p.readOnly || p.workspace.library) ? undefined : set} />
          : table}
      {area === 'radius' && !borderTokens && !q && borders.length > 0 && <>
        <div style={{ marginTop: 40 }} /><EmptyRow icon="square" title={bordersEmpty(borders, code!.borderPlaces, borders.map(b => ({ file: b.first.file })))} action="Make tokens from them" onAction={() => void make()} busy={making} />
        <BorderTiles borders={borders} where={where(borders.map(b => ({ file: b.first.file })))} /></>}
    </div></Frame>
}

// ---------- Elevation and Motion with tokens: a tile per token (sc-elevation-tokens, sc-motion-tokens; build questions 16 Dec
// 19:55, 20:05): the white card with the shadow, or moving across its lane with the duration or the easing (an easing at the
// system's duration), the name and value under it. A tile opens the token, as a row does.
function TokenTiles({ system, keys, onEdit }: { system: System; keys: string[]; onEdit?: (key: string) => void }) {
  const runs = systemDuration(system)
  return <div className="ovg2">{keys.map(key => {
    const shadow = system.tokens[key].type === 'shadow' ? shadowOf(system, key) : undefined, motion = shadow ? undefined : motionOf(system, key)
    const card = shadow ? <ShadowCard shadow={shadow.css} /> : motion ? <MotionCard seconds={motion.seconds ?? runs?.seconds ?? 0.3} easing={motion.easing ?? 'linear'} /> : null
    const small = shadow?.text ?? motion?.text ?? tokenValue(system.tokens[key])
    const name = system.tokens[key].name ?? key
    return onEdit ? <button type="button" className="ovk" key={key} onClick={() => onEdit(key)}><div className="t">{card}</div><b title={name}>{name}</b><small title={small}>{small}</small></button>
      : <Tile key={key} name={name} small={small}>{card}</Tile>
  })}</div>
}

// ---------- Typography, Overview: the fonts, then the type scale set in them, each style's own name set in itself
function TypographyOverview(p: AreaProps) {
  const { system } = p.workspace
  const pending = pendingOf(p.workspace)
  const { styles, sizes, fonts } = useMemo(() => {
    const styles = textStyles(system)
    return { styles, sizes: styles.length ? [] : typeSizes(system), fonts: fontsOf(system, styles) }
  }, [system])
  const editable = !(p.readOnly || p.workspace.library)
  const entries = tokensIn(system, 'typography').length, kept = keptIn(system, 'typography').length
  const code = useCodeOnly(p, 'typography', entries + kept)
  const nameOfKey = (key: string) => <span data-n="" key={key} title={key}>{key}</span>
  const row = (style: TextStyle) => <div data-tr="" key={style.key}>
    <span data-s="" style={{ fontFamily: style.family ?? fonts[0]?.css, fontSize: style.size, lineHeight: style.line === undefined ? 'normal' : style.line + 'px', fontWeight: cssWeight(style.weights[0]) }}>{style.label}</span>
    <span data-m="">{nameOfKey(style.key)}<span>{[style.size + (style.line === undefined ? '' : ' / ' + style.line), style.weights.map(weightName).join(', '), style.family && fontLabel(firstFont(style.family))].filter(Boolean).join(' · ')}</span></span></div>
  const section = (title: string, list: TextStyle[]) => <section key={title}><h3>{title}<small>{list.length}</small></h3>{list.map(row)}</section>
  // sc-typography-scale, -names, -parts, -sizes: headings, text, caption and code, as the system names them, then its fonts
  return <Frame p={p}>{p.bar}
    {/* One count per noun (journey sims round 5, F4): values kept as written count here as on Tokens and the Overview (D072) */}
    <PageHead title="Typography" line={[entries + kept ? plural(entries + kept, 'token') : 'No tokens yet', joinedLine(styles), code.line, pendingLine(pending.list.length)].filter(Boolean).join(' · ')} />
    <div className="body">{code.node}{code.has && entries > 0 && <h2 className="ovs std-h">Tokens<small>{entries}</small></h2>}
      {entries || styles.length || fonts.length ? <div data-ty="">
        {fonts.length > 0 && <section><h3>Families<small>{fonts.length}</small></h3>{fonts.map(font => {
          // The weights the styles use, each set in itself
          const weights = [...new Map(styles.filter(style => style.family && firstFont(style.family) === font.name).flatMap(style => style.weights).map(weight => [cssWeight(weight), weight])).entries()].sort(([a], [b]) => a - b)
          return <div data-tr="" data-f="" key={font.name}><span data-s="" style={{ fontFamily: font.css, fontSize: 32, lineHeight: '40px' }}>{fontLabel(font.name)}
            {weights.length > 0 && <span data-w="">{weights.map(([css, weight]) => <span key={css} style={{ fontWeight: css }}>{weightName(weight)}</span>)}</span>}</span>
            <span data-m="">{font.keys.map(nameOfKey)}</span></div>
        })}</section>}
        {styleGroups(styles).map(group => section(group.title, group.styles))}
        {sizes.length > 0 && section('Sizes', sizes)}
        {!styles.length && <section><h3>Text styles<small>0</small></h3><div data-add=""><span>No text styles yet.</span>{editable && <button className="d-btn" onClick={() => p.ui.setDialog('add-token:typography')}>Add style</button>}</div></section>}
      </div> : code.has ? null : <Empty icon="text-aa" text="No typography tokens yet." action={editable ? 'Add token' : undefined} onAction={() => p.ui.setDialog('add-token:typography')} />}
    </div></Frame>
}

// ---------- Color, Contrast: the system's own text, surface and focus-ring colors, measured in every mode
function ContrastPage(p: AreaProps) {
  const { system } = p.workspace
  const modes = modesOf(system)
  // Only confirmed pairs are listed and counted; failing pairs Declar couldn't confirm go on the quiet line (00:52)
  const every = useMemo(() => contrastPairs(system), [system])
  // A system's own list (Primer's) keeps its order: sc-library-contrast lists the pairs as the list does
  const pairs = useMemo(() => {
    const confirmed = every.filter(pair => pair.confirmed), own = system.contrastPairs?.pairs
    if (!own?.length) return confirmed
    const at = new Map(own.map((pair, i) => [pair.fg + '|' + pair.bg, i]))
    return confirmed.map((pair, i) => ({ pair, i })).sort((a, b) => (at.get(a.pair.fg + '|' + a.pair.bg) ?? own.length + a.i) - (at.get(b.pair.fg + '|' + b.pair.bg) ?? own.length + b.i)).map(item => item.pair)
  }, [every, system.contrastPairs])
  // An imported system's page (sc-library-contrast, sc-figma-contrast): the line says whose pairs and where they fail, no
  // banner, pairs by kind, and the modes shown at first are the first two and the first one where a pair fails
  const source = imported(system)
  const firstFail = modes.find(mode => pairs.some(pair => pair.modes[mode] && !pair.modes[mode]!.pass))
  // sc-phone-library-contrast: on a phone an imported system shows ONE mode at a time, the one the line names (the first with
  // a fail, else the first), picked with the same Show modes control
  const one = source && p.compact && modes.length > 1
  const picked = useShownModes(modes, one ? [firstFail ?? modes[0]] : source && firstFail && !modes.slice(0, 2).includes(firstFail) ? [...modes.slice(0, 2), firstFail] : undefined)
  const columns = modes.length ? (p.compact && !one ? modes : picked.shown) : ['']
  const quiet = every.filter(pair => !pair.confirmed).flatMap(pair => { const ratios = Object.entries(pair.modes).filter(([, m]) => m && !m.pass).map(([mode, m]) => ({ mode, ratio: m!.ratio, needs: 0 })); return ratios.length ? [{ fg: pair.fg, bg: pair.bg, kind: pair.kind, ratios }] : [] })
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('All')
  const [quietOpen, setQuietOpen] = useState(false)
  const level = system.contrast ?? 'AA'
  const failsIn = (pair: Pair) => (modes.length ? modes : ['']).filter(mode => pair.modes[mode] && !pair.modes[mode]!.pass)
  const failing = pairs.filter(pair => failsIn(pair).length)
  const failModes = (modes.length ? modes : ['']).filter(mode => pairs.some(pair => pair.modes[mode] && !pair.modes[mode]!.pass))
  const failIn = (mode: string) => pairs.filter(pair => pair.modes[mode] && !pair.modes[mode]!.pass).length
  const shown = pairs.filter(pair => matches(q, pair.fg, pair.bg) && (filter === 'All' || (filter === 'Failing') === !!failsIn(pair).length))
  const pending = pendingOf(p.workspace)
  // What the pending changes would do to a failing pair, in the design's words ("→ 9.2" after Fails)
  const after = useMemo(() => pending.list.length ? contrastPairs(pending.view) : [], [pending.list, pending.view])
  const afterIn = (pair: Pair, mode: string) => after.find(a => a.fg === pair.fg && a.bg === pair.bg)?.modes[mode]
  const allFixed = !!pending.list.length && failing.length > 0 && failing.every(pair => failsIn(pair).every(mode => afterIn(pair, mode)?.pass))
  const fixed = pending.list.length === 1 && allFixed
  const sameFail = failing.length > 0 && new Set(failing.map(pair => pair.fg)).size === 1 && failModes.length === 1
  const cell = (pair: Pair, mode: string) => {
    const m = pair.modes[mode]
    if (!m) return <span className="m">Not measured</span>
    const next = !m.pass ? afterIn(pair, mode) : undefined
    // A translucent fill sits on the system's own page for that mode, as its ratio is measured (sc-library-contrast)
    const ground = pageGround(system, mode || undefined), fill = css(system, pair.bg, mode || undefined)
    const bg = `linear-gradient(${fill}, ${fill}), rgb(${ground.slice(0, 3).map(c => Math.round(c * 255)).join(' ')})`, fg = css(system, pair.fg, mode || undefined)
    const swatch = pair.kind !== 'text' ? <span className="aa" style={{ background: bg, boxShadow: `inset 0 0 0 2px ${fg}` }} /> : <span className="aa" style={{ background: bg, color: fg }}>Aa</span>
    return <span className="cr">{swatch}<span className="v">{m.ratio >= 21 ? '21' : (Math.floor(m.ratio * 10 + 1e-9) / 10).toFixed(1)}</span>
      {m.pass ? <span className="lv">{m.level}</span> : <span className="lv fail"><Icon name="x-circle" size={12} />Fails</span>}
      {next && ratioText(next.ratio) !== ratioText(m.ratio) && <span className="lv" style={{ color: 'var(--ink-3)', display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' }} title="After the pending change"><Icon name="arrow-right" size={12} />{ratioText(next.ratio)}</span>}</span>
  }
  const rowFor = (pair: Pair) => ({ key: pair.fg + '|' + pair.bg, cells: [
    <span className="blk" key="n"><span className="k" style={{ display: 'block' }}><TokenName text={pair.fg} /></span><span className="m" style={{ font: 'var(--type-label)' }}>on {pair.bg}</span></span>,
    ...(p.compact && !one ? [<span className="blk" key="m">{columns.map(mode => <span key={mode} style={{ display: 'block', font: 'var(--type-label)' }}><span className="m">{mode ? mode + ' ' : ''}</span>{pair.modes[mode] ? ((Math.floor(pair.modes[mode]!.ratio * 10 + 1e-9) / 10).toFixed(1)) + ' ' : ''}
      {pair.modes[mode] && (pair.modes[mode]!.pass ? pair.modes[mode]!.level : 'Fails')}</span>)}</span>] : columns.map(mode => <span key={mode}>{cell(pair, mode)}</span>))] })
  const rows = shown.map(rowFor)
  const quietRows = every.filter(pair => !pair.confirmed && Object.values(pair.modes).some(m => m && !m.pass) && matches(q, pair.fg, pair.bg)).map(rowFor)
  const own = system.contrastPairs?.owner
  const sourceLine = [own ? plural(pairs.length, 'pair') + ' from ' + own + '’s own list' : pairs.length + (pairs.every(pair => pair.kind === 'text') ? ' text' : '') + ' pair' + (pairs.length === 1 ? '' : 's'),
    modes.length > 1 ? plural(modes.length, own ? 'theme' : 'mode') : '',
    failing.length ? failing.length + ' fail' + (failModes.length === 1 && failModes[0] ? ', all in ' + failModes[0] : '') : 'every pair passes', pendingLine(pending.list.length)].filter(Boolean).join(' · ')
  const kinds = ([['text', 'Text pairs'], ['ring', 'Focus rings'], ['border', 'Borders']] as const).map(([kind, name]) => ({ name, rows: rows.filter((_, i) => shown[i].kind === kind) })).filter(group => group.rows.length)
  const line = source && pairs.length ? sourceLine : pairs.length ? [`Text needs ${needed('text', level)}, focus rings 3`, failing.length ? (sameFail ? failing.length + ' fail, all ' + failing[0].fg + ' in ' + failModes[0] : plural(failing.length, 'pair') + ' fail') : 'every pair passes', pendingLine(pending.list.length) + (fixed ? ' fixes them' : '')].filter(Boolean).join(' · ') : ''
  return <Frame p={p} seg={['All', 'Failing', 'Passing']} on={filter} onSeg={setFilter}>{p.bar}
    <PageHead title="Color contrast" line={line} tools={<Toolbar placeholder="Search pairs" q={q} setQ={setQ}>{(!p.compact || one) && <ModesShown state={picked} label="Show modes" filled={source} wide note={mode => failIn(mode) ? failIn(mode) + ' fail' : 'All pass'} />}</Toolbar>} />
    <div className={one ? 'body ct1' : 'body'}>
      {!!failing.length && !source && <div className="d-banner"><Icon name="warning" size={14} /><span>{plural(failing.length, 'pair')} fail{failing.length === 1 ? 's' : ''}{failModes.length ? ' in ' + failModes.join(' and ') : ''}.{fixed ? ' One pending change, ' + pending.list[0].title + ', fixes all of them.' : ''}</span>
        {fixed && <><span className="sp" style={{ flex: 1 }} /><button className="d-btn on-window" onClick={() => p.onReview(pending.list[0].id)}>Review fix</button></>}</div>}
      {pairs.length
        ? <SideScroll on={picked.all && !p.compact} n={columns.length}><Table editing={p.ui.editing.startsWith('token:') ? p.ui.editing.slice(6) : undefined} cols={one ? 'minmax(0,1fr) auto' : source && !p.compact ? `minmax(0,1.3fr) repeat(${columns.length}, minmax(0,1fr))` : colsFor(columns.length, p.compact)} labels={p.compact && !one ? ['Contrast'] : columns.map(m => m || 'Value')} groups={!rows.length ? [] : source ? kinds : [{ name: 'Pairs', rows }]} empty="No pairs match." /></SideScroll>
        : !quiet.length && <div className="empty-note">No colors to compare yet. Declar finds them by their names, such as text, background and focus.</div>}
      {/* sc-library-contrast: the pairs Declar couldn't confirm are one line, and open as the same rows under it */}
      {source ? !!quietRows.length && <><div className="qline">{plural(quietRows.length, 'more pair')} Declar couldn’t confirm {quietRows.length === 1 ? 'is' : 'are'} used together<span>·</span>
        <button aria-expanded={quietOpen} onClick={() => setQuietOpen(!quietOpen)}>{quietOpen ? 'Hide' : 'Show'}</button></div>
        {quietOpen && <div className="pt qrows" style={{ '--cols': one ? 'minmax(0,1fr) auto' : p.compact ? colsFor(1, true) : `minmax(0,1.3fr) repeat(${columns.length}, minmax(0,1fr))` } as CSSProperties}>{quietRows.map(row => <div className="tr" key={row.key}>{row.cells}</div>)}</div>}</>
        : <QuietPairs pairs={quiet} />}
    </div></Frame>
}

// ---------- The docked editor and the dialogs (rendered inside the project shell)
export function AreaOver({ workspace, route, ui, refresh, onReview, compact, onAsk, onSpot }: { workspace: Workspace; route: Route; ui: AreaUi; refresh: () => Promise<void>; onReview: (id: string) => void; compact: boolean
  /** A phone's token sheet: puts the token in the composer and opens the conversation (sc-phone-token) */ onAsk?: (entry: string) => void
  /** A token's Used on screen, asked about: the token and the screen's picture into the composer */ onSpot?: (entry: string, picture: File) => void }) {
  if (route.page !== 'project') return null
  const done = async (change?: string) => { await refresh(); shut('outside'); ui.setDialog(''); if (change) onReview(change) }
  // Closing the panel (QA 17 Dec 12:29; WAI-ARIA dialog pattern): the edited row stops being selected, so after a mouse
  // close it looks like any other row; a close by X or Esc puts focus back on the row, where only :focus-visible draws a ring.
  // A click outside leaves focus where it went.
  const shut = (how?: 'outside') => {
    const key = ui.editing.startsWith('token:') ? ui.editing.slice(6) : ''
    ui.setEditing('')
    if (route.entry && route.entry === key) go({ ...route, entry: undefined })
    if (how !== 'outside' && key) requestAnimationFrame(() => document.querySelector<HTMLElement>('.pt .tr[tabindex]:has([title="' + CSS.escape(key) + '"])')?.focus())
  }
  const [dialogKind, dialogArg] = [ui.dialog.slice(0, ui.dialog.indexOf(':') < 0 ? undefined : ui.dialog.indexOf(':')), ui.dialog.includes(':') ? ui.dialog.slice(ui.dialog.indexOf(':') + 1) : '']
  return <>
    {ui.editing && compact && ui.editing.startsWith('token:') && workspace.system.tokens[ui.editing.slice(6)] && onAsk
      ? <Editor key={ui.editing} workspace={workspace} entry={ui.editing} close={shut} saved={done} onReview={onReview} onAsk={onAsk} onSpot={onSpot} />
      : ui.editing && <>{compact && <div className="dock-scrim" onPointerDown={() => ui.setEditing('')} />}
      <div className="dock"><Editor key={ui.editing} workspace={workspace} entry={ui.editing} close={shut} saved={done} onReview={onReview} onSpot={onSpot} /></div></>}
    {dialogKind === 'add-token' && <AddTokenDialog workspace={workspace} area={dialogArg as Area} close={() => ui.setDialog('')} saved={done} />}
    {dialogKind === 'add-mode' && <AddModeDialog workspace={workspace} close={() => ui.setDialog('')} saved={done} />}
    {dialogKind === 'remove-token' && <RemoveToken workspace={workspace} id={dialogArg} close={() => ui.setDialog('')} saved={done} />}
  </>
}
function RemoveToken({ workspace, id, close, saved }: { workspace: Workspace; id: string; close: () => void; saved: (change?: string) => Promise<void> }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { system } = workspace
  const users = Object.entries(system.tokens).filter(([, token]) => JSON.stringify(token).includes('{' + id + '}')).map(([key]) => key)
  // Where the app uses it, from the same /usage call the token panel makes: it goes in the change's why (build questions 16 Dec 20:30)
  const usage = useUsage(workspace.repo.id, id)
  const save = async () => {
    setBusy(true)
    const token = system.tokens[id]
    const places = usage?.screens.reduce((sum, s) => sum + s.count, 0) ?? 0
    const lose = !token ? 'this value' : token.type === 'color' ? 'this color' : token.type === 'typography' ? 'this style' : 'this value'
    const why = 'Removes ' + id + '.' + (places ? ' It is used in ' + plural(places, 'place') + ' on ' + plural(usage!.screens.length, 'screen') + ', and they lose ' + lose + ' once this is applied.' : '')
    // A value kept as written is removed as itself (D072)
    const draft = token ? { ...removeTokenDraft(system, id), rationale: why } : { title: 'Remove ' + id, rationale: why, changes: [{ kind: 'unread' as const, id, value: null }] }
    try { const change = await api.draft(workspace.repo.id, draft); await saved(change.id) } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  // Blocked while another token refers to it (sc-remove-token-blocked): one by name, two or three by name, more as the first three and N more
  const named = users.length > 3 ? users.slice(0, 3).join(', ') + ' and ' + (users.length - 3) + ' more' : users.length > 1 ? users.slice(0, -1).join(', ') + ' and ' + users[users.length - 1] : users[0]
  return <Dialog title={'Remove ' + id} lede={users.length ? named + ' still ' + (users.length === 1 ? 'refers' : 'refer') + ' to it. Change ' + (users.length === 1 ? 'it' : 'those') + ' first.' : 'This makes a change you review. Nothing is removed until you apply it.'} width={460} close={close}>
    {error && <p className="d-err">{error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button><button className="d-btn destroy" disabled={busy || users.length > 0} onClick={() => void save()}>Remove</button></div>
  </Dialog>
}
