// The conversation and the composer, two windows on the left of a project (D015). Markup follows the design's Conversation
// components (tools/components.py conversation()): your message, Declar's turn with one status line while it works,
// "Done in 7s · see what I did" when it ends, change cards under the answer, one plain sentence when it fails.
import { earlierDay } from './dates.ts'
export { earlierDay }
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import { linesTouched, type Proposal, type System } from '../../shared/system.ts'
import { Linked, Reply } from './reply.tsx'
import { referenceLinks } from './references.tsx'
import { providerNames, seesImages } from '../../shared/workspace.ts'
import type { ChatMessage, ComposerEvent, Connections, Provider, Reference, Shown, Thread, TurnStep, Workspace } from '../../shared/workspace.ts'
import { ChangeCard as Card, changesApi } from './changes.tsx'
import { PartAsk, PartCard, PartRun, type PartActions } from './parts.tsx'
import { partAsks, partRuns, partStep, type PartAnswer } from './part-words.ts'
import { importLine } from '../../shared/changes.ts'
import { api, isPublic } from '../api.ts'
import { scripted } from '../demo/script.ts'
import { css, duration, sendsOnPick, showsNext, underPage, type RunEnd } from './model.ts'
import { ago } from './pages.tsx'
import { Icon } from './icons.tsx'
import { EnginePicker, Mark, Popover, cx, useCompact } from './shell.tsx'
import { openSettings } from './settings.tsx'
import { droppedFiles, hasFiles } from './figma.tsx'
import { Chips, PlusMenu, ShownItems, Tray, addWhatFits, capLine, isImage, pickAccept, readImage, useAddFilesKey, type Attached } from './composer-parts.tsx'

export const engines = providerNames

type Step = { text: string; at: number }
/** A turn sent as a typed one is, that Declar answers itself rather than an agent: Check and Check again (16 Dec 12:34).
 *  into: the conversation it goes in (none: a new one); work: runs it, tells its steps, and gives back the saved conversation */
export type LocalTurn = { into?: Thread; work: (update: (event: ComposerEvent) => void, signal: AbortSignal) => Promise<Thread | undefined> }
/** The person's answer about a component change (D146), sent as their message; thread: the conversation the change is in */
export type PartReply = { id: string; answer: PartAnswer; thread?: string }
type Run = { text: string; live: string; steps: Step[]; log: TurnStep[]; started: number; error?: string; stopped?: boolean; references?: Reference[]; items?: Shown[]; drafted: string[]; /** A turn Declar starts itself (D124's cleanup): no words of the person's */ own?: true }

// onEnd: how each run ended, so the page can open the change it drafted (D069)
export function useConversation(workspace: Workspace | undefined, provider: Provider, refresh: () => void | Promise<void>, onEnd?: (end: RunEnd) => void) {
  const ended = useRef(onEnd)
  ended.current = onEnd
  const [list, setList] = useState<Thread[]>([])
  const [thread, setThread] = useState<Thread>()
  const [run, setRun] = useState<Run>()
  const [last, setLast] = useState<{ seconds: number; steps: Step[]; log?: Run['log']; thread: string; error?: string; stopped?: boolean; text?: string; live?: string; items?: Shown[]; /** The changes the run drafted */ drafted?: string[]; /** Try again answers the same way */ part?: PartReply; own?: true }>()
  const [engine, setEngine] = useState<Provider>(provider)
  // D132 (ah-reject-reason): a change just rejected in this conversation; the next message says what was wrong
  const [reasonFor, setReasonFor] = useState<string>()
  const reasonRef = useRef<string | undefined>(undefined)
  reasonRef.current = reasonFor
  const [loaded, setLoaded] = useState('')
  const active = useRef<AbortController | null>(null)
  const runRepo = useRef('')
  const repo = workspace?.repo.id
  useEffect(() => {
    // Settings, Home, Guides: an answer that is running keeps going, and shows again back in its project (Settings was a
    // window over the project before D064, and leaving must not stop the agent). Another project stops it.
    if (!repo) return
    if (active.current && runRepo.current === repo) return
    active.current?.abort()
    let live = true
    setThread(undefined); setRun(undefined); setLast(undefined); setLoaded('')
    void api.threads(repo).then(items => { if (!live) return; setList(items); if (items[0]) { setThread(items[0]); setEngine(items[0].provider) } setLoaded(repo) }).catch(() => undefined)
    return () => { live = false }
  }, [repo])
  // Threads Declar wrote on the server (a Library duplicate, an applied draft): read them again, newest first
  const reload = useCallback(async (select?: string) => {
    if (!repo) return
    const items = await api.threads(repo)
    setList(items)
    const next = items.find(item => item.id === select) || items.find(item => item.id === thread?.id)
    setLast(undefined)
    if (next) { setThread(next); setEngine(next.provider) }
  }, [repo, thread])
  useEffect(() => { if (!thread) setEngine(provider) }, [provider, thread])

  // `references` starts a new conversation that drafts a system from them (Start from references, D045)
  // provider: the agent just picked for this message (D068), before the picked one reaches state
  // apart: a conversation of its own, so its draft is never folded into another's (a Check finding handed to Declar)
  // images: screenshots attached in the composer, as Declar measured them (D101)
  const send = useCallback(async (text: string, context: string[], references?: Reference[], provider?: Provider, apart?: boolean, images?: (Extract<Reference, { kind: 'image' }> & { data?: string })[], redo?: string, items?: Shown[], local?: LocalTurn, described?: boolean, /** D124: the import's conversation, where Declar's agent runs the cleanup as its own turn */ cleanup?: string, part?: PartReply) => {
    if (!repo || !text.trim() || active.current) return
    const controller = new AbortController()
    active.current = controller
    runRepo.current = repo
    const started = Date.now()
    let current: Run = { text, live: '', steps: [], log: [], drafted: [], started, ...(references ? { references } : {}), ...(items ? { items } : {}), ...(cleanup ? { own: true as const } : {}) }
    const fresh = !!references || !!apart
    let threadId = cleanup || part?.thread || (fresh ? '' : thread?.id || '')
    if (fresh) setThread(undefined)
    // A turn Declar answers itself (Check): the message goes into the conversation it belongs to, or a new one
    if (local) { threadId = local.into?.id || ''; setThread(local.into || undefined) }
    setRun(current); setLast(undefined)
    const update = (event: ComposerEvent) => {
      if (event.type === 'thread') { threadId = event.thread.id; setThread(event.thread); setList(items => [event.thread, ...items.filter(item => item.id !== event.thread.id)]) }
      if (event.type === 'delta') current = { ...current, live: current.live + event.text }
      if (event.type === 'activity') current = { ...current, steps: [...current.steps, { text: event.text, at: Date.now() }] }
      if (event.type === 'step') current = { ...current, log: [...current.log, event.step] }
      if (event.type === 'error') current = { ...current, error: event.text }
      if (event.type === 'proposal') { if (!current.drafted.includes(event.id)) current = { ...current, drafted: [...current.drafted, event.id] }; refresh() }
      setRun(current)
    }
    try {
      if (local) { const saved = await local.work(update, controller.signal); if (saved) { threadId = saved.id; setThread(saved); setList(list => [saved, ...list.filter(item => item.id !== saved.id)]) } if (controller.signal.aborted) current = { ...current, stopped: true } }
      else await api.compose(repo, { thread: cleanup || part?.thread || (fresh ? undefined : thread?.id), provider: provider ?? engine, text, useSystem: true, context, ...(described ? { described } : {}), ...(cleanup ? { cleanup: true } : {}), ...(part ? { part: { id: part.id, answer: part.answer } } : {}), ...(references ? { references } : {}), ...(items ? { items } : {}), ...(images?.length ? { images } : {}), ...(redo ? { redo } : {}), ...(reasonRef.current && !fresh && !local && !part ? { reason: reasonRef.current } : {}) }, update, controller.signal)
    }
    catch (issue) { current = controller.signal.aborted ? { ...current, stopped: true } : { ...current, error: (issue as Error).message } }
    finally {
      active.current = null
      setLast({ seconds: Math.max(1, Math.round((Date.now() - started) / 1000)), steps: current.steps, log: current.log, thread: threadId, error: current.error, stopped: current.stopped, text: current.text, live: current.live, items: current.items, drafted: current.drafted, ...(part ? { part } : {}), ...(current.own ? { own: true as const } : {}) })
      setRun(undefined)
      refresh()
      ended.current?.({ repo, thread: threadId, drafted: current.drafted, stopped: current.stopped, error: current.error, ...(redo ? { redo } : {}) })
      // A redo stopped here ends on the server, which writes its reply ("I couldn't redo Home: Stopped." with Try again): the
      // conversation shows that reply as soon as it is there, the same as after a reload (usability redo-c035192, 7)
      // Awaited, so the screen's state loads after the server wrote it too ("not redone: Stopped", usability redo-c7cc929, c)
      if (redo && current.stopped && threadId) await (async () => {
        for (let i = 0; i < 20; i++) {
          const items = await api.threads(repo).catch(() => [])
          const saved = items.find(item => item.id === threadId)
          if (saved?.messages.at(-1)?.role === 'assistant') { if (!active.current) { setList(items); setThread(saved); setLast(undefined) } return }
          await new Promise(done => setTimeout(done, 250))
        }
      })()
    }
  }, [repo, thread, engine, refresh])

  const stop = useCallback(() => {
    if (repo && thread) void api.stop(repo, thread.id).catch(() => undefined)
    active.current?.abort()
  }, [repo, thread])
  const fresh = useCallback(() => { if (!active.current) { setThread(undefined); setLast(undefined) } }, [])
  const open = useCallback((id: string) => { const item = list.find(t => t.id === id); if (item && !active.current) { setThread(item); setEngine(item.provider); setLast(undefined) } }, [list])
  // A thread Declar started itself (Import from code, Check) comes in from the server and opens
  const show = useCallback((item: Thread) => { if (active.current) return; setThread(item); setList(items => [item, ...items.filter(t => t.id !== item.id)]); setLast(undefined) }, [])
  // The agent picked is saved with the conversation at once, so a reload shows the pick (usability recheck-92ad273, 2)
  const pick = useCallback((provider: Provider) => {
    setEngine(provider)
    if (!repo || !thread || active.current || thread.provider === provider) return
    void api.pickAgent(repo, thread.id, provider).then(saved => { setThread(saved); setList(items => items.map(item => item.id === saved.id ? saved : item)) }).catch(() => undefined)
  }, [repo, thread])
  // The reason line ends with the message that answers it, or once the conversation changes
  useEffect(() => { if (!run) return; setReasonFor(undefined) }, [run])
  // A Reject on a change's page shows the conversation that change came from and asks there (D133): that ask stays
  useEffect(() => setReasonFor(asked => asked && thread?.messages.some(m => m.proposals?.includes(asked)) ? asked : undefined), [thread?.id, repo])
  return { list, thread, run, last, engine, setEngine, pick, send, stop, fresh, open, show, reload, loaded: loaded === repo, busy: !!run, reasonFor, askReason: setReasonFor, refresh }
}
export type ConversationState = ReturnType<typeof useConversation>

// One plain line per tool (Behavior, Run: Status line)
function statusLine(activity?: string) {
  if (!activity) return 'Working'
  // Check, asked from its button or typed: the step it is on, in its own words (sc-check-working)
  if (/^Check: /.test(activity)) return activity.slice(7)
  const tool = activity.replace(/^Using\s+/i, '').replace(/^mcp__declar__/, '')
  if (/search_system/.test(tool)) return 'Searching the system'
  if (/read_entry|read_source|Reading component code/.test(tool)) return 'Reading the system'
  if (/export_system/.test(tool)) return 'Preparing an export'
  if (/propose_token_import/.test(tool)) return 'Previewing the import'
  if (/propose_change/.test(tool)) return 'Drafting a change'
  if (/run_check|Running Check/.test(tool)) return 'Running Check'
  if (/measure_contrast|Measuring contrast/.test(tool)) return 'Measuring contrast'
  if (/Searching the design system/.test(tool)) return 'Searching the system'
  if (/Reading an approved entry/.test(tool)) return 'Reading the system'
  if (/Drafting a proposal/.test(tool)) return 'Drafting a change'
  if (/^Starting/.test(activity)) return 'Starting'
  // Start from references: one line per reference Declar read
  if (/^(Read|Looked at|Could not read) /.test(activity)) return activity
  return 'Working'
}

// The seconds a run has taken, counting while it works (the design's "Declar 4s")
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer) }, [])
  return <span className="dim live">{duration(Math.max(0, Math.round((now - since) / 1000)))}</span>
}

function Steps({ steps }: { steps: Step[] }) {
  return <ul className="d-steps">{steps.map((step, index) => <li key={index}><Icon name="check" size={12} /><span>{statusLine(step.text)}</span><span className="v" /></li>)}</ul>
}

// "Done in 7s · see what I did": the steps Declar took, each with what it found (more.run_log). The harness lets the agent
// use Declar's tools only, so no command runs and no file is written; the log says so.
const stepIcon = (label: string) => /^Searched/.test(label) ? 'magnifying-glass' : /^Read/.test(label) ? 'file-text' : /^(Measured|Tried)/.test(label) ? 'circle-half' : /^Drafted/.test(label) ? 'git-diff' : /^Exported/.test(label) ? 'export' : 'check'
function RunLine({ seconds, steps, log, done }: { seconds: number; steps: Step[]; log?: TurnStep[]; done?: string }) {
  const [open, setOpen] = useState(false)
  if (!log?.length && !steps.length) return <div className="d-run"><b>{done ?? 'Done'} in {duration(seconds)}</b></div>
  return <>
    <button className="d-run" onClick={() => setOpen(!open)} aria-expanded={open}><b>{done ?? 'Done'} in {duration(seconds)}</b><span>· {open ? 'hide steps' : 'see what I did'}</span><Icon name={open ? 'caret-up' : 'caret-down'} size={12} /></button>
    {open && (log?.length ? <div className="tl">{log.map((step, i) => <div className="st" key={i}><Icon name={stepIcon(step.label)} size={14} /><span>{step.label}</span><span className="v">{step.bad ? <span className="bad">{step.detail}</span> : step.detail}</span></div>)}
      {!done && <div className="nd">No commands run, no files written.</div>}</div> : <Steps steps={steps} />)}
  </>
}

// The simple card: an import's change (adopt.tsx) names what it touches. Declar's own drafts use changes.tsx's card.
/** A failed run in one sentence (sc-change-failed): "I couldn’t finish: <what failed>. Nothing changed." */
const couldnt = (error: string) => 'I couldn’t finish: ' + error.trim().replace(/\.$/, '') + '. Nothing changed.'

export function ChangeCard({ proposal, onReview, onReject }: { proposal: Proposal; onReview: () => void; onReject: () => void }) {
  if (proposal.status === 'rejected') return <div className="d-change rej"><span className="rx"><Icon name="x-circle" /></span><div><b>{proposal.title}</b><small>Rejected · nothing changed</small></div></div>
  const code = proposal.changes.flatMap(c => c.kind === 'code' && c.value ? [[c.id, linesTouched(c.value.edits)] as const] : [])
  const what = code.length ? code.map(([file, n]) => n + (n === 1 ? ' line in ' : ' lines in ') + file).join(', ') : importLine(proposal.changes)
  return <div className="d-change enter">
    <div className="ch"><b>{proposal.title}</b><span className="sp" /></div>
    <div className="vline">{what}</div>
    <div className="cf"><span className="sp" />
      {proposal.status === 'applied' ? <span className="d-status applied">Applied</span>
        : <><button className="d-btn quiet" onClick={onReject}>Reject</button><button className="d-btn primary" onClick={onReview}>Review</button></>}
    </div>
  </div>
}

/** A turn as drawn: `asked` is an open question asked before the latest turn (its text stays, its buttons go); `still` is that
 *  question asked again under the latest turn (D108) */
export type TurnShown = ChatMessage & { asked?: boolean; still?: NonNullable<ChatMessage['question']> }

/** D132 (ah-rule-offer): the rule as one plain sentence; its buttons go once the person picks (Not now: nothing saved) */
function RuleOffer({ rule, onPick }: { rule: NonNullable<ChatMessage['rule']>; onPick: (action: 'save' | 'dismiss') => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const pick = (action: 'save' | 'dismiss') => { setBusy(true); void onPick(action).finally(() => setBusy(false)) }
  return <div className="qcard"><div className="q">{rule.body}</div>
    {!rule.state && <div className="acts"><button className="d-btn quiet" disabled={busy} onClick={() => pick('dismiss')}>Not now</button><button className="d-btn primary" disabled={busy} onClick={() => pick('save')}>Save as a rule</button></div>}</div>
}
/** D132 (ah-rule-guideline): "Saved in Guidelines", with Undo until it is undone */
function SavedRule({ name, undone, onUndo }: { name: string; undone: boolean; onUndo: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return <div className="d-change saved"><span className="rx"><Icon name="check-circle" size={16} /></span><div><b>{name}</b><small>Saved in Guidelines</small></div>
    <span className="sp" />{!undone && <button className="d-btn on-window" disabled={busy} onClick={() => { setBusy(true); void onUndo().finally(() => setBusy(false)) }}>Undo</button>}</div>
}

export function Thread({ state, workspace, onReview, onReject, onUndo, extra, shown, system, onToken, opener, failed, parts }: {
  /** A component cleanup's two answers (D146) */ parts?: PartActions
  /** A first-run draft that failed: what failed and "Nothing changed.", with one Try again (sc-first-run-refs-failed) */ failed?: { line: string; retry: () => void }
  opener?: ChatMessage  // a new conversation's first turn (D086): drawn while nothing is sent, never saved
  system?: System; onToken?: (key: string) => void  // what token pills resolve against (the pending draft's, before Apply), and where a click sends them (D067)
  shown?: string  // the change whose page is open: its card says Pending instead of offering Reject and Review again
  state: ConversationState; workspace: Workspace; onReview: (id: string) => void; onReject: (id: string) => void; onUndo?: (id: string) => void
  // What a turn adds to its text (steps, a question, next steps): drawn by the flow that wrote it (library.tsx)
  extra?: (message: TurnShown, where: 'before' | 'after') => ReactNode
}) {
  const { thread, run, last } = state
  const compact = useCompact(), placed = (text: string) => compact ? underPage(text) : text
  const find = (id: string) => workspace.proposals.find(item => item.id === id)
  const messages = thread?.messages?.length ? thread.messages : !run && !last && opener ? [opener] : []
  const lastAssistant = messages.map(m => m.role).lastIndexOf('assistant')
  // D108 (build questions 15 Dec 22:10): only the latest Declar turn has buttons. An open question Apply still waits on keeps
  // its text where it was asked and is asked again under the latest turn, "Still open: <the question>"
  const open = (question: ChatMessage['question']) => !!question && !question.answer && find(question.proposal)?.status === 'pending'
  const latest = run ? -1 : lastAssistant
  const still = latest >= 0 && !open(messages[latest].question) ? messages.slice(0, latest).map(m => m.question).filter(open).at(-1) : undefined
  const shownTurn = (message: ChatMessage, index: number): TurnShown => index === latest ? { ...message, still } : open(message.question) ? { ...message, asked: true } : message
  // A pending card a follow-up revises (design 4.2, sc-change-revise-running, -revised, -redrafted): "Updating below" while it runs, and
  // once its update is drawn under it, "Replaced by the update below" (by the redraft, when you asked Declar to redraft it)
  const redraft = (text?: string) => !!text && /^Redraft “/.test(text)
  const cardNote = (id: string, index: number) => {
    const later = messages.findIndex((m, i) => i > index && m.role === 'assistant' && m.proposals?.includes(id))
    if (later >= 0) return redraft(messages[later - 1]?.text) ? 'Replaced by the redraft below' : 'Replaced by the update below'
    return run && index === lastAssistant && !redraft(run.text) ? 'Updating below' : undefined
  }
  // Try again: the same words, and a part's answer as the answer it was
  const again = (text: string) => last?.part && parts && last.text === text ? parts.answer(last.part.id, last.part.answer, text) : void state.send(text, [])
  // A component cleanup's change (D146): its card under the last turn that names it. While its question is open, the two answers are
  // under the latest turn instead, asked again when a later turn came after it (D108)
  const part = (message: ChatMessage, index: number) => {
    const asked = parts && !run && index === latest && !message.next?.some(step => partStep(step.action)) ? find([...messages.flatMap(m => m.proposals ?? [])].reverse().find(id => partAsks(find(id))) ?? '') : undefined
    const runs = parts && !run && index === latest ? find([...messages.flatMap(m => m.proposals ?? [])].reverse().find(id => partRuns(find(id))) ?? '') : undefined
    return <>{message.proposals?.map(id => { const item = find(id); return item?.origin?.kind === 'part' && !partAsks(item) && !partRuns(item) && !messages.some((m, i) => i > index && m.proposals?.includes(id)) ? <PartCard key={id} workspace={workspace} proposal={item} shown={shown === id} note={cardNote(id, index)} onReview={() => onReview(id)} onReject={() => onReject(id)} onUndo={() => onUndo?.(id)} /> : null })}
      {asked && parts && <PartAsk key={asked.id} proposal={asked} actions={parts} still={!message.proposals?.includes(asked.id)} />}
      {runs && parts && <PartRun key={runs.id} proposal={runs} actions={parts} />}</>
  }
  const rule = async (action: 'save' | 'dismiss' | 'undo', index: number) => {
    if (!thread) return
    await changesApi.rule(workspace.repo.id, action, thread.id, index)
    // The workspace first, so the saved card's Undo knows the rule was undone when the conversation shows it
    await state.refresh(); await state.reload(thread.id)
  }
  const turns: ReactNode[] = messages.map((message, index) => {
    // A sent message keeps the tokens it carried inline, on the text line before the words (build questions 15 Dec 23:20)
    if (message.role === 'user') return <div className="d-you" key={index}>{message.attached?.map(name => {
      // A color token's chip keeps its swatch, read from the system shown (the draft's, before it is applied)
      const shownSystem = system ?? workspace.system, swatch = shownSystem.tokens[name]?.type === 'color' ? css(shownSystem, name) : undefined
      return <Fragment key={name}><span className="d-tk">{swatch && <span className="d-sw" style={{ background: swatch }} />}{name}</span> </Fragment>
    })}{message.rejected && <><span className="d-status no" style={{ font: 'inherit' }}>{message.rejected}</span>: </>}{message.items ? <ShownItems items={message.items} /> : <Linked text={message.text} links={referenceLinks(thread?.references)} />}</div>
    const showRun = last && last.thread === thread?.id && index === lastAssistant && !run && !(message.error && message.text === 'Stopped.')
    const seconds = message.seconds ?? (showRun ? last.seconds : undefined)
    return <div className="d-turn" key={index}>
      {/* A run shows how long it took; a note Declar posts on its own, such as a merge, shows when (sc-after-pr: "just now") */}
      {/* A turn from an earlier day says its day after its time (sc-review-rejected-old: "1m 48s · Dec 14", 20 Dec 07:38Z) */}
      <div className="d-meta"><Mark /><b>Declar</b>{message.error && !message.failed && message.text !== 'Stopped.' ? (message.at && earlierDay(message.at) ? <span className="dim">{earlierDay(message.at)}</span> : null)
        : seconds !== undefined ? <span className="dim">{duration(seconds) + (message.at && earlierDay(message.at) ? ' · ' + earlierDay(message.at) : '')}</span> : message.at ? <span className="dim">{ago(message.at)}</span>
        // A reply saved before replies kept their time: the first one is as old as its conversation
        : index <= 1 && thread?.created && earlierDay(thread.created) ? <span className="dim">{earlierDay(thread.created)}</span> : null}</div>
      {extra?.(shownTurn(message, index), 'before')}
      {failed && message.error && index === lastAssistant && !run ? <><div className="d-ans"><p>{failed.line}</p></div><div className="d-next"><button className="d-btn primary" onClick={failed.retry}>Try again</button></div></>
        // Stopped (sc-change-stopped): the steps done before Stop stay, then "Stopped."
        : message.error && message.text === 'Stopped.' ? <>{!!message.log?.length && <ul className="d-steps">{message.log.map((step, i) => <li key={i}><Icon name="check" size={12} /><span>{step.label}</span><span className="v">{step.detail}</span></li>)}</ul>}<div className="d-note dim">Stopped.</div></>
        // A run that failed (sc-change-failed): what failed in one sentence and "Nothing changed."; the latest turn offers Try again
        : message.error && !message.failed && message.text ? <><div className="d-ans"><p>{couldnt(message.text)}</p></div>
          {index === lastAssistant && !run && messages[index - 1]?.role === 'user' && <div className="d-next"><button className="d-btn primary" onClick={() => again(messages[index - 1].text)}>Try again</button></div>}</>
        : message.error ? <div className="d-note"><Icon name="x-circle" size={14} /><span>{message.failed ? message.text : 'Declar couldn’t finish this answer.'}</span></div>
        : <div className="d-ans"><Reply text={placed(message.text)} system={system ?? workspace.system} onToken={onToken} /></div>}
      {failed && message.error && index === lastAssistant && !run ? null : message.bare || message.rule || message.savedRule ? null : message.seconds !== undefined && !message.error ? <RunLine seconds={message.seconds} steps={[]} log={message.log} done={message.done} /> : showRun && <RunLine seconds={last.seconds} steps={last.steps} />}
      {/* A Fix all change (D112) sits above the question about what it left, as check-many-fixed draws it */}
      {message.proposals?.map(id => { const item = find(id); return item?.origin?.kind === 'check' ? <Card key={id} workspace={workspace} proposal={item} shown={shown === id} preview={message.preview} note={cardNote(id, index)} onReview={() => onReview(id)} onReject={() => onReject(id)} onUndo={() => onUndo?.(id)} /> : null })}
      {extra?.(showsNext(messages, index, !!run) ? shownTurn(message, index) : { ...shownTurn(message, index), next: undefined }, 'after')}
      {/* D132 (ah-rule-offer, ah-rule-guideline): the rule offered, with Not now and Save as a rule until the person picks; once saved,
          the saved card with Undo */}
      {message.rule && thread && <RuleOffer rule={message.rule} onPick={action => rule(action, index)} />}
      {message.savedRule && thread && <SavedRule name={message.savedRule.name} undone={workspace.proposals.some(item => item.revertOf === message.savedRule!.change && item.status === 'applied')} onUndo={() => rule('undo', index)} />}
      {message.proposals?.map(id => { const item = find(id); return item && !item.origin ? <Card key={id} workspace={workspace} proposal={item} shown={shown === id} preview={message.preview} note={cardNote(id, index)} onReview={() => onReview(id)} onReject={() => onReject(id)} onUndo={() => onUndo?.(id)} /> : null })}
      {part(message, index)}
    </div>
  })
  if (run) {
    if (!run.own && (!messages.length || messages[messages.length - 1].role !== 'user' || messages[messages.length - 1].text !== run.text)) turns.push(<div className="d-you" key="run-you">{run.items ? <ShownItems items={run.items} /> : <Linked text={run.text} links={referenceLinks(run.references ?? thread?.references)} />}</div>)
    turns.push(<div className="d-turn" key="run">
      <div className="d-meta"><Mark /><b>Declar</b><Elapsed since={run.started} /></div>
      {run.log.length > 0 && <ul className="d-steps">{run.log.map((step, i) => <li key={i}><Icon name={step.bad ? 'x-circle' : 'check'} size={12} /><span>{step.label}</span><span className="v">{step.detail}</span></li>)}</ul>}
      {/* Declar at work (D081): one line in plain words, softly shimmering, a live region; no spinner */}
      <div className="d-status-line" role="status" aria-live="polite"><span className="shine">{run.live ? 'Writing the answer' : statusLine(run.steps[run.steps.length - 1]?.text)}</span></div>
      {run.live && <div className="d-ans"><Reply text={placed(run.live)} system={system ?? workspace.system} /></div>}
    </div>)
  } else if (last && (last.error || last.stopped) && !(thread && last.thread === thread.id && messages.length && messages[messages.length - 1].role === 'assistant')) {
    if (!last.own) turns.push(<div className="d-you" key="last-you">{last.items ? <ShownItems items={last.items} /> : <Linked text={last.text ?? ''} links={referenceLinks(thread?.references)} />}</div>)
    turns.push(<div className="d-turn" key="last">
      <div className="d-meta"><Mark /><b>Declar</b></div>
      {last.live && !failed && <div className="d-ans"><Reply text={placed(last.live)} system={system ?? workspace.system} /></div>}
      {failed ? <><div className="d-ans"><p>{failed.line}</p></div><div className="d-next"><button className="d-btn primary" onClick={failed.retry}>Try again</button></div></>
        // The steps stay from the moment Stop is pressed, not only once the server saved the turn (sc-change-stopped)
        : last.stopped ? <>{!!last.log?.length && <ul className="d-steps">{last.log.map((step, i) => <li key={i}><Icon name={step.bad ? 'x-circle' : 'check'} size={12} /><span>{step.label}</span><span className="v">{step.detail}</span></li>)}</ul>}<div className="d-note dim">Stopped.</div></>
        : <><div className="d-ans"><p>{last.error ? couldnt(last.error) : 'Declar couldn’t finish this answer.'}</p></div>
          <div className="d-next"><button className="d-btn primary" onClick={() => last.text && again(last.text)}>Try again</button></div></>}
    </div>)
  }
  return <>{turns}</>
}

// Chips sit above what you type: entries you attached (up to 15). Two show; the rest fold into +N.
/** Unsent words, by project, for as long as the page is open */
const typed = new Map<string, string>()
/** Where the cursor was when the box went away with the turn of a phone, so typing goes on (test round 9, Noa) */
let left: { box: string; at: [number, number]; when: number } | undefined
export function Composer({ state, connections, placeholder, attached, setAttached, focusKey, onFiles, noAgent, onAgent, onAgentAsk, onMention, capped, onCapped, box }: {
  /** Whose words the box holds: the project's id */ box?: string
  noAgent?: boolean; onAgent?: (id: Provider) => void  // D068: the agent question was skipped; sending asks for one first
  /** sc-blank-overview-agent-ask: with no agent, your message goes in the conversation and Declar asks which agent to use */
  onAgentAsk?: (text: string, chips: string[], images: NonNullable<Attached['image']>[]) => void
  state: ConversationState; connections?: Connections; placeholder: string; attached: Attached[]
  setAttached: (items: Attached[]) => void; focusKey: number
  // A Figma export or a tokens file dropped here, or picked with +, opens the import dialog (figma.tsx); images go into the message
  onFiles?: (files: { file: File; path: string }[]) => void
  /** Mention: the @ entry picker (Search), which attaches what you pick */ onMention?: () => void
  /** An add went past the cap (D101): the warning tray says so until one is removed */ capped?: boolean; onCapped?: (capped: boolean) => void
}) {
  // What you typed stays while the box goes away: the phone's Page tab, a phone that turns or folds, another project and back (test
  // round 9, Yuki)
  const [text, keep] = useState(() => typed.get(box ?? '') ?? '')
  const setText = (value: string) => { keep(value); if (value) typed.set(box ?? '', value); else typed.delete(box ?? '') }
  const area = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const field = area.current
    const was = left && left.box === (box ?? '') && Date.now() - left.when < 1500 ? left : undefined
    left = undefined
    // The conversation may open a frame after the box is there: a hidden field takes no focus, so it is tried until it does
    const back = (tries: number) => { if (!field?.isConnected) return; field.focus({ preventScroll: true }); if (document.activeElement === field) field.setSelectionRange(...was!.at); else if (tries) setTimeout(back, 40, tries - 1) }
    if (was) back(15)
    return () => { if (field && document.activeElement === field) left = { box: box ?? '', at: [field.selectionStart, field.selectionEnd], when: Date.now() } }
  }, [])
  const picker = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  useEffect(() => { if (focusKey) area.current?.focus() }, [focusKey])
  const engineState = connections?.[state.engine]
  const notReady = engineState && engineState.state !== 'ready'
  const canSend = !!text.trim() && !state.busy && !notReady
  // D068 (card 13 Dec 00:57): Send with no agent picked opens the agent menu; the pick sends the message right away.
  // Closing the menu without a pick leaves the text unsent.
  const [ask, setAsk] = useState(0)
  const asked = useRef(false)
  const submit = (provider?: Provider) => { if (!text.trim() || state.busy) return
    const images = attached.flatMap(item => item.image ? [item.image] : [])
    if (!provider && noAgent && onAgentAsk) { onAgentAsk(text, attached.filter(item => !item.image).map(item => item.key), images); setText(''); setAttached([]); return }
    if (!provider && (notReady || noAgent)) { if (noAgent) { asked.current = true; setAsk(n => n + 1) } return }
    void state.send(text, attached.filter(item => !item.image).map(item => item.key), undefined, provider, undefined, images)
    // The demo answers its two examples only: over anything else the dialog opens, and the message stays as typed (D150)
    if (isPublic && !scripted(text)) return
    setText(''); setAttached([]); onCapped?.(false) }
  // Files: images become chips (cap 15, add what fits); everything else opens the import dialog as before
  const take = async (files: { file: File; path: string }[]) => {
    const images = files.filter(item => isImage(item.file)), rest = files.filter(item => !isImage(item.file))
    if (images.length) { const read = await Promise.all(images.map(item => readImage(item.file))); const next = addWhatFits(attached, read); setAttached(next.items); onCapped?.(next.refused) }
    if (rest.length) onFiles?.(rest)
  }
  const pick = useCallback(() => { picker.current?.click() }, [])
  useAddFilesKey(pick, true)
  const remove = (key: string) => { setAttached(attached.filter(item => item.key !== key)); onCapped?.(false) }
  // In the project chat the tray appears only to hold a warning or an error, never a tip (22:57)
  const warning: ReactNode = notReady ? <>{engines[state.engine]} {engineState.state === 'unavailable' ? 'isn’t installed on this computer.' : 'isn’t signed in.'} <button className="lnk" onClick={() => openSettings('Agents')}>Open Settings</button></>
    : capped ? capLine
    : !seesImages(state.engine) && attached.some(item => item.image) ? engines[state.engine] + ' can’t see images. Declar sends their size and main colors instead.' : undefined
  return <><Tray on={!!warning} warn line={warning}><div className={cx('d-comp', !warning && 'd-win', over && 'drop')} style={{ position: 'relative' }}
    onDragOver={event => { if (hasFiles(event)) { event.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
    onDrop={event => { if (!hasFiles(event)) return; event.preventDefault(); setOver(false); void droppedFiles(event.dataTransfer).then(found => found && take(found)) }}>
    <Chips items={attached} onRemove={remove} onClear={() => { setAttached([]); onCapped?.(false) }} />
    <div className="ta"><textarea ref={area} value={text} rows={1} placeholder={placeholder} aria-label="Message Declar"
      onChange={event => setText(event.target.value)}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit() }
        if (event.key === 'Escape' && state.busy) state.stop()
        // @ at the start of a word opens Mention, as the + menu says
        if (event.key === '@' && onMention && !event.nativeEvent.isComposing) { const at = event.currentTarget.selectionStart; if (at === 0 || /\s/.test(text[at - 1] ?? '')) { event.preventDefault(); onMention() } }
      }} /></div>
    <div className="bar">
      <PlusMenu onFiles={pick} onMention={onMention} />
      <input ref={picker} type="file" multiple hidden accept={pickAccept} onChange={event => { const list = [...(event.target.files || [])]; event.target.value = ''; if (list.length) void take(list.map(file => ({ file, path: file.name }))) }} />
      <span className="sp" />
      <EnginePicker value={state.engine} connections={connections} options={(Object.keys(engines) as Provider[]).map(id => ({ id, name: engines[id] }))}
        openKey={ask} always={noAgent} onClose={() => { asked.current = false }}
        onPick={id => { state.pick(id); onAgent?.(id); if (sendsOnPick(asked.current, connections?.[id])) submit(id); asked.current = false }} />
      {state.busy ? <button className="d-btn stopb" onClick={state.stop}><Icon name="stop" size={12} />Stop</button>
        : <button className={cx('d-ib send', !canSend && 'is-disabled')} aria-label="Send" disabled={!canSend} onClick={() => submit()}><Icon name="arrow-up" size={14} /></button>}
    </div>
  </div></Tray>
  {state.busy && !!text.trim() && <div className="busy-note">Declar is still working here. Send opens when it ends.</div>}
  </>
}

