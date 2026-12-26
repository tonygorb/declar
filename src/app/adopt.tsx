// Import from code (build step 6), from the design: the import thread in the conversation (steps, the ask
// before Declar runs anything, a labeled Stop, questions only where Declar can't decide), the project's Screens (every
// captured page with its findings, one capture marked with what it uses) and the import's own proposal page.
import { Copy, DiffCode } from './code-block.tsx'
import { ago } from './pages.tsx'
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Capture, ImportRow, ImportRun } from '../../server/adopt.ts'
import type { reviewOf, ScreenState } from '../../server/review.ts'
import { applyChanges, type Proposal, type System } from '../../shared/system.ts'
import { changeTail, importCounts, list, modeValue, statusOf } from '../../shared/changes.ts'
import { listed, providerNames, type Provider, type Thread, type Workspace } from '../../shared/workspace.ts'
import { leftOut, pagesIn, skippedIn } from '../../shared/left-out.ts'
import { api, request } from '../api.ts'
import './adopt.css'
import './review.css'
import { ChangeCard, earlierDay } from './conversation.tsx'
import { Icon } from './icons.tsx'
import { css, duration, plural, totalsAfter, underPage, writesNote } from './model.ts'
import { href } from './route.ts'
import { AppliedBar, ChangeBar, Dialog, FloatBar, Mark, PageHead, UndoReject, Popover, cx, toast, useCompact, useDiscard } from './shell.tsx'
import { PreviewTile } from './library.tsx'
import { TokenName } from './areas-parts.tsx'
import { Banner, Empty } from './states.tsx'
import { WorkStage } from './references.tsx'

export type ImportDetail = {
  proposal: string; status: Proposal['status']; modes: string[]; newModes: string[]; source: ImportRun['source']
  counts: { modeColors: number; colors: number; newColors: number; changedColors: number; keptColors: number; distinctColors: number; typeTokens: number; fontSizes: number; radii: number; radiusTokens: number; tokens: number }
  areas: { area: string; rows: ImportRow[] }[]
}
const scope = (id: string) => '/api/workspace/' + id
/** Each capture's review state and the commits since the last capture (D103, server/review.ts) */
export type ReviewInfo = ReturnType<typeof reviewOf>
export const importApi = {
  get: (id: string) => request<{ run: ImportRun | null; /** Who writes the components’ examples, when the card can ask for them too */ writer?: string; detail?: ImportDetail; review?: ReviewInfo }>(scope(id) + '/import'),
  start: (id: string) => request<ImportRun>(scope(id) + '/import-start', {}),
  answer: (id: string, input: { choice: 'run' | 'url' | 'skip' | 'install'; url?: string; remember?: boolean; script?: string; /** The card said that a copy runs for the components too */ components?: true }) => request<ImportRun>(scope(id) + '/import-answer', input),
  stop: (id: string) => request<ImportRun>(scope(id) + '/import-stop', {}),
  add: (id: string, url: string, name: string) => request<ImportRun>(scope(id) + '/screen-add', { url, ...(name.trim() ? { name } : {}) }),
  retry: (id: string, capture: string) => request<ImportRun>(scope(id) + '/import-retry', { id: capture }),
  remove: (id: string, capture: string) => request<{ run: ImportRun; name: string; path: string }>(scope(id) + '/screen-remove', { id: capture }),
  restore: (id: string, path: string) => request<ImportRun>(scope(id) + '/screen-restore', { path }),
  again: (id: string, thread?: string, behind?: boolean) => request<ImportRun>(scope(id) + '/import-again', { ...(thread ? { thread } : {}), ...(behind ? { behind } : {}) }),
  signIn: (id: string, done?: boolean) => request<ImportRun>(scope(id) + '/import-signin', done ? { done } : {}),
  question: (id: string, question: string, answer: string) => request<ImportRun>(scope(id) + '/import-question', { id: question, answer }),
  scan: (id: string) => request<{ file?: string; tokens: number; colors: number; dev?: string }>(scope(id) + '/scan')
}
const busy = (run?: ImportRun | null) => run?.status === 'starting' || run?.status === 'capturing'
export const captureSrc = (repo: string, item: Capture, run: ImportRun) => scope(repo) + '/capture?file=' + item.file + '&v=' + encodeURIComponent(run.finished || run.started)

// ---------- State: the last import run of this project, polled while Declar works
export function useImport(workspace: Workspace | undefined, show: (thread: Thread) => void, refresh: () => void, current?: string) {
  const repo = workspace?.repo.id
  const [run, setRun] = useState<ImportRun | null>()
  const [detail, setDetail] = useState<ImportDetail>()
  const [writer, setWriter] = useState<string>()
  const [review, setReview] = useState<ReviewInfo>()
  const [error, setError] = useState('')
  const shown = useRef('')
  const load = useCallback(async () => {
    if (!repo || repo === 'example') return
    try { const next = await importApi.get(repo); setRun(next.run); setWriter(next.writer); setDetail(next.detail); setReview(next.review) } catch (e) { setError((e as Error).message) }
  }, [repo])
  useEffect(() => { setRun(undefined); setWriter(undefined); setDetail(undefined); setReview(undefined); void load() }, [load])
  // Commits made outside Declar are noticed when the project opens or the page regains focus (D103), not by a file watcher
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') void load() }
    window.addEventListener('focus', again); document.addEventListener('visibilitychange', again)
    return () => { window.removeEventListener('focus', again); document.removeEventListener('visibilitychange', again) }
  }, [load])
  // A decision changes the run too (Apply closes an open screens question, design answer 13 Dec 23:17): a waiting run is read
  // again whenever the project's record changes, so no answered question stays drawn as open
  const revision = workspace?.revision
  useEffect(() => { if (run && !busy(run)) void load() }, [revision]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!busy(run)) return
    const timer = setInterval(() => void load(), 900)
    return () => clearInterval(timer)
  }, [run, load])
  // When a run ends, its change and its thread's reply are on the server: bring them in
  const status = run?.status
  useEffect(() => { if (status === 'done' || status === 'stopped') refresh() }, [status, refresh])
  const open = useCallback(async (id: string) => {
    if (!repo || shown.current === id) return
    shown.current = id
    const thread = (await api.threads(repo)).find(t => t.id === id)
    if (thread) show(thread)
  }, [repo, show])
  // A run that's waiting or working shows its thread in the conversation
  // Capture again never reopens the import's conversation: its questions go to the one open when it began (design answer, 13 Dec 18:46)
  const waitingOn = run && (busy(run) || run.status === 'asking' || run.status === 'wont-start') ? run.recapture?.thread ?? run.thread : ''
  useEffect(() => { if (waitingOn) void open(waitingOn) }, [waitingOn, open])
  // Capture again's closing line: the conversation it was added to, when it's still the one open, shows it
  const line = run?.recapture?.line && run.recapture.thread + run.finished
  const recaptureThread = run?.recapture?.thread
  useEffect(() => {
    if (!line || !repo || current !== recaptureThread) return
    void api.threads(repo).then(list => { const thread = list.find(t => t.id === recaptureThread); if (thread) show(thread) })
  }, [line]) // eslint-disable-line react-hooks/exhaustive-deps
  const act = (promise: Promise<unknown>) => promise.then(() => { setError(''); return load() }, e => setError((e as Error).message))
  return {
    run, writer, detail, review, error, load,
    start: async () => { if (!repo) return; setError(''); try { const next = await importApi.start(repo); setRun(next); shown.current = ''; await open(next.thread); refresh(); await load() } catch (e) { setError((e as Error).message) } },
    answer: (input: Parameters<typeof importApi.answer>[1]) => repo && act(importApi.answer(repo, input)),
    stop: () => repo && act(importApi.stop(repo)),
    retry: (capture: string) => repo && act(importApi.retry(repo, capture)),
    signIn: (done?: boolean) => repo && act(importApi.signIn(repo, done)),
    again: (thread?: string, behind?: boolean) => repo && act(importApi.again(repo, thread, behind)),
    question: (id: string, answer: string) => repo && act(importApi.question(repo, id, answer).then(refresh)),
    open
  }
}
export type ImportState = ReturnType<typeof useImport>

const elapsed = (from: string, to?: string) => duration(Math.max(1, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 1000)))
function useTick(on: boolean) {
  const [, set] = useState(0)
  useEffect(() => { if (!on) return; const t = setInterval(() => set(n => n + 1), 1000); return () => clearInterval(t) }, [on])
}
/** A path breaks after its slashes, never inside a file name (a long token file path in a 360px conversation) */
const breakable = (text: string) => text.split('/').flatMap((part, i, all) => i < all.length - 1 ? [part + '/', <wbr key={i} />] : [part])
const Steps = ({ steps }: { steps: ImportRun['steps'] }) => <ul className="d-steps">{steps.map((step, i) =>
  <li key={i} className={step.bad ? 'bad' : undefined}><Icon name={step.bad ? 'x' : 'check'} size={12} /><span title={step.text}>{breakable(step.text)}</span><span className="v" title={step.value}>{step.value}</span></li>)}</ul>

// ---------- The import thread, in the conversation
export function ImportThread({ state, workspace, shown, onReview, onReject, again, agent, tail }: { /** Who a request to copy is for */ agent?: Provider; state: ImportState; workspace: Workspace; shown?: string; onReview: (id: string) => void; onReject: (id: string) => void; again?: boolean
  /** What was said after the import's own turns (D100: "Applied, as version 1." and "Checked it: …"), drawn as the conversation draws it */
  tail?: ReactNode }) {
  // The import's own conversation shows the run as it was before any Capture again; Capture again's shows only its cards
  const run = state.run?.recapture && !again ? { ...state.run, ...state.run.recapture.history } : state.run
  useTick(busy(run))
  const compact = useCompact()
  const [url, setUrl] = useState<string>()
  const [remember, setRemember] = useState(false)
  const [pick, setPick] = useState<string>()
  const [skipped, setSkipped] = useState(false)
  const [open, setOpen] = useState(false)
  const [log, setLog] = useState(false)
  if (!run) return null
  const proposal = workspace.proposals.find(p => p.id === run.proposal)
  const waiting = run.status === 'asking' || run.status === 'wont-start'
  const ended = run.status === 'done' || run.status === 'stopped'
  const capturing = run.captures.find(c => c.status === 'capturing')
  // Its screens are all from before this import, which took none: what was left out then isn't this one's news
  const taken = run.captures.filter(c => c.status === 'done'), kept = ended && taken.length > 0 && !taken.some(c => (c.at ?? '') >= run.started)
  const left = ended && !kept ? leftOut(run.captures, providerNames[agent ?? 'claude'], skippedIn(run.steps).limit) : undefined
  // Not one page loaded: the step says why
  const nothing = (kept || !taken.length) && !left ? run.steps.find(step => step.bad && step.text.startsWith('Couldn’t capture')) : undefined
  const port = run.error && (/^EADDRINUSE :(\d{2,5})$/.exec(run.error)?.[1] ?? /^Port (\d{2,5}) is in use$/.exec(run.error)?.[1])
  // The command that failed: the install, or the dev script (its run line)
  const failedCommand = [...run.steps].reverse().find(step => step.bad)?.text ?? run.command
  const urlField = <form className="opt-url" onSubmit={e => { e.preventDefault(); void state.answer({ choice: 'url', url: url || '' }) }}>
    <input autoFocus value={url ?? ''} placeholder="http://localhost:3000" aria-label="The app’s address" onChange={e => setUrl(e.target.value)} />
    <button className="d-btn primary" disabled={!url}>Capture</button></form>
  // No "dev" script: the script picked, the first app server unless the person picks another
  const chosen = pick ?? run.script ?? run.scripts?.[0]?.script
  const chosenCommand = (run.command?.split(' ')[0] ?? 'npm') + ' run ' + chosen
  const question = run.questions.find(q => !q.answer)
  const asking = question && <div className="qcard">
    <span className="cnt">Question {run.questions.indexOf(question) + 1} of {run.questions.length}</span>
    <span className="q">{question.text}</span>
    <div className="opts">{question.options.map(o => <button key={o.id} className="opt" onClick={() => void state.question(question.id, o.id)}>{o.label}{o.recommended && <small>Recommended</small>}</button>)}</div>
  </div>
  // Each answer is a line from the person (sc-adopt-proposal-ready); once the last one is in, Declar says what applying makes
  const answered = run.questions.filter(q => q.answer)
  const total = run.questions.length
  const version = 1 + workspace.proposals.filter(p => p.status === 'applied').length
  const ready = ended && !question && answered.length > 0 && proposal?.status === 'pending' && state.detail
  const cards = <>
      {run.status === 'asking' && run.ask === 'run' && run.scripts && <div className="qcard">
        {/* No "dev" script: the scripts that start a dev server, the app's first and picked; the pick then asks before it runs */}
        <span className="cnt">Before I start the app</span>
        <span className="q">This repo has no dev script in package.json. These scripts start a server:</span>
        <div className="opts" role="radiogroup" aria-label="The script that starts the app">
          {run.scripts.map(item => <button key={item.script} role="radio" aria-checked={chosen === item.script} className={cx('opt', chosen === item.script && url === undefined && 'on')} onClick={() => { setPick(item.script); setUrl(undefined) }}>
            <span className="dvs"><span>{item.script} · {item.command}</span>{item.storybook && <small>Storybook, components only</small>}</span></button>)}
          {url === undefined ? <button className="opt" onClick={() => setUrl('')}>Or paste a running URL</button> : urlField}
        </div>
        {url === undefined && <>
          <span className="q">{run.install ? <>The app’s packages aren’t installed. To capture your screens I’ll run {run.install}, then {chosenCommand}, in {run.folder}.</> : <>To capture your screens I’ll run {chosenCommand} in {run.folder}.</>} It stays on this computer and stops when the capture ends.</span>
          <div className="opts">
            <button className="opt on" onClick={() => void state.answer({ choice: 'run', remember, script: chosen })}>{run.install ? 'Install and run' : 'Run ' + chosenCommand}{chosen === run.scripts[0]?.script && <small>Recommended</small>}</button>
            <button className="opt" onClick={() => void state.answer({ choice: 'skip' })}>Skip screens</button>
          </div></>}
        <label className={cx('chk', remember && 'on')}><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} /><i />Don’t ask again for this project</label>
      </div>}
      {/* D097, no dev script: the same ask-first card, for the install alone */}
      {run.status === 'asking' && run.ask === 'run' && run.pending && !run.command && <div className="qcard">
        {/* Copy and buttons as design confirmed (design questions, "D097 follow-ups from 8660d21") */}
        <span className="q">{run.pending} isn’t installed. To read it, I’ll run {run.install} in {run.folder}.</span>
        <div className="acts"><button className="d-btn quiet" onClick={() => void state.answer({ choice: 'skip' })}>Not now</button>
          <button className="d-btn primary" onClick={() => void state.answer({ choice: 'install' })}>Install {run.pending}</button></div>
      </div>}
      {run.status === 'asking' && run.ask === 'run' && !run.scripts && !(run.pending && !run.command) && <div className="qcard">
        <span className="cnt">Before I start the app</span>
        {/* Packages missing: the same card names the install first (build questions, 13 Dec 17:32) */}
        <span className="q">{run.install ? <>The app’s packages aren’t installed. To capture your screens I’ll run {run.install}, then {run.command}, in {run.folder}.</> : state.writer ? <>To capture your screens and show your components live, I’ll run {run.command} in {run.folder}, then a copy for the components.</> : <>To capture your screens I’ll run {run.command} in {run.folder}.</>} {state.writer && !run.install ? <>Both stay on this computer and stop when they’re not needed. {state.writer} writes an example of each component, for new and changed ones too, using your plan.</> : 'It stays on this computer and stops when the capture ends.'}</span>
        <div className="opts">
          <button className={cx('opt', url === undefined && 'on')} onClick={() => void state.answer({ choice: 'run', remember, ...(state.writer && !run.install ? { components: true as const } : {}) })}>{run.install ? 'Install and run' : 'Run ' + run.command}<small>Recommended</small></button>
          {url === undefined ? <button className="opt" onClick={() => setUrl('')}>Use a running URL instead</button> : urlField}
          <button className="opt" onClick={() => void state.answer({ choice: 'skip' })}>Not now</button>
        </div>
        <label className={cx('chk', remember && 'on')}><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} /><i />Don’t ask again for this project</label>
      </div>}
      {run.status === 'asking' && run.ask === 'url' && <div className="qcard">
        <span className="cnt">Before I capture your screens</span>
        <span className="q">This repo has no dev script in package.json. Is the app running somewhere?</span>
        <div className="opts">{url === undefined ? <button className="opt on" onClick={() => setUrl('')}>Use a running URL<small>Recommended</small></button> : urlField}
          <button className="opt" onClick={() => void state.answer({ choice: 'skip' })}>Skip screens</button></div>
      </div>}
      {run.status === 'wont-start' && <>
        <div className="d-ans"><p>I read the code but couldn’t start the app, so there are no screens yet.</p></div>
        {/* The full output folds under "see what I did" (sc-run-log), never on the page (build questions, 13 Dec 17:32) */}
        {run.output && <><button className="d-run" onClick={() => setLog(!log)} aria-expanded={log}><b>Stopped after {elapsed(run.started, run.finished)}</b><span>· {log ? 'hide steps' : 'see what I did'}</span><Icon name="caret-down" size={12} /></button>
          {log && <pre className="d-out">{run.output}</pre>}</>}
        <div className="qcard"><span className="cnt">Question 1 of 1</span>
          <span className="q">{port ? <>{run.command} stopped: port {port} is already in use. Is the app running somewhere already?</> : <>{failedCommand} stopped: {run.error}.{run.install ? ' The app’s packages aren’t installed. Trying again runs ' + run.install + ' first.' : ''}</>}</span>
          <div className="opts">
            {port && <button className="opt on" onClick={() => void state.answer({ choice: 'url', url: 'http://localhost:' + port })}>It’s at localhost:{port}<small>Recommended</small></button>}
            {!port && <button className={cx('opt', !!run.install && 'on')} onClick={() => void state.answer({ choice: 'run', script: run.script })}>Try again{run.install && <small>Recommended</small>}</button>}
            {url === undefined ? <button className="opt" onClick={() => setUrl('')}>Use another URL</button> : urlField}
            <button className="opt" onClick={() => void state.answer({ choice: 'skip' })}>Skip screens for now</button>
          </div></div>
      </>}
      {waiting && state.error && <div className="d-note"><Icon name="x-circle" size={14} /><span>{state.error}</span></div>}
  </>
  // Capture again's questions (the install, a dev script that won't start) in the conversation open when it began; its
  // progress shows on Screens
  if (again) return waiting ? <div className="d-turn"><div className="d-meta"><Mark /><b>Declar</b></div>{cards}</div> : null
  return <>
    {/* A capture-only run (no source file) was asked for from Preview or Screens, not as an import */}
    <div className="d-you">{run.source.file ? 'Import the styles already in this repo.' : 'Capture my app’s screens.'}</div>
    <div className="d-turn">
      <div className="d-meta"><Mark /><b>Declar</b>{!busy(run) && <span className="dim">{elapsed(run.started, run.finished)}</span>}</div>
      {ended ? <>
        <div className="d-ans"><p>{compact && run.summary ? underPage(run.summary) : run.summary}</p></div>
        <button className="d-run" onClick={() => setOpen(!open)} aria-expanded={open}><b>{run.status === 'stopped' ? 'Stopped after ' : 'Done in '}{elapsed(run.started, run.finished)}</b><span>· {open ? 'hide steps' : 'see what I did'}</span><Icon name="caret-down" size={12} /></button>
        {open && <Steps steps={run.steps} />}
        {question && !answered.length && asking}
      </> : <Steps steps={run.steps} />}
      {cards}
      {busy(run) && <div className="d-status-line" role="status" aria-live="polite"><span className="shine">{run.signin ? 'Waiting for you to sign in' : run.status === 'starting' ? (run.install ? 'Running ' + run.install : 'Starting ' + run.command) : capturing ? 'Capturing ' + capturing.name : 'Finding your pages'}</span></div>}
    </div>
    {ended && answered.map(q => <div className="d-you" key={q.id}>{q.options.find(o => o.id === q.answer)!.label}.</div>)}
    {ended && answered.length > 0 && question && <div className="d-turn">{asking}</div>}
    {ready && <div className="d-turn">
      <div className="d-meta"><Mark /><b>Declar</b></div>
      <div className="d-ans"><p>{total === 1 ? 'Answered.' : total === 2 ? 'Both answered.' : 'All ' + total + ' answered.'} Applying makes this version {version}: {plural(totalsAfter(workspace.system, proposal!, workspace.proposals).colors, 'color')}{state.detail!.modes.length > 1 ? ', with ' + state.detail!.modes.join(' and ') : ''}.{run.questions.find(q => q.kind === 'fontsize' && q.answer === 'keep') ? (run.questions.find(q => q.kind === 'fontsize')!.values === 1 ? ' The font size stays as it is, and Check lists it.' : ' The ' + run.questions.find(q => q.kind === 'fontsize')!.values + ' font sizes stay as they are, and Check lists them.') : ''}{run.questions.find(q => q.kind === 'fontsize' && q.answer === 'scale') ? (run.questions.find(q => q.kind === 'fontsize')!.values === 1 ? ' Once it is applied, the font size becomes a type scale in a second change.' : ' Once it is applied, the ' + run.questions.find(q => q.kind === 'fontsize')!.values + ' font sizes become a type scale in a second change.') : ''}</p></div>
    </div>}
    {ended && !skipped && left && (run.source.file || left.then) && <div className="d-turn">
      <div className="d-meta"><Mark /><b>Declar</b></div>
      <div className="d-ans">{!!run.source.file && <p>{left.first}</p>}{left.then && <p>{left.then}</p>}</div>
      {/* sc-app-screens-some-signin: a request for the person's own agent, as sc-clean-fix; else the approved Try again */}
      {left.request ? <div className="d-next"><Copy text={left.request} className="d-btn primary">Copy request</Copy>
        <button className="d-btn on-window" onClick={() => void (left.retry.length === 1 ? state.retry(left.retry[0]) : state.again(run.thread))}><Icon name="arrows-clockwise" size={14} />Check again</button></div>
        : left.retry.length > 0 && <div className="d-sources"><button className="d-btn" onClick={() => void (left.retry.length === 1 ? state.retry(left.retry[0]) : state.again(run.thread))}><Icon name="arrow-counter-clockwise" size={14} />{left.retry.length === 1 ? 'Try ' + run.captures.find(c => c.id === left.retry[0])!.name + ' again' : 'Try them again'}</button>
          <button className="d-btn quiet" onClick={() => setSkipped(true)}>Skip it</button></div>}
    </div>}
    {ended && !skipped && nothing && <div className="d-turn">
      <div className="d-meta"><Mark /><b>Declar</b></div>
      <div className="d-ans"><p>{/ timed out$/.test(nothing.value) ? 'The app at ' + nothing.value.replace(/ timed out$/, '') + ' was still loading after 30 seconds' : /^nothing answers/.test(nothing.value) ? 'N' + nothing.value.slice(1) : 'I couldn’t capture the pages: ' + nothing.value}{kept ? '. The screens from before are still here.' : ', so there are no screens yet.'} Try again, or skip it; the change doesn’t need them.</p></div>
      <div className="d-sources"><button className="d-btn" onClick={() => void state.again(run.thread)}><Icon name="arrow-counter-clockwise" size={14} />Try again</button>
        <button className="d-btn quiet" onClick={() => setSkipped(true)}>Skip it</button></div>
    </div>}
    {ended && proposal && proposal.id !== shown && <div className="d-turn">{<ChangeCard proposal={proposal} onReview={() => onReview(proposal.id)} onReject={() => onReject(proposal.id)} />}</div>}
    {tail}
  </>
}

// ---------- Screens: the area that lists the captures
const captureLine = (run?: ImportRun | null) => {
  if (!run) return 'No captures yet'
  // Each page once, whatever its modes: Home in Dark was counted as a page of its own (24 Dec)
  const every = pagesIn(run.captures), pages = every.length, done = every.filter(c => c.status === 'done').length
  const modes = [...new Set(run.captures.filter(c => c.status === 'done').map(c => c.mode))]
  const where = run.url ? ' · ' + new URL(run.url).host : ''
  if (run.status === 'asking') return 'Waiting for your answer'
  if (run.status === 'wont-start') return 'Couldn’t start the app · see the conversation'
  if (run.status === 'starting') return 'Starting the app'
  if (run.status === 'capturing') return run.captures.length ? done + ' of ' + pages + ' captured' + where : 'Finding your pages' + where
  if (!run.captures.length) return 'No captures yet'
  // Captured again because Declar's pull request merged (sc-std-preview-merged)
  if (run.afterMerge && run.status === 'done') return 'Your app’s own screens · captured again after PR #' + run.afterMerge.number + ' merged · ' + (run.afterMerge.moved ? plural(run.afterMerge.moved, 'screen') + ' moved' : 'nothing moved')
  return (done < pages ? done + ' of ' + pages + ' captured' : plural(done, 'page')) + (modes.length ? ' · ' + modes.join(' and ') : '')
}
const findingsLine = (n: number) => n ? plural(n, 'finding') : 'No findings'

// D104 (sc-review-big): New, a page with no baseline yet; Not found, an approved page the last capture didn't reach
const stateLabel: Record<ScreenState | 'gone', [string, string]> = { 'in-review': ['rv', 'In review'], approved: ['ok', 'Approved'], rejected: ['no', 'Rejected'], new: ['nw', 'New'], gone: ['nf', 'Not found'] }
/** "8 screens · all approved", "8 screens · ● In review 1", "10 screens · ● In review 3 · ● New 2 · ● Not found 5" (sc-review-behind,
 *  sc-review-changed, sc-review-big) */
function reviewLine(run: ImportRun | null, states: Record<string, ScreenState>, gone: number) {
  const done = listed(run?.captures ?? []).filter(c => c.status === 'done')
  const count = (state: ScreenState | 'gone') => state === 'gone' ? gone : done.filter(c => states[c.id] === state).length
  const open = (['in-review', 'rejected', 'new', 'gone'] as const).filter(state => count(state))
  // Pages it couldn't open are counted here too: a gap is never silent (24 Dec)
  const pages = pagesIn(run?.captures ?? []), taken = pages.filter(c => c.status === 'done').length
  return <>{taken < pages.length ? taken + ' of ' + pages.length + ' captured' : plural(taken + gone, 'screen')} · {open.length ? open.map((state, i) => <Fragment key={state}>{i > 0 && ' · '}<span className={'d-status ' + stateLabel[state][0]}>{stateLabel[state][1]}</span> {count(state)}</Fragment>)
    : count('approved') === done.length ? 'all approved' : plural(count('approved'), 'approved')}</>
}

/** The Overview's Screens card (build questions 16 Dec 21:05, tools/overview_screens.py): the first capture and Screens' own line,
 *  "8 screens · all approved". None until the project has a capture. */
export function screensCard(repo: string, state: ImportState) {
  const { run } = state
  const first = run?.captures.find(c => c.status === 'done' && c.file)
  if (!run || !first) return undefined
  const states = state.review?.states ?? {}
  const reviewed = Object.keys(states).length > 0 || !!state.review?.known
  return { src: captureSrc(repo, first, run), line: reviewed && !busy(run) ? reviewLine(run, states, state.review?.gone.length ?? 0) : captureLine(run) }
}

function Tile({ repo, run, item, to, state, onRetry, onAdd }: { onAdd?: () => void; repo: string; run: ImportRun; item: Capture; to?: string; state?: ScreenState; onRetry?: () => void }) {
  const n = item.marks?.findings.length ?? 0
  // With a review state (D103) a tile shows its badge, and its findings only when there are some (sc-review-behind)
  if (item.status === 'done' && item.file) return <a className="sitem" href={to}>
    <div className="tile"><img className="shot" src={captureSrc(repo, item, run)} alt={item.name} /></div>
    <div className="meta"><b>{item.name}</b>{state && <span className={'d-status ' + stateLabel[state][0]}>{stateLabel[state][1]}</span>}
      {item.marks?.http ? <span className="f has"><Icon name="warning" size={14} />Error page · {item.marks.http}</span>
        : (!state || n > 0) && <span className={cx('f', n > 0 && 'has')}><Icon name={n ? 'warning' : 'check-circle'} size={14} />{findingsLine(n)}</span>}</div></a>
  // The page being captured: the skeleton sheen, its label the status line's shimmer (rejections 23:55, sc-adopt)
  return <div className="sitem"><div className={cx('tile wait', item.status === 'capturing' && 'now')}><div className="ph">
    {item.status === 'failed' ? <span className="phx"><Icon name={item.why === 'signin' ? 'lock-simple' : 'x-circle'} size={16} /><span>{item.error}</span>
      {/* sc-adopt-capture-failed: the one page again, the rest stay as they are */}
      {item.why === 'address' ? <button className="d-btn" disabled={busy(run)} onClick={onAdd}><Icon name="plus" size={14} />Add screen</button>
        : onRetry && !['signin', 'opens'].includes(item.why ?? '') && <button className="d-btn" disabled={busy(run)} onClick={onRetry}><Icon name="arrow-counter-clockwise" size={14} />Try again</button>}</span> : item.status === 'capturing' ? 'Capturing' : ''}
  </div></div><div className="meta"><b>{item.name}</b>{item.status === 'failed' && <span className="f has">Not captured</span>}</div></div>
}


export function ScreensPage({ workspace, state, checks, onImport, onAgain, onAnswer }: { workspace: Workspace; state: ImportState; checks?: string; onImport: () => void; onAgain: (behind?: boolean) => unknown
  /** The conversation is folded away: the question waits there, so the stage offers to open it (journey sims round 1, S4) */ onAnswer?: () => void }) {
  const { run } = state
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All')
  const [adding, setAdding] = useState(false)
  const [approving, setApproving] = useState(false)
  const repo = workspace.repo.id
  if (run === undefined) return <div className="body" />
  const shot = (run?.captures ?? []).flatMap(c => c.status === 'done' && c.at ? [c.at] : []).sort().at(-1)
  const newer = shot ? workspace.proposals.filter(p => p.status === 'applied' && (p.decided ?? '') > shot && p.changes.some(c => c.kind === 'code')).sort((a, b) => (b.decided ?? '').localeCompare(a.decided ?? ''))[0] : undefined
  const states = state.review?.states ?? {}
  const reviewed = Object.keys(states).length > 0 || !!state.review?.known
  // D103: once screens carry review states, the filters are the states, and In review comes first (sc-review-changed)
  const stateOf: Record<string, ScreenState> = { 'In review': 'in-review', Approved: 'approved', Rejected: 'rejected' }
  const order = (c: Capture) => ({ 'in-review': 0, rejected: 1, new: 2 } as Record<string, number>)[states[c.id] ?? ''] ?? 3
  // Not found (D104): the approved picture, dimmed, after the open screens and before the approved ones, as sc-review-big lists them
  const gone = (state.review?.gone ?? []).filter(g => (!query || g.name.toLowerCase().includes(query.toLowerCase())) && filter === 'All')
  const items = listed(run?.captures ?? []).filter(c => !query || c.name.toLowerCase().includes(query.toLowerCase()))
    .filter(c => filter === 'All' || (filter === 'With findings' ? (c.marks?.findings.length ?? 0) > 0 : filter === 'Not captured' ? c.status === 'failed' : states[c.id] === stateOf[filter]))
    .map((c, i) => [c, i] as const).sort((a, b) => reviewed ? order(a[0]) - order(b[0]) || a[1] - b[1] : 0).map(([c]) => c)
  const since = state.review?.since
  const goneCount = state.review?.gone.length ?? 0
  const waits = Object.values(states).filter(v => v === 'in-review' || v === 'new').length + goneCount
  const waiting = !run || run.status === 'asking' || run.status === 'wont-start' || run.status === 'starting' || (run.status === 'capturing' && !run.captures.length)
  const asking = !!run && (run.status === 'asking' || run.status === 'wont-start') && !run.captures.length
  const failed = run?.captures.some(c => c.status === 'failed')
  const total = run ? new Set(listed(run.captures).flatMap(c => c.marks?.findings.map(f => f.id) ?? [])).size : 0
  // On a phone the search takes its own row and Add screen and Capture again share the next, half each (sc-phone-app-screens, 23:30)
  const tools = run && !waiting && run.captures.length > 0 && <div className="d-tbar scr">
    <label className="d-find"><Icon name="magnifying-glass" size={14} /><input value={query} placeholder="Search screens" aria-label="Search screens" onChange={e => setQuery(e.target.value)} /></label>
    <button className="d-btn" aria-label="Add screen" disabled={busy(run)} onClick={() => setAdding(true)}><Icon name="plus" size={14} /><span className="lt">Add screen</span></button>
    <button className="d-btn" aria-label="Capture again" disabled={busy(run)} onClick={() => void onAgain()}><Icon name="arrow-counter-clockwise" size={14} /><span className="lt">Capture again</span></button></div>
  return <>
    {!asking && <PageHead title="Screens" line={reviewed && !waiting && !busy(run) && !run?.afterMerge ? reviewLine(run, states, state.review?.gone.length ?? 0) : captureLine(run)} tools={tools || undefined} />}
    <div className="body">
      {/* sc-review-behind: commits made outside Declar since the last capture; Capture runs Capture again, which asks first (D029) */}
      {since && !waiting && !busy(run) && <div className="behind"><Icon name="git-commit" size={16} /><span>Your app changed since the last capture</span>
        <small title={since.commits[0] ? since.commits[0].short + ' ' + since.commits[0].subject : undefined}>{plural(since.count, 'commit')}{since.commits[0] ? ' · ' + since.commits[0].short + ' ' + since.commits[0].subject : ''}</small><span className="sp" />
        <button className="d-btn primary" onClick={() => void onAgain(true)}>Capture</button></div>}
      {/* The same row when a change applied here is newer than the pictures (test round 9, six testers: old colors shown as if current) */}
      {!since && newer && !waiting && !busy(run) && <div className="behind"><Icon name="git-commit" size={16} /><span>Your app changed since the last capture</span>
        <small title={newer.title}>{newer.title}</small><span className="sp" /><button className="d-btn primary" onClick={() => void onAgain()}>Capture</button></div>}
      {/* sc-review-big (D104): more than one screen waits, so one row approves them all; no percentage threshold */}
      {waits > 1 && !waiting && !busy(run) && <div className="behind many"><Icon name="stack" size={16} /><div className="tx"><b>Most of your app changed</b>
        <small>Approve all keeps the new captures as the baseline{goneCount ? ' and removes the ' + goneCount + ' not found' : ''}.</small></div><span className="sp" />
        <button className="d-btn primary" disabled={approving} onClick={() => { setApproving(true); void reviewApi.approveAll(repo).then(() => state.load()).finally(() => setApproving(false)) }}>Approve all</button></div>}
      <SignInRow state={state} />
      {/* An app whose system came in another way still captures its screens: Capture screens starts a capture-only run that asks first (journey sims round 1, S4) */}
      {!run ? workspace.app
          ? <div className="d-empty"><Icon name="app-window" /><span>No screens captured yet. Declar starts your app with its dev script, opens each page and shows it here. It asks before it runs anything.</span><span className="sp" /><button className="d-btn on-window" onClick={() => void onAgain()}>Capture screens</button></div>
          : <div className="d-empty"><Icon name="app-window" /><span>Declar captures your app’s pages when it imports from code.</span><span className="sp" /><button className="d-btn on-window" onClick={onImport}>Import from code</button></div>
        // While it waits for your answer or for the app: the first run's quiet stage, not an empty tile grid (rejections 23:55)
        : asking ? <WorkStage still sources={[<Icon key="app" name="app-window" size={22} />]} line={run.status === 'asking' ? 'Waiting for your answer' : 'Your app didn’t start'} meta={<>Then Declar opens each page of your app and captures it{run.status === 'asking' && onAnswer && <><br /><button className="d-btn on-window" style={{ marginTop: 12 }} onClick={onAnswer}>Answer Declar</button></>}</>} pills={[]} />
        : waiting && !run.captures.length ? <div className="sgrid">{[0, 1, 2, 3].map(i => <div className="sitem" key={i}><div className="tile wait"><div className="ph" /></div><div className="meta"><b>&nbsp;</b></div></div>)}</div>
        : !run.captures.length ? <div className="d-empty"><Icon name="app-window" /><span>{run.steps.some(s => s.text === 'Skipped screens') ? (run.source?.file ? 'Screens were skipped for this import.' : 'The capture was skipped.') : 'No pages were captured.'}</span><span className="sp" /><button className="d-btn on-window" onClick={() => void onAgain()}>{run.steps.some(s => s.text === 'Skipped screens') ? 'Capture screens' : 'Capture again'}</button></div>
        // Nothing to show under a search or a filter: the app's Empty, as Tokens and Components (design answer 14 Dec 08:50)
        : !items.length && query ? <Empty icon="magnifying-glass" text={'No screens match “' + query + '”.'} action="Clear" onAction={() => setQuery('')} />
        : !items.length && stateOf[filter] ? <Empty icon="app-window" text={{ 'In review': 'No screens in review.', Approved: 'No approved screens.', Rejected: 'No rejected screens.' }[filter]!} action="Show all" onAction={() => setFilter('All')} />
        : <div className="sgrid">{items.filter(item => order(item) < 3).map(item => <Tile key={item.id} repo={repo} run={run} item={item} state={states[item.id]} onRetry={() => void state.retry(item.id)} onAdd={() => setAdding(true)} to={href({ page: 'project', id: repo, area: 'screens', view: item.id })} />)}
          {gone.map(g => <div className="sitem gone" key={g.path + '|' + g.mode}><div className="tile"><img className="shot" src={scope(repo) + '/baseline?path=' + encodeURIComponent(g.path) + '&mode=' + encodeURIComponent(g.mode)} alt={g.name} /></div>
            <div className="meta"><b>{g.name}</b><span className="d-status nf">Not found</span></div></div>)}
          {items.filter(item => order(item) === 3).map(item => <Tile key={item.id} repo={repo} run={run} item={item} state={states[item.id]} onRetry={() => void state.retry(item.id)} onAdd={() => setAdding(true)} to={href({ page: 'project', id: repo, area: 'screens', view: item.id })} />)}</div>}
      {state.error && !waiting && <p className="d-err" style={{ marginTop: 16 }}>{state.error}</p>}
    </div>
    {adding && run && <AddScreen repo={repo} run={run} close={() => setAdding(false)} onAdded={state.load} />}
    <FloatBar seg={run && !waiting && run.captures.length ? ['All', ...(reviewed ? ['In review', 'Approved', 'Rejected'] : ['With findings']), ...(failed ? ['Not captured'] : [])] : undefined} on={filter} onSeg={setFilter} checks={checks ?? (run && !waiting && run.captures.length ? findingsLine(total) : undefined)} />
  </>
}

/** Pages behind a sign-in (sc-app-screens-some-signin, sc-app-screens-signin): the row that offers the window, then the banner
 *  while it is open. `also` is what Components says first (sc-components-behind-signin) */
function SignInRow({ state }: { state: ImportState }) {
  const { run } = state, pages = pagesIn(run?.captures ?? []).filter(c => c.why === 'signin').length
  if (!run || !pages) return null
  if (run.signin) return <Banner icon="lock-simple" text={(pages === 1 ? 'This page needs' : 'These pages need') + ' a sign-in. Sign in in the window Declar opened; it never sees your password.'} action="I’ve signed in" busy={run.signin !== 'open'} onAction={() => void state.signIn(true)} />
  if (busy(run) || run.status === 'asking' || run.status === 'wont-start') return null
  const need = plural(pages, 'page') + (pages === 1 ? ' needs' : ' need') + ' a sign-in.'
  return <div className="behind"><Icon name="lock-simple" size={16} /><span>{need} Declar opens your app in its own window, and never sees your password.</span><span className="sp" />
    <button className="d-btn primary" onClick={() => void state.signIn()}>Sign in</button></div>
}

// ---------- One capture, marked with what it uses: components numbered, findings lettered (D031)
export function ScreenPage({ workspace, state, id, checks, onFix, onRedo, redoing }: { /** Declar is redoing this screen now */ redoing?: boolean; workspace: Workspace; state: ImportState; id: string; checks?: string; onFix: (ids: string[]) => Promise<void>
  /** Reject starts Declar's redo at once, in the conversation open (design answer 14 Dec 09:20, 3) */ onRedo: (id: string, note: string) => void }) {
  const { run } = state
  const [on, setOn] = useState('')
  const [drafting, setDrafting] = useState(false)
  const [error, setError] = useState('')
  const [menu, setMenu] = useState(false)
  const compact = useCompact()
  const repo = workspace.repo.id
  const item = run?.captures.find(c => c.id === id)
  if (!run || !item) return <><PageHead title="Screens" up={{ text: 'Screens', to: href({ page: 'project', id: repo, area: 'screens' }) }} line={run === undefined ? '' : 'This capture is gone. Capture again.'} /><div className="body" /></>
  const marks = item.marks ?? { title: '', tokens: [], components: [], findings: [] }
  // In review with its before and after: the compare page (sc-review-compare)
  const shared = { repo, run, item, checks, onDone: state.load, onRedo: (note: string) => onRedo(item.id, note) }
  // Redone by Declar from the note, not applied yet (sc-review-redo); rejected and not redone (sc-review-rejected)
  const redone = item.redo?.proposal && workspace.proposals.some(p => p.id === item.redo!.proposal && p.status === 'pending') ? item.redo : undefined
  if (state.review?.states[item.id] === 'in-review' && redone && item.file) return <ScreenCompare {...shared} compare={item.compare} redo={redone} onApplied={state.load} />
  if (state.review?.states[item.id] === 'in-review' && item.compare && item.file) return <ScreenCompare {...shared} compare={item.compare} />
  if (state.review?.states[item.id] === 'rejected' && item.compare && item.file) return <ScreenCompare {...shared} compare={item.compare} rejected={state.review.notes[item.id]} redoing={redoing} />
  const pending = workspace.proposals.find(p => p.id === run.proposal && p.status === 'pending')
  const system: System = pending ? safeApply(workspace.system, pending) : workspace.system
  const siblings = run.captures.filter(c => c.path === item.path && c.status === 'done')
  const letter = (i: number) => String.fromCharCode(65 + i)
  const canFix = workspace.initialized && !pending
  const fix = async () => { setDrafting(true); setError(''); try { await onFix(marks.findings.map(f => f.id)) } catch (e) { setError((e as Error).message) } finally { setDrafting(false) } }
  // sc-app-screen-menu (Approved): "…" after Draft N fixes opens Capture again, Open in browser and Remove from Screens
  const remove = async () => {
    setMenu(false)
    try {
      const { name, path } = await importApi.remove(repo, item.id)
      location.hash = href({ page: 'project', id: repo, area: 'screens' })
      void state.load()
      // D099: no confirm; the toast's Undo puts it back, and the app's code is untouched
      toast(<>Removed <b>{name}</b> from Screens.</>, { label: 'Undo', run: () => void importApi.restore(repo, path).then(() => state.load(), e => toast((e as Error).message)) })
    } catch (e) { setError((e as Error).message) }
  }
  // sc-review-new (build questions 16 Dec 20:50): a New screen's one action is Approve, with no Draft fixes while it is New;
  // approving keeps you on the page, now Approved (sc-review-new-approved)
  const isNew = state.review?.states[item.id] === 'new'
  const approve = () => { setDrafting(true); setError(''); void reviewApi.approve(repo, item.id).then(() => state.load(), e => setError((e as Error).message)).finally(() => setDrafting(false)) }
  const acts = <>{isNew && <button className="d-btn primary" disabled={drafting} onClick={approve}>Approve</button>}
    {!isNew && marks.findings.length > 0 && <button className="d-btn primary" disabled={!canFix || drafting} title={canFix ? undefined : 'Apply the import first'} onClick={() => void fix()}>Draft {plural(marks.findings.length, 'fix', 'fixes')}</button>}
    <span style={{ position: 'relative', display: 'inline-flex' }}>
      <button className="d-ib" aria-label={'More for ' + item.name} aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="dots-three" /></button>
      {menu && <Popover className="d-menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', width: 220, zIndex: 5, textAlign: 'left' }} close={() => setMenu(false)}>
        <button className="it" disabled={busy(run)} onClick={() => { setMenu(false); void state.retry(item.id) }}><Icon name="arrow-counter-clockwise" /><span>Capture again</span></button>
        {/* An app Declar started stops with the capture, so its address opens nothing (test round 9, Ada) */}
        {run.url && !run.steps.some(step => step.text.startsWith('Started ')) && <a className="it" href={new URL(item.path, run.url).href} target="_blank" rel="noreferrer" onClick={() => setMenu(false)}><Icon name="arrow-square-out" /><span>Open in browser</span></a>}
        <div className="sep" />
        <button className="it danger" onClick={() => void remove()}><Icon name="trash" /><span>Remove from Screens</span></button>
      </Popover>}
    </span></>
  // sc-app-screen (Approved): the screen's review state leads the line, "Approved · Light · 3 findings"
  const reviewed = state.review?.states[item.id]
  // sc-app-screen (Approved) lists every token the screen reads under "Tokens N", with no "N more" row (recheck-3378320 a)
  const top = marks.tokens
  // The ones it shows: a dialog nobody opened is known here too, and isn't on the picture
  const seen = marks.components.filter(c => c.count)
  return <>
    <PageHead title={item.name} up={{ text: 'Screens', to: href({ page: 'project', id: repo, area: 'screens' }) }} line={reviewed ? <><span className={'d-status ' + stateLabel[reviewed][0]}>{stateLabel[reviewed][1]}</span><span className="dim">&nbsp;· {item.mode} · {findingsLine(marks.findings.length)}</span></> : item.mode + ' · ' + findingsLine(marks.findings.length)} acts={acts || undefined} />
    <div className="body">
      {item.status !== 'done' || !item.file ? <div className="tile wait"><div className="ph">{item.error || 'Capturing'}</div></div> : <div className="one">
        <div className="tile"><div className="frame"><img className="shot" src={captureSrc(repo, item, run)} alt={item.name} />
          {seen.map((c, i) => c.at && <span key={c.name} className={cx('pin', on === 'c' + i && 'on')} style={{ left: c.at.x + '%', top: c.at.y + '%' }}>{i + 1}</span>)}
          {marks.findings.map((f, i) => f.at && <span key={f.id} className={cx('pin warn', on === 'f' + i && 'on')} style={{ left: f.at.x + '%', top: f.at.y + '%' }}>{letter(i)}</span>)}
        </div></div>
        <div className="uses">
          {seen.length > 0 && <section><h4>Components<small>{seen.length}</small></h4>{seen.map((c, i) =>
            <div className="u" key={c.name} onMouseEnter={() => setOn('c' + i)} onMouseLeave={() => setOn('')}><span className="pin">{i + 1}</span><span>{c.name}</span><span className="n">{c.count}</span></div>)}</section>}
          <section><h4>Tokens<small>{marks.tokens.length}</small></h4>{top.map(t =>
            <div className="u" key={t.key}>{system.tokens[t.key]?.type === 'color' ? <span className="hx2"><i style={{ background: css(system, t.key) }} /></span> : <span className="hx2"><i className="nc" /></span>}<span>{t.key}</span><span className="n">{t.count}</span></div>)}
                        {!marks.tokens.length && <div className="u"><span className="dim">No rule on this page reads a token</span></div>}</section>
          {marks.findings.length > 0 && <section><h4>Findings<small>{marks.findings.length}</small></h4>{marks.findings.map((f, i) =>
            <div className="u" key={f.id} onMouseEnter={() => setOn('f' + i)} onMouseLeave={() => setOn('')}><span className="pin warn">{letter(i)}</span><div className="tx">{f.label}<em className="wy">{f.why}</em></div></div>)}</section>}
          {error && <p className="d-err">{error}</p>}
        </div>
      </div>}
    </div>
    <FloatBar seg={siblings.length > 1 ? siblings.map(c => c.mode) : undefined} on={item.mode} onSeg={mode => { const next = siblings.find(c => c.mode === mode); if (next) location.hash = href({ page: 'project', id: repo, area: 'screens', view: next.id }) }} checks={checks} />
    {/* On a phone the head has no actions; a New screen's Approve sits in the change bar, as a review's does (sc-phone-change) */}
    {isNew && compact && <ChangeBar><button className="d-btn primary" disabled={drafting} onClick={approve}>Approve</button></ChangeBar>}
  </>
}
const reviewApi = {
  approve: (repo: string, id: string) => request<{ review: ReviewInfo }>(scope(repo) + '/screen-approve', { id }),
  reject: (repo: string, id: string, note: string, spot?: { x: number; y: number }) => request<{ review: ReviewInfo }>(scope(repo) + '/screen-reject', { id, note, ...(spot ? { spot } : {}) }),
  apply: (repo: string, id: string) => request<{ review: ReviewInfo }>(scope(repo) + '/screen-apply', { id }),
  approveAll: (repo: string) => request<{ review: ReviewInfo }>(scope(repo) + '/screens-approve-all', {})
}

/** One file of "What changed", open by default as the frame draws it: its lines from git, with Declar's few words (sc-review-compare) */
function ChangedFileRow({ file, first }: { file: NonNullable<Capture['compare']>['files'][number]; first: boolean }) {
  const [open, setOpen] = useState(first)
  const icon = /\.(css|scss|less)$/.test(file.path) ? 'file-css' : file.path.endsWith('.json') ? 'file-text' : 'file-code'
  return <div className="pfw"><button className="pf" aria-expanded={open} onClick={() => setOpen(!open)}><span className="pi"><Icon name={icon} size={14} /></span><b>{file.path}</b><small title={file.note}>{file.note}</small>
    <span className="cv"><Icon name={open ? 'caret-up' : 'caret-down'} size={12} /></span></button>
    {open && <div className="pfx"><div className="dblk"><div className="dh"><Icon name={icon} size={14} /><b>{file.path}</b><span className="sp" /><span className="st"><i className="p">+{file.added}</i> <i className="m">−{file.removed}</i></span></div>
      {file.lines.map((line, i) => <div key={i} className={cx('dl', line.mark === '+' && 'add', line.mark === '-' && 'del')}><span className="no">{line.a ?? ''}</span><span className="no">{line.b ?? ''}</span><span className="mk">{line.mark.trim()}</span><DiffCode text={line.text} path={file.path} /></div>)}</div></div>}</div>
}

/** A screen In review: Before (Approved) and After side by side, the changed area outlined, why, and what changed; Approve makes
 *  After the baseline, Reject pins a note to a spot (sc-review-compare, sc-review-reject) */
function ScreenCompare({ repo, run, item, compare: compared, checks, onDone, onRedo, redo, onApplied, rejected, redoing }: { redoing?: boolean; repo: string; run: ImportRun; item: Capture; compare?: Capture['compare']; checks?: string; onDone: () => Promise<void>
  onRedo: (note: string) => void
  /** Redone by Declar (sc-review-redo): Before is the rejected capture, After Declar's draft in a preview, Approve and apply */ redo?: NonNullable<Capture['redo']>; onApplied?: () => Promise<void>
  /** Rejected and not redone (sc-review-rejected): the note stays pinned on After, Approve stays */ rejected?: ReviewInfo['notes'][string] }) {
  const compare = redo ? { box: redo.box, commit: undefined, commits: 0, files: redo.files ?? [], why: redo.why ?? '', before: redo.before ?? item.mode, after: redo.after ?? item.mode, by: 'facts' as const } : compared!
  // On a phone one picture at a time, After first, switched by Before and After above it (sc-phone-review-compare)
  const compact = useCompact()
  const [wide, setView] = useState('Side by side')
  const view = compact && wide === 'Side by side' ? 'After' : wide
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Reject: the pin starts at the middle of the changed area and moves to wherever the person clicks on After (Vercel Comments)
  const box = compare.box
  const [spot, setSpot] = useState<{ x: number; y: number }>()
  const [note, setNote] = useState('')
  const act = async (promise: Promise<unknown>) => { setBusy(true); setError(''); try { await promise; setSpot(undefined); setNote(''); await onDone() } catch (e) { setError((e as Error).message) } finally { setBusy(false) } }
  const rejecting = !!spot
  const startReject = () => { setView(view === 'Before' ? 'Side by side' : view); setSpot(box ? { x: box.x + box.w / 2, y: box.y + box.h / 2 } : { x: 50, y: 50 }) }
  const place = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!rejecting || (event.target as HTMLElement).closest('.note')) return
    const r = event.currentTarget.getBoundingClientRect()
    setSpot({ x: Math.round((event.clientX - r.left) / r.width * 10000) / 100, y: Math.round((event.clientY - r.top) / r.height * 10000) / 100 })
  }
  const chg = box && <span className="chg" style={{ left: box.x + '%', top: box.y + '%', width: box.w + '%', height: box.h + '%' }} />
  // A redo's lines are the lines it writes: one line replaced is "1 line" (sc-review-redo)
  const lines = compare.files.reduce((n, f) => n + (redo ? f.added : f.added + f.removed), 0)
  // Reject sends the note to Declar at once, in the conversation open (sc-review-redo): the screen is Rejected until the redo lands
  const reject = (note: string, at: { x: number; y: number }) => act(reviewApi.reject(repo, item.id, note, at).then(() => onRedo(note.trim())))
  const acts = <>{!rejected && <button className="d-btn quiet" disabled={busy || rejecting} onClick={startReject}>Reject</button>}
    <button className="d-btn primary" disabled={busy || rejecting} onClick={() => void act(redo ? reviewApi.apply(repo, item.id).then(() => onApplied?.()) : reviewApi.approve(repo, item.id))}>{redo ? 'Approve and apply' : 'Approve'}</button></>
  const line = redo ? <><span className="d-status rv">In review</span><span className="dim">&nbsp;· redone by Declar from your note · not applied yet</span></>
    : rejected ? <><span className="d-status no">Rejected</span>{item.redo?.failed && !redoing && <span className="dim">&nbsp;· not redone{item.redo.at && earlierDay(item.redo.at) ? ' on ' + earlierDay(item.redo.at) : ''}: {item.redo.failed}</span>}</>
    : <><span className="d-status rv">In review</span><span className="dim">&nbsp;· {compare.commit ? 'changed by ' + compare.commit.short + ', not made in Declar' : 'changed outside Declar, not committed yet'}</span></>
  const v = encodeURIComponent(run.finished || run.started)
  const before = redo ? <div className="cc"><div className="cl"><b>Before</b><small>Rejected</small></div><div className="cv2"><div className="frame"><img className="shot" src={captureSrc(repo, item, run)} alt={item.name + ', rejected'} />{chg}</div></div><div className="cf">{compare.before}</div></div>
    : <div className="cc"><div className="cl"><b>Before</b><small>Approved</small></div><div className="cv2"><div className="frame"><img className="shot" src={scope(repo) + '/baseline?id=' + item.id + '&v=' + v} alt={item.name + ', approved'} />{chg}</div></div><div className="cf">{compare.before}</div></div>
  // A redo's After is Declar's draft, as the preview copy captured it, or why it couldn't (design answer 14 Dec 09:20, 1)
  const shot = redo ? (redo.file ? <img className="shot" src={scope(repo) + '/capture?file=' + redo.file + '&v=' + encodeURIComponent(redo.at)} alt={item.name + ', Declar’s draft'} /> : <div className="tile wait"><div className="ph">Couldn’t preview this draft: {redo.unpreviewed}</div></div>)
    : <img className="shot" src={captureSrc(repo, item, run)} alt={item.name} />
  // Discard changes? (12:55): a typed reject note asks before Cancel or Esc throw it away
  const { leave: noteLeave, confirm: noteConfirm } = useDiscard(!!note.trim(), () => { setSpot(undefined); setNote('') }, 'this note')
  const after = <div className="cc"><div className="cl"><b>After</b><small>{redo ? 'Declar’s draft' : compare.commit?.short ?? 'Not committed'}</small></div><div className="cv2"><div className={cx('frame', rejecting && 'picking')} onClick={place}>{shot}{chg}
    {rejected?.spot && !spot && <><span className="npin" style={{ left: rejected.spot.x * 100 + '%', top: rejected.spot.y * 100 + '%' }} />
      <div className="note" style={{ left: 'clamp(0px, calc(' + rejected.spot.x * 100 + '% - 136px), calc(100% - 272px))', top: 'calc(' + rejected.spot.y * 100 + '% + 14px)' }}><div className="hd">Your note<small>{ago(rejected.at)}</small></div><div style={{ font: 'var(--type-body)' }}>{rejected.note}</div></div></>}
    {spot && <><span className="npin" style={{ left: spot.x + '%', top: spot.y + '%' }} />
      <div className="note" style={{ left: 'clamp(0px, calc(' + spot.x + '% - 136px), calc(100% - 272px))', top: 'calc(' + spot.y + '% + 14px)' }}><div className="hd">Why reject it?</div>
        <textarea className="ta" autoFocus value={note} maxLength={2000} placeholder="What should change" aria-label="Why reject it?" onChange={e => setNote(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') noteLeave() }} />
        <div className="acts"><button className="d-btn" disabled={busy} onClick={noteLeave}>Cancel</button><button className="d-btn primary" disabled={busy || !note.trim()} onClick={() => void reject(note, { x: spot.x / 100, y: spot.y / 100 })}>Reject</button></div></div></>}
  </div></div><div className="cf">{compare.after}</div></div>
  return <>{noteConfirm}
    <PageHead title={item.name} up={{ text: 'Screens', to: href({ page: 'project', id: repo, area: 'screens' }) }} line={line} acts={acts} />
    <div className="body">
      {compact && <div className="vsw"><span className="seg">{['Before', 'After'].map(item => <button key={item} className={cx(item === view && 'on')} aria-pressed={item === view} onClick={() => setView(item)}>{item}</button>)}</span></div>}
      <div className={cx('cmp', view !== 'Side by side' && 'solo')}>{view !== 'After' && before}{view !== 'Before' && after}</div>
      {error && <p className="d-err">{error}</p>}
      <div className="blk"><div className="why">{redo && <small>Your note</small>}{compare.why}</div></div>
      {compare.files.length > 0 && <div className="blk"><h2 className="s">{redo ? 'What changes' : 'What changed'}<small>{plural(compare.files.length, 'file')}, {plural(lines, 'line')}</small></h2>
        <div className="pfl">{compare.files.map((file, i) => <ChangedFileRow key={file.path} file={file} first={i === 0} />)}</div></div>}
    </div>
    {/* On a phone Reject and Approve sit in the change bar (sc-phone-change), the view switch just above it */}
    <ChangeBar>{acts}</ChangeBar>
    {!compact && <FloatBar seg={['Side by side', 'Before', 'After']} on={view} onSeg={setView} checks={checks} />}
  </>
}

function safeApply(system: System, proposal: Proposal) { try { return applyChanges(system, proposal.changes) } catch { return system } }

/** Add a screen (sc-review-add): a page Declar's link-following can't reach, captured at once */
function AddScreen({ repo, run, close, onAdded }: { repo: string; run: ImportRun; close: () => void; onAdded: () => Promise<void> }) {
  const [url, setUrl] = useState(''), [name, setName] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const example = run.url ? new URL('/settings', run.url).href : 'http://localhost:3000/settings'
  const add = async () => { setBusy(true); setError(''); try { await importApi.add(repo, url, name); await onAdded(); close() } catch (e) { setError((e as Error).message) } finally { setBusy(false) } }
  const { leave, confirm } = useDiscard(!!url.trim() || !!name.trim(), close, name.trim() || 'this screen')
  return <><Dialog title="Add a screen" icon="app-window" width={460} close={leave} lede="Declar finds pages in your app’s code and through its links. Add one it can’t find, like a page that needs a real address.">
    <label className="fl2"><small>Address</small><div className="in"><input value={url} placeholder={example} aria-label="Address" onChange={e => { setUrl(e.target.value); setError('') }} onKeyDown={e => { if (e.key === 'Enter' && url.trim()) void add() }} /></div></label>
    <label className="fl2"><small>Name</small><div className="in"><input value={name} placeholder="Settings" aria-label="Name" maxLength={120} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && url.trim()) void add() }} /></div></label>
    {error && <p className="d-err">{error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={leave}>Cancel</button><button className="d-btn primary" disabled={busy || !url.trim()} onClick={() => void add()}>Add and capture</button></div>
  </Dialog>{confirm}</>
}

// ---------- The import's proposal: one change, grouped by area; questions only where Declar can't decide
export function ImportProposal({ workspace, state, proposal, onUndo, onDecide, onRevert, onPublish }: { workspace: Workspace; state: ImportState; proposal: Proposal; onUndo?: () => Promise<void>; onDecide: (decision: 'apply' | 'reject') => Promise<void>; onRevert?: () => Promise<void>; onPublish?: () => void }) {
  const { run, detail } = state
  const [error, setError] = useState('')
  const repo = workspace.repo.id
  // On a phone the head has no actions: they are in the change's bar, as every phone change page (PageHead)
  const compact = useCompact()
  if (!run || !detail) return <div className="body" />
  const open = run.questions.filter(q => !q.answer)
  const c = detail.counts
  // A re-import's big number is the colors this change brings, the sum its line under it names and the header counts (recheck
  // 96b6286, 3: Carbon said 576 over "22 new, 20 changed, 270 get modes"); a first import's is every color after it
  const totals = totalsAfter(workspace.system, proposal, workspace.proposals)
  const modes = detail.modes
  const pending = proposal.status === 'pending'
  const decide = (d: 'apply' | 'reject') => onDecide(d).catch(e => setError((e as Error).message))
  // Applied, it stays on this page as a change does (sc-adopt-reimport-applied, as change-applied): Revert, until it's merged.
  // A first import makes version 1 (sc-adopt-js-applied)
  const undo = proposal.status === 'applied' && proposal.published?.state !== 'merged' && onRevert ? () => void onRevert().catch(e => setError((e as Error).message)) : undefined
  const revert = undo && <button className="d-btn" onClick={undo}><Icon name="arrow-counter-clockwise" size={14} />Revert</button>
  const acts = revert || pending && <><button className="d-btn quiet" onClick={() => void decide('reject')}>Reject</button>
    <button className={cx('d-btn primary', open.length > 0 && 'is-disabled')} disabled={open.length > 0} title={open.length ? 'Answer the ' + plural(open.length, 'question') + ' first' : undefined} onClick={() => void decide('apply')}>Apply change</button></>
    || proposal.status === 'rejected' && onUndo && <UndoReject run={onUndo} />
  const st = statusOf(workspace.proposals, proposal)
  const status = proposal.status === 'applied' ? <><span className={cx('d-status', st.cls)}>{st.label.split(' · ')[0]}</span>
    <span className="dim">&nbsp;· {[st.label.split(' · ').slice(1).join(' · ') || (proposal.base === 'empty' ? 'version 1' : ''), 'by you, ' + ago(proposal.decided ?? proposal.created), ''].filter(Boolean).join(' · ')}</span></>
    : <><span className={cx('d-status', proposal.status !== 'pending' && proposal.status)}>{proposal.status === 'pending' ? 'Pending' : 'Rejected'}</span>
    <span className="dim">&nbsp;· {pending && open.length ? plural(open.length, 'question') + ' before you can apply' : pending && run.questions.length ? 'ready to apply as version ' + (1 + workspace.proposals.filter(p => p.status === 'applied').length) : changeTail(plural(importCounts(proposal.changes).total, 'token') + ' from ' + detail.source.file, pending || !proposal.decided ? proposal.author : 'you', ago(pending || !proposal.decided ? proposal.created : proposal.decided))}</span></>
  const kept = c.keptColors
  const bar = c.colors + kept > 0 && <div className="flow39">
    <div className="bar39">{kept > 0 && <i className="a" style={{ flex: kept }} />}{c.newColors > 0 && <i className="b" style={{ flex: c.newColors }} />}{c.changedColors > 0 && <i className="c" style={{ flex: c.changedColors }} />}</div>
    <div className="lg39">{kept > 0 && <span><i className="a" /><b>{kept}</b> already tokens</span>}{c.newColors > 0 && <span><i className="b" /><b>{c.newColors}</b> become new tokens</span>}{c.changedColors > 0 && <span><i className="c" /><b>{c.changedColors}</b> change value</span>}{c.modeColors > 0 && <span><b>{c.modeColors}</b> {c.modeColors === 1 ? 'gets' : 'get'} {modeValue(detail.newModes)}</span>}
      <span className="sp" /><span className="dim">{detail.source.kind === 'css' ? plural(c.distinctColors, 'distinct color') + ' in ' + detail.source.file : detail.source.file}</span></div></div>
  const cols = 'minmax(0,1fr) ' + (modes.length > 1 ? modes.map(() => 'minmax(0,170px)').join(' ') : 'minmax(0,170px)') + ' minmax(0,0.8fr) 64px'
  // A mode the system doesn't have yet is "if added" until the change is applied (sc-adopt-proposal-ready). In a first import
  // every mode is new: the source's own mode names, in its order, no qualifier (build questions, 14 Dec 00:01)
  const first = !Object.keys(workspace.system.tokens).length && !Object.keys(workspace.system.unread ?? {}).length
  const head = (modes.length ? modes : ['Value']).map((m, i) => i > 0 && pending && !first && !workspace.system.modes?.includes(m) ? m + ', if added' : m)
  // A JavaScript package (sc-adopt-js-proposal, approved 16 Dec 10:16): the usual totals, then each token in its first two
  // themes, so the names stay readable with seven modes
  const js = detail.source.kind === 'js'
  const jsColors = detail.areas.find(a => a.area === 'Color')?.rows.length ?? 0
  const jsTotal = detail.areas.reduce((n, a) => n + a.rows.length, 0)
  // Its two columns: the plainest Light and Dark pair (webLightTheme and webDarkTheme of Fluent's seven), else the first two
  const pair = modes.filter(m => /light/i.test(m) && modes.includes(m.replace(/light/i, k => k[0] === 'L' ? 'Dark' : 'dark'))).sort((a, b) => a.length - b.length)[0]
  const shown = modes.length < 2 ? [0] : pair ? [modes.indexOf(pair), modes.indexOf(pair.replace(/light/i, k => k[0] === 'L' ? 'Dark' : 'dark'))] : [0, 1]
  if (js) return <>
    <PageHead title="Import from code" up={{ text: 'Changes', to: href({ page: 'project', id: repo, area: 'changes' }) }} line={status} note={writesNote(proposal)} acts={acts || undefined} />
    <div className="body">
      <div className="sum"><div><b>{jsTotal.toLocaleString('en-US')}</b><small>{jsTotal === 1 ? 'token' : 'tokens'}</small></div><div><b>{jsColors.toLocaleString('en-US')}</b><small>{jsColors === 1 ? 'color' : 'colors'}</small></div>
        <div><b>{Math.max(1, modes.length)}</b><small>{modes.length > 1 ? 'modes' : 'mode'}</small></div><div><b>{(jsTotal - jsColors).toLocaleString('en-US')}</b><small>other tokens</small></div></div>
      {jsTotal > 0 && <section className="sec"><div className="sh"><h2>Tokens</h2><small>{plural(jsTotal, 'token')}</small></div>
        <div className="pt" style={{ ['--cols' as string]: 'minmax(0,1fr) ' + (modes.length > 1 ? '150px 150px' : '150px') }}>
          {detail.areas.map(({ area, rows }) => <Fragment key={area}>
            <div className="gh"><span style={{ gridColumn: 'span 1' }}>{area}<small>{rows.length}</small></span>{(modes.length > 1 ? shown.map(i => modes[i]) : ['Value']).map(h => <span className="hl" key={h}>{h}</span>)}</div>
            {rows.map(row => <div className="tr" key={row.key}><span className="k"><TokenName text={row.key} /></span>
              {shown.map((i, n) => <span key={i} className={cx(n > 0 && 'dimhx')} title={row.values[i]}>{row.swatches[i] ? <span className="hx2"><i style={{ background: row.swatches[i] }} />{row.hex?.[i] ?? row.values[i]}</span> : row.values[i] || <span className="dim">Same</span>}</span>)}</div>)}
          </Fragment>)}
        </div></section>}
      {error && <p className="d-err" style={{ marginTop: 16 }}>{error}</p>}
    </div>
    {compact && (acts && !undo ? <ChangeBar>{acts}</ChangeBar> : undo && <AppliedBar published={proposal.published} revert={{ run: undo }} onPublish={onPublish}>{acts}</AppliedBar>)}
  </>
  return <>
    <PageHead title="Import from code" up={{ text: 'Changes', to: href({ page: 'project', id: repo, area: 'changes' }) }} line={status} note={writesNote(proposal)} acts={acts || undefined} />
    <div className="body">
      <div className="sum">
        <div><b>{c.changedColors || c.modeColors ? c.newColors + c.changedColors + c.modeColors : totals.colors}{detail.source.kind === 'css' && c.distinctColors > 0 && <s>{c.distinctColors} distinct</s>}</b><small>{c.changedColors || c.modeColors ? [plural(c.newColors, 'new color'), c.changedColors ? c.changedColors + ' changed' : '', c.modeColors ? c.modeColors + ' ' + (c.modeColors === 1 ? 'gets ' : 'get ') + modeValue(detail.newModes) : ''].filter(Boolean).join(', ') : 'color tokens'}</small></div>
        <div><b>{Math.max(1, modes.length)}{modes.length > 1 && <s>{modes.length < 3 ? modes.join(' and ') : modes.slice(0, -1).join(', ') + ' and ' + modes[modes.length - 1]}</s>}</b><small>{modes.length > 1 ? 'modes' : 'mode'}</small></div>
        <div><b>{totals.typography}{c.fontSizes > 0 && <s>{plural(c.fontSizes, 'size')} in the code</s>}</b><small>type tokens</small></div>
        <div><b>{totals.radius}{c.radii > 0 && <s>{c.radii} in the code</s>}</b><small>radius tokens</small></div>
      </div>
      {bar}
      {run.questions.length > 0 && <section className="sec"><div className="sh"><h2>Questions</h2><small>{open.length ? open.length + ' open' : run.questions.length + ' answered'}</small></div>
        <div className="lines2 qs">{run.questions.map(q => <div key={q.id}><b><Icon name={q.answer ? 'check-circle' : 'circle-dashed'} size={14} />{q.kind === 'type' ? q.keys![0] : q.kind === 'fontsize' ? 'Font sizes' : q.mode + ' as a mode'}</b>
          <small>{q.answer ? q.kind === 'fontsize' ? q.answer === 'scale' ? 'A type scale, in a second change once this one is applied.' : 'Kept as they are for now. Check lists them, so you can make a type scale later.' : q.kind === 'mode' && q.answer === 'add' ? 'Added. ' + q.mode + ' is a new mode, with values for ' + plural(q.values!, 'token') + (q.where ? ' from ' + q.where : '') + '.' : q.options.find(o => o.id === q.answer)!.label + '.' : q.text + ' Answer in the conversation.'}</small></div>)}</div></section>}
      {detail.areas.length > 0 && <section className="sec"><div className="sh"><h2>{detail.areas.every(a => a.rows.every(r => r.status === 'new')) ? 'New tokens' : 'Tokens'}</h2><small>{plural(detail.areas.reduce((n, a) => n + a.rows.length, 0), 'token')}</small></div>
        <div className="pt imp" style={{ ['--wide' as string]: cols, ['--n' as string]: Math.max(1, modes.length) }}>
          {detail.areas.map(({ area, rows }) => <Fragment key={area}>
            <div className="gh"><span style={{ gridColumn: 'span 1' }}>{area}<small>{rows.length}</small></span>{head.map(h => <span className="hl" key={h}>{h}</span>)}<span className="hl wide">Now in the code</span><span className="hl r wide">Used</span></div>
            {rows.map(row => <div className="tr" key={row.key}><span className="k"><TokenName text={row.key} />{row.status === 'changed' && <small className="dim"> · changes</small>}{row.status === 'mode' && <small className="dim"> · adds {list(detail.newModes)}</small>}</span>
              {(modes.length > 1 ? modes : ['']).map((m, i) => <span key={m || i} className={cx('cell', i > 0 && 'dimhx')} title={row.values[i]}>{row.values[i] || (row.previews?.[i] && row.previews[i]!.kind !== 'plain') ? row.swatches[i] ? <span className="hx2"><i style={{ background: row.swatches[i] }} />{row.hex?.[i] ?? row.values[i]}</span>
                : row.previews?.[i] && row.previews[i]!.kind !== 'plain' && row.previews[i]!.kind !== 'color' ? <span className="hx2 pv"><PreviewTile preview={row.previews[i]!} />{row.values[i]}</span> : row.values[i] : <span className="dim">Same</span>}</span>)}
              <span className="code2 cell wide">{row.variable}{row.file && <small className="dim"> · {row.file}</small>}</span><span className="m r wide">{row.used}</span></div>)}
          </Fragment>)}
        </div></section>}
      {error && <p className="d-err" style={{ marginTop: 16 }}>{error}</p>}
    </div>
    {compact && (acts && !undo ? <ChangeBar>{acts}</ChangeBar> : undo && <AppliedBar published={proposal.published} revert={{ run: undo }} onPublish={onPublish}>{acts}</AppliedBar>)}
  </>
}

