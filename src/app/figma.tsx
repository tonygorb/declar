// Import from Figma or a tokens file (design flow "Import from Figma", tools/figma_import.py; sc-import in tools/screens.py import_preview).
// A Figma variables export, a .fig, or a loose tokens file dropped on the composer opens one plain dialog: the file, one sentence of what
// it holds, the repo it goes into, Review tokens. Declar reads the files on this computer (server/figma.ts), shows its steps on the
// work stage, and the import is one pending change with its questions; Apply writes the system through the proposal path.
import { here } from '../../shared/platform.ts'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { linesTouched, modesOf, type Proposal, type Token } from '../../shared/system.ts'
import { howChanged } from '../../shared/reimport.ts'
import { importCounts, importLine, statusOf, systemAt, versionOf as versionAt } from '../../shared/changes.ts'
import { ago } from './pages.tsx'
import type { Repo, Shown, TurnStep, Workspace } from '../../shared/workspace.ts'
import { api, request } from '../api.ts'
import { Brand, Icon, Tile, tileColor } from './icons.tsx'
import { GroupList, keptOf, withKeptGroups } from './library.tsx'
import { CloneDialog, SourceRow, useRepoChoice } from './source.tsx'
import { plural, wroteNote } from './model.ts'
import { WorkStage, type StagePill } from './references.tsx'
import { AppliedBar, ChangeBar, Dialog, Mark, Popover, UndoReject, cx, useCompact } from './shell.tsx'
import { Banner } from './states.tsx'
import './figma.css'

export type Upload = { name: string; path?: string; data: string }
export type Summary = { kind: 'figma' | 'tokens' | 'fig'; name: string; format: string; summary: string; tokens: number; modes: string[]; issues: string[] }
type Pill = { icon: string; label: string; line: string }
type Started = { proposal: Proposal; thread: { id: string; messages: { role: string; text: string }[] }; steps: TurnStep[]; pills: Pill[] }
type Detail = { kind: 'figma' | 'tokens'; name: string; format: string; modes: string[]; variables: number; groups: [string, string[]][]; hidden: string[] }

const scope = (repo: string) => '/api/workspace/' + repo
export const fileImportApi = {
  read: (files: Upload[]) => request<Summary>('/api/tokens-read', { files }),
  start: (repo: string, files: Upload[], items?: Shown[]) => request<Started>(scope(repo) + '/figma', { files, ...(items ? { items } : {}) }),
  detail: (repo: string, proposal: string) => request<Detail>(scope(repo) + '/figma?proposal=' + proposal),
  answer: (repo: string, id: string, ask: 'modes' | 'hidden', value: string) => request<Proposal>(scope(repo) + '/figma-answer', { id, ask, value })
}

// ---------- Files as they were dropped or picked; a dropped folder keeps its name, which names the collection
const accepted = /\.(json|zip|fig)$/i
const base64 = (file: File) => new Promise<string>((done, fail) => {
  const reader = new FileReader()
  reader.onload = () => done(String(reader.result).replace(/^data:[^,]*,/, ''))
  reader.onerror = () => fail(new Error('Couldn’t read ' + file.name + '.'))
  reader.readAsDataURL(file)
})
async function entryFiles(entry: FileSystemEntry, folder = ''): Promise<{ file: File; path: string }[]> {
  if (entry.isFile) return [{ file: await new Promise<File>((done, fail) => (entry as FileSystemFileEntry).file(done, fail)), path: folder ? folder + '/' + entry.name : entry.name }]
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  const children = await new Promise<FileSystemEntry[]>((done, fail) => reader.readEntries(done, fail))
  return (await Promise.all(children.map(child => entryFiles(child, entry.name)))).flat()
}
/** What a drop holds, as files Declar reads; undefined when it holds no file (text, a link). */
export async function droppedFiles(transfer: DataTransfer): Promise<{ file: File; path: string }[] | undefined> {
  const entries = [...transfer.items].map(item => item.kind === 'file' ? item.webkitGetAsEntry?.() : null).filter(Boolean) as FileSystemEntry[]
  const found = entries.length ? (await Promise.all(entries.map(entry => entryFiles(entry)))).flat() : [...transfer.files].map(file => ({ file, path: file.name }))
  return found.length ? found : undefined
}
export const hasFiles = (event: DragEvent) => [...event.dataTransfer.types].includes('Files')
export async function uploads(found: { file: File; path: string }[]): Promise<Upload[]> {
  const files = found.filter(item => accepted.test(item.file.name))
  if (!files.length) throw new Error('Drop a Figma variables export (.json or .zip), a .fig file, or a tokens file (.json).')
  if (files.reduce((sum, item) => sum + item.file.size, 0) > 60 * 1024 * 1024) throw new Error('These files are larger than 60 MB.')
  return Promise.all(files.map(async item => ({ name: item.file.name, path: item.path, data: await base64(item.file) })))
}

// ---------- The flow's state: the dialog, then the run that shows Declar's steps
type Run = Started & { repo: string; at: number; name: string; kind: 'figma' | 'tokens'; /** The dropped file's own name */ file?: string }
export function useFileImport() {
  const [dialog, setDialog] = useState<{ files?: { file: File; path: string }[]; repo?: Repo; way?: 'figma' }>()
  const [run, setRun] = useState<Run>()
  const open = useCallback((files?: { file: File; path: string }[], repo?: Repo) => setDialog({ files, repo, way: files ? undefined : 'figma' }), [])
  const close = useCallback(() => setDialog(undefined), [])
  const start = useCallback(async (repo: Repo, files: Upload[], read: Summary, items?: Shown[]) => {
    const opened = (await api.open(repo.path)).repo
    const started = await fileImportApi.start(opened.id, files, items)
    setRun({ ...started, repo: opened.id, at: 0, name: read.name, file: files[0]?.name, kind: read.kind === 'tokens' ? 'tokens' : 'figma' })
    setDialog(undefined)
    return { repo: opened, started }
  }, [])
  // Declar's steps were taken on the server; the stage shows each one in turn
  useEffect(() => {
    if (!run || run.at >= run.pills.length) return
    const timer = window.setTimeout(() => setRun(current => current && { ...current, at: current.at + 1 }), 650)
    return () => window.clearTimeout(timer)
  }, [run])
  const finish = useCallback(() => setRun(undefined), [])
  return { dialog, open, close, run, start, finish, working: !!run && run.at < run.pills.length }
}
export type FileImport = ReturnType<typeof useFileImport>

// ---------- 1 · The dialog (figma-import, import): the file, what it holds in one sentence, where it goes, Review tokens
export function ImportDialog({ state, onStarted }: { state: FileImport; onStarted: (repo: Repo) => void }) {
  const choice = useRepoChoice(state.dialog?.repo)
  const [files, setFiles] = useState<Upload[]>()
  const [read, setRead] = useState<Summary>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const take = useCallback(async (found: { file: File; path: string }[]) => {
    setError(''); setRead(undefined); setBusy(true)
    try {
      const next = await uploads(found)
      setFiles(next)
      setRead(await fileImportApi.read(next))
    } catch (e) { setError((e as Error).message); setFiles(undefined) }
    setBusy(false)
  }, [])
  useEffect(() => { if (state.dialog?.files) void take(state.dialog.files) }, [state.dialog?.files, take])
  const figma = read ? read.kind !== 'tokens' : state.dialog?.way === 'figma' || !read
  const title = read?.kind === 'tokens' ? 'Import a tokens file' : 'Import from Figma'
  const ready = !!read && read.kind !== 'fig' && read.tokens > 0 && !!choice.repo && !busy
  const go = async () => {
    if (!ready || !files || !choice.repo) return
    setBusy(true); setError('')
    try { onStarted((await state.start(choice.repo, files, read)).repo) } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  const drop = async (event: DragEvent) => { event.preventDefault(); setOver(false); const found = await droppedFiles(event.dataTransfer); if (found) void take(found) }
  const name = read?.name ?? (busy ? 'Reading…' : 'Choose a file')
  const line = read ? read.format : busy ? 'On this computer' : 'A Figma variables export (.json or .zip), or a tokens file'
  // Open with the folder row final: wait for the repos read at start (readRepos), never "Looking for repos…" swapping in
  if (!choice.searched) return null
  if (choice.cloning) return <CloneDialog close={() => choice.setCloning(false)} onDone={choice.cloned} />
  return <Dialog title={title} icon="file-arrow-up" lede={'Read on ' + here + '. Nothing is uploaded.'} close={state.close}>
    <div className={cx('ifile', over && 'drop')} onDragOver={event => { if (hasFiles(event)) { event.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)} onDrop={event => void drop(event)}>
      <span className="oi">{figma ? <Brand name="figma-color" size={18} /> : <Tile icon="brackets-curly" color={tileColor.tokens} />}</span>
      <div><b>{name}</b><small>{line}</small></div>
      <button className="d-btn on-window" onClick={() => picker.current?.click()}>{files ? 'Replace' : 'Choose'}</button>
      <input ref={picker} type="file" multiple hidden accept=".json,.zip,.fig,application/json" onChange={event => { const list = [...(event.target.files || [])]; event.target.value = ''; if (list.length) void take(list.map(file => ({ file, path: file.name }))) }} />
    </div>
    {/* Nothing to bring in (sc-figma-import-fig, -import-empty): one line, and Replace is the way out */}
    {read && read.kind === 'fig' ? <Banner icon="x-circle" text="This file has no variables. Export them from Figma and drop the export instead." />
      : read && !read.tokens ? <Banner icon="x-circle" text={'Declar found no colors, sizes or fonts in ' + read.name + '.'} />
      : null}
    <div className="dlab">Into</div>
    <SourceRow choice={choice} />
    {(error || choice.error) && <p className="d-err">{error || choice.error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={state.close}>Cancel</button>
      <button className="d-btn primary" disabled={!ready} onClick={() => void go()}>Review tokens</button></div>
  </Dialog>
}

// ---------- 2 · Declar at work (figma-working): the shared work stage, and the same steps in the conversation
const source = (run: Run) => run.kind === 'figma' ? <Brand name="figma-color" size={22} /> : <Tile icon="brackets-curly" color={tileColor.tokens} size={20} />
export function ImportWorking({ run }: { run: Run }) {
  const pills: StagePill[] = run.pills.map((pill, i) => ({ icon: pill.icon, label: pill.label, state: i < run.at ? 'd' : i === run.at ? 'n' : '' }))
  const now = run.pills[Math.min(run.at, run.pills.length - 1)]
  return <div className="f-figma-working"><WorkStage sources={[source(run)]} line={now.line} meta={<>{run.file && /\.fig$/i.test(run.file) ? run.file + ' · read on ' + here : run.name} · nothing changes until you apply</>} pills={pills} /></div>
}
export function ImportRunThread({ run }: { run: Run }) {
  const seconds = useSeconds()
  const done = run.steps.slice(0, Math.min(run.at, run.steps.length))
  const now = run.pills[Math.min(run.at, run.pills.length - 1)]
  return <>
    <div className="d-you">{run.thread.messages[0]?.text}</div>
    <div className="d-turn"><div className="d-meta"><Mark /><b>Declar</b><span className="dim">{seconds}s</span></div>
      {!!done.length && <ul className="d-steps">{done.map((step, i) => <li key={i}><Icon name="check" size={12} /><span>{step.label}</span><span className="v">{step.detail}</span></li>)}</ul>}
      <div className="d-status-line" role="status" aria-live="polite"><span className="shine">{now.line}</span></div></div>
  </>
}
function useSeconds() {
  const [start] = useState(() => Date.now())
  const [, tick] = useState(0)
  useEffect(() => { const timer = window.setInterval(() => tick(n => n + 1), 1000); return () => window.clearInterval(timer) }, [])
  return Math.max(1, Math.round((Date.now() - start) / 1000))
}

// ---------- 3 · The proposal (figma-proposal): one plain list, each group with its count, open it to see its tokens
/** The same Figma file again (D089): each name the file spells another way, as the move-in change draws its pairs (D077,
 *  sc-move-in-change): the system's name and the file's, Keep or Use, and Set all to; every row starts on Keep. Modes and
 *  settings are rows of their own; variables fold into one row per collection, with its own Keep or Use and a caret that opens
 *  its rows, open already when it has 3 or fewer (design answer, 13 Dec 18:00). Names over 16 characters move into the
 *  column heads and the choices read "Keep current" and "Use incoming"; no control is cut. */
type NameRow = NonNullable<Extract<NonNullable<Proposal['origin']>, { kind: 'figma' }>['names']>[number]
function NameRows({ workspace, proposal, from, onChanged }: { workspace: Workspace; proposal: Proposal; from: string; onChanged?: (next: Workspace) => void }) {
  const origin = proposal.origin?.kind === 'figma' ? proposal.origin : undefined
  const rows = origin?.names ?? []
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [setAll, setSetAll] = useState(false)
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  const app = workspace.repo.name, pending = proposal.status === 'pending'
  const short = app.length <= 16 && from.length <= 16
  const keepLabel = short ? 'Keep ' + app + '’s' : 'Keep current', useLabel = short ? 'Use ' + from + '’s' : 'Use incoming'
  const pick = async (choice: 'keep' | 'use', target?: { row: NameRow } | { group: string }) => {
    setBusy(true); setError(''); setSetAll(false)
    try {
      const body = !target ? {} : 'row' in target ? { row: target.row.current, kind: target.row.kind } : { group: target.group }
      onChanged?.(await request<Workspace>(scope(workspace.repo.id) + '/figma-name', { id: proposal.id, pick: choice, ...body }))
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const allUse = rows.every(row => row.pick === 'use')
  const shown = (row: NameRow) => row.kind === 'context' ? row.current.replace('/', ' · ') : row.current
  const side = (look: { text: string; swatch?: string } | undefined, name: string) => <span className="mvc">{look?.swatch && <i className="mv-sw" style={{ background: look.swatch }} />}<b>{name}</b>{look?.text && <small>{look.text}</small>}</span>
  const segment = (label: string, on: 'keep' | 'use' | undefined, choose: (choice: 'keep' | 'use') => void, blocked = false) =>
    <span className="mvs"><span className="two mvseg" role="radiogroup" aria-label={label}>
      <button role="radio" aria-checked={on === 'keep'} className={cx(on === 'keep' && 'on')} disabled={!pending || busy} onClick={() => choose('keep')}>{keepLabel}</button>
      <button role="radio" aria-checked={on === 'use'} className={cx(on === 'use' && 'on')} disabled={!pending || busy || blocked} onClick={() => choose('use')}>{useLabel}</button></span></span>
  const row = (item: NameRow) => {
    const blocked = !!item.elsewhere?.length
    return <div className="mvr nmr" key={item.kind + ':' + item.current}>
      {side(item.look?.current, shown(item))}
      {side(item.look?.incoming, item.incoming)}
      {segment(shown(item), item.pick, choice => void pick(choice, { row: item }), blocked)}
      {blocked && <span className="mvy">Renaming needs an agent to edit the code</span>}
    </div>
  }
  const single = rows.filter(item => item.kind !== 'token')
  const groups = [...rows.filter(item => item.kind === 'token').reduce((map, item) => map.set(item.collection ?? '', [...(map.get(item.collection ?? '') ?? []), item]), new Map<string, NameRow[]>())]
  const edited = proposal.changes.filter(change => change.kind === 'code')
  const lines = edited.reduce((sum, change) => sum + (change.kind === 'code' && change.value ? linesTouched(change.value.edits) : 0), 0)
  return <div className="sec" aria-busy={busy || undefined}>
    <div className="mvh"><span>{app} has</span><span>{from} has</span>
      {/* Applied, the pairs are read-only and Set all to goes (sc-figma-reimport-applied) */}
      <span className="sa">{pending && <>Set all to<span style={{ position: 'relative' }}>
        <button className="d-btn on-window" disabled={!pending || busy} aria-expanded={setAll} onClick={() => setSetAll(!setAll)}>{allUse ? useLabel : keepLabel}<Icon name="caret-down" size={12} /></button>
        {setAll && <Popover className="d-menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 4px)', width: 220, zIndex: 5 }} close={() => setSetAll(false)}>
          <button className="it" onClick={() => void pick('keep')}><span>{keepLabel}</span></button>
          <button className="it" onClick={() => void pick('use')}><span>{useLabel}</span></button></Popover>}</span></>}</span></div>
    {single.map(row)}
    {groups.map(([collection, items]) => {
      const open = opened[collection] ?? items.length <= 3
      const on = items.every(item => item.pick === 'use') ? 'use' : items.every(item => item.pick === 'keep') ? 'keep' : undefined
      return <div key={'group:' + collection} className="nmg">
        <div className="mvr nmr">
          <span className="mvc nmc"><button className="d-ib" aria-expanded={open} aria-label={(open ? 'Hide ' : 'Show ') + collection} onClick={() => setOpened({ ...opened, [collection]: !open })}><Icon name={open ? 'caret-down' : 'caret-right'} size={12} /></button>
            <b>{collection}<span className="nmn"> · {plural(items.length, 'name')} spelled differently</span></b></span>
          {segment(collection, on, choice => void pick(choice, { group: collection }), items.every(item => item.elsewhere?.length))}
        </div>
        {open && <div className="nmin">{items.map(row)}</div>}
      </div>
    })}
    {error && <p className="d-err">{error}</p>}
    {edited.length > 0 && <p className="mvy mvlast">Renamed in the code: {plural(lines, 'line')} in {plural(edited.length, 'file')}</p>}
  </div>
}

export function FileImportProposal({ workspace, proposal, onUndo, onApply, onReject, onRevert, onPublish, question, onChanged }: { workspace: Workspace; proposal: Proposal; onUndo?: () => Promise<void>; onApply: () => void; onReject: () => void; onRevert?: () => Promise<void>; onPublish?: () => void; question?: ReactNode; onChanged?: (next: Workspace) => void }) {
  const compact = useCompact()
  const origin = proposal.origin?.kind === 'figma' ? proposal.origin : undefined
  const [detail, setDetail] = useState<Detail>()
  useEffect(() => { void fileImportApi.detail(workspace.repo.id, proposal.id).then(setDetail).catch(() => undefined) }, [workspace.repo.id, proposal.id])
  const tokens = useMemo(() => Object.fromEntries(proposal.changes.flatMap(change => change.kind === 'token' && change.value ? [[change.id, change.value as Token]] : [])), [proposal])
  const ids = Object.keys(tokens)
  const modes = (proposal.changes.find(change => change.kind === 'modes')?.value as string[] | null | undefined) ?? workspace.system.modes ?? []
  const kept = useMemo(() => keptOf(proposal), [proposal])
  // Kept values sit in the group of their name's first part, as the read groups the others
  const groups = useMemo(() => withKeptGroups((detail?.groups ?? []).map(([name, list]) => [name, list.filter(id => tokens[id] || kept[id])] as [string, string[]]).filter(([, list]) => list.length), kept,
    id => id.includes('.') ? id.split('.')[0] : id.replace(/-\d+$/, '')), [detail, tokens, kept])
  const open = origin ? origin.asks.filter(ask => !origin.answers[ask]) : []
  const hiddenAsk = origin && !origin.answers.hidden ? origin.asks.indexOf('hidden') : -1
  const hidden = new Set(detail?.hidden ?? [])
  // What the system held when the change was drafted (its before values), not what it holds now
  const existing = proposal.changes.filter((change, i) => change.kind === 'token' && change.value && proposal.before[i]).length
  // Only a real difference in value, alias, type or modes counts as changed, not a form or metadata (D072 PRD section 2)
  // The one D091 diff every import path uses: a real value change counts; a value for a mode new to the system is named as that
  const was = useMemo(() => { try { return modesOf(systemAt(workspace.system, workspace.proposals, proposal)) } catch { return modesOf(workspace.system) } }, [workspace.system, workspace.proposals, proposal])
  const before = proposal.changes.flatMap((change, i) => change.kind === 'token' && change.value && proposal.before[i] ? [howChanged(proposal.before[i] as Token, change.value as Token, was)] : [])
  const changed = before.filter(how => how === 'value').length, moded = before.filter(how => how === 'mode').length
  const newModes = modes.filter(mode => !was.includes(mode))
  const firstColors = groups.find(([, list]) => list.length >= 3 && list.every(id => tokens[id]?.type === 'color'))?.[0]
  const status = proposal.status === 'pending' ? 'Pending' : proposal.status === 'applied' ? 'Applied' : 'Rejected'
  const waiting = proposal.status === 'pending' && open.length > 0
  // Everything the file has, its total first, so nothing reads as missing (build questions, usability rerun 7c80981): "337 from
  // the file · 325 tokens · 12 kept as written"; the kept part only when there is one
  // A Figma file names its variables (sc-figma-proposal-ready: "1,006 variables · 9 modes"); a tokens file its counts
  const counts = importCounts(proposal.changes)
  const counted = detail?.kind === 'figma' && !counts.kept ? plural(counts.total, 'variable') : importLine(proposal.changes, 'from the file').replace(/ · \d+ modes$/, '')
  // Applied, it stays here as a change does, with Revert until it's merged (sc-figma-reimport-applied, as adopt's)
  const st = statusOf(workspace.proposals, proposal)
  const revert = proposal.status === 'applied' && proposal.published?.state !== 'merged' && onRevert
    && <button className="d-btn" onClick={() => void onRevert()}><Icon name="arrow-counter-clockwise" size={14} />Revert</button>
  const decide = proposal.status === 'pending' && <><button className="d-btn danger" onClick={onReject}>Reject</button>
    <button className={cx('d-btn primary', waiting && 'is-disabled')} aria-disabled={waiting} title={waiting ? (open.length === 1 ? 'Answer the question first' : 'Answer the ' + open.length + ' questions first') : undefined} onClick={() => { if (!waiting) onApply() }}>Apply change</button></>
    || proposal.status === 'rejected' && onUndo && <UndoReject run={onUndo} />
  return <>
    <div className="d-ph"><a className="up" href={'#/p/' + workspace.repo.id + '/changes'}><Icon name="arrow-right" size={12} style={{ transform: 'scaleX(-1)' }} />Changes</a>
      <div className="row"><h1>{proposal.title}</h1><div className="acts">{decide || revert}</div></div>
      {proposal.status === 'applied' ? <><p><span className={cx('d-status', st.cls)}>{st.label.split(' · ')[0]}</span><span className="dim">&nbsp;· {[st.label.split(' · ').slice(1).join(' · ') || 'version ' + (versionAt(workspace.proposals, proposal.id) ?? 1), 'by you, ' + ago(proposal.decided ?? proposal.created), ''].filter(Boolean).join(' · ')}</span></p>{wroteNote(proposal) && <p className="dim">{wroteNote(proposal)}</p>}</>
        : <p><span className={cx('d-status', proposal.status === 'rejected' && 'rejected')}>{status}</span> · {counted}{modes.length > 1 ? ' · ' + modes.length + ' modes' : ''}{proposal.status === 'rejected' && proposal.decided ? ' · by you, ' + ago(proposal.decided) : ''}</p>}</div>
    <div className="body">{question}{origin?.names?.length && detail ? <NameRows workspace={workspace} proposal={proposal} from={detail.name} onChanged={onChanged} /> : null}<div className="sec"><div className="sh"><h2>What comes in</h2><small>{plural(groups.length, 'group')}, {existing ? plural(ids.length - existing, 'new token') + ', ' + changed + ' changed' + (moded ? ', ' + moded + ' ' + (moded === 1 ? 'gets ' : 'get ') + (newModes.length === 1 ? 'a ' + newModes[0] : newModes.join(' and ')) + ' value' : '') : 'all new'}</small></div>
      <GroupList groups={groups} tokens={tokens} kept={kept} strip={group => group === firstColors}
        tag={group => hiddenAsk >= 0 && groups.find(([name]) => name === group)?.[1].some(id => hidden.has(id)) ? <span className="qq">Question {hiddenAsk + 1}</span> : null} /></div></div>
    {compact && (decide ? <ChangeBar>{decide}</ChangeBar> : revert && <AppliedBar published={proposal.published} revert={{ run: () => void onRevert() }} onPublish={onPublish}>{revert}</AppliedBar>)}
  </>
}
