import { useEffect, useRef, useState, type FormEvent } from 'react'
import Markdown from 'react-markdown'
import { ArrowDownToLine, ArrowRight, ArrowUp, AtSign, BookOpen, Box, Check, ChevronDown, FileJson, FileText, GitBranch, Github, GitPullRequest, History, Link2, LoaderCircle, Monitor, Plus, RotateCcw, Sparkles, Square, X } from 'lucide-react'
import { searchSystem, tokenValue, type Change, type ExportFormat, type Proposal } from '../shared/system.ts'
import { providerNames } from '../shared/workspace.ts'
import type { Boot, ComposerEvent, Connections, Profile, Provider, Thread, Workspace } from '../shared/workspace.ts'
import { api, isExample, isPublic, type PublishPreview } from './api.ts'
import { Badge, Button, External, IconButton, Logo, Modal, Revision, Select, Shortcut, Status, TextInput } from './ui.tsx'

const providers = providerNames

export function Composer({ workspace, profile, selected, close, openSource, openProposal, refresh, settings }: {
  workspace: Workspace; profile: Profile; selected: string; close: () => void
  openSource: (key: string) => void; openProposal: (id: string) => void; refresh: () => void; settings: () => void
}) {
  const [list, setList] = useState<Thread[]>([])
  const [thread, setThread] = useState<Thread>()
  const [provider, setProvider] = useState<Provider>(profile.provider)
  const [prompt, setPrompt] = useState('')
  const [usingSystem, setUsingSystem] = useState(true)
  const [attached, setAttached] = useState<string[]>([])
  const [menu, setMenu] = useState<'threads' | 'attach' | ''>('')
  const [query, setQuery] = useState('')
  const [writing, setWriting] = useState(false)
  const [live, setLive] = useState('')
  const [activity, setActivity] = useState('')
  const [error, setError] = useState('')
  const [failure, setFailure] = useState('')
  const active = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const sample = isExample(workspace.repo.id)
  useEffect(() => {
    let mounted = true
    void api.threads(workspace.repo.id).then(items => {
      if (!mounted) return
      setList(items)
      if (items[0]) { setThread(items[0]); setProvider(items[0].provider) }
    }).catch(e => { if (mounted) setError(e.message) })
    return () => { mounted = false; active.current?.abort() }
  }, [workspace.repo.id])
  useEffect(() => {
    if (selected && !selected.startsWith('proposal:')) setAttached(items => items.includes(selected) ? items : [...items, selected].slice(-15))
  }, [selected])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [live, thread, activity])

  function newThread(nextProvider = provider) {
    if (writing) return
    setThread(undefined)
    setProvider(nextProvider)
    setMenu('')
    setError('')
    setFailure('')
    setLive('')
    setActivity('')
  }

  async function send(text = prompt) {
    if (!text.trim() || active.current || sample) return
    const controller = new AbortController()
    active.current = controller
    let failed = false
    setWriting(true); setLive(''); setFailure(''); setError(''); setActivity('Starting ' + providers[provider]); setPrompt(''); setMenu('')
    const update = (event: ComposerEvent) => {
      if (event.type === 'thread') {
        setThread(event.thread)
        setList(items => [event.thread, ...items.filter(item => item.id !== event.thread.id)])
      }
      if (event.type === 'delta') { setLive(value => value + event.text); setActivity('') }
      if (event.type === 'activity') setActivity(event.text)
      if (event.type === 'error') { failed = true; setError(event.text) }
      if (event.type === 'proposal') refresh()
    }
    try {
      await api.compose(workspace.repo.id, { thread: thread?.id, provider, text, useSystem: usingSystem, context: attached }, update, controller.signal)
    } catch (issue) {
      failed = true
      setError(controller.signal.aborted ? 'Stopped.' : (issue as Error).message)
    } finally {
      active.current = null
      setWriting(false); setLive(''); setActivity('')
      if (failed) { setPrompt(text); setFailure(text) }
      refresh()
    }
  }

  const entries = searchSystem(workspace.system, query).slice(0, 12)
  const entryName = (key: string) => searchSystem(workspace.system, '').find(item => item.kind + ':' + item.id === key)?.name ?? key.split(':')[1]
  return <aside className="right-panel composer" aria-label="Ask Declar">
    <div className="panel-heading"><div className="panel-title"><span className="ask-icon"><Sparkles size={16} /></span><strong>Ask Declar</strong></div><div className="panel-actions">
      <IconButton label="New thread" disabled={writing || sample} onClick={() => newThread()}><Plus size={17} /></IconButton>
      <IconButton label="Chat history" onClick={() => setMenu(menu === 'threads' ? '' : 'threads')}><History size={16} /></IconButton>
      <IconButton label="Close composer" onClick={close}><X size={18} /></IconButton>
    </div></div>
    <div className="thread-meta"><span><span className="status-dot" /> {sample ? 'Example conversation' : thread ? thread.title : 'New conversation'}</span>
      <span className="panel-provider">{providers[provider]}</span></div>
    {menu === 'threads' && <div className="composer-menu thread-menu"><strong>Recent conversations</strong>{list.length ? list.map(item => <button key={item.id} disabled={writing} onClick={() => { setThread(item); setProvider(item.provider); setMenu(''); setError(''); setFailure('') }}><History size={14} /> <span>{item.title}</span></button>) : <p>Send a message to start a thread.</p>}</div>}
    <div className="thread-body">
      {!thread?.messages.length && !writing && <div className="composer-welcome"><h2>What are you working on?</h2><p>Ask about the current system or draft a change for review.</p>
        <div className="suggestions">{[
          { label: 'Find a component', text: 'Which button should I use for saving settings?', icon: Box },
          { label: 'Look up a token', text: 'Show me the primary color token', icon: AtSign },
          { label: 'Draft a guideline', text: 'Draft a guideline for destructive actions', icon: BookOpen }
        ].map(({ label, text, icon: Icon }) => <button key={label} onClick={() => setPrompt(text)}><Icon size={15} /><span>{label}</span><ArrowRight size={14} /></button>)}</div>
      </div>}
      {thread?.messages.map((message, index) => <div className={'message ' + message.role} key={index}>
        {message.role === 'assistant' && <div className="message-author"><span className="ask-icon"><Sparkles size={13} /></span> {sample ? 'Example agent' : providers[provider]}</div>}
        <div className="prose"><Markdown>{message.text}</Markdown></div>
        {!!message.sources?.length && <div className="source-links">{message.sources.map(key => <button key={key} onClick={() => openSource(key)}><Link2 size={13} />{entryName(key)}</button>)}</div>}
        {message.proposals?.map(id => { const item = workspace.proposals.find(proposal => proposal.id === id); return <button key={id} className="message-proposal" onClick={() => openProposal(id)}><GitPullRequest size={17} /><span><strong>{item?.title || 'Design proposal'}</strong><small>{item?.status === 'applied' ? 'Applied' : item?.status === 'rejected' ? 'Rejected' : 'Review proposal'}</small></span><ArrowRight size={14} /></button> })}
      </div>)}
      {writing && <div className="message assistant"><div className="message-author"><span className="ask-icon"><Sparkles size={13} /></span>{providers[provider]}</div>{live && <div className="prose"><Markdown>{live}</Markdown></div>}{activity && <div className="run-status"><LoaderCircle size={15} className="spin" />{activity}</div>}</div>}
      {error && <Status error>{error}</Status>}
      {failure && !writing && <Button className="retry-button" onClick={() => void send(failure)}><RotateCcw size={14} /> Retry</Button>}
      <div ref={end} />
    </div>
    <div className="composer-footer">
      {sample && <div className="demo-notice">This example uses a saved conversation.</div>}
      {menu === 'attach' && <div className="composer-menu attachment-menu"><input aria-label="Find an entry to attach" placeholder="Find a token, component or guideline…" value={query} onChange={e => setQuery(e.target.value)} autoFocus />
        {entries.map(entry => <button key={entry.kind + ':' + entry.id} onClick={() => { const key = entry.kind + ':' + entry.id; setAttached(items => items.includes(key) ? items : [...items, key].slice(-15)); setMenu(''); setQuery('') }}><AtSign size={13} /><span>{entry.name}</span><small>{entry.kind}</small></button>)}
        {!entries.length && <p>No entries match.</p>}
      </div>}
      <form className="composer-input" onSubmit={e => { e.preventDefault(); void send() }}>
        <div className="context-chips">
          {usingSystem && <button type="button" className="context-chip" title="Remove system context" onClick={() => setUsingSystem(false)}><Box size={12} />{workspace.system.name}<X size={11} /></button>}
          {!usingSystem && <button type="button" className="context-chip" onClick={() => setUsingSystem(true)}><Plus size={12} /> Use system</button>}
          {attached.map(key => <button type="button" className="context-chip" key={key} title={'Remove ' + entryName(key)} onClick={() => setAttached(items => items.filter(item => item !== key))}>{entryName(key)} <X size={11} /></button>)}
        </div>
        <textarea value={prompt} onChange={e => setPrompt(e.target.value)} aria-label="Ask about your design system" placeholder={sample ? 'Explore the example above' : 'Ask about your design system…'} disabled={sample} rows={2} onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send() } }} />
        <div className="composer-controls">
          <IconButton label="Attach design-system entry" onClick={() => setMenu(menu === 'attach' ? '' : 'attach')} disabled={sample}><AtSign size={16} /></IconButton>
          <div className="provider-select"><select aria-label="Composer agent" value={provider} disabled={sample || writing} onChange={e => newThread(e.target.value as Provider)}><option value="claude">Claude Code</option><option value="codex">Codex</option></select><ChevronDown size={12} /></div>
          {writing ? <IconButton label="Stop run" className="send-button" onClick={() => { if (thread) void api.stop(workspace.repo.id, thread.id).catch(() => active.current?.abort()); else active.current?.abort() }}><Square size={13} /></IconButton> :
            <button type="submit" className="send-button" title="Send message" aria-label="Send message" disabled={sample || !prompt.trim()}><ArrowUp size={17} /></button>}
        </div>
      </form>
      {!sample && <button className="composer-settings" onClick={settings}>Agent settings <ArrowRight size={12} /></button>}
    </div>
  </aside>
}

function RevisionValue({ value, removed = false }: { value: Change['value']; removed?: boolean }) {
  if (value === null) return <p className="revision-copy">{removed ? 'Removed' : 'New entry'}</p>
  if (Array.isArray(value)) return <p className="revision-copy">Modes: {value.join(', ')}</p>
  if ('edits' in value) return <p className="revision-copy">{value.edits.length} lines of code</p>
  if ('reason' in value) return <p className="revision-copy">Kept as written: {value.reason}</p>
  if (!('type' in value) && !('name' in value)) return <p className="revision-copy">Group details</p>
  if ('type' in value) return <div className="revision-copy">
    <div className="revision-token">
      {value.type === 'color' && typeof value.value !== 'string' && <span aria-hidden="true" style={{ background: tokenValue(value) }} />}
      <code>{tokenValue(value)}</code>
    </div>
    {Object.keys(value.modes ?? {}).map(mode => <div className="revision-token" key={mode}><span>{mode}</span><code>{tokenValue(value, mode)}</code></div>)}
    {value.description && <p>{value.description}</p>}
  </div>
  return <div className="revision-copy">
    <strong>{value.name}</strong>
    {'body' in value ? <div className="prose"><Markdown>{value.body}</Markdown></div> : <>
      {value.description && <p>{value.description}</p>}
      {value.source && <p><code>{value.source}</code></p>}
      {value.story && <External href={value.story}>Open Storybook</External>}
      {value.example && <pre>{value.example}</pre>}
      {value.specimen && <p>Specimen <code>{value.specimen}</code></p>}
    </>}
  </div>
}

export function Review({ proposal, revision, openEntry, close, decide, busy, error }: {
  proposal?: Proposal; revision: string; openEntry: (key: string) => void; close: () => void; decide: (action: 'apply' | 'reject') => void; busy: boolean; error: string
}) {
  const stale = proposal?.status === 'pending' && proposal.base !== revision
  return <aside className="right-panel review-panel" aria-label="Review proposal">
    <div className="panel-heading"><div className="panel-title"><span className="ask-icon"><GitPullRequest size={16} /></span><strong>Review change</strong></div><IconButton label="Close review" onClick={close}><X size={18} /></IconButton></div>
    {proposal ? <>
      <div className="review-body">
        <Badge tone={proposal.status === 'applied' ? 'success' : 'accent'}>{proposal.status === 'pending' ? 'For review' : proposal.status === 'applied' ? 'Applied' : 'Rejected'}</Badge>
        <h2>{proposal.title}</h2><p className="review-author">Proposed by {proposal.author} · Base <Revision value={proposal.base} /></p><p>{proposal.rationale}</p>
        {proposal.changes.map((change, index) => <section className="diff-section" key={change.kind + change.id + index}>
          <h3>{proposal.before[index] && proposal.status === 'pending' && change.kind !== 'modes' ? <button onClick={() => openEntry(change.kind + ':' + change.id)}>{change.id}<ArrowRight size={14} /></button> : change.id}</h3>
          <div className="revision-side"><span>Before</span><RevisionValue value={proposal.before[index]} /></div>
          <div className="revision-side"><span>Proposed</span><RevisionValue value={change.value} removed /></div>
        </section>)}
        {stale && <Status error>The system changed since this draft. Create a new proposal against the current system.</Status>}
        {error && <Status error>{error}</Status>}
      </div>
      {proposal.status === 'pending' && <div className="review-actions"><Button onClick={() => decide('reject')} disabled={busy}>Reject</Button><Button tone="primary" onClick={() => decide('apply')} disabled={busy || stale}><Check size={16} /> Apply proposal</Button></div>}
    </> : <div className="empty-state"><h2>Proposal unavailable</h2><p>Open a proposal from Changes.</p></div>}
  </aside>
}

export function Settings({ boot, profile, save }: { boot: Boot; profile: Profile; save: (profile: Profile) => Promise<void> }) {
  const [local, setLocal] = useState(profile)
  const [connections, setConnections] = useState<Connections>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  function refresh() {
    setConnections(undefined)
    void api.connections().then(setConnections).catch(issue => setError(issue.message))
  }
  useEffect(refresh, [])
  async function submit(e: FormEvent) {
    e.preventDefault()
    try { setError(''); await save(local); setStatus('Profile saved.') }
    catch (issue) { setError((issue as Error).message) }
  }
  const connectionName = (name: keyof Connections) => {
    const item = connections?.[name]
    if (!item) return 'Checking…'
    if (isPublic) return 'Local app only'
    return item.state === 'ready' ? item.account || 'Connected' : item.state === 'unavailable' ? 'Install CLI' : 'Sign in to CLI'
  }
  return <>
    <header className="page-heading"><div><h1>Settings</h1><p>Manage your profile, appearance, and local connections.</p></div></header>
    <form className="settings-section" onSubmit={submit}>
      <div className="setting-title"><span className="avatar">{local.initials || 'LU'}</span><div><h2>Profile</h2><p>Your name appears on proposals you create.</p></div></div>
      <div className="two-fields"><TextInput label="Display name" value={local.name} onChange={name => setLocal({ ...local, name })} /><TextInput label="Initials" value={local.initials} onChange={initials => setLocal({ ...local, initials: initials.slice(0, 4) })} /></div>
      <div className="two-fields"><Select label="Appearance" value={local.theme} onChange={value => setLocal({ ...local, theme: value as Profile['theme'] })} options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
        <Select label="Default agent" value={local.provider} onChange={value => setLocal({ ...local, provider: value as Provider })} options={[{ value: 'claude', label: 'Claude Code' }, { value: 'codex', label: 'Codex' }]} /></div>
      <Button type="submit" tone="primary">Save preferences</Button>
      {status && <Status>{status}</Status>}{error && <Status error>{error}</Status>}
    </form>
    <div className="settings-section"><div className="section-heading"><div><h2>Connections</h2><p>Sign in using your provider’s local CLI.</p></div><Button onClick={refresh}><RotateCcw size={14} /> Refresh</Button></div>
      <div className="connection-list">{([{ id: 'claude', name: 'Claude Code', command: 'claude auth login' }, { id: 'codex', name: 'Codex', command: 'codex login' }, { id: 'github', name: 'GitHub', command: 'gh auth login' }] as const).map(item =>
        <div key={item.id}><span className="connection-icon">{item.id === 'github' ? <Github size={18} /> : <Sparkles size={17} />}</span><div><strong>{item.name}</strong><code>{item.command}</code></div><Badge tone={connections?.[item.id].state === 'ready' ? 'success' : 'neutral'}>{connectionName(item.id)}</Badge></div>)}</div>
    </div>
    <div className="settings-section"><div className="setting-title"><Monitor size={19} /><div><h2>Local data</h2><p>Profile, recent projects, drafts, and conversation history</p></div></div><code className="data-path">{boot.dataPath}</code><small>Declar v{boot.version}</small></div>
  </>
}

export function Help({ close }: { close: () => void }) {
  return <Modal title="Help and shortcuts" description="Declar v0.1.0" close={close}>
    <div className="help-content">
      <div><span>Search the workspace</span><Shortcut keyName="K" /></div><div><span>Toggle Ask Declar</span><Shortcut keyName="I" /></div><div><span>Send a message</span><Shortcut keyName="↵" /></div>
      <h3>Connect an external agent</h3><p>Add the Declar stdio MCP server to Claude Code, Codex, Cursor, or Grok Build. Use an absolute path to the Declar CLI and your product repo.</p>
      <pre>node /path/to/declar/server/cli.ts mcp --repo /path/to/product</pre>
      <External href="https://modelcontextprotocol.io/">Model Context Protocol documentation</External>
    </div>
  </Modal>
}

export function ExportDialog({ workspace, close, download }: { workspace: Workspace; close: () => void; download: (format: ExportFormat) => void }) {
  return <Modal title={'Export ' + workspace.system.name} description="Choose where you’ll use the approved system." close={close}>
    <div className="overview-meta"><span className="status-dot" /> Approved revision <Revision value={workspace.revision} /></div>
    <div className="export-list">{([{ format: 'json', label: 'DTCG JSON', detail: 'Design token interchange', Icon: FileJson }, { format: 'css', label: 'CSS variables', detail: 'Ready to use in web projects', Icon: Box }, { format: 'md', label: 'DESIGN.md', detail: 'Guidance for design tools and coding agents', Icon: FileText }] as const).map(item =>
      <button key={item.format} onClick={() => download(item.format)}><item.Icon size={19} /><span><strong>{item.label}</strong><small>{item.detail}</small></span><ArrowDownToLine size={16} /></button>)}</div>
  </Modal>
}

export function PublishDialog({ workspace, close }: { workspace: Workspace; close: () => void }) {
  const [preview, setPreview] = useState<PublishPreview>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState('')
  const sample = isExample(workspace.repo.id)
  function load() {
    setError(''); setBusy(true)
    void api.previewPublish(workspace.repo.id).then(setPreview).catch(e => setError(e.message)).finally(() => setBusy(false))
  }
  useEffect(() => { if (!sample) load() }, [workspace.repo.id])
  async function send() {
    if (!preview || busy) return
    setBusy(true); setError('')
    try { setUrl((await api.publish(workspace.repo.id, preview)).url) }
    catch (issue) { setError((issue as Error).message); setPreview(undefined) }
    finally { setBusy(false) }
  }
  return <Modal title="Publish to GitHub" description="Review the design system file and open a draft pull request." close={close}>
    <div className="publish-content">
      {sample && <Status>Open a local GitHub repository in Declar to publish a draft PR.</Status>}
      {busy && <p className="run-status"><LoaderCircle size={16} className="spin" /> {preview ? 'Opening draft PR…' : 'Checking GitHub repository…'}</p>}
      {error && <Status error>{error}</Status>}
      {url && <Status><External href={url}>Open draft pull request</External></Status>}
      {preview && !url && <><div className="publish-target"><Github size={18} /><strong>{preview.slug}</strong><GitBranch size={14} /><code>{preview.base}</code></div>
        <div className="publish-diff"><div><span>Current commit</span><pre>{preview.before || '(New file)'}</pre></div><div><span>Approved workspace</span><pre>{preview.after}</pre></div></div>
      </>}
    </div>
    <div className="modal-actions"><Button onClick={close}>{url ? 'Done' : 'Close'}</Button>
      {!sample && !url && (preview ? <Button tone="primary" disabled={busy || (!preview.retry && preview.before.trimEnd() === preview.after.trimEnd())} onClick={() => void send()}><GitPullRequest size={16} /> {preview.retry ? 'Resume draft PR' : 'Open draft PR'}</Button> : <Button onClick={load} disabled={busy}>Check again</Button>)}
    </div>
  </Modal>
}
