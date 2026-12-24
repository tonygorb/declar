// Components (Storybook's docs pattern, D024) and Guidelines (a reading page), read from system.components and system.guidelines.
import { CodeBlock, Copy, Highlighted } from './code-block.tsx'
import { langOf } from './syntax.ts'
import { ControlField, LiveBoard, LiveMain, LiveMode, LiveRow, LiveTile, codeOf, darkMode, liveOn, keyOf, useFix, useLive, stampOf, type Ask, type LiveState, type Props, type Said } from './live.tsx'
import type { LiveDoc, Value } from '../../server/live-doc.ts'
import { request } from '../api.ts'
import { FindIt } from './check.tsx'
import { Spotlight, type Shown, type Spot as SpotOn } from './spotlight.tsx'
import { Fragment, useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { modesOf, type System } from '../../shared/system.ts'
import { Icon } from './icons.tsx'
import { Empty } from './states.tsx'
import { css, fontOf, plural } from './model.ts'
import { go, href } from './route.ts'
import { Frame, ModePick, More, Table, Toolbar, copy, matches, pendingLine, pendingOf, type AreaProps } from './areas-parts.tsx'
import { PageHead as PageHeadShim, cx } from './shell.tsx'
import { noPicture } from '../../shared/left-out.ts'
import { useStandard } from './standard.tsx'
import type { FoundComponent, StandardRead } from '../../server/standard.ts'

// ---------- Components as they really appear (D103, sc-components, sc-component): cropped from the app's captures in the mode
// shown, where Declar's probe found them; the drawn specimen only for one no screen uses yet
type Crop = { x: number; y: number; w: number; h: number }
/** pic: its own picture (24 Dec), whole and sharp; a capture from before has only its cut-out */
type Spot = { id: string; crop?: Crop; bg: string; pic?: { file: string; w: number; h: number; v: string; score: number } }
type Usage = { count: number; total: number; screens: { id: string; name: string; count: number; src: string; boxes: SpotOn[] }[]; first?: Spot & { screen: string }
  variants: Map<string, { count: number; first?: Spot & { screen: string } }>; words?: string[]; /** "size lg" → its picture */ looks: Map<string, Spot & { screen: string }>; prop?: string; tokens: string[]; /** On a screen, but closed there, like a dialog nobody opened */ closed?: boolean; /** Not seen, where Declar couldn't have known it */ unsure?: boolean; /** The mode its picture is in, when the one asked for has none */ from?: string }
const cropSrc = (repo: string, spot: Spot) => spot.pic ? '/api/workspace/' + repo + '/capture?file=' + spot.pic.file + '&v=' + encodeURIComponent(spot.pic.v) : !spot.crop ? undefined : '/api/workspace/' + repo + '/crop?id=' + spot.id + '&x=' + spot.crop.x + '&y=' + spot.crop.y + '&w=' + spot.crop.w + '&h=' + spot.crop.h
function usageOf(p: AreaProps, name: string, mode: string): Usage | undefined {
  const modes = modesOf(p.workspace.system).length
  const done = (p.run?.captures ?? []).filter(c => c.status === 'done' && c.file && c.marks)
  if (!done.length) return undefined
  const inMode = done.filter(c => c.mode === mode)
  // Never another mode's picture as this one's (22 Dec). A mode Declar doesn't capture (a third theme) shows the first one's, named
  const borrowed = !inMode.length
  const shown = borrowed ? done.filter(c => c.mode === done[0].mode) : inMode
  const usage: Usage = { count: 0, total: shown.length, screens: [], variants: new Map(), looks: new Map(), tokens: [], ...(borrowed && modes > 1 ? { from: done[0].mode } : {}) }
  const tokens = new Set<string>()
  for (const capture of shown) {
    const mark = capture.marks!.components.find(c => c.name === name)
    if (!mark) continue
    const pictured = (pic: NonNullable<typeof mark.pic>): Spot & { screen: string } => ({ id: capture.id, crop: pic.crop, bg: pic.bg, pic: { file: pic.file, w: pic.w, h: pic.h, v: p.run!.finished || p.run!.started, score: pic.score ?? 0 }, screen: capture.name.replace(new RegExp(', ' + capture.mode + '$'), '') })
    if (mark.closed) usage.closed = true
    if (mark.unsure) usage.unsure = true
    if (mark.pic && (mark.pic.score ?? 0) > (usage.first?.pic?.score ?? -1)) usage.first = pictured(mark.pic)
    for (const look of mark.choices ?? []) if ((look.pic.score ?? 0) > (usage.looks.get(look.prop + ' ' + look.word)?.pic?.score ?? -1)) usage.looks.set(look.prop + ' ' + look.word, pictured(look.pic))
    if (!mark.count) continue
    usage.count += mark.count
    // "Home, Dark" is Home here: the page names the mode already
    const screen = capture.name.replace(new RegExp(', ' + capture.mode + '$'), '')
    // Every instance on it, ringed and labeled when it opens; a capture from before boxes were marked has its first instance
    const boxes = mark.boxes ?? (mark.crop ? [{ crop: mark.crop }] : [])
    usage.screens.push({ id: capture.id, name: screen, count: mark.count, boxes: boxes.map(b => ({ crop: b.crop, name, ...(b.word ? { detail: word(b.word) } : {}) })), src: '/api/workspace/' + p.workspace.repo.id + '/capture?file=' + capture.file + '&v=' + encodeURIComponent(p.run!.finished || p.run!.started) })
    if (!usage.first && mark.crop) usage.first = { id: capture.id, crop: mark.crop, bg: mark.bg ?? '#ffffff', screen }
    usage.words ??= mark.words; usage.prop ??= mark.prop
    for (const v of mark.variants ?? []) { const seen = usage.variants.get(v.word); const first = v.crop ? { id: capture.id, crop: v.crop, bg: v.bg ?? '#ffffff', screen } : undefined; if (seen) { seen.count += v.count; seen.first ??= first } else usage.variants.set(v.word, { count: v.count, first }) }
    for (const key of mark.tokens ?? []) tokens.add(key)
  }
  for (const [w, v] of usage.variants) v.first = usage.looks.get((usage.prop ?? 'variant') + ' ' + w) ?? v.first
  usage.screens.sort((a, b) => b.count - a.count)
  usage.tokens = [...tokens]
  return usage
}
/** "12 on 6 screens", "2 on Settings" (sc-components); on none, its source file: a capture may not have reached it (22 Dec) */
const usedLine = (usage: Usage) => usage.count + ' on ' + (usage.screens.length === 1 ? usage.screens[0].name : usage.screens.length + ' screens') + (usage.from ? ' · ' + usage.from : '')
/** Check's finding for a component whose source file is gone */
const missingOf = (p: AreaProps, id: string) => p.check?.run?.findings.find(f => f.kind === 'missing-source' && f.component === id)
const word = (w: string) => w.charAt(0).toUpperCase() + w.slice(1)
/** "Primary button" for Button; a name with more than one capital (IconButton) stays as written */
const named = (name: string) => /^[A-Z][a-z]*$/.test(name) ? name.toLowerCase() : name
const realStage = (repo: string, spot: Spot, lg?: boolean, open?: () => void) => <div className={cx('stage', open && 'zoom')} style={{ background: spot.bg, boxShadow: 'inset 0 0 0 1px var(--black-a8)' }}
  {...(open ? { role: 'button', tabIndex: 0, 'aria-label': 'Open ' + (spot as Spot & { screen?: string }).screen, onClick: open, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } } } : {})}><img className={cx('real', lg && 'lg', spot.pic && 'pic')} style={spot.pic ? { '--w': spot.pic.w + 'px', '--r': spot.pic.w / spot.pic.h } as CSSProperties : undefined} src={cropSrc(repo, spot)} alt="" /></div>

// ---------- Specimens: a component drawn in the system's own values (never Declar's), in one mode
const roles: Record<string, string[]> = {
  primary: ['action.primary', 'primary.fill', 'primary'], on: ['on.primary', 'action.on', 'primary.foreground'], quiet: ['surface.quiet', 'inset', 'muted'],
  ink: ['ink.primary', 'ink', 'foreground', 'text.primary'], muted: ['ink.muted', 'ink.2', 'muted.foreground', 'text.muted'], panel: ['surface.panel', 'object', 'card', 'surface.canvas'],
  line: ['line.subtle', 'line', 'border'], success: ['feedback.success', 'positive', 'success']
}
const fallback: Record<string, string> = { primary: 'var(--ink)', on: 'var(--page)', quiet: 'var(--inset)', ink: 'var(--ink)', muted: 'var(--ink-3)', panel: 'var(--object)', line: 'var(--line)', success: 'var(--positive)' }
export function palette(system: System, mode?: string) {
  const out: Record<string, string> = {}
  for (const [role, keys] of Object.entries(roles)) {
    const key = keys.find(k => system.tokens[k]?.type === 'color')
    out[role] = (key && css(system, key, mode)) || fallback[role]
  }
  return out
}
/** Kinds Declar has a drawing for (sc-components: Card, Toggle) */
const drawn = (kind?: string) => !!kind && ['button', 'input', 'badge', 'card', 'select', 'toggle'].includes(kind)
/** No picture and no drawing (sc-components-not-captured, sc-components-some-pictures). Never its example: that is code (22 Dec).
 *  lost: the app's screens are captured and it isn't found on them, which is true whether it isn't there or Declar missed it */
const NoPicture = ({ lost }: { lost?: boolean | string }) => typeof lost === 'string' ? <small className="none">{lost}</small> : lost ? <small className="none">Not found on your screens</small> : <Icon name="cube" />
const captured = (p: AreaProps) => !!p.run?.captures.some(c => c.status === 'done')
/** Components in a language Declar can't read yet, in place of "No components yet" (design words, 24 Dec) */
const cantRead = (unread: NonNullable<StandardRead['unread']>) => unread.kinds.length === 1 ? 'Declar can’t read ' + unread.kinds[0] + ' components yet. This app has ' + plural(unread.all, 'component file') + '.' : 'Declar can’t read this app’s components yet. It has ' + plural(unread.all, 'component file') + '.'
/** variant: one variant no screen uses, drawn plain with its name, since Declar can't know how it looks (sc-component) */
export function Specimen({ system, kind, mode, name, variant, lost }: { system: System; kind?: string; mode?: string; name: string; variant?: string; lost?: boolean | string }) {
  // Once the app's screens are captured, Declar's own drawing would read as the app's component (24 Dec)
  if (lost) return <NoPicture lost={lost} />
  const c = palette(system, mode)
  const style = { '--sp-primary': c.primary, '--sp-on': c.on, '--sp-ink': c.ink, '--sp-muted': c.muted, '--sp-panel': c.panel, '--sp-line': c.line, '--sp-font': fontOf(system) } as CSSProperties
  const body: Record<string, ReactNode> = {
    button: variant ? <span className="sbtn" style={{ background: c.quiet, color: c.ink }}>{variant}</span> : <span style={{ display: 'flex', gap: 8 }}><span className="sbtn" style={{ background: c.primary, color: c.on }}>Save changes</span><span className="sbtn" style={{ background: c.quiet, color: c.ink }}>Cancel</span></span>,
    input: <label className="sp-in">Workspace name<span>Studio</span></label>,
    badge: <span className="sbadge" style={{ color: c.success, background: c.quiet }}>Ready</span>,
    card: <div className="sp-card"><b>Project settings</b>Manage this workspace.</div>,
    select: <label className="sp-in">Appearance<span>System<b style={{ fontWeight: 400, color: c.muted }}>⌄</b></span></label>,
    toggle: <label className="sp-tg">Show previews<i /></label>
  }
  return <span style={{ ...style, display: 'contents' }}>{kind && body[kind] ? body[kind] : variant ? <span className="sample">{variant}</span> : <NoPicture lost={lost} />}</span>
}

// ---------- Components
/** They open in the mode Declar is shown in, as Preview does: a phone has no picker, so Dark would show Light pictures */
export const shownIn = (modes: string[]) => modes.find(m => m.toLowerCase() === (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')) ?? modes[0] ?? ''
/** Both tries failed: why, and a fix to ask for where one could help (design cp-one-cant) */
const Unshown = ({ className, name, cant, onAsk }: { className: string; name: string; cant: { say: string; fix: boolean }; onAsk?: () => void }) => <div className={cx(className, 'none')}><b>Can’t be shown yet</b><span>{cant.say}</span>
  {cant.fix && onAsk && <button className="d-btn primary" aria-label={'Ask Declar to fix ' + name} onClick={event => { event.preventDefault(); event.stopPropagation(); onAsk() }}>Ask Declar to fix</button>}</div>
/** What the conversation is asked, and the components it is about: a message takes 15 */
export function fixAsk(system: Pick<System, 'components'>, failed: { id: string; say: string }[]): [string, string[]] {
  const name = (id: string) => system.components[id]?.name ?? id
  return [failed.length === 1 ? 'Fix ' + name(failed[0].id) + ' so it can be shown live. ' + failed[0].say + '.' : 'Fix these so they can be shown live:\n' + failed.map(f => name(f.id) + ': ' + f.say + '.').join('\n'), failed.slice(0, 15).map(f => 'component:' + f.id)]
}
export function Components(p: AreaProps) {
  const { workspace } = p
  const { system } = workspace
  const modes = modesOf(system)
  const [mode, setMode] = useState(() => shownIn(modes))
  const [q, setQ] = useState('')
  const pending = pendingOf(workspace)
  const all = Object.entries(system.components)
  const shown = all.filter(([id, item]) => matches(q, id, item.name, item.description))
  const usages = new Map(all.map(([id, item]) => [id, usageOf(p, item.name, mode)]))
  const onScreens = captured(p) ? [...usages.values()].filter(u => u?.count).length : undefined
  // D118 (sc-std-components): an app whose components.json names its components folder says so, and each tile counts its
  // variants or parts and the files that import it
  const std = useStandard(workspace)
  // Drawn somewhere, but on no page Declar could open: a page behind a sign-in may show them
  const behind = onScreens === undefined ? 0 : all.filter(([id, item]) => noPicture(item.name, usages.get(id), std?.components.find(c => c.file === item.source || c.name === item.name)) === true).length
  const found = std?.componentsFrom ? new Map(std.components.flatMap(c => [[c.file, c], [c.file + '#' + c.name, c]] as const)) : undefined, foundOf = (item: { name: string; source: string }) => found?.get(item.source + '#' + item.name) ?? found?.get(item.source)
  const json = !!found && all.some(([, item]) => found.has(item.source))
  // Said only when it is true of the whole list: components from elsewhere are listed too, once 3 files draw them (design D147)
  const allJson = json && all.every(([, item]) => item.source.startsWith(std!.componentsFrom + '/'))
  // With no picture and no drawing there is nothing to show in a mode: the count alone, no picker (sc-components-not-captured)
  const inMode = modes.length > 1 && (onScreens !== undefined ? all.length > 0 : all.some(([, item]) => drawn(item.specimen)))
  // The components in the code the Overview counts, while the system has none (journey sims round 5, F4)
  const live = useLive(workspace), running = live?.state === 'ready' && !!live.tiles, read = !!live && !running, frame = running ? live.tiles : undefined
  const unread = std?.unread, none = !all.length && !std?.components.length && !!unread
  // While the captures load, a tile waits: it showed for a moment as if the component had no picture
  const loading = p.run === undefined && !!workspace.app
  const fixing = useFix(workspace.repo.id, live, p.onAsk && (failed => p.onAsk!(...fixAsk(system, failed))))
  // Some have no example yet: said the way the start is, and what needs a fix is counted when all are done
  const making = running && live.writing && all.some(([id]) => !live.components[id]?.frame && !live.components[id]?.cant)
  const fix = running && !making ? all.filter(([id]) => live.components[id]?.cant?.fix).length : 0
  const line = read ? [plural(all.length, 'component'), 'read from your code', pendingLine(pending.list.length)].filter(Boolean).join(' · ') : running ? [plural(all.length, 'component'), making ? 'starting a copy of your app' : fix ? fix + (fix === 1 ? ' needs a fix' : ' need a fix') : 'drawn from your code', allJson && !fix && !making && !p.compact ? 'found through components.json' : '', pendingLine(pending.list.length)].filter(Boolean).join(' · ') : [none ? '' : plural(all.length, 'component'), !all.length && std?.componentsFrom && std.components.length ? std.components.length + ' in ' + std.componentsFrom : '', onScreens !== undefined ? onScreens + ' on your screens' : '', inMode && !p.compact ? 'shown in ' + mode : '', pendingLine(pending.list.length)].filter(Boolean).join(' · ')
  const caption = (c: FoundComponent) => (c.variants || c.sizes ? [c.variants ? plural(c.variants, 'variant') : '', c.sizes ? plural(c.sizes, 'size') : ''].filter(Boolean).join(', ') : plural(c.parts, 'part')) + ' · imported in ' + plural(c.importedIn, 'file')
  // The ones with a picture come first (sc-components-some-pictures)
  if (!live) shown.sort((a, b) => Number(!usages.get(a[0])?.first) - Number(!usages.get(b[0])?.first))
  const about = (id: string, item: { name: string; source: string }) => <>{pending.components.has(id) && <span className="d-status">Pending</span>}{missingOf(p, id) ? <><Icon name="warning" size={14} />Source file missing</> : foundOf(item) ? caption(foundOf(item)!) : usages.get(id)?.count ? usedLine(usages.get(id)!) : item.source}</>
  // A phone has no room for it in the tile: one row over the list says it and asks for all (cp-phone-one-cant, cp-phone-several-cant)
  const lone = p.compact && fix && p.onAsk && !p.readOnly ? all.filter(([id]) => live!.components[id]?.cant?.fix) : []
  const Cant = ({ id, name }: { id: string; name: string }) => lone.some(([its]) => its === id) ? <div className={cx(json ? 't' : 'stage', 'ltile none')}><span>Can’t be shown yet</span></div> : <Unshown className={cx(json ? 't' : 'stage', 'ltile')} name={name} cant={live!.components[id].cant!} onAsk={p.onAsk && !p.readOnly && !p.compact ? () => fixing(id) : undefined} />
  // With none, no mode to show them in: "0 components" and no picker (sc-components-empty, build questions 16 Dec 23:00)
  return <Frame p={p}>{p.bar}
    <PageHeadShim title="Components" line={line} acts={running ? <LiveMode modes={modes} mode={mode} setMode={setMode} /> : inMode && !read ? <ModePick modes={modes} mode={mode} setMode={setMode} /> : undefined}
      tools={all.length ? <Toolbar placeholder="Search components" q={q} setQ={setQ} more={<More onExport={p.onExport} />} onAdd={() => p.ui.setEditing('component:new')} add="Add component" /> : undefined} />
    <div className="body">{read && all.length > 0 && <LiveRow live={live} />}{lone.length > 0 && <div className="behind lask"><Icon name="app-window" size={16} /><span>{lone.length === 1 ? lone[0][1].name + ' can’t be shown yet. ' + live!.components[lone[0][0]].cant!.say + '.' : lone.length + ' components can’t be shown yet. Declar tries again first. If that fails, it writes a request for ' + live!.agent + '.'}</span><div className="btns"><button className="d-btn primary" onClick={() => fixing(...lone.map(([id]) => id))}>Ask Declar to fix</button></div></div>}{!live && onScreens === undefined && p.onCapture && all.length > 0 && <div className="behind"><Icon name="app-window" size={16} /><span>No pictures until your app’s screens are captured.</span><span className="sp" />
        <button className="d-btn primary" disabled={p.run?.status === 'starting' || p.run?.status === 'capturing'} onClick={p.onCapture}>Capture screens</button></div>}{!live && behind > 0 && p.signIn?.(plural(behind, 'component') + (behind === 1 ? ' isn’t' : ' aren’t') + ' on the pages Declar could open.')}{allJson && !read && !fix && <p className="cjson">Found through components.json, which puts shadcn’s components in {std!.componentsFrom}. Pages and one-off parts stay screens.</p>}{shown.length
      ? read ? <div className="crows">{shown.map(([id, item]) => <a key={id} href={href({ ...p.route, view: id, entry: undefined })}><b title={item.name}>{item.name}</b><small>{about(id, item)}</small><Icon name="caret-right" size={12} /></a>)}</div>
      : running ? <LiveBoard repo={workspace.repo.id} busy={live.writing} stamp={stampOf(live)} address={frame} dark={darkMode(mode)} max={p.compact ? .7 : 1}><div className={json ? 'clist' : 'ctiles'}>{shown.map(([id, item]) => json ? <a key={id} href={href({ ...p.route, view: id, entry: undefined })}>
        {live.components[id]?.cant ? <Cant id={id} name={item.name} /> : <LiveTile className="t" id={id} width={live.components[id]?.width} ask={live.components[id]?.frame ? { name: id, v: live.components[id].v } : undefined} />}
        <b title={item.name}>{item.name}</b><small>{about(id, item)}</small></a>
        : <a className="ctile" key={id} href={href({ ...p.route, view: id, entry: undefined })}>
        {live.components[id]?.cant ? <Cant id={id} name={item.name} /> : <LiveTile className="stage" id={id} width={live.components[id]?.width} ask={live.components[id]?.frame ? { name: id, v: live.components[id].v } : undefined} />}
        <div className="ft"><b>{item.name}</b>{pending.components.has(id) && <span className="d-status">Pending</span>}{missingOf(p, id) ? <small className="w"><Icon name="warning" size={14} />Source file missing</small> : json && found!.has(item.source) ? <small>{caption(found!.get(item.source)!)}</small> : usages.get(id)?.count ? <small className="un">{usedLine(usages.get(id)!)}</small> : <small>{item.source}</small>}</div></a>)}</div></LiveBoard>
      : <div className="ctiles">{shown.map(([id, item]) => <a className="ctile" key={id} href={href({ ...p.route, view: id, entry: undefined })}>
        {usages.get(id)?.first ? realStage(workspace.repo.id, usages.get(id)!.first!) : loading ? <div className="stage none" /> : onScreens !== undefined || !drawn(item.specimen) ? <div className="stage none"><NoPicture lost={onScreens !== undefined && noPicture(item.name, usages.get(id), std?.components.find(c => c.name === item.name))} /></div> : <div className="stage"><Specimen system={system} kind={item.specimen} mode={mode || undefined} name={item.name} /></div>}
        <div className="ft"><b>{item.name}</b>{pending.components.has(id) && <span className="d-status">Pending</span>}{missingOf(p, id) ? <small className="w"><Icon name="warning" size={14} />Source file missing</small> : json && found!.has(item.source) ? <small>{caption(found!.get(item.source)!)}</small> : usages.get(id)?.count ? <small className="un">{usedLine(usages.get(id)!)}</small> : <small>{item.source}</small>}</div></a>)}</div>
      : q ? <Empty icon="magnifying-glass" text={'No components match “' + q + '”.'} action="Clear" onAction={() => setQ('')} /> : <Empty icon="cube" text={none ? cantRead(unread!) : 'No components yet.'} action="Add component" onAction={() => p.ui.setEditing('component:new')} />}
      {all.length > 0 && unread && <p className="cjson">{plural(unread.files, 'more component file')} {unread.files === 1 ? 'is' : 'are'} in {unread.kinds.length > 1 ? unread.kinds.slice(0, -1).join(', ') + ' and ' + unread.kinds.at(-1) : unread.kinds[0]}, which Declar can’t read yet.</p>}</div></Frame>
}

export function ComponentPage(p: AreaProps & { id: string }) {
  const { workspace, id } = p
  const { system } = workspace
  const item = system.components[id]
  const modes = modesOf(system)
  // Props, read from the source file with react-docgen on the server (sc-component); none read, no section
  const [props, setProps] = useState<{ name: string; type: string; default?: string }[]>([])
  useEffect(() => {
    let live = true; setProps([])
    if (item?.source) void fetch('/api/workspace/' + workspace.repo.id + '/props?component=' + encodeURIComponent(id)).then(r => r.ok ? r.json() : { props: [] }).then((r: { props: typeof props }) => { if (live) setProps(r.props) }).catch(() => undefined)
    return () => { live = false }
  }, [workspace.repo.id, id, item?.source, workspace.revision])
  // Its choices, code and source, read from the app's code; asked again when its example changes
  const live = useLive(workspace), fixing = useFix(workspace.repo.id, live, p.onAsk && (failed => p.onAsk!(...fixAsk(workspace.system, failed)))), [doc, setDoc] = useState<{ id: string; detail: LiveDoc | null }>(), version = live && (live.components[id]?.v ?? 'none')
  useEffect(() => {
    if (!version) return
    let current = true
    void request<{ detail: LiveDoc | null }>('/api/workspace/' + workspace.repo.id + '/live-detail?component=' + encodeURIComponent(id)).then(r => { if (current) setDoc({ id, detail: r.detail }) }, () => undefined)
    return () => { current = false }
  }, [workspace.repo.id, id, version, workspace.revision])
  const detail = doc?.id === id ? doc.detail : undefined
  // Until Declar has said whether it runs, for a moment at most
  const [late, setLate] = useState(false), soon = !late && liveOn(workspace)
  useEffect(() => { const timer = setTimeout(() => setLate(true), 3000); return () => clearTimeout(timer) }, [])
  const [mode, setMode] = useState(() => shownIn(modes))
  const pending = pendingOf(workspace)
  // D118 (sc-std-component): a component components.json names is read from its file and the app's tags: each variant's and
  // size's places, the tokens its classes read and the values they write that no token holds
  const std = useStandard(workspace)
  const found = item ? std?.components.find(c => c.file === item.source && c.name === item.name) ?? (std?.componentsFrom ? std.components.find(c => c.file === item.source) : undefined) : undefined
  // Tokens in the system's own order (its file), as the token pages list them
  const keys = Object.keys(system.tokens)
  const order = (name: string) => { const i = keys.indexOf(system.tokens[name] ? name : name.replace(/-/g, '.')); return i < 0 ? keys.length : i }
  // A screen opened full size in the guides' lightbox (sc-guide-picture: the same 1440 x 900 picture), from Used on or a crop
  const [opened, setOpened] = useState<Shown>()
  // Ask Declar about this: the component and the screen go into the composer as chips, the screen as a picture (D101)
  const ask = async (shown: Shown) => {
    p.onEntry('component:' + id)
    const blob = await (await fetch(shown.src)).blob()
    p.onPicture?.(new File([blob], shown.screen, { type: 'image/png' }))  // the chip reads as the screen, like its Used on row
    setOpened(undefined)
  }
  const up = { text: 'Components', to: href({ ...p.route, view: undefined, entry: undefined }) }
  if (!item) return <Frame p={p}>{p.bar}<PageHeadShim title="Not found" line="This component is not in the system." up={up} /><div className="body" /></Frame>
  const edit = () => p.ui.setEditing('component:' + id)
  const usage = usageOf(p, item.name, mode)
  // What is read from its code is on its way: what the copy is doing, never a page that looks like there is nothing
  if (live ? doc?.id !== id : soon) return <Frame p={p}>{p.bar}<PageHeadShim title={item.name} up={up} line={p.compact ? undefined : item.source} /><div className="body lpage"><section className="sec">{live && live.state !== 'ready' ? <LiveRow live={live} one /> : <div className="live lg" />}</section></div></Frame>
  // The component itself, running (sc-std-component). On a phone what is only read is folded, and the head is short (sc-phone-std-component)
  if (live && detail) {
    const own = detail, info = live.state === 'ready' ? live.components[id] : undefined, runs = !!info?.frame && !info.cant, line = [p.compact ? '' : own.source.file, found?.variants || found?.sizes ? [found.variants ? plural(found.variants, 'variant') : '', found.sizes ? plural(found.sizes, 'size') : ''].filter(Boolean).join(', ') : own.parts > 1 ? plural(own.parts, 'part') : '', pending.components.has(id) ? 'Pending change' : ''].filter(Boolean).join(' · ')
    const chips = found?.tokens ? { names: [...found.tokens].sort((a, b) => order(a) - order(b)), code: found.codeOnly ?? [] } : { names: usage?.tokens ?? [], code: [] }
    const times = own.uses.reduce((n, u) => n + u.count, 0)
    const Part = ({ title, note, children }: { title: string; note: ReactNode; children: ReactNode }) => p.compact ? <Fold title={title} note={note}>{children}</Fold> : <section className="sec"><div className="sh"><h2>{title}</h2><small>{note}</small></div>{children}</section>
    return <Frame p={p}>{p.bar}
      <PageHeadShim title={item.name} up={up} line={<>{line}{item.story && <> · <a href={item.story} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>Storybook</a></>}</>}
        keep acts={<>{runs && <LiveMode modes={modes} mode={mode} setMode={setMode} />}{!p.compact && <><button className="d-btn" onClick={edit}><Icon name="pencil-simple" size={14} />Edit</button><More onExport={p.onExport} /></>}</>} />
      <div className="body lpage">
        {item.description && <div className="prose"><p>{item.description.split(/`([^`\n]+)`/).map((text, i) => i % 2 ? <code key={i}>{text}</code> : text)}</p></div>}
        {runs ? <LiveBody key={id} repo={workspace.repo.id} id={id} name={item.name} live={live} doc={own} dark={darkMode(mode)} found={found} usage={usage} compact={p.compact} />
          : <section className="sec">{live.state !== 'ready' ? <LiveRow live={live} one /> : info?.cant ? <Unshown className="live lg ltile" name={item.name} cant={info.cant} onAsk={p.onAsk && !p.readOnly ? () => fixing(id) : undefined} /> : <div className="live lg" />}</section>}
        {Part({ title: 'Source', note: own.source.file, children: <div className="code src"><pre tabIndex={0} aria-label={'Source of ' + item.name}><Highlighted text={own.source.text} lang={langOf(own.source.file)} /></pre><Copy text={own.source.text} /></div> })}
        {chips.names.length + chips.code.length > 0 && Part({ title: 'Tokens', note: chips.names.length + chips.code.length, children: <div className="tchips">{chips.names.map(name => { const key = system.tokens[name] ? name : name.replace(/-/g, '.'); return <span className="d-alias" key={name}>{system.tokens[key]?.type === 'color' ? <span className="d-sw" style={{ background: css(system, key, mode || undefined) }} /> : <Icon name="link-simple" size={12} />}{name}</span> })}
            {chips.code.map(name => <span className="d-alias" key={name}><Icon name="code" size={12} />{name} · in the code only</span>)}</div> })}
        {(times > 0 || !!usage?.screens.length) && <details className="more"><summary><h2>Used on</h2><small>{times ? plural(times, 'time') + ' in ' + plural(own.uses.length, 'file') : usage!.count + ' on ' + plural(usage!.screens.length, 'screen')}</small><Icon name="caret-right" size={14} /></summary>
          <div className="used">{usage?.screens.length ? usage.screens.map(s => <div key={s.id}><button className="zoom" aria-label={'Open ' + s.name} onClick={() => setOpened({ src: s.src, screen: s.name, what: item.name + ', ' + plural(s.count, 'time'), spots: s.boxes })}><img className="shot" src={s.src} alt="" /></button>{s.name}<small>{plural(s.count, 'time')}</small></div>)
            : own.uses.map(u => <div key={u.file}>{u.file}<small>{plural(u.count, 'time')}</small></div>)}</div></details>}
        {opened && <Spotlight shown={opened} close={() => setOpened(undefined)} ask={p.onPicture && <button className="ask" onClick={() => void ask(opened)}><Icon name="sparkle" size={14} />Ask Declar about this</button>} />}
      </div></Frame>
  }
  // A crop opens the screen it was cut from with the instance outlined, the hero and each variant (design 14 Dec 10:35)
  const crop = (spot: Spot & { screen: string }, variant?: string) => {
    const shot = usage?.screens.find(s => s.id === spot.id)
    const at = spot.crop
    if (!shot || !at) return undefined
    // Only the instance that was cut out, lit with its tag (sc-component-crop rings the opened one alone)
    return () => setOpened({ src: shot.src, screen: spot.screen, what: variant ? word(variant) + ' ' + named(item.name) : item.name, spots: [{ crop: at, name: item.name, ...(variant ? { detail: word(variant) } : {}) }], lit: 0 })
  }
  const firstWord = usage?.first?.crop && usage.words ? [...usage.variants.entries()].find(([, v]) => v.first?.crop && v.first.id === usage.first!.id && v.first.crop.x === usage.first!.crop!.x && v.first.crop.y === usage.first!.crop!.y)?.[0] : undefined
  // cva's variant and size, which react-docgen reads as VariantProps and can't list, from the file itself
  const allProps = [...[['variant', found?.variantList], ['size', found?.sizeList]].flatMap(([name, list]) => {
    const l = list as { name: string; isDefault?: boolean }[] | undefined
    return l && !props.some(x => x.name === name) ? [{ name: name as string, type: l.map(v => v.name).join(' · '), default: l.find(v => v.isDefault)?.name }] : []
  }), ...props]
  // A source file that's gone: Check's finding, on the page as its row (design answer, 14 Dec 09:45)
  const missing = missingOf(p, id)
  const body = <>
    {missing && <div className="pfw fr miss"><div className="pf"><span className="pi"><Icon name="warning" size={14} /></span><b title={missing.title}>{missing.title}</b><small>Finding · {missing.sub.replace(/^[A-Z][a-z]+ · /, '')}</small>
      <button className="d-btn on-window" onClick={() => { const pending = p.check!.pendingFix(missing); if (pending) p.onReview(pending); else void p.check!.fix(missing.id).then(proposal => p.onReview(proposal.id), () => undefined) }}>{p.check!.pendingFix(missing) ? 'Review fix' : missing.action}</button>
      {p.onAsk && <FindIt finding={missing} workspace={workspace} onAsk={p.onAsk} />}</div></div>}
    {item.description && <section className="sec"><div className="prose"><p>{item.description}</p></div></section>}
    <section className="sec lead"><div className="sh"><h2>Preview</h2></div>
      <div className="canvas"><div className="bar"><span className="t">{usage?.first ? (firstWord ? word(firstWord) : item.name) + ' · ' + usage.first.screen : item.name}</span><span className="sp" style={{ flex: 1 }} />
        {modes.length > 1 && <span className="minitab">{modes.map(m => <button key={m} className={cx(m === mode && 'on')} onClick={() => setMode(m)}>{m}</button>)}</span>}
</div>
        {usage?.first ? realStage(workspace.repo.id, usage.first, true, crop(usage.first, firstWord)) : live && live.state !== 'ready' ? <LiveRow live={live} one /> : <div className="stage"><Specimen system={system} kind={item.specimen} mode={mode || undefined} name={item.name} lost={captured(p) && noPicture(item.name, usage, std?.components.find(c => c.name === item.name))} /></div>}
        {item.example && <CodeBlock className="code" text={item.example} />}</div></section>
    {found?.variantList && <section className="sec"><div className="sh"><h2>Variants</h2><small>{found.variantList.length}</small></div>
      <div className="inst3">{[...found.variantList].sort((a, b) => Number(!!b.isDefault) - Number(!!a.isDefault) || b.places - a.places).map(v => { const shot = usage?.looks.get('variant ' + v.name) ?? usage?.variants.get(v.name)?.first; return <div className="canvas" key={v.name}><div className="bar"><span className="t">{word(v.name)}</span><span className="sp" style={{ flex: 1 }} />
        <small>{!v.places ? 'not used' : v.isDefault ? 'the rest, ' + plural(v.places, 'place') : plural(v.places, 'place') + (v.byCondition ? ', picked by a condition' : '')}</small></div>
        {shot ? realStage(workspace.repo.id, shot, false, crop(shot, v.name)) : <div className="stage none" style={usage?.first ? { background: usage.first.bg } : undefined}><Specimen system={system} kind={item.specimen} mode={mode || undefined} name={item.name} variant={word(v.name)} lost={captured(p)} /></div>}</div> })}</div></section>}
    {found?.sizeList && <section className="sec"><div className="sh"><h2>Sizes</h2><small>{found.sizeList.length}</small></div>
      <div className="inst3">{found.sizeList.map(z => { const shot = usage?.looks.get('size ' + z.name); return <div className="canvas" key={z.name}><div className="bar"><span className="t">{z.isDefault ? word(z.name) : z.name}</span><span className="sp" style={{ flex: 1 }} /><small>{z.cls}{!z.isDefault && z.places ? ' · ' + plural(z.places, 'place') : ''}</small></div>
        {shot ? realStage(workspace.repo.id, shot, false, crop(shot, z.name)) : <div className="stage none" style={usage?.first ? { background: usage.first.bg } : undefined}><Specimen system={system} kind={item.specimen} mode={mode || undefined} name={item.name} variant={z.isDefault ? word(z.name) : z.name} lost={captured(p)} /></div>}</div> })}</div></section>}
    {!found?.variantList && usage?.words && usage.words.length > 0 && <section className="sec"><div className="sh"><h2>Variants in your app</h2><small>{usage.words.length}</small></div>
      <div className="inst3">{usage.words.map(w => { const v = usage.variants.get(w); return <div className="canvas" key={w}><div className="bar"><span className="t">{word(w)}</span><span className="sp" style={{ flex: 1 }} /><small>{v ? plural(v.count, 'time') : 'not found on your screens'}</small></div>
        {v?.first ? realStage(workspace.repo.id, v.first, false, crop(v.first, w)) : <div className="stage none" style={usage.first ? { background: usage.first.bg } : undefined}><Specimen system={system} kind={item.specimen} mode={mode || undefined} name={item.name} variant={word(w)} lost={captured(p)} /></div>}</div> })}</div></section>}
    {usage && usage.screens.length > 0 && <section className="sec"><div className="sh"><h2>Used on</h2><small>{usage.screens.length}</small></div>
      <div className="used">{usage.screens.map(s => <div key={s.id}><button className="zoom" aria-label={'Open ' + s.name} onClick={() => setOpened({ src: s.src, screen: s.name, what: item.name + ', ' + plural(s.count, 'time'), spots: s.boxes })}><img className="shot" src={s.src} alt="" /></button>{s.name}<small>{plural(s.count, 'time')}</small></div>)}</div></section>}
    {opened && <Spotlight shown={opened} close={() => setOpened(undefined)}
      ask={p.onPicture && <button className="ask" onClick={() => void ask(opened)}><Icon name="sparkle" size={14} />Ask Declar about this</button>} />}
    {allProps.length > 0 && <section className="sec"><div className="sh"><h2>Props</h2><small>{allProps.length}</small></div>
      <div className="pt props" style={{ ["--cols" as string]: "140px minmax(0,1fr) 140px" }}><div className="th"><span>Name</span><span>Type</span><span>Default</span></div>
        {allProps.map(prop => <div className="tr" key={prop.name}><span className="k">{prop.name}</span><span className="m">{prop.type}</span><span>{prop.default ?? '—'}</span></div>)}</div></section>}
    {found?.tokens && found.tokens.length + (found.codeOnly?.length ?? 0) > 0 && <section className="sec"><div className="sh"><h2>Tokens</h2><small>{found.tokens.length + (found.codeOnly?.length ?? 0)}</small></div>
      <div className="tchips">{[...found.tokens].sort((a, b) => order(a) - order(b)).map(name => { const key = system.tokens[name] ? name : name.replace(/-/g, '.'); return <span className="d-alias" key={name}>{system.tokens[key]?.type === 'color' ? <span className="d-sw" style={{ background: css(system, key, mode || undefined) }} /> : <Icon name="link-simple" size={12} />}{name}</span> })}
        {found.codeOnly?.map(name => <span className="d-alias" key={name}><Icon name="code" size={12} />{name} · in the code only</span>)}</div></section>}
    {!found?.tokens && usage && usage.tokens.length > 0 && <section className="sec"><div className="sh"><h2>Tokens</h2><small>{usage.tokens.length}</small></div>
      <div className="tchips">{usage.tokens.map(key => <span className="d-alias" key={key}>{system.tokens[key]?.type === 'color' ? <span className="d-sw" style={{ background: css(system, key, mode || undefined) }} /> : <Icon name="link-simple" size={12} />}{key}</span>)}</div></section>}
  </>
  const line = found?.uses ? [item.source, found.variants || found.sizes ? [found.variants ? plural(found.variants, 'variant') : '', found.sizes ? plural(found.sizes, 'size') : ''].filter(Boolean).join(', ') : '', 'used ' + plural(found.uses, 'time') + ' in ' + plural(found.usedIn ?? 0, 'file'), pending.components.has(id) ? 'Pending change' : ''].filter(Boolean).join(' · ') : [item.source, usage?.words?.length ? plural(usage.words.length, 'variant') : '', usage?.count ? usage.count + ' on ' + usage.screens.length + ' of ' + plural(usage.total, 'screen') : usage ? 'not found on your screens' : '', pending.components.has(id) ? 'Pending change' : ''].filter(Boolean).join(' · ')
  return <Frame p={p}>{p.bar}
    <PageHeadShim title={item.name} up={up} line={<>{line}{item.story && <>{line ? ' · ' : ''}<a href={item.story} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>Storybook</a></>}</>}
      acts={<><button className="d-btn" onClick={edit}><Icon name="pencil-simple" size={14} />Edit</button></>} />
    <div className="body">{body}</div></Frame>
}

/** A part of the page only read, closed until it's asked for */
const Fold = ({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) => <details className="more"><summary><h2>{title}</h2><small>{note}</small><Icon name="caret-right" size={14} /></summary><div className="in">{children}</div></details>
/** What runs on a component's page: the component to try with its choices and the code that follows, then its looks and states */
function LiveBody({ repo, id, name, live, doc, dark, found, usage, compact = false }: { compact?: boolean; repo: string; id: string; name: string; live: LiveState; doc: LiveDoc; dark: boolean; found?: FoundComponent; usage?: Usage }) {
  const first = () => Object.fromEntries(doc.controls.map(c => [keyOf(c), c.start ?? c.usual])) as Record<string, Value | undefined>
  const [values, setValues] = useState(first), [words, setWords] = useState(doc.words), [said, setSaid] = useState<Said>({})
  const address = live.components[id].frame!, info = live.components[id]
  const iconic = (props: Record<string, Value | undefined>) => doc.words !== undefined && Object.values(props).some(v => typeof v === 'string' && /^icon\b/.test(v))
  /** The props a frame is given: a component's own, and each part's */
  const asked = (change: Record<string, Value> = {}, text = words): Ask => {
    const all = { ...values, ...change }, props: Props = {}, parts: Record<string, Props> = {}
    for (const c of doc.controls) { const v = all[keyOf(c)]; if (v === undefined || v === c.usual && c.start === undefined) continue; if (c.part) (parts[c.part] ??= {})[c.prop] = v; else props[c.prop] = v }
    return { name: id, v: info.v, props: { ...props, ...(text !== undefined ? { children: text } : {}) }, ...(Object.keys(parts).length ? { parts } : {}), ...(iconic(all) ? { icon: true } : {}) }
  }
  // Each look is shown as it comes, whatever is being tried above
  const plain = Object.fromEntries(doc.controls.map(c => [keyOf(c), c.usual]).filter(([, v]) => v !== undefined)) as Record<string, Value>
  const icon = iconic(values), code = codeOf(doc, values, words, icon)
  const own = doc.controls.filter(c => !c.part && c.kind === 'choice'), sizes = own.find(c => c.prop === 'size'), looks = own.find(c => c.prop === 'variant') ?? own.find(c => c !== sizes)
  const counts = (word: string) => { const v = found?.variantList?.find(x => x.name === word), seen = usage?.variants.get(word); return looks?.prop === 'variant' && v ? { n: v.places, note: v.places ? plural(v.places, 'place') : 'not used' } : usage && usage.prop === looks?.prop ? { n: seen?.count ?? 0, note: seen ? plural(seen.count, 'time') : 'not on a screen' } : { n: 0, note: '' } }
  const ordered = looks ? [...looks.words!].sort((a, b) => Number(b === looks.usual) - Number(a === looks.usual) || counts(b).n - counts(a).n) : []
  const Cell = ({ label, note, tile, ask, size }: { label: string; note?: string; tile: string; ask: Ask; size?: string }) => <div className="lcell"><p>{label}{note && <small>{note}</small>}</p><LiveTile className={cx('live', size)} id={tile} ask={ask} width={tile.startsWith('more') ? undefined : info.width} /></div>
  const [heights, setHeights] = useState<Record<string, number>>({})
  const text = (t: string) => doc.words !== undefined ? t : undefined
  const part = doc.part, partLook = part && doc.controls.find(c => c.part === part.name && c.kind === 'choice'), partStates = part ? [...(part.highlighted ? ['Highlighted'] : []), ...(part.disabled ? ['Disabled'] : [])] : []
  const onPart = (change: Record<string, Value>): Ask => { const a = asked({ ...plain, ...Object.fromEntries(Object.entries(change).map(([k, v]) => [part!.name + '.' + k, v])) }); return { ...a, part: part!.name, parts: { ...a.parts, [part!.name]: { ...a.parts?.[part!.name] } } } }
  const states = part ? [] : (said.states ?? []).filter(s => s !== 'disabled' || doc.controls.some(c => !c.part && c.prop === 'disabled'))
  const outline = looks?.words!.includes('outline') ? { ['.' + looks.prop]: 'outline' } : {}
  return <>
    <section className="sec"><LiveMain low={compact} busy={live.writing} repo={repo} address={address} ask={asked()} dark={dark} title={name + ', live'} width={info.width} onSaid={next => setSaid(was => JSON.stringify(was) === JSON.stringify(next) ? was : { ...next })} />
      {doc.controls.length + (doc.words !== undefined ? 1 : 0) > 0 && <div className="props">
        {doc.words !== undefined && <ControlField control={{ prop: 'children', label: 'children', kind: 'text' }} value={words} set={v => setWords(String(v))} />}
        {doc.controls.map(c => <ControlField key={keyOf(c)} control={c} value={values[keyOf(c)]} set={v => setValues(was => ({ ...was, [keyOf(c)]: v }))} />)}</div>}
      {!compact && doc.usage.length > 0 && <div className="code" style={doc.controls.length || doc.words !== undefined ? undefined : { marginTop: 'var(--space-6)' }}><pre tabIndex={0} aria-label={'Code for ' + name}><Highlighted text={code} lang="tsx" /></pre><Copy text={code} /></div>}</section>
    <LiveBoard repo={repo} busy={live.writing} stamp={stampOf(live)} address={live.tiles} dark={dark} onSaid={useCallback((all: Record<string, Said>) => setHeights(was => { const next = Object.fromEntries(Object.entries(all).filter(([k, s]) => k.startsWith('size ') && s.drawn).map(([k, s]) => [k, Math.round(s.drawn!.height)])); return JSON.stringify(was) === JSON.stringify(next) ? was : next }), [])}>
      {looks && <section className="sec"><div className="sh"><h2>{looks.prop === 'variant' || !own.some(c => c.prop === 'variant') ? 'Variants' : word(looks.prop)}</h2><small>{ordered.length}</small></div><div className="lgrid" style={{ '--n': ordered.length === 4 ? 4 : ordered.length === 2 ? 2 : 3 } as CSSProperties}>
        {ordered.map(w => <Fragment key={w}>{Cell({ label: w, note: counts(w).note, tile: 'look ' + w, ask: asked({ ...plain, ['.' + looks.prop]: w }, text(word(w))) })}</Fragment>)}</div></section>}
      {sizes && <section className="sec"><div className="sh"><h2>Sizes</h2><small>{sizes.words!.length}</small></div><div className="lgrid" style={{ '--n': Math.min(4, Math.max(2, sizes.words!.length)) } as CSSProperties}>
        {sizes.words!.map(w => <Fragment key={w}>{Cell({ label: w, note: heights['size ' + w] ? heights['size ' + w] + ' px' : '', tile: 'size ' + w, ask: asked({ ...plain, '.size': w }, text(name)) })}</Fragment>)}</div></section>}
      {states.length > 0 && <section className="sec"><div className="sh"><h2>States</h2><small>{states.length}</small></div><div className="lgrid" style={{ '--n': Math.max(2, states.length) } as CSSProperties}>
        {states.map(s => { const a = asked({ ...plain, ...(s === 'disabled' ? { '.disabled': true } : s === 'invalid' ? outline : {}) }, text(name)); return <Fragment key={s}>{Cell({ label: word(s), tile: 'state ' + s, ask: s === 'hover' || s === 'focus' ? { ...a, force: s } : s === 'invalid' ? { ...a, props: { ...a.props, 'aria-invalid': true } } : a })}</Fragment> })}</div></section>}
      {part && partLook && <section className="sec"><div className="sh"><h2>{part.label} variants</h2><small>{partLook.words!.length}</small></div><div className="lgrid" style={{ '--n': 2 } as CSSProperties}>
        {partLook.words!.map(w => <Fragment key={w}>{Cell({ label: w, note: part.places ? part.places[w] ? plural(part.places[w], 'place') : 'not used' : '', tile: 'part ' + w, size: 'md', ask: onPart({ [partLook.prop]: w }) })}</Fragment>)}</div></section>}
      {part && partStates.length > 0 && <section className="sec"><div className="sh"><h2>{part.label} states</h2><small>{partStates.length}</small></div><div className="lgrid" style={{ '--n': 2 } as CSSProperties}>
        {partStates.map(s => <Fragment key={s}>{Cell({ label: s, tile: 'partly ' + s, size: 'md', ask: s === 'Disabled' ? onPart({ disabled: true }) : { ...onPart({}), force: 'focus' } })}</Fragment>)}</div></section>}
      {!!info.more?.length && <section className="sec"><div className="sh"><h2>More parts</h2><small>shown with examples</small></div><div className="lgrid" style={{ '--n': 2 } as CSSProperties}>
        {info.more.map((title, i) => <Fragment key={title}>{Cell({ label: title, tile: 'more ' + i, size: 'md', ask: { name: id + '~' + i, v: info.v } })}</Fragment>)}</div></section>}
    </LiveBoard>
    {compact && doc.usage.length > 0 && <Fold title="Code to copy"><div className="code"><pre tabIndex={0} aria-label={'Code for ' + name}><Highlighted text={code} lang="tsx" /></pre><Copy text={code} /></div></Fold>}
  </>
}

// ---------- Guidelines
const plain = (body: string) => body.replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim()
export function Guidelines(p: AreaProps) {
  const { workspace, route } = p
  const { system } = workspace
  const [q, setQ] = useState('')
  const pending = pendingOf(workspace)
  const all = Object.entries(system.guidelines)
  const rows = useMemo(() => all.filter(([id, item]) => matches(q, id, item.name, item.body)).map(([id, item]) => ({ key: id, cells: [
    <span className="k" key="k">{item.name}{pending.guidelines.has(id) && <span className="d-status" style={{ marginLeft: 8 }}>Pending</span>}</span>,
    <span className="m" key="m">{plain(item.body)}</span>] })), [all, q, pending.guidelines])
  return <Frame p={p}>{p.bar}
    <PageHeadShim title="Guidelines" line={[plural(all.length, 'guideline'), pendingLine(pending.list.length)].filter(Boolean).join(' · ')}
      tools={all.length ? <Toolbar placeholder="Search guidelines" q={q} setQ={setQ} more={<More onExport={p.onExport} />} onAdd={() => p.ui.setEditing('guideline:new')} add="Add guideline" /> : undefined} />
    <div className="body"><div className="glist2"><Table cols={p.compact ? 'minmax(0,1fr)' : '200px minmax(0,1fr)'} labels={[]} head={p.compact ? undefined : ['Guideline', '']} empty={q ? <Empty icon="magnifying-glass" text={'No guidelines match “' + q + '”.'} action="Clear" onAction={() => setQ('')} /> : <Empty icon="book-open" text="No guidelines yet." action="Add guideline" onAction={() => p.ui.setEditing('guideline:new')} />}
      groups={rows.length ? [{ name: '', rows }] : []} selected="" onSelect={id => go({ ...route, view: id, entry: undefined })} /></div></div></Frame>
}

export function GuidelinePage(p: AreaProps & { id: string }) {
  const { workspace, id } = p
  const item = workspace.system.guidelines[id]
  const pending = pendingOf(workspace)
  const up = { text: 'Guidelines', to: href({ ...p.route, view: undefined, entry: undefined }) }
  if (!item) return <Frame p={p}>{p.bar}<PageHeadShim title="Not found" line="This guideline is not in the system." up={up} /><div className="body" /></Frame>
  return <Frame p={p}>{p.bar}
    <PageHeadShim title={item.name} up={up} line={pending.guidelines.has(id) ? 'Pending change' : undefined}
      acts={<button className="d-btn" onClick={() => p.ui.setEditing('guideline:' + id)}><Icon name="pencil-simple" size={14} />Edit</button>} />
    <div className="body"><div className="prose"><Markdown>{item.body}</Markdown></div></div></Frame>
}
