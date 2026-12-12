// Outside agents (design flow "Outside agents"): the Connect dialog, Settings' list of connected agents, and a change an agent drafted.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { cssValue, resolveToken, type Proposal, type Token } from '../../shared/system.ts'
import type { Workspace } from '../../shared/workspace.ts'
import type { AgentId, AgentStatus, AgentsStatus } from '../../server/agents.ts'
import { api } from '../api.ts'
import type { Project } from '../../shared/workspace.ts'
import { AgentMark, Icon, RepoTile, type AgentName } from './icons.tsx'
import { plural } from './model.ts'
import { ago } from './pages.tsx'
import { href } from './route.ts'
import { StaleBanner } from './states.tsx'
import { Dialog, FloatBar, PageHead, Popover, cx } from './shell.tsx'

// Each agent's own install page, for "How to install" when it isn't on this computer
const installUrl: Record<AgentId, string> = { 'claude-code': 'https://code.claude.com/docs/en/setup', codex: 'https://github.com/openai/codex', cursor: 'https://cursor.com/downloads' }
const lastLine = (agent: AgentStatus, forApp?: boolean) => agent.last ? 'Last call ' + ago(agent.last.at) + ': ' + agent.last.tool : forApp ? agent.how.replace(' the repo', ' your app’s folder') : agent.how

// ---------- Connect an outside agent (sc-connect-agent, -claude-code, -codex, -agent-done)
const home = (path: string) => path.replace(/^\/(Users|home)\/[^/]+/, '~')
// Connect an app (sc-connect-app, -done, -cases, D056) is the same dialog with an app folder: the agent's settings go in the app's
// folder and point at this system, so an app in any stack builds with it.
export function ConnectDialog({ projects, initial, close, onDrafted, forApp, onExport }: { projects: Project[]; initial: string; close: () => void; onDrafted: (repo: string, proposal: string) => void; forApp?: boolean; onExport?: () => void }) {
  // The agent's config goes in one repo, so the dialog names it first (Publish's repo row)
  const [repoId, setRepoId] = useState(initial)
  const [picking, setPicking] = useState(false)
  const project = projects.find(p => p.id === repoId)
  const [status, setStatus] = useState<AgentsStatus>()
  const [open, setOpen] = useState<{ id: AgentId; mode: 'confirm' | 'hand' }>()
  const [menu, setMenu] = useState<AgentId>()
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const [fold, setFold] = useState(false)
  const [app, setApp] = useState<string>()
  const [anyway, setAnyway] = useState('')        // the app folder the person said to connect even though it has its own system
  const [leaving, setLeaving] = useState<string>() // 'path|agent' of a connected app being disconnected, to confirm
  const load = useCallback(() => api.agents(repoId, forApp ? app : undefined).then(setStatus).catch(e => setError((e as Error).message)), [repoId, app, forApp])
  useEffect(() => { setStatus(undefined); setOpen(undefined); setMenu(undefined); void load() }, [load])
  // Waiting turns to Connected on the agent's first call, so the dialog keeps looking while an agent is set up
  const looking = forApp ? !!app && !!status?.agents.some(agent => agent.state === 'waiting') : !!status?.agents.some(agent => agent.state !== 'off')
  useEffect(() => { if (!looking) return; const timer = setInterval(() => void load(), 2500); return () => clearInterval(timer) }, [looking, load])

  const act = async (key: string, run: () => Promise<AgentsStatus>) => {
    setWorking(key); setError('')
    try { setStatus(await run()); setOpen(undefined); setMenu(undefined) } catch (e) { setError((e as Error).message) } finally { setWorking('') }
  }
  const copy = (key: string, text: string) => { void navigator.clipboard?.writeText(text).then(() => { setCopied(key); setTimeout(() => setCopied(c => c === key ? '' : c), 1600) }, () => undefined) }

  const systemName = project?.title || project?.name || ''
  const place = forApp ? 'your app’s folder' : 'the repo', folder = forApp ? 'your app’s folder' : 'the repo’s folder'
  const appName = status?.app?.name ?? ''
  const pickApp = async () => {
    setError('')
    try { const picked = await api.chooseFolder('app'); if (picked.path) { setApp(picked.path); setOpen(undefined) } } catch (e) { setError((e as Error).message) }
  }
  const row = (agent: AgentStatus) => {
    const mode = open?.id === agent.id ? open.mode : undefined
    const right = agent.state === 'connected'
      ? <><span className="cst2"><Icon name="check-circle" size={14} />Connected</span>
        <span style={{ position: 'relative' }}><button className="d-ib" aria-label="More" aria-expanded={menu === agent.id} onClick={() => setMenu(menu === agent.id ? undefined : agent.id)}><Icon name="dots-three" /></button>
          {menu === agent.id && <Popover className="d-menu" style={{ position: 'absolute', right: 0, top: 34, width: 180, zIndex: 3 }} close={() => setMenu(undefined)}>
            <button className="it" onClick={() => void act('off:' + agent.id, () => api.agentDisconnect(repoId, agent.id, forApp ? app : undefined))}><Icon name="x-circle" /><span>Disconnect</span></button></Popover>}</span></>
      : agent.state === 'waiting' ? <span className="cst2"><span className="d-dots"><i /><i /><i /><i /></span>Waiting for its first call</span>
      : !agent.installed ? (forApp ? <a className="d-btn on-window" href={installUrl[agent.id]} target="_blank" rel="noreferrer">How to install</a> : <span className="cst2"><Icon name="warning" size={14} />Not installed</span>)
      : <button className="d-btn primary" disabled={!!working || !!agent.error || (forApp && (!app || (!!status?.app?.ownSystem && anyway !== app)))} onClick={() => setOpen(mode === 'confirm' ? undefined : { id: agent.id, mode: 'confirm' })}>{working === 'on:' + agent.id ? 'Connecting…' : 'Connect'}</button>
    const line = agent.error || (agent.state === 'off' && !agent.installed ? (forApp ? agent.name + ' isn’t installed on this computer. Install it, then connect.' : agent.name + ' isn’t installed on this computer')
      : agent.state === 'off' && agent.other ? agent.other
      : forApp && agent.state !== 'off' && status?.app ? appName + '’s ' + agent.name + ' already uses ' + systemName + '.'
      : lastLine(agent, forApp))
    return <div className={cx('arow', mode && 'open')} key={agent.id}>
      <div className="ah"><span className="btile"><AgentMark name={agent.name as AgentName} /></span>
        <span className="tx"><b>{agent.name}</b><small>{line}</small></span><span className="sp" /><span className="art">{right}</span>
        <button className={cx('d-ib xt', mode === 'hand' && 'on')} title="Set up by hand" aria-label="Set up by hand" aria-expanded={mode === 'hand'} onClick={() => setOpen(mode === 'hand' ? undefined : { id: agent.id, mode: 'hand' })}><Icon name={mode === 'hand' ? 'caret-up' : 'caret-down'} size={14} /></button></div>
      {mode === 'hand' && <div className="xbody">
        <small>{agent.id === 'cursor' ? 'By hand: add this to .cursor/mcp.json in ' + place : 'By hand: run this in ' + folder}</small>
        <div className="snip sc">{agent.manual}</div>
        <div className="xacts">{agent.state !== 'off' && <button className="d-btn quiet" disabled={!!working} onClick={() => void act('off:' + agent.id, () => api.agentDisconnect(repoId, agent.id, forApp ? app : undefined))}>Disconnect</button>}
          <button className="d-btn" onClick={() => copy(agent.id, agent.manual)}><Icon name={copied === agent.id ? 'check' : 'copy'} size={14} />{copied === agent.id ? 'Copied' : 'Copy'}</button></div></div>}
      {mode === 'confirm' && <div className="xbody">
        {agent.steps.map((step, i) => <div key={i} style={{ display: 'grid', gap: 6 }}>
          <small>{step.kind === 'install' ? 'Declar installs the declar command at ' + step.file + ', which runs it with your Node'
            : step.kind === 'write' ? 'Declar writes ' + step.file + (agent.id === 'cursor' ? ' in ' + place : ' in ' + place + ', as ' + agent.name + ' would')
            : 'Declar runs this in ' + folder + '. ' + agent.name + ' writes ' + step.file}</small>
          <div className="snip sc">{step.kind === 'run' ? step.command : step.text.trimEnd()}</div></div>)}
        <div className="xacts"><button className="d-btn quiet" onClick={() => setOpen(undefined)}>Cancel</button>
          <button className="d-btn primary" disabled={!!working} onClick={() => void act('on:' + agent.id, () => api.agentConnect(repoId, agent.id, forApp ? app : undefined))}>{working === 'on:' + agent.id ? 'Connecting…' : agent.steps.length > 1 ? 'Install and connect' : 'Connect'}</button></div></div>}
    </div>
  }
  // One header in both states, so it stays where you clicked: the caret turns, the list opens under it, a second click folds it
  const can = <div className="arow"><button className={cx('xh', fold && 'open')} style={{ width: '100%' }} aria-expanded={fold} onClick={() => setFold(!fold)}>
    <span className="xcaret"><Icon name="caret-right" size={12} /></span>What agents can do: search, read and draft. Never apply or publish.</button>
    {fold && <div className="xbody"><div className="cando">
      {['Search the system', 'Read any entry', 'Export it', 'Draft changes into Changes'].map(text => <span key={text}><Icon name="check" size={12} />{text}</span>)}
      <span className="no"><Icon name="x" size={12} />Apply or publish</span></div></div>}</div>
  if (forApp) {
    const apps = status?.apps ?? []
    const key = (path: string, agent: string) => path + '|' + agent
    const appRow = (a: NonNullable<typeof status>['apps'][number]) => {
      const agentName = status?.agents.find(x => x.id === a.agent)?.name ?? a.agent
      if (!a.found) return <div className="d-banner" key={key(a.path, a.agent)}><Icon name="warning" size={14} /><span>Can’t find {a.name} in {a.shown.replace(/\/[^/]+$/, '')}. It was moved or deleted.</span><span className="sp" />
        <button className="d-btn on-window" disabled={!!working} onClick={() => void (async () => { const picked = await api.chooseFolder('app').catch(() => ({ path: undefined })); if (picked.path) void act('move', () => api.agentsAppMove(repoId, a.path, picked.path)) })()}>Find it</button>
        <button className="d-btn quiet" disabled={!!working} onClick={() => void act('move', () => api.agentsAppMove(repoId, a.path))}>Remove</button></div>
      if (leaving === key(a.path, a.agent)) return <div className="d-banner" key={key(a.path, a.agent)}><Icon name="x-circle" size={14} /><span>Disconnect {a.name}? Its agent stops reading {systemName}.</span><span className="sp" />
        <button className="d-btn quiet" onClick={() => setLeaving(undefined)}>Cancel</button>
        <button className="d-btn danger" disabled={!!working} onClick={() => void act('off:' + a.agent, () => api.agentDisconnect(repoId, a.agent, a.path).then(next => { setLeaving(undefined); return a.path === app ? next : api.agents(repoId, app) }))}>Disconnect</button></div>
      return <div className="d-banner" key={key(a.path, a.agent)}><AgentMark name={agentName as AgentName} size={14} /><span>{a.name} · {agentName} · {a.last ? 'last call ' + ago(a.last.at) + ': ' + a.last.tool : 'waiting for its first call'}</span><span className="sp" />
        <button className="d-btn danger" onClick={() => setLeaving(key(a.path, a.agent))}>Disconnect</button></div>
    }
    return <Dialog title="Connect an app" width={560} close={close}
      lede={'Pick your app’s folder and the agent that builds it. The agent reads ' + systemName + ' and uses it in whatever the app is built with.'}>
      <div className="repo"><span className="oi"><RepoTile /></span><div><b>{systemName}</b><small>{project ? home(project.path) : ''} · the system the agent builds with</small></div></div>
      <div className="repo"><span className="oi"><RepoTile /></span>
        {status?.app ? <div><b>{status.app.name}</b><small>{status.app.shown} · the agent’s settings go here</small></div> : <div><b>Your app’s folder</b><small>The agent’s settings go here; any stack works</small></div>}
        <button className="d-btn on-window" onClick={() => void pickApp()}>{app ? 'Change' : 'Choose folder'}</button></div>
      {status?.app?.ownSystem && anyway !== app && <div className="d-banner"><Icon name="warning" size={14} /><span>{appName} has its own system. Its agent will use {systemName} instead.</span><span className="sp" />
        <button className="d-btn quiet" onClick={() => setApp(undefined)}>Cancel</button><button className="d-btn on-window" onClick={() => setAnyway(app!)}>Connect anyway</button></div>}
      <div className="alist" data-cdlg="1">{status ? status.agents.map(row) : <div className="d-banner"><span className="d-dots"><i /><i /><i /><i /></span><span>Looking…</span></div>}</div>
      {status && !status.command.installed && !open && <div className="d-banner"><Icon name="terminal-window" size={14} />
        <span>{status.command.exists ? 'The declar command points somewhere else.' : 'The declar command isn’t installed yet.'} Declar adds a small script that runs it with your Node, so agents opened from the Dock find it too.</span><span className="sp" />
        <button className="d-btn on-window" disabled={!!working} onClick={() => void act('install', () => api.agentsInstall(repoId))}>{status.command.exists ? 'Update command' : 'Install command'}</button></div>}
      {!!apps.length && <><div className="dlab">Connected apps<small style={{ marginLeft: 6 }}>{systemName} · {plural(new Set(apps.map(a => a.path)).size, 'app')}</small></div>{apps.map(appRow)}</>}
      {onExport && <div className="d-banner"><Icon name="export" size={14} /><span>Prefer a file? Export {systemName} as CSS variables or DTCG JSON.</span><span className="sp" /><button className="d-btn on-window" onClick={onExport}>Export</button></div>}
      {can}
      {error && <p className="d-err">{error}</p>}
    </Dialog>
  }
  return <Dialog title="Connect an outside agent" icon="robot" width={560} close={close}
    lede="Let an agent you already use work with a project’s system. Its drafts wait in Changes for you.">
    <div className="repo"><span className="oi"><RepoTile /></span>
      <div><b>{project?.title || project?.name}</b><small>{project ? home(project.path) : ''} · the agent’s config goes in this repo</small></div>
      {projects.length > 1 && <span style={{ position: 'relative' }}><button className="d-btn on-window" aria-label="Change repo" aria-expanded={picking} onClick={() => setPicking(!picking)}><Icon name="caret-down" size={12} /></button>
        {picking && <Popover className="d-menu" style={{ position: 'absolute', right: 0, top: 36, width: 220, zIndex: 3 }} close={() => setPicking(false)}>
          {projects.map(p => <button key={p.id} className="it" onClick={() => { setRepoId(p.id); setPicking(false) }}><Icon name={p.id === repoId ? 'check' : 'folder-simple'} /><span>{p.title || p.name}</span></button>)}</Popover>}</span>}</div>
    <div className="alist" data-cdlg="1">{status ? status.agents.map(row) : <div className="d-banner"><span className="d-dots"><i /><i /><i /><i /></span><span>Looking at this repo…</span></div>}</div>
    {status && !status.command.installed && !open && <div className="d-banner"><Icon name="terminal-window" size={14} />
      <span>{status.command.exists ? 'The declar command points somewhere else.' : 'The declar command isn’t installed yet.'} Declar adds a small script that runs it with your Node, so agents opened from the Dock find it too.</span><span className="sp" />
      <button className="d-btn on-window" disabled={!!working} onClick={() => void act('install', () => api.agentsInstall(repoId))}>{status.command.exists ? 'Update command' : 'Install command'}</button></div>}
    {status?.command.installed && !status.command.onPath && <div className="d-banner"><Icon name="warning" size={14} /><span>{status.command.dir.replace(/^\/(Users|home)\/[^/]+/, '~')} isn’t on this shell’s PATH. Agents started from a terminal need it there.</span></div>}
    {status && status.agents.some(agent => agent.state !== 'off') && (status.agentsMd.state === 'offer' || status.agentsMd.state === 'drafted') && <div className="d-banner"><Icon name="file-text" size={14} />
      <span>Agents read AGENTS.md first. {status.agentsMd.state === 'drafted' ? 'A line that points them to Declar is waiting in Changes.' : 'Declar can draft one line that points them to Declar. You review it, and it ships with your next Publish.'}</span><span className="sp" />
      <button className="d-btn on-window" disabled={!!working} onClick={() => { if (status.agentsMd.state === 'drafted') onDrafted(repoId, status.agentsMd.proposal!); else void (async () => { setWorking('line'); setError(''); try { onDrafted(repoId, (await api.agentsLine(repoId)).id) } catch (e) { setError((e as Error).message); setWorking('') } })() }}>{status.agentsMd.state === 'drafted' ? 'Review it' : 'Draft the line'}</button></div>}
    {can}
    {error && <p className="d-err">{error}</p>}
  </Dialog>
}

// ---------- Settings: Outside agents (sc-settings), one row for each agent that works in a project
export function AgentsSection({ projects, onManage }: { projects: { id: string; title: string }[]; onManage: (repo: string) => void }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof api.agentsOverview>>>()
  useEffect(() => { void api.agentsOverview().then(setRows, () => setRows([])) }, [])
  if (!rows) return null
  const row = (mark: ReactNode, name: string, line: string, state: ReactNode, action: ReactNode) =>
    <div className="srow"><span className="lgt">{mark}</span><span className="tx"><b>{name}</b><small>{line}</small></span><span className="sp" />{state}{action}</div>
  return <><div className="sbox2">
    {rows.length ? rows.map(agent => {
      const first = agent.projects[0]
      const last = agent.projects.map(p => p.last).filter(Boolean).sort().at(-1)
      const names = agent.projects.map(p => p.title).join(', ')
      return row(<AgentMark name={agent.name as AgentName} />, agent.name, 'Works in ' + names + ' through MCP' + (agent.id === 'cursor' ? ' in Cursor' : ' from your terminal') + (last ? ' · last call ' + ago(last) : ''),
        agent.projects.some(p => p.state === 'connected') ? <span className="sst"><Icon name="check-circle" size={14} />Connected</span> : <span className="sst"><Icon name="clock" size={14} />Waiting</span>,
        <button className="d-btn on-window sbtn2" onClick={() => onManage(first.id)}>Manage</button>)
    }) : row(<span className="lgi"><Icon name="robot" size={18} /></span>, 'No outside agents yet', 'Claude Code, Codex or Cursor can search, read and draft in your projects through Declar',
      null, <button className="d-btn primary sbtn2" disabled={!projects.length} title={projects.length ? undefined : 'Open a project first'} onClick={() => projects[0] && onManage(projects[0].id)}>Connect an agent</button>)}
  </div>{rows.length > 0 && <div style={{ marginTop: 12 }}><button className="d-btn on-window sbtn2" disabled={!projects.length} onClick={() => projects[0] && onManage(projects[0].id)}>Connect an agent</button></div>}</>
}

// ---------- A change an outside agent drafted (sc-agent-draft): why, what changes, and what the agent did first
const show = (token: Token | null | undefined) => { if (!token) return ''; try { return cssValue(resolveToken({ x: token }, 'x') as Token) } catch { return '' } }
export function AgentDraft({ workspace, proposal, onDecide, checks, onRedraft }: { workspace: Workspace; proposal: Proposal; onDecide: (decision: 'apply' | 'reject') => Promise<void>; checks?: string; onRedraft: () => void }) {
  const [error, setError] = useState('')
  const origin = proposal.origin?.kind === 'agent' ? proposal.origin : undefined
  const agent = origin?.agent || proposal.author
  const pending = proposal.status === 'pending'
  const decide = (d: 'apply' | 'reject') => onDecide(d).catch(e => setError((e as Error).message))
  // Apply stays off until the change is redrafted when the system moved on after it was drafted (sc-states, Out of date)
  const stale = pending && proposal.base !== workspace.revision && proposal.base !== 'empty'
  const acts = pending && <><button className="d-btn quiet" onClick={() => void decide('reject')}>Reject</button><button className={cx('d-btn primary', stale && 'is-disabled')} aria-disabled={stale} onClick={() => { if (!stale) void decide('apply') }}>Apply change</button></>
  const tokens = proposal.changes.filter(c => c.kind === 'token').length
  const what = proposal.changes.map((change, i) => {
    const before = proposal.before[i]
    if (change.kind === 'modes') return { icon: 'circle-half', title: 'Modes', note: (change.value ?? []).join(', ') || 'none' }
    if (change.kind === 'code') return { icon: 'file-css', title: change.id, note: plural(change.value?.edits.length ?? 0, 'line') + ' of code' }
    const title = change.kind === 'token' ? change.id : (change.value as { name?: string } | null)?.name || (before as { name?: string } | null)?.name || change.id
    const icon = change.kind === 'token' ? 'square' : change.kind === 'component' ? 'cube' : 'book-open'
    const note = !change.value ? 'removed' : !before ? 'new ' + change.kind : change.kind === 'token' ? (show(before as Token) && show(change.value as Token) ? show(before as Token) + ' → ' + show(change.value as Token) : 'changed') : 'changed'
    return { icon, title, note }
  })
  const status = <><span className={cx('d-status', !pending && proposal.status)}>{pending ? 'Pending' : proposal.status === 'applied' ? 'Applied' : 'Rejected'}</span>
    <span className="dim">&nbsp;· from {agent}, {ago(proposal.created)}</span></>
  return <>
    <PageHead title={proposal.title} up={{ text: 'Changes', to: href({ page: 'project', id: workspace.repo.id, area: 'changes' }) }} line={stale ? <><span className="d-status stale">Out of date</span><span className="dim">&nbsp;· from {agent}, {ago(proposal.created)}</span></> : status} acts={acts || undefined} />
    <div className="body">
      {stale && <StaleBanner onRedraft={onRedraft} />}
      <div className="blk"><div className="why"><small>Why, from {agent}</small>{proposal.rationale}</div></div>
      <div className="blk"><h2 className="s">What changes<small>{tokens === proposal.changes.length ? plural(tokens, 'token') : plural(proposal.changes.length, 'change')}</small></h2>
        <div className="pfl">{what.map((w, i) => <div className="pfw" key={i}><div className="pf"><span className="pi"><Icon name={w.icon} size={14} /></span><b>{w.title}</b><small>{w.note}</small></div></div>)}</div></div>
      <div className="via"><AgentMark name={agent as AgentName} size={14} />{agent}{agent === 'Cursor' ? ', working in Cursor,' : agent === 'Claude Code' || agent === 'Codex' ? ', working in your terminal,' : ''} {origin?.calls.length ? origin.calls.join(', ') + ', then proposed this' : 'proposed this'}. It can’t apply or publish.</div>
      {error && <p className="d-err" style={{ marginTop: 16 }}>{error}</p>}
    </div>
    <FloatBar checks={checks} />
  </>
}
