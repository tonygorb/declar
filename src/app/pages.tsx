// Home, Projects, Settings and the dialogs and menus around them (design flow "Home and projects"), plus a project's
// Overview and the project-level dialogs (design flow "Project"). Markup and copy follow tools/screens.py, tools/system.py
// and tools/more.py; values are the user's own.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { searchSystem, writeCss, writeDtcg, type ExportFormat } from '../../shared/system.ts'
import type { Connections, Profile, Project, Repo, Thread, Workspace } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { AgentMark, Brand, Icon, RepoTile, Tile, tileColor } from './icons.tsx'
import { counts, css, factsLine, fontOf, plural, px, roleColor, tokensIn, version } from './model.ts'
import { go, href, areas, type Area } from './route.ts'
import { useCode } from './code.ts'
import { Dialog, Popover, cx } from './shell.tsx'
import { droppedFiles, hasFiles } from './figma.tsx'
import { Empty } from './states.tsx'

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
const home = (path: string) => path.replace(/^\/(Users|home)\/[^/]+/, '~')

// ---------- Home (D027, D043, #145, D056): one prompt and the six ways in, the same six and order as New project
export const ways = [
  { id: 'blank', title: 'Start blank', line: 'An empty system; describe it or add tokens', mark: () => <Tile icon="plus" color={tileColor.blank} />, small: () => <Tile icon="plus" color={tileColor.blank} size={13} /> },
  { id: 'code', title: 'Import from code', line: 'Styles and tokens already in this repo', mark: () => <Tile icon="file-code" color={tileColor.code} />, small: () => <Tile icon="file-code" color={tileColor.code} size={13} /> },
  { id: 'figma', title: 'Import from Figma', line: 'A .fig file or a variables export', mark: () => <Brand name="figma-color" size={18} />, small: () => <span className="ft2 bt"><Brand name="figma-color" size={14} /></span> },
  { id: 'library', title: 'Start from the Library', line: 'Duplicate an open system', mark: () => <Tile icon="books" color={tileColor.library} />, small: () => <Tile icon="books" color={tileColor.library} size={13} /> },
  { id: 'references', title: 'Start from references', line: 'Links or images to start from', mark: () => <Tile icon="images" color={tileColor.references} />, small: () => <Tile icon="images" color={tileColor.references} size={13} /> },
  { id: 'check', title: 'Check an existing system', line: 'Import it, then see what to fix', mark: () => <Tile icon="seal-check" color={tileColor.check} />, small: () => <Tile icon="seal-check" color={tileColor.check} size={13} /> }
] as const
export type Way = typeof ways[number]['id']

export function Home({ engine, onWay, onPrompt, onFiles }: { engine: ReactNode; onWay: (way: Way) => void; onPrompt: (text: string) => void; onFiles?: (files: { file: File; path: string }[]) => void }) {
  const [text, setText] = useState('')
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  return <div className="home"><h1>Start a design system</h1>
    <div className={cx('d-win d-comp hc', over && 'drop')} onDragOver={event => { if (onFiles && hasFiles(event)) { event.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
      onDrop={event => { if (!onFiles || !hasFiles(event)) return; event.preventDefault(); setOver(false); void droppedFiles(event.dataTransfer).then(found => found && onFiles(found)) }}>
      <div className="ta"><textarea rows={1} value={text} onChange={e => setText(e.target.value)} placeholder="Describe your app’s look, or drop a .fig or tokens file" aria-label="Describe your app’s look"
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && text.trim()) { e.preventDefault(); onPrompt(text) } }} /></div>
      <div className="bar"><button className="d-ib round" aria-label="Attach a file" onClick={() => picker.current?.click()}><Icon name="plus" size={14} /></button>
        <input ref={picker} type="file" multiple hidden accept=".json,.zip,.fig,application/json" onChange={event => { const list = [...(event.target.files || [])]; event.target.value = ''; if (list.length) onFiles?.(list.map(file => ({ file, path: file.name }))) }} /><span className="sp" />{engine}
        <button className={cx('d-ib send', !text.trim() && 'is-disabled')} disabled={!text.trim()} aria-label="Send" onClick={() => onPrompt(text)}><Icon name="arrow-up" size={14} /></button></div>
    </div>
    <div className="hstarts">{ways.map(way => <button className="hs" key={way.id} onClick={() => onWay(way.id)}><span className="hi">{way.small()}</span>{way.title}</button>)}</div>
  </div>
}

export const NewProjectButton = ({ onClick }: { onClick: () => void }) =>
  <><span className="sp" /><button className="d-btn primary" onClick={onClick}><Icon name="plus" size={14} />New project</button></>

// ---------- Projects (D027): New project first, then every project as the same card as the Library
export function Projects({ projects, onNew, onRemove }: { projects: Project[]; onNew: () => void; onRemove: (project: Project) => void }) {
  const [menu, setMenu] = useState('')
  const close = useCallback(() => setMenu(''), [])
  if (!projects.length) return <div className="ppage"><h1>Projects</h1><Empty icon="folder-simple" text="Open a repo to start, or look around Declar Starter." action="New project" onAction={onNew} /></div>
  return <div className="ppage"><h1>Projects</h1><div className="pgrid">
    <button className="gcard new" onClick={onNew}><div className="gt"><Icon name="plus" size={20} /></div><b>New project</b><small>Blank, or from code, Figma, the Library or references</small></button>
    {projects.map(project => <div className="gcard" key={project.id} style={{ position: 'relative' }}>
      <a className="gt" href={href({ page: 'project', id: project.id, area: 'overview' })} aria-label={'Open ' + project.title}>
        <span className="gm"><span style={{ font: `500 40px/1 ${project.font || 'Geist'}, system-ui`, letterSpacing: '-.03em', color: 'currentColor' }}>Aa</span></span>
        {!!project.colors.length && <span className="gs">{project.colors.map((color, i) => <i key={i} style={{ background: color }} />)}</span>}
      </a>
      <button className="d-ib more" aria-label={'More for ' + project.title} aria-expanded={menu === project.id} onClick={() => setMenu(menu === project.id ? '' : project.id)}><Icon name="dots-three" /></button>
      {menu === project.id && <Popover className="d-menu" style={{ position: 'absolute', right: 8, top: 44, width: 220, zIndex: 5 }} close={close}>
        <button className="it" onClick={() => { close(); void api.reveal(project.id) }}><Icon name="folder-simple" /><span>Show in Finder</span></button>
        <div className="sep" />
        <button className="it" onClick={() => { close(); onRemove(project) }}><Icon name="trash" /><span>Remove from Declar</span></button>
      </Popover>}
      <b>{project.title}</b><small>{home(project.path)}{project.opened ? ' · ' + ago(project.opened) : ''}</small>
    </div>)}
  </div></div>
}

// ---------- Account menu (the account row): Settings, Guides, Keyboard shortcuts, Send feedback
export function AccountMenu({ github, close, onShortcuts, inRail, onConnect }: { github?: string; close: () => void; onShortcuts: () => void; inRail: boolean; onConnect: () => void }) {
  return <div className="acct-pop" style={{ position: 'absolute', left: inRail ? 64 : 12, bottom: inRail ? 12 : 64, zIndex: 5 }}>
    <Popover className="d-menu" style={{ width: 224 }} close={close}>
      {github ? <><div className="hd">Signed in to GitHub as {github}</div><div className="sep" /></>
        : <><button className="it" onClick={() => { close(); onConnect() }}><Icon name="github-logo" /><span>Connect GitHub</span></button><div className="sep" /></>}
      <a className="it" href={href({ page: 'settings' })} onClick={close}><Icon name="gear-six" /><span>Settings</span></a>
      <a className="it" href="https://github.com/tonygorb/declar#readme" target="_blank" rel="noreferrer" onClick={close}><Icon name="book-open" /><span>Guides</span></a>
      <button className="it" onClick={() => { close(); onShortcuts() }}><Icon name="question" /><span>Keyboard shortcuts</span></button>
      <a className="it" href="https://github.com/tonygorb/declar/issues/new" target="_blank" rel="noreferrer" onClick={close}><Icon name="chat-teardrop-text" /><span>Send feedback</span></a>
    </Popover>
  </div>
}

// ---------- Settings (D027, Surf's Account page): one page of sections
export function Settings({ connections, profile, setTheme, refresh, agents }: { connections?: Connections; profile: Profile; setTheme: (theme: Profile['theme']) => void; refresh: () => void; agents?: ReactNode }) {
  const state = (s?: Connections['claude'], ok = 'Signed in') => s?.state === 'ready'
    ? <span className="sst"><Icon name="check-circle" size={14} />{s.account || ok}</span>
    : <span className="sst"><Icon name="warning" size={14} />{s?.state === 'unavailable' ? 'Not installed' : s ? 'Not signed in' : 'Checking…'}</span>
  const action = (s: Connections['claude'] | undefined, tool: 'claude' | 'codex' | 'github', manage: string) => s?.state === 'ready'
    ? <a className="d-btn on-window sbtn2" href={manage} target="_blank" rel="noreferrer">Manage</a>
    : <button className="d-btn primary sbtn2" disabled={!s} onClick={() => void api.signIn(tool).then(refresh)}>{s?.state === 'unavailable' ? 'Install' : 'Sign in'}</button>
  const row = (mark: ReactNode, name: string, line: string, st: ReactNode, act: ReactNode) =>
    <div className="srow"><span className="lgt">{mark}</span><span className="tx"><b>{name}</b><small>{line}</small></span><span className="sp" />{st}{act}</div>
  const theme = (value: Profile['theme'], label: ReactNode) => <button className={profile.theme === value ? 'on' : ''} onClick={() => setTheme(value)}>{label}</button>
  return <div className="spage"><h1>Settings</h1>
    <h2>Connections</h2><div className="sbox2">
      {row(<AgentMark name="Claude Code" />, 'Claude Code', 'Runs Declar’s conversations on your own sign-in', state(connections?.claude), action(connections?.claude, 'claude', 'https://claude.ai/settings'))}
      {row(<AgentMark name="Codex" />, 'Codex', 'The other agent you can pick in the composer', state(connections?.codex), action(connections?.codex, 'codex', 'https://chatgpt.com/codex/settings'))}
      {row(<Brand name="github" />, 'GitHub', 'Publishes changes as pull requests', state(connections?.github), action(connections?.github, 'github', 'https://github.com/settings/applications'))}
    </div>
    {agents}
    <h2>Appearance</h2><div className="sbox2">
      <div className="srow"><span className="tx"><b>Theme</b><small>Declar follows your Mac unless you pick one</small></span><span className="sp" />
        <span className="two">{theme('light', <><Icon name="sun" size={14} />Light</>)}{theme('dark', <><Icon name="moon" size={14} />Dark</>)}{theme('system', 'System')}</span></div>
    </div>
  </div>
}

// ---------- New project: pick the repo, then the way in (screens.new_project)
// New project (sc-new-project, sc-new-project-blank): Blank makes the system its own folder (D056), with no app needed yet;
// every other way starts from a repo that exists.
export function NewProject({ close, onCreate, onBlank, initialWay }: { close: () => void; onCreate: (repo: Repo, way: Way) => Promise<void>; onBlank: (path: string) => Promise<void>; initialWay?: Way }) {
  const [repos, setRepos] = useState<(Repo & { modified: number })[]>()
  const [repo, setRepo] = useState<Repo>()
  const [way, setWay] = useState<Way>(initialWay || 'code')
  const [place, setPlace] = useState<string>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const blank = way === 'blank'
  useEffect(() => { void api.repos().then(list => { setRepos(list); setRepo(list[0]) }).catch(e => setError(e.message)) }, [])
  useEffect(() => { if (blank && !place) void api.blankPlace().then(found => setPlace(found.path), e => setError(e.message)) }, [blank, place])
  const choose = async () => {
    setError('')
    try {
      const picked = await api.chooseFolder(blank ? 'system' : 'repo')
      if (!picked.path) return
      if (blank) { setPlace(picked.path); return }
      const opened = await api.open(picked.path)
      setRepo(opened.repo)
    } catch (e) { setError((e as Error).message) }
  }
  const go = () => {
    setBusy(true); setError('')
    const done = blank ? (place ? onBlank(place) : Promise.reject(new Error('Choose a folder for the system.'))) : repo ? onCreate(repo, way) : Promise.resolve()
    void done.catch(e => { setError(e.message); setBusy(false) })
  }
  const name = (path: string) => path.split('/').filter(Boolean).pop() ?? path
  return <Dialog title="New project" lede={blank ? 'Nothing changes until you approve.' : 'One project, one repo. Nothing changes until you approve.'} icon="folder-simple" close={close}>
    {blank
      ? <div className="repo"><span className="oi"><RepoTile /></span>
        <div><b>{place ? name(place) : 'Finding a place…'}</b><small>{place ? 'Saved in ' + home(place) + ' · no app needed yet' : ' '}</small></div>
        <button className="d-btn on-window" onClick={() => void choose()}>Change</button></div>
      : <div className="repo"><span className="oi"><RepoTile /></span>
        <div><b>{repo ? repo.name : repos ? 'No repo yet' : 'Looking for repos…'}</b><small>{repo ? home(repo.path) + ' · Git · ' + repo.branch : 'Any folder with a Git repo'}</small></div>
        <button className="d-btn on-window" onClick={() => void choose()}>{repo ? 'Change' : 'Choose'}</button></div>}
    <div className="dlab">Start with</div>
    <div className="np" role="radiogroup">{ways.map(w => <button key={w.id} role="radio" aria-checked={way === w.id} className={cx('np-o', way === w.id && 'on')} onClick={() => { setWay(w.id); setError('') }}>
      <span className="oi">{w.mark()}</span><div><b>{w.id === 'blank' ? 'Blank' : w.title}</b><small>{w.line}</small></div>{w.id === 'code' && <span className="rec">Recommended</span>}<span className="rd" /></button>)}</div>
    {error && <p className="d-err">{error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" disabled={(blank ? !place : !repo) || busy} onClick={go}>{blank ? (busy ? 'Creating…' : 'Create') : 'Continue'}</button></div>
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
      if (entries.length) out.push({ title: 'Entries', rows: entries.map(entry => ({ key: entry.kind + ':' + entry.id, icon: entry.kind === 'token' ? 'palette' : entry.kind === 'component' ? 'cube' : 'book-open', text: entry.name, kind: entry.kind === 'token' ? 'Token' : entry.kind === 'component' ? 'Component' : 'Guideline', to: () => onEntry(entry.kind + ':' + entry.id) })) })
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
  return <div className="scrim top" onPointerDown={e => { if (e.target === e.currentTarget) close() }}>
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
export function Shortcuts({ close }: { close: () => void }) {
  const k = (text: string, ...keys: string[]) => <div className="kr" key={text}><span>{text}</span><span className="k">{keys.map((key, i) => <i key={i}>{key}</i>)}</span></div>
  const g = (title: string, rows: ReactNode[]) => <section><h4>{title}</h4><div className="kb">{rows}</div></section>
  return <Dialog title="Keyboard shortcuts" width={680} close={close} head={<div className="kh"><h3>Keyboard shortcuts</h3><span className="sp" /><button className="d-ib" onClick={close} aria-label="Close"><Icon name="x" /></button></div>}>
    <div className="kc">
      <div>{g('Anywhere', [k('Search', '⌘', 'K'), k('New conversation', '⌘', 'N'), k('Show or hide the conversation', '⌘', 'J'), k('Project settings', '⌘', ','), k('Keyboard shortcuts', '⌘', '/')])}
        {g('Conversation', [k('Send', '↵'), k('New line', '⇧', '↵'), k('Stop Declar', 'Esc'), k('Attach a file', '⌘', 'U')])}</div>
      <div>{g('Tokens', [k('Move between rows', '↑', '↓'), k('Add to the conversation', '↵'), k('Edit', 'E'), k('Copy the value', '⌘', 'C')])}
        {g('Changes', [k('Apply', '⌘', '↵'), k('Reject', '⌘', '⌫'), k('Publish', '⌘', '⇧', 'P')])}</div>
    </div>
  </Dialog>
}

// ---------- Remove from Declar asks first and says what stays
export function RemoveProject({ name, close, onRemove }: { name: string; close: () => void; onRemove: () => void }) {
  return <Dialog title={`Remove ${name} from Declar?`} lede="The repo and its .declar folder stay on disk. You can open it again from Projects." icon="trash" width={440} danger close={close}>
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button><button className="d-btn destroy" onClick={onRemove}>Remove</button></div>
  </Dialog>
}

// ---------- Inside a project: Overview (system._overview_body): what needs you, then every area as a card
// `shown` picks the area cards, `heading` titles them and `to` links them: a Library system and a references draft reuse this page with their own.
// empty: a blank system (sc-blank-overview), where every card says Nothing yet over its area's icon and counts 0
const emptyIcon: Record<string, string> = { color: 'palette', typography: 'text-aa', spacing: 'arrows-out-line-horizontal', radius: 'corners-out', elevation: 'stack', motion: 'wave-sine', components: 'squares-four', guidelines: 'book-open' }
export function Overview({ workspace, onReview, findings, flagged, shown, heading = 'Areas', to, empty }: { workspace: Workspace; onReview: (id: string) => void; findings?: ReactNode; flagged?: Partial<Record<Area, number>>; shown?: Area[]; heading?: string; to?: (area: Area) => string; empty?: boolean }) {
  const { system, repo } = workspace
  const pending = workspace.proposals.filter(item => item.status === 'pending')
  const n = counts(workspace)
  const colors = tokensIn(system, 'color').slice(0, 8).map(([key]) => css(system, key))
  const space = tokensIn(system, 'spacing').map(([key]) => px(system, key)).filter((v): v is number => v !== undefined && v > 0).sort((a, b) => a - b).slice(0, 6)
  const radii = tokensIn(system, 'radius').map(([key]) => px(system, key)).filter((v): v is number => v !== undefined).sort((a, b) => a - b).filter((v, i, all) => all.indexOf(v) === i).slice(0, 3)
  const code = useCode(workspace)
  const shadows = tokensIn(system, 'elevation').map(([key]) => css(system, key)).filter(Boolean).slice(0, 3)
  const durations = tokensIn(system, 'motion').filter(([, token]) => token.type === 'duration').map(([key]) => css(system, key)).filter(Boolean).slice(0, 3)
  const font = fontOf(system)
  const [firstGuide] = Object.values(system.guidelines)
  const primary = roleColor(system, 'action.primary', 'var(--ink)'), quiet = roleColor(system, 'surface.quiet', 'var(--inset)'), ink = roleColor(system, 'ink.primary', 'var(--ink)')
  const spec: Record<string, ReactNode> = {
    color: colors.length ? <span className="ovp">{colors.map((c, i) => <i key={i} style={{ background: c }} />)}</span> : null,
    typography: n.typography ? <span style={{ font: `500 44px/1 ${font || 'var(--sans)'}`, letterSpacing: '-.03em' }}>Aa</span> : null,
    spacing: space.length ? <span className="ovb">{space.map((v, i) => <span key={i}><i style={{ width: Math.min(v * 2, 72) }} /><em>{v}</em></span>)}</span> : null,
    radius: radii.length ? <span className="ovr">{radii.map((v, i) => <span key={i}><i style={{ borderRadius: v }} /><em>{v}</em></span>)}</span> : null,
    elevation: shadows.length ? <span style={{ display: 'flex', gap: 16 }}>{shadows.map((v, i) => <i key={i} style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--page)', boxShadow: v }} />)}</span>
      : <span className="ove"><Icon name="stack" size={22} /><em>No tokens yet</em></span>,
    motion: n.motion ? <span className="ove"><Icon name="wave-sine" size={22} /><em>{durations.join(' · ') || plural(n.motion, 'token')}</em></span>
      : <span className="ove"><Icon name="wave-sine" size={22} /><em>No tokens yet</em></span>,
    components: n.components ? <span className="ovc"><span className="b1" style={{ background: primary }}>Save changes</span><span className="b2" style={{ background: quiet, color: ink }}>Cancel</span></span> : null,
    guidelines: firstGuide ? <span className="ovg"><b>{firstGuide.name}</b><span>{firstGuide.body.split(/(?<=\.)\s/)[0]}</span></span> : null
  }
  const label: Record<string, string> = { color: 'token', typography: 'token', spacing: 'token', radius: 'token', elevation: 'token', motion: 'token', components: 'component', guidelines: 'guideline' }
  // An area with no tokens yet says what the code writes out for it ("0 tokens · 9 shadows in the code", D053)
  const inCode: Partial<Record<Area, string>> = {
    elevation: code?.shadows.length ? plural(code.shadows.length, 'shadow') + ' in the code' : '',
    motion: [code?.motion.filter(m => m.kind === 'animation').length ? plural(code!.motion.filter(m => m.kind === 'animation').length, 'animation') : '', code?.motion.filter(m => m.kind === 'transition').length ? plural(code!.motion.filter(m => m.kind === 'transition').length, 'transition') : ''].filter(Boolean).join(', ').replace(/^(.+)$/, '$1 in the code').replace(/^ in the code$/, '')
  }
  const cards = shown ?? (['color', 'typography', 'spacing', 'radius', 'elevation', 'motion', 'components', 'guidelines'] as Area[])
  return <>
    {(!!pending.length || !!findings) && <><h2 className="ovs">Needs you</h2><div className="pfl ovn">{pending.map(item =>
      <div className="pfw" key={item.id}><div className="pf"><span className="pi"><Icon name="circle-dashed" size={14} /></span><b>{item.title}</b><small>Pending change · by {item.author}, {ago(item.created)}</small>
        <button className="d-btn on-window" onClick={() => onReview(item.id)}>Review</button></div></div>)}{findings}</div></>}
    <h2 className="ovs">{heading}</h2>
    <div className="ovg2">{cards.map(area => <a className="ovk" key={area} href={to ? to(area) || undefined : href({ page: 'project', id: repo.id, area })}>
      <div className="t">{empty ? <span className="ove"><Icon name={emptyIcon[area]} size={22} /><em>Nothing yet</em></span> : spec[area]}</div><b>{areas[area].title}{!!flagged?.[area] && <span className="w"><Icon name="warning" size={14} />{plural(flagged[area]!, 'finding')}</span>}</b><small>{empty ? '0' : plural(n[area] || 0, label[area])}{!n[area] && !to && inCode[area] ? ' · ' + inCode[area] : ''}{(area === 'color' || area === 'typography') && system.modes && system.modes.length > 1 && area === 'color' ? ' · ' + system.modes.length + ' modes' : ''}</small></a>)}</div>
  </>
}
export { factsLine, version }

// ---------- Project menu (caret by the project's name)
// A Library system is read-only (the server refuses writes): its menu offers Duplicate first, then what reads it.
export function ProjectMenu({ close, onRename, onSettings, onReveal, onExport, onRemove, onDuplicate }: { close: () => void; onRename: () => void; onSettings: () => void; onReveal: () => void; onExport: () => void; onRemove: () => void; onDuplicate?: () => void }) {
  const it = (icon: string, text: string, act: () => void, keys?: string) => <button className="it" onClick={() => { close(); act() }}><Icon name={icon} /><span>{text}</span>{keys && <><span className="sp" /><small>{keys}</small></>}</button>
  return <div style={{ position: 'absolute', left: 72, top: 58, zIndex: 5 }}><Popover className="d-menu" style={{ width: 220 }} close={close}>
    {onDuplicate ? <>{it('copy', 'Duplicate to edit…', onDuplicate)}<div className="sep" />{it('lock-simple', 'About this system', onSettings, '⌘,')}{it('export', 'Export…', onExport)}</>
      : <>{it('pencil-simple', 'Rename', onRename)}{it('gear-six', 'Project settings', onSettings, '⌘,')}{it('folder-simple', 'Show in Finder', onReveal)}{it('export', 'Export…', onExport)}
        <div className="sep" />{it('trash', 'Remove from Declar', onRemove)}</>}
  </Popover></div>
}

// ---------- Project settings (D041): a centered dialog, saved in the repo's system file
export function ProjectSettings({ workspace, close, saved, onAddMode, focusName, onDuplicate }: { workspace: Workspace; close: () => void; saved: (next: Workspace) => void; onAddMode: () => void; focusName?: boolean; onDuplicate?: () => void }) {
  if (onDuplicate) return <LibraryAbout workspace={workspace} close={close} onDuplicate={onDuplicate} />
  const { system, repo } = workspace
  const [name, setName] = useState(system.name)
  const [description, setDescription] = useState(system.description)
  const [contrast, setContrast] = useState<'AA' | 'AAA'>(system.contrast || 'AA')
  const [error, setError] = useState('')
  const modes = system.modes && system.modes.length ? system.modes : []
  const row = (label: string, value: ReactNode) => <div className="psr"><span>{label}</span><span className="v">{value}</span></div>
  const save = () => api.saveSettings(repo.id, { name, description, contrast }).then(next => { saved(next); close() }).catch(e => setError(e.message))
  return <Dialog title="Project settings" lede="Saved in the repo, in .declar/system.json." icon="gear-six" close={close}>
    <div className="repo"><span className="oi"><RepoTile /></span><div><b>{workspace.remote || repo.name}</b><small>{home(repo.path)} · {repo.branch}{workspace.remote ? ' · publishes as a pull request' : ''}</small></div>
      <button className="d-btn on-window" onClick={() => void api.reveal(repo.id)}>Show</button></div>
    <div className="pss">
      {row('Name', <input className="in" value={name} autoFocus={focusName} onChange={e => setName(e.target.value)} aria-label="Name" />)}
      {row('Description', <input className="in" value={description} placeholder="What this system is for" onChange={e => setDescription(e.target.value)} aria-label="Description" />)}
    </div>
    <div className="pss">
      {row('Modes', <>{modes.length ? modes.map((m, i) => i === 0 ? m + ' (default)' : m).join(', ') : 'One mode'}<button className="d-btn on-window sm" onClick={onAddMode}>Add mode</button></>)}
      {row('Contrast checks', <span className="two">{(['AA', 'AAA'] as const).map(level => <button key={level} className={contrast === level ? 'on' : ''} onClick={() => setContrast(level)}>{level}</button>)}</span>)}
    </div>
    {error && <p className="d-err">{error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button><button className="d-btn primary" disabled={!name.trim()} onClick={() => void save()}>Save</button></div>
  </Dialog>
}

// ---------- Export (D049): one dialog, from the project menu. The repo stays the source.
export function Export({ workspace, close }: { workspace: Workspace; close: () => void }) {
  const { system } = workspace
  const modes = system.modes && system.modes.length > 1 ? system.modes : []
  const [format, setFormat] = useState<'dtcg' | 'css' | 'figma'>('dtcg')
  const [mode, setMode] = useState('All')
  const pending = workspace.proposals.some(item => item.status === 'pending')
  const n = counts(workspace)
  const includes = [n.color && plural(n.color, 'color'), n.typography && plural(n.typography, 'type token'), n.spacing && n.spacing + ' spacing', n.radius && n.radius + ' radius', n.elevation && n.elevation + ' elevation', n.motion && n.motion + ' motion'].filter(Boolean).join(', ')
  const rows = [
    { id: 'dtcg' as const, title: 'DTCG JSON', line: modes.length ? `One file, ${modes.join(' and ')} as sets (DTCG 2025.10)` : 'One file (DTCG 2025.10)', mark: <Tile icon="brackets-curly" color={tileColor.tokens} /> },
    { id: 'css' as const, title: 'CSS variables', line: modes.length ? `:root for ${modes[0]}, ${modes.slice(1).map(m => `[data-theme="${m.toLowerCase()}"]`).join(', ')} for ${modes.slice(1).join(', ')}` : ':root', mark: <Tile icon="file-css" color={tileColor.code} /> },
    { id: 'figma' as const, title: 'Figma variables', line: 'One file per mode, ready for Figma’s Import', mark: <Brand name="figma-color" size={18} /> }
  ]
  const download = (name: string, data: string) => { const url = URL.createObjectURL(new Blob([data], { type: 'application/json;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
  const run = () => {
    const one = mode === 'All' ? undefined : mode
    const slug = system.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tokens'
    if (format === 'css') {
      download(slug + (one ? '.' + one.toLowerCase() : '') + '.css', writeCss(system, one))
    } else if (format === 'dtcg') {
      if (one) void exportFormat(system, 'json', one).then(text => download(slug + '.' + one.toLowerCase() + '.tokens.json', text))
      else void exportFormat(system, modes.length ? 'resolver' : 'json').then(text => download(slug + (modes.length ? '.resolver.json' : '.tokens.json'), text))
    } else for (const m of one ? [one] : modes.length ? modes : [undefined]) void exportFormat(system, 'json', m).then(text => download(slug + (m ? '.' + m.toLowerCase() : '') + '.tokens.json', text))
    close()
  }
  return <Dialog title={`Export ${system.name}`} lede={`A copy of version ${version(workspace)} for other tools. The repo stays the source.`} icon="export" close={close}>
    <div className="dlab">Format</div>
    <div className="np" role="radiogroup">{rows.map(r => <button key={r.id} role="radio" aria-checked={format === r.id} className={cx('np-o', format === r.id && 'on')} onClick={() => setFormat(r.id)}>
      <span className="oi">{r.mark}</span><div><b>{r.title}</b><small>{r.line}</small></div><span className="rd" /></button>)}</div>
    <div className="pss">
      {!!modes.length && <div className="psr"><span>Modes</span><span className="v"><span className="two">{['All', ...modes].map(m => <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m === 'All' ? (modes.length === 2 ? 'Both' : 'All') : m}</button>)}</span></span></div>}
      <div className="psr"><span>Includes</span><span className="v"><span className="in">{includes || plural(Object.keys(system.tokens).length, 'token')}</span></span></div>
    </div>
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
      {threads.length ? threads.map(item => <button key={item.id} className={cx('r', item.id === current && 'on')} onClick={() => { open(item.id); close() }}>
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
