// Check (build step 7), from the design check() and tools/loop.py spacing_change(): the findings page
// (filters by area, one row per finding with its one action, the evidence under its row, clean areas in one line), a
// finding's fix as a change that edits the code, and the check status the Overview and the floating bar show.
import { DiffCode } from './code-block.tsx'
import { diffLines, lineCount, type CodeEdit } from './diff-lines.ts'
import { Prose } from './reply.tsx'
import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react'
import type { CheckEvent, CheckRun } from '../../server/check.ts'
import { cleanAreas, cleanColorsAsk, cleanSizesAsk, countLabel, sizesOf } from '../../shared/check-run.ts'
import { changesInModes, checkAreas, checkSteps, findSourceAsk, handsOff, readableAsk, type Area, type Finding, type Place, type QuietPair } from '../../shared/check.ts'
import { modesOf, type Proposal } from '../../shared/system.ts'
import { ratioText } from '../../shared/contrast.ts'
import type { Thread, Workspace } from '../../shared/workspace.ts'
import { api, isPublic, request, stream } from '../api.ts'
import './adopt.css'
import { TokenName } from './areas-parts.tsx'
import { Icon, RepoTile } from './icons.tsx'
import { NOT_SET, REMOVED, cssEditCells, plural, version, wroteNote } from './model.ts'
import { revertedBy, statusOf } from '../../shared/changes.ts'
import { stylesTip } from './open-rows.tsx'
import { ago } from './pages.tsx'
import { WorkStage, type StagePill } from './references.tsx'
import { areas as areaTitles, go, href } from './route.ts'
import { ActionError, AppliedBar, ChangeBar, FloatBar, PageHead, cx, useCompact } from './shell.tsx'
import { Empty } from './states.tsx'

const scope = (id: string) => '/api/workspace/' + id
export const checkApi = {
  last: (id: string) => request<CheckRun | null>(scope(id) + '/check'),
  /** Stop on a Check sent as a message: the last results come back, and the turn reads Stopped. */
  stop: (id: string) => request<{ thread: Thread | null }>(scope(id) + '/check-stop', {}),
  /** Runs Check, telling each step as it starts and ends; resolves with the run */
  async run(id: string, thread: boolean, onStep: (label: string, state: StagePill['state']) => void, retry = false) {
    let run: CheckRun | undefined
    await stream<CheckEvent>(scope(id) + '/check', { thread, retry }, event => {
      if (event.type === 'error') throw new Error(event.text)
      if (event.type === 'step') onStep(event.label, event.state)
      else run = event.run
    })
    if (!run) throw new Error('Check stopped before it finished.')
    return run
  },
  fix: (id: string, finding: string, choice?: string) => request<Proposal>(scope(id) + '/check-fix', { id: finding, ...(choice ? { choice } : {}) }),
  /** D112: one change for every finding shown (or one area's) */
  /** Keep them for now: the answer to the type scale question (D108) */
  keep: (id: string) => request<{ ok: boolean }>(scope(id) + '/check-keep', {}),
  fixAll: (id: string, area?: string) => request<{ proposal?: Proposal }>(scope(id) + '/check-fix-all', area ? { area } : {})
}

// Stop ends the pacing at once (coordinator 16 Dec 12:45)
/** The composer's busy line, the same words on Check while an agent turn runs (coordinator 16 Dec 12:45) */
export const busyNote = 'Declar is still working here. Send opens when it ends.'
const pause = (ms: number, signal?: AbortSignal) => new Promise<void>(done => { if (signal?.aborted) return done(); const t = setTimeout(done, Math.max(0, ms)); signal?.addEventListener('abort', () => { clearTimeout(t); done() }, { once: true }) })

export function useCheck(workspace: Workspace | undefined, show: (thread: Thread) => void, refresh: () => void) {
  const repo = workspace?.repo.id
  const [run, setRun] = useState<CheckRun | null>()
  const [running, setRunning] = useState(false)
  const [steps, setSteps] = useState<{ label: string; state: StagePill['state'] }[]>([])
  const [error, setError] = useState('')
  const live = !!repo && (repo !== 'example' || isPublic) && !!workspace?.initialized
  const revision = workspace?.revision
  useEffect(() => { setRun(undefined); if (live) void checkApi.last(repo!).then(setRun, () => setRun(null)) }, [repo, live])
  const showThread = useCallback(async (id?: string) => { if (!repo || !id) return; const t = (await api.threads(repo)).find(item => item.id === id); if (t) show(t) }, [repo, show])
  // tell: each step as it starts, after pacing, for the conversation's status line when Check was sent as a message
  const start = useCallback(async (thread: boolean, retry = false, tell?: (label: string) => void, signal?: AbortSignal): Promise<CheckRun | undefined> => {
    if (!repo) return
    setRunning(true); setError('')
    // Every step waits until the server says it started (sc-check-working: real progress). Try again shows only the steps it re-runs.
    const failed = retry ? run?.failed?.map(f => f.label) : undefined
    setSteps(workspace ? checkSteps(workspace.system).filter(step => !failed?.length || failed.includes(step.label)).map(step => ({ label: step.label, state: '' })) : [])
    // Paced as the first run's setup is (16 Dec 11:32): a step shows at least 600 ms, and a list that had to wait holds
    // 1.5 s before the results. A slow check takes its real time, with nothing added. Reduced motion keeps the timing.
    const shown = new Map<string, number>()
    let chain = Promise.resolve(), paced = false
    const onStep = (label: string, state: StagePill['state']) => { chain = chain.then(async () => {
      const since = shown.get(label)
      if (state === 'n') shown.set(label, Date.now())
      // Only a Check the person asked for is paced: the quiet re-check after a change shows no steps to watch
      else if (thread && since !== undefined && Date.now() - since < 600) { paced = true; await pause(600 - (Date.now() - since), signal) }
      setSteps(list => list.map(step => step.label === label ? { ...step, state } : step))
      if (state === 'n' && !signal?.aborted) tell?.(label)
    }) }
    try {
      const next = await checkApi.run(repo, thread, onStep, retry)
      await chain
      if (paced) await pause(1500, signal)
      // Stopped: the page stays on its last results
      if (signal?.aborted) { setRun(await checkApi.last(repo)); return undefined }
      setRun(next); if (thread) await showThread(next.thread)
      return next
    } catch (e) { await chain; setError((e as Error).message) } finally { setRunning(false) }
  }, [repo, showThread, workspace, run?.failed])
  // The status stays true to the code: a system that changed since the last run is checked again, quietly
  useEffect(() => { if (live && run && revision && run.revision !== revision && !running) void start(false) }, [live, run, revision, running, start])
  const fix = useCallback(async (finding: string, choice?: string) => {
    if (!repo) throw new Error('Open a project first.')
    const proposal = await checkApi.fix(repo, finding, choice)
    setRun(await checkApi.last(repo))
    refresh()
    await showThread(run?.thread)
    return proposal
  }, [repo, refresh, showThread, run?.thread])
  const fixAll = useCallback(async (area?: string) => {
    if (!repo) throw new Error('Open a project first.')
    const { proposal } = await checkApi.fixAll(repo, area)
    setRun(await checkApi.last(repo))
    refresh()
    await showThread(run?.thread)
    return proposal
  }, [repo, refresh, showThread, run?.thread])
  const reload = useCallback(async () => { if (live) setRun(await checkApi.last(repo!)) }, [repo, live])
  const keep = useCallback(async () => { if (!repo) return; await checkApi.keep(repo); await showThread(run?.thread) }, [repo, showThread, run?.thread])
  const pendingFix = (finding: Finding) => {
    if (!run || !workspace) return undefined
    if (finding.fixedBy && workspace.proposals.some(p => p.id === finding.fixedBy && p.status === 'pending')) return finding.fixedBy
    // A finding in a pending Fix all change (D112)
    if (run.fixAll?.findings.includes(finding.id) && workspace.proposals.some(p => p.id === run.fixAll!.proposal && p.status === 'pending')) return run.fixAll.proposal
    const drafted = Object.entries(run.fixes).find(([id, f]) => f.id === finding.id && workspace.proposals.some(p => p.id === id && p.status === 'pending'))?.[0]
    // A contrast finding Declar drafted in the conversation (Make it readable with no passing step): its pending change
    return drafted ?? (finding.kind === 'contrast' && finding.token ? workspace.proposals.find(p => p.status === 'pending' && p.author === 'Declar' && p.changes.some(c => c.kind === 'token' && c.id === finding.token))?.id : undefined)
  }
  return { run, running, steps, error, start, fix, fixAll, keep, pendingFix, reload, label: run ? countLabel(run.findings.length, run.typed, sizesOf(run)) : undefined }
}
export type CheckState = ReturnType<typeof useCheck>

// ---------- The evidence under a finding's row
function Evidence({ finding }: { finding: Finding }) {
  if (finding.places) return <div className="dblk">{finding.places.slice(0, 40).map(p => <div className="dl one" key={p.file + p.line}>
    <span className="no">{p.line}</span><span className="mk" /><code title={p.file}>{under(p.before.trim(), finding.literal ?? p.value)}</code></div>)}
    {finding.places.length > 40 && <div className="dl one"><span className="no" /><span className="mk" /><code className="dim">{plural(finding.places.length - 40, 'more place')}</code></div>}</div>
  if (finding.pairs) return <div className="ckev">{finding.pairs.map((p, i) => <div className="row" key={i}><span>{p.fg} on {p.bg}</span><span className="dim">{p.mode || 'All modes'}</span><span className="dim">{ratioText(p.ratio)} of {p.needs}</span></div>)}</div>
  // The old theme block: where it is, so Show where opens to something (test round 9, Dana)
  if (finding.theme) return <div className="ckev"><div className="row"><span>{finding.theme.file}</span><span /><span className="dim">lines {finding.theme.start} to {finding.theme.end}</span></div></div>
  return <div className="ckev">{(finding.tokens ?? []).map(key => <div className="row" key={key}><span>{key}</span><span /><span className="dim">{finding.kind === 'duplicate' ? 'same as ' + finding.token : 'not read'}</span></div>)}</div>
}
/** "Color is clean", "Color and Spacing are clean", "Color, Typography, and Radius and borders are clean" (D055: the serial comma, since one area's name has an and) */
/** All clear (sc-states-2): what Check read, in one line */
function nothingFound(workspace: Workspace, paths?: string[]) {
  const tokens = Object.values(workspace.system.tokens)
  const colors = tokens.filter(t => t.type === 'color').length, dimensions = tokens.filter(t => t.type === 'dimension').length
  const components = Object.keys(workspace.system.components).length
  const parts = [colors && plural(colors, 'color'), dimensions && plural(dimensions, 'dimension'), components && plural(components, 'component'),
    paths?.length && (paths.length <= 2 ? paths.join(' and ') : plural(paths.length, 'file'))].filter(Boolean)
  return 'Nothing found' + (parts.length ? ' in ' + (parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0]) : '') + '.'
}
export const cleanLine = (clean: string[]) => clean.length === 1 ? clean[0] + ' is clean' : clean.length === 2 ? clean[0] + ' and ' + clean[1] + ' are clean' : clean.slice(0, -1).join(', ') + ', and ' + clean[clean.length - 1] + ' are clean'
function under(text: string, literal: string): ReactNode {
  const parts = text.split(new RegExp('(' + literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'i'))
  return parts.map((part, i) => i % 2 ? <u key={i}>{part}</u> : part)
}

/** The failing pairs Declar couldn't confirm are used together: one quiet line at the end of the Contrast findings, label style in
 *  ink-3, and Show opens the same rows (name over "on fill", the ratio per mode) with no fix and no badge (build questions,
 *  14 Dec 00:52; no design frame draws it yet, docs/overnight-decisions.md). Left out when there are none. */
export function QuietPairs({ pairs }: { pairs: QuietPair[] }) {
  const [open, setOpen] = useState(false)
  if (!pairs.length) return null
  return <div className="ckq">
    <p>{plural(pairs.length, 'more pair')} Declar couldn’t confirm {pairs.length === 1 ? 'is' : 'are'} used together · <button className="lnk" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</button></p>
    {open && <div className="ckqr">{pairs.map(pair => <div className="qrow" key={pair.fg + '|' + pair.bg}>
      <span className="qn"><span className="qf">{pair.fg}</span><span>on {pair.bg}</span></span>
      <span className="qm">{pair.ratios.map(r => <span key={r.mode}>{(r.mode ? r.mode + ' ' : '') + ratioText(r.ratio)}</span>)}</span></div>)}</div>}
  </div>
}

export function CheckPage({ workspace, state, onReview, onAsk, onCheck, agentBusy, initialArea }: { /** Opened from an area page's findings count: filtered to that area (16 Dec 17:05) */ initialArea?: string; /** An agent turn is running: Check waits, as Send does */ agentBusy?: boolean; /** Check and Check again, sent into the conversation as a typed message is */ onCheck?: () => void; workspace: Workspace; state: CheckState; onReview: (id: string) => void
  /** A finding Declar drafts in the conversation, with its token attached (design thread, 14 Dec 02:09) */ onAsk: (text: string, context: string[]) => void }) {
  const { run } = state
  const compact = useCompact()
  // Components (a source file that's gone) comes after the areas Check reads from the code
  const at = (a: Area) => (i => i < 0 ? checkAreas.length : i)(checkAreas.indexOf(a))
  const [picked, setArea] = useState(initialArea ?? 'All')
  const [open, setOpen] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const repo = workspace.repo.id
  const up = { text: 'Overview', to: href({ page: 'project', id: repo, area: 'overview' }) }
  const again = <button className="d-btn quiet" disabled={state.running || agentBusy} title={agentBusy ? busyNote : undefined} onClick={() => void (onCheck ? onCheck() : state.start(true))}><Icon name="arrows-clockwise" size={14} />{run ? 'Check again' : 'Check'}</button>
  if (!workspace.initialized) return <><PageHead title="Check" up={up} line="Check reads the system file. Import from code or start a system first." /><div className="body" /></>
  // The shared work stage while Check runs (sc-check-working): what it reads, then what it checks, in order
  if (state.running) {
    // Icons as the frame draws them: a sun for Light, a moon for Dark, then each area's own
    const icon = (label: string) => ({ 'Contrast in Light': 'sun', 'Contrast in Dark': 'moon', Color: 'palette', Typography: 'text-aa', Spacing: 'arrows-out-line-horizontal', 'Radius and borders': 'corners-out' } as Record<string, string>)[label] ?? 'circle-half'
    const pills: StagePill[] = state.steps.map(step => ({ ...step, icon: icon(step.label) }))
    const now = pills.find(pill => pill.state === 'n') ?? [...pills].reverse().find(pill => pill.state) ?? pills[0]
    return <div className="body"><WorkStage sources={[<RepoTile />]} line={now ? 'Checking ' + now.label.charAt(0).toLowerCase() + now.label.slice(1) : ''}
      meta={<>{workspace.repo.name} · version {version(workspace)} · nothing changes while Declar checks</>} pills={pills} /></div>
  }
  if (!run) return <><PageHead title="Check" up={up} line={state.running ? 'Checking…' : state.error || 'Not checked yet'} acts={again} />{compact && <ChangeBar label="Check actions">{again}</ChangeBar>}<div className="body" />{!compact && <FloatBar />}</>
  // An area that couldn't be checked keeps its filter and shows one row (never a finding, never clean)
  const failed = run.failed ?? []
  const areas = [...new Set([...run.findings.map(f => f.area), ...failed.flatMap(f => f.areas)])].sort((a, b) => at(a) - at(b))
  // A filter with no tab here (the color page's count while only contrast fails, QA 16 Dec 22:23) opens on All, never on nothing
  const area = areas.includes(picked as Area) ? picked : 'All'
  const shown = run.findings.filter(f => area === 'All' || f.area === area)
  const notChecked = failed.filter(f => area === 'All' || f.areas.includes(area as Area))
  // After the findings, under All and Color, and never counted (sc-check-typed-colors)
  const inColor = area === 'All' || area === 'Color', typed = inColor ? run.typed : undefined, palette = inColor ? run.palette : undefined
  const typedTitle = typed && plural(typed.count, 'color') + (typed.count === 1 ? ' has' : ' have') + ' no name', typedSub = typed && (typed.count === 1 ? typed.top + ', typed by hand in ' : 'Typed by hand again and again, like ' + typed.top + ' in ') + plural(typed.places, 'place')
  const paletteTitle = palette && plural(palette.count, 'Tailwind color') + (palette.count === 1 ? ' isn’t' : ' aren’t') + ' in your system'
  // The same for sizes, under All and the area they belong to
  const sizes = sizesOf(run, area), sizesTitle = sizes && plural(sizes.count, 'size') + (sizes.count === 1 ? ' has' : ' have') + ' no name', sizesSub = sizes && (sizes.count === 1 ? sizes.top + ', typed by hand in ' : 'Typed by hand again and again, like ' + sizes.top + ' in ') + plural(sizes.places, 'place')
  const clean = cleanAreas(run)
  const act = async (finding: Finding, choice?: 'disabled' | 'readable') => {
    const pending = state.pendingFix(finding)
    if (pending) return onReview(pending)
    setBusy(finding.id); setError('')
    try { const proposal = await state.fix(finding.id, choice); onReview(proposal.id) } catch (e) { setError((e as Error).message) } finally { setBusy('') }
  }
  // D112 Fix all: off while Check runs, while one is drafted, and while a Fix all change waits for review
  const allPending = !!run.fixAll && workspace.proposals.some(p => p.id === run.fixAll!.proposal && p.status === 'pending')
  const fixing = busy === 'fix-all'
  const fixAll = async () => {
    setBusy('fix-all'); setError('')
    try { const proposal = await state.fixAll(area === 'All' ? undefined : area); if (proposal) onReview(proposal.id) } catch (e) { setError((e as Error).message) } finally { setBusy('') }
  }
  const inFix = run.findings.filter(f => state.pendingFix(f)).length
  // Places in the code a fix rewrites; a type scale's sizes are one question, not places (sc-check-many-applied)
  const places = run.findings.reduce((n, f) => n + (f.kind === 'type-scale' ? 0 : f.places?.length ?? 0), 0)
  const acts = run.findings.length ? <>{again}<button className="d-btn primary" disabled={state.running || fixing || allPending} onClick={() => void fixAll()}>Fix all</button></> : again
  const line = countLabel(run.findings.length, run.typed, sizesOf(run)) + (inFix ? ' · ' + inFix.toLocaleString('en-US') + ' in a pending fix' : '') + (places ? ' · ' + plural(places, 'place') : '') + ' · checked ' + (ago(run.at) === 'just now' ? 'just now' : ago(run.at)) + ' on version ' + run.version
  return <>
    <PageHead title="Check" up={up} line={state.running ? 'Checking…' : line} acts={acts} />
    {/* On a phone the head has no actions: Check again and Fix all sit in the bottom bar (sc-phone-check, 16 Dec 13:45) */}
    {compact && <ChangeBar label="Check actions">{acts}</ChangeBar>}
    <div className="body">
      <div className="ckf">
        {run.findings.length + failed.length > 0 && <span className="d-seg2" role="tablist">{['All', ...areas].map(a => <button key={a} role="tab" aria-selected={a === area} className={a === area ? 'on' : ''} onClick={() => setArea(a)}>{a}{(n => n > 0 || a === 'All' ? <small>{n}</small> : null)(a === 'All' ? run.findings.length : run.findings.filter(f => f.area === a).length)}</button>)}</span>}
        {run.findings.length + failed.length > 0 && clean.length > 0 && <span className="ckc"><Icon name="check-circle" size={14} />{cleanLine(clean)}</span>}
      </div>
      {run.findings.length + failed.length === 0 && !typed && !sizes && !palette && <Empty icon="check-circle" text={nothingFound(workspace, run.paths)} />}
      {(shown.length + notChecked.length > 0 || typed || sizes || palette) && <div className={cx('pfl ckl', compact && 'ovn')}>{notChecked.map(f => <div className="pfw fr" key={'failed|' + f.label}><div className="pf"><span className="pi"><Icon name="x-circle" size={14} /></span><b>{f.label} wasn’t checked</b><small title={f.reason}>{f.reason}</small>
        <button className="d-btn on-window" disabled={state.running} onClick={() => void state.start(false, true)}>Try again</button></div></div>)}{shown.map(f => {
        const pending = state.pendingFix(f)
        const label = pending ? 'Review fix' : f.action
        // The whole row shows where, except a button in it (build questions 16 Dec 19:25)
        const where = f.kind !== 'missing-source' ? (event: React.MouseEvent) => { if (!(event.target as Element).closest('button:not(.cv), a, input')) setOpen(open === f.id ? '' : f.id) } : undefined
        return <div className="pfw fr" key={f.id}><div className={cx('pf', where && 'tap')} onClick={where}><span className="pi"><Icon name="warning" size={14} /></span><b title={f.title}>{f.title}</b><small title={f.sub}>{f.sub}</small>
          {/* Every contrast finding offers Ask Declar to fix first (20 Dec; it was Make it readable); Disabled only follows on de-emphasized text (design, 14 Dec 01:47) */}
          {f.kind === 'contrast' && !pending ? <><button className="d-btn on-window" disabled={busy === f.id} onClick={() => handsOff(f) ? onAsk(readableAsk(f), ['token:' + f.token]) : void act(f, 'readable')}>Ask Declar to fix</button>
            {f.asks && <button className="d-btn on-window" disabled={busy === f.id} onClick={() => void act(f, 'disabled')}>Disabled only</button>}</>
            : label && <button className="d-btn on-window" aria-label={label} disabled={busy === f.id} onClick={() => void act(f)}>{verb(label)}</button>}
          {f.kind === 'missing-source' && <FindIt finding={f} workspace={workspace} onAsk={onAsk} />}
          {f.kind !== 'missing-source' && <button className="cv cvb" aria-label={open === f.id ? 'Hide where' : 'Show where'} aria-expanded={open === f.id} onClick={event => { event.stopPropagation(); setOpen(open === f.id ? '' : f.id) }}><Icon name={open === f.id ? 'caret-up' : 'caret-down'} size={12} /></button>}</div>
          {open === f.id && <div className="pfx"><Evidence finding={f} /></div>}</div>
      })}
        {typed && <div className="pfw fr"><div className="pf"><span className="pi"><Icon name="palette" size={14} /></span><b title={typedTitle}>{typedTitle}</b>
          <small title={typedSub}>{typedSub}</small>
          <button className="d-btn on-window" disabled={agentBusy} title={agentBusy ? busyNote : undefined} onClick={() => onAsk(cleanColorsAsk, [])}>Clean up</button></div></div>}
        {sizes && <div className="pfw fr"><div className="pf"><span className="pi"><Icon name="ruler" size={14} /></span><b title={sizesTitle}>{sizesTitle}</b>
          <small title={sizesSub}>{sizesSub}</small>
          <button className="d-btn on-window" disabled={agentBusy} title={agentBusy ? busyNote : undefined} onClick={() => onAsk(cleanSizesAsk(run, area), [])}>Clean up</button></div></div>}
        {palette && <div className="pfw fr"><div className="pf"><span className="pi"><Icon name="palette" size={14} /></span><b title={paletteTitle}>{paletteTitle}</b>
          <small>{palette.count === 1 ? palette.top : 'Like ' + palette.top}</small>
          <button className="d-btn on-window" onClick={() => go({ page: 'project', id: repo, area: 'color' })}>Open Color</button></div></div>}</div>}
      {(area === 'All' || area === 'Contrast') && <QuietPairs pairs={run.unconfirmed ?? []} />}
      {error && <p className="d-err" style={{ marginTop: 16 }}>{error}</p>}
    </div>
    {/* The frame draws the bottom bar alone on a phone: the findings pill would sit on it */}
    {!compact && <FloatBar checks={state.label} />}
  </>
}

/** Find it: hands a missing source file to Declar, which looks for where it moved and drafts the new path (design, 14 Dec 09:45) */
export const FindIt = ({ finding, workspace, onAsk }: { finding: Finding; workspace: Workspace; onAsk: (text: string, context: string[]) => void }) =>
  <button className="d-btn on-window" onClick={() => onAsk(findSourceAsk(finding, workspace.system.components[finding.component!]?.name ?? finding.component!), ['component:' + finding.component])}>Find it</button>

// ---------- Needs you, on the Overview: findings after the pending changes, each with its one action
/** The findings Needs you shows: the ones with an action or a fix waiting, three at most. Needs you shows only when there is a
 *  pending change or one of these (QA 16 Dec 14:10: the heading over an empty row when every finding had no action) */
// D120 (approved 20 Dec): on a phone a row's button shows only its verb ("Remove"), never a cut
// label; the row's title and detail already say what it removes, and the full label stays the button's name for screen readers
const verb = (label: string) => { const m = /^(?!Ask\b|Review\b)(\S+)(\s\S+\s.+)$/.exec(label); return m ? <>{m[1]}<span className="vrest">{m[2]}</span></> : label }
export const shownFindings = (state: CheckState) => (state.run?.findings ?? []).filter(f => f.action || state.pendingFix(f)).slice(0, 3)
export function FindingRows({ state, onReview }: { state: CheckState; onReview: (id: string) => void }) {
  const [error, setError] = useState('')
  const shown = shownFindings(state)
  if (!shown.length) return null
  const act = async (f: Finding) => {
    const pending = state.pendingFix(f)
    if (pending) return onReview(pending)
    try { onReview((await state.fix(f.id)).id) } catch (e) { setError((e as Error).message) }
  }
  // The button carries the short action, as on Check: a contrast finding's is Make it readable, never the fix's sentence, which
  // the change itself shows (16 Dec 15:25; build questions 15:40). The title stays one line, its full text in a tooltip.
  const label = (f: Finding) => f.kind === 'contrast' ? 'Ask Declar to fix' : f.action ?? ''
  return <>{shown.map(f => <div className="pfw nyr" key={f.id}><div className="pf"><span className="pi"><Icon name="warning" size={14} /></span><b title={f.title}>{f.title}</b><small title={f.sub}>Finding · {f.sub.replace(/^[A-Z][a-z]+ · /, '')}</small>
    <button className="d-btn on-window" title={state.pendingFix(f) ? undefined : label(f)} aria-label={state.pendingFix(f) ? undefined : label(f)} onClick={() => void act(f)}>{state.pendingFix(f) ? 'Review' : verb(label(f))}</button></div></div>)}
    {error && <p className="d-err">{error}</p>}</>
}

// ---------- A change that edits the code (a Check fix), as the design's spacing-change: why, every line as a table, the full diff and what was left alone
export function CodeChange({ workspace, proposal, finding, onDecide, onUndo, onRevert, onPublish, checks }: { workspace: Workspace; proposal: Proposal; finding?: Finding; onDecide: (decision: 'apply' | 'reject') => Promise<void>; onUndo?: () => Promise<void>; onRevert?: () => Promise<void>; onPublish?: () => void; checks?: string }) {
  const [open, setOpen] = useState('')
  const [error, setError] = useState('')
  const repo = workspace.repo.id
  const edits = proposal.changes.flatMap(c => c.kind === 'code' && c.value ? c.value.edits.map(e => ({ file: c.id, ...e })) : [])
  const files = [...new Set(edits.map(e => e.file))]
  const pending = proposal.status === 'pending', undone = revertedBy(workspace.proposals, proposal)
  // An edit that adds lines counts them: "1 line" sat over a diff of five (test round 9, Omar)
  const [added, removed] = lineCount(edits), changed = Math.max(added, removed)
  // One decision at a time: a second click while the first is on its way would ask the server twice and show its
  // "already reviewed" error over the Rejected state (live re-test, 13 Dec)
  const [busy, setBusy] = useState(false)
  const run = (action: () => Promise<void>) => { setBusy(true); setError(''); action().catch(e => setError((e as Error).message)).finally(() => setBusy(false)) }
  const decide = (d: 'apply' | 'reject') => run(() => onDecide(d))
  // As on every change page (D042): a rejected change can be undone
  const compact = useCompact()
  const acts = pending ? <><button className="d-btn quiet" disabled={busy} onClick={() => decide('reject')}>Reject</button><button className="d-btn primary" disabled={busy} onClick={() => decide('apply')}>Apply change</button></>
    : proposal.status === 'rejected' && onUndo ? <button className="d-btn" disabled={busy} onClick={() => run(onUndo)}><Icon name="arrow-counter-clockwise" size={14} />Undo</button>
    // Applied: Revert, and its pull request, as on every change page (test round 9, Omar: this page had neither)
    : proposal.status === 'applied' ? <>{proposal.published?.url && <a className="d-btn" href={proposal.published.url} target="_blank" rel="noreferrer"><Icon name="arrow-square-out" size={14} />Open on GitHub</a>}
      {onRevert && !undone && proposal.published?.state !== 'merged' && <button className="d-btn" disabled={busy} onClick={() => run(onRevert)}><Icon name="arrow-counter-clockwise" size={14} />Revert</button>}</> : undefined
  // The status and version every other place says; this page counted its own and was one ahead (rounds 8 and 9: version 3 beside 2)
  const st = statusOf(workspace.proposals, proposal), [name, ...rest] = st.label.split(' · ')
  const status = <><span className={cx('d-status', st.cls)}>{name}</span>
    <span className="dim">&nbsp;· {[...rest, plural(changed, 'line') + ' of code'].join(' · ')} · {pending || !proposal.decided ? 'by ' + proposal.author + ', ' + ago(proposal.created) : 'by you, ' + ago(proposal.decided)}</span></>
  const places = new Map((finding?.places ?? []).map(p => [p.file + ':' + p.line, p]))
  const literal = finding?.literal
  const token = finding?.token
  const steady = !finding || !changesInModes(finding)
  // An agent's edit, one value per property; an empty side ("Not set", "Removed") keeps its place in ink-3 (design questions, sc-change)
  const values = (list: string[], was: boolean) => <span className={was ? 'o' : undefined} title={list.join(', ')}>{list.map((v, i) => <Fragment key={i}>{i > 0 && ', '}{v === NOT_SET || v === REMOVED ? <span className="empty">{v}</span> : v}</Fragment>)}</span>
  const cell = (p: Place | undefined, text: string, swap: boolean) => {
    if (!p || !literal) return <span className={swap ? undefined : 'o'}>{text.trim()}</span>
    const parts = p.value.split(new RegExp('(' + literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'i'))
    return <span className={swap ? undefined : 'o'}>{parts.map((part, i) => i % 2 ? <u key={i}>{swap ? token : part}</u> : part)}</span>
  }
  return <>
    <PageHead title={proposal.title} up={{ text: 'Changes', to: href({ page: 'project', id: repo, area: 'changes' }) }} line={status} note={undone ? undefined : wroteNote(proposal)} acts={acts} />
    {/* On a phone the actions sit in the bar, as on every change page (sc-phone-change), a rejected change's Undo too */}
    {compact && acts && (proposal.status !== 'applied' ? <ChangeBar>{acts}</ChangeBar> : <AppliedBar published={proposal.published} revert={onRevert && !undone ? { busy, run: () => run(onRevert) } : undefined} onPublish={onPublish}>{acts}</AppliedBar>)}
    <div className="body">
      <ActionError text={error} />
      <div className="blk"><div className="why"><Prose text={proposal.rationale} system={workspace.system} /></div></div>
      <div className="blk"><h2 className="s">What changes<small>{plural(changed, 'line')}{finding ? steady ? ' · same value' : ' · other modes follow the token' : ''}</small></h2>
        <div className="sptbl"><div className="h"><span>Line</span><span>Rule</span><span>Sets</span><span>{proposal.status === 'applied' ? 'Before' : 'Now'}</span><span>{proposal.status === 'applied' ? 'Now' : 'After'}</span></div>
          {edits.map(e => {
            const p = places.get(e.file + ':' + e.line)
            // An agent's edit has no Check finding: the cells come from the CSS lines themselves (live re-test, 13 Dec)
            const c = p ? undefined : cssEditCells(e)
            return <div key={e.file + e.line}><span className="n">{e.line}</span><span className="r" title={files.length > 1 || (c && !c.rule) ? e.file : undefined}>{p?.selector ?? (c?.rule || e.file)}</span><span>{p?.property ?? c?.sets ?? ''}</span>
              {c ? <>{values(c.now, true)}{values(c.after, false)}</> : <>{cell(p, e.before, false)}{cell(p, e.after, true)}</>}</div>
          })}
        </div></div>
      <div className="pfl">
        {files.map(file => { const [n, gone] = lineCount(edits.filter(e => e.file === file)); return <div className="pfw" key={file}><div className="pf tap" onClick={() => setOpen(open === file ? '' : file)}><span className="pi"><Icon name={/\.(css|scss)$/.test(file) ? 'file-css' : 'file-code'} size={14} /></span><b>{file}</b><small>the full diff · +{n} −{gone}</small>
          <button className="cv cvb" aria-expanded={open === file} aria-label="Show the diff" onClick={event => { event.stopPropagation(); setOpen(open === file ? '' : file) }}><Icon name={open === file ? 'caret-up' : 'caret-down'} size={12} /></button></div>
          {open === file && <div className="pfx"><div className="dblk">{diffRows(edits.filter(e => e.file === file), file)}</div></div>}</div> })}
        {finding?.left && <div className="pfw"><div className="pf"><span className="pi"><Icon name="eye-slash" size={14} /></span><b>Left as they are</b><small>{plural(finding.left.count, 'other ' + finding.literal + ' value')}: {finding.left.why}</small></div></div>}
      </div>
      {stylesTip(proposal, undone || undefined)}
    </div>
    <FloatBar checks={checks} />
  </>
}
/** A file's code edits as diff rows, one list per edit in the edits' order. It takes all of the file's edits, since each one moves
 *  the lines after it */
export const diffRows = (edits: CodeEdit[], path = '') => diffLines(edits).map((lines, n) => lines.map((line, i) =>
  <div className={cx('dl', line.mark === '+' && 'add', line.mark === '-' && 'del')} key={edits[n].line + ' ' + i}><span className="no">{line.a}</span><span className="no">{line.b}</span><span className="mk">{line.mark.trim()}</span><DiffCode text={line.text} path={path} /></div>))
export const isCodeChange = (proposal: Proposal) => proposal.changes.length > 0 && proposal.changes.every(c => c.kind === 'code')
