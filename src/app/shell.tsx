// The app frame, drawn with the design's own markup and classes (tools/screens.py: sidebar, rail, appshell, conv, composer, shell;
// tools/components.py: abar, area_menu, fbar, phead, toolbar). Class names stay the design's so hub/screens.css and
// hub/components.css apply unchanged.
import { api, isPublic } from '../api.ts'
import { openMac } from '../demo/mac.ts'
import { keys, terminal } from '../../shared/platform.ts'
import { Children, Fragment, createContext, isValidElement, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { clashingFolders, initialOf, projectMarks, type Project, type ProviderState } from '../../shared/workspace.ts'
import { AgentMark, Icon, Logo, Wordmark, type AgentName } from './icons.tsx'
import { go, href, type Area, areas, viewsOf } from './route.ts'

// The name is Declar's own and leads everywhere (D063): asked in the first run, kept on this computer. The avatar is a rounded
// square with the name's initial until a photo is added (here, or GitHub's once connected); with no name yet, a user icon.
export type Account = { name: string; photo?: string } | undefined
// The photo covers the initial only once it has loaded, so the avatar is never a blank circle while it comes (visual QA 20 Dec)
export function Photo({ account }: { account: Account }) {
  const [loaded, setLoaded] = useState<string>()
  if (!account) return null
  const base = account.name ? <>{initialOf(account.name)}</> : <Icon name="user" size={16} />
  if (!account.photo) return base
  return <>{loaded !== account.photo && base}<img src={account.photo} alt="" referrerPolicy="no-referrer" onLoad={() => setLoaded(account.photo)}
    style={loaded === account.photo ? undefined : { position: 'absolute', opacity: 0, width: 1, height: 1 }} /></>
}

/** The project's square: its picked color (sc-project-color), else its system's own, else gray */
export const squareOf = (project?: Project) => project?.mark ? projectMarks[project.mark] : project?.colors[0] || 'var(--ink-4)'

/** Where a project's row, card and Open lead: in the browser demo the example's screens, where its two examples show (D150) */
export const projectArea: Area = isPublic ? 'preview' : 'overview'
export const cx = (...names: (string | false | undefined | null)[]) => names.filter(Boolean).join(' ')

// ---------- Outside a project (D027, Surf): the open sidebar
/** The sidebar row's name as a field (sc-sidebar-rename): the name selected; Enter or leaving saves, Esc cancels */
function SideRename({ project, done }: { project: Project; done: (name?: string) => void }) {
  const ended = useRef(false)
  const end = (name?: string) => { if (ended.current) return; ended.current = true; done(name === undefined || !name.trim() || name.trim() === project.title ? undefined : name.trim()) }
  return <input className="pjt" defaultValue={project.title} aria-label={'Name of ' + project.title} maxLength={120} spellCheck={false} autoFocus
    onFocus={event => event.currentTarget.select()} onBlur={event => end(event.currentTarget.value)}
    onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); end(event.currentTarget.value) } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); end() } }} />
}
export function Sidebar({ on, projects, current, account, accountOpen, onAccount, onAddName, onSearch, onContext, context, renaming, onRenamed, onTheme }: {
  on: 'home' | 'projects' | 'library' | 'search' | ''; projects: Project[]; current?: string; account: Account
  accountOpen: boolean; onAccount: () => void; onAddName: () => void; onSearch: () => void
  /** The project menu for a row (sc-project-context): right-click or ctrl-click at the pointer, the context-menu key or Shift+F10 under the row */
  onContext?: (project: Project, at: { x: number; y: number }, row: HTMLElement) => void; context?: string
  /** The row being renamed: it becomes the field in place, its size unchanged; Enter saves, Esc cancels (sc-sidebar-rename) */
  renaming?: string; onRenamed?: (project: Project, name?: string) => void
  /** The demo on a phone, which has no Settings: light and dark at the sidebar's foot (D150) */
  onTheme?: () => void
}) {
  const nv = (key: string, icon: string, text: string, to?: string, action?: () => void) =>
    <a className={cx('nv', on === key && 'on')} href={to} onClick={action ? e => { e.preventDefault(); action() } : undefined}><Icon name={icon} />{text}</a>
  const folders = clashingFolders(projects)
  const rowMenu = useRowMenu<Project>((project, at, row) => onContext?.(project, at, row))
  return <nav className="d-side" aria-label="Declar">
    {/* Design b-beta-label (19 Dec): the system's .d-tag "Beta" 10 px after the wordmark, plain text, no tip (15:58).
        It sits beside the Home link, not inside it. Remove it when Declar leaves beta. */}
    <div className="brand-row"><a className="brand" href={href({ page: 'home' })} aria-label="Declar, Home"><span className="mark"><Logo size={14} /></span><Wordmark /></a>
      <span className="d-tag">Beta</span></div>
    {nv('search', 'magnifying-glass', 'Search', '#', onSearch)}
    {nv('home', 'house', 'Home', href({ page: 'home' }))}
    {nv('projects', 'squares-four', 'Projects', href({ page: 'projects' }))}
    {/* D127 (21 Dec): Library is the last item of the top group; only the account stays at the bottom */}
    {nv('library', 'books', 'Library', href({ page: 'library' }))}
    {!!projects.length && <span className="lbl">Projects</span>}
    {/* A long list scrolls between the fixed top and the account, so nothing below it moves (11:11, a window shorter than the list) */}
    <div className="pjs">{projects.map(project => project.id === renaming ? <div key={project.id} className="pj is-ren">
      <i className="dot" style={{ background: squareOf(project) }} /><SideRename project={project} done={name => onRenamed?.(project, name)} />
      {project.pending > 0 && <span className="badge" title={project.pending + ' pending'}>{project.pending}</span>}</div>
      : <a key={project.id} className={cx('pj', project.id === current && 'on', project.id === context && 'is-ctx')} href={href({ page: 'project', id: project.id, area: projectArea })}
      aria-haspopup={onContext ? 'menu' : undefined} aria-expanded={onContext ? project.id === context : undefined}
      {...(onContext ? rowMenu(project) : {})}
      onClick={onContext && (event => { if (event.ctrlKey && !event.metaKey) { event.preventDefault(); onContext(project, { x: event.clientX, y: event.clientY }, event.currentTarget) } })}
      onKeyDown={onContext && (event => { if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) { event.preventDefault(); const r = event.currentTarget.getBoundingClientRect(); onContext(project, { x: r.left, y: r.bottom + 6 }, event.currentTarget) } })}>
      <i className="dot" style={{ background: squareOf(project) }} /><span className="pjt">{project.title}{folders.has(project.id) && <span className="pjf">{' · ' + folders.get(project.id)}</span>}</span>
      {/* D095: the count of changes waiting, in the rail badge's pill */}
      {project.pending > 0 && <span className="badge" role="status" aria-label={project.pending + (project.pending === 1 ? ' pending change' : ' pending changes')} title={project.pending + ' pending'}>{project.pending}</span>}</a>)}</div>
    <span className="sp" style={{ flex: 1 }} />
    {/* The name; with none, the GitHub login; with neither, Add your name, which opens Profile (build-questions, 12 Dec 23:15) */}
    {isPublic ? <>{onTheme && <button className="nv mode" onClick={onTheme}><Icon name="moon" /><Icon name="sun" />Light or dark</button>}
      {/* The demo has no account to open, so the person is a picture, not a button (D150) */}
      <div className="acct still"><span className="d-av" aria-hidden="true"><Photo account={account} /></span>{account?.name}</div></> : account && !account.name ? <button className="acct" onClick={onAddName}><span className="d-av"><Photo account={account} /></span>Add your name</button>
      : <button className={cx('acct', accountOpen && 'is-open')} onClick={onAccount} aria-expanded={accountOpen} aria-label="Account"><span className="d-av"><Photo account={account} /></span>{account?.name}</button>}
  </nav>
}

// ---------- Inside a project (D027): the sidebar folds to icons
export function Rail({ on, account, onSearch, onAccount, onConversation, news }: {
  on: 'home' | 'projects' | 'library' | 'search' | ''; account: Account; onSearch: () => void; onAccount: () => void; onConversation: () => void; news: boolean
}) {
  const ri = (key: string, icon: string, title: string, to?: string, action?: () => void) =>
    <a className={cx('d-ri', on === key && 'on')} title={title} aria-label={title} href={to || '#'} onClick={action ? e => { e.preventDefault(); action() } : undefined}><Icon name={icon} /></a>
  return <nav className="d-rail" aria-label="Declar">
    <a className="mark" href={href({ page: 'home' })} title="Home" aria-label="Declar, Home"><Logo size={14} /></a>
    <button className="d-ri conv" title={'Conversation (' + keys('J') + ')'} aria-label="Conversation" onClick={onConversation}><Icon name="chat-teardrop-text" />{news && <i className="cdot" />}</button>
    {ri('search', 'magnifying-glass', 'Search (' + keys('K') + ')', undefined, onSearch)}
    {ri('home', 'house', 'Home', href({ page: 'home' }))}
    {ri('projects', 'squares-four', 'Projects', href({ page: 'projects' }))}
    {ri('library', 'books', 'Library', href({ page: 'library' }))}
    <span className="sp" />
    {isPublic ? <span className="d-av" role="img" aria-label={account?.name}><Photo account={account} /></span> : <button className="d-av" onClick={onAccount} aria-label="Account"><Photo account={account} /></button>}
  </nav>
}

export function AppShell({ side, top, children, over }: { side: ReactNode; top?: ReactNode; children: ReactNode; over?: ReactNode }) {
  return <div className="app">{side}<main className="apage"><div className="d-top">{top}</div>{children}</main>{over}</div>
}

export function ProjectShell({ rail, left, children, over }: { rail: ReactNode; left: ReactNode; children: ReactNode; over?: ReactNode }) {
  return <div className="shell">{rail}<div className="left">{left}</div><main className="page">{children}</main>{over}</div>
}

// ---------- The bar inside a project: the area at top left, the area's views centered, Publish at right
export function AreaBar({ id, area, view, open, onArea, right }: { id: string; area: Area; view?: string; open: boolean; onArea: () => void; right: ReactNode }) {
  const views = viewsOf(area)
  return <div className="d-pbar">
    <button className={cx('d-sub', open && 'is-open')} onClick={onArea} aria-expanded={open}>{areas[area].title}<Icon name="caret-down" size={14} /></button>
    {views && <span className="d-ptabs">{views.map(v => <a key={v.id} className={v.id === (view || views[0].id) ? 'on' : ''} href={href({ page: 'project', id, area, view: v.id })}>{v.title}</a>)}</span>}
    <span className="sp" />{right}
  </div>
}

// An app has one page for its captured screens, Screens: Preview leaves its menu and stays for a system with no app
// (sc-area-menu-app, card 20 Dec 07:50Z)
/** The page menu (sc-page-menu-calm, cards 20 Dec, after round 4: the menu with every area and its count was overwhelming;
 *  then "why they get separated": no fold). Grouped as Linear's menus and Storybook's sidebar: the project's pages, Foundations,
 *  Library. One count only, the changes waiting for review. Foundations is one flat list in a fixed order; an area with no
 *  tokens opens on its empty state. */
/* sc-page-menu-calm and sc-page-menu-noapp: an app's project lists Screens, a project with no app lists Preview in that place */
export function AreaMenu({ id, on, counts, close, app }: { id: string; on: Area; counts: Partial<Record<Area, number>>; close: () => void; app?: boolean }) {
  const foundations: Area[] = ['color', 'typography', 'spacing', 'radius', 'elevation', 'motion', 'layout', 'z-index', 'opacity', ...(counts.other ? ['other' as Area] : [])]
  const row = (area: Area, right?: ReactNode) => <a key={area} className={cx('it', area === on && 'on')} href={href({ page: 'project', id, area })} onClick={close}>
    <span>{areas[area].title}</span><span className="sp" />{right}{area === on ? <Icon name="check" size={14} /> : <span style={{ width: 14 }} />}</a>
  return <Popover className="d-menu" style={{ width: 220 }} close={close}>
    {row('overview')}{row('changes', counts.changes ? <small className="badge">{counts.changes}</small> : undefined)}{row(app ? 'screens' : 'preview')}
    <div className="sep" /><div className="hd">Foundations</div>
    {foundations.map(area => row(area))}
    <div className="sep" /><div className="hd">Library</div>
    {row('components')}{row('guidelines')}
  </Popover>
}

// Floating at the bottom of the page (Surf): this view's filter, and the system's check status at the right.
// The group filter scrolls sideways when its groups don't fit; a fade marks the edge that is cut (D055), the thumb is the overlay scrollbar (D040)
/** Which edges of a sideways-scrolling row are cut ('l', 'r', both or none), for the fade at a cut edge (D055) */
export function useEdgeCut<T extends HTMLElement>(count: number) {
  const ref = useRef<T>(null)
  const [cut, setCut] = useState('')
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const look = () => setCut((el.scrollLeft > 1 ? 'l' : '') + (el.scrollLeft + el.clientWidth < el.scrollWidth - 1 ? 'r' : ''))
    look()
    el.addEventListener('scroll', look, { passive: true })
    const watch = new ResizeObserver(look); watch.observe(el)
    return () => { el.removeEventListener('scroll', look); watch.disconnect() }
  }, [count])
  return [ref, cut || undefined] as const
}
// The bar never scrolls on a wide window (Components › Controls, build questions 15 Dec 23:05): All and the first six groups, then
// "+N" with a caret, which opens the rest 6 px above, right edges aligned, with Find a group; a group picked there takes the
// sixth place in the bar
const SHOWN = 7
function Seg({ seg, on, onSeg }: { seg: string[]; on?: string; onSeg?: (value: string) => void }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState('')
  const close = useCallback(() => { setOpen(false); setQ('') }, [])
  // On a phone the bar shares its row with the findings pill: three tabs, then +N (visual QA 20 Dec: the fifth tab was cut to "Publis…")
  // Between a phone and a tablet (an open foldable) four, so the bar never lies on the pill (test round 9, Yuki)
  const narrow = useNarrow(), max = useCompact() && seg.length > 4 ? 3 : narrow && seg.length > 5 ? 4 : SHOWN
  const shown = seg.length <= max ? seg : on && seg.indexOf(on) >= max ? [...seg.slice(0, max - 1), on] : seg.slice(0, max)
  const rest = seg.filter(s => !shown.includes(s)), found = rest.filter(s => s.toLowerCase().includes(q.trim().toLowerCase()))
  const [ref, cut] = useEdgeCut<HTMLSpanElement>(seg.length)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (event: PointerEvent) => { const target = event.target as Element; if (!menu.current?.contains(target) && !target.closest?.('.seg .more')) close() }
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    document.addEventListener('pointerdown', down); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key) }
  }, [open, close])
  // The picked group stays in view
  useEffect(() => { ref.current?.querySelector<HTMLElement>('button.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [on])
  return <span className="segw"><span className="seg" ref={ref} data-cut={cut}>{shown.map(s => <button key={s} className={s === on ? 'on' : ''} onClick={() => onSeg?.(s)}>{s}</button>)}
    {!!rest.length && <button className={cx('more', open && 'on')} aria-expanded={open} onClick={() => open ? close() : setOpen(true)}>+{rest.length}<Icon name="caret-down" size={12} /></button>}</span>
    {/* Placed by CSS on the bar (the figure's .segm), so it stays 6 px above as Find narrows the list */}
    {open && <div className="d-menu segm" ref={menu}>
      <label className="d-find"><Icon name="magnifying-glass" size={14} /><input autoFocus value={q} onChange={event => setQ(event.target.value)} placeholder="Find a group" aria-label="Find a group" /></label>
      <div className="lst">{found.map(s => <button className="it" key={s} onClick={() => { onSeg?.(s); close() }}><span>{s}</span></button>)}</div>
    </div>}
  </span>
}
/** The findings count opens Check (build questions 16 Dec 17:05): the project page provides where it goes */
export const OpenCheck = createContext<((area?: string) => void) | undefined>(undefined)
// "5 findings" keeps its number when a phone's bar drops the word (D120: the bar holds the change, the filter and the count)
const counted = (text: string) => { const m = /^(\d+)(\s.*)$/.exec(text); return m ? <span>{m[1]}<span className="ckw">{m[2]}</span></span> : text }
/** Why an action of a change page failed: under the actions, not below a long change, and brought into view when the page is scrolled */
export function ActionError({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (text) ref.current?.scrollIntoView({ block: 'center' }) }, [text])
  return text ? <p className="d-err" role="alert" ref={ref} style={{ marginBottom: 16 }}>{text}</p> : null
}
export function FloatBar({ seg, on, onSeg, checks, change }: { seg?: string[]; on?: string; onSeg?: (value: string) => void; checks?: string; change?: { title: string; onReview: () => void } }) {
  const ok = checks === 'No findings'
  const open = useContext(OpenCheck)
  return <div className="fb">
    {change && <button className="ck fchg" onClick={change.onReview}><Icon name="chat-teardrop-text" size={14} /><span className="t">{change.title}</span><span className="dim">· ready</span><b>Review</b></button>}
    {seg && <Seg seg={seg} on={on} onSeg={onSeg} />}
    <span className="fr">{checks && (open ? <button type="button" className="ck" aria-label={checks} onClick={() => open()}><Icon name={ok ? 'check-circle' : 'warning'} size={14} />{counted(checks)}</button>
      : <span className="ck"><Icon name={ok ? 'check-circle' : 'warning'} size={14} />{counted(checks)}</span>)}</span>
  </div>
}

// A large title in the centered page column, a short factual line, the page's own actions, then the toolbar.
/** An area of a draft, before Apply (sc-references-draft-color): every area's head gets the way back to the draft and the draft's status line */
export const DraftHead = createContext<{ up: { text: string; to: string }; line: ReactNode } | null>(null)
/** keep: the head's one act stays on a phone too (sc-phone-library-color: the Light / Dark picker) */
/** The Overview title renames in place (sc-project-title-rename, -renamed; the @atlaskit/inline-edit read view as the Projects
 *  cards): the name sits in a padded box with a transparent ring, so editing only fills it and rings it; nothing moves. Enter or a
 *  click outside saves (the same write as Project settings › Name), Esc cancels, an empty name puts the old one back. */
function InlineTitle({ name, rename }: { name: string; rename: (name: string) => unknown }) {
  const [editing, setEditing] = useState(false)
  const box = useRef<HTMLSpanElement>(null), active = useRef(false)
  useLayoutEffect(() => {
    const el = box.current
    active.current = editing
    if (!editing || !el) return
    el.focus()
    const range = document.createRange(); range.selectNodeContents(el)
    const selection = getSelection(); selection?.removeAllRanges(); selection?.addRange(range)
  }, [editing])
  const end = (save: boolean) => {
    const el = box.current
    if (!active.current || !el) return
    active.current = false
    const next = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
    setEditing(false)
    el.textContent = name
    if (save && next && next !== name) { el.textContent = next; void rename(next) }
  }
  return <span ref={box} data-ie="" className={cx(editing && 'is-edit')} contentEditable={editing ? 'plaintext-only' : false} suppressContentEditableWarning spellCheck={false}
    role={editing ? 'textbox' : 'button'} aria-label={editing ? 'Project name' : 'Rename ' + name} tabIndex={0}
    onClick={() => { if (!editing) setEditing(true) }} onBlur={() => end(true)}
    onKeyDown={event => {
      if (!editing) { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setEditing(true) } return }
      if (event.key === 'Enter') { event.preventDefault(); end(true) } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); end(false) }
    }}>{name}</span>
}

export function PageHead({ title, line, note, acts, up, tools, keep, rename }: { title: string; line?: ReactNode; /** A second line, dim (D126 C1) */ note?: ReactNode; acts?: ReactNode; up?: { text: string; to: string }; tools?: ReactNode; keep?: boolean; rename?: (name: string) => unknown }) {
  const draft = useContext(DraftHead)
  // On phones the head has no actions, as every phone frame draws it (an empty .acts); a change's are in its bar
  const compact = useCompact()
  // As drawn: the area's name, no search or filters, values only
  if (draft) { up = draft.up; line = draft.line; title = title.replace(/ tokens$/, ''); tools = undefined }
  return <>
    <div className="d-ph">{up && <a className="up" href={up.to}><Icon name="arrow-right" size={12} style={{ transform: 'scaleX(-1)' }} />{up.text}</a>}
      <div className="row"><h1>{rename && !draft ? <InlineTitle key={title} name={title} rename={rename} /> : title}</h1><div className={keep ? 'acts md' : 'acts'}>{compact && !keep ? null : acts}</div></div>
      {line && <p>{line}</p>}{note && <p className="dim">{note}</p>}</div>
    {tools}
  </>
}

// ---------- The conversation window: the project's name heads it (Surf); the caret opens the project menu
export function Conversation({ name, color, menuOpen, onMenu, historyOpen, onHistory, onNew, children }: {
  name: string; color: string; menuOpen: boolean; onMenu: () => void; historyOpen: boolean; onHistory: () => void; onNew: () => void; children: ReactNode
}) {
  // The thread scrolls in its window (12 Dec 23:57: it couldn't). It follows the newest text while you're at the
  // bottom, and keeps your place once you scroll up to read; scrolling back down picks the newest text up again.
  const box = useRef<HTMLDivElement>(null)
  const stuck = useRef(true)
  const onScroll = () => { const el = box.current; if (el) stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 }
  // Sending, or opening another conversation, goes to the newest message
  const asks = useRef(-1)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const n = el.querySelectorAll('.d-you').length
    if (n !== asks.current) { asks.current = n; stuck.current = true }
    if (stuck.current) el.scrollTop = el.scrollHeight
  })
  return <div className="d-win">
    <div className="d-wh">
      <button className={cx('pjn', menuOpen && 'is-open')} onClick={onMenu} aria-expanded={menuOpen}>
        <span className="pjdot" style={{ background: color, width: 12, height: 12, borderRadius: 'var(--radius-4)' }} />{name}<Icon name="caret-down" size={14} /></button>
      <span className="sp" />
      <button className={cx('d-ib', historyOpen && 'is-on')} title="Conversations" aria-label="Conversations" onClick={onHistory}><Icon name="clock-counter-clockwise" /></button>
      <button className="d-ib" title={'New conversation (' + keys('N') + ')'} aria-label="New conversation" onClick={onNew}><Icon name="plus" /></button>
    </div>
    <div className="d-thread" ref={box} onScroll={onScroll} tabIndex={0} role="log" aria-label="Conversation">{children}</div>
  </div>
}

export const Mark = () => <span className="d-mk"><Logo size={9} /></span>

export function Engine({ name, off, onClick, open }: { name: AgentName; off?: boolean; onClick?: () => void; open?: boolean }) {
  return <button className={cx('d-engine', off && 'off')} onClick={onClick} type="button" aria-haspopup="menu" aria-expanded={open}><AgentMark name={name} size={14} />{name}<Icon name="caret-down" size={12} /></button>
}

// The agent picker in every composer (Home, a project, the first run): the button, and its menu of agents with their marks,
// 200 wide, rising from the pressed pill with right edges aligned (sc-agent-menu). A row that can't run says so in one word.
export function EnginePicker<T extends string>({ value, options, onPick, connections, openKey, always, onClose }: {
  value: T; options: { id: T; name: AgentName }[]; onPick: (id: T) => void; connections?: Partial<Record<string, ProviderState>>
  openKey?: number  // each new value opens the menu (D068: the first message sent without a picked agent asks for one here)
  always?: boolean  // the current one counts as a pick too
  onClose?: () => void  // the menu closed without a pick
}) {
  const [open, setOpen] = useState(false)
  useEffect(() => { if (openKey) setOpen(true) }, [openKey])
  const close = useCallback(() => { setOpen(false); onClose?.() }, [onClose])
  const current = options.find(o => o.id === value) ?? options[0]
  const state = (id: string) => connections?.[id]
  const off = !!state(value) && state(value)!.state !== 'ready'
  return <span className="d-epick">
    <Engine name={current.name} off={off} open={open} onClick={() => setOpen(!open)} />
    {open && <Popover className="d-menu d-emenu" close={close}>
      {options.map(o => {
        const s = state(o.id)
        return <button key={o.id} role="menuitemradio" aria-checked={o.id === value} className={cx('it', o.id === value && 'on')} onClick={() => { if (o.id !== value || always) onPick(o.id); close() }}>
          <AgentMark name={o.name} size={16} /><span>{o.name}</span><span className="sp" />
          {o.id === value ? <Icon name="check" size={14} /> : s && s.state !== 'ready' ? <small>{s.state === 'unavailable' ? 'Install' : 'Sign in'}</small> : null}</button>
      })}
    </Popover>}
  </span>
}

// ---------- A select in Declar's own menu (the native one draws the OS's list): the field shows the value, the menu lists the
// options with a check on the current one, and an optional last row adds a new option (New group…). Arrow keys step through.
export function Select<T extends string>({ value, options, onChange, label, extra }: {
  value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; label: string; extra?: { label: string; onPick: () => void }
}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const current = options.find(o => o.value === value)
  const step = (by: number) => { const i = options.findIndex(o => o.value === value); const next = options[Math.max(0, Math.min(options.length - 1, i + by))]; if (next) onChange(next.value) }
  return <div className="d-select">
    <button type="button" className="in" aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}
      onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); step(event.key === 'ArrowDown' ? 1 : -1) } }}>
      <span className="v">{current?.label ?? ''}</span><Icon name="caret-down" size={12} /></button>
    {open && <Popover className="d-menu d-smenu" close={close}>
      {options.map(o => <button type="button" key={o.value} className={cx('it', o.value === value && 'on')} role="option" aria-selected={o.value === value} onClick={() => { close(); onChange(o.value) }}>
        <span>{o.label}</span><span className="sp" />{o.value === value ? <Icon name="check" size={14} /> : <span style={{ width: 14 }} />}</button>)}
      {extra && <div className="new"><div className="sep" /><button type="button" className="it" onClick={() => { close(); extra.onPick() }}><Icon name="plus" size={14} /><span>{extra.label}</span></button></div>}
    </Popover>}
  </div>
}

// ---------- Popovers and dialogs
// ---------- Exits (D081, the design's "D081 build" answer): a closing menu, popover or dialog changes state at once. In the same
// moment it is marked closed, inert and hidden from assistive tech, and focus goes back to what opened it; then its picture fades
// for --dur-fast and is removed. Callers keep unmounting as they always did: the closing node leaves a stand-in that fades.
// Under reduced motion the exit is instant.
const calmExit = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : undefined
export function useExit(node: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : undefined
    return () => {
      const el = node.current
      if (!el?.parentNode) return
      const focused = document.activeElement
      if (opener?.isConnected && !el.contains(opener) && (!focused || focused === document.body || el.contains(focused))) opener.focus({ preventScroll: true })
      if (calmExit?.matches) return
      const ghost = el.cloneNode(true) as HTMLElement
      for (const withId of [ghost, ...ghost.querySelectorAll('[id]')]) withId.removeAttribute('id')
      ghost.dataset.state = 'closed'; ghost.inert = true; ghost.setAttribute('aria-hidden', 'true')
      el.parentNode.insertBefore(ghost, el.nextSibling)
      const done = () => ghost.remove()
      ghost.addEventListener('animationend', event => { if (event.target === ghost) done() })
      setTimeout(done, 200)
    }
  }, [node])
}

// The control a menu opens from: the last one pressed, unless the menu names its anchor
let lastTrigger: HTMLElement | null = null, lastAt = 0
if (typeof document !== 'undefined') {
  const note = (event: Event) => { const target = (event.target as Element | null)?.closest?.('button, a, [role="button"], [aria-expanded]'); if (target instanceof HTMLElement && !target.closest('[role="menu"]')) { lastTrigger = target; lastAt = performance.now() } }
  document.addEventListener('pointerdown', note, true)
  document.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') note(event) }, true)
}

/** A menu at its trigger, or at a point (a right-click opens it at the pointer: sc-project-context) */
/** Right-click on a row or card opens the same menu its … opens, at the pointer (build questions 16 Dec 21:50, Components ›
 *  Overlays "Right-click on a row"); on touch a long-press does. One hook for every row: `bind(key)` goes on the row, and `open`
 *  is the row's own menu state, called with the key and the point. Page-level … buttons don't use it. */
export function useRowMenu<K>(open: (key: K, at: { x: number; y: number }, row: HTMLElement) => void) {
  const press = useRef<{ timer: number; x: number; y: number } | undefined>(undefined)
  const clear = () => { if (press.current) { clearTimeout(press.current.timer); press.current = undefined } }
  return (key: K) => ({
    onContextMenu: (event: React.MouseEvent) => {
      // A field inside the row keeps the browser's own menu (copy, paste)
      if ((event.target as Element).closest?.('input, textarea, [contenteditable="true"]')) return
      event.preventDefault(); event.stopPropagation(); clear(); open(key, { x: event.clientX, y: event.clientY }, event.currentTarget as HTMLElement)
    },
    onPointerDown: (event: React.PointerEvent) => {
      if (event.pointerType !== 'touch') return
      clear()
      const { clientX: x, clientY: y } = event, row = event.currentTarget as HTMLElement
      press.current = { x, y, timer: window.setTimeout(() => { press.current = undefined; open(key, { x, y }, row) }, 500) }
    },
    onPointerMove: (event: React.PointerEvent) => { if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 8) clear() },
    onPointerUp: clear, onPointerCancel: clear
  })
}

const SHEET_QUERY = '(max-width: 599px)'
export function Popover({ className, style, close, children, anchor, at, align }: { className: string; style?: React.CSSProperties; close: () => void; children: ReactNode; anchor?: HTMLElement | null; at?: { x: number; y: number }
  /** Which edge of the trigger it lines up with when the frame says so (D101: the +N list, right edges aligned); otherwise the nearer one */ align?: 'start' | 'end' }) {
  const box = useRef<HTMLDivElement>(null)
  // D120 (Decided overnight, 20 Dec): on a phone every menu is a bottom sheet over a scrim, in thumb reach, its rows 48 px
  // (Apple HIG and Material: action lists on compact screens are sheets). Tapping the scrim closes it without reaching the page.
  // A menu opened inside a dialog stays at its field, as wide as it (QA 17 Dec 11:33, the Group menu, never the window):
  // a sheet over a dialog would stack a second modal on the first
  const [sheet] = useState(() => typeof matchMedia === 'function' && matchMedia(SHEET_QUERY).matches
    && ![document.activeElement, lastTrigger].some(el => el instanceof Element && el.closest('.d-dialog')))
  // A menu opened from a dialog floats over it, outside its scrolling middle (build questions 16 Dec 19:30): it moves beside the
  // dialog's scrim, so the dialog never clips or stretches it. The trigger is found before it moves.
  const [host, setHost] = useState<HTMLElement | null>(null)
  const opener = useRef<HTMLElement | null>(null), prefersAbove = useRef(false)
  useLayoutEffect(() => {
    const menu = box.current, scrim = menu?.closest('.scrim')
    if (sheet && !host) { const root = menu?.closest('.phone') ?? document.querySelector('.phone') ?? document.body; if (root instanceof HTMLElement) setHost(root); return }
    if (host || !menu || !scrim?.parentElement) return
    opener.current = menu.parentElement?.querySelector<HTMLElement>('[aria-expanded="true"]') ?? null
    setHost(scrim.parentElement)
  }, [host])
  useEffect(() => {
    const down = (event: PointerEvent) => { if (box.current && !box.current.contains(event.target as Node) && !(event.target as Element).closest?.('[aria-expanded="true"], .msheet-scrim')) close() }
    // Arrow keys, Home and End move through the menu's items, wrapping, as a menu does (test round 7, Priya: Up stopped at the
    // current item, so Overview was out of reach by keyboard)
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') return close()
      const menu = box.current, at = document.activeElement
      if (!menu || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || event.defaultPrevented) return
      const inside = !!at && menu.contains(at), typing = at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement
      if ((!inside && !(at instanceof HTMLElement && at.getAttribute('aria-expanded') === 'true')) || (typing && (event.key === 'Home' || event.key === 'End'))) return
      const items = [...menu.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [role="menuitem"], [role="option"]')].filter(el => el.offsetParent !== null)
      if (!items.length) return
      event.preventDefault()
      const i = inside ? items.indexOf(at as HTMLElement) : -1
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length - 1 : i - 1)
      items[next].focus()
    }
    document.addEventListener('pointerdown', down); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key) }
  }, [close])
  // Every menu sits at the control that opened it (13 Dec 21:07: the header's "..." opened the project menu under the
  // name pill): below it and aligned to its nearer edge, above it when the menu's own place is above (the engine menu) or
  // there's no room below, and kept inside the window. 6px from it, the edges aligned (sc-project-menu-page). D081: it opens from that corner, moving 4 px toward you.
  useLayoutEffect(() => {
    const menu = box.current
    if (sheet) return
    const recent = lastTrigger?.isConnected && performance.now() - lastAt < 1000 ? lastTrigger : null
    const point = at && { getBoundingClientRect: () => new DOMRect(at.x, at.y, 0, 0) }
    const trigger = point ?? anchor ?? (opener.current?.isConnected ? opener.current : null) ?? recent ?? menu?.parentElement?.querySelector<HTMLElement>('[aria-expanded="true"]')
    if (!menu || !trigger) return
    // Where its own CSS puts it says which side it prefers (the engine menu opens upward); its width is kept as drawn
    menu.style.animation = 'none'
    // Which side its CSS prefers is read where it was drawn, before a dialog's menu moves out (above)
    const first = menu.getBoundingClientRect(), preferAbove = host ? prefersAbove.current : (prefersAbove.current = first.bottom <= trigger.getBoundingClientRect().top + 2)
    // A select's menu is as wide as its field, at least 200 (.d-smenu): measured at its trigger, since once a dialog's menu moves
    // out of the dialog its CSS 100% would be the window's (QA 17 Dec 11:33, the Add token Group menu spanned the window)
    const fieldWide = menu.classList.contains('d-smenu') ? Math.max((trigger as HTMLElement).offsetWidth || trigger.getBoundingClientRect().width, 200) : 0
    menu.style.setProperty('width', (fieldWide || first.width) + 'px', fieldWide ? 'important' : '')
    menu.style.animation = ''
    let shift: { x: number; y: number } | undefined
    const place = (measure = true) => {
      const t = trigger.getBoundingClientRect()
      const vw = window.innerWidth, vh = window.innerHeight, gap = point ? 0 : 6, edge = 8
      // Its size as drawn, not as its opening motion (scale .98) has it
      const w = fieldWide || first.width, h = first.height
      // At a point it opens to the right of it, unless that leaves the window
      const right = point ? t.left + w > vw - edge : align ? align === 'end' : t.left + t.width / 2 > vw / 2
      const left = Math.min(Math.max(edge, right ? t.right - w : t.left), vw - w - edge)
      const roomBelow = vh - edge - (t.bottom + gap), roomAbove = t.top - gap - edge
      const above = preferAbove ? roomAbove >= h || roomAbove > roomBelow : roomBelow < h && roomAbove > roomBelow
      // Too tall for either side (the page menu on a small phone, 360x740): it stays 6px under its control and scrolls inside
      // the room it has, as a native menu does, instead of sliding up over its control
      const scrolls = !above && roomBelow < h && roomBelow >= 160
      const top = scrolls ? t.bottom + gap : above ? Math.max(edge, t.top - gap - h) : Math.min(t.bottom + gap, Math.max(edge, vh - edge - h))
      Object.assign(menu.style, { position: 'fixed', margin: '0', right: 'auto', bottom: 'auto', top: top + 'px', left: left + 'px', zIndex: '60' })
      // Its own height cap (a picker's 236) stays; only a menu too tall for the room gets one
      if (scrolls) Object.assign(menu.style, { maxHeight: roomBelow + 'px', overflowY: 'auto' })
      // A transformed ancestor moves fixed boxes with it: measured (without the menu's own opening motion) and corrected. A
      // scroll reuses the last measure: switching the motion off and on again replays it, so the menu flickered on every
      // scroll step (QA 17 Dec 12:01, scrolling the Group menu)
      if (measure || !shift) {
        const motion = menu.style.animation
        menu.style.animation = 'none'
        const got = menu.getBoundingClientRect()
        menu.style.animation = motion
        shift = { x: left - got.left, y: top - got.top }
      }
      if (Math.abs(shift.x) > 0.5 || Math.abs(shift.y) > 0.5) Object.assign(menu.style, { top: top + shift.y + 'px', left: left + shift.x + 'px' })
      menu.style.setProperty('--menu-origin', (above ? 'bottom ' : 'top ') + (right ? 'right' : 'left'))
      menu.style.setProperty('--menu-dy', above ? '4px' : '-4px')
    }
    place()
    // The page can still settle after it opens (the trigger's row reflows): place it again once that is done
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => place()))
    // The page or dialog behind it scrolling moves it with its control; the menu's own list scrolling doesn't
    const resized = () => place()
    const scrolled = (event: Event) => { if (!(event.target instanceof Node && menu.contains(event.target))) place(false) }
    window.addEventListener('resize', resized); window.addEventListener('scroll', scrolled, true)
    return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', resized); window.removeEventListener('scroll', scrolled, true) }
  }, [anchor, at?.x, at?.y, align, host])
  useExit(box)
  // Opened at the pointer (a right-click or long-press on a row), it shows no shortcut hints (build questions 16 Dec 21:50)
  const menu = <div ref={box} className={cx(className, at && 'ctx', sheet && 'msheet')} style={sheet ? undefined : style} role="menu">{children}</div>
  const out = sheet ? <><div className="msheet-scrim" aria-hidden="true" onClick={event => { event.stopPropagation(); close() }} />{menu}</> : menu
  return host ? createPortal(out, host) : out
}

// A dialog opens with its icon in a soft tile and a close button (screens._dialog_head), centered over a scrim.
// A dialog's children, with its .acts rows (Cancel, the primary action) taken out to sit under the scrolling body. A dialog
// that marks its own growing part (Clone from GitHub's list) keeps the rest of its rows fixed around it.
function splitActs(children: ReactNode) {
  const body: ReactNode[] = [], acts: ReactNode[] = []
  let own = false
  const walk = (nodes: ReactNode) => Children.forEach(nodes, node => {
    if (isValidElement(node) && node.type === Fragment) return walk((node as ReactElement<{ children?: ReactNode }>).props.children)
    const cls = isValidElement(node) ? (node as ReactElement<{ className?: unknown }>).props.className : undefined
    const classes = typeof cls === 'string' ? cls.split(' ') : []
    if (classes.includes('dbody')) own = true
    if (classes.includes('acts')) acts.push(node); else body.push(node)
  })
  walk(children)
  return { body, acts, own }
}
export function Dialog({ title, lede, icon, width = 520, danger, close, children, head, dc }: {
  title: string; lede?: ReactNode; icon?: string; width?: number; danger?: boolean; close: () => void; children: ReactNode; head?: ReactNode
  /** Discard changes? (sc-add-token-discard): the close button, no tile */ dc?: boolean
}) {
  const box = useRef<HTMLDivElement>(null), scrim = useRef<HTMLDivElement>(null)
  useExit(scrim)
  // The latest close, read when Esc is pressed: a caller passes a new function on every redraw, and the effect below must run
  // once, on open, or each redraw of the page behind would move focus back to the first field (QA 17 Dec 12:59)
  const closing = useRef(close)
  closing.current = close
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') closing.current() }
    document.addEventListener('keydown', key)
    // A field takes focus; otherwise the dialog itself, so no ring shows before the keyboard is used
    const field = box.current?.querySelector<HTMLElement>('[data-autofocus], input, textarea')
    if (field) field.focus(); else box.current?.focus()
    return () => document.removeEventListener('keydown', key)
  }, [])
  // On the app's root (.d, which carries the theme and the frame-scoped design styles), or on a phone the phone shell (its
  // dialogs are bottom sheets, phone.css), so a dialog opened from inside a page
  // centers on the window, as every dialog frame draws it (sc-review-add)
  return createPortal(<div ref={scrim} className="scrim" onPointerDown={event => {
    // A click outside closes the topmost layer only: a menu open over the dialog closes, and the dialog stays (QA 16 Dec 19:51)
    if (event.target === event.currentTarget && !scrim.current?.parentElement?.querySelector(':scope > [role="menu"]:not([aria-hidden="true"])')) close()
  }}>
    <div ref={box} tabIndex={-1} className={cx('d-dialog', (icon || dc) && 'has-head')} data-danger={danger ? '1' : undefined} data-dc={dc ? '' : undefined} style={{ width }} role="dialog" aria-modal="true" aria-label={title}>
      {head ?? <>
        {(icon || dc) && <button className="dx" onClick={close} aria-label="Close"><Icon name="x" size={14} /></button>}
        {icon && <span className="dtile"><Icon name={icon} size={20} /></span>}
        <div><h3>{title}</h3>{lede && <p>{lede}</p>}</div>
      </>}
      {/* The dialog height rule (design components.css, 13 Dec): the head and the .acts row stay put; everything between them
          is the .dbody, which scrolls with the overlay scrollbar when the window is too short */}
      {(() => { const { body, acts, own } = splitActs(children); return <>{own ? body : <div className="dbody">{body}</div>}{acts}</> })()}
    </div>
  </div>, document.querySelector('.d .phone') ?? document.querySelector('.d') ?? document.body)
}

/** Discard changes? (build questions 17 Dec 12:55; Apple HIG sheets, Cloudscape unsaved changes): a surface holding typed edits
 *  behind an explicit Save asks before X, Esc, a click outside, Cancel or leaving throws them away. `leave` is the surface's close
 *  with the question in front when it is dirty; `confirm` is the dialog to render: Keep editing (focused, and Esc) or Discard. */
export function useDiscard(dirty: boolean | (() => boolean), close: () => void, what: string) {
  const [asking, setAsking] = useState(false)
  // `dirty` may be a function a child keeps current while it renders: read at the moment of leaving, so a key pressed right
  // after typing finds the edit even before the page has drawn again
  const latest = useRef({ dirty, close }); latest.current = { dirty, close }
  const isDirty = () => { const now = latest.current.dirty; return typeof now === 'function' ? now() : now }
  const leave = useCallback(() => { if (isDirty()) setAsking(true); else latest.current.close() }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  // Closing the tab or reloading asks the browser's own question (Primer Saving: beforeunload)
  useEffect(() => {
    if (!dirty) return
    const unload = (event: BeforeUnloadEvent) => { if (isDirty()) event.preventDefault() }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [dirty])
  const confirm = asking ? <Dialog title="Discard changes?" lede={<>Your edits to {what} won’t be saved.</>} width={400} dc close={() => setAsking(false)}>
    <div className="acts"><button className="d-btn quiet" data-autofocus="" onClick={() => setAsking(false)}>Keep editing</button>
      <button className="d-btn destroy" onClick={() => { setAsking(false); latest.current.close() }}>Discard</button></div>
  </Dialog> : null
  return { leave, confirm, asking }
}


// ---------- Compact windows (Material 3 compact, under 600: phones, foldable cover screens). The design's phone shell
// (tools/regions.py phone, phone_sidebar; tools/phones.py): a top bar with the sidebar button, the Conversation / Page
// tabs inside a project, and the account; the sidebar opens as a sheet from the left over a dimmed page.
const compactQuery = '(max-width: 599px)'
/** The conversation is folded into the rail under 1120 (and on phones) */
export function useFolded() {
  const [folded, setFolded] = useState(() => matchMedia('(max-width: 1119px)').matches)
  useEffect(() => {
    const list = matchMedia('(max-width: 1119px)')
    const change = () => setFolded(list.matches)
    list.addEventListener('change', change)
    return () => list.removeEventListener('change', change)
  }, [])
  return folded
}
const useNarrow = () => {
  const [narrow, set] = useState(() => matchMedia('(max-width: 899px)').matches)
  useEffect(() => { const list = matchMedia('(max-width: 899px)'), change = () => set(list.matches); list.addEventListener('change', change); return () => list.removeEventListener('change', change) }, [])
  return narrow
}
export function useCompact() {
  const [compact, setCompact] = useState(() => matchMedia(compactQuery).matches)
  useEffect(() => {
    const list = matchMedia(compactQuery)
    let wait = 0
    // The phone and the desktop draw the page in different shells, so switching ends an open dialog with what was typed in it (test
    // round 9, Noa): a phone that turns keeps its shell until the dialog closes
    const change = () => { clearTimeout(wait); if (document.querySelector('.d-dialog')) wait = window.setTimeout(change, 250); else setCompact(list.matches) }
    list.addEventListener('change', change)
    return () => { clearTimeout(wait); list.removeEventListener('change', change) }
  }, [])
  return compact
}

export function PhoneShell({ tab, onTab, title, account, onAccount, sheet, onSheet, side, children, over }: {
  tab?: 'conv' | 'page'; onTab?: (tab: 'conv' | 'page') => void; /** A page's title in the top bar (sc-phone-projects-removed) */ title?: string; account: Account; onAccount: () => void
  sheet: boolean; onSheet: (open: boolean) => void; side: ReactNode; children: ReactNode; over?: ReactNode
}) {
  useEffect(() => {
    if (!sheet) return
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') onSheet(false) }
    const nav = () => onSheet(false)
    document.addEventListener('keydown', key); window.addEventListener('hashchange', nav)
    return () => { document.removeEventListener('keydown', key); window.removeEventListener('hashchange', nav) }
  }, [sheet, onSheet])
  return <div className="phone">
    <div className="top">
      <button className="d-ib" aria-label="Sidebar" aria-expanded={sheet} onClick={() => onSheet(!sheet)}><Icon name="sidebar-simple" /></button>
      <span className="sp" />
      {tab && <span className="d-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'conv'} className={tab === 'conv' ? 'on' : ''} onClick={() => onTab?.('conv')}>Conversation</button>
        <button role="tab" aria-selected={tab === 'page'} className={tab === 'page' ? 'on' : ''} onClick={() => onTab?.('page')}>Page</button>
      </span>}
      {!tab && title && <b style={{ font: 'var(--type-body-strong)' }}>{title}</b>}
      <span className="sp" />
      {/* On a phone the demo has no bar of its own: its one button sits here (D150) */}
      {isPublic ? <button className="d-btn primary get" onClick={openMac}>Get Declar</button> : <button className="d-av" onClick={onAccount} aria-label="Account"><Photo account={account} /></button>}
    </div>
    {children}
    {sheet && <><div className="sheet-scrim" onPointerDown={() => onSheet(false)} /><div className="side-sheet">{side}</div></>}
    {over}
  </div>
}

// A toast (design: sc-export-done): a pill at the bottom of the page that says what just happened, then goes by itself.
// It can carry one action, as Undo after Remove from Declar (sc-project-removed)
type ToastAction = { label: string; run: () => void }
/** GitHub's one-time code, while its sign-in page waits for it (sc-publish-blocked-signin) */
export const codeLine = (setup: { code?: string; copied?: boolean; url?: string }) => setup.copied ? 'Code ' + setup.code + ' is copied. Paste it on the page that opened; this goes on by itself.'
  : 'Type code ' + setup.code + ' at ' + (setup.url ?? 'https://github.com/login/device').replace('https://', '') + '; this goes on by itself.'
/** Sign in to an agent or GitHub: Declar opens a terminal with its command. Where it can't open one (Linux without a desktop),
 *  it says what to run. */
export const signIn = async (tool: Parameters<typeof api.signIn>[0]) => {
  const { command, opened } = await api.signIn(tool)
  if (!opened && command) toast(<>Run <b>{command}</b> in {terminal}, then come back.</>)
}
export const toast = (text: ReactNode, action?: ToastAction) => window.dispatchEvent(new CustomEvent('declar-toast', { detail: { text, action } }))
// It stays 5 s, and holds while the pointer is on it or focus is in it, then runs out the rest (Radix Toast, Sonner; WCAG 2.2.2)
export function Toasts() {
  const [shown, setShown] = useState<{ text: ReactNode; action?: ToastAction } | null>(null)
  const clock = useRef<{ timer?: ReturnType<typeof setTimeout>; left: number; since: number; held: Set<string> }>({ left: 0, since: 0, held: new Set() })
  const run = useCallback(() => { const c = clock.current; clearTimeout(c.timer); c.since = Date.now(); c.timer = setTimeout(() => setShown(null), c.left) }, [])
  const hold = (why: string) => { const c = clock.current; if (!c.held.size && c.timer) { clearTimeout(c.timer); c.timer = undefined; c.left = Math.max(0, c.left - (Date.now() - c.since)) } c.held.add(why) }
  const free = (why: string) => { const c = clock.current; c.held.delete(why); if (!c.held.size && !c.timer) run() }
  useEffect(() => {
    const on = (event: Event) => { setShown((event as CustomEvent<{ text: ReactNode; action?: ToastAction }>).detail); const c = clock.current; c.held.clear(); c.left = 5000; run() }
    window.addEventListener('declar-toast', on)
    return () => { window.removeEventListener('declar-toast', on); clearTimeout(clock.current.timer) }
  }, [run])
  // Native enter and leave, pointer and mouse both: React's own versions come from over/out events, so a pointerleave alone
  // (a stylus lifting, a test) never reached them. Focus holds through focusin and ends on a focusout that leaves the toast.
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const enter = () => hold('pointer'), leave = () => free('pointer'), focusIn = () => hold('focus')
    const focusOut = (event: FocusEvent) => { if (!el.contains(event.relatedTarget as Node | null)) free('focus') }
    const pairs: [string, EventListener][] = [['pointerenter', enter], ['mouseenter', enter], ['pointerleave', leave], ['mouseleave', leave], ['focusin', focusIn], ['focusout', focusOut as EventListener]]
    for (const [name, fn] of pairs) el.addEventListener(name, fn)
    return () => { for (const [name, fn] of pairs) el.removeEventListener(name, fn) }
  }, [shown])
  // It centers on the page, right of the sidebar or the conversation, as sc-export-done and sc-project-removed draw it
  const pane = shown ? document.querySelector('main.page, main.apage, .ppane')?.getBoundingClientRect() : undefined
  const place = pane ? { left: Math.round(pane.left), right: Math.round(window.innerWidth - pane.right) } : undefined
  return shown ? <div className="tw" role="status" style={place}><span className="d-toast" ref={box}><span>{shown.text}</span>
    {shown.action && <button className="d-btn" onClick={() => { shown.action!.run(); clearTimeout(clock.current.timer); setShown(null) }}>{shown.action.label}</button>}</span></div> : null
}

/** A change page's actions on a phone (sc-phone-change, approved 13 Dec): a bar pinned to the bottom, Reject at a third and
 *  Apply change at two thirds, or one full-width Revert once applied; a rejected change shows none. */
/** The same bar once a change is applied (sc-phone-change-applied): Revert, a word with no icon, and Publish, the page's own
 *  bar having no Publish on a phone. While its pull request is open there is nothing to publish, so the page's actions stay. */
export function AppliedBar({ published, revert, onPublish, children }: { published?: { state?: string }; revert?: { busy?: boolean; run: () => void }; onPublish?: () => void; children: ReactNode }) {
  if (!onPublish || published?.state === 'open' || published?.state === 'merged') return children ? <ChangeBar>{children}</ChangeBar> : null
  return <ChangeBar>{revert && <button className="d-btn" disabled={revert.busy} onClick={revert.run}>Revert</button>}<button className="d-btn primary" onClick={onPublish}>Publish</button></ChangeBar>
}
/** A rejected change's way back, on every change page: in its head, and in the bar on a phone (sc-phone-change-rejected) */
export const UndoReject = ({ run }: { run: () => Promise<void> }) => <button className="d-btn" onClick={() => void run().catch(e => toast((e as Error).message))}><Icon name="arrow-counter-clockwise" size={14} />Undo</button>
export function ChangeBar({ children, label = 'Change actions' }: { children: ReactNode; /** Check's bar (sc-phone-check) */ label?: string }) {
  return <div className="d-cbar" role="group" aria-label={label}>{children}</div>
}
