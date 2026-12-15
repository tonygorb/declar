// Outside agents (design flow "Outside agents"): the Connect dialog, Settings' list of connected agents, and a change an agent drafted.
import { CodeBlock } from './code-block.tsx'
import { Prose } from './reply.tsx'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { cssValue, resolveToken, type Proposal, type Token } from '../../shared/system.ts'
import { stageOf } from '../../shared/changes.ts'
import { ChangeRows, CompareStage } from './changes.tsx'
import type { Workspace } from '../../shared/workspace.ts'
import type { AgentId, AgentStatus, AgentsStatus } from '../../server/agents.ts'
import { api } from '../api.ts'
import type { Project } from '../../shared/workspace.ts'
import { AgentMark, Icon, RepoTile, Tile, tileColor, type AgentName } from './icons.tsx'
import { plural } from './model.ts'
import { ago } from './pages.tsx'
import { href } from './route.ts'
import { StaleBanner } from './states.tsx'
import { ChangeBar, cx, Dialog, FloatBar, PageHead, Popover, useCompact } from './shell.tsx'

// Each agent's own install page, for "How to install" when it isn't on this computer
const installUrl: Record<AgentId, string> = { 'claude-code': 'https://code.claude.com/docs/en/setup', codex: 'https://github.com/openai/codex', grok: 'https://docs.grok.com/build' }
const lastLine = (agent: AgentStatus, forApp?: boolean) => agent.last ? 'Last call ' + ago(agent.last.at) + ': ' + agent.last.tool : forApp ? agent.how.replace(' the repo', ' your app’s folder') : agent.how

// ---------- Connect an outside agent (sc-connect-agent, -claude-code, -codex, -agent-done)
const home = (path: string) => path.replace(/^\/(Users|home)\/[^/]+/, '~')
// Connect an app (sc-connect-app, -done, -cases, D056) is the same dialog with an app folder: the agent's settings go in the app's
// folder and point at this system, so an app in any stack builds with it.
/** Connect an outside agent opens in place inside Settings › Outside agents (D064: no dialog on a dialog); Connect an app (forApp) stays a dialog (D056). */
export function ConnectDialog({ projects, initial, close, onDrafted, app: initialApp }: { projects: Project[]; initial: string; close: () => void; onDrafted: (repo: string, proposal: string) => void; app?: string }) {
  const forApp = !!initialApp
  // The agent's config goes in one repo, so the dialog names it first (Publish's repo row)
  const [repoId, setRepoId] = useState(initial)
  const [picking, setPicking] = useState(false)
  const project = projects.find(p => p.id === repoId)
  const [status, setStatus] = useState<AgentsStatus>()
  const [open, setOpen] = useState<{ id: AgentId; mode: 'confirm' | 'hand' | 'off' }>()
  // A connect that couldn't write the agent's settings: its row says why and offers the hand setup (sc-connect-agent-cases)
  const [failed, setFailed] = useState<{ id: AgentId; text: string }>()
  const [menu, setMenu] = useState<AgentId>()
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const [fold, setFold] = useState(false)
  const [app, setApp] = useState<string | undefined>(initialApp)
  const [anyway, setAnyway] = useState('')        // the app folder the person said to connect even though it has its own system
  const load = useCallback(() => api.agents(repoId, forApp ? app : undefined).then(setStatus).catch(e => setError((e as Error).message)), [repoId, app, forApp])
  useEffect(() => { setStatus(undefined); setOpen(undefined); setMenu(undefined); setFailed(undefined); void load() }, [load])
  // Waiting turns to Connected on the agent's first call, so the dialog keeps looking while an agent is set up
  const looking = forApp ? !!app && !!status?.agents.some(agent => agent.state === 'waiting') : !!status?.agents.some(agent => agent.state !== 'off')
  useEffect(() => { if (!looking) return; const timer = setInterval(() => void load(), 2500); return () => clearInterval(timer) }, [looking, load])

  const act = async (key: string, run: () => Promise<AgentsStatus>) => {
    setWorking(key); setError(''); setFailed(undefined)
    try { setStatus(await run()); setOpen(undefined); setMenu(undefined) } catch (e) {
      const text = (e as Error).message
      if (key.startsWith('on:') && text.startsWith('Couldn’t add Declar')) { setFailed({ id: key.slice(3) as AgentId, text }); setOpen(undefined) } else setError(text)
    } finally { setWorking('') }
  }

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
            <button className="it" onClick={() => { setMenu(undefined); setOpen({ id: agent.id, mode: 'off' }) }}><Icon name="x-circle" /><span>Disconnect</span></button></Popover>}</span></>
      : agent.state === 'waiting' ? <span className="cst2"><span className="d-dots"><i /><i /><i /><i /></span>Waiting for its first call</span>
      // Not installed keeps Install instead of Connect; the others still work (sc-connect-agent-cases)
      : !agent.installed ? <a className="d-btn on-window" href={installUrl[agent.id]} target="_blank" rel="noreferrer">Install</a>
      : failed?.id === agent.id ? <button className="d-btn on-window" aria-expanded={mode === 'hand'} onClick={() => setOpen(mode === 'hand' ? undefined : { id: agent.id, mode: 'hand' })}>Set up by hand</button>
      // An old Codex entry pinned to one repo (D083): its action is the hand setup, the snippet, not Connect
      : agent.other ? <button className="d-btn on-window" aria-expanded={mode === 'hand'} onClick={() => setOpen(mode === 'hand' ? undefined : { id: agent.id, mode: 'hand' })}>Set up by hand</button>
      : <button className="d-btn primary" disabled={!!working || !!agent.error || (forApp && (!app || (!!status?.app?.ownSystem && anyway !== app)))} onClick={() => setOpen(mode === 'confirm' ? undefined : { id: agent.id, mode: 'confirm' })}>{working === 'on:' + agent.id ? 'Connecting…' : 'Connect'}</button>
    const line = agent.error || (agent.state === 'off' && !agent.installed ? agent.name + ' isn’t on this Mac yet. Install it, then connect.'
      : agent.state === 'off' && agent.other ? agent.other
      : forApp && agent.state !== 'off' && status?.app ? appName + '’s ' + agent.name + ' already uses ' + systemName + '.'
      : lastLine(agent, forApp))
    // Disconnect asks in its row first: Declar removes only its own entry; drafts already in Changes stay
    const asking = mode === 'off'
    const fail = failed?.id === agent.id && !asking
    return <div className={cx('arow', mode && mode !== 'off' && 'open')} key={agent.id}>
      <div className="ah"><span className="btile"><AgentMark name={agent.name as AgentName} /></span>
        <span className="tx"><b>{agent.name}</b>{asking ? <small>Disconnect {agent.name}? It stops reading {systemName}’s system.</small>
          : fail ? <small className="afail"><Icon name="x-circle" size={12} />{failed!.text}</small> : <small>{line}</small>}</span><span className="sp" />
        <span className="art">{asking ? <><button className="d-btn quiet" onClick={() => setOpen(undefined)}>Cancel</button>
          <button className="d-btn danger" disabled={!!working} onClick={() => void act('off:' + agent.id, () => api.agentDisconnect(repoId, agent.id, forApp ? app : undefined))}>{working === 'off:' + agent.id && <span className="spn" />}Disconnect</button></> : right}</span>
        <button className={cx('d-ib xt', mode === 'hand' && 'on')} title="Set up by hand" aria-label="Set up by hand" aria-expanded={mode === 'hand'} onClick={() => setOpen(mode === 'hand' ? undefined : { id: agent.id, mode: 'hand' })}><Icon name={mode === 'hand' ? 'caret-up' : 'caret-down'} size={14} /></button></div>
      {mode === 'hand' && <div className="xbody">
        {/* Codex's entry is global (D083): it runs from anywhere */}
        <small>{agent.id === 'codex' ? 'Or run this once, from any folder' : 'Or run this in ' + folder}</small>
        {/* One line, as sc-connect-codex draws it, so Copy pastes a command that runs */}<CodeBlock className="snip sc" text={agent.manual.replace(/ \\\n\s*/g, ' ')} lang="shell" />
        {agent.state !== 'off' && <div className="xacts"><button className="d-btn quiet" disabled={!!working} onClick={() => setOpen({ id: agent.id, mode: 'off' })}>Disconnect</button></div>}</div>}
      {mode === 'confirm' && <div className="xbody">
        {agent.steps.map((step, i) => <div key={i} style={{ display: 'grid', gap: 6 }}>
          <small>{step.kind === 'install' ? 'Declar installs the declar command at ' + step.file + ', which runs it with your Node'
            : step.kind === 'write' ? 'Declar writes ' + step.file + ' in ' + place + ', as ' + agent.name + ' would'
            : 'Declar runs this in ' + folder + '. ' + agent.name + ' writes ' + step.file}</small>
          <CodeBlock className="snip sc" text={step.kind === 'run' ? step.command : step.text.trimEnd()} lang={step.kind === 'run' ? 'shell' : undefined} /></div>)}
        <div className="xacts"><button className="d-btn quiet" onClick={() => setOpen(undefined)}>Cancel</button>
          <button className="d-btn primary" disabled={!!working} onClick={() => void act('on:' + agent.id, () => api.agentConnect(repoId, agent.id, forApp ? app : undefined))}>{working === 'on:' + agent.id && <span className="spn" />}{agent.steps.length > 1 ? 'Install and connect' : 'Connect'}</button></div></div>}
    </div>
  }
  // What agents can do is a row like the agents' (#185): the same caret button on the right, down closed, up on a gray fill open
  const can = <div className={cx('arow', fold && 'open')}><div className="ah"><span className="btile"><Icon name="shield-check" size={18} /></span>
    <span className="tx"><b>What agents can do</b><small>Search, read and draft. Never apply or publish.</small></span><span className="sp" />
    <button className={cx('d-ib xt', fold && 'on')} aria-label="What agents can do" aria-expanded={fold} onClick={() => setFold(!fold)}><Icon name={fold ? 'caret-up' : 'caret-down'} size={14} /></button></div>
    {fold && <div className="xbody"><div className="cando">
      {['Search the system', 'Read any entry', 'Export it', 'Draft changes into Changes'].map(text => <span key={text}><Icon name="check" size={12} />{text}</span>)}
      <span className="no"><Icon name="x" size={12} />Apply or publish</span></div></div>}</div>
  // Keep it separate (connect-app-done, D074): the same page with the app as its row; the agent's settings go in the app's folder
  // and read this system, pinned to its version (D080). Connected apps are listed in Connect to an app.
  if (forApp) return <div className="cdpage"><p className="lede">Agents you already code with can use your system. Their drafts wait in Changes for you.</p>
    <div className="repo"><span className="oi">{status?.app ? <Tile icon="app-window" color={tileColor.repo} /> : <RepoTile />}</span>
      {status?.app ? <div><b>{status.app.name}</b><small>{status.app.shown} · its agent’s settings go here and read {systemName}</small></div> : <div><b>Your app’s folder</b><small>Its agent’s settings go here and read {systemName}</small></div>}
      <button className="d-btn on-window" onClick={() => void pickApp()}>{app ? 'Change' : 'Choose folder'}</button></div>
    {status?.app?.ownSystem && anyway !== app && <div className="d-banner"><Icon name="warning" size={14} /><span>{appName} has its own system. Its agent will use {systemName} instead.</span><span className="sp" />
      <button className="d-btn quiet" onClick={() => setApp(undefined)}>Cancel</button><button className="d-btn on-window" onClick={() => setAnyway(app!)}>Connect anyway</button></div>}
    <div className="alist" data-cdlg="1">{status ? status.agents.map(row) : <div className="d-banner"><span className="d-dots"><i /><i /><i /><i /></span><span>Looking…</span></div>}</div>
    {status && !status.command.installed && !open && <div className="d-banner"><Icon name="terminal-window" size={14} />
      <span>{status.command.exists ? 'The declar command points somewhere else.' : 'The declar command isn’t installed yet.'} Declar adds a small script that runs it with your Node, so agents opened from the Dock find it too.</span><span className="sp" />
      <button className="d-btn on-window" disabled={!!working} onClick={() => void act('install', () => api.agentsInstall(repoId))}>{working === 'install' && <span className="spn" />}{status.command.exists ? 'Update command' : 'Install command'}</button></div>}
    {can}
    {error && <p className="d-err">{error}</p>}
  </div>
  return <div className="cdpage"><p className="lede">Agents you already code with can use your system. Their drafts wait in Changes for you.</p>
    <div className="repo"><span className="oi"><RepoTile /></span>
      <div><b>{project?.title || project?.name}</b><small>{project ? home(project.path) : ''} · {status && !status.agents.some(agent => agent.state !== 'off') && repoId !== initial ? 'no outside agents yet' : 'the agent’s config goes in this repo'}</small></div>
      {projects.length > 1 && <span style={{ position: 'relative' }}><button className="d-btn on-window sq" aria-label="Change repo" aria-expanded={picking} onClick={() => setPicking(!picking)}><Icon name="caret-down" size={12} /></button>
        {picking && <Popover className="d-menu" style={{ position: 'absolute', right: 0, top: 36, width: 220, zIndex: 3 }} close={() => setPicking(false)}>
          {projects.map(p => <button key={p.id} className="it" onClick={() => { setRepoId(p.id); setPicking(false) }}><Icon name={p.id === repoId ? 'check' : 'folder-simple'} /><span>{p.title || p.name}</span></button>)}</Popover>}</span>}</div>
    <div className="alist" data-cdlg="1">{status ? status.agents.map(row) : <div className="d-banner"><span className="d-dots"><i /><i /><i /><i /></span><span>Looking at this repo…</span></div>}</div>
    {status && !status.command.installed && !open && <div className="d-banner"><Icon name="terminal-window" size={14} />
      <span>{status.command.exists ? 'The declar command points somewhere else.' : 'The declar command isn’t installed yet.'} Declar adds a small script that runs it with your Node, so agents opened from the Dock find it too.</span><span className="sp" />
      <button className="d-btn on-window" disabled={!!working} onClick={() => void act('install', () => api.agentsInstall(repoId))}>{working === 'install' && <span className="spn" />}{status.command.exists ? 'Update command' : 'Install command'}</button></div>}
    {status?.command.installed && !status.command.onPath && <div className="d-banner"><Icon name="warning" size={14} /><span>{status.command.dir.replace(/^\/(Users|home)\/[^/]+/, '~')} isn’t on this shell’s PATH. Agents started from a terminal need it there.</span></div>}
    {status && status.agents.some(agent => agent.state !== 'off') && (status.agentsMd.state === 'offer' || status.agentsMd.state === 'drafted') && <div className="d-banner"><Icon name="file-text" size={14} />
      <span>Agents read AGENTS.md first. {status.agentsMd.state === 'drafted' ? 'A line that points them to Declar is waiting in Changes.' : 'Declar can draft one line that points them to Declar. You review it, and it ships with your next Publish.'}</span><span className="sp" />
      <button className="d-btn on-window" disabled={!!working} onClick={() => { if (status.agentsMd.state === 'drafted') onDrafted(repoId, status.agentsMd.proposal!); else void (async () => { setWorking('line'); setError(''); try { onDrafted(repoId, (await api.agentsLine(repoId)).id) } catch (e) { setError((e as Error).message); setWorking('') } })() }}>{status.agentsMd.state === 'drafted' ? 'Review it' : 'Draft the line'}</button></div>}
    {can}
    {error && <p className="d-err">{error}</p>}
  </div>
}

// ---------- A change an outside agent drafted (sc-agent-draft): why, what changes, and what the agent did first
const show = (token: Token | null | undefined) => { if (!token) return ''; try { return cssValue(resolveToken({ x: token }, 'x') as Token) } catch { return '' } }
export function AgentDraft({ workspace, proposal, onDecide, checks, onRedraft }: { workspace: Workspace; proposal: Proposal; onDecide: (decision: 'apply' | 'reject') => Promise<void>; checks?: string; onRedraft: () => void }) {
  const [error, setError] = useState('')
  const origin = proposal.origin?.kind === 'agent' ? proposal.origin : undefined
  const agent = origin?.agent || proposal.author
  const compact = useCompact()
  const pending = proposal.status === 'pending'
  const decide = (d: 'apply' | 'reject') => onDecide(d).catch(e => setError((e as Error).message))
  // Apply stays off until the change is redrafted when the system moved on after it was drafted (sc-states, Out of date)
  const stale = pending && proposal.base !== workspace.revision && proposal.base !== 'empty'
  const acts = pending && <><button className="d-btn quiet" onClick={() => void decide('reject')}>Reject</button><button className={cx('d-btn primary', stale && 'is-disabled')} aria-disabled={stale} onClick={() => { if (!stale) void decide('apply') }}>Apply change</button></>
  const tokens = proposal.changes.filter(c => c.kind === 'token').length
  const stage = useMemo(() => stageOf(workspace.system, proposal, proposal.status === 'applied'), [workspace.system, proposal])
  const status = <><span className={cx('d-status', !pending && proposal.status)}>{pending ? 'Pending' : proposal.status === 'applied' ? 'Applied' : 'Rejected'}</span>
    <span className="dim">&nbsp;· from {agent}, {ago(proposal.created)}</span></>
  return <>
    <PageHead title={proposal.title} up={{ text: 'Changes', to: href({ page: 'project', id: workspace.repo.id, area: 'changes' }) }} line={stale ? <><span className="d-status stale">Out of date</span><span className="dim">&nbsp;· from {agent}, {ago(proposal.created)}</span></> : status} acts={acts || undefined} />
    {/* On a phone the actions sit in the bar, as on every change page (sc-phone-change) */}
    {compact && acts && <ChangeBar>{acts}</ChangeBar>}
    <div className="body">
      {stale && <StaleBanner onRedraft={onRedraft} />}
      {stage && (stage.now || stage.after) && <CompareStage stage={stage} applied={proposal.status === 'applied'} />}
      <div className="blk"><div className="why"><small>Why, from {agent}</small><Prose text={proposal.rationale} system={workspace.system} /></div></div>
      <div className="blk"><h2 className="s">What changes<small>{tokens === proposal.changes.length ? plural(tokens, 'token') : plural(proposal.changes.length, 'change')}</small></h2>
        <ChangeRows workspace={workspace} proposal={proposal} applied={proposal.status === 'applied'} /></div>
      <div className="via"><AgentMark name={agent as AgentName} size={14} />{agent}{agent === 'Cursor' ? ', working in Cursor,' : agent === 'Claude Code' || agent === 'Codex' || agent === 'Grok Build' ? ', working in your terminal,' : ''} {origin?.calls.length ? origin.calls.join(', ') + ', then proposed this' : 'proposed this'}. It can’t apply or publish.</div>
      {error && <p className="d-err" style={{ marginTop: 16 }}>{error}</p>}
    </div>
    <FloatBar checks={checks} />
  </>
}
