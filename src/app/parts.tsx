// Component cleanup, one group at a time (D146; sc-clean-group-ask, -change, -applied, -undone and their phone frames): parts written
// out again and again become one component. The change page (changes.tsx) with its own body: the question with its two answers, or
// Now and After, what was checked and the files; and the change's turn and card in the conversation. The words are in part-words.ts.
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import type { Proposal } from '../../shared/system.ts'
import type { Workspace } from '../../shared/workspace.ts'
import type { PartOrigin } from '../../shared/part-change.ts'
import { revertedBy, statusOf, versionOf, type Row } from '../../shared/changes.ts'
import { ChangeCard, ChangePage, changesApi, rowDetail } from './changes.tsx'
import { DiffCode } from './code-block.tsx'
import { lineCount } from './diff-lines.ts'
import { Icon } from './icons.tsx'
import { plural } from './model.ts'
import { checkedRows, kindTiles, linesLine, looksOf, partAsks, partExplains, partFiles, partLine, partOf, partQuestion, placesLine, shortNames, undoneLine, type PartAnswer } from './part-words.ts'
import { cx, toast, useCompact } from './shell.tsx'

/** What a part's page and its turn ask of the app: the answer to its question, and Undo right after Apply */
export type PartActions = { answer: (id: string, answer: PartAnswer) => Promise<void>; undo: (id: string) => Promise<void>; /** The change whose answer is on its way */ busy?: string }

const picture = (repo: string, file: string) => '/api/workspace/' + repo + '/capture?file=' + encodeURIComponent(file)

// ---------- The stage: two halves, or a tile for each kind, two to a row
type Half = { title: string; sub: string; foot: string; shows: ReactNode }
const Stage = ({ halves }: { halves: Half[] }) => <div className="cmp prt-stage">{halves.map((half, i) => <div className="cc" key={i}><div className="cl"><b>{half.title}</b><small>{half.sub}</small></div>
  <div className="cv2">{half.shows}</div><div className="cf">{half.foot}</div></div>)}</div>
const Words = ({ children }: { children: string }) => <span className="prt-says">{children}</span>

function NowAfter({ repo, part, applied, undone }: { repo: string; part: PartOrigin; applied: boolean; undone: boolean }) {
  const [l1, l2] = undone ? ['Before', 'After'] : applied ? ['Before', 'Now'] : ['Now', 'After']
  const shots = part.proof?.pictures ?? [], names = looksOf(part)
  const says = part.places.map(p => p.says.trim()).find(s => s && !s.includes('{')) ?? part.title
  const side = (key: 'before' | 'after') => shots.length ? shots.map(shot => <img key={shot.look} src={picture(repo, shot[key])} alt={(names.length ? shot.look + ', ' : '') + (key === 'before' ? l1 : l2)} />) : <Words>{says}</Words>
  return <Stage halves={[
    { title: l1, sub: part.places.length + ' copies', foot: 'Written out in ' + plural(partFiles(part.places).length, 'file'), shows: side('before') },
    { title: l2, sub: '<' + part.name + '>', foot: 'One component', shows: side('after') }]} />
}

// ---------- Rows
function PlaceRows({ part }: { part: PartOrigin }) {
  const files = partFiles(part.places), names = shortNames(files.map(f => f.file))
  return <div className="pfl">{files.map(f => <div className="pfw" key={f.file}><div className="pf"><span className="pi"><Icon name="file-code" size={14} /></span><b title={f.file}>{names.get(f.file)}</b><small>{linesLine(f.lines)}</small></div></div>)}</div>
}
const CheckedRows = ({ part }: { part: PartOrigin }) => <div className="pfl">{checkedRows(part).map(row => <div className="pfw" key={row.name}><div className="pf"><span className="pi"><Icon name={row.result ? 'check' : 'eye-slash'} size={14} /></span><b>{row.name}</b><small>{row.what}</small>
  {row.result && <span className="n">{row.result}</span>}</div></div>)}</div>

type Around = Awaited<ReturnType<typeof changesApi.context>>
/** The files it changes, the new one first; each opens to its lines, with the line above and below as the file reads */
function FileRows({ workspace, proposal, part, undone }: { workspace: Workspace; proposal: Proposal; part: PartOrigin; undone: boolean }) {
  const [open, setOpen] = useState('')
  const [around, setAround] = useState<Around>()
  const repo = workspace.repo.id
  // Undone, the files read as before it, so the lines around its edits aren't where the change left them
  useEffect(() => { setAround(undefined); if (!undone) void changesApi.context(repo, proposal.id).then(setAround, () => undefined) }, [repo, proposal.id, proposal.status, undone])
  const places = new Map(partFiles(part.places).map(f => [f.file, f.lines.length])), names = shortNames([...places.keys()])
  const files = proposal.changes.flatMap((change, i) => change.kind === 'code' && change.value ? [{ change, i, value: change.value, made: change.value.file === 'new' }] : []).sort((a, b) => Number(b.made) - Number(a.made))
  return <div className="pfl">{files.map(({ change, i, value, made }) => {
    const on = open === change.id, toggle = () => setOpen(on ? '' : change.id), n = places.get(change.id)
    return <div className="pfw" key={change.id}><div className="pf tap" onClick={toggle}><span className="pi"><Icon name="file-code" size={14} /></span><b title={change.id}>{names.get(change.id) ?? change.id}</b><small>{made ? 'new file' : n ? plural(n, 'place') : plural(lineCount(value.edits)[0], 'line')}</small>
      <button className="cv cvb" aria-expanded={on} aria-label={on ? 'Hide' : 'Show'} onClick={event => { event.stopPropagation(); toggle() }}><Icon name={on ? 'caret-up' : 'caret-down'} size={12} /></button></div>
      {on && <div className="pfx">{made ? <div className="dblk">{value.edits[0].after.replace(/\n$/, '').split('\n').map((text, at) => <div className="dl add" key={at}><span className="no" /><span className="no">{at + 1}</span><span className="mk">+</span><DiffCode text={text} path={change.id} /></div>)}</div>
        : rowDetail(workspace, proposal, change, {} as Row, proposal.status === 'applied', around?.[i])}</div>}</div>
  })}</div>
}

// ---------- The two answers, on the page and in the conversation
function useAnswer(actions: PartActions, id: string) {
  const [error, setError] = useState('')
  return { error, busy: actions.busy === id, answer: (answer: PartAnswer) => { setError(''); actions.answer(id, answer).catch(e => setError((e as Error).message)) } }
}

// ---------- The page
function PartPage({ actions, ...page }: { actions: PartActions } & Omit<ComponentProps<typeof ChangePage>, 'own'>) {
  const { workspace, proposal } = page, part = partOf(proposal)!, repo = workspace.repo.id
  const { error, busy, answer } = useAnswer(actions, proposal.id)
  const asks = partAsks(proposal), applied = proposal.status === 'applied', undone = !!revertedBy(workspace.proposals, proposal)
  // Applied from this page: how many places, and Undo in one step, while the message shows
  const was = useRef({ id: proposal.id, status: proposal.status })
  useEffect(() => {
    if (was.current.id === proposal.id && was.current.status === 'pending' && proposal.status === 'applied')
      toast(<>Applied in <b>{plural(part.places.length, 'place')}</b> · not published yet</>, { label: 'Undo', run: () => void actions.undo(proposal.id).catch(e => toast((e as Error).message)) })
    was.current = { id: proposal.id, status: proposal.status }
  }, [proposal.id, proposal.status, part, actions])
  const files = proposal.changes.filter(c => c.kind === 'code').length
  const why = (text: string) => <div className="blk"><div className="why">{text}</div></div>
  const where = <div className="blk"><h2 className="s">Where they are<small>{placesLine(part)}</small></h2><PlaceRows part={part} /></div>
  const body = <div className={cx('prt', asks && 'asks')}>
    {error && <p className="d-err" role="alert">{error}</p>}
    {part.question ? <>
      <div className="blk"><h2 className="s">{partQuestion}</h2>
        <Stage halves={kindTiles(part).map(kind => ({ title: kind.what, sub: plural(kind.places, 'place'), foot: kind.does, shows: kind.picture ? <img src={picture(repo, kind.picture.before)} alt={kind.what} /> : <Words>{kind.says}</Words> }))} /></div>
      {why(partExplains)}{where}</>
    : !part.proof ? <>{proposal.rationale && why(proposal.rationale)}{where}</> : <>
      <NowAfter repo={repo} part={part} applied={applied} undone={undone} />
      {why(undone ? undoneLine(files, !!proposal.published) : partLine(part, applied))}
      {!undone && <div className="blk"><h2 className="s">What was checked</h2><CheckedRows part={part} /></div>}
      <div className="blk"><h2 className="s">{applied ? 'What changed' : 'What changes'}<small>{plural(files, 'file')}</small></h2><FileRows key={proposal.id} workspace={workspace} proposal={proposal} part={part} undone={undone} /></div></>}
  </div>
  return <ChangePage {...page} own={{ body,
    before: proposal.status === 'pending' && !asks ? placesLine(part) : undefined,
    after: asks ? '1 question' : applied && !proposal.published ? 'not published yet' : undefined,
    acts: asks ? <><button className="d-btn" disabled={busy} onClick={() => answer('same')}>Same thing</button><button className="d-btn primary" disabled={busy} onClick={() => answer('separate')}>Keep separate</button></>
      : undone && !proposal.published ? null : undefined,
    off: proposal.status === 'pending' && !part.proof }} />
}

/** One change's page: a component cleanup's has its own body, every other is the change page as it is */
export const PartOrChange = ({ parts, ...page }: { parts: PartActions } & Omit<ComponentProps<typeof ChangePage>, 'own'>) => partOf(page.proposal) ? <PartPage actions={parts} {...page} /> : <ChangePage {...page} />

// ---------- In the conversation: the question's two answers, or the change's card
/** The open question's answers under Declar's latest turn; `still`: it was asked before that turn (D108) */
export function PartAsk({ proposal, actions, said, still }: { proposal: Proposal; actions: PartActions; /** The turn's own words, which may ask it already */ said: string; still?: boolean }) {
  const { error, busy, answer } = useAnswer(actions, proposal.id)
  return <>{!said.includes(partQuestion) && <div className="d-ans"><p className="q">{still ? 'Still open: ' : ''}{partQuestion}</p></div>}
    <div className="d-next"><button className="d-btn primary" disabled={busy} onClick={() => answer('separate')}>Keep separate</button><button className="d-btn on-window" disabled={busy} onClick={() => answer('same')}>Same thing</button></div>
    {error && <p className="d-err" role="alert">{error}</p>}</>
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
      {note && proposal.status === 'pending' ? <span className="dim">{note}</span> : stale ? <span className="d-status stale">Out of date</span>
        : proposal.status === 'pending' && !(props.shown && !compact) ? <><button className="d-btn quiet" onClick={onReject}>Reject</button><button className="d-btn primary" onClick={onReview}>Review</button></>
        : proposal.status === 'pending' ? <span className="d-status">Pending</span> : <button className={cx('d-status', st.cls)} onClick={onReview} style={{ background: 'none' }}>{label}</button>}</div></div>
}
