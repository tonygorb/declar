import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeftRight, ArrowRight, BookOpen, Box, ChevronDown, ChevronsUpDown, CircleHelp, Component, FolderOpen, GitBranch, GitPullRequest, LayoutGrid, LibraryBig, LoaderCircle, Menu, PanelRight, Palette, Plus, Search, Settings2, Sparkles, Upload, X } from 'lucide-react'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import { api, example, isExample, isPublic, resetExample } from './api.ts'
import { Composer, ExportDialog, Help, PublishDialog, Review, Settings } from './panels.tsx'
import { Changes, Detail, Editor, Entries, Library, Overview, kindForView, views, type View } from './system-view.tsx'
import { Badge, Button, IconButton, Logo, Modal, Shortcut, Status, TextInput } from './ui.tsx'
import { searchSystem, tokenValue, writeCss, type Change, type Draft, type EntryKind, type ExportFormat, type System } from '../shared/system.ts'
import { starterSystem } from '../shared/starter.ts'
import { defaultProfile, type Boot, type Profile, type Workspace } from '../shared/workspace.ts'
import './styles.css'

const nav = [
  { id: 'overview', icon: LayoutGrid }, { id: 'tokens', icon: Palette }, { id: 'components', icon: Component }, { id: 'guidelines', icon: BookOpen }, { id: 'changes', icon: GitPullRequest }
] as const
type Dialog = 'workspace' | 'import' | 'export' | 'publish' | 'help' | 'search' | 'editor' | ''
const fileNames = { json: 'tokens.json', css: 'tokens.css', md: 'DESIGN.md' }

function downloadFile(name: string, data: string) {
  const url = URL.createObjectURL(new Blob([data], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a'); link.href = url; link.download = name; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function App() {
  const [boot, setBoot] = useState<Boot>()
  const [workspace, setWorkspace] = useState<Workspace>()
  const [profile, setProfile] = useState<Profile>(defaultProfile)
  const [view, setView] = useState<View>('overview')
  const [selected, setSelected] = useState('')
  const [review, setReview] = useState('')
  const [composer, setComposer] = useState(() => window.innerWidth > 1000)
  const [menu, setMenu] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [dialog, setDialog] = useState<Dialog>('')
  const [edit, setEdit] = useState<{ kind: EntryKind; current?: Change }>()
  const [error, setError] = useState('')
  const [reviewError, setReviewError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [toast, setToast] = useState('')
  const [busy, setBusy] = useState(false)
  const workspaceId = useRef('')
  const content = useRef<HTMLElement>(null)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const result = await api.boot()
      setBoot(result); setProfile(result.profile)
      const state = await api.workspace(result.current.id)
      workspaceId.current = state.repo.id
      setWorkspace(state)
    } catch (issue) { setLoadError((issue as Error).message) }
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    document.documentElement.dataset.theme = profile.theme
  }, [profile.theme])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 3500)
    return () => clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey)) return
      if (e.key.toLowerCase() === 'k') { e.preventDefault(); setDialog(value => value === 'search' ? '' : 'search') }
      if (e.key.toLowerCase() === 'i') { e.preventDefault(); setReview(''); setComposer(value => !value) }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  useEffect(() => { content.current?.scrollTo(0, 0) }, [view, selected])
  useEffect(() => {
    const compact = window.matchMedia('(max-width: 1000px)')
    const fit = (event: MediaQueryListEvent) => {
      if (event.matches) { setComposer(false); setReview('') }
      else setMenu(false)
    }
    compact.addEventListener('change', fit)
    return () => compact.removeEventListener('change', fit)
  }, [])

  const refresh = useCallback(() => {
    const id = workspaceId.current
    if (id) void api.workspace(id).then(state => { if (workspaceId.current === state.repo.id) setWorkspace(state) }).catch(issue => setToast(issue.message))
  }, [])
  function openDialog(value: Dialog) { setError(''); setProfileOpen(false); setDialog(value) }
  function navigate(next: View) {
    setView(next); setSelected(''); setMenu(false); setProfileOpen(false)
    if (window.innerWidth <= 1000) { setComposer(false); setReview('') }
  }
  function pick(key: string) {
    if (key.startsWith('proposal:')) {
      setReview(key.slice('proposal:'.length)); setReviewError('')
      return
    }
    if (key.startsWith('token:')) setView('tokens')
    if (key.startsWith('component:')) setView('components')
    if (key.startsWith('guideline:')) setView('guidelines')
    setSelected(key); setMenu(false)
  }
  function selectWorkspace(state: Workspace) {
    workspaceId.current = state.repo.id
    setWorkspace(state); setDialog(''); setView('overview'); setSelected(''); setReview(''); setMenu(false)
    if (!isExample(state.repo.id)) setBoot(current => current && ({ ...current, recent: [state.repo, ...current.recent.filter(repo => repo.id !== state.repo.id)].slice(0, 12) }))
  }
  const saveDraft = async (draft: Draft) => {
    if (!workspace) return
    const id = workspace.repo.id
    setBusy(true); setError('')
    try {
      const item = await api.draft(id, draft)
      if (workspaceId.current !== id) return
      setWorkspace(current => current && ({ ...current, proposals: [item, ...current.proposals] }))
      refresh(); setDialog(''); pick('proposal:' + item.id); setToast('Proposal ready for review.')
    } catch (issue) { setError((issue as Error).message) }
    finally { setBusy(false) }
  }
  async function decide(action: 'apply' | 'reject') {
    if (!workspace || !review) return
    const id = workspace.repo.id
    setBusy(true); setReviewError('')
    try {
      const state = await api.decision(id, review, action)
      if (workspaceId.current !== id) return
      setWorkspace(state); setToast(action === 'apply' ? 'Proposal applied.' : 'Proposal rejected.')
    } catch (issue) { setReviewError((issue as Error).message); refresh() }
    finally { setBusy(false) }
  }
  async function saveProfile(next: Profile) { setProfile(await api.profile(next)) }
  function openEditor(kind: EntryKind, current?: Change) { setEdit({ kind, current }); openDialog('editor') }
  function showComposer() { setReview(''); setComposer(true) }
  const uiSystem = workspace?.initialized && (workspace.repo.path === boot?.appRepo || isExample(workspace.repo.id)) ? workspace.system : starterSystem

  if (loadError) return <div className="boot"><Logo /><h1>Couldn’t open Declar</h1><Status error>{loadError}</Status><Button tone="primary" onClick={() => void load()}>Try again</Button></div>
  if (!boot || !workspace) return <div className="boot"><Logo size={42} /><LoaderCircle size={20} className="spin" /><span>Opening workspace…</span></div>
  const pending = workspace.proposals.filter(item => item.status === 'pending').length

  return <div className="app">
    <style>{writeCss(uiSystem)}</style>
    <header className="top-bar">
      <div className="top-left">
        <IconButton label="Toggle navigation" className="mobile-menu icon-button" onClick={() => setMenu(!menu)}><Menu size={19} /></IconButton>
        <button className="wordmark" onClick={() => navigate('overview')}><Logo size={27} /><span>Declar</span></button>
        <div className="top-separator" />
        <button className="workspace-switch" onClick={() => openDialog('workspace')}><FolderOpen size={15} /><span>{workspace.repo.name}</span><ChevronDown size={13} /></button>
        <span className="branch"><GitBranch size={13} />{workspace.repo.branch}</span>
      </div>
      <div className="top-actions">
        <button className="global-search" onClick={() => openDialog('search')}><Search size={15} /><span>Search anything</span><Shortcut keyName="K" /></button>
        <IconButton label="Help and shortcuts" className="top-help icon-button" onClick={() => openDialog('help')}><CircleHelp size={18} /></IconButton>
        <button className="avatar top-avatar" title="Profile menu" aria-label="Profile menu" onClick={() => setProfileOpen(!profileOpen)}>{profile.initials}</button>
        {profileOpen && <div className="profile-menu"><strong>{profile.name}</strong><small>Local profile</small><button onClick={() => navigate('settings')}><Settings2 size={15} /> Profile and settings</button><button onClick={() => openDialog('workspace')}><ArrowLeftRight size={15} /> Switch workspace</button><button onClick={() => openDialog('help')}><CircleHelp size={15} /> Help and shortcuts</button></div>}
      </div>
    </header>
    <div className={'workspace-layout' + ((review || composer) && workspace.initialized ? ' panel-open' : '')}>
      <aside className={'sidebar' + (menu ? ' is-open' : '')}>
        <button className="active-system" onClick={() => openDialog('workspace')}><span className="system-icon"><Box size={18} /></span><span><strong>{workspace.system.name}</strong><small>{isExample(workspace.repo.id) ? 'Example workspace' : 'Local workspace'}</small></span><ChevronsUpDown size={14} /></button>
        <div className="nav-group"><div className="nav-label">Workspace</div>{nav.map(({ id, icon: Icon }) => <button key={id} aria-current={view === id ? 'page' : undefined} className={view === id ? 'active' : ''} onClick={() => navigate(id)}><Icon size={17} /><span>{views[id]}</span>{id === 'changes' && pending > 0 && <em>{pending}</em>}</button>)}</div>
        <div className="nav-group library-nav"><div className="nav-label">Resources</div><button aria-current={view === 'library' ? 'page' : undefined} className={view === 'library' ? 'active' : ''} onClick={() => navigate('library')}><LibraryBig size={17} /><span>Library</span></button></div>
        <div className="sidebar-bottom"><div className="nav-group"><button aria-current={view === 'settings' ? 'page' : undefined} className={view === 'settings' ? 'active' : ''} onClick={() => navigate('settings')}><Settings2 size={17} /><span>Settings</span></button>
          <button onClick={() => openDialog('help')}><CircleHelp size={17} /><span>Help and shortcuts</span></button></div>
          <div className="sidebar-footer"><span className="status-dot" />{isExample(workspace.repo.id) ? 'Example mode' : 'Local workspace'}<code>v{boot.version}</code></div>
        </div>
      </aside>
      <main className="workspace-content" ref={content}>
        <div className="workspace-topline"><div><span>Workspace</span><span className="crumb-sep">/</span><strong>{views[view]}</strong></div><IconButton label={composer && !review ? 'Hide Ask Declar' : 'Show Ask Declar'} onClick={() => { if (review) setReview(''); else setComposer(!composer) }}><PanelRight size={17} /></IconButton></div>
        <div className="main-inner">
          {view === 'settings' ? <Settings boot={boot} profile={profile} save={saveProfile} /> :
           view === 'library' ? <Library openExample={() => selectWorkspace(example())} workspaceId={workspace.repo.id} /> :
           !workspace.initialized ? <Onboarding openExample={() => selectWorkspace(example())} busy={busy} error={error} start={async (mode, name, way) => {
             setBusy(true); setError('')
             try { const state = await api.init(workspace.repo.id, mode, name); setWorkspace(state); if (way === 'import') openDialog('import') }
             catch (issue) { setError((issue as Error).message) } finally { setBusy(false) }
           }} /> :
           view === 'overview' ? <Overview workspace={workspace} openView={navigate} pick={pick} ask={showComposer} publish={() => openDialog('publish')} doExport={() => openDialog('export')} /> :
           view === 'changes' ? <Changes proposals={workspace.proposals} pick={pick} /> :
           selected ? <Detail system={workspace.system} keyName={selected} back={() => setSelected('')} edit={change => openEditor(change.kind, change)} attach={showComposer} /> :
           <Entries key={view} system={workspace.system} kind={kindForView[view]} select={pick} add={() => openEditor(kindForView[view])} doImport={() => openDialog('import')} />}
        </div>
      </main>
      {workspace.initialized && <div className={'panel-slot' + ((!composer || review) ? ' hidden' : '')}>
        <Composer key={workspace.repo.id} workspace={workspace} profile={profile} selected={selected} close={() => setComposer(false)} openSource={pick} openProposal={id => pick('proposal:' + id)} refresh={refresh} settings={() => navigate('settings')} />
      </div>}
      {workspace.initialized && review && <div className="panel-slot"><Review proposal={workspace.proposals.find(item => item.id === review)} revision={workspace.revision} close={() => setReview('')} decide={action => void decide(action)} busy={busy} error={reviewError} /></div>}
    </div>
    {toast && <div className="toast"><Status>{toast}</Status><IconButton label="Dismiss notification" onClick={() => setToast('')}><X size={15} /></IconButton></div>}
    {dialog === 'help' && <Help close={() => setDialog('')} />}
    {dialog === 'search' && <SearchDialog system={workspace.system} close={() => setDialog('')} select={key => { setDialog(''); pick(key) }} navigate={next => { setDialog(''); navigate(next) }} />}
    {dialog === 'export' && <ExportDialog close={() => setDialog('')} download={format => { downloadFile(fileNames[format], api.export(workspace.system, format)); setDialog(''); setToast('Export downloaded.') }} />}
    {dialog === 'publish' && <PublishDialog workspace={workspace} close={() => setDialog('')} />}
    {dialog === 'import' && <ImportDialog workspace={workspace} close={() => setDialog('')} save={draft => void saveDraft(draft)} error={error} busy={busy} />}
    {dialog === 'editor' && edit && <Editor kind={edit.kind} existing={edit.current} close={() => setDialog('')} save={draft => void saveDraft(draft)} error={error} busy={busy} />}
    {dialog === 'workspace' && <WorkspacePicker boot={boot} workspace={workspace} close={() => setDialog('')} select={selectWorkspace} />}
  </div>
}

function Onboarding({ openExample, start, busy, error }: { openExample: () => void; start: (mode: 'blank' | 'starter', name: string, way?: 'import') => void; busy: boolean; error: string }) {
  const [name, setName] = useState('')
  return <div className="onboarding">
    <Logo size={45} /><h1>Set up your design system</h1><p>Start with what you have, or use Declar’s starter as a foundation.</p>
    <TextInput label="System name (optional)" value={name} onChange={setName} placeholder="My product design system" />
    <div className="onboarding-choices"><button disabled={busy} onClick={() => start('starter', name)}><Box size={21} /><span><strong>Use Declar Starter</strong><small>Start with reusable components, tokens, and guidance.</small></span><ArrowRight size={16} /></button>
      <button disabled={busy} onClick={() => start('blank', name, 'import')}><Upload size={21} /><span><strong>Import tokens</strong><small>Preview and review a DTCG JSON file.</small></span><ArrowRight size={16} /></button>
      <button disabled={busy} onClick={() => start('blank', name)}><Plus size={21} /><span><strong>Start blank</strong><small>Build a system for this repo from scratch.</small></span><ArrowRight size={16} /></button></div>
    {error && <Status error>{error}</Status>}
    <Button tone="quiet" onClick={openExample}>Explore the example <ArrowRight size={15} /></Button>
  </div>
}

function WorkspacePicker({ boot, workspace, close, select }: { boot: Boot; workspace: Workspace; close: () => void; select: (state: Workspace) => void }) {
  const [path, setPath] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function open(location: string) {
    if (busy) return
    setError(''); setBusy(true)
    try { select(await api.open(location)) } catch (issue) { setError((issue as Error).message) }
    finally { setBusy(false) }
  }
  return <Modal title="Open workspace" description="Work in a Git repository or explore the example system." close={close}>
    <div className="workspace-picker">
      {!isPublic && <><form onSubmit={e => { e.preventDefault(); void open(path) }}><TextInput label="Repository path" value={path} onChange={setPath} placeholder="/path/to/product" /><Button disabled={busy || !path.trim()} type="submit" tone="primary">Open repo</Button></form>
      <h3>Recent workspaces</h3>{[boot.current, ...boot.recent.filter(item => item.id !== boot.current.id)].map(repo => <button className="picker-row" key={repo.id} disabled={busy} onClick={() => void open(repo.path)}><FolderOpen size={18} /><span><strong>{repo.name}</strong><small>{repo.path}</small></span>{workspace.repo.id === repo.id && <Badge tone="success">Current</Badge>}<ArrowRight size={15} /></button>)}</>}
      <button className="picker-row" onClick={() => select(example())}><Box size={18} /><span><strong>Declar Starter example</strong><small>Explore a complete system and review an example proposal.</small></span><ArrowRight size={15} /></button>
      {isExample(workspace.repo.id) && <Button tone="quiet" onClick={() => select(resetExample())}>Reset example</Button>}
      {error && <Status error>{error}</Status>}
    </div>
  </Modal>
}

function ImportDialog({ workspace, close, save, busy, error }: { workspace: Workspace; close: () => void; save: (draft: Draft) => void; busy: boolean; error: string }) {
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof api.import>>>()
  const [failure, setFailure] = useState('')
  const [checking, setChecking] = useState(false)
  const [fileName, setFileName] = useState('')
  async function verify() {
    setChecking(true); setFailure('')
    try { setPreview(await api.import(workspace.repo.id, JSON.parse(text))) }
    catch (issue) { setPreview(undefined); setFailure(issue instanceof SyntaxError ? 'This file is not valid JSON.' : (issue as Error).message) }
    finally { setChecking(false) }
  }
  const tokens = Object.entries(preview?.tokens || {})
  return <Modal title="Import design tokens" description="Preview a DTCG JSON file before you propose changes." close={close}>
    <div className="dialog-form">
      <label className="file-pick"><Upload size={17} /><span>{fileName || 'Choose JSON file'}</span><input type="file" accept=".json,application/json" onChange={async e => {
        const file = e.target.files?.[0]; if (!file) return
        setPreview(undefined); setFailure('')
        if (file.size > 2 * 1024 * 1024) { setFailure('Choose a JSON file under 2 MB.'); return }
        setFileName(file.name); setText(await file.text())
      }} /></label>
      <label className="field"><span>Or paste token JSON</span><textarea rows={6} className="mono" value={text} onChange={e => { setText(e.target.value); setPreview(undefined); setFailure('') }} /></label>
      {(failure || error) && <Status error>{failure || error}</Status>}
      {preview && <div className="import-preview">
        {preview.issues.length ? <Status error>{preview.issues.join('\n')}</Status> : <Status>{tokens.length} valid {tokens.length === 1 ? 'token' : 'tokens'} · {tokens.filter(([id]) => Object.hasOwn(workspace.system.tokens, id)).length} existing values to update</Status>}
        {tokens.slice(0, 8).map(([id, token]) => <div className="token-preview" key={id}><code>{id}</code><code>{tokenValue(token)}</code></div>)}
      </div>}
    </div>
    <div className="modal-actions"><Button onClick={close}>Cancel</Button><Button onClick={() => void verify()} disabled={!text.trim() || checking}>{checking ? 'Checking…' : 'Preview import'}</Button>
      {preview && !preview.issues.length && !!tokens.length && <Button tone="primary" disabled={busy} onClick={() => save({ title: 'Import design tokens', rationale: 'Import ' + (fileName || 'reviewed DTCG JSON') + '.', changes: tokens.map(([id, value]) => ({ kind: 'token', id, value })) })}>Save proposal</Button>}
    </div>
  </Modal>
}

function SearchDialog({ system, close, select, navigate }: { system: System; close: () => void; select: (key: string) => void; navigate: (view: View) => void }) {
  const [query, setQuery] = useState('')
  const matches = searchSystem(system, query).slice(0, 15)
  const destinations = (Object.keys(views) as View[]).filter(view => views[view].toLowerCase().includes(query.toLowerCase()))
  function submit(e: FormEvent) {
    e.preventDefault()
    if (query.trim() && matches[0]) select(matches[0].kind + ':' + matches[0].id)
    else if (destinations[0]) navigate(destinations[0])
  }
  return <Modal title="Search workspace" close={close}><form className="search-dialog" onSubmit={submit}>
    <label className="search-input"><Search size={17} /><input autoFocus placeholder="Search tokens, components, and guidelines…" aria-label="Search workspace" value={query} onChange={e => setQuery(e.target.value)} /></label>
    <div className="search-results">{query.trim() && matches.map(entry => <button type="button" key={entry.kind + ':' + entry.id} onClick={() => select(entry.kind + ':' + entry.id)}><Box size={15} /><span>{entry.name}</span><small>{entry.kind}</small></button>)}
      {destinations.map(view => <button type="button" key={view} onClick={() => navigate(view)}><ArrowRight size={15} /><span>{views[view]}</span><small>Page</small></button>)}
      {!destinations.length && !matches.length && <p>No results</p>}</div><button hidden type="submit">Open first result</button>
  </form></Modal>
}

createRoot(document.getElementById('root')!).render(<App />)
