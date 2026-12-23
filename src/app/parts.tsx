// Component cleanup, one group at a time (D146; sc-clean-group-ask, -change, -applied, -undone and their phone frames): parts written
// out again and again become one component. The change page (changes.tsx) with its own body: the question with its two answers, or
// the one component as a card, then what was checked and the files as rows that open; and the change's turn and card in the conversation. The words are in part-words.ts.
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { modesOf, type Proposal } from '../../shared/system.ts'
import { palette, shownIn } from './areas-items.tsx'
import type { Workspace } from '../../shared/workspace.ts'
import type { PartOrigin } from '../../shared/part-change.ts'
import { revertedBy, statusOf, versionOf, type Row } from '../../shared/changes.ts'
import { ChangeCard, ChangePage, RevisedLine, changesApi, rowDetail } from './changes.tsx'
import { DiffCode } from './code-block.tsx'
import { lineCount } from './diff-lines.ts'
import { CleanupBody, ShadowsBody, Tile, shadowNames } from './cleanup.tsx'
import { calledIn, cleanupOf, noteOf } from './cleanup-words.ts'
import { Icon } from './icons.tsx'
import { OpenRows, stylesTip } from './open-rows.tsx'
import { holdsExact, placesNamed } from '../../shared/color-roles.ts'
import { plural } from './model.ts'
import { cardPicture, kindTiles, looksOf, partAnswers, partAsks, partExplains, partFiles, partFilesRow, partIntro, partLine, partOf, partQuestion, partRows, partRuns, partUnchecked, partWhereRow, runsLine, placesLine, undoneLine, valuesAsk, valuesEdited, valuesOf, valuesStuck, type PartAnswer } from './part-words.ts'
import { useAppearance } from './preview.tsx'
import { cx, toast, useCompact } from './shell.tsx'

/** What a part's page and its turn ask of the app: the answer, sent as the person's message, and Undo right after Apply */
export type PartActions = { answer: (id: string, answer: PartAnswer, label?: string) => void; undo: (id: string) => Promise<void>; /** Declar is answering: one thing at a time */ busy: boolean }

const picture = (repo: string, file: string) => '/api/workspace/' + repo + '/capture?file=' + encodeURIComponent(file)

// ---------- The cards: a part as the Components page shows one, and one for each kind when Declar asks
/** Its picture on the app's own background, read from the picture's corner. A small part is drawn at twice its size, never more: its
 *  picture holds two pixels for each of the page's, so it stays sharp */
function Shot({ src, alt }: { src: string; alt: string }) {
  const [at, setAt] = useState<{ width: number; back?: string }>()
  return <span className="cpshot" style={{ background: at?.back }}><img src={src} alt={alt} style={at ? { width: at.width } : { visibility: 'hidden' }} onLoad={event => {
    const img = event.currentTarget, w = img.naturalWidth, h = img.naturalHeight, tile = img.parentElement!, canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const draw = canvas.getContext('2d'); draw?.drawImage(img, 0, 0)
    const [r, g, b, a] = draw?.getImageData(0, 0, 1, 1).data ?? [0, 0, 0, 0]
    setAt({ width: w <= tile.clientWidth - 24 && h <= tile.clientHeight - 24 ? w : w / 2, ...(a === 255 ? { back: `rgb(${r} ${g} ${b})` } : {}) })
  }} /></span>
}
/** A kind's words, in the app's own colors: Light or Dark as Declar is */
function Says({ system, children }: { system: Workspace['system']; children: string }) {
  const c = palette(system, shownIn(modesOf(system)))
  return <span className="cpshot" style={{ background: c.panel, color: c.ink }}><span className="cpsays">{children}</span></span>
}
/** The one component, by each of its looks: the two sides of the change are the same by design, so there is no Now and After */
function PartCards({ repo, part, files, undone }: { repo: string; part: PartOrigin; files: number; undone: boolean }) {
  const shots = part.proof?.pictures ?? [], names = looksOf(part), sub = (undone ? 'Was used in ' : 'Used in ') + plural(files, 'file')
  const dark = useAppearance() === 'dark', src = (shot: (typeof shots)[number]) => picture(repo, cardPicture(shot, dark))
  return <div className="blk"><h2 className="s">{undone ? 'Component' : 'New component'}</h2><div className="ovg2">{shots.length ? shots.map(shot => <Tile key={shot.look} shows={<Shot key={src(shot)} src={src(shot)} alt={part.name} />} name={part.name} sub={(names.length && shot.look ? shot.look + ' · ' : '') + sub} />)
    : <Tile shows={<span className="cpnone">Not found on your screens</span>} name={part.name} sub={sub} />}</div></div>
}

// ---------- Rows
type Around = Awaited<ReturnType<typeof changesApi.context>>
function useAround(workspace: Workspace, proposal: Proposal, off: boolean) {
  const [around, setAround] = useState<Around>(), repo = workspace.repo.id
  useEffect(() => { setAround(undefined); if (!off) void changesApi.context(repo, proposal.id).then(setAround, () => undefined) }, [repo, proposal.id, proposal.status, off])
  return around
}
const codeOf = (proposal: Proposal) => proposal.changes.flatMap((change, i) => change.kind === 'code' && change.value ? [{ change, i, value: change.value, made: change.value.file === 'new' }] : []).sort((a, b) => Number(b.made) - Number(a.made))
/** One file's lines: the new one whole, any other with the line above and below as the file reads */
const linesOf = (workspace: Workspace, proposal: Proposal, { change, i, value, made }: ReturnType<typeof codeOf>[number], around?: Around) => made
  ? <div className="dblk">{value.edits[0].after.replace(/\n$/, '').split('\n').map((text, at) => <div className="dl add" key={at}><span className="no" /><span className="no">{at + 1}</span><span className="mk">+</span><DiffCode text={text} path={change.id} /></div>)}</div>
  : rowDetail(workspace, proposal, change, {} as Row, proposal.status === 'applied', around?.[i])
/** What was checked, what wasn't and the files are rows that open (sc-clean-group-run, -change, -lines, -applied); undone, the files alone */
function PartRows({ workspace, proposal, part, undone }: { workspace: Workspace; proposal: Proposal; part: PartOrigin; undone: boolean }) {
  // Undone, the files read as before it, so the lines around its edits aren't where the change left them
  const around = useAround(workspace, proposal, undone), files = codeOf(proposal)
  return <OpenRows rows={[...(undone ? [] : partRows(part, partRuns(proposal))), { ...partFilesRow(part, files.map(f => ({ id: f.change.id, made: f.made })), undone ? 'undone' : proposal.status === 'applied' ? 'applied' : undefined),
    more: () => <>{files.map(f => <div className="cpfile" key={f.change.id}><b>{f.change.id}</b>{linesOf(workspace, proposal, f, around)}</div>)}</> }]} />
}

// ---------- The page
/** Applied from this page: how many places, and Undo in one step, while the message shows */
function useApplied(proposal: Proposal, places: number, actions: PartActions) {
  const was = useRef({ id: proposal.id, status: proposal.status })
  useEffect(() => {
    if (was.current.id === proposal.id && was.current.status === 'pending' && proposal.status === 'applied')
      toast(<>Applied in <b>{plural(places, 'place')}</b> · not published yet</>, { label: 'Undo', run: () => void actions.undo(proposal.id).catch(e => toast((e as Error).message)) })
    was.current = { id: proposal.id, status: proposal.status }
  }, [proposal.id, proposal.status, places, actions])
}
function PartPage({ actions, ...page }: { actions: PartActions } & Omit<ComponentProps<typeof ChangePage>, 'own'>) {
  const { workspace, proposal } = page, part = partOf(proposal)!, repo = workspace.repo.id
  const asks = partAsks(proposal), unchecked = partUnchecked(proposal), applied = proposal.status === 'applied', undone = !!revertedBy(workspace.proposals, proposal)
  useApplied(proposal, part.places.length, actions)
  const files = proposal.changes.filter(c => c.kind === 'code').length, undo = revertedBy(workspace.proposals, proposal)
  const why = (text: string) => <div className="blk"><div className="why">{text}</div></div>
  const tiles = kindTiles(part)
  const body = <div className={cx('cp', asks && 'asks')}>
    {part.question ? <>
      {why(partIntro(part))}
      <div className="blk"><h2 className="s">{partQuestion}</h2><div className={cx('ovg2', tiles.length === 2 && 'kinds')}>{tiles.map(kind => <Tile key={kind.what} name={kind.what} sub={plural(kind.places, 'place')}
        shows={kind.picture && !kind.example ? <Shot src={picture(repo, kind.picture.before)} alt={kind.what} /> : <Says system={workspace.system}>{kind.example ?? kind.says}</Says>} />)}</div></div>
      {why(partExplains(part))}
      <div className="blk"><OpenRows rows={[partWhereRow(part)]} /></div></>
    : <>
      {why(undone ? undoneLine(files, !!proposal.published) : partLine(part, applied))}
      {(part.proof || undone) && <PartCards repo={repo} part={part} files={partFiles(part.places).length} undone={undone} />}
      <div className="blk"><PartRows key={proposal.id} workspace={workspace} proposal={proposal} part={part} undone={undone} />{stylesTip(proposal, undo)}</div></>}
  </div>
  return <ChangePage {...page} own={{ body, tip: true,
    before: proposal.status === 'pending' && !asks ? placesLine(part) : undefined,
    after: asks ? '1 question' : applied && !proposal.published ? 'not published yet' : undefined,
    acts: asks ? <><button className="d-btn" disabled={actions.busy} onClick={() => actions.answer(proposal.id, 'same')}>{partAnswers.same}</button><button className="d-btn primary" disabled={actions.busy} onClick={() => actions.answer(proposal.id, 'separate')}>{partAnswers.separate}</button></>
      : unchecked ? <><button className="d-btn quiet" disabled={actions.busy} onClick={() => void page.onDecide('reject')}>Reject</button><button className="d-btn primary" disabled={actions.busy} onClick={() => actions.answer(proposal.id, 'check', runLabel(proposal))}>{runLabel(proposal)}</button></>
      : undone && !proposal.published ? null : undefined,
    noApply: unchecked }} />
}

/** The page of a cleanup (sc-clean-change). One that waits for the check has Run them in place of Apply (sc-clean-change-run); one an
 *  edit left with no way on has Reject alone (sc-clean-change-edited-stuck) */
function CleanupPage({ actions, ...page }: { actions: PartActions } & Omit<ComponentProps<typeof ChangePage>, 'own'>) {
  const { workspace, proposal } = page, o = cleanupOf(proposal)!, undone = revertedBy(workspace.proposals, proposal), applied = proposal.status === 'applied', edited = valuesEdited(proposal)
  useApplied(proposal, placesNamed(o), actions)
  const reject = <button className="d-btn quiet" disabled={actions.busy} onClick={() => void page.onDecide('reject')}>Reject</button>, tried = valuesOf(proposal)?.tried
  const label = edited || tried ? 'Check again' : runLabel(proposal)
  return <ChangePage {...page} acts={valuesStuck(proposal) ? reject : valuesAsk(proposal) || edited ? <>{reject}<button className="d-btn primary" disabled={actions.busy} onClick={() => actions.answer(proposal.id, 'check', label)}>{label}</button></> : undefined}
    own={{ tip: true, before: '', acts: undone && !proposal.published ? null : undefined, note: undone || proposal.status === 'rejected' ? undefined : noteOf(o), after: applied && !proposal.published ? 'not published yet' : undefined,
      body: <CleanupBody key={proposal.id} proposal={proposal} undone={undone} revised={proposal.status === 'pending' && proposal.revised?.summary ? <RevisedLine names={calledIn(proposal, o)} proposal={proposal} repo={workspace.repo.id} onUndone={page.onPicked} /> : undefined} /> }} />
}
/** Its names still stand for what the code types: a color changed by hand since shows as a change of its own */
const named = (proposal: Proposal) => !!cleanupOf(proposal) && (holdsExact(proposal) || !!valuesOf(proposal)?.proof?.edited || valuesEdited(proposal)) && (!proposal.revised?.summary || !!valuesOf(proposal) && ['ask', 'done', 'edited'].includes(valuesOf(proposal)!.state))
/** One change's page: a cleanup's has its own body, every other is the change page as it is */
export const PartOrChange = ({ parts, ...page }: { parts: PartActions } & Omit<ComponentProps<typeof ChangePage>, 'own'>) => partOf(page.proposal) ? <PartPage actions={parts} {...page} />
  : named(page.proposal) ? <CleanupPage actions={parts} {...page} />
  : shadowNames(page.proposal) && !revertedBy(page.workspace.proposals, page.proposal) ? <ChangePage {...page} own={{ tip: true, body: <ShadowsBody proposal={page.proposal} />, after: page.proposal.status === 'applied' && !page.proposal.published ? 'not published yet' : undefined }} />
  : <ChangePage {...page} />

// ---------- In the conversation: the question's two answers, or the change's card
/** The open question, asked again under Declar's latest turn when that turn's own next steps don't hold its answers (D108) */
export const PartAsk = ({ proposal, actions, still }: { proposal: Proposal; actions: PartActions; /** It was asked before this turn */ still?: boolean }) => <>
  <div className="d-ans"><p className="q">{still ? 'Still open: ' : ''}{partQuestion}</p></div>
  <div className="d-next"><button className="d-btn primary" disabled={actions.busy} onClick={() => actions.answer(proposal.id, 'separate')}>{partAnswers.separate}</button><button className="d-btn on-window" disabled={actions.busy} onClick={() => actions.answer(proposal.id, 'same')}>{partAnswers.same}</button></div></>
/** Before Declar runs the app (D031): the card of sc-adopt-permission, with this check's words */
const runLabel = (proposal: Proposal) => { const runs = valuesOf(proposal)?.runs ?? partRuns(proposal); return !runs ? 'Check it again' : runs.includes(' and ') ? 'Run them' : 'Run it' }
export function PartRun({ proposal, actions }: { proposal: Proposal; actions: PartActions }) {
  const [remember, setRemember] = useState(false), runs = partRuns(proposal)!, label = runLabel(proposal)
  return <div className="qcard">
    <span className="cnt">Before I run your app</span>
    <span className="q">{runsLine(runs, !!valuesOf(proposal))}</span>
    <div className="opts">
      <button className="opt on" disabled={actions.busy} onClick={() => actions.answer(proposal.id, remember ? 'always' : 'check', label)}>{label}<small>Recommended</small></button>
      <button className="opt" disabled={actions.busy} onClick={() => actions.answer(proposal.id, 'later')}>Not now</button>
    </div>
    <label className={cx('chk', remember && 'on')}><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} /><i />Don’t ask again for this project</label>
  </div>
}
export function PartCard(props: ComponentProps<typeof ChangeCard>) {
  const { workspace, proposal, onReview, onReject, note } = props, part = partOf(proposal)!
  const compact = useCompact()
  if (proposal.status === 'rejected') return <ChangeCard {...props} />
  const st = statusOf(workspace.proposals, proposal), v = versionOf(workspace.proposals, proposal.id)
  // The card says what the change did here; where it is on GitHub is in Changes, as every change's card
  const label = proposal.published && !revertedBy(workspace.proposals, proposal) ? 'Applied' + (v ? ' · version ' + v : '') : st.label
  const stale = proposal.status === 'pending' && proposal.base !== workspace.revision && proposal.base !== 'empty'
  return <div className="d-change enter"><div className="ch"><b>{proposal.title}</b><span className="sp" /><span className="dim">{plural(part.places.length, 'place')}</span></div>
    <div className="cf"><span>One component</span><span className="sp" />
      {partUnchecked(proposal) ? <button className="d-status" onClick={onReview} style={{ background: 'none' }}>Not checked yet</button> : note && proposal.status === 'pending' ? <span className="dim">{note}</span> : stale ? <span className="d-status stale">Out of date</span>
        : proposal.status === 'pending' && !(props.shown && !compact) ? <><button className="d-btn quiet" onClick={onReject}>Reject</button><button className="d-btn primary" onClick={onReview}>Review</button></>
        : proposal.status === 'pending' ? <span className="d-status">Pending</span> : <button className={cx('d-status', st.cls)} onClick={onReview} style={{ background: 'none' }}>{label}</button>}</div></div>
}
