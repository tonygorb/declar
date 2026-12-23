// Ask Declar to fix something (build step 4), from the design change_card(), changes(), cmp_stage(), change_detail()
// and tools/more.py run_log(), change_rejected(), revert_drafted(): the change card under Declar's reply, the Changes list, and one
// change page for every state (Now/After stage, why, "What changes" rows; Before/Now and Revert once applied, D042).
// Every number is measured from the system (shared/changes.ts); every value is the system's own.
import { DiffCode } from './code-block.tsx'
import { Prose } from './reply.tsx'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { previewOf, type Look, changesLine, describe, failRange, stageOf, surfacesLine, statusOf, revertedBy, touches, placesOf, newModeOf, versionOf, failsContrast, textDiff, systemAt, type Row, type Stage } from '../../shared/changes.ts'
import { linesTouched, type Change, type Proposal, type Token } from '../../shared/system.ts'
import { blocksOf, holdsExact, configPlaces, editedLine, stuckLine, listed, typedKinds, utility, type ColorRoles, type TypedKind, type TypedName } from '../../shared/color-roles.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { leftLine, restLines, restOf, type LeftBy, type Rest } from '../../shared/left-colors.ts'
import { draftedSystem, newTokens, sideOf, type SecondPick } from '../../shared/second.ts'
import type { System } from '../../shared/system.ts'
import { request } from '../api.ts'
import { diffRows } from './check.tsx'
import { nearby, type Around } from './diff-lines.ts'
import { lineCount } from './diff-lines.ts'
import { Icon } from './icons.tsx'
import { areaOf, authorName, plural, version, writesNote, wroteNote } from './model.ts'
import { ago } from './pages.tsx'
import { partOf, placesLine, runsLine, valuesAsk, valuesEdited, valuesOf, valuesStuck } from './part-words.ts'
import { href } from './route.ts'
import { ChangeBar, FloatBar, PageHead, Popover, cx, toast, useCompact } from './shell.tsx'
import { ModePick, copy } from './areas-parts.tsx'
import { Empty, StaleBanner } from './states.tsx'
import { DurationBar, EasingCurve, RadiusCorner, ShadowSpecimen, SpacingBar, WidthBar, isCorner, msOf } from './specimens.tsx'
import './changes.css'
import type { PublishPreview } from '../../server/publish.ts'

const scope = (id: string) => '/api/workspace/' + id
type Line = { a: number; b: number; text: string }
type Context = Around<Line>
export const changesApi = {
  undo: (repo: string, id: string) => request<Workspace>(scope(repo) + '/undo', { id }),
  /** D132: Save as a rule, Not now, and the saved card's Undo */
  rule: (repo: string, action: 'save' | 'dismiss' | 'undo', thread: string, index: number) => request<Workspace>(scope(repo) + '/rule-' + action, { thread, index }),
  undoRevision: (repo: string, id: string) => request<Workspace>(scope(repo) + '/undo-revision', { id }),
  /** The component cleanup (D146): Undo right after Apply, the files back at once */
  partUndo: (repo: string, id: string) => request<Workspace>(scope(repo) + '/part-undo', { id }),
  revert: (repo: string, id: string) => request<Proposal>(scope(repo) + '/revert', { id }),
  context: (repo: string, id: string) => request<Context[][]>(scope(repo) + '/code-context', { id }),
  preview: (repo: string) => request<PublishPreview>(scope(repo) + '/publish'),
  publish: (repo: string, input: { title: string; digest: string; mode: 'new' | 'update'; update?: boolean; thread?: string; leaveOut?: boolean }) => request<{ number: number; url: string; updated: boolean; thread: string }>(scope(repo) + '/publish', input),
  publishNew: (repo: string, input: { owner: string; name: string; visibility: 'private' | 'public'; digest: string; thread?: string }) => request<{ url: string; slug: string; thread: string }>(scope(repo) + '/publish-new', input),
  updateMain: (repo: string, thread?: string) => request<{ pulled: number; thread?: string }>(scope(repo) + '/update-main', thread ? { thread } : {}),
  ready: (repo: string, number: number) => request(scope(repo) + '/pr-ready', { number }),
  prState: (repo: string) => request<{ state?: string }>(scope(repo) + '/pr-state', {})
}

/** A change Declar or you can review here: not an import, a Library duplicate, a references draft or a code-only Check fix (their own pages). */
// A Fix all change (D112) is read on the change page, by area, whatever it holds
export const isPlainChange = (proposal: Proposal) => proposal.origin?.kind === 'check' || proposal.origin?.kind === 'color-roles' || proposal.origin?.kind === 'part' || !proposal.origin && !(proposal.changes.length > 0 && proposal.changes.every(c => c.kind === 'code'))

// ---------- The specimen on a stage: the token in use, drawn with the system's own values
function Specimen({ stage, side, small }: { stage: Stage; side: 'now' | 'after'; small?: boolean }) {
  const v = stage[side]
  if (!v) return <span className="dim">Not in the system</span>
  const ground = stage.surface || 'transparent'
  if (stage.role === 'ring') return small
    ? <span className="pbtn" style={{ boxShadow: `0 0 0 2px ${ground}, 0 0 0 4px ${v.css}` }}>Save</span>
    : <span className="rbtn" style={{ boxShadow: `0 0 0 2px ${ground}, 0 0 0 4px ${v.css}` }}>Save changes</span>
  if (stage.role === 'text') return <span style={{ color: v.css, font: small ? '500 15px/1 var(--sans)' : '500 28px/1 var(--sans)' }}>Ag</span>
  if (stage.role === 'surface') return <span style={{ background: v.css, color: stage.ink, padding: small ? '6px 12px' : '18px 28px', borderRadius: 12, font: 'var(--type-body)', boxShadow: '0 1px 2px rgba(0,0,0,.08)' }}>Ag</span>
  // Shadow, duration, easing and dimension tokens show the area's own specimen (D056): the Elevation card, the Motion bar or curve, the Spacing bar, the Radius corner
  if (stage.kind === 'shadow' && v.css) return <ShadowSpecimen css={v.css} big={!small} />
  if (stage.kind === 'duration') { const ms = msOf(v.resolved); if (ms !== undefined) return <DurationBar ms={ms} max={small ? 120 : 240} /> }
  if (stage.kind === 'cubicBezier' && Array.isArray(v.resolved)) return small ? <EasingCurve bezier={v.resolved as number[]} width={48} height={24} /> : <EasingCurve bezier={v.resolved as number[]} width={120} height={64} />
  if (stage.kind === 'dimension') {
    const r = v.resolved as { value: number; unit: string } | undefined
    const px = r && typeof r.value === 'number' ? (r.unit === 'rem' ? r.value * 16 : r.value) : undefined
    const area = areaOf(stage.key, { type: 'dimension' } as Token)
    if (px !== undefined && area === 'spacing') return <SpacingBar px={px} max={small ? 120 : 240} />
    if (px !== undefined && area === 'radius') return isCorner(stage.key) ? <RadiusCorner px={px} size={small ? 28 : 56} /> : <WidthBar px={px} />
  }
  if (stage.kind === 'color' && v.css) return <span style={{ width: small ? 40 : 96, height: small ? 26 : 56, borderRadius: 10, background: v.css, boxShadow: 'inset 0 0 0 1px rgba(127,127,127,.25)' }} />
  return <span style={{ font: small ? 'var(--type-label-strong)' : 'var(--type-heading)' }}>{v.value}</span>
}
const fact = (stage: Stage, side: 'now' | 'after', same = false): ReactNode => {
  const v = stage[side]
  if (!v) return stage.label || 'Not in the system'
  const m = v.measured
  if (!m) return [stage.label, v.value].filter(Boolean).join(' · ')
  // The range on the failing surfaces only, then the shared surfaces line, so a passing surface is never counted as below
  const fails = failsContrast(m)
  const text = [stage.label, failRange(m) + ' · ' + (same && !fails ? 'the same ' + m.surfaces + ' surfaces' : surfacesLine(m.surfaces, m.failing, m.need))].filter(Boolean).join(' · ')
  // A failing ratio (under 4.5 for text, under 3 for a ring or other non-text) carries the D038 error icon, and its
  // number and words read in ink. The change is still drafted and Apply stays on: you decide (design questions, 13 Dec)
  return fails ? <span className="fails"><Icon name="x-circle" size={12} />{text}</span> : text
}
const dark = (css?: string) => { const m = css?.match(/^#([0-9a-f]{6})/i); if (!m) return false; const n = parseInt(m[1], 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 128 }

/** The Now/After stage (cmp_stage): each half painted the system's own surface in the mode the change touches. */
// D130 (sc-change-preview): the same small page, painted with the system Now and After: page, card, text, muted text, a focused
// field, a primary and a plain button, and the chart colors when the system has them, in the system's own colors and radius
function LookSample({ look }: { look: Look }) {
  const r = look.radius ?? '8px', line = look.border ?? look.muted
  return <div className="lks" style={{ background: look.page, color: look.ink }}>
    <div className="lk-card" style={{ background: look.card, borderColor: line, borderRadius: r }}>
      <b>Your account</b><small style={{ color: look.muted }}>Change your plan or billing.</small>
      <span className="lk-in" style={{ borderColor: look.field ?? line, borderRadius: r, color: look.muted, boxShadow: look.ring ? '0 0 0 2px ' + look.ring : undefined }}>name@example.com</span>
      <span className="lk-acts"><span className="lk-b" style={{ background: look.primary ?? look.ink, color: look.onPrimary ?? look.page, borderRadius: r }}>Save changes</span>
        <span className="lk-b" style={{ borderColor: line, borderRadius: r }}>Cancel</span></span>
      {!!look.charts?.length && <span className="lk-ch">{look.charts.map((c, i) => <i key={i} style={{ background: c, height: [60, 90, 45, 75, 100, 55, 80, 65][i % 8] + '%', borderRadius: r === '0' ? 0 : 3 }} />)}</span>}
    </div></div>
}
/** Where a revert's change came from, through a revert of a revert too */
const originOf = (proposals: Proposal[], id?: string): Proposal['origin'] => {
  for (let item = proposals.find(p => p.id === id), i = 0; item && i < 50; item = proposals.find(p => p.id === item!.revertOf), i++) if (item.origin) return item.origin
  return undefined
}
/** The Preview a change has, or undefined when none of what it moves can be drawn: every page that shows a change asks here */
export const previewFor = (workspace: Workspace, proposal: Proposal, applied: boolean, mode?: string, always?: boolean) => previewOf(workspace.system, proposal, applied, mode, originOf(workspace.proposals, proposal.revertOf), always)
let lookMode = ''
export function LookPreview({ workspace, proposal, applied, undone, always }: { workspace: Workspace; proposal: Proposal; applied: boolean; undone?: boolean; always?: boolean }) {
  // The mode picked stays picked while the draft is revised or another change opens (test round 7, Nia)
  const [mode, pick] = useState(() => lookMode)
  const setMode = (m: string) => { lookMode = m; pick(m) }
  const preview = useMemo(() => previewFor(workspace, proposal, applied, mode || undefined, always), [workspace, proposal, applied, mode, always])
  if (!preview) return null
  const [l1, l2] = undone ? ['Before', 'After'] : applied ? ['Before', 'Now'] : ['Now', 'After']
  const shown = mode && preview.modes.includes(mode) ? mode : preview.mode ?? preview.modes[0] ?? ''
  return <div className="blk lkp"><div className="lkh"><h2 className="s">Preview<small>your system’s colors</small></h2>
    {preview.modes.length > 1 && <ModePick modes={preview.modes} mode={shown} setMode={setMode} />}</div>
    <div className="lkg"><div><div className="lkl">{l1}</div><LookSample look={preview.now} /></div><div><div className="lkl">{l2}</div><LookSample look={preview.after} /></div></div></div>
}

export function CompareStage({ stage, applied, undone }: { stage: Stage; applied: boolean; undone?: boolean }) {
  // Undone, what it did is past: Before and After (sc-change-reverted)
  const [l1, l2] = undone ? ['Before', 'After'] : applied ? ['Before', 'Now'] : ['Now', 'After']
  const painted = stage.surface && stage.role !== 'surface'
  const style = painted ? { background: stage.surface, color: dark(stage.surface) ? '#F5F5F5' : '#1A1A1A' } : undefined
  const cell = (label: string, side: 'now' | 'after') => <div className={cx('cc', painted && dark(stage.surface) && 'on')} style={style}>
    <div className="cl"><b>{label}</b><small>{stage[side]?.value ?? '—'}</small></div>
    <div className="cv2"><Specimen stage={stage} side={side} /></div>
    <div className="cf">{fact(stage, side, side === 'after' && !!stage.now?.measured)}</div></div>
  return <div className={cx('cmp', painted && dark(stage.surface) && 'dk')}>{cell(l1, 'now')}{cell(l2, 'after')}</div>
}

// ---------- "What changes": one row per change; a row opens to its values or its diff
// A change row's line (build questions 16 Dec 20:15, 20:30): a color value has a 12px swatch before it, inline, and reads in
// capitals as the Tokens table does; "Removed" is in --danger
const isColor = (change: Proposal['changes'][number] | undefined, before: unknown) => change?.kind === 'token' && ((change.value as { type?: string } | null)?.type ?? (before as { type?: string } | null)?.type) === 'color'
function RowWhat({ what, color }: { what: string; color: boolean }) {
  const removed = /^Removed\b/.test(what)
  const rest = removed ? what.slice('Removed'.length) : what
  // D120 (Decided overnight): every color the line names gets its swatch, in any notation the app writes (hsl, oklch, rgb...),
  // not only hex, so a phone reviewing an import sees the colors, not strings
  const parts = color ? rest.split(/(#[0-9a-f]{6}(?:[0-9a-f]{2})?\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab)\([^()]*\))/i) : [rest]
  return <>{removed && <span className="rmv">Removed</span>}{parts.map((part, i) => i % 2 ? <span key={i}><span className="d-sw rsw" style={{ background: part }} />{part.startsWith('#') ? part.toUpperCase() : part}</span> : part)}</>
}
/** `whole` is the change as saved, when the rows show only some of it: the surrounding lines come one list per saved change */
export function ChangeRows({ workspace, proposal, applied, whole = proposal }: { workspace: Workspace; proposal: Proposal; applied: boolean; whole?: Proposal }) {
  const [open, setOpen] = useState<number | undefined>(proposal.changes.findIndex(c => c.kind === 'code') >= 0 ? proposal.changes.findIndex(c => c.kind === 'code') : undefined)
  const rows = describe(workspace.system, proposal)
  // The line above and below each code edit, as the file reads (design sc-change)
  const [around, setAround] = useState<Context[][]>()
  const hasCode = proposal.changes.some(c => c.kind === 'code')
  useEffect(() => { if (hasCode) void changesApi.context(workspace.repo.id, proposal.id).then(setAround, () => undefined) }, [hasCode, workspace.repo.id, proposal.id, proposal.status])
  const fromCode = placesOf(proposal) !== undefined
  return <div className="pfl">{rows.filter(row => !fromCode || row.kind !== 'code').map(row => {
    const change = proposal.changes[row.index]
    const detail = rowDetail(workspace, proposal, change, row, applied, around?.[whole.changes.indexOf(change)])
    const on = open === row.index
    const toggle = () => setOpen(on ? undefined : row.index)
    // The whole row opens it, not only the chevron (live re-test, 13 Dec); the chevron stays the keyboard's way in
    return <div className="pfw" key={row.index}><div className={cx('pf', !!detail && 'tap')} onClick={detail ? toggle : undefined}><span className="pi"><Icon name={row.icon} size={14} /></span><b>{row.name}</b><small title={row.what}><RowWhat what={row.what} color={isColor(change, proposal.before[row.index])} /></small>
      {detail && <button className="cv cvb" aria-expanded={on} aria-label={on ? 'Hide' : 'Show'} onClick={event => { event.stopPropagation(); toggle() }}><Icon name={on ? 'caret-up' : 'caret-down'} size={12} /></button>}</div>
      {on && detail && <div className="pfx">{detail}</div>}</div>
  })}</div>
}
export function rowDetail(workspace: Workspace, proposal: Proposal, change: Change, row: Row, applied: boolean, around?: Context[]): ReactNode {
  if (change.kind === 'code') {
    const all = change.value?.edits ?? [], order = all.map((_, i) => i).sort((x, y) => all[x].line - all[y].line), edits = order.map(i => all[i])
    const near = nearby(edits, order.map(i => around?.[i]))
    const context = (line: Line | undefined, key: string) => line && <div className="dl" key={key}><span className="no">{line.a}</span><span className="no">{line.b}</span><span className="mk" /><DiffCode text={line.text} path={change.id} /></div>
    const rows = diffRows(edits, change.id)
    return <div className="dblk">{edits.flatMap((_, i) => [context(near[i].above, 'a' + i), ...rows[i], context(near[i].below, 'b' + i)])}</div>
  }
  // Each text field that changed, old then new, as the diff's −/+ lines (recheck-271c2d1, 2: a source or description edit showed
  // empty lines); a new or removed entry shows its fields on one side only
  if (change.kind === 'guideline' || change.kind === 'component' || change.kind === 'token') {
    const diff = textDiff(proposal.before[row.index], change.value)
    if (!diff.length) return undefined
    const line = (kind: 'del' | 'add', field: string, text: string) => <div className={'dl ' + kind} key={kind + field}><span className="no" /><span className="no" /><span className="mk">{kind === 'del' ? '-' : '+'}</span><code>{(field === 'body' ? 'text' : field) + ': ' + text}</code></div>
    return <div className="dblk">{diff.flatMap(d => [d.before !== '' && line('del', d.field, d.before), d.after !== '' && line('add', d.field, d.after)].filter(Boolean))}</div>
  }
  void workspace; void applied
  return undefined
}

// ---------- D112 Fix all: the change's card lines, its page line, and its rows (sc-check-many-fixed, -color-fixed)
type FixOrigin = Extract<NonNullable<Proposal['origin']>, { kind: 'check' }>
const areaIcon: Record<string, string> = { Contrast: 'circle-half', Color: 'palette', Typography: 'text-aa', Spacing: 'arrows-out-line-horizontal', 'Radius and borders': 'corners-out' }
export const fixOf = (proposal: Proposal) => proposal.origin?.kind === 'check' ? proposal.origin : undefined
/** "9 tokens, 1,188 lines" */
export const fixCounts = (fix: { tokens: number; lines: number }) => [fix.tokens ? plural(fix.tokens, 'token') : '', fix.lines ? plural(fix.lines, 'line') : ''].filter(Boolean).join(', ')
/** "Contrast · 9 tokens", "Color · 31 values, 702 lines", and with one area, "... in 58 files" */
export const fixLine = (fix: FixOrigin, area: FixOrigin['areas'][number]) => area.area + ' · ' + (area.lines ? plural(area.findings.length, 'value') + ', ' + plural(area.lines, 'line') + (fix.area ? ' in ' + plural(area.files, 'file') : '') : plural(area.tokens, 'token'))
function FixRows({ fix }: { fix: FixOrigin }) {
  const [open, setOpen] = useState('')
  const one = !!fix.area && fix.areas.length === 1
  const rows = one ? fix.areas[0].findings.map(f => ({ key: f.id, icon: areaIcon[fix.areas[0].area], title: f.title, sub: f.sub, items: [] as { id: string; title: string; sub: string }[] }))
    : fix.areas.map(a => ({ key: a.area, icon: areaIcon[a.area], title: a.area + ' · ' + plural(a.findings.length, 'finding'), sub: a.lines ? plural(a.lines, 'line') + ' in ' + plural(a.files, 'file') + ' read their tokens' : plural(a.tokens, 'token') + (a.tokens === 1 ? ' gets a value' : ' get values') + ' that read in the modes they fail', items: a.findings }))
  return <div className="pfl">
    {/* A collapsible row toggles anywhere on it; the chevron shows the state (build questions 16 Dec 19:25) */}
    {rows.map(row => <div className="pfw" key={row.key}><div className={cx('pf', row.items.length > 0 && 'tap')} onClick={row.items.length > 0 ? () => setOpen(open === row.key ? '' : row.key) : undefined}><span className="pi"><Icon name={row.icon ?? 'warning'} size={14} /></span><b title={row.title}>{row.title}</b><small title={row.sub}>{row.sub}</small>
      {row.items.length > 0 && <button className="cv cvb" aria-label={open === row.key ? 'Hide findings' : 'Show findings'} aria-expanded={open === row.key} onClick={event => { event.stopPropagation(); setOpen(open === row.key ? '' : row.key) }}><Icon name={open === row.key ? 'caret-up' : 'caret-down'} size={12} /></button>}</div>
      {open === row.key && <div className="pfx"><div className="ckev">{row.items.map(item => <div className="row" key={item.id}><span>{item.title}</span><span /><span className="dim">{item.sub}</span></div>)}</div></div>}</div>)}
    {fix.left.map(item => <div className="pfw" key={item.id}><div className="pf"><span className="pi"><Icon name={areaIcon[item.area] ?? 'warning'} size={14} /></span><b title={item.title}>Left for you: {item.title}</b><small>No single fix. Declar asked in the conversation</small></div></div>)}
  </div>
}

// ---------- A type scale (sc-check-type-scale): new Typography tokens, and the code reading them
type Scale = { tokens: [string, Token][]; lines: number; files: number }
export function scaleOf(proposal: Proposal): Scale | undefined {
  const tokens = proposal.changes.filter(c => c.kind === 'token' && c.value).map(c => [c.id, c.value as Token] as [string, Token])
  const code = proposal.changes.filter(c => c.kind === 'code' && c.value)
  if (!tokens.length || !code.length || !tokens.every(([key, token]) => areaOf(key, token) === 'typography')) return undefined
  return { tokens, files: code.length, lines: code.reduce((n, c) => n + linesTouched((c.value as { edits: { before: string; after: string }[] }).edits), 0) }
}
const dim = (token: Token) => { const v = token.value as unknown; return v && typeof v === 'object' && 'value' in v ? (v as { value: number; unit?: string }).value + ((v as { unit?: string }).unit ?? '') : String(v) }
/** "24 tokens, 318 lines" */
export const scaleCounts = (scale: Scale) => plural(scale.tokens.length, 'token') + ', ' + plural(scale.lines, 'line')
function ScaleRows({ scale, workspace, proposal, applied }: { scale: Scale; workspace: Workspace; proposal: Proposal; applied: boolean }) {
  const [open, setOpen] = useState('')
  const [first, last] = [scale.tokens[0], scale.tokens[scale.tokens.length - 1]]
  const rows = [{ key: 'tokens', icon: 'text-aa', title: plural(scale.tokens.length, 'new token') + ' in Typography', sub: first[0] + ' ' + dim(first[1]) + (scale.tokens.length > 1 ? ' to ' + last[0] + ' ' + dim(last[1]) : '') },
    { key: 'code', icon: 'code', title: plural(scale.lines, 'line') + ' in ' + plural(scale.files, 'file'), sub: 'Each font-size reads its token' }]
  const part = (code: boolean): Proposal => { const mine = (_: unknown, i: number) => (proposal.changes[i].kind === 'code') === code; return { ...proposal, changes: proposal.changes.filter(mine), before: proposal.before.filter(mine) } }
  return <div className="pfl">{rows.map(row => <div className="pfw" key={row.key}><div className="pf tap" onClick={() => setOpen(open === row.key ? '' : row.key)}><span className="pi"><Icon name={row.icon} size={14} /></span><b>{row.title}</b><small title={row.sub}>{row.sub}</small>
    <button className="cv cvb" aria-label={open === row.key ? 'Hide' : 'Show'} aria-expanded={open === row.key} onClick={event => { event.stopPropagation(); setOpen(open === row.key ? '' : row.key) }}><Icon name={open === row.key ? 'caret-up' : 'caret-down'} size={12} /></button></div>
    {open === row.key && <div className="pfx"><ChangeRows workspace={workspace} proposal={part(row.key === 'code')} whole={proposal} applied={applied} /></div>}</div>)}</div>
}

// ---------- D117: a token change that edits the app's stylesheet (design sc-reach-apply-css): each line as a table, then the files
type WriteBacks = NonNullable<Proposal['writeBack']>
const lineList = (lines: number[]) => (lines.length === 1 ? 'line ' : 'lines ') + (lines.length < 3 ? lines.join(' and ') : lines.slice(0, -1).join(', ') + ' and ' + lines[lines.length - 1])
/** "2 lines in app/globals.css" */
export const writeBackCounts = (files: WriteBacks) => plural(files.reduce((n, f) => n + f.rows.length, 0), 'line') + ' in ' + (files.length === 1 ? files[0].path : plural(files.length, 'file'))
// Applied, the lines read Before and Now, as the token rows do (journey sims round 1, returning Maya read Now/After on a done change)
// A variable whose token has no value in any other mode reads the same in every mode: its :root line is not "Light only"
// (test round 7, Pia: radius read "Light only", and she feared Dark would stay square)
export const rowMode = (system: System, row: { token: string; mode: string }) => (system.modes?.length ?? 0) > 1 && row.mode === system.modes![0] && !Object.keys(system.tokens[row.token]?.modes ?? {}).length ? 'Every mode' : row.mode
export function WriteBackTable({ files, applied, system }: { files: WriteBacks; applied?: boolean; system: System }) {
  const [l1, l2] = applied ? ['Before', 'Now'] : ['Now', 'After']
  return <div className="sptbl"><div className="h"><span>Line</span><span>Variable</span><span>Mode</span><span>{l1}</span><span>{l2}</span></div>
    {files.flatMap(file => file.rows.map(row => <div key={file.path + row.line}><span className="n">{row.line}</span><span className="r" title={files.length > 1 ? file.path : undefined}>{row.variable}<small className="pm">{rowMode(system, row)}</small></span><span>{rowMode(system, row)}</span>
      <span className="o" title={row.now}><u>{row.now}</u></span><span title={row.after}><u>{row.after}</u></span></div>))}</div>
}
export function WriteBackRows({ workspace, proposal, files }: { workspace: Workspace; proposal: Proposal; files: WriteBacks }) {
  const [open, setOpen] = useState('')
  const tokens = proposal.changes.flatMap((c, i) => c.kind === 'token' ? [{ c, i }] : [])
  const modes = [...new Set(files.flatMap(f => f.rows.map(r => rowMode(workspace.system, r))))]
  // The system file's row names the tokens, and the mode when every line is in one (sc-reach-apply-css: "destructive, muted.foreground in Light")
  const names = tokens.map(t => t.c.kind === 'token' ? t.c.id : '').sort()
  const others = proposal.changes.filter(c => editsOf(c).length && !files.some(file => file.path === c.id))
  const rows: { key: string; icon: string; title: string; sub: string; many?: boolean; detail?: ReactNode }[] = [
    { key: 'system', icon: 'file-text', title: '.declar/system.json', sub: names.join(', ') + (modes.length === 1 ? ' in ' + modes[0] : ''),
      detail: <ChangeRows workspace={workspace} proposal={{ ...proposal, changes: proposal.changes.filter(c => c.kind !== 'code'), before: proposal.before.filter((_, i) => proposal.changes[i].kind !== 'code') }} applied={proposal.status === 'applied'} /> },
    ...files.map(file => {
      const change = proposal.changes.find(c => c.kind === 'code' && c.id === file.path)
      const edits = change?.kind === 'code' && change.value ? change.value.edits : []
      const [n, m] = lineCount(edits)
      return { key: file.path, icon: /\.(css|scss|sass|less|pcss)$/.test(file.path) ? 'file-css' : 'file-code', title: file.path, sub: 'the full diff · +' + n + ' −' + m, detail: <div className="dblk">{diffRows(edits, file.path)}</div> }
    }),
    // The files it edits beside the stylesheet, such as the classes a revised colors change swaps (test round 9, Priya: the page
    // named no page file, and she met those edits only in Publish)
    ...(others.length ? [{ key: 'others', icon: 'file-code', title: plural(others.length, 'file'), sub: 'the full diff · +' + lineCounts(others)[0] + ' −' + lineCounts(others)[1], many: true, detail: <CodeBlocks code={others} /> }] : []),
    ...files.filter(file => file.left.length).map(file => ({ key: 'left:' + file.path, icon: 'eye-slash', title: 'Left as they are',
      sub: lineList([...new Set(file.left.map(l => l.line))]) + ': ' + [...new Set(file.left.map(l => l.why))].join('; ') + (files.length > 1 ? ' (' + file.path + ')' : '') }))]
  return <div className="pfl">{rows.map(row => <div className="pfw" key={row.key}><div className={cx('pf', !!row.detail && 'tap')} onClick={row.detail ? () => setOpen(open === row.key ? '' : row.key) : undefined}><span className="pi"><Icon name={row.icon} size={14} /></span><b>{row.title}</b><small title={row.sub}>{row.sub}</small>
    {row.detail && <button className="cv cvb" aria-label={open === row.key ? 'Hide' : 'Show'} aria-expanded={open === row.key} onClick={event => { event.stopPropagation(); setOpen(open === row.key ? '' : row.key) }}><Icon name={open === row.key ? 'caret-up' : 'caret-down'} size={12} /></button>}</div>
    {open === row.key && row.detail && <div className="pfx">{row.detail}</div>}</div>)}</div>
}

// ---------- D118 Make tokens from them (sc-std-change, sc-std-change-applied): the roles, the questions, the colors that stay classes, and the files
export function ColorRolesBody({ proposal, applied, agent, workspace }: { proposal: Proposal; applied: boolean; agent?: boolean; workspace?: Workspace }) {
  const o = proposal.origin as ColorRoles
  const sw = (css?: string) => <span className="sw" style={{ background: css }} />
  const code = proposal.changes.filter(c => c.kind === 'code')
  // A change that only points classes at tokens the stylesheet has edits no stylesheet
  const sheet = /\.(css|scss|sass|less|pcss)$/.test(code[0]?.id ?? '') ? code[0] : undefined
  // On Tailwind 3 the names go in the app's config
  const config = code.find(c => c.id === o.config), files = code.filter(c => c !== sheet && c !== config)
  const lines = sheet?.kind === 'code' && sheet.value ? sheet.value.edits.reduce((n, e) => n + e.after.split('\n').length - e.before.split('\n').length, 0) : 0
  const classes = o.roles.reduce((n, r) => n + r.classes, 0) + (o.merged ?? []).reduce((n, m) => n + m.classes, 0)
  // Every class that reads the new token: its own color's, and the ones merged into it
  const readBy = (r: ColorRoles['roles'][number]) => r.classes + (o.merged ?? []).reduce((n, m) => n + (m.into === r.name ? m.classes : 0), 0)
  const kept = o.kept ?? []
  // "version 2 · 32 colors" (sc-std-change): the version this change makes or made, and the colors the system holds with it
  const tracked = workspace?.proposals ?? []
  const version = applied ? versionOf(tracked, proposal.id) : (tracked.filter(p => p.status === 'applied' && p.base !== 'empty').length + 2)
  const held = useMemo(() => { try { return workspace && systemAt(workspace.system, workspace.proposals, proposal, true) } catch { return workspace?.system } }, [workspace, proposal])
  const colors = held ? Object.values(held.tokens).filter(t => t.type === 'color').length + (applied ? 0 : o.roles.length) : undefined
  // D124 Clean up (sc-clean-change), colors only
  const clean = !!o.clean, values = o.values, asks = valuesAsk(proposal), named = values && (values.state === 'done' || values.state === 'edited' || values.state === 'ask') ? values.names : [], inside = values?.state === 'done' || values?.state === 'edited' ? values.names.filter(v => !v.own).length : 0, fresh = o.roles.filter(r => !r.had).length + inside
  const spared = o as { leftBy?: LeftBy; rest?: Rest[] }, leftOut = spared.leftBy ? leftLine(spared.leftBy, 'page') : '', reach = restLines(spared.rest)
  const others = files, unseen = values?.proof?.unseen ?? []
  const sysLine = clean ? [version ? 'version ' + version : '', fresh ? plural(fresh, inside ? 'value' : 'color') + ' added' : ''].filter(Boolean).join(' · ') : [version ? 'version ' + version : '', colors !== undefined ? plural(colors, 'color') : ''].filter(Boolean).join(' · ')
  const shown = clean ? others[0] : undefined
  const edits = shown?.kind === 'code' && shown.value ? shown.value.edits : []
  // The class as the code writes it: border-gray-300 on a border, no prefix when it is used as several (test round 9, Mo: the row
  // said text-gray-300 while the lines were borders)
  const role = o.roles[0] ?? (o.merged?.[0] && { value: o.merged[0].value, name: o.merged[0].into }), prefixes = new Set(role ? others.flatMap(editsOf).flatMap(e => [...e.before.matchAll(new RegExp('(?<![\\w-])(' + utility + '-)' + role.value.replace(/[^\w-]/g, '\\$&') + '(?![\\w-])', 'g'))].map(m => m[1])) : [])
  // Every color the classes leave, the merged ones too
  const more = o.roles.length + (o.merged?.length ?? 0) - 1
  const prefix = prefixes.size === 1 ? [...prefixes][0] : ''
  const swapped = role ? prefix + role.value + ' → ' + prefix + role.name + (more > 0 ? ' and ' + plural(more, 'more color') : '') : ''
  return <div className={cx('std', clean && 'clean')}>
    {asks && values && <div className="unrun"><h2 className="ovs">Not checked in your app yet</h2><p className="cwhy">{runsLine(values.runs, true)}</p></div>}
    {!agent && <p className="cwhy"><Prose text={proposal.rationale.split('. ').slice(0, 3).join('. ').replace(/\.?$/, '.')} system={workspace?.system} /></p>}
    {o.roles.length > 0 && <><h2 className="ovs">{clean ? 'Colors' : 'New tokens'}<small>{o.roles.length}</small></h2>
      <Few few={named.length > 0} rows={(clean ? [...o.roles].sort((a, b) => readBy(b) - readBy(a)) : o.roles).map(r => <div key={r.name}><span className="nm">{sw(r.css)}<b>{r.name}</b></span><small title={r.value + ' · ' + r.uses}>{r.value} · {r.uses}</small><small className="u">{clean ? (restOf(spared.rest, r.value) ? readBy(r) + ' of ' : '') + plural(readBy(r) + restOf(spared.rest, r.value), 'place') : plural(readBy(r), 'class', 'classes')}</small></div>)} /></>}
    {clean && leftOut && <div className="cnote"><p>{leftOut}</p></div>}
    {clean && reach && <><div className="cnote"><p>{reach.line}</p></div><ul className="cfiles">{reach.files.map(f => <li key={f}>{f}</li>)}</ul></>}
    {typedKinds.map(kind => ({ kind, of: named.filter(v => v.kind === kind) })).filter(k => k.of.length).map(({ kind, of }) => <div key={kind}><h2 className="ovs">{kindTitle[kind]}<small>{of.length}</small></h2>
      <Few few rows={of.map(v => <div key={v.name}><span className="nm"><Sample {...v} /><b>{v.name}</b></span><small>{v.value}{v.own === 'tailwind' && ' · Tailwind’s own name'}</small><small className="u">{plural(v.places, 'place')}</small></div>)} /></div>)}
    {/* Every color that changes on screen, before and after: the swatch and class it was, then the token it reads (coordinator, 22 Dec) */}
    {(o.merged?.length ?? 0) > 0 && <><h2 className="ovs">Colors that change<small>{o.merged!.length}</small></h2>
      <div className="sl mg">{o.merged!.map(m => <div key={m.value}><span className="nm">{m.css && sw(m.css)}<b>{m.value}</b></span><small className="to" title={m.value + ' → ' + m.into}><Icon name="arrow-right" size={14} />{m.intoCss && sw(m.intoCss)}{m.into}</small><small className="u">{plural(m.classes, 'class', 'classes')}</small></div>)}</div></>}
    {(o.questions.length > 0 || kept.length > 0) && <><h2 className="ovs">{o.questions.length ? 'Questions' : 'Kept as classes'}<small>{o.questions.length || kept.length}</small></h2>
      {o.questions.length ? <div className="sl">{o.questions.map(q => <div className="q" key={q.value}><span className="nm">{q.css && sw(q.css)}<b>{q.value}</b></span><small>{q.text}</small></div>)}</div>
        : <div className="sl">{kept.map(k => <div key={k}><span className="nm"><b>{k}</b></span><small>stays a class</small><small className="u" /></div>)}</div>}</>}
    {o.stay.some(s => !kept.includes(s)) && <><h2 className="ovs">Stay classes<small>{o.stay.filter(s => !kept.includes(s)).length}</small></h2>
      <p className="gnote">{o.stay.filter(s => !kept.includes(s)).join(', ')}. Each is used once or twice, in one place.</p></>}
    {named.length > 0 ? (o.left ?? 0) + values!.left > 0 && <div className="cnote on"><p>{plural((o.left ?? 0) + values!.left, 'other value')} typed in your code {(o.left ?? 0) + values!.left === 1 ? 'was' : 'were'} left as {(o.left ?? 0) + values!.left === 1 ? 'it is' : 'they are'}.{growsLine(values!.grows ?? [])}</p></div>
      : !!o.left && <div className="cnote"><p>{plural(o.left, 'other color')} typed in your code {o.left === 1 ? 'was' : 'were'} left as {o.left === 1 ? 'it is' : 'they are'}.</p></div>}
    {values?.state === 'done' && values.proof && <><h2 className="ovs">What was checked</h2>
      <div className="prt"><div className="pfl">{[...(values.proof.built ? [['check', 'Your app builds', 'with its own build command', 'Yes']] : []), ['check', 'Looks the same', plural(values.proof.pages, 'page') + (values.proof.edited ? ', apart from your edit' : ', before and after'), values.proof.same + ' of ' + values.proof.pages], ['eye-slash', 'Not checked', (values.proof.built ? '' : 'its build, ') + (!unseen.length ? '' : unseen.length === 1 ? 'this name, ' : 'these ' + unseen.length + ' names, ') + 'hover, and pages I didn’t open', '']].map(([icon, name, what, result]) =>
        <div className="pfw" key={name}><div className="pf"><span className="pi"><Icon name={icon} size={14} /></span><b>{name}</b><small>{what}</small>{result && <span className="n">{result}</span>}</div>
          {name === 'Not checked' && unseen.length > 0 && <ul className="prt-un">{unseen.map(n => <li key={n}>{n}</li>)}</ul>}</div>)}</div></div></>}
    {!asks && <><h2 className="ovs">{applied ? 'What changed' : 'What changes'}<small>{plural(code.length + 1, 'file')}</small></h2>
    <FileRows rows={[
      // Its tokens are the rows above, so the system file's row doesn't open
      { key: '.declar/system.json', icon: 'file-code', name: '.declar/system.json', what: sysLine, unit: fresh ? '+' + plural(fresh, 'token') : '' },
      ...(sheet ? [{ key: sheet.id, icon: 'file-css', name: sheet.id, what: listed(blocksOf(o, editsOf(sheet))), unit: '+' + plural(lines, 'line'), code: [sheet] }] : []),
      ...(config ? [{ key: config.id, icon: 'file-code', name: config.id, what: listed([...(/\bcolors\b/.test(editsOf(config).map(e => e.after).join('\n')) ? ['theme.extend.colors'] : []), ...configPlaces(named)]), unit: '+' + plural(Math.max(1, lineCounts([config])[0] - lineCounts([config])[1]), 'line'), code: [config] }] : []),
      ...(others.length ? [{ key: 'others', icon: 'file-code', name: plural(others.length, 'file'), what: clean ? 'classes read the tokens' : swapped, unit: clean ? '+' + lineCounts(others)[0] + ' −' + lineCounts(others)[1] : plural(classes, 'class', 'classes'), code: others }] : [])]} />
    {shown?.kind === 'code' && edits.length > 0 && <div className="dblk cdiff"><div className="dh"><b>{shown.id}</b><span className="sp" /><span className="st"><i className="p">+{lineCount(edits)[0]}</i> <i className="m">−{lineCount(edits)[1]}</i></span></div>
      {diffRows(edits, shown.id)}</div>}</>}
  </div>
}
const kindTitle = { text: 'Text sizes', leading: 'Line heights', space: 'Spacing', corner: 'Corners', shadow: 'Shadows', line: 'Borders' }
const Sample = ({ kind, value }: TypedName) => <span className="mk1" style={kind === 'text' ? { fontSize: value } : undefined}>{kind === 'text' ? 'Aa' : <i style={kind === 'corner' ? { width: 18, height: 18, boxSizing: 'border-box', border: 'solid var(--ink-3)', borderWidth: '2px 2px 0 0', borderTopRightRadius: `min(${value}, 18px)` } : kind === 'leading' ? { width: 14, height: `min(${value}, 24px)`, boxSizing: 'border-box', border: 'solid var(--ink-3)', borderWidth: '2px 0' } : kind === 'shadow' ? { width: 14, height: 14, borderRadius: 3, background: 'var(--object)', boxShadow: value } : kind === 'line' ? { width: 18, height: value, background: 'var(--ink)' } : { width: `min(${value}, 20px)`, height: 8, borderRadius: 2, background: 'var(--ink-3)' }} />}</span>
/** "Corners and spacing are among them, because …": the kinds that stay typed in an app whose sizes grow with the screen */
const growsLine = (kinds: TypedKind[]) => { const all = [...kinds].filter(kind => kind !== 'leading').sort((a, b) => Number(a === 'space') - Number(b === 'space')).map(kind => kindTitle[kind].toLowerCase()).join(' and '); return all && ' ' + all[0].toUpperCase() + all.slice(1) + ' are among them, because your app’s sizes grow on wide screens and these don’t.' }
/** A section's rows (sc-clean-change): up to four in full, and from five the three used most, with the rest one press away */
function Few({ rows, few }: { rows: ReactNode[]; few: boolean }) {
  const [all, setAll] = useState(false), long = few && rows.length > 4
  return <><div className="sl">{long && !all ? rows.slice(0, 3) : rows}</div>
    {long && <button className="mo" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show all ' + rows.length}</button>}</>
}

// D134 (sc-clean-change-row-open): the file rows of a colors change or a cleanup open to their lines, as a change page's file rows
// do. On a phone a row keeps one line: its count, not its description (sc-phone-clean-change-row-open)
const editsOf = (c: Change) => c.kind === 'code' && c.value ? c.value.edits : []
const lineCounts = (code: Change[]) => lineCount(code.flatMap(editsOf))
const CodeBlocks = ({ code }: { code: Change[] }) => <>{code.map(c => <div className="dblk" key={c.id}><div className="dh"><b>{c.id}</b><span className="sp" /><span className="st"><i className="p">+{lineCounts([c])[0]}</i> <i className="m">−{lineCounts([c])[1]}</i></span></div>{diffRows(editsOf(c), c.id)}</div>)}</>
function FileRows({ rows }: { rows: { key: string; icon: string; name: string; what: string; unit?: string; code?: Change[] }[] }) {
  const [open, setOpen] = useState<string>()
  return <div className="pfl">{rows.map(row => {
    const code = (row.code ?? []).filter(c => editsOf(c).length), on = open === row.key, toggle = () => setOpen(on ? undefined : row.key)
    return <div className={cx('pfw', row.unit !== undefined && 'line')} key={row.key}><div className={cx('pf', !!code.length && 'tap')} onClick={code.length ? toggle : undefined}><span className="pi"><Icon name={row.icon} size={14} /></span><b>{row.name}</b><small title={row.what + (row.unit ? ' · ' + row.unit : '')}>{row.unit ? <><span className="w">{row.what} · </span>{row.unit}</> : row.what}</small>
      {code.length > 0 && <button className="cv cvb" aria-expanded={on} aria-label={on ? 'Hide' : 'Show'} onClick={event => { event.stopPropagation(); toggle() }}><Icon name={on ? 'caret-up' : 'caret-down'} size={12} /></button>}</div>
      {on && <div className={cx('pfx', code.length > 1 && 'many')}><CodeBlocks code={code} /></div>}</div>
  })}</div>
}

/** An agent's colors change (sc-agent-draft): Now and After for one color, then the token, the stylesheet and the files. More
 *  than one color, or a question, reads as Declar's own colors change. */
export function ColorRolesAgent({ proposal, applied, modes, why }: { proposal: Proposal; applied: boolean; modes: string[]; why: ReactNode }) {
  const o = proposal.origin as ColorRoles
  if (o.roles.length !== 1 || o.questions.length || o.merged?.length) return <>{why}<ColorRolesBody proposal={proposal} applied={applied} agent /></>
  const r = o.roles[0]
  const code = proposal.changes.filter(c => c.kind === 'code')
  const config = code.find(c => c.id === o.config), sheet = /\.(css|scss|sass|less|pcss)$/.test(code[0]?.id ?? '') ? code[0] : undefined, pages = code.filter(c => c !== sheet && c !== config)
  const files = pages.length, blocks = sheet ? blocksOf(o, editsOf(sheet)) : []
  const sw = <span style={{ display: 'block', width: 120, height: 72, borderRadius: 'var(--r-object)', background: r.css }} />
  const [l1, l2] = applied ? ['Before', 'Now'] : ['Now', 'After']
  return <>
    <div className="cmp"><div className="cc"><div className="cl"><b>{l1}</b><small>{r.value}</small></div><div className="cv2">{sw}</div><div className="cf">A Tailwind class in {plural(r.classes, 'place')}, {plural(files, 'file')}. No token holds it.</div></div>
      <div className="cc"><div className="cl"><b>{l2}</b><small>{r.name}</small></div><div className="cv2">{sw}</div><div className="cf">Same color. The classes read {r.name}.</div></div></div>
    {why}
    <div className="blk"><h2 className="s">{applied ? 'What changed' : 'What changes'}<small>1 token · {plural(code.length, 'file')}</small></h2>
      <FileRows rows={[
        { key: 'token', icon: 'palette', name: r.name, what: 'new · ' + r.css + (modes.length > 1 ? ' · ' + modes.join(' and ') : '') },
        ...(sheet ? [{ key: sheet.id, icon: 'file-css', name: sheet.id, what: 'adds --' + r.name + ' under ' + listed(blocks.filter(b => b !== '@theme inline')) + (blocks.includes('@theme inline') ? ', and --color-' + r.name + ' in @theme inline' : ''), code: [sheet] }] : []),
        ...(config ? [{ key: config.id, icon: 'file-code', name: config.id, what: 'adds ' + r.name + ' under theme.extend.colors', code: [config] }] : []),
        { key: 'files', icon: 'file-code', name: plural(files, 'file'), what: r.classes + ' ' + r.value + (r.classes === 1 ? ' class becomes ' : ' classes become ') + r.name, code: pages }]} /></div>
  </>
}

// ---------- The change page: one page for every state (D042)
/** D131: "Revised just now. Added brand, brand-hover and 9 files. Kept primary and ring." Tokens by name, code by its file count */
function RevisedLine({ proposal, repo, onUndone }: { proposal: Proposal; repo: string; onUndone?: (next: Workspace) => void }) {
  const [busy, setBusy] = useState(false)
  const summary = proposal.revised!.summary!
  const code = new Set(proposal.changes.concat(proposal.revised!.previous.changes).filter(change => change.kind === 'code').map(change => change.id))
  const names = (ids: string[]) => { const files = ids.filter(id => code.has(id)).length, tokens = ids.filter(id => !code.has(id))
    const parts = [...tokens.slice(0, 6), ...(tokens.length > 6 ? [plural(tokens.length - 6, 'more token')] : []), ...(files ? [plural(files, 'file')] : [])]
    return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0] ?? '' }
  const said = [['Added', summary.added], ['Changed', summary.changed], ['Took out', summary.removed], ['Kept', summary.kept]].filter(([, ids]) => ids.length).map(([verb, ids]) => verb + ' ' + names(ids as string[]) + '.').join(' ')
  return <div className="blk rev"><p><b>Revised {ago(proposal.revised!.at)}.</b> {said}</p>
    <button className="d-btn quiet" disabled={busy} onClick={() => { setBusy(true); void changesApi.undoRevision(repo, proposal.id).then(next => onUndone?.(next)).finally(() => setBusy(false)) }}><Icon name="arrow-counter-clockwise" size={14} />Undo revision</button></div>
}
/** What a kind of change draws in its own way on the change page: a component cleanup's (parts.tsx) */
export type OwnPage = { body: ReactNode; /** In the status line, before who and when */ before?: string; /** and after */ after?: string; /** In place of Reject and Apply, or none */ acts?: ReactNode; /** It can't be applied yet, so Apply isn't there */ noApply?: boolean }
export function ChangePage({ workspace, proposal, onDecide, onUndo, onRevert, onRedraft, onPublish, onPicked, onReady, checks, you, fromCheck, own, acts: instead }: {
  own?: OwnPage; /** In place of Reject and Apply, on a page that is otherwise its own */ acts?: ReactNode
  /** A fix for a Check finding (sc-check-readable-change): the line names what it changes, "1 token · by Declar" */ fromCheck?: boolean
  workspace: Workspace; /** The person's own name (Settings): a change they made reads "by you", as change-applied draws it */ you?: string; proposal: Proposal; onDecide: (decision: 'apply' | 'reject') => Promise<void>; onUndo: () => Promise<void>; onRevert: () => Promise<void>; onRedraft: () => void; checks?: string
  /** On a phone, an applied change's bar holds Revert and Publish (sc-phone-change-applied), the page bar having no Publish */ onPublish?: () => void
  /** D126 K2: the pick on a second system was saved */ onPicked?: (next: Workspace) => void
  /** D129: a draft pull request becomes ready for review on GitHub */ onReady?: (number: number) => Promise<void>
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const compact = useCompact()
  const repo = workspace.repo.id
  const applied = proposal.status === 'applied'
  const v0 = applied && proposal.published?.state === 'open' && !revertedBy(workspace.proposals, proposal) ? versionOf(workspace.proposals, proposal.id) : undefined
  // D129: an open pull request's line keeps the version, as sc-change-published-draft draws it
  const st = v0 ? { ...statusOf(workspace.proposals, proposal), label: statusOf(workspace.proposals, proposal).label + ' · version ' + v0 } : statusOf(workspace.proposals, proposal)
  // Undone by an applied revert: Reverted, a link to the revert, no second Revert; its stage reads Before and After (sc-change-reverted)
  const undone = revertedBy(workspace.proposals, proposal)
  const run = (action: () => Promise<void>) => { setBusy(true); setError(''); action().catch(e => setError((e as Error).message)).finally(() => setBusy(false)) }
  // Apply stays off until the change is redrafted when the system moved on after it was drafted (sc-states, Out of date)
  const stale = proposal.status === 'pending' && proposal.base !== workspace.revision && proposal.base !== 'empty'
  // Removing is destructive: its Apply change is red, as Delete permanently (build questions 16 Dec 20:15)
  const removes = proposal.changes.length > 0 && proposal.changes.every(c => (c.kind === 'token' || c.kind === 'unread') && c.value === null)
  // D118: a colors change with questions waits for the answers (sc-std-change: Apply off, "Answer the 3 questions first")
  const asks = proposal.origin?.kind === 'color-roles' && proposal.status === 'pending' ? proposal.origin.questions.length : 0
  // D126 K2: a second system waits for a pick (sc-d126-k2-second-start: Apply off, "choose one before you can apply")
  const second = proposal.status === 'pending' && proposal.origin?.kind === 'references' ? proposal.origin.second : undefined
  const off = stale || asks > 0 || (!!second && !second.pick)
  const [copied, setCopied] = useState(false)
  const [more, setMore] = useState(false)
  const pr = applied && proposal.published?.state === 'open' && proposal.published.url ? proposal.published : undefined
  const open = !!pr
  const copyLink = () => { if (!pr) return; copy(pr.url); setCopied(true); window.setTimeout(() => setCopied(false), 1200) }
  const linkActs = pr ? <><button className="d-btn" onClick={copyLink}><Icon name={copied ? 'check' : 'copy'} size={14} />{copied ? 'Copied' : 'Copy link'}</button>
    <a className="d-btn" href={pr.url} target="_blank" rel="noreferrer"><Icon name="arrow-square-out" size={14} />Open on GitHub</a></> : null
  const readyAct = pr?.draft && onReady && !undone ? <button className="d-btn primary" disabled={busy} onClick={() => run(() => onReady(pr.number))}><Icon name="git-pull-request" size={14} />Ready for review</button> : null
  const acts = own?.acts !== undefined ? own.acts : instead && !stale ? instead : proposal.status === 'pending' ? <><button className="d-btn quiet" disabled={busy} onClick={() => run(() => onDecide('reject'))}>Reject</button>{!own?.noApply && <button className={cx('d-btn', removes ? 'destroy' : 'primary', off && 'is-disabled')} aria-disabled={off} title={asks ? 'Answer the ' + (asks === 1 ? 'question' : plural(asks, 'question')) + ' first' : second && !second.pick ? 'Choose one first' : undefined} disabled={busy} onClick={() => { if (!off) run(() => onDecide('apply')) }}>Apply change</button>}</>
    // D129: an open pull request, draft or ready: Revert, Copy link, Open on GitHub, and Ready for review while it is a draft
    // (sc-change-published-draft, -ready; test round 6, R6-39: Ready for review lived only in the conversation)
    : open ? <>{!undone && <button className="d-btn" disabled={busy} onClick={() => run(onRevert)}><Icon name="arrow-counter-clockwise" size={14} />Revert</button>}{linkActs}{readyAct}</>
    // Published: the pull request is one click away, where the person's reviewer sees it (journey sims round 2: "PR #1" was plain text)
    : applied ? (proposal.published?.state === 'merged' && !proposal.published.url ? undefined : <>{proposal.published?.url && <a className="d-btn" href={proposal.published.url} target="_blank" rel="noreferrer"><Icon name="arrow-square-out" size={14} />Open on GitHub</a>}
      {proposal.published?.state === 'merged' || undone ? null : <button className="d-btn" disabled={busy} onClick={() => run(onRevert)}><Icon name="arrow-counter-clockwise" size={14} />Revert</button>}</>)
    : <button className="d-btn" disabled={busy} onClick={() => run(onUndo)}><Icon name="arrow-counter-clockwise" size={14} />Undo</button>
  const bar = compact && proposal.status !== 'rejected' && !!acts
  // Revert in the bar reads as the frame draws it, a word with no icon, beside Publish (sc-phone-change-applied)
  // D129 on a phone (sc-phone-change-published-draft): More holds Revert and Copy link, beside Open on GitHub and Ready for review
  const closeMore = () => setMore(false)
  const phoneOpen = pr ? <><span style={{ position: 'relative', display: 'inline-flex' }}><button className="d-ib" style={{ width: 44, height: 44 }} title="More" aria-label="More" aria-expanded={more} onClick={() => setMore(!more)}><Icon name="dots-three" /></button>
    {more && <div style={{ position: 'absolute', left: 0, bottom: 'calc(100% + 4px)', zIndex: 6 }}><Popover className="d-menu" style={{ width: 200 }} close={closeMore}>
      {/* Pia, test round 7: Copy link first, Revert below it, and the copy says so once the sheet closes */}
      <button className="it" onClick={() => { closeMore(); copyLink(); toast('Link copied') }}><Icon name="copy" /><span>Copy link</span></button>
      {!undone && <button className="it" disabled={busy} onClick={() => { closeMore(); run(onRevert) }}><Icon name="arrow-counter-clockwise" /><span>Revert</span></button>}</Popover></div>}</span>
    <a className="d-btn" href={pr.url} target="_blank" rel="noreferrer"><Icon name="arrow-square-out" size={14} />Open on GitHub</a>{readyAct}</> : null
  const barActs = phoneOpen ? phoneOpen : applied && onPublish && acts ? <>{!undone && <button className="d-btn" disabled={busy} onClick={() => run(onRevert)}>Revert</button>}<button className="d-btn primary" onClick={onPublish}>Publish</button></> : acts
  // One rule (recheck-93877f4, 2): the person is "you", by their name in Settings; an agent is Declar; anyone else by name
  const by = (proposal.author === workspace.system.name && proposal.origin?.kind !== 'part') || (!!you && proposal.author === you) ? 'you' : authorName(proposal)
  const when = applied && proposal.decided ? 'by you, ' + ago(proposal.decided) : 'by ' + by + ', ' + ago(proposal.created)
  const fix = fixOf(proposal)
  const scale = fix ? undefined : scaleOf(proposal)
  const wrote = fix || scale || !proposal.writeBack?.length ? undefined : proposal.writeBack
  const line = undone ? <><span className="d-status">Reverted</span><span className="dim">&nbsp;{st.label.replace(/^Reverted ?/, '')}{own ? '' : ' by '}</span>
    {!own && <a className="rv-l" href={href({ page: 'project', id: repo, area: 'changes', view: 'all', entry: undone.id })}>{undone.title}</a>}
    {versionOf(workspace.proposals, proposal.id) ? <span className="dim">&nbsp;· was version {versionOf(workspace.proposals, proposal.id)}</span> : null}</>
    : stale ? <><span className="d-status stale">Out of date</span><span className="dim">&nbsp;· by {by}, {ago(proposal.created)}</span></> : <><span className={cx('d-status', st.cls)}>{st.label.split(' · ')[0]}</span><span className="dim">&nbsp;· {[st.label.split(' · ').slice(1).join(' · '), proposal.status === 'rejected' && proposal.reason ? proposal.reason : '', fix && proposal.status === 'pending' ? fixCounts(fix) + ' of code' : scale && proposal.status === 'pending' ? scaleCounts(scale) + ' of code' : wrote && proposal.status === 'pending' ? touches(proposal) + ' of code' : fromCheck && proposal.status === 'pending' ? touches(proposal).replace(/lines?$/, m => m + ' of code') : '', own?.before, when, own?.after, proposal.status === 'pending' && proposal.revised ? 'revised ' + ago(proposal.revised.at) : '', asks ? plural(asks, 'question') + ' before you can apply' : '', second && !second.pick ? 'choose one before you can apply' : ''].filter(Boolean).join(' · ')}</span></>
  // Measuring a big system's contrast is seconds of work: once per system and change, never per render (Primer froze Check)
  // A change that edits the app's stylesheet shows its lines instead (sc-reach-apply-css draws no Now/After)
  const stage = useMemo(() => scaleOf(proposal) || proposal.writeBack?.length ? undefined : stageOf(workspace.system, proposal, applied), [workspace.system, proposal, applied])
  const reverts = proposal.revertOf ? workspace.proposals.find(p => p.id === proposal.revertOf) : undefined
  const one = proposal.changes.length === 1 && proposal.changes[0].kind === 'token' && !proposal.before[0] ? proposal.changes[0] : undefined
  const added = (!reverts && !!newModeOf(proposal)) || (!!one && !reverts && proposal.title === 'Add ' + one.id && proposal.rationale.startsWith(one.id + ': '))
  return <>
    <PageHead title={proposal.title} up={{ text: 'Changes', to: href({ page: 'project', id: repo, area: 'changes' }) }} line={line} note={valuesEdited(proposal) && !stale ? valuesStuck(proposal) ? stuckLine : editedLine('Declar') : !undone && !stale ? !own && ((workspace.initialized ? wroteNote : writesNote)(proposal)) : undone && proposal.published?.state === 'open' && !undone.published ? 'Pull request #' + proposal.published.number + ' still holds this change. Publish again to take it out.' : undefined} acts={acts} />
    {/* On a phone the actions sit in the bar (sc-phone-change); a rejected change shows none */}
    {bar && <ChangeBar>{barActs}</ChangeBar>}
    <div className="body">
      {/* Under the actions that failed, not below a long list of tokens (journey sims round 2, Kai: Revert's error was off screen) */}
      {error && <p className="d-err" role="alert" style={{ marginBottom: 16 }}>{error}</p>}
      {stale && <StaleBanner onRedraft={onRedraft} />}
      {own ? own.body : second ? <SecondBody workspace={workspace} proposal={proposal} second={second} onPicked={onPicked} /> : proposal.origin?.kind === 'color-roles' && !proposal.revised?.summary && holdsExact(proposal) ? <ColorRolesBody proposal={proposal} applied={applied} workspace={workspace} /> : <>
      {/* A new token's change is its row: the frames draw no Now/After and no why under it (sc-change-new-token, -style, -family,
          -size, -spacing, -radius, -border, -elevation, -easing), whose why the Add dialog wrote as the row's own value; a new
          mode's too, its row saying what it starts as a copy of (sc-change-new-mode) */}
      {previewFor(workspace, proposal, applied) ? <LookPreview workspace={workspace} proposal={proposal} applied={applied} undone={!!undone} />
        : stage && stage.now !== undefined && stage.after !== undefined && <CompareStage stage={stage} applied={applied} undone={!!undone} />}
      {!added && <div className="blk"><div className="why">{reverts && <small>Reverts <a href={href({ page: 'project', id: repo, area: 'changes', view: 'all', entry: reverts.id })}>{reverts.title}</a></small>}<Prose text={proposal.rationale} system={workspace.system} /></div></div>}
      {/* D131 (sc-change-revised-adds): what the last follow-up did to the draft, and Undo revision */}
      {proposal.status === 'pending' && proposal.revised?.summary && <RevisedLine proposal={proposal} repo={repo} onUndone={onPicked} />}
      <div className="blk"><h2 className="s">{applied ? 'What changed' : 'What changes'}<small>{fix ? plural(fix.areas.reduce((n, a) => n + a.findings.length, 0), 'finding') + ' · ' + (fix.area && fix.areas.length === 1 && !fix.tokens ? plural(fix.lines, 'line') + ' in ' + plural(fix.files, 'file') : fixCounts(fix)) : scale ? plural(scale.tokens.length, 'token') + ' · ' + plural(scale.lines, 'line') : wrote ? plural(proposal.changes.filter(c => c.kind === 'token').length, 'token') + ' · ' + writeBackCounts(wrote) : newModeOf(proposal) ? plural(Object.keys(workspace.system.tokens).length, 'token') : touches(proposal)}</small></h2>
        {fix ? <FixRows fix={fix} /> : scale ? <ScaleRows scale={scale} workspace={workspace} proposal={proposal} applied={applied} /> : wrote ? <WriteBackTable files={wrote} applied={applied} system={workspace.system} /> : <ChangeRows workspace={workspace} proposal={proposal} applied={applied} />}</div>
      {wrote && <WriteBackRows workspace={workspace} proposal={proposal} files={wrote} />}</>}
    </div>
    {!bar && <FloatBar checks={checks} />}
  </>
}

// ---------- Changes: plain rows, grouped by what needs you (screens.changes)
const filters = ['All', 'Pending', 'Applied', 'Published', 'Rejected'] as const
/** Once Declar's pull request is merged on GitHub, its changes read Merged and Declar says so in the conversation. Looked at when the app starts or a project opens, and
 *  again whenever the window regains focus (D055), never when nothing is waiting on a pull request. */
export function useMergedCheck(workspace: Workspace | undefined, onMerged: () => void) {
  const repo = workspace?.repo.id
  const waiting = !!workspace?.proposals.some(p => p.published?.state === 'open')
  const later = useRef(onMerged)
  later.current = onMerged
  useEffect(() => {
    if (!repo || !waiting) return
    const look = () => { if (document.visibilityState !== 'hidden') void changesApi.prState(repo).then(r => { /* done: another tab or an earlier look recorded it, and this page still shows it open */ if (r.state === 'merged' || r.state === 'closed' || r.state === 'done') later.current() }, () => undefined) }
    look()
    window.addEventListener('focus', look)
    document.addEventListener('visibilitychange', look)
    return () => { window.removeEventListener('focus', look); document.removeEventListener('visibilitychange', look) }
  }, [repo, waiting])
}
/** Everything applied has reached main: Publish has nothing to carry until another change is applied (sc-states-4) */
export const allMerged = (workspace: Workspace) => { const applied = workspace.proposals.filter(item => item.status === 'applied'); return applied.length > 0 && applied.every(item => item.published?.state === 'merged') }
export function ChangesPage({ workspace, checks }: { workspace: Workspace; checks?: string }) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<(typeof filters)[number]>('All')
  const repo = workspace.repo.id
  const list = [...workspace.proposals].sort((a, b) => (b.decided ?? b.created).localeCompare(a.decided ?? a.created))
    .filter(item => !q || (item.title + ' ' + describe(workspace.system, item).map(r => r.name).join(' ')).toLowerCase().includes(q.toLowerCase()))
    .filter(item => filter === 'All' || statusOf(workspace.proposals, item).group === filter.toLowerCase())
  const row = (item: Proposal) => {
    const st = statusOf(workspace.proposals, item)
    const rows = describe(workspace.system, item)
    // D132 (ah-changes-reason): a rejected change with a reason shows the reason in place of its token line
    const sub = item.status === 'rejected' && item.reason ? item.reason : partOf(item) ? placesLine(partOf(item)!) : rows.length === 1 || rows.every(r => r.kind === rows[0].kind) && rows.length <= 2 ? rows.map(r => r.kind === 'token' ? r.name + ' · ' + shortWhat(r.what) : r.name).join(', ') : touches(item)
    return <a className="li chl" key={item.id} href={href({ page: 'project', id: repo, area: 'changes', view: 'all', entry: item.id })}>
      <div className="nm"><b>{item.title}</b><small title={sub}>{sub}</small></div>
      <span className="c">{authorName(item)} · {when(item.decided ?? item.created)}</span>
      <span className="r"><span className="cst2"><Icon name={st.icon} size={14} />{st.label}</span></span></a>
  }
  const pending = list.filter(item => item.status === 'pending'), earlier = list.filter(item => item.status !== 'pending')
  return <>
    <PageHead title="Changes" line={changesLine(workspace.proposals, workspace.synced)} tools={workspace.proposals.length ? <div className="d-tbar">
      <label className="d-find"><Icon name="magnifying-glass" size={14} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search changes" aria-label="Search changes" /></label></div> : undefined} />
    <div className="body">
      {!workspace.proposals.length && <Empty icon="check" text="You’re caught up. New changes from you or an agent appear here." />}
      {allMerged(workspace) && !pending.length && <div style={{ marginBottom: 24 }}><Empty icon="check-circle" text={'main already has version ' + version(workspace) + '. Apply a change to publish again.'} /></div>}
      {pending.length > 0 && <><div className="cgrp">Needs your review<small>{pending.length}</small></div><div className="list">{pending.map(row)}</div></>}
      {earlier.length > 0 && <><div className="cgrp">Earlier<small>{earlier.length}</small></div><div className="list">{earlier.map(row)}</div></>}
      {workspace.proposals.length > 0 && !list.length && <p className="dim">No changes match.</p>}
    </div>
    <FloatBar seg={workspace.proposals.length ? [...filters] : undefined} on={filter} onSeg={value => setFilter(value as typeof filter)} checks={checks} />
  </>
}
// "Dark: action.primary → action.text · Light unchanged" reads "Dark" on a row (the design's "action.focus · Dark")
const shortWhat = (what: string) => what.includes(': ') ? what.split(' · ').filter(p => p.includes(': ')).map(p => p.split(': ')[0]).join(', ') : what.replace(/ · all modes$/, '')
function when(iso: string) {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86400000)
  if (days < 1) return new Date(iso).toDateString() === new Date().toDateString() ? (Date.now() - Date.parse(iso) < 3600000 ? ago(iso) : 'Today') : 'Yesterday'
  if (days < 2) return 'Yesterday'
  // US English, as every other date in the app ("Dec 13"; card, visual QA 20 Dec)
  return new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })
}

// ---------- The card under Declar's reply (change_card): the change itself, then one line of values and what it reaches
/** A redo's code draft as sc-review-redo's card says it: the file, then the rule and what it sets, "src/styles.css · .back-card
 *  background: var(--blue-soft) → color-mix(…)"; the file and line when the line isn't a CSS declaration */
export function codeRule(proposal: Proposal) {
  const change = proposal.changes.find(c => c.kind === 'code')
  const edit = change?.kind === 'code' ? change.value?.edits[0] : undefined
  if (!change || !edit) return undefined
  const decls = (line: string) => new Map([...line.replace(/^[^{]*\{/, '').matchAll(/([\w-]+)\s*:\s*([^;}]+)/g)].map(m => [m[1], m[2].trim()]))
  const was = decls(edit.before), now = decls(edit.after)
  const prop = [...now.keys()].find(key => was.get(key) !== now.get(key))
  const selector = /^\s*([^{]+?)\s*\{/.exec(edit.after)?.[1]
  return change.id + ' · ' + (prop ? (selector ? selector + ' ' : '') + prop + ': ' + (was.has(prop) ? was.get(prop) + ' → ' : '') + now.get(prop) : 'line ' + edit.line)
}
export function ChangeCard({ workspace, proposal, onReview, onReject, onUndo, shown, preview, note }: { workspace: Workspace; proposal: Proposal; onReview: () => void; onReject: () => void; onUndo: () => void; shown?: boolean
  /** A redo's draft (sc-review-redo): "Captured in a preview · back In review", reviewed on its screen, so the card says Pending */ preview?: string
  /** What the conversation says of a pending card (design 4.2): "Updating below" while a follow-up runs, "Replaced by the update below" once one is drawn under it */ note?: string }) {
  // On a phone the open change sits behind the Conversation tab, so its card keeps Review (test round 7, Nia: after a revision
  // the card had no Review and didn't open)
  if (useCompact()) shown = false
  // Every hook before the Rejected card's early return: a card rejected while open rendered fewer hooks and crashed (gate, demo)
  const applied = proposal.status === 'applied'
  const stage = useMemo(() => proposal.status === 'rejected' || scaleOf(proposal) || proposal.writeBack?.length ? undefined : stageOf(workspace.system, proposal, applied), [workspace.system, proposal, applied])
  if (proposal.status === 'rejected') return <div className="d-change rej"><span className="rx"><Icon name="x-circle" size={16} /></span><div><b>{proposal.title}</b><small>Rejected · nothing changed</small></div>
    <span className="sp" /><button className="d-btn on-window" onClick={onUndo}>Undo</button></div>
  // Measuring a big system's contrast is seconds of work: once per system and change, never per render (Primer froze Check)
  // A type scale's card names the change, not its first token (sc-check-type-scale)
  // A change that edits the app's stylesheet (sc-reach-apply-css): its title, the tokens and the file, and the modes it touches
  const wrote = fixOf(proposal) || scaleOf(proposal) || !proposal.writeBack?.length ? undefined : proposal.writeBack
  const wroteModes = wrote ? [...new Set(wrote.flatMap(f => f.rows.map(r => rowMode(workspace.system, r))))] : []
  const rows = describe(workspace.system, proposal)
  // The card says what the change did here: "Applied · version 3" stays after it goes out (sc-after-pr, sc-publish-focus-done,
  // -merged); Changes and the change page say where it is on GitHub
  const status = statusOf(workspace.proposals, proposal)
  const v = applied ? versionOf(workspace.proposals, proposal.id) : undefined
  const st = applied && proposal.published ? { ...status, label: 'Applied' + (v ? ' · version ' + v : '') } : status
  // A revert is drawn as the two colors side by side: what it reads now, and what it brings back
  const reverted = !!proposal.revertOf
  const [l1, l2] = applied && revertedBy(workspace.proposals, proposal) ? ['Before', 'After'] : applied ? ['Before', 'Now'] : reverted ? ['Now', 'Reverted'] : ['Now', 'After']
  const token = rows.find(r => r.kind === 'token')
  const measured = stage?.after?.measured
  const ok = measured && measured.lo >= measured.need
  return <div className="d-change enter">
    <div className="ch"><b>{stage ? stage.key : proposal.title}</b>{stage?.label && <span className="dim" style={{ marginLeft: 6 }}>{stage.label}</span>}{fixOf(proposal) && <span className="dim" style={{ marginLeft: 6 }}>{fixCounts(fixOf(proposal)!)}</span>}{!fixOf(proposal) && scaleOf(proposal) && <span className="dim" style={{ marginLeft: 6 }}>{scaleCounts(scaleOf(proposal)!)}</span>}<span className="sp" />{wrote && <span className="dim">{plural(proposal.changes.filter(c => c.kind === 'token').length, 'token')} · {wrote.length === 1 ? wrote[0].path : plural(wrote.length, 'file')}</span>}</div>
    {stage?.role === 'ring' && !reverted && stage.now && stage.after ? <div className={cx('prev', !dark(stage.surface) && 'lt')} style={{ background: stage.surface }}>
      <div className="pv"><Specimen stage={stage} side="now" small /><small><b>{l1}</b> {stage.now.measured ? failRange(stage.now.measured) : ''}</small></div><Icon name="arrow-right" size={14} />
      <div className="pv"><Specimen stage={stage} side="after" small /><small><b>{l2}</b> {stage.after.measured ? failRange(stage.after.measured) : ''}</small></div></div>
    : stage?.kind === 'color' && stage.now?.css && stage.after?.css ? <><div className="split"><span style={{ background: stage.now.css }} /><span style={{ background: stage.after.css }} /></div>
      <div className="vals"><div><small>{l1}</small><span>{stage.now.value}</span> <span className="dim">{stage.now.measured ? failRange(stage.now.measured) : ''}</span></div>
        <div><small>{l2}</small><span>{stage.after.value}</span> <span className="dim">{stage.after.measured ? failRange(stage.after.measured) : ''}</span></div></div></> : null}
    {/* A revert's Now and Reverted already name both values (sc-revert-drafted): no line under them */}
    {/* A Fix all change (D112): one line per area under its title */}
    {fixOf(proposal) && fixOf(proposal)!.areas.map(a => <div className="vline" key={a.area}>{fixLine(fixOf(proposal)!, a)}</div>)}
    {!fixOf(proposal) && scaleOf(proposal) && <div className="vline">Typography · {scaleCounts(scaleOf(proposal)!)} in {plural(scaleOf(proposal)!.files, 'file')}</div>}
    {!wrote && !fixOf(proposal) && !scaleOf(proposal) && !(reverted && stage?.kind === 'color' && stage.now?.css && stage.after?.css) && <div className="vline">{stage?.now && stage.after ? <>{stage.key} <s>{stage.now.value}</s> → {stage.after.value}</> : token ? token.name + ' · ' + token.what : preview && codeRule(proposal) || proposal.title + ' · ' + touches(proposal)}</div>}
    <div className="cf">
      {preview && proposal.status === 'pending' ? <><Icon name="check" size={12} /><span style={{ whiteSpace: 'nowrap' }}>&nbsp;{preview}</span></> : measured ? <><Icon name={ok ? 'check' : reverted ? 'warning' : 'x-circle'} size={12} /><span style={{ whiteSpace: 'nowrap' }}>&nbsp;{ok ? measured.need + ' or more on every surface' : reverted ? 'Below ' + measured.need + ' again' : surfacesLine(measured.surfaces, measured.failing, measured.need)}</span></> : fixOf(proposal) || scaleOf(proposal) ? null : wrote && (workspace.system.modes?.length ?? 0) > 1 ? <span>{wroteModes.length === 1 ? (wroteModes[0] === 'Every mode' ? 'Every mode' : wroteModes[0] + ' only') : wroteModes.includes('Every mode') ? 'Every mode' : wroteModes.join(' and ')}</span> : <span>{touches(proposal)}</span>}
      <span className="sp" />
      {/* Out of date at Apply (sc-change-stale): the card says so, wherever the change is open */}
      {/* An earlier take's card stays history once the change is decided: "Applied" sat under the green nobody applied (test round 9, Ben) */}
      {note && (proposal.status === 'pending' || /^Replaced/.test(note)) ? <span className="dim">{note}</span>
        : proposal.status === 'pending' && proposal.base !== workspace.revision && proposal.base !== 'empty' ? <span className="d-status stale">Out of date</span>
        : proposal.status === 'pending' && !shown && !preview ? <><button className="d-btn quiet" onClick={onReject}>Reject</button><button className="d-btn primary" onClick={onReview}>Review</button></>
        : proposal.status === 'pending' ? <span className={cx('d-status', st.cls)}>{st.label}</span> : <button className={cx('d-status', st.cls)} onClick={onReview} style={{ background: 'none' }}>{st.label}</button>}
    </div>
  </div>
}

// ---------- D126 K2 (sc-d126-k2-second-start): yours and the new one side by side, then the pick Apply waits for
function SecondBody({ workspace, proposal, second, onPicked }: { workspace: Workspace; proposal: Proposal; second: NonNullable<Extract<Proposal['origin'], { kind: 'references' }>['second']>; onPicked?: (next: Workspace) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const mine = sideOf(workspace.system), next = useMemo(() => sideOf(draftedSystem(workspace.system, proposal.changes)), [workspace.system, proposal.changes])
  const adds = useMemo(() => newTokens(workspace.system, proposal.changes).length, [workspace.system, proposal.changes])
  const first = workspace.proposals.filter(p => p.status === 'applied').sort((a, b) => (a.decided ?? a.created).localeCompare(b.decided ?? b.created))[0]
  const how = first?.title === 'Import the styles in this repo' ? 'imported from code' : first?.origin?.kind === 'figma' ? 'imported from Figma' : first?.origin?.kind === 'references' ? 'started from references' : ''
  const side = (title: string, sub: string, s: ReturnType<typeof sideOf>) => <div className="k2c"><div className="k2h"><b>{title}</b><small>{sub}</small></div>
    <div className="k2r"><div><span>Colors</span><b>{s.colors}</b></div><div><span>Themes</span><b>{s.themes}{s.themeNames ? ' · ' + s.themeNames : ''}</b></div><div><span>Text styles</span><b>{s.textStyles}</b></div><div><span>Radius</span><b>{s.radius}</b></div></div></div>
  const pick = async (value: SecondPick) => {
    setBusy(true); setError('')
    try { onPicked?.(await request<Workspace>('/api/workspace/' + workspace.repo.id + '/second-pick', { id: proposal.id, pick: value })) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const options: [SecondPick, string, string][] = [
    ['keep', 'Keep yours', 'Nothing changes. The new one is set aside, and stays in Changes as rejected.'],
    ['replace', 'Replace with the new one', 'Your ' + plural(mine.colors, 'color') + ' become ' + next.colors + ' and your ' + plural(mine.themes, 'theme') + ' become ' + next.themes + '.'],
    ['merge', 'Merge', 'Adds the ' + plural(adds, 'token') + ' yours doesn’t have. Keeps your ' + plural(mine.themes, 'theme') + ' and every value you have.']]
  return <>
    <p className="k2l">{workspace.repo.name} has a system already. The one from {second.lead} would change it, so Declar drafted a choice instead of merging the two on its own.</p>
    <h2 className="ovs">Side by side</h2>
    <div className="k2">{side('Yours now', ['version ' + version(workspace), how].filter(Boolean).join(' · '), mine)}{side('From references', second.from, next)}</div>
    <h2 className="ovs">Choose one</h2>
    <div className="k2os" role="radiogroup" aria-label="Choose one">{options.map(([value, title, text]) =>
      <button key={value} role="radio" aria-checked={second.pick === value} disabled={busy} className={cx('k2o', second.pick === value && 'on')} onClick={() => void pick(value)}>
        <span className="d-radio" /><span><b>{title}</b><small>{text}</small></span></button>)}</div>
    {error && <p className="d-err" role="alert">{error}</p>}
  </>
}
