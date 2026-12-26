// The Library (design flow "Start from the Library", build step 9): a gallery of open systems, a system opened read-only on the same pages
// a project has, Duplicate (asks for a repo), and the duplicate as one change with one question. Markup follows tools/library.py and
// tools/screens.py (lcard, library); values come from the shipped systems (library/, built by scripts/library/build.ts).
import { Copy } from './code-block.tsx'
import { shortPath } from '../../shared/platform.ts'
import type { TurnShown } from './conversation.tsx'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { LibraryData, LibraryEntry } from '../../server/library.ts'
import { applyChanges, cssValue, resolveToken, type Proposal, type System, type Token } from '../../shared/system.ts'
import { aliasCount, receiptLine, systemAt } from '../../shared/changes.ts'
import { previewOf, type Preview } from '../../shared/preview.ts'
import type { ChatMessage, Repo, Workspace } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { CloneDialog, SourceRow, useRepoChoice } from './source.tsx'
import './library.css'
import { Icon, RepoTile, Tile, tileColor } from './icons.tsx'
import { ago } from './pages.tsx'
import { areaOf, counts, keptText, plural, writesNote, type Kept } from './model.ts'
import { partStep } from './part-words.ts'
import type { Area } from './route.ts'
import { Overview } from './pages.tsx'
import { AppliedBar, ChangeBar, Dialog, UndoReject, cx, useCompact, useEdgeCut } from './shell.tsx'

export type LibraryItem = LibraryEntry & { workspace: string }
const home = shortPath

export function useLibrary() {
  const [items, setItems] = useState<LibraryItem[]>()
  useEffect(() => { void (api.library() as Promise<LibraryItem[]>).then(setItems).catch(() => setItems([])) }, [])
  return items
}

// A system's own mark in its brand color (Simple Icons, CC0); a near-black mark takes the ink so it shows in Dark too.
export function Mark({ entry, size = 40 }: { entry: Pick<LibraryEntry, 'mark' | 'name'>; size?: number }) {
  const hex = entry.mark.hex.replace('#', '')
  const lum = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)).reduce((sum, v, i) => sum + v * [0.299, 0.587, 0.114][i], 0)
  return <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={entry.name} fill={lum < 60 ? 'currentColor' : entry.mark.hex} style={{ flex: 'none' }}><path d={entry.mark.path} /></svg>
}

// ---------- The gallery (screens.library): search, a filter, one card per system
export function LibraryPage({ items, onDuplicate }: { items?: LibraryItem[]; onDuplicate: (entry: LibraryItem) => void }) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('All')
  const [kindsRef, cut] = useEdgeCut<HTMLSpanElement>(3)
  const kinds = ['All', 'Product systems', 'Component libraries']
  const q = query.trim().toLowerCase()
  const shown = (items || []).filter(item => (kind === 'All' || item.kind + 's' === kind) && (!q || (item.name + ' ' + item.org + ' ' + item.kind).toLowerCase().includes(q)))
  return <div className="ppage"><h1>Library</h1>
    <p className="lsub">Design systems that teams publish openly. Duplicate one to start a project from it, then change anything.</p>
    <div className="ltools">
      {/* The page's search field (.d-find, as in Changes), not the Search dialog's .d-search (card, 13 Dec 08:44) */}
      <label className="d-find"><Icon name="magnifying-glass" size={14} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search systems" aria-label="Search systems" /></label>
      <span className="d-seg2" ref={kindsRef} data-cut={cut} role="group" aria-label="Kind of system">{kinds.map(name => <button key={name} className={name === kind ? 'on' : ''} aria-pressed={name === kind} onClick={() => setKind(name)}>{name}</button>)}</span>
    </div>
    {items && !shown.length && <p className="lnone">No system matches.</p>}
    <div className="pgrid">{shown.map(item => <div className="gcard" key={item.id} style={{ position: 'relative' }}>
      {/* The whole card opens the system, its name too, not only the picture (journey sims round 1, Jo clicked the name) */}
      <a className="gl" href={'#/p/' + item.workspace} aria-label={'Open ' + item.name} />
      <div className="gt">
        <span className="gm"><Mark entry={item} /></span>
        {!!item.strip.length && <span className="gs">{item.strip.slice(0, 4).map((color, i) => <i key={i} style={{ background: color }} />)}</span>}
        <button className="d-btn primary dup" onClick={() => onDuplicate(item)}><Icon name="copy" size={14} />Duplicate</button>
      </div>
      {/* No ··· on a Library card: sc-library draws only Duplicate on hover; the card opens the system, whose bar has Duplicate */}
      <b>{item.name}</b><small>{item.org} · {item.kind}</small>
    </div>)}</div>
  </div>
}

// ---------- Duplicate (library.duplicate): asks for the repo, then makes one pending change in it
export function DuplicateDialog({ entry, initial, close, onDuplicated }: { entry: LibraryEntry; initial?: Repo; close: () => void; onDuplicated: (repo: Repo, proposal: Proposal) => void }) {
  const choice = useRepoChoice(initial)
  const [busy, setBusy] = useState(false)
  // A folder that already holds an older release of this system gets the update dialog (sc-library-duplicate-update, approved
  // 13 Dec 22:00): Update Primer in ui, what changes, Review update
  const [update, setUpdate] = useState<{ path: string; from: string; to: string; changes: number; added: number; unchanged: number }>()
  const path = choice.repo?.path
  useEffect(() => {
    if (!path) return
    let live = true
    api.libraryUpdate(entry.id, path).then(found => { if (live) setUpdate(found.update ? { path, ...found.update } : undefined) }).catch(() => { if (live) setUpdate(undefined) })
    return () => { live = false }
  }, [entry.id, path])
  const up = update && update.path === path ? update : undefined
  const run = async () => {
    if (!choice.repo) return
    setBusy(true); choice.setError('')
    try {
      const opened = await api.open(choice.repo.path)
      const made = await api.duplicateLibrary(opened.repo.id, entry.id)
      onDuplicated(opened.repo, made.proposal)
    } catch (e) { choice.setError((e as Error).message); setBusy(false) }
  }
  // Open with the folder row final: wait for the repos read at start (readRepos), never "Looking for repos…" swapping in
  if (!choice.searched) return null
  if (choice.cloning) return <CloneDialog close={() => choice.setCloning(false)} onDone={choice.cloned} />
  const title = up && choice.repo ? 'Update ' + entry.name + ' in ' + choice.repo.name : 'Duplicate ' + entry.name
  return <Dialog title={title} icon="copy" close={close}
    head={<>
      <button className="dx" onClick={close} aria-label="Close"><Icon name="x" size={14} /></button>
      <span className="dtile"><Mark entry={entry} size={22} /></span>
      <div><h3>{title}</h3><p>{up && choice.repo ? `${choice.repo.name} already has ${entry.name} ${up.from}. This brings it to ${up.to}. Your own tokens stay as they are.`
        // Into an app that has a system, it's one change to that system, not a project (test round 9, Vera took it for a new project)
        : choice.repo && 'held' in choice.repo && choice.repo.held ? `${entry.name} comes into ${choice.repo.name} as one change: beside each of your tokens you keep yours or use ${entry.name}’s. Nothing changes until you apply it.`
        : `${entry.name} becomes a new project in your repo. Change anything after; ${entry.org}’s copy stays as it is.`}</p></div>
    </>}>
    <div className="dlab">Into</div>
    <SourceRow choice={choice} release={up ? entry.name + ' ' + up.from : undefined} />
    {choice.error && <p className="d-err">{choice.error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button><button className="d-btn primary" disabled={!choice.repo || busy} onClick={() => void run()}>{up ? 'Review update' : 'Duplicate'}</button></div>
  </Dialog>
}

// ---------- The facts line under a Library system's title (system.DESC)
export function libraryLine(entry: LibraryEntry) {
  const [first, ...rest] = entry.modes
  const themes = first ? first + (rest.length ? ' and ' + plural(rest.length, 'more theme') : '') : ''
  return [entry.org, themes, 'read-only, from ' + entry.package].filter(Boolean).join(' · ')
}

/** The one open question of a change, as a card (the conversation's, and inline above Apply when the conversation is folded, D055) */
export function QuestionCard({ workspace, question, onAnswer, asked, still }: { workspace: Workspace; question: NonNullable<ChatMessage['question']>; onAnswer: (proposal: string, value: string) => void
  /** D108: asked before the latest turn, so only its text */ asked?: boolean; /** asked again under the latest turn */ still?: boolean }) {
  const answered = question.answer
  // Once the change is applied or rejected the question is done: the thread shows the answer and what happened (library-applied)
  if (workspace.proposals.find(item => item.id === question.proposal)?.status !== 'pending') return null
  // Answered, the card goes and the answer is the latest message (sc-library-proposal-ready, -ready-two)
  if (answered) return null
  if (asked) return <div className="qcard"><span className="cnt">Question {question.index ?? 1} of {question.of ?? 1}</span><span className="q">{question.text}</span></div>
  return <div className="qcard">{still ? <span className="cnt">Still open: {question.text}</span> : <><span className="cnt">Question {question.index ?? 1} of {question.of ?? 1}</span><span className="q">{question.text}</span></>}
    <div className="opts">{question.options.map(option => <button key={option.value} className={cx('opt', answered === option.value && 'on')} disabled={!!answered || workspace.proposals.find(item => item.id === question.proposal)?.status !== 'pending'}
      onClick={() => onAnswer(question.proposal, option.value)}>{option.label}{option.note && <small>{option.note}</small>}</button>)}</div></div>
}

// ---------- What a turn shows beyond its text: the steps Declar took, one question, and what to do next (screens.nexts)
export function turnExtras({ workspace, onAnswer, onNext, publish }: {
  workspace: Workspace; onAnswer: (proposal: string, value: string) => void; onNext: (action: string, message: ChatMessage) => void; publish?: boolean
}) {
  return (message: TurnShown, where: 'before' | 'after'): ReactNode => {
    if (where === 'before') return message.steps?.length ? <ul className="d-steps">{message.steps.map((step, i) => <li key={i}><Icon name="check" size={12} /><span>{step.label}</span><span className="v">{step.detail}</span></li>)}</ul> : null
    const question = message.question
    // Apply and Undo revision go once (and the agent's own Keep it pending or Apply it, test round 7, Sam: "Keep it pending"
    // beside Applied) the change they act on is no longer pending (journey sims round 4, Maya: they stayed after
    // the change was applied from its page)
    const settled = !!message.proposals?.length && !message.proposals.some(id => workspace.proposals.find(item => item.id === id)?.status === 'pending')
    // Review goes with them: the change it opens is decided, and is under Changes
    const decided = (id: string) => (workspace.proposals.find(item => item.id === id)?.status ?? 'pending') !== 'pending'
    const next = message.next?.filter(item => (item.action !== 'publish' || publish) && !(item.action.startsWith('review:') && decided(item.action.slice(7))) && !(settled && (item.action === 'apply' || item.action === 'undo-revision' || /^ask:(apply|keep|leave|wait)\b|pending|until applied/i.test(item.action))))
    const lead = message.next?.[0]?.action
    return <>
      {question && <QuestionCard workspace={workspace} question={question} onAnswer={onAnswer} asked={message.asked} />}
      {message.still && <QuestionCard workspace={workspace} question={message.still} onAnswer={onAnswer} still />}
      {!!next?.length && <div className="d-next">{next.map(item => item.action.startsWith('copy:') ? <Copy key={item.action} text={item.action.slice(5)} className={cx('d-btn', item.action === lead ? 'primary' : 'on-window')}>{item.label}</Copy> : <button key={item.action} className={cx('d-btn', item.action === lead ? 'primary' : 'on-window')} onClick={() => onNext(item.action, message)}>{!partStep(item.action) && <Icon name={item.icon} size={14} />}{item.label}</button>)}</div>}
    </>
  }
}

// ---------- The duplicate as one change (library.proposal): the same plain group list as Import from Figma
const rows = 40
import { LibraryUpdateBody, updateLine } from './library-update.tsx'
export function LibraryProposal({ workspace, proposal, onUndo, onApply, onReject, question, onKeep, onRevert, onPublish }: {
  workspace: Workspace; proposal: Proposal; onUndo?: () => Promise<void>; onApply: () => void; onReject: () => void; question?: ReactNode
  /** Applied, Revert, as every change page has it until it's merged (test round 7, Kai found no way back) */ onRevert?: () => Promise<void>; /** On a phone, in the bar */ onPublish?: () => void
  /** Keep current on a Replaces row, and its Undo (sc-library-replaces) */ onKeep?: (token: string, keep: boolean) => void
}) {
  const compact = useCompact()
  const [reverting, setReverting] = useState(false), [error, setError] = useState('')
  const origin = proposal.origin?.kind === 'library' ? proposal.origin : undefined
  const [data, setData] = useState<LibraryData & { entry: LibraryEntry }>()
  useEffect(() => { if (origin) void api.librarySystem(origin.id).then(setData).catch(() => undefined) }, [origin?.id])
  const tokens = useMemo(() => Object.fromEntries(proposal.changes.flatMap(change => change.kind === 'token' && change.value ? [[change.id, change.value]] : [])), [proposal])
  const ids = Object.keys(tokens)
  const modes = (proposal.changes.find(change => change.kind === 'modes')?.value as string[] | null | undefined) ?? []
  const groups = useMemo(() => {
    // The system's own groups where it names them (Primer's semantic, component and syntax groups), then what is left by area
    const named = Object.entries(data?.groups ?? {}).map(([name, list]) => [name, list.filter(id => tokens[id])] as [string, string[]]).filter(([, list]) => list.length)
    const taken = new Set(named.flatMap(([, list]) => list))
    const byArea: Record<string, string[]> = {}
    for (const id of ids) if (!taken.has(id)) (byArea[areaOf(id, tokens[id] as Token) ?? 'other'] ??= []).push(id)
    const title: Record<string, string> = { color: 'colors', typography: 'typography', spacing: 'spacing', radius: 'radius', other: 'other tokens' }
    const order = ['semantic', 'component']
    named.sort((a, b) => (order.indexOf(a[0]) + 1 || 9) - (order.indexOf(b[0]) + 1 || 9))
    return withKeptGroups([...named, ...Object.entries(byArea).map(([area, list]) => [title[area] || area, list] as [string, string[]])], keptOf(proposal), () => title.other)
  }, [data, tokens, ids, proposal])
  const status = proposal.status === 'pending' ? 'Pending' : proposal.status === 'applied' ? 'Applied' : 'Rejected'
  const waiting = !!origin && !origin.themes && proposal.status === 'pending'
  // Apply while the themes question is open goes to the question, on the page (phones) or in the conversation (founder recheck aab2974)
  const askFirst = () => {
    const card = document.querySelector<HTMLElement>('#lib-question .qcard') ?? document.querySelector<HTMLElement>('.d-thread .qcard')
    card?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    card?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
  }
  const name = origin ? (data?.entry.name || proposal.title.replace(/^Duplicate /, '')) : proposal.title
  const undo = proposal.status === 'applied' && proposal.published?.state !== 'merged' && onRevert ? () => { setReverting(true); setError(''); onRevert().catch(e => setError((e as Error).message)).finally(() => setReverting(false)) } : undefined
  const decide = proposal.status === 'pending' && <><button className="d-btn danger" onClick={onReject}>Reject</button>
    <button className={cx('d-btn primary', waiting && 'is-disabled')} aria-disabled={waiting} title={waiting ? 'Answer the question first' : undefined} onClick={() => { if (!waiting) onApply(); else askFirst() }}>Apply change</button></>
    || undo && <button className="d-btn" disabled={reverting} onClick={undo}><Icon name="arrow-counter-clockwise" size={14} />Revert</button>
    || proposal.status === 'rejected' && onUndo && <UndoReject run={onUndo} />
  return <>
    <div className="d-ph"><a className="up" href={'#/p/' + workspace.repo.id + '/changes'}><Icon name="arrow-right" size={12} style={{ transform: 'scaleX(-1)' }} />Changes</a>
      <div className="row"><h1>{origin?.update ? proposal.title : 'Duplicate ' + name}</h1><div className="acts">{decide}</div></div>
      <p><span className={cx('d-status', proposal.status === 'applied' && 'applied', proposal.status === 'rejected' && 'rejected')}>{status}</span> · {origin?.update ? updateLine(origin.update) : count(ids.length + Object.keys(keptOf(proposal)).length, 'token') + (modes.length > 1 ? ' · ' + modes.length + ' themes' : '')}{proposal.status === 'rejected' && proposal.decided ? ' · by you, ' + ago(proposal.decided) : ''}</p>{writesNote(proposal) && <p className="dim">{writesNote(proposal)}</p>}</div>
    {error && <div className="body" style={{ paddingBottom: 0 }}><p className="d-err" role="alert">{error}</p></div>}
    {origin?.update ? <div className="body">{question}<LibraryUpdateBody system={workspace.system} update={origin.update} pending={proposal.status === 'pending'} onKeep={onKeep ?? (() => undefined)} /></div> :
    <div className="body">{question && <div id="lib-question">{question}</div>}<div className="sec"><div className="sh"><h2>What comes in</h2><small>{data ? 'all of ' + name + ' ' + data.entry.package.split(' ').pop() + ', under its own names' : plural(groups.length, 'group') + ', all new'}</small></div>
      {data ? <Receipt workspace={workspace} proposal={proposal} entry={data.entry} />
        : <GroupList groups={groups} tokens={tokens as Record<string, Token>} kept={keptOf(proposal)} strip={group => group === 'semantic' || group === 'colors'} />}</div></div>}
    {compact && (undo ? <AppliedBar published={proposal.published} revert={{ busy: reverting, run: undo }} onPublish={onPublish}>{decide}</AppliedBar> : decide && <ChangeBar>{decide}</ChangeBar>)}
  </>
}

const count = (n: number, one: string) => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : one + 's')
// ---------- The receipt (sc-library-proposal, D072 PRD section 4): the Overview's area cards drawn from the system as the change
// leaves it, then one row of totals (values, themes, aliases, round-trip differences), then deprecated and own-type values in a line
const receiptAreas: Area[] = ['color', 'typography', 'spacing', 'radius', 'elevation', 'motion']
function Receipt({ workspace, proposal, entry }: { workspace: Workspace; proposal: Proposal; entry: LibraryEntry }) {
  // Applied, the system as its own version left it, not as later ones did
  const system = useMemo<System>(() => { try { return applyChanges(systemAt(workspace.system, workspace.proposals, proposal), proposal.changes) } catch { return workspace.system } }, [workspace.system, workspace.proposals, proposal])
  const concept = useMemo<Workspace>(() => ({ ...workspace, system, proposals: [] }), [workspace, system])
  const n = counts(concept)
  const values = Object.keys(system.tokens).length + Object.keys(system.unread ?? {}).length
  const themes = system.modes?.length ?? 0
  const totals: [number, string][] = [
    [values, 'of ' + entry.roundTrip.values.toLocaleString('en-US') + ' values'],
    ...(entry.modes.length > 1 ? [[themes, 'of ' + entry.modes.length + ' themes'] as [number, string]] : []),
    [aliasCount(system), 'aliases kept as aliases'],
    [entry.roundTrip.differences, 'differences on the round trip']
  ]
  return <>
    <Overview workspace={concept} onReview={() => undefined} heading={null} to={() => ''} shown={[...receiptAreas, ...(n.other ? ['other' as const] : [])]} />
    <div className="ovq">{totals.map(([value, label]) => <div key={label}><b>{value.toLocaleString('en-US')}</b><small>{label}</small></div>)}</div>
    {receiptLine(system, entry.name) && <p className="ovx">{receiptLine(system, entry.name)}</p>}
  </>
}
/** What a change brings in, one row per group that opens to its tokens (library.proposal, figma-proposal). */
// Every value kept as written is a row of the change too (D072 build calls): verbatim, no swatch
// A token's modes kept as written (D091 edge) ride with its token, not as a kept row of their own
export const keptOf = (proposal: Proposal) => {
  const tokens = new Set(proposal.changes.flatMap(change => change.kind === 'token' && change.value ? [change.id] : []))
  return Object.fromEntries(proposal.changes.flatMap(change => change.kind === 'unread' && change.value && !tokens.has(change.id) ? [[change.id, change.value]] : [])) as Record<string, Kept>
}
/** Kept values join the group named like theirs, or one of their own after the others */
export function withKeptGroups(groups: [string, string[]][], kept: Record<string, Kept>, groupOf: (id: string) => string) {
  const out = groups.map(([name, list]) => [name, [...list]] as [string, string[]])
  const placed = new Set(out.flatMap(([, list]) => list))
  for (const id of Object.keys(kept)) { if (placed.has(id)) continue; const name = groupOf(id); const into = out.find(([n]) => n === name); if (into) into[1].push(id); else out.push([name, [id]]) }
  return out
}
/** A row's value drawn as sc-library-replaces draws it (shared/preview.ts) */
export function PreviewTile({ preview }: { preview: Preview }) {
  if (preview.kind === 'type') return <i className="pvt" style={{ fontFamily: preview.family || undefined, fontWeight: preview.weight }}>Aa</i>
  if (preview.kind === 'shadow') return <i className="pvs" style={{ boxShadow: preview.css + ', inset 0 0 0 1px var(--line)' }} />
  if (preview.kind === 'color' || preview.kind === 'gradient') return <i style={{ background: preview.css }} />
  return <span />
}

export function GroupList({ groups, tokens, kept = {}, strip, tag }: { groups: [string, string[]][]; tokens: Record<string, Token>; kept?: Record<string, Kept>; strip?: (group: string) => boolean; tag?: (group: string) => ReactNode }) {
  const [open, setOpen] = useState('')
  const [more, setMore] = useState<Record<string, boolean>>({})
  const shade = (id: string) => { try { return cssValue(resolveToken(tokens as never, id, undefined) as Token) } catch { return '' } }
  return <div className="gxs">{groups.map(([group, list]) => {
    const shown = open === group
    const swatches = strip?.(group) ? list.filter(id => !kept[id] && tokens[id]?.type === 'color').slice(0, 6) : []
    return <div key={group} className={cx('gx', shown && 'open')}>
      <button aria-expanded={shown} onClick={() => setOpen(shown ? '' : group)}><b>{group}</b>
        {!!swatches.length && <span className="st">{swatches.map(id => <i key={id} style={{ background: shade(id) }} />)}</span>}{tag?.(group)}
        <span className="sp" /><small>{list.length.toLocaleString('en-US')}</small><Icon name="caret-right" size={14} /></button>
      {shown && <div className="rows">{list.slice(0, more[group] ? list.length : rows).map(id => <div className="row" key={id}>
        {kept[id] ? <><span /><span className="n">{kept[id].name ?? id}</span><span className="v" title={'Kept as written · ' + kept[id].reason}>{keptText(kept[id].value)}</span></>
          : (pv => <><PreviewTile preview={pv} /><span className="n">{tokens[id].name ?? id}</span><span className="v">{pv.text}</span></>)(previewOf(tokens, id))}</div>)}
        {list.length > rows && !more[group] && <button className="d-btn quiet more" onClick={() => setMore({ ...more, [group]: true })}>Show all {list.length.toLocaleString('en-US')}</button>}</div>}
    </div>
  })}</div>
}
