// States (the States audit, build questions 16 Dec 23:00: each state is a full frame in its journey): the conditions the app can reach for real, drawn as the design draws them.
// Empty, No results and All clear are one line with a mark and one action (.d-empty); everything that went wrong or
// changed is a banner with its status icon and one action (.d-banner). Never color alone: every state carries an icon and words.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { providerNames, providers, type Provider } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import type { AgentId } from '../../server/agents.ts'
import { Brand, Icon } from './icons.tsx'
import { areas, type Area } from './route.ts'
import { AreaBar } from './shell.tsx'
import { Copy } from './code-block.tsx'
import { oldRequest, plural } from './model.ts'
import type { Missed } from '../../shared/css-writeback.ts'

export const Empty = ({ icon, text, action, onAction }: { icon: string; text: ReactNode; action?: string; onAction?: () => void }) =>
  <div className="d-empty"><Icon name={icon} /><span>{text}</span><span className="sp" />{action && <button className="d-btn on-window" onClick={onAction}>{action}</button>}</div>

export const Banner = ({ icon, text, action, onAction, busy, copy }: { icon: ReactNode; text: ReactNode; action?: string; onAction?: () => void; busy?: boolean; /** What its Copy request button copies */ copy?: string }) =>
  <div className="d-banner">{typeof icon === 'string' ? <Icon name={icon} size={14} /> : icon}<span>{text}</span><span className="sp" />{action && <button className="d-btn on-window" disabled={busy} onClick={onAction}>{action}</button>}{copy && <Copy text={copy} bare className="d-btn on-window">Copy request</Copy>}</div>

// ---------- Loading: the page keeps its shape; rows fill in (sc-color-tokens-loading)
export function Loading({ id, area, view, bars }: { id: string; area: Area; view?: string; bars: boolean }) {
  const title = area === 'overview' ? '' : areas[area].title + (view === 'tokens' ? ' tokens' : '')
  return <>
    <AreaBar id={id} area={area} view={view} open={false} onArea={() => undefined} right={null} />
    <div className="d-ph"><div className="row"><h1>{title || ' '}</h1></div><p>Reading .declar/system.json</p></div>
    <div className="body" aria-busy="true" aria-label="Reading the system">{bars && <div className="skel"><i /><i /><i /><i /></div>}</div>
  </>
}

// ---------- Couldn't open: the reason in one sentence; the sidebar stays usable (sc-couldnt-open). Also an invalid system file.
export function reasonOf(message: string) {
  if (/existing Git repository|not a git repository|ENOENT|no such file/i.test(message)) return 'This folder isn’t a Git repo. Run declar open inside one.'
  return message
}
export function CouldntOpen({ message, onRetry }: { message: string; onRetry: () => void }) {
  const unreadable = message.startsWith('.declar/system.json')
  // In the middle of the page both ways, its lines balanced (sc-couldnt-open, build questions 16 Dec 23:10)
  return <div className="center couldnt"><div style={{ maxWidth: 520, textWrap: 'balance' }}>
    <b>{unreadable ? 'Couldn’t read the system file' : 'Couldn’t open Declar'}</b>
    {unreadable ? message.replace(/\.?$/, '.') + ' Fix the file in your editor, or restore it from Git. Declar changes nothing until it reads again.' : reasonOf(message)}
    <div style={{ marginTop: 12 }}><button className="d-btn" onClick={onRetry}>Try again</button></div></div></div>
}

// ---------- Engine not ready (the composer tray says it on a filled project; this banner is a blank Overview's, 23:00): not installed offers the other engine; not signed in says what to run
export function EngineBanner({ provider, connections, onSwitch, onSignIn }: {
  provider: Provider; connections?: Record<Provider, { state: string }>; onSwitch: (provider: Provider) => void; onSignIn: (tool: Provider) => void
}) {
  const state = connections?.[provider]?.state
  if (!state || state === 'ready') return null
  const name = providerNames[provider]
  // The first other agent that can run takes its place
  const other: Provider = providers.find(id => id !== provider && connections?.[id]?.state === 'ready') ?? providers.find(id => id !== provider)!
  const otherName = providerNames[other]
  const otherReady = connections?.[other]?.state === 'ready'
  if (state === 'unavailable') return <Banner icon="warning" text={name + ' isn’t installed on this computer. Install it' + (otherReady ? ', or switch to ' + otherName + '.' : '.')}
    action={otherReady ? 'Use ' + otherName : undefined} onAction={() => onSwitch(other)} />
  return <Banner icon="warning" text={name + ' isn’t signed in. Run ' + provider + ' once in a terminal, then try again.'} action="Sign in" onAction={() => onSignIn(provider)} />
}

// ---------- Out of date: the system changed since a change was drafted, so Apply is off until it is redrafted (sc-change-stale)
export function StaleBanner({ onRedraft, busy }: { onRedraft: () => void; busy?: boolean }) {
  return <div style={{ marginBottom: 24 }}><Banner icon="warning" text="The system changed since this was drafted." action="Ask Declar to redraft" onAction={onRedraft} busy={busy} /></div>
}

/** An applied change whose values didn't all reach the app's stylesheet (sc-change-applied-some): it goes once the stylesheet has them */
export function OldValues({ missed, modes, agent = providerNames.claude }: { missed: Missed[]; modes: string[]; agent?: string }) {
  const n = missed.length
  return <div style={{ marginBottom: 24 }}><Banner icon="warning" text={'Your app still has ' + plural(n, 'old value') + '. ' + agent + ' may be able to fix ' + (n === 1 ? 'this' : 'these') + ' in your code.'} copy={oldRequest(missed, modes)} /></div>
}

// ---------- What the open page watches (an agent at work: sc-overview-agent): the service answering, the system file on disk, an agent at work
type Pulse = { revision: string; stamp?: string; problem?: string; agents: { id: string; name: string; recent: number; tool: string }[] }
export type Watch = { offline: boolean; problem?: string; stamp?: string; changed: boolean; agents: Pulse['agents']; retry: () => void; reloaded: () => void }
const every = 3000

export function useWatch(repoId: string, revision: string | undefined, active: boolean): Watch {
  const [state, setState] = useState<{ offline: boolean; problem?: string; seen?: string; stamp?: string; tick: number; agents: Pulse['agents'] }>({ offline: false, tick: 0, agents: [] })
  const [changed, setChanged] = useState(false)
  const last = useRef('')
  const poll = useCallback(async () => {
    try {
      const res = await fetch('/api/workspace/' + repoId + '/pulse')
      if (!res.headers.get('content-type')?.includes('application/json')) throw new Error('gone')
      const data = await res.json()
      if (!res.ok) setState(current => ({ offline: false, problem: data.error, tick: current.tick + 1, agents: [] }))
      else {
        const pulse = data as Pulse
        setState(current => ({ offline: false, problem: pulse.problem, seen: pulse.revision, stamp: pulse.stamp, tick: current.tick + 1, agents: pulse.agents }))
      }
    } catch { setState(current => ({ ...current, offline: true })) }
  }, [repoId])
  useEffect(() => {
    if (!active) return
    void poll()
    const timer = setInterval(() => { if (!document.hidden) void poll() }, every)
    const show = () => { if (!document.hidden) void poll() }
    document.addEventListener('visibilitychange', show)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', show) }
  }, [active, poll])
  // A revision that differs from the loaded one on two looks in a row is a change made outside Declar; one look can be Declar's own write arriving.
  useEffect(() => {
    if (!revision || !state.seen || state.problem) { setChanged(false); last.current = ''; return }
    if (state.seen === revision) { setChanged(false); last.current = ''; return }
    if (last.current === state.seen) setChanged(true)
    last.current = state.seen
  }, [state.tick, state.seen, state.problem, revision])
  return { offline: state.offline, problem: state.problem, stamp: state.stamp, changed, agents: state.agents, retry: () => void poll(), reloaded: () => { setChanged(false); last.current = '' } }
}

// At the top of the page, above its bar: one notice at a time, the most important first
export function Notices({ repoId, watch, onReload }: { repoId: string; watch: Watch; onReload: () => Promise<unknown> | void }) {
  const [busy, setBusy] = useState(false)
  let note: ReactNode = null
  if (watch.offline) note = <Banner icon="x-circle" text="Declar stopped answering. Everything you applied is saved in the repo." action="Try again" onAction={watch.retry} />
  else if (watch.changed) note = <Banner icon="arrows-clockwise" text="The system file changed on disk. Reload to see it." action="Reload" busy={busy}
    onAction={() => { setBusy(true); void Promise.resolve(onReload()).finally(() => { setBusy(false); watch.reloaded() }) }} />
  if (!note) return null
  return <div className="d-notice" role="status" data-repo={repoId}>{note}</div>
}

export const disconnect = (repoId: string, agent: string) => api.agentDisconnect(repoId, agent as AgentId)

// ---------- An outside agent at work: on the Overview, above Needs you (sc-overview-agent, build questions 16 Dec 23:00)
export function AgentAtWork({ watch, onDisconnect }: { watch: Watch; onDisconnect: (agent: string) => void }) {
  const agent = watch.agents[0]
  if (!agent) return null
  const drafting = /^propose/.test(agent.tool)
  return <div style={{ marginBottom: 'var(--space-6)' }}><Banner icon={<Icon name="robot" size={14} />} action="Disconnect" onAction={() => onDisconnect(agent.id)}
    text={<><span className="d-dots"><i /><i /><i /><i /></span> {agent.name} is {drafting ? 'drafting a change' : 'reading the system'}: {agent.recent === 1 ? '1 call' : agent.recent + ' calls'} so far</>} /></div>
}
