// Outside agents (design flow "Outside agents"): the Connect dialog, Settings' list of connected agents, and a change an agent drafted.
import { here, shortPath } from '../../shared/platform.ts'
import { CodeBlock } from './code-block.tsx'
import { Prose } from './reply.tsx'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { cssValue, modesOf, resolveToken, type Proposal, type Token } from '../../shared/system.ts'
import { stageOf } from '../../shared/changes.ts'
import { Compare, useScreens } from './compare.tsx'
import { ChangeRows, ColorRolesAgent, compareOf, CompareStage, useOwnMode, writeBackCounts, WriteBackRows, WriteBackTable } from './changes.tsx'
import type { Workspace } from '../../shared/workspace.ts'
import type { AgentId, AgentStatus, AgentsStatus } from '../../server/agents.ts'
import { api } from '../api.ts'
import type { Project } from '../../shared/workspace.ts'
import { AgentMark, Icon, RepoTile, Tile, tileColor, type AgentName } from './icons.tsx'
import { plural } from './model.ts'
import { ago } from './pages.tsx'
import { href } from './route.ts'
import { OldValues, StaleBanner } from './states.tsx'
import { AppliedBar, ChangeBar, cx, Dialog, FloatBar, PageHead, Popover, UndoReject, useCompact, useRowMenu } from './shell.tsx'

// Each agent's own install page, for "How to install" when it isn't on this computer
const installUrl: Record<AgentId, string> = { 'claude-code': 'https://code.claude.com/docs/en/setup', 'claude-desktop': 'https://claude.ai/download', codex: 'https://github.com/openai/codex', grok: 'https://docs.grok.com/build', opencode: 'https://opencode.ai' }
const lastLine = (agent: AgentStatus) => agent.last ? 'Last call ' + ago(agent.last.at) + ': ' + agent.last.tool : agent.how

// ---------- Connect an outside agent (sc-connect-agent, -claude-code, -codex, -agent-done)
const home = shortPath
// Connect an app (sc-connect-app, -done, -cases, D056) is the same dialog with an app folder: the agent's settings go in the app's
// folder and point at this system, so an app in any stack builds with it.
/** Connect an outside agent opens in place inside Settings › Outside agents (D064: no dialog on a dialog). Keep it separate writes
 *  the app's link file in Connect to an app (16 Dec 16:25), so this page is global only (D106). */
export function ConnectDialog({ projects, initial, close, onDrafted }: { projects: Project[]; initial: string; close: () => void; onDrafted: (repo: string, proposal: string) => void }) {
  // The agent's config goes in one repo, so the dialog names it first (Publish's repo row)
  const [repoId, setRepoId] = useState(initial)
  const [picking, setPicking] = useState(false)
  const project = projects.find(p => p.id === repoId)
  const [status, setStatus] = useState<AgentsStatus>()
  const [open, setOpen] = useState<{ id: AgentId; mode: 'hand' | 'off' }>()
  // A connect that couldn't write the agent's settings: its row says why and offers the hand setup (sc-connect-agent-cases)
  const [failed, setFailed] = useState<{ id: AgentId; text: string }>()
  const [menu, setMenu] = useState<AgentId>()
  // Right-click or long-press on a connected agent's row opens its … menu at the pointer (build questions 16 Dec 21:50)
  const [at, setAt] = useState<{ x: number; y: number }>()
  const rowMenu = useRowMenu<AgentId>((id, point) => { setMenu(id); setAt(point) })
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const [fold, setFold] = useState(false)
  const load = useCallback(() => api.agentsGlobal().then(setStatus).catch(e => setError((e as Error).message)), [])
  useEffect(() => { setStatus(undefined); setOpen(undefined); setMenu(undefined); setFailed(undefined); void load() }, [load])
  // Waiting turns to Connected on the agent's first call, so the dialog keeps looking while an agent is set up
  const looking = !!status?.agents.some(agent => agent.state !== 'off')
  useEffect(() => { if (!looking) return; const timer = setInterval(() => void load(), 2500); return () => clearInterval(timer) }, [looking, load])

  // The command by hand runs the declar script, so opening it installs the script when it isn't there yet
  const byHand = (id: AgentId, isOpen: boolean) => {
    setOpen(isOpen ? undefined : { id, mode: 'hand' })
    if (!isOpen && !status?.command.installed) api.agentsInstallGlobal().then(setStatus).catch(e => setError((e as Error).message))
  }
  const act = async (key: string, run: () => Promise<AgentsStatus>) => {
    setWorking(key); setError(''); setFailed(undefined)
    try { setStatus(await run()); setOpen(undefined); setMenu(undefined) } catch (e) {
      const text = (e as Error).message
      // Any failure to connect shows on its row, not at the page's foot (test round 7, Sam missed the sandbox's line there)
      if (key.startsWith('on:')) { setFailed({ id: key.slice(3) as AgentId, text }); setOpen(undefined) } else setError(text)
    } finally { setWorking('') }
  }

  const systemName = project?.title || project?.name || ''
  const row = (agent: AgentStatus) => {
    const mode = open?.id === agent.id ? open.mode : undefined
    const right = agent.state === 'connected'
      ? <><span className="cst2"><Icon name="check-circle" size={14} />Connected</span>
        <span style={{ position: 'relative' }}><button className="d-ib" aria-label="More" aria-expanded={menu === agent.id} onClick={() => { setAt(undefined); setMenu(menu === agent.id ? undefined : agent.id) }}><Icon name="dots-three" /></button>
          {menu === agent.id && <Popover key={at ? at.x + ',' + at.y : 'more'} className="d-menu" style={{ position: 'absolute', right: 0, top: 34, width: 180, zIndex: 3 }} close={() => { setMenu(undefined); setAt(undefined) }} at={at}>
            <button className="it" onClick={() => { setMenu(undefined); setOpen({ id: agent.id, mode: 'off' }) }}><Icon name="x-circle" /><span>Disconnect</span></button></Popover>}</span></>
      : agent.state === 'waiting' ? <span className="cst2"><span className="d-dots"><i /><i /><i /><i /></span>Waiting for its first call</span>
      // Not installed keeps Install instead of Connect; the others still work (sc-connect-agent-cases)
      : !agent.installed ? <a className="d-btn on-window" href={installUrl[agent.id]} target="_blank" rel="noreferrer">Install</a>
      // An old Codex entry pinned to one repo (D083): its action is the hand setup, the snippet, not Connect
      : agent.other ? <button className="d-btn on-window" aria-expanded={mode === 'hand'} onClick={() => byHand(agent.id, mode === 'hand')}>Set up by hand</button>
      // D106: Connect is one click (sc-settings-agents)
      : <button className="d-btn primary" disabled={!!working || !!agent.error}
        onClick={() => void act('on:' + agent.id, () => api.agentConnectGlobal(agent.id))}>{working === 'on:' + agent.id ? 'Connecting…' : 'Connect'}</button>
    const line = agent.error || (agent.state === 'off' && !agent.installed ? agent.name + ' isn’t on ' + here + ' yet. Install it, then connect.'
      : agent.state === 'off' && agent.other ? agent.other
      : lastLine(agent))
    // Disconnect asks in its row first: Declar removes only its own entry; drafts already in Changes stay
    const asking = mode === 'off'
    const fail = failed?.id === agent.id && !asking
    return <div className={cx('arow', mode && mode !== 'off' && 'open')} key={agent.id}>
      <div className={cx('ah', menu === agent.id && 'is-hover')} {...(agent.state === 'connected' ? rowMenu(agent.id) : {})}><span className="btile"><AgentMark name={agent.name as AgentName} /></span>
        <span className="tx"><b>{agent.name}</b>{asking ? <small>Disconnect {agent.name}? It stops reading your systems.</small>
          : fail ? <small className="afail"><Icon name="x-circle" size={12} />{failed!.text}</small> : <small>{line}</small>}</span><span className="sp" />
        <span className="art">{asking ? <><button className="d-btn quiet" onClick={() => setOpen(undefined)}>Cancel</button>
          <button className="d-btn danger" disabled={!!working} onClick={() => void act('off:' + agent.id, () => api.agentDisconnectGlobal(agent.id))}>{working === 'off:' + agent.id && <span className="spn" />}Disconnect</button></> : right}</span>
        <button className={cx('d-ib xt', mode === 'hand' && 'on')} title="Set up by hand" aria-label="Set up by hand" aria-expanded={mode === 'hand'} onClick={() => byHand(agent.id, mode === 'hand')}><Icon name={mode === 'hand' ? 'caret-up' : 'caret-down'} size={14} /></button></div>
      {mode === 'hand' && <div className="xbody">
        {/* Codex's entry is global (D083): it runs from anywhere. Claude Desktop's is the JSON for its config file (16 Dec 16:35) */}
        <small>{agent.label ?? 'Or run this once, from any folder'}</small>
        {/* One line, as sc-connect-codex draws it, so Copy pastes a command that runs */}{agent.lang === 'json' ? <CodeBlock className="snip sc" text={agent.manual.trimEnd()} lang="json" />
          : <CodeBlock className="snip sc" text={agent.manual.replace(/ \\\n\s*/g, ' ')} lang="shell" />}
        {agent.state !== 'off' && <div className="xacts"><button className="d-btn quiet" disabled={!!working} onClick={() => setOpen({ id: agent.id, mode: 'off' })}>Disconnect</button></div>}</div>}
    </div>
  }
  // What agents can do is a row like the agents' (#185): the same caret button on the right, down closed, up on a gray fill open
  const can = <div className={cx('arow', fold && 'open')}><div className="ah"><span className="btile"><Icon name="shield-check" size={18} /></span>
    <span className="tx"><b>What agents can do</b><small>Search, read and draft. Never apply or publish.</small></span><span className="sp" />
    <button className={cx('d-ib xt', fold && 'on')} aria-label="What agents can do" aria-expanded={fold} onClick={() => setFold(!fold)}><Icon name={fold ? 'caret-up' : 'caret-down'} size={14} /></button></div>
    {fold && <div className="xbody"><div className="cando">
      {['Search the system', 'Read any entry', 'Export it', 'Draft changes into Changes'].map(text => <span key={text}><Icon name="check" size={12} />{text}</span>)}
      <span className="no"><Icon name="x" size={12} />Apply or publish</span></div></div>}</div>
  // D106 (sc-settings-agents): every agent set up once, for every project on this Mac; no repo row, nothing written into repos
  return <div className="cdpage"><p className="lede">Agents you already code with can use your systems, in every project. Their drafts wait in Changes for you.</p>
    <div className="alist" data-cdlg="1">{status ? status.agents.map(row) : <div className="d-banner"><span className="d-dots"><i /><i /><i /><i /></span><span>Looking…</span></div>}</div>
    {can}
    {error && <p className="d-err">{error}</p>}
  </div>
}

// ---------- A change an outside agent drafted (sc-agent-draft): why, what changes, and what the agent did first
const show = (token: Token | null | undefined) => { if (!token) return ''; try { return cssValue(resolveToken({ x: token }, 'x') as Token) } catch { return '' } }
export function AgentDraft({ workspace, proposal, using, onUndo, onDecide, checks, onRedraft, onPublish }: { workspace: Workspace; /** The agent in use, by name */ using?: string; proposal: Proposal; onUndo?: () => Promise<void>; onDecide: (decision: 'apply' | 'reject') => Promise<void>; checks?: string; onRedraft: () => void; onPublish?: () => void }) {
  const [error, setError] = useState('')
  // D119: an agent's colors change carries its calls on the colors origin (sc-agent-draft)
  const roles = proposal.origin?.kind === 'color-roles' ? proposal.origin : undefined
  const origin = proposal.origin?.kind === 'agent' ? proposal.origin : roles?.calls ? { kind: 'agent' as const, agent: roles.agent ?? proposal.author, calls: roles.calls } : undefined
  const agent = origin?.agent || proposal.author
  const compact = useCompact()
  const pending = proposal.status === 'pending'
  const decide = (d: 'apply' | 'reject') => onDecide(d).catch(e => setError((e as Error).message))
  // Apply stays off until the change is redrafted when the system moved on after it was drafted (sc-states, Out of date)
  const stale = (pending && proposal.base !== workspace.revision && proposal.base !== 'empty') || (pending && !!roles?.questions.length)
  const acts = pending && <><button className="d-btn quiet" onClick={() => void decide('reject')}>Reject</button><button className={cx('d-btn primary', stale && 'is-disabled')} aria-disabled={stale} onClick={() => { if (!stale) void decide('apply') }}>Apply change</button></>
    || proposal.status === 'rejected' && onUndo && <UndoReject run={onUndo} />
  const tokens = proposal.changes.filter(c => c.kind === 'token').length
  const applied = proposal.status === 'applied'
  // The same Now and After as a change from Declar's own chat
  const screens = useScreens(compareOf(workspace, proposal, applied)), prefer = useOwnMode(workspace.system)
  // A change that edits the app's stylesheet lists its lines in the same table too (sc-reach-apply-css)
  const wrote = proposal.writeBack?.length ? proposal.writeBack : undefined
  const stage = useMemo(() => stageOf(workspace.system, proposal, applied, prefer), [workspace.system, proposal, applied, prefer])
  const status = <><span className={cx('d-status', !pending && proposal.status)}>{pending ? 'Pending' : proposal.status === 'applied' ? 'Applied' : 'Rejected'}</span>
    <span className="dim">&nbsp;· {pending || !proposal.decided ? 'from ' + agent + ', ' + ago(proposal.created) : 'from ' + agent + ' · by you, ' + ago(proposal.decided)}</span></>
  return <>
    <PageHead title={proposal.title} up={{ text: 'Changes', to: href({ page: 'project', id: workspace.repo.id, area: 'changes' }) }} line={stale ? <><span className="d-status stale">Out of date</span><span className="dim">&nbsp;· from {agent}, {ago(proposal.created)}</span></> : status} acts={acts || undefined} />
    {/* On a phone the actions sit in the bar, as on every change page (sc-phone-change) */}
    {compact && acts && <ChangeBar>{acts}</ChangeBar>}
    {compact && applied && <AppliedBar published={proposal.published} onPublish={onPublish}>{null}</AppliedBar>}
    <div className="body">
      {stale && <StaleBanner onRedraft={onRedraft} />}
      {applied && !!proposal.missed?.length && <OldValues missed={proposal.missed} modes={modesOf(workspace.system)} agent={using} />}
      {roles ? <ColorRolesAgent proposal={proposal} applied={proposal.status === 'applied'} modes={modesOf(workspace.system)} why={<div className="blk"><div className="why"><small>Why, from {agent}</small><Prose text={proposal.rationale} system={workspace.system} /></div></div>} /> : <>
      {screens ? <Compare screens={screens} applied={applied} /> : stage && (stage.now || stage.after) && <CompareStage stage={stage} applied={applied} />}
      <div className="blk"><div className="why"><small>Why, from {agent}</small><Prose text={proposal.rationale} system={workspace.system} /></div></div>
      <div className="blk"><h2 className="s">What changes<small>{wrote ? plural(tokens, 'token') + ' · ' + writeBackCounts(wrote) : tokens === proposal.changes.length ? plural(tokens, 'token') : plural(proposal.changes.length, 'change')}</small></h2>
        {wrote ? <WriteBackTable files={wrote} applied={applied} system={workspace.system} /> : <ChangeRows workspace={workspace} proposal={proposal} applied={applied} />}</div>
      {wrote && <WriteBackRows workspace={workspace} proposal={proposal} files={wrote} />}</>}
      <div className="via"><AgentMark name={agent as AgentName} size={14} />{agent}{agent === 'Cursor' ? ', working in Cursor,' : agent === 'Claude Code' || agent === 'Codex' || agent === 'Grok Build' || agent === 'OpenCode' ? ', working in your terminal,' : ''} {origin?.calls.length ? origin.calls.join(', ') + ', then proposed this' : 'proposed this'}. It can’t apply or publish.</div>
      {error && <p className="d-err" style={{ marginTop: 16 }}>{error}</p>}
    </div>
    <FloatBar checks={checks} />
  </>
}
