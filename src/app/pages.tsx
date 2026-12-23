// Home, Projects, Settings and the dialogs and menus around them (design flow "Home and projects"), plus a project's
// Overview and the project-level dialogs (design flow "Project"). Markup and copy follow tools/screens.py, tools/system.py
// and tools/more.py; values are the user's own.
import { here, keys, lastPart, onMac, shortPath, showInFiles, yours } from '../../shared/platform.ts'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { searchSystem, writeCss, writeDtcg, type ExportFormat } from '../../shared/system.ts'
import { noStartLine, projectMarks, versionOf, type Connections, type MarkName, type Profile, type Project, type Repo, type Thread, type Workspace } from '../../shared/workspace.ts'
import { api, isExample, isPublic, knownRepos, readRepos, type FoundRepo } from '../api.ts'
import { AgentMark, Brand, Icon, RepoTile, Tile, tileColor } from './icons.tsx'
import { areaOf, authorName, counts, css, factsLine, fontOf, isBreakpoint, plural, px, roleColor, tokensIn, version } from './model.ts'
import { ColorTile, ComponentsTile, ElevationTile, GuidelinesTile, LayoutTile, MotionTile, OpacityTile, OtherTile, RadiusTile, ScreensTile, SpaceTile, TypeTile, ZTile } from './overview-tiles.tsx'
import { bezierOf, lengthMs, lengthPx, opacityOf } from './overview-values.ts'
import { typeSpec } from './areas.tsx'
import { cardColors, resolveToken, valueIn, type Token } from '../../shared/system.ts'
import { go, href, areas, type Area } from './route.ts'
import { useCode } from './code.ts'
import { codeLine, partOf, useStandard } from './standard.tsx'
import type { Part } from '../../shared/standard.ts'
import { InfoTip } from './info-tip.tsx'
import { Dialog, Popover, cx, toast, useCompact, useDiscard, useExit, useRowMenu } from './shell.tsx'
import { droppedFiles, hasFiles } from './figma.tsx'
import { Chips, PlusMenu, Tray, addWhatFits, capLine, isImage, pickAccept, readImage, useAddFilesKey, type Attached } from './composer-parts.tsx'
import { Empty } from './states.tsx'
import { EmptyRow } from './areas-code.tsx'
import { statusOf } from '../../shared/changes.ts'

export const ago = (iso?: string) => {
  if (!iso) return ''
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return plural(minutes, 'minute') + ' ago'
  const hours = Math.round(minutes / 60)
  if (hours < 24) return plural(hours, 'hour') + ' ago'
  const days = Math.round(hours / 24)
  if (days < 7) return plural(days, 'day') + ' ago'
  return new Date(iso).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })
}
const home = shortPath

// ---------- Home (D027, D043, #145, D056): one prompt and the six ways in, the same six and order as New project
export const ways = [
  { id: 'blank', title: 'Start blank', line: 'An empty system; describe it or add tokens', mark: () => <Tile icon="plus" color={tileColor.blank} />, small: () => <Tile icon="plus" color={tileColor.blank} size={13} /> },
  { id: 'code', title: 'Import from code', line: 'Styles and tokens already in a repo', mark: () => <Tile icon="file-code" color={tileColor.code} />, small: () => <Tile icon="file-code" color={tileColor.code} size={13} /> },
  // Start from GitHub (card, 13 Dec 10:52): clone a repo of yours, then Import from code
  { id: 'github', title: 'Start from GitHub', line: 'Clone a repo of yours, then import its styles', mark: () => <Brand name="github" size={18} />, small: () => <span className="ft2 bt"><Brand name="github" size={14} /></span> },
  { id: 'figma', title: 'Import from Figma', line: 'A .fig file or a variables export', mark: () => <Brand name="figma-color" size={18} />, small: () => <span className="ft2 bt"><Brand name="figma-color" size={14} /></span> },
  { id: 'library', title: 'Start from the Library', line: 'Duplicate an open system', mark: () => <Tile icon="books" color={tileColor.library} />, small: () => <Tile icon="books" color={tileColor.library} size={13} /> },
  { id: 'references', title: 'Start from references', line: onMac ? 'Links, images or PDFs to start from' : 'Links or images to start from', mark: () => <Tile icon="images" color={tileColor.references} />, small: () => <Tile icon="images" color={tileColor.references} size={13} /> }
  // D100 (card 13 Dec 22:31): Check an existing system left the ways in; every import ends with a Check summary
] as const
export type Way = typeof ways[number]['id']


export function Home({ greet, engine, projects = [], onWay, onPrompt, onFiles, onMention }: { /** The first arrival after the first run: Welcome, <name> (sc-first-run-home) */ greet?: string; engine: ReactNode; projects?: Project[]; onWay: (way: Way) => void
  /** Mention: the @ entry picker, as in the chat (D101: the + menu is the same on Home, chat and first run) */ onMention?: () => void
  /** Send: Start from references, with the screenshots attached here */ onPrompt: (text: string, images: File[]) => void; onFiles?: (files: { file: File; path: string }[]) => void }) {
  const [text, setText] = useState('')
  const [over, setOver] = useState(false)
  // D101: Home's composer always sits in the tray, as Surf's Home. Files dropped or added wait as chips in the message; Send opens
  // a .fig or tokens file as an import you review first, and screenshots as references
  const [items, setItems] = useState<{ chip: Attached; file: File }[]>([])
  const [capped, setCapped] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const take = async (found: { file: File; path: string }[]) => {
    const chips = await Promise.all(found.map(async ({ file }) => ({ chip: isImage(file) ? await readImage(file) : { key: 'file:' + crypto.randomUUID(), name: file.name }, file })))
    setItems(current => { const next = addWhatFits(current.map(item => item.chip), chips.map(item => item.chip)); setCapped(next.refused); return next.items.map(chip => current.find(item => item.chip.key === chip.key) ?? chips.find(item => item.chip.key === chip.key)!) })
  }
  const pick = useCallback(() => picker.current?.click(), [])
  useAddFilesKey(pick)
  const imports = items.filter(item => !isImage(item.file))
  const canSend = !!text.trim() || items.length > 0
  const send = () => {
    if (!canSend) return
    if (imports.length) onFiles?.(imports.map(item => ({ file: item.file, path: item.file.name })))
    else onPrompt(text, items.map(item => item.file))
    setText(''); setItems([]); setCapped(false)
  }
  // On a phone nothing is dropped: the hint reads Add (sc-phone-home, build questions 16 Dec 23:40); desktop keeps its line
  const compact = useCompact()
  const line = capped ? capLine : imports.length ? 'Opens as an import you review first. Nothing changes until you apply.' : compact ? 'Add a .fig, a tokens file or a screenshot.' : 'Drop a .fig, a tokens file or a screenshot. Declar reads them on ' + here + '.'
  return <div className={cx('home', greet && 'arrive')}><h1>{greet ? 'Welcome, ' + greet : 'Start a design system'}</h1>
    <Tray on warn={capped} line={line}><div className={cx('d-comp hc', over && 'drop')} onDragOver={event => { if (hasFiles(event)) { event.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
      onDrop={event => { if (!hasFiles(event)) return; event.preventDefault(); setOver(false); void droppedFiles(event.dataTransfer).then(found => found && take(found)) }}>
      <Chips items={items.map(item => item.chip)} onRemove={key => { setItems(items.filter(item => item.chip.key !== key)); setCapped(false) }} onClear={() => { setItems([]); setCapped(false) }} />
      <div className="ta"><textarea rows={1} value={text} onChange={e => setText(e.target.value)} placeholder={compact ? 'Describe your app’s look' : 'Describe your app’s look, or drop a .fig or tokens file'} aria-label="Describe your app’s look"
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
          if (e.key === '@' && onMention && !e.nativeEvent.isComposing) { const at = e.currentTarget.selectionStart; if (at === 0 || /\s/.test(text[at - 1] ?? '')) { e.preventDefault(); onMention() } } }} /></div>
      <div className="bar"><PlusMenu onFiles={pick} onMention={onMention} />
        <input ref={picker} type="file" multiple hidden accept={pickAccept} onChange={event => { const list = [...(event.target.files || [])]; event.target.value = ''; if (list.length) void take(list.map(file => ({ file, path: file.name }))) }} /><span className="sp" />{engine}
        <button className={cx('d-ib send', !canSend && 'is-disabled')} disabled={!canSend} aria-label="Send" onClick={send}><Icon name="arrow-up" size={14} /></button></div>
    </div></Tray>
    <div className="hstarts">{ways.map(way => <button className="hs" key={way.id} onClick={() => onWay(way.id)}><span className="hi">{way.small()}</span>{way.title}</button>)}</div>
  </div>
}

export const NewProjectButton = ({ onClick }: { onClick: () => void }) =>
  <><span className="sp" /><button className="d-btn primary" onClick={onClick}><Icon name="plus" size={14} />New project</button></>

// ---------- Projects (D027): New project first, then every project as the same card as the Library
// A card's ... and a right-click on it open the project menu itself (sc-projects-context, approved 13 Dec 21:55): Open first,
// Remove from Declar last; at the pointer for a right-click. The card keeps its hover look while its menu is open.
export function Projects({ projects, trash = 0, onNew, context, onContext, renaming, onRenamed }: { projects: Project[];
  /** The card whose name is being edited in place (sc-projects-rename), and its end: the new name, or undefined for Esc */ renaming?: string; onRenamed?: (project: Project, name?: string) => void; /** In Trash: the header's quiet "Trash · N" button, only while there are any (D099, card 13 Dec 22:15) */ trash?: number; onNew: () => void
  /** The project whose menu is open, and how to open it: at the pointer, or under the ... when at is left out */ context?: string; onContext: (project: Project, at: { x: number; y: number } | undefined, from: HTMLElement) => void }) {
  const rowMenu = useRowMenu<Project>((project, at, card) => onContext(project, at, card.querySelector<HTMLElement>('.gt') ?? card))
  const head = <div className="prow"><h1>Projects</h1>{trash > 0 && <button className="d-btn quiet" onClick={() => go({ page: 'trash' })}><Icon name="trash" size={14} />Trash · {trash.toLocaleString('en-US')}</button>}</div>
  // With none, the same grid holding only New project (sc-projects-empty, build questions 16 Dec 23:10)
  return <div className="ppage">{head}<div className="pgrid prj">
    <button className="gcard new" onClick={onNew}><div className="gt"><Icon name="plus" size={20} /></div><b>New project</b><small>Blank, or from code, Figma, the Library or references</small></button>
    {projects.map(project => <div className={cx('gcard', context === project.id && 'is-hover')} key={project.id} style={{ position: 'relative' }}
      {...rowMenu(project)}>
      <a className="gt" href={href({ page: 'project', id: project.id, area: 'overview' })} aria-label={'Open ' + project.title}>
        <span className="gm"><span style={{ font: `500 40px/1 ${project.font || 'Geist'}, system-ui`, letterSpacing: '-.03em', color: 'currentColor' }}>Aa</span></span>
        {!!project.colors.length && <span className="gs">{project.colors.map((color, i) => <i key={i} style={{ background: color }} />)}</span>}
      </a>
      <button className="d-ib more" aria-label={'More for ' + project.title} aria-haspopup="menu" aria-expanded={context === project.id}
        onClick={event => onContext(project, undefined, event.currentTarget)}><Icon name="dots-three" /></button>
      {renaming === project.id ? <RenameField project={project} done={name => onRenamed?.(project, name)} /> : <b title={project.title}>{project.title}</b>}
      {/* A pending change is the status dot alone (build questions 16 Dec 21:10) */}
      <small title={home(project.path)}>{project.pending > 0 && <span className="d-status" title={plural(project.pending, 'pending change')} />}{home(project.path)}{project.opened ? ' · ' + ago(project.opened) : ''}</small>
    </div>)}
  </div></div>
}

/** Rename in place (sc-projects-rename, 21:25 FINAL, the @atlaskit/inline-edit pattern): the name already sits in a box with a
 *  transparent border, so editing only colors the border and selects the name; nothing moves. Enter saves, Esc cancels, and
 *  leaving the field saves, as inline-edit confirms on blur. */
function RenameField({ project, done }: { project: Project; done: (name?: string) => void }) {
  const ended = useRef(false)
  const end = (name?: string) => { if (ended.current) return; ended.current = true; done(name === undefined || !name.trim() || name.trim() === project.title ? undefined : name.trim()) }
  return <input className="gname" defaultValue={project.title} aria-label={'Name of ' + project.title} maxLength={120} spellCheck={false} autoFocus
    onFocus={event => event.currentTarget.select()} onBlur={event => end(event.currentTarget.value)}
    onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); end(event.currentTarget.value) } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); end() } }} />
}

// ---------- Account menu (the account row): Settings, Guides, Keyboard shortcuts, Send feedback
export function AccountMenu({ github, close, onSettings, onShortcuts, inRail, onConnect }: { github?: string; close: () => void; onSettings: () => void; onShortcuts: () => void; inRail: boolean; onConnect: () => void }) {
  return <div className="acct-pop" style={{ position: 'absolute', left: inRail ? 64 : 12, bottom: inRail ? 12 : 64, zIndex: 5 }}>
    <Popover className="d-menu" style={{ width: 224 }} close={close}>
      {github ? <><div className="hd">Signed in to GitHub as {github}</div><div className="sep" /></>
        : <><button className="it" onClick={() => { close(); onConnect() }}><Icon name="github-logo" /><span>Connect GitHub</span></button><div className="sep" /></>}
      <button className="it" onClick={() => { close(); onSettings() }}><Icon name="gear-six" /><span>Settings</span></button>
      <a className="it" href={href({ page: 'guides' })} onClick={close}><Icon name="book-open" /><span>Guides</span></a>
      <button className="it kbd" onClick={() => { close(); onShortcuts() }}><Icon name="question" /><span>Keyboard shortcuts</span></button>
      <a className="it" href="https://github.com/tonygorb/declar/issues/new" target="_blank" rel="noreferrer" onClick={close}><Icon name="chat-teardrop-text" /><span>Send feedback</span></a>
    </Popover>
  </div>
}

// ---------- New project: pick the repo, then the way in (screens.new_project)
// New project (sc-new-project, sc-new-project-blank): Blank makes the system its own folder (D056), with no app needed yet;
// every other way starts from a repo that exists.
export function NewProject({ close, onWay, initialWay }: { close: () => void; onWay: (way: Way) => void; initialWay?: Way }) {
  // Asks only how to start (#209, #210, 13 Dec, frame new-project): each way's own dialog then chooses the folder,
  // Blank's too (sc-new-project-blank)
  const [way, setWay] = useState<Way>(initialWay || 'code')
  return <Dialog title="New project" lede="Pick how to start. Next, you choose its folder. Nothing changes until you approve." icon="plus" close={close}>
    <div className="np" role="radiogroup">{ways.map(w => <button key={w.id} role="radio" aria-checked={way === w.id} className={cx('np-o', way === w.id && 'on')} onClick={() => setWay(w.id)}>
      <span className="oi">{w.mark()}</span><div><b>{w.id === 'blank' ? 'Blank' : w.title}</b><small>{w.line}</small></div><span className="rd" /></button>)}</div>
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" onClick={() => onWay(way)}>Continue</button></div>
  </Dialog>
}

// Start blank (sc-new-project-blank, approved 13 Dec 12:37): its own small dialog, the system's own folder (D056) with Change
export function StartBlank({ close, onBlank }: { close: () => void; onBlank: (path: string) => Promise<void> }) {
  const [place, setPlace] = useState<string>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (!place) void api.blankPlace().then(found => setPlace(found.path), e => setError(e.message)) }, [place])
  const choose = async () => {
    setError('')
    try { const picked = await api.chooseFolder('system'); if (picked.path) setPlace(picked.path) } catch (e) { setError((e as Error).message) }
  }
  const create = () => {
    if (!place) return
    setBusy(true); setError('')
    void onBlank(place).catch(e => { setError(e.message); setBusy(false) })
  }
  const name = lastPart
  return <Dialog title="Start blank" lede="An empty system in its own folder. Apps connect to it later." icon="plus" close={close}>
    <div className="repo"><span className="oi"><RepoTile /></span>
      <div><b>{place ? name(place) : 'Finding a place…'}</b><small>{place ? 'Saved in ' + home(place) : ' '}</small></div>
      <button className="d-btn on-window" onClick={() => void choose()}>Change</button></div>
    {error && <p className="d-err">{error}</p>}
    {error === noStartLine && <div><button className="d-btn on-window" onClick={() => void choose()}>Choose another folder</button></div>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" disabled={!place || busy} onClick={create}>{busy ? 'Creating…' : 'Create'}</button></div>
  </Dialog>
}

// ---------- Search (⌘K): entries, changes and conversations in a project; projects outside one
export function Search({ close, projects, workspace, threads, onEntry }: {
  close: () => void; projects: Project[]; workspace?: Workspace; threads: Thread[]; onEntry: (key: string) => void
}) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const q = query.trim().toLowerCase()
  const groups = useMemo(() => {
    const out: { title: string; rows: { key: string; icon: string; text: string; kind: string; to: () => void }[] }[] = []
    if (workspace) {
      const entries = searchSystem(workspace.system, query).slice(0, 8)
      if (entries.length) out.push({ title: 'Entries', rows: entries.map(entry => ({ key: entry.kind + ':' + entry.id, icon: entry.kind === 'token' ? 'palette' : entry.kind === 'component' ? 'cube' : 'book-open', text: entry.kind === 'token' ? entry.id : entry.name, kind: entry.kind === 'token' ? 'Token' : entry.kind === 'component' ? 'Component' : 'Guideline', to: () => onEntry(entry.kind + ':' + entry.id) })) })
      const changes = workspace.proposals.filter(item => !q || item.title.toLowerCase().includes(q)).slice(0, 4)
      if (changes.length) out.push({ title: 'Changes', rows: changes.map(item => ({ key: 'change:' + item.id, icon: 'git-pull-request', text: item.title, kind: item.status === 'pending' ? 'Pending' : item.status === 'applied' ? 'Applied' : 'Rejected', to: () => go({ page: 'project', id: workspace.repo.id, area: 'changes', view: 'all', entry: item.id }) })) })
      const talks = threads.filter(item => !q || item.title.toLowerCase().includes(q)).slice(0, 4)
      if (talks.length) out.push({ title: 'Conversations', rows: talks.map(item => ({ key: 'thread:' + item.id, icon: 'chat-circle', text: item.title, kind: ago(item.created) || item.created, to: () => onEntry('thread:' + item.id) })) })
    }
    const found = projects.filter(item => !q || item.title.toLowerCase().includes(q)).slice(0, 6)
    if (found.length) out.push({ title: 'Projects', rows: found.map(item => ({ key: 'project:' + item.id, icon: 'folder-simple', text: item.title, kind: home(item.path), to: () => go({ page: 'project', id: item.id, area: 'overview' }) })) })
    return out
  }, [workspace, projects, threads, query, q, onEntry])
  const flat = groups.flatMap(g => g.rows)
  useEffect(() => setIndex(0), [query])
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (query) setQuery(''); else close() } }; document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key) }, [query, close])
  const pick = (row?: typeof flat[number]) => { if (!row) return; close(); row.to() }
  const scrim = useRef<HTMLDivElement>(null)
  useExit(scrim)
  return <div ref={scrim} className="scrim top" onPointerDown={e => { if (e.target === e.currentTarget) close() }}>
    <div className="d-search" role="dialog" aria-label="Search">
      <div className="in"><Icon name="magnifying-glass" /><input autoFocus value={query} placeholder="Search" aria-label="Search" onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(Math.min(flat.length - 1, index + 1)) } if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(Math.max(0, index - 1)) } if (e.key === 'Enter') pick(flat[index]) }} /></div>
      {groups.map(group => <div className="grp" key={group.title}><div className="hd">{group.title}</div>
        {group.rows.map(row => <button className={cx('r', flat[index]?.key === row.key && 'on')} key={row.key} onMouseEnter={() => setIndex(flat.indexOf(row))} onClick={() => pick(row)}><Icon name={row.icon} /><span>{row.text}</span><small>{row.kind}</small></button>)}</div>)}
      {!flat.length && <div className="grp"><div className="hd">No matches for “{query}”</div></div>}
    </div>
  </div>
}

// ---------- Keyboard shortcuts (more.shortcuts): two columns, keycaps, no filter
// ---------- Trash (D099, sc-projects-removed, -many, -empty, sc-phone-projects-removed): the Projects page for removed projects,
// soonest to go first. A card's hover shows Restore and its ... menu (Restore, Delete now…); past one screen of cards, a search
// and Delete all…. The grid grows a page at a time as it scrolls, so a thousand cards stay quick. On a phone a tap on a card
// opens a sheet with Restore and Delete now.
const trashPage = 60
export function Trash({ items, compact, onRestore, onDelete, onDeleteAll }: { items?: Project[]; compact: boolean; onRestore: (project: Project) => void; onDelete: (project: Project) => void; onDeleteAll: () => void }) {
  const [menu, setMenu] = useState('')
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(trashPage)
  const [sheet, setSheet] = useState<Project>()
  const end = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ x: number; y: number }>()
  const close = useCallback(() => { setMenu(''); setAt(undefined) }, [])
  // Right-click or long-press on a card opens its … menu at the pointer (build questions 16 Dec 21:50)
  const rowMenu = useRowMenu<string>((id, point) => { setMenu(id); setAt(point) })
  const q = query.trim().toLowerCase()
  const shown = (items ?? []).filter(item => !q || (item.title + ' ' + item.path).toLowerCase().includes(q))
  useEffect(() => {
    const node = end.current
    if (!node) return
    const watch = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setCount(n => n + trashPage) }, { rootMargin: '400px' })
    watch.observe(node)
    return () => watch.disconnect()
  }, [shown.length > count])
  const many = (items?.length ?? 0) > (compact ? 6 : 9)
  const lede = 'Declar forgets these after 30 days. Their folders stay on ' + yours + '.'
  const left = (item: Project) => plural(item.daysLeft ?? 30, 'day') + ' left'
  const search = <label className="d-find"><Icon name="magnifying-glass" size={14} /><input value={query} onChange={event => { setQuery(event.target.value); setCount(trashPage) }}
    placeholder={'Search ' + plural(items?.length ?? 0, 'project') + ' in Trash'} aria-label="Search Trash" /></label>
  const grid = <>{q && !shown.length && <p className="lnone">No project matches.</p>}
    <div className="pgrid">{shown.slice(0, count).map(item => <div className={cx('gcard', menu === item.id && 'is-hover')} key={item.id} style={{ position: 'relative' }} {...(compact ? {} : rowMenu(item.id))}>
      <div className="gt">
        {compact && <button className="gl" aria-label={item.title} onClick={() => setSheet(item)} />}
        <span className="gm"><span style={{ font: `500 40px/1 ${item.font || 'Geist'}, system-ui`, letterSpacing: '-.03em', color: 'currentColor' }}>Aa</span></span>
        {!!item.colors.length && <span className="gs">{item.colors.map((color, i) => <i key={i} style={{ background: color }} />)}</span>}
        {!compact && <><button className="d-ib more" aria-label={'More for ' + item.title} aria-expanded={menu === item.id} onClick={() => { setAt(undefined); setMenu(menu === item.id ? '' : item.id) }}><Icon name="dots-three" /></button>
          <button className="d-btn primary rst" onClick={() => onRestore(item)}>Restore</button></>}
        {menu === item.id && <Popover key={at ? at.x + ',' + at.y : 'more'} className="d-menu" style={{ position: 'absolute', right: 10, top: 46, width: 184, zIndex: 5 }} close={close} at={at}>
          <button className="it" onClick={() => { close(); onRestore(item) }}><Icon name="arrow-counter-clockwise" /><span>Restore</span></button>
          <div className="sep" />
          <button className="it danger" onClick={() => { close(); onDelete(item) }}><Icon name="trash" /><span>Delete now…</span></button>
        </Popover>}
      </div>
      <b title={item.title}>{item.title}</b><small title={home(item.path)}>{compact ? left(item) : left(item) + ' · ' + home(item.path)}</small>
    </div>)}</div>
    {shown.length > count && <div ref={end} style={{ height: 1 }} />}</>
  const empty = items && !items.length && <Empty icon="trash" text="Trash is empty." />
  const sheetFor = sheet && <Dialog title={sheet.title} lede={left(sheet) + ' · ' + home(sheet.path)} close={() => setSheet(undefined)}>
    <div className="acts"><button className="d-btn destroy" onClick={() => { const item = sheet; setSheet(undefined); onDelete(item) }}>Delete now</button>
      <button className="d-btn primary" onClick={() => { const item = sheet; setSheet(undefined); onRestore(item) }}>Restore</button></div>
  </Dialog>
  if (compact) return <div className="rmb2"><p>{lede}</p>{many && search}{empty}{!!items?.length && grid}{sheetFor}</div>
  return <div className="ppage"><a className="up" href={href({ page: 'projects' })}><Icon name="arrow-right" size={12} style={{ transform: 'scaleX(-1)' }} />Projects</a>
    <h1>Trash</h1><p className="lede">{lede}</p>
    {many && <div className="ltools">{search}<span className="sp" /><button className="d-btn quiet danger" onClick={onDeleteAll}>Delete all…</button></div>}
    {empty}{!!items?.length && grid}
  </div>
}

// ---------- Delete now (sc-remove-project, D099): the one step that asks first. It deletes only Declar's own data.
export function DeleteProject({ project, count, close, onDelete }: { project?: Project; count?: number; close: () => void; onDelete: () => void }) {
  const title = project ? `Delete ${project.title} permanently?` : `Delete ${plural(count ?? 0, 'project')} permanently?`
  // A project whose system apps are connected to says they lose it (sc-remove-project-connected): its apps by name, 3 or more counted
  const apps = project?.apps ?? []
  const connected = !apps.length ? '' : ' ' + (apps.length > 2 ? apps.length + ' apps are' : apps.join(' and ') + (apps.length > 1 ? ' are' : ' is')) + ' connected to this system, so ' + (apps.length > 1 ? 'their' : 'its') + ' agents stop reading it.'
  const lede = project ? `Its conversations, pending changes and Check results are deleted. You can’t undo this. Your folder ${home(project.path)} isn’t touched.${connected}`
    : 'Their conversations, pending changes and Check results are deleted. You can’t undo this. Their folders aren’t touched.'
  return <Dialog title={title} lede={lede} icon="trash" width={440} danger close={close}>
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button><button className="d-btn destroy" onClick={onDelete}>{project ? 'Delete' : 'Delete all'}</button></div>
  </Dialog>
}


// ---------- Inside a project: Overview (system._overview_body): what needs you, then every area as a card
// `shown` picks the area cards, `heading` titles them and `to` links them: a Library system and a references draft reuse this page with their own.
// empty: a blank system (sc-blank-overview), where every card says Nothing yet over its area's icon and counts 0
export const emptyIcon: Record<string, string> = { color: 'palette', typography: 'text-aa', spacing: 'arrows-out-line-horizontal', radius: 'corners-out', elevation: 'stack', motion: 'wave-sine', layout: 'layout', 'z-index': 'stack-simple', opacity: 'drop-half', components: 'squares-four', guidelines: 'book-open' }
export function Overview({ workspace, onReview, findings, flagged, shown, heading = 'Areas', to, empty, screens, grid, onMake }: { /** D118: the colors in the code only, asked of Declar (sc-std-overview's Needs you) */ onMake?: () => void; workspace: Workspace; onReview: (id: string) => void; findings?: ReactNode; flagged?: Partial<Record<Area, number>>; shown?: Area[]; heading?: string | null; to?: (area: Area) => string; empty?: boolean
  /** The ninth card, after Guidelines, once the project has a capture (build questions 16 Dec 21:05) */ screens?: { src: string; line: ReactNode }
  /** Cards on a phone too: a Library system keeps its area cards (sc-phone-library-system) */ grid?: boolean }) {
  const { system, repo } = workspace
  const pending = workspace.proposals.filter(item => item.status === 'pending')
  const n = counts(workspace)
  const colors = tokensIn(system, 'color').slice(0, 8).map(([key]) => css(system, key))
  const space = tokensIn(system, 'spacing').map(([key]) => px(system, key)).filter((v): v is number => v !== undefined && v > 0).sort((a, b) => a - b).filter((v, i, all) => all.indexOf(v) === i).slice(0, 6)
  const radii = tokensIn(system, 'radius').map(([key]) => px(system, key)).filter((v): v is number => v !== undefined && v >= 0).sort((a, b) => a - b).filter((v, i, all) => all.indexOf(v) === i).slice(0, 3)
  const code = useCode(workspace)
  // D118: what each part holds in the code only (sc-std-overview), read only for the project's own Overview
  const std = useStandard(workspace)
  const partOfArea = (area: Area) => partOf(std, ({ color: 'Color', typography: 'Typography', spacing: 'Spacing', radius: 'Radius and borders', elevation: 'Elevation', motion: 'Motion', layout: 'Layout', 'z-index': 'Z-index', opacity: 'Opacity' } as Partial<Record<Area, Part>>)[area] ?? 'Components')
  const codeVals = (area: Area, title?: string) => partOfArea(area)?.groups.filter(g => !title || g.title.startsWith(title)).flatMap(g => g.values) ?? []
  // Until the code is read, or while the import that brings the tokens waits for you, "No tokens yet" isn't so (test round 9, eight
  // testers thought the import had failed)
  const checking = !to && !std && !empty && !workspace.library && workspace.initialized && repo.id !== 'example'
  const coming = new Set(!to && !workspace.initialized ? pending.flatMap(item => item.changes.flatMap(change => change.kind === 'token' && change.value ? [areaOf(change.id, change.value as Token) ?? 'other'] : change.kind === 'component' && change.value ? ['components'] : [])) : [])
  const none = (area: string) => checking ? 'Checking…' : coming.has(area) ? 'Waiting for your review' : area === 'components' ? 'No components yet' : 'No tokens yet'
  const shadows = tokensIn(system, 'elevation').map(([key]) => css(system, key)).filter(Boolean).slice(0, 3)
  const durations = tokensIn(system, 'motion').filter(([, token]) => token.type === 'duration').map(([key]) => css(system, key)).filter(Boolean)
  const font = fontOf(system)
  const primary = roleColor(system, 'action.primary', 'var(--ink)'), ink = roleColor(system, 'ink.primary', 'var(--ink)')
  // sc-overview-tiles version 7 (Geist's grammar, card 20 Dec): every tile draws the system's real values
  const styles = tokensIn(system, 'typography').filter(([, token]) => token.type === 'typography').slice(0, 4).map(([key, token]) => {
    const t = typeSpec(system, key)
    return { label: token.name && token.name !== key ? token.name : key.split('.').slice(-2).join(' ').replace(/[-_]/g, ' ').replace(/^./, c => c.toUpperCase()), font: { fontFamily: t?.family || font || 'var(--sans)', fontWeight: t?.weight as number | undefined, fontSize: Math.min(t?.size ?? 14, 17) } }
  })
  // Styles that all open with the same word ("Type body", "Type code") drop it, so each cell names its own style
  const lead = styles.length > 1 && styles.every(st => st.label.split(' ')[0] === styles[0].label.split(' ')[0] && st.label.includes(' ')) ? styles[0].label.split(' ')[0] + ' ' : ''
  if (lead) for (const st of styles) st.label = st.label.slice(lead.length).replace(/^./, c => c.toUpperCase())
  const easing = tokensIn(system, 'motion').map(([key]) => { try { const t = resolveToken(system.tokens, key); return t.type === 'cubicBezier' ? bezierOf(t.value) : undefined } catch { return undefined } }).find(Boolean)
  const guides = Object.values(system.guidelines).map(g => g.name)
  const spec: Record<string, ReactNode> = {
    color: colors.length ? <ColorTile colors={colors.filter((c): c is string => !!c)} /> : null,
    typography: styles.length ? <TypeTile styles={styles} /> : n.typography ? <TypeTile styles={[{ label: 'Aa', font: { fontFamily: font || 'var(--sans)', fontSize: 17 } }]} /> : null,
    spacing: space.length ? <SpaceTile values={space.map(v => ({ v, label: String(v) }))} /> : null,
    radius: radii.length ? <RadiusTile radii={radii} /> : null,
    elevation: shadows.length ? <ElevationTile shadow={shadows[shadows.length - 1]!} />
      // Shadows Declar keeps as written (Primer's, D072) are counted here but can't be drawn yet: say so, never "No tokens yet"
      : n.elevation ? <span className="ove"><Icon name="stack" size={22} /><em>Kept as written</em></span> : null,
    motion: n.motion ? <span className="ove"><Icon name="wave-sine" size={22} /><em>{plural(n.motion, 'token')}</em></span> : null,
    components: n.components ? <ComponentsTile primary={primary} ink={ink} />
      // 0 components or 0 guidelines: the empty tile Elevation and Motion use, never a blank box (D086)
      : <span className="ove"><Icon name={emptyIcon.components} size={22} /><em>{none('components')}</em></span>,
    guidelines: guides.length ? <GuidelinesTile names={guides} />
      : <span className="ove"><Icon name={emptyIcon.guidelines} size={22} /><em>No guidelines yet</em></span>
  }
  // D118: a part with no tokens yet draws what its classes use (sc-std-overview)
  if (std && !to) {
    const cc = codeVals('color')
    if (!colors.length && cc.length) spec.color = <ColorTile colors={cc.map(v => v.css).filter((c): c is string => !!c)} />
    const fam = partOfArea('typography')?.family?.name
    if (!n.typography && fam) spec.typography = <TypeTile styles={[{ label: fam, font: { fontFamily: `${fam}, var(--sans)`, fontSize: 17 } }]} />
    const sp = codeVals('spacing').filter(v => [2, 4, 6, 8].includes(v.order))
    if (!space.length && sp.length) spec.spacing = <SpaceTile values={sp.map(v => ({ v: v.order * 3, label: v.key }))} />
    const sh = codeVals('elevation')
    if (!shadows.length && sh.length) spec.elevation = <ElevationTile shadow={(sh.find(v => v.key === 'shadow-lg') ?? sh[sh.length - 1]).css ?? ''} />
    // Components in the code draw the pair the tile draws for the system's own (sc-overview-tiles)
    if (!n.components && std.components.length) spec.components = <ComponentsTile primary={primary} ink={ink} />
  }
  // sc-overview-tiles version 3: Layout, Z-index and Motion draw Spacing's bars, Opacity Radius's row, Other a name and value per
  // row, from the tokens or, with none, from the code (D118). An area with nothing keeps its empty tile (D086).
  const codeOnly = (area: Area, title?: string) => std && !to && !n[area] ? codeVals(area, title) : []
  // The breakpoints, or with none every layout length (container widths)
  const lens = tokensIn(system, 'layout').map(([key]) => ({ key, name: key.split('.').pop()!, px: px(system, key) ?? 0 })).filter(b => b.px > 0)
  const bps = n.layout ? (lens.some(b => isBreakpoint(b.key)) ? lens.filter(b => isBreakpoint(b.key)) : lens)
    : codeOnly('layout', 'Breakpoints').map(v => ({ name: v.key.replace(/:$/, ''), px: lengthPx(v.value) ?? 0 }))
  if (bps.some(b => b.px > 0)) spec.layout = <LayoutTile breakpoints={bps} />
  const zs = (n['z-index'] ? tokensIn(system, 'z-index').map(([key]) => Number(css(system, key))) : codeOnly('z-index').map(v => Number(v.value))).filter(Number.isFinite)
  if (zs.length) spec['z-index'] = <ZTile layers={zs} />
  const ops = (n.opacity ? tokensIn(system, 'opacity').map(([key]) => opacityOf(css(system, key))) : codeOnly('opacity', 'Opacity').map(v => opacityOf(v.value))).filter((v): v is number => v !== undefined)
  if (ops.length) spec.opacity = <OpacityTile steps={ops} />
  const ms = (n.motion ? durations.map(v => lengthMs(v)) : codeOnly('motion').map(v => lengthMs(v.value))).filter((v): v is number => v !== undefined)
  if (ms.length) spec.motion = <MotionTile durations={ms} bezier={easing} />
  const others = tokensIn(system, 'other')
  if (n.other) spec.other = <OtherTile total={others.length} rows={others.slice(0, 4).map(([key, token]) => { const value = css(system, key) ?? ''; return { name: key.split('.').slice(-2).join('.'), value: token.type === 'color' ? value.toUpperCase() : value, color: token.type === 'color' ? value : undefined } })} />
  const label: Record<string, string> = { color: 'token', typography: 'token', spacing: 'token', radius: 'token', elevation: 'token', motion: 'token', layout: 'token', 'z-index': 'token', opacity: 'token', other: 'token', components: 'component', guidelines: 'guideline' }
  // An area with no tokens yet says what the code writes out for it ("0 tokens · 9 shadows in the code", D053)
  const inCode: Partial<Record<Area, string>> = {
    elevation: code?.shadows.length ? plural(code.shadows.length, 'shadow') + ' in the code' : '',
    motion: [code?.motion.filter(m => m.kind === 'animation').length ? plural(code!.motion.filter(m => m.kind === 'animation').length, 'animation') : '', code?.motion.filter(m => m.kind === 'transition').length ? plural(code!.motion.filter(m => m.kind === 'transition').length, 'transition') : ''].filter(Boolean).join(', ').replace(/^(.+)$/, '$1 in the code').replace(/^ in the code$/, '')
  }
  // D118 pick 1a: Z-index and Opacity show only when the system or the code has some
  const present = (area: Area) => !!n[area] || codeVals(area).length > 0 || !std
  // Other shows only when the system keeps values no area takes (build questions, D072 part 1: "Other · 6 tokens")
  const cards = shown ?? (['color', 'typography', 'spacing', 'radius', 'elevation', 'motion', 'layout', ...(['z-index', 'opacity'] as Area[]).filter(present), ...(n.other ? ['other'] : []), 'components', 'guidelines'] as Area[])
  const link = (area: Area) => to ? to(area) || undefined : href({ page: 'project', id: repo.id, area })
  const warn = (area: Area) => !!flagged?.[area] && <span className="w"><Icon name="warning" size={14} />{plural(flagged[area]!, 'finding')}</span>
  // D118: "24 tokens · 22 in the code only", or for a part with none, what its classes use ("15 steps in the code")
  const stdLine = (area: Area) => {
    if (to || !std) return ''
    if (area === 'components') return !n.components && std.components.length ? plural(std.components.length, 'component') + ' in ' + (std.componentsFrom ?? 'the code') : ''
    // The family counts as its page counts it ("1 family, 10 sizes, 5 weights"; journey sims round 5, F4)
    const reading = partOfArea(area), k = reading ? reading.groups.reduce((m, g) => m + g.values.length, 0) + (reading.family ? 1 : 0) : 0
    return !k ? '' : n[area] ? k + ' in the code only' : codeLine(reading, 0)
  }
  // One plain fact under each tile, one line at every width (21 Dec, design sc-std-overview): its count; "Not tokens yet" when
  // only the code holds values (the row above says how many); "No tokens" when there is nothing. Components in the code only
  // are counted as components, as their page lists them
  const summary = (area: Area) => n[area] && !empty ? plural(n[area], label[area])
    : area === 'components' && std && !to && std.components.length ? plural(std.components.length, 'component')
    : !to && (stdLine(area) || inCode[area]) ? 'Not tokens yet' : checking ? 'Checking…' : coming.has(area) ? 'Not applied yet' : 'No ' + label[area] + 's'
  // Every other area with nothing to draw gets the same tile (D086: never a blank box), over its blank-system icon. "No tokens yet"
  // stands in it only while the line under it doesn't say so already (sc-std-overview: "Not tokens yet" under the icon alone);
  // Layout, Z-index and Opacity draw no specimen (17 Dec 12:15), so with tokens they are the icon alone too
  for (const key of ['color', 'typography', 'spacing', 'radius', 'elevation', 'motion', 'layout', 'z-index', 'opacity'] as const) {
    const quiet = summary(key) === 'Not tokens yet' || (['layout', 'z-index', 'opacity'] as string[]).includes(key) && !!n[key]
    spec[key] ??= <span className="ove"><Icon name={emptyIcon[key]} size={22} />{!quiet && <em>{none(key)}</em>}</span>
  }
  // sc-std-overview: the colors in the code only are the next step, until a change for them is drafted
  const cc = codeVals('color')
  // sc-overview-repo, on a repository page's conventions: a banner only when something waits for the person, one at a time
  // (the oldest pending change; else D118's next step, the colors in the code only); the latest change and the count of
  // changes, which opens Changes (how a returning person sees what happened, journey sims round 4). Findings stay in the pill.
  const waiting = [...pending].sort((x, y) => x.created.localeCompare(y.created))[0]
  // On a phone a banner reads like a pending row (design d10d0fd, 20 Dec comment 12): the title, a quiet second line, and the
  // button with its verb only, its full label the accessible name. The colors' banner says it in 5 words (6cc39bd, comment 18).
  const compact = useCompact()
  const ban = (icon: string, title: string, meta: string, line: ReactNode, label: string, act: () => void) => <div className="d-banner ovban"><Icon name={icon} size={14} />
    {compact ? <span className="tx"><b>{title}</b><small>{meta}</small></span> : <span>{line}</span>}
    <span className="sp" /><button className="d-btn primary" aria-label={label} onClick={act}>{compact ? label.split(' ')[0] === 'Make' ? 'Make tokens' : label.split(' ')[0] : label}</button></div>
  const banner = to || empty ? null : waiting ? ban('circle-dashed', waiting.title, 'Pending change · by ' + authorName(waiting) + ', ' + ago(waiting.created),
      <><b>{waiting.title}</b> is waiting for your review · by {authorName(waiting)}, {ago(waiting.created)}</>, 'Review change', () => onReview(waiting.id))
    // The colors in the code only: the part pages' one not-tokens row (21 Dec, design sc-std-overview)
    : onMake && cc.length > 0 ? <EmptyRow icon="palette" title={plural(cc.length, 'color')} action="Make tokens from them" onAction={onMake} /> : null
  const decided = workspace.proposals.filter(item => item.status !== 'pending').sort((x, y) => (y.decided ?? y.created).localeCompare(x.decided ?? x.created))[0]
  const latest = to || empty || !decided ? null : <a className="ovlcb" href={href({ page: 'project', id: repo.id, area: 'changes', view: 'all', entry: decided.id })}>
    <span className="ov-av">{authorName(decided).slice(0, 1).toUpperCase()}</span><span className="ov-who">{authorName(decided)}</span><b>{decided.title}</b><span className="ov-st">{statusOf(workspace.proposals, decided).label}</span><span className="ov-sp" />
    <span className="ov-ag">{ago(decided.decided ?? decided.created)}</span><span className="ov-all"><Icon name="clock-counter-clockwise" size={14} />{plural(workspace.proposals.length, 'change')}</span></a>
  return <>
    {(banner || latest) && <div className="ovtop">{banner}{latest}</div>}
    {/* sc-overview-repo: the project's own Overview has no heading over its tiles */}
    {heading !== null && (shown || to || empty) && <h2 className="ovs">{heading}</h2>}
    {/* sc-overview: a card per area; Screens last, once there is a capture */}
    <div className={cx('ovg2', !to && !grid && 'ovm')}>{cards.map(area => <a className="ovk" key={area} href={link(area)}>
      <div className="t">{empty ? <span className="ove"><Icon name={emptyIcon[area]} size={22} /><em>Nothing yet</em></span> : spec[area]}</div><b>{areas[area].title}{warn(area)}</b><small>{summary(area)}</small></a>)}
      {screens && !to && <a className="ovk" href={href({ page: 'project', id: repo.id, area: 'screens' })}><div className="t"><ScreensTile /></div><b>Screens</b><small>{screens.line}</small></a>}</div>
    {/* On a phone the Areas are list rows, as Needs you (build questions 16 Dec 21:10, tools/phone_overview_list.py) */}
    {!to && !grid && <div className="pfl ovn ova">{cards.map(area => <div className="pfw" key={area}><a className="pf" href={link(area)}><span className="pi"><Icon name={emptyIcon[area] ?? 'dots-three'} size={14} /></span><b>{areas[area].title}</b><small>{summary(area)}</small><span className="tr">{warn(area)}<Icon name="caret-right" size={14} /></span></a></div>)}
      {screens && <div className="pfw"><a className="pf" href={href({ page: 'project', id: repo.id, area: 'screens' })}><span className="pi"><Icon name="app-window" size={14} /></span><b>Screens</b><small>{screens.line}</small><span className="tr"><Icon name="caret-right" size={14} /></span></a></div>}</div>}
  </>
}
export { factsLine, version }

// ---------- Project menu (caret by the project's name)
// A Library system is read-only (the server refuses writes): its menu offers Duplicate first, then what reads it.
// One menu, the same items everywhere (sc-project-menu-page, sc-project-context): the name in the conversation, the Overview's
// "...", and right-click on a sidebar row, which puts Open first and opens at the pointer
export function ProjectMenu({ color, close, onRename, onSettings, onReveal, onExport, onRemove, onDuplicate, onConnect, onOpen, at }: { /** sc-project-color-menu: the project's color, picked here and saved at once; none for a Library system */ color?: { mark?: MarkName; own: string; pick: (mark: MarkName | undefined) => void }; onConnect?: () => void; close: () => void; onRename: () => void; onSettings: () => void; onReveal: () => void; onExport: () => void; onRemove: () => void; onDuplicate?: () => void; onOpen?: () => void; at?: { x: number; y: number } }) {
  // A right-click menu shows no shortcuts (Apple HIG); "Remove from Declar" is last, after a separator, in the danger color
  // (design questions, "Remove from Declar in menus", approved 13 Dec 21:28)
  // On a phone (sc-phone-project-menu): no Show in Finder (the folder is on the computer) and no ⌘, hint (no keyboard)
  const compact = useCompact()
  // Color (sc-project-color-menu, round 2): after Rename, a submenu of Default and the six hues with a check on the current one;
  // picking one saves at once. On a desktop it opens on hover or click beside the menu; at 600 and up a tap opens it the same
  // way (D120: menus sit at their control). On a phone the sheet shows the colors in its place, under a back row
  // (sc-phone-project-color-menu, sc-phone-project-color).
  const [sub, setSub] = useState(false)
  const [flip, setFlip] = useState(false)
  const colorRow = useRef<HTMLButtonElement>(null)
  const colors: [string, string, MarkName | undefined][] = color ? [['Default', color.own, undefined], ...(Object.keys(projectMarks) as MarkName[]).map(name => [name, projectMarks[name], name] as [string, string, MarkName])] : []
  const current = colors.find(c => c[2] === color?.mark) ?? colors[0]
  const choice = ([name, background, value]: [string, string, MarkName | undefined]) => <button key={name} className="it" role="menuitemradio" aria-checked={value === color?.mark}
    onClick={() => { close(); color!.pick(value) }}><i className="sw" style={{ background }} /><span>{name}</span>{value === color?.mark && <><span style={{ flex: 1 }} /><Icon name="check" size={compact ? 16 : 14} /></>}</button>
  const openSub = () => { const box = colorRow.current?.closest('.d-menu')?.getBoundingClientRect(); setFlip(!!box && box.right + 184 > window.innerWidth - 8); setSub(true) }
  if (compact && sub && color) return <div style={{ position: 'absolute', left: 72, top: 58, zIndex: 5 }}><Popover className="d-menu" style={{ width: 220 }} close={close} at={at}>
    <button className="it back" onClick={() => setSub(false)}><Icon name="arrow-left" size={16} /><span>Color</span></button><div className="sep" />
    {colors.map(choice)}
  </Popover></div>
  const colorItem = color && <button ref={colorRow} className={sub ? 'it on' : 'it'} aria-haspopup="menu" aria-expanded={sub} onMouseEnter={compact ? undefined : openSub} onClick={() => sub && !compact ? setSub(false) : openSub()}>
    <Icon name="palette" /><span>Color</span><span style={{ flex: 1 }} />{compact && <i className="sw" style={{ background: current[1] }} />}<Icon name="caret-right" size={14} /></button>
  const it = (icon: string, text: string, act: () => void, keys?: string, danger?: boolean) => <button className={danger ? 'it danger' : 'it'} onMouseEnter={sub && !compact ? () => setSub(false) : undefined} onClick={() => { close(); act() }}><Icon name={icon} /><span>{text}</span>{keys && !at && !compact && <><span className="sp" /><small>{keys}</small></>}</button>
  return <div style={{ position: 'absolute', left: 72, top: 58, zIndex: 5 }}><Popover className="d-menu" style={{ width: 220 }} close={close} at={at}>
    {onOpen && <>{it('arrow-square-out', 'Open', onOpen)}<div className="sep" /></>}
    {onDuplicate ? <>{it('copy', 'Duplicate to edit…', onDuplicate)}<div className="sep" />{it('lock-simple', 'About this system', onSettings, keys(','))}{it('export', 'Export…', onExport)}</>
      : <>{it('pencil-simple', 'Rename', onRename)}{colorItem}{it('gear-six', 'Project settings', onSettings, keys(','))}{onConnect && it('app-window', 'Connect to an app…', onConnect)}{!compact && it('folder-simple', showInFiles, onReveal)}{it('export', 'Export…', onExport)}
        <div className="sep" />{it('trash', 'Remove from Declar', onRemove, undefined, true)}</>}
    {sub && !compact && color && <div className={cx('d-menu pcm', flip && 'flip')} role="menu" aria-label="Project color" style={{ top: (colorRow.current?.offsetTop ?? 0) - 6 }}>{colors.map(choice)}</div>}
  </Popover></div>
}

// ---------- Project settings (D041): a centered dialog, saved in the repo's system file
export function ProjectSettings({ workspace, close, saved, onAddMode, focusName, onDuplicate, mark: picked }: { workspace: Workspace; close: () => void; saved: (next: Workspace) => void; onAddMode: () => void; focusName?: boolean; onDuplicate?: () => void; mark?: MarkName }) {
  if (onDuplicate) return <LibraryAbout workspace={workspace} close={close} onDuplicate={onDuplicate} />
  const { system, repo } = workspace
  const [name, setName] = useState(system.name)
  const [description, setDescription] = useState(system.description)
  const [contrast, setContrast] = useState<'AA' | 'AAA'>(system.contrast || 'AA')
  const [mark, setMark] = useState<MarkName | undefined>(picked)
  const [error, setError] = useState('')
  const modes = system.modes && system.modes.length ? system.modes : []
  const row = (label: ReactNode, value: ReactNode) => <div className="psr"><span>{label}</span><span className="v">{value}</span></div>
  // Save writes only what changed: the system file only when Name, Description or Contrast did (a project without a system
  // refuses it), then the color last, on this computer. A failure shows here and keeps the dialog open (round 2: the color was
  // written first, so a refused save still changed it, and Discard left it behind)
  const changed = name !== system.name || description !== system.description || contrast !== (system.contrast || 'AA')
  const save = async () => {
    try {
      const next = changed ? await api.saveSettings(repo.id, { name, description, contrast }) : workspace
      if (mark !== picked) await api.setMark(repo.id, mark ?? null)
      saved(next); close()
    } catch (e) { setError((e as Error).message) }
  }
  const { leave, confirm } = useDiscard(name !== system.name || description !== system.description || contrast !== (system.contrast || 'AA') || mark !== picked, close, 'the project settings')
  // The color row (sc-project-color round 2): Default (the system's own color, gray without one), then six hues, one row with
  // no divider; saved on this computer only
  const swatch = (label: string, background: string, value: MarkName | undefined) => <button key={label} type="button" role="radio" aria-checked={mark === value} title={label} aria-label={label}
    className={mark === value ? 'on' : undefined} style={{ background }} onClick={() => setMark(value)} />
  return <><Dialog title="Project settings" lede="Saved in the repo, in .declar/system.json." close={leave}>
    <div className="repo"><span className="oi"><RepoTile /></span><div><b title={workspace.remote || repo.name}>{workspace.remote || repo.name}</b><small title={home(repo.path)}>{home(repo.path)} · {repo.branch}{workspace.remote ? ' · publishes as a pull request' : ''}</small></div>
      <button className="d-btn on-window" onClick={() => void api.reveal(repo.id)}>Show</button></div>
    <div className="pss">
      {row('Name', <input className="in" value={name} autoFocus={focusName} onChange={e => setName(e.target.value)} aria-label="Name" />)}
      {row('Description', <input className="in" value={description} placeholder="What this system is for" onChange={e => setDescription(e.target.value)} aria-label="Description" />)}
      {row(<>Color<InfoTip text="Shown next to the project in Declar. Saved on this computer, not in the repo." /></>, <span className="pcs" role="radiogroup" aria-label="Project color">
        {swatch('Default', cardColors(system)[0] || 'var(--ink-4)', undefined)}{(Object.keys(projectMarks) as MarkName[]).map(name => swatch(name, projectMarks[name], name))}</span>)}
    </div>
    <div className="pss">
      {row('Modes', <>{modes.length ? modes.map((m, i) => i === 0 ? m + ' (default)' : m).join(', ') : 'One mode'}<button className="d-btn on-window sm" onClick={onAddMode}>Add mode</button></>)}
      {row('Contrast checks', <span className="two">{(['AA', 'AAA'] as const).map(level => <button key={level} className={contrast === level ? 'on' : ''} onClick={() => setContrast(level)}>{level}</button>)}</span>)}
    </div>
    {error && <p className="d-err">{error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={leave}>Cancel</button><button className="d-btn primary" disabled={!name.trim()} onClick={() => void save()}>Save</button></div>
  </Dialog>{confirm}</>
}

// ---------- Export (D049): one dialog, from the project menu. The repo stays the source.
export function Export({ workspace, close }: { workspace: Workspace; close: () => void }) {
  const { system } = workspace
  const modes = system.modes && system.modes.length > 1 ? system.modes : []
  const [format, setFormat] = useState<'dtcg' | 'css' | 'figma'>('dtcg')
  const [mode, setMode] = useState('All')
  const [picking, setPicking] = useState(false)
  const pending = workspace.proposals.some(item => item.status === 'pending')
  // Up to two modes are named, more are counted (build questions 16 Dec 21:35): "One file, 9 modes as sets"
  const named = modes.length > 2 ? plural(modes.length, 'mode') : modes.join(' and ')
  const rest = modes.slice(1)
  const rows = [
    { id: 'dtcg' as const, title: 'DTCG JSON', line: modes.length ? `One file, ${named} as sets (DTCG 2025.10)` : 'One file (DTCG 2025.10)', mark: <Tile icon="brackets-curly" color={tileColor.tokens} /> },
    { id: 'css' as const, title: 'CSS variables', line: !modes.length ? ':root' : rest.length > 1 ? `:root for ${modes[0]}, [data-theme] for the other ${rest.length}` : `:root for ${modes[0]}, [data-theme="${rest[0].toLowerCase()}"] for ${rest[0]}`, mark: <Tile icon="file-css" color={tileColor.code} /> },
    { id: 'figma' as const, title: 'Figma variables', line: 'One file per mode, ready for Figma’s Import', mark: <Brand name="figma-color" size={18} /> }
  ]
  // A file name slugs the mode: declar.dark-dimmed.tokens.json (21:35)
  const slugOfMode = (m: string) => m.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  // The local app saves into Downloads and offers Show in Finder (sc-export-done); the browser demo downloads through the browser.
  // Several files make one toast, "Exported 2 files to Downloads", whose Show in Finder reveals the first (sc-export-figma-done)
  const save = async (files: Promise<{ name: string; data: string }>[]) => {
    try {
      const ready = await Promise.all(files)
      if (isPublic) {
        for (const { name, data } of ready) { const url = URL.createObjectURL(new Blob([data], { type: 'application/json;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
        toast(<>Exported <b>{ready.length === 1 ? ready[0].name : ready.length + ' files'}</b></>); return
      }
      const saved: { name: string }[] = []
      for (const { name, data } of ready) saved.push(await api.saveExport(name, data))
      toast(<>Exported <b>{saved.length === 1 ? saved[0].name : saved.length + ' files'}</b> to Downloads</>, { label: showInFiles, run: () => void api.revealExport(saved[0].name) })
    } catch (error) { toast((error as Error).message) }
  }
  const run = () => {
    const one = mode === 'All' ? undefined : mode
    const slug = system.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tokens'
    const file = (name: string, data: Promise<string> | string) => Promise.resolve(data).then(text => ({ name, data: text }))
    if (format === 'css') void save([file(slug + (one ? '.' + slugOfMode(one) : '') + '.css', writeCss(system, one))])
    else if (format === 'dtcg') void save([one ? file(slug + '.' + slugOfMode(one) + '.tokens.json', exportFormat(system, 'json', one))
      : file(slug + (modes.length ? '.resolver.json' : '.tokens.json'), exportFormat(system, modes.length ? 'resolver' : 'json'))])
    else void save((one ? [one] : modes.length ? modes : [undefined]).map(m => file(slug + (m ? '.' + slugOfMode(m) : '') + '.tokens.json', exportFormat(system, 'json', m))))
    close()
  }
  // Modes is a select whenever there are 2 or more (21:45): "All modes" or the mode's name, its menu All modes first, then each
  // mode, scrolling past about seven rows. The whole system is exported, so there is no Includes row (21:52).
  const pick = (m: string) => { setMode(m); setPicking(false) }
  const option = (m: string) => <button key={m} className="it" role="menuitemradio" aria-checked={mode === m} onClick={() => pick(m)}><span>{m === 'All' ? 'All modes' : m}</span><span className="sp" />{mode === m ? <Icon name="check" /> : <span style={{ width: 14 }} />}</button>
  return <Dialog title={`Export ${system.name}`} lede={`A copy of version ${version(workspace)} for other tools. The repo stays the source.`} icon="export" close={close}>
    <div className="dlab">Format</div>
    <div className="np" role="radiogroup">{rows.map(r => <button key={r.id} role="radio" aria-checked={format === r.id} className={cx('np-o', format === r.id && 'on')} onClick={() => setFormat(r.id)}>
      <span className="oi">{r.mark}</span><div><b>{r.title}</b><small>{r.line}</small></div><span className="rd" /></button>)}</div>
    {!!modes.length && <div className="pss">
      <div className="psr"><span>Modes</span><span className="v"><span style={{ position: 'relative', display: 'inline-flex' }}>
        <button className="msel" aria-label="Modes" aria-haspopup="menu" aria-expanded={picking} onClick={() => setPicking(!picking)}>{mode === 'All' ? 'All modes' : mode}<Icon name="caret-down" size={12} /></button>
        {picking && <Popover className="d-menu" style={{ position: 'absolute', right: 0, top: 34, zIndex: 5, width: 220, maxHeight: 236, overflow: 'auto' }} close={() => setPicking(false)}>
          {option('All')}<div className="sep" />{modes.map(option)}</Popover>}</span></span></div>
    </div>}
    <div className="acts">{pending && <span className="enote">The pending change isn’t included.</span>}<button className="d-btn quiet" onClick={close}>Cancel</button><button className="d-btn primary" onClick={run}>Export…</button></div>
  </Dialog>
}
async function exportFormat(system: Workspace['system'], format: ExportFormat, mode?: string) {
  if (format === 'json') return JSON.stringify(writeDtcg(system, mode), null, 2) + '\n'
  return api.export(system, format)
}
// ---------- Conversation history (more.history)
export function History({ threads, current, close, open }: { threads: Thread[]; current?: string; close: () => void; open: (id: string) => void }) {
  return <div style={{ position: 'absolute', left: 380, top: 50, transform: 'translateX(-100%)', zIndex: 5 }}>
    <Popover className="d-menu hist" close={close}>
      {threads.length ? threads.map(item => <button key={item.id} className={cx('r', item.id === current && 'on')} title={item.title} onClick={() => { open(item.id); close() }}>
        <b>{item.title}</b><small>{ago(item.created) || item.created} · {plural(item.messages.filter(m => m.role === 'user').length, 'message')}</small></button>)
        : <div className="r"><small>No conversations yet</small></div>}
    </Popover>
  </div>
}

// A Library system's settings read, never edit: the same rows as text, and Duplicate as the way to change it
function LibraryAbout({ workspace, close, onDuplicate }: { workspace: Workspace; close: () => void; onDuplicate: () => void }) {
  const { system } = workspace
  const modes = system.modes && system.modes.length ? system.modes : []
  const row = (label: string, value: ReactNode) => <div className="psr"><span>{label}</span><span className="v ro">{value}</span></div>
  return <Dialog title={'About ' + (system.name || workspace.repo.name)} lede="A Library system is read-only. Duplicate it into your repo to make it yours, then change anything." icon="lock-simple" close={close}>
    <div className="pss">{row('Name', system.name)}{row('Description', system.description || '—')}</div>
    <div className="pss">{row('Modes', modes.length ? modes.map((m, i) => i === 0 ? m + ' (default)' : m).join(', ') : 'One mode')}{row('Contrast checks', system.contrast || 'AA')}</div>
    <div className="acts"><button className="d-btn quiet" onClick={close}>Close</button><button className="d-btn primary" onClick={() => { close(); onDuplicate() }}><Icon name="copy" size={14} />Duplicate</button></div>
  </Dialog>
}
