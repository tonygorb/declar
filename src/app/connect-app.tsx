// Connect to an app (D074 as revised 13 Dec 11:55, D080; frames connect-app, connect-app-cases): pick the app, then where the
// system lives from now on. Move it into the app opens a pull request there; Keep it separate goes on to Settings › Outside agents,
// where the app's agent connects. Connected apps sit under the choices (build questions: inside Connect an app), each on the
// version its .declar/link.json pins, with Update (a pull request in the app) and Disconnect.
import { useCallback, useEffect, useState } from 'react'
import type { HomeApp, HomeState } from '../../server/home.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { AgentMark, Icon, RepoTile, Tile, tileColor, type AgentName } from './icons.tsx'
import { plural } from './model.ts'
import { CloneDialog, SourceRow, useRepoChoice } from './source.tsx'
import { Dialog, cx } from './shell.tsx'

const home = (path: string) => path.replace(/^\/(Users|home)\/[^/]+/, '~')
const agentNames: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex', grok: 'Grok Build' }

/** The header line of a system kept in its own folder (project-menu-blank, design answer 13 Dec 12:45). */
export function homeLine(state: HomeState | undefined, version: number) {
  if (!state?.standalone) return undefined
  return 'Version ' + version + ' · ' + (state.moving ? 'Moving into ' + state.moving.name + ' · ' + (state.moving.url ? 'pull request open' : 'change waiting in ' + state.moving.name) : state.apps.length ? plural(new Set(state.apps.map(a => a.path)).size, 'app') : 'not used by an app yet')
}

export function ConnectApp({ workspace, thread, close, onSeparate, onMoved, onExport, onChange }: {
  workspace: Workspace; thread?: string; close: () => void; onSeparate: (app: string) => void; onMoved: (project: string) => void; onExport: () => void
  /** A move into an app that has tokens drafted its change in the app's project (D077): open that change page */
  onChange: (project: string, proposal: string) => void
}) {
  const id = workspace.repo.id
  const name = workspace.system.name || workspace.repo.name
  const choice = useRepoChoice()
  const [state, setState] = useState<HomeState>()
  const [how, setHow] = useState<'move' | 'separate'>('move')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [leaving, setLeaving] = useState<string>()
  const load = useCallback(() => api.home(id).then(next => { if (next.moved) onMoved(next.moved); else setState(next) }, e => setError((e as Error).message)), [id])
  useEffect(() => { void load() }, [load])
  // While a pull request is open, look again now and then: a merge moves the project, a close brings the choices back
  const open = !!state?.moving || !!state?.apps.some(a => a.update)
  useEffect(() => { if (!open) return; const timer = setInterval(() => void load(), 10000); return () => clearInterval(timer) }, [open, load])
  // Move in is off (another app uses the system, or changes wait): Keep it separate is the only choice
  useEffect(() => { if (state?.moveOff) setHow('separate') }, [state?.moveOff])

  if (choice.cloning) return <CloneDialog close={() => choice.setCloning(false)} onDone={choice.cloned} />
  const app = choice.repo
  const appName = app?.name ?? 'your app'
  const act = async (key: string, run: () => Promise<unknown>) => {
    setBusy(key); setError('')
    try { await run(); await load() } catch (e) { setError((e as Error).message) } finally { setBusy('') }
  }
  const go = () => {
    if (!app) return
    if (how === 'separate') return onSeparate(app.path)
    void act('move', async () => { const next = await api.moveIn(id, app.path, thread); if (next.moving?.change) onChange(next.moving.change.project, next.moving.change.proposal) })
  }
  const row = (a: HomeApp) => {
    const key = a.path + '|' + a.agent
    const agentName = agentNames[a.agent] ?? a.agent
    if (!a.found) return <div className="d-banner" key={key}><Icon name="warning" size={14} /><span>Can’t find {a.name} in {a.shown.replace(/\/[^/]+$/, '')}. It was moved or deleted.</span><span className="sp" />
      <button className="d-btn on-window" disabled={!!busy} onClick={() => void (async () => { const picked = await api.chooseFolder('app').catch(() => ({ path: undefined })); if (picked.path) void act('find', () => api.agentsAppMove(id, a.path, picked.path)) })()}>Find it</button>
      <button className="d-btn quiet" disabled={!!busy} onClick={() => void act('find', () => api.agentsAppMove(id, a.path))}>Remove</button></div>
    if (leaving === key) return <div className="d-banner" key={key}><Icon name="x-circle" size={14} /><span>Disconnect {a.name}? Its agent stops reading {name}.</span><span className="sp" />
      <button className="d-btn quiet" onClick={() => setLeaving(undefined)}>Cancel</button>
      <button className="d-btn danger" disabled={!!busy} onClick={() => void act('off', () => api.agentDisconnect(id, a.agent as never, a.path)).then(() => setLeaving(undefined))}>Disconnect</button></div>
    const pinned = a.pinned ?? state!.version
    const behind = pinned < state!.version
    return <div className="d-banner" key={key}><AgentMark name={agentName as AgentName} size={14} />
      <span>{a.name} · {agentName} · {a.update ? 'Updating to version ' + a.update.version + ' · pull request open' : 'on version ' + pinned + (behind ? ', ' + name + ' is at ' + state!.version : '')}</span><span className="sp" />
      {a.update ? <a className="d-btn on-window" href={a.update.url} target="_blank" rel="noreferrer"><Icon name="arrow-square-out" size={14} />Open on GitHub</a>
        : behind && <button className="d-btn on-window" disabled={!!busy} onClick={() => void act('update:' + key, () => api.appUpdate(id, a.path))}>{busy === 'update:' + key ? 'Opening…' : 'Update'}</button>}
      <button className="d-btn danger" onClick={() => setLeaving(key)}>Disconnect</button></div>
  }
  const apps = state?.apps ?? []
  const moving = state?.moving
  return <Dialog title={'Connect ' + name + ' to an app'} icon="app-window" close={close}
    lede={'Your app’s repo, on this Mac or on GitHub. Then choose where ' + name + ' lives from now on.'}>
    {moving ? <>
      <div className="repo"><span className="oi"><RepoTile /></span><div><b>{moving.name}</b><small>Moving into {moving.name} · {moving.url ? 'pull request open' : 'change waiting in ' + moving.name}</small></div>
        {moving.url ? <a className="d-btn on-window" href={moving.url} target="_blank" rel="noreferrer"><Icon name="arrow-square-out" size={14} />Open on GitHub</a>
          : moving.change && <button className="d-btn on-window" onClick={() => onChange(moving.change!.project, moving.change!.proposal)}>Open the change</button>}</div>
      <p className="pnote2">After it merges, this project is {moving.name}’s.</p>
    </> : <>
      <SourceRow choice={choice} app />
      <div className="np" role="radiogroup">
        <button role="radio" aria-checked={how === 'move'} disabled={!!state?.moveOff} className={cx('np-o', how === 'move' && 'on')} onClick={() => setHow('move')}>
          <span className="oi"><Tile icon="arrow-square-in" color={tileColor.repo} /></span><div><b>Move it into {appName}</b><small>{state?.moveOff ?? 'Only ' + appName + ' uses it; it joins ' + appName + '’s repo'}</small></div><span className="rd" /></button>
        <button role="radio" aria-checked={how === 'separate'} className={cx('np-o', how === 'separate' && 'on')} onClick={() => setHow('separate')}>
          <span className="oi"><Tile icon="squares-four" color={tileColor.repo} /></span><div><b>Keep it separate</b><small>Several apps share it from {home(workspace.repo.path)}</small></div><span className="rd" /></button>
      </div>
      {how === 'move' && <p className="pnote2">Declar opens a pull request in {appName} that adds .declar/system.json. After it merges, this project is {appName}’s.</p>}
      {how === 'separate' && <div className="d-banner"><Icon name="export" size={14} /><span>Prefer a file? Export {name} as CSS variables or DTCG JSON.</span><span className="sp" /><button className="d-btn on-window" onClick={onExport}>Export</button></div>}
    </>}
    {!!apps.length && <><div className="dlab">Connected apps<small style={{ marginLeft: 6 }}>{name} · {plural(new Set(apps.map(a => a.path)).size, 'app')} · version {state!.version}</small></div>{apps.map(row)}</>}
    {(error || choice.error) && <p className="d-err">{error || choice.error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>{moving ? 'Close' : 'Cancel'}</button>
      {!moving && <button className="d-btn primary" disabled={!app || !!busy || (how === 'move' && !!state?.moveOff)} onClick={go}>
        {busy === 'move' ? 'Opening pull request…' : how === 'move' ? 'Move into ' + appName : 'Connect ' + appName}</button>}</div>
  </Dialog>
}
