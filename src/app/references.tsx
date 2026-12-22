// Start from references (D045, design flow "Start from references"): add links and images, Declar drafts ONE system as one pending
// change, shown as the system it would be on the project Overview. Markup follows tools/refs.py and tools/figma_import.py (workstage).
import { onMac } from '../../shared/platform.ts'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { applyChanges, type Proposal } from '../../shared/system.ts'
import type { Reference, Repo, Workspace } from '../../shared/workspace.ts'
import { Overview, ago } from './pages.tsx'
import { Brand, Icon } from './icons.tsx'
import { CloneDialog, SourceRow, useRepoChoice } from './source.tsx'
import { authorName, plural } from './model.ts'
import { href, type Area } from './route.ts'
import { Dialog, cx, useDiscard } from './shell.tsx'
import { WebLink } from './reply.tsx'
import { api } from '../api.ts'

const maxReferences = 8

// ---------- What Declar can measure from a picture in the browser: its size and the colors it is mostly made of. The picture itself is not kept.
export async function imageReference(file: File): Promise<Extract<Reference, { kind: 'image' }>> {
  if (!file.type.startsWith('image/')) throw new Error(file.name + ' is not an image.')
  if (file.size > 20_000_000) throw new Error(file.name + ' is larger than 20 MB.')
  const bitmap = await createImageBitmap(file)
  const side = 64
  const canvas = document.createElement('canvas')
  canvas.width = side; canvas.height = Math.max(1, Math.round(side * bitmap.height / bitmap.width))
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>()
  let total = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue
    const key = (data[i] >> 4) << 8 | (data[i + 1] >> 4) << 4 | data[i + 2] >> 4
    const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    bucket.n++; bucket.r += data[i]; bucket.g += data[i + 1]; bucket.b += data[i + 2]
    buckets.set(key, bucket); total++
  }
  const palette: { hex: string; share: number; rgb: number[] }[] = []
  for (const bucket of [...buckets.values()].sort((a, b) => b.n - a.n)) {
    const rgb = [bucket.r / bucket.n, bucket.g / bucket.n, bucket.b / bucket.n]
    // A color within a small distance of one already listed is the same color for a palette
    if (palette.some(known => Math.hypot(known.rgb[0] - rgb[0], known.rgb[1] - rgb[1], known.rgb[2] - rgb[2]) < 36)) continue
    palette.push({ hex: '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join(''), share: Number((bucket.n / total).toFixed(3)), rgb })
    if (palette.length === 8) break
  }
  const result = { kind: 'image' as const, name: file.name.slice(0, 200), width: bitmap.width, height: bitmap.height, palette: palette.map(({ hex, share }) => ({ hex, share })) }
  bitmap.close()
  return result
}

// ---------- A PDF (card 15 Dec 18:35; build questions 18:45): Declar renders its first 20 pages on this Mac, then measures
// each page here as it does a picture, and keeps the colors the pages share
/** PDFs are read by macOS itself (server/pdf.ts), so they are offered only there */
export const orPdfs = onMac ? ' or PDFs' : '', pdfAccept = onMac ? ',application/pdf,.pdf' : ''
const pdfFile = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
export const isPdf = (file: File) => onMac && pdfFile(file)
export async function pdfReference(file: File): Promise<Extract<Reference, { kind: 'pdf' }>> {
  if (file.size > 60_000_000) throw new Error(file.name + ' is larger than 60 MB.')
  const data = await new Promise<string>((done, fail) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result).replace(/^[^,]*,/, '')); reader.onerror = () => fail(reader.error); reader.readAsDataURL(file) })
  const read = await api.pdf(file.name, data)
  const pages = await Promise.all(Array.from({ length: read.read }, async (_, i) => {
    const png = await (await fetch(`/api/pdf/${read.id}/${i + 1}.png`)).blob()
    return (await imageReference(new File([png], 'page.png', { type: 'image/png' }))).palette
  }))
  const shares = new Map<string, number>()
  for (const palette of pages) for (const { hex, share } of palette) shares.set(hex, (shares.get(hex) ?? 0) + share / pages.length)
  const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  const palette: { hex: string; share: number }[] = []
  for (const [hex, share] of [...shares].sort((a, b) => b[1] - a[1])) {
    if (palette.some(known => { const [a, b] = [rgb(known.hex), rgb(hex)]; return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 36 })) continue
    palette.push({ hex, share: Number(share.toFixed(3)) })
    if (palette.length === 8) break
  }
  return { kind: 'pdf', name: file.name.slice(0, 200), ...read, palette }
}
/** What isn't a reference, in one line saying what to do instead; undefined for what is (build questions 15 Dec 18:45) */
export function refusedLine(file: File) {
  if (file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(file.name)) return 'I can’t watch videos. Drop a screenshot of the moment you like.'
  if (!onMac && pdfFile(file)) return 'I can read PDFs only on a Mac for now. Drop screenshots of its pages.'
  if (/\.(docx?|key|pages|pptx?|odt|odp|rtf|numbers|xlsx?)$/i.test(file.name)) return onMac ? 'Export it as a PDF and drop that.' : 'Take a screenshot of it and drop that.'
  return undefined
}
/** A figma.com link isn't a reference: Figma files come in with their own way */
export const figmaLinkLine = 'That’s a Figma link. In Figma, choose File › Save local copy, then bring the .fig in with Import from Figma.'
export const isFigmaLink = (reference?: Reference) => reference?.kind === 'link' && /(^|\.)figma\.com$/i.test(new URL(reference.url).hostname)
/** A link's site favicon in a circle, loaded in the browser straight from the site (https://<host>/favicon.ico; no favicon
 *  service, which would learn every link), with a .5px ring outside it; nothing loads, and the link icon shows as before
 *  (build questions 16 Dec 15:40, 15:35 favicon edge; sc-references, -working) */
let faviconBase: string | undefined
/** Tests only: the server's stand-in favicons (boot's favicons, set in the safe test env) */
export const setFaviconBase = (base?: string) => { faviconBase = base }
export function Favicon({ link, size, icon }: { link: string; size: number; icon: 14 | 18 | 20 }) {
  const [failed, setFailed] = useState(false)
  const host = useMemo(() => { try { return new URL(/^[a-z]+:\/\//i.test(link) ? link : 'https://' + link).hostname } catch { return '' } }, [link])
  if (failed || !host) return <Icon name="link-simple" size={icon} />
  return <img className="fav" src={(faviconBase ?? 'https://') + host + '/favicon.ico'} width={size} height={size} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)}
    style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', boxShadow: '0 0 0 .5px var(--ring)', display: 'block' }} />
}

/** A reference's row line: "Link", "Image · 1440 × 900", "PDF · 24 pages · I read the first 20" (sc-references) */
export const referenceLine = (reference: Reference) => reference.kind === 'link' ? 'Link' : reference.kind === 'image' ? `Image · ${reference.width} × ${reference.height}`
  : `PDF · ${plural(reference.pages, 'page')}${reference.pages > reference.read ? ' · I read the first ' + reference.read : ''}`

const shown = (reference: Reference) => reference.kind === 'link' ? reference.url.replace(/^https?:\/\//, '').replace(/\/$/, '') : reference.name
/** Each link reference's shown name and address, so the opening message links them (b1-recheck-96dfbe0) */
export const referenceLinks = (references: Reference[] = []) => references.flatMap(reference => reference.kind === 'link' ? [{ label: shown(reference), href: reference.url }] : [])

/** A pasted line as a link: a web address with a dot in its host. */
export function linkReference(text: string): Reference | undefined {
  const value = text.trim()
  if (!value || /\s/.test(value)) return undefined
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(value) ? value : 'https://' + value)
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname.includes('.')) return undefined
    return { kind: 'link', url: url.href }
  } catch { return undefined }
}

// ---------- 1 · References (screens references): what to start from, and where
export function ReferencesDialog({ initial, seed, close, onBack, onDraft }: { initial?: Repo; /** Screenshots attached on Home (D101) */ seed?: File[]; close: () => void; onBack: () => void; onDraft: (repo: Repo, references: Reference[]) => Promise<void> }) {
  const choice = useRepoChoice(initial, { fresh: true })
  const [items, setItems] = useState<{ reference: Reference; thumb?: string }[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [drop, setDrop] = useState(false)
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const room = maxReferences - items.length
  useEffect(() => () => items.forEach(item => item.thumb && URL.revokeObjectURL(item.thumb)), [])  // eslint-disable-line react-hooks/exhaustive-deps
  // A website link on its own is a reference: it becomes a chip when pasted or on Enter, and a typed one counts for Draft (12 Dec)
  const typed = linkReference(text)
  const addLink = (value = text) => {
    if (!value.trim()) return
    const reference = linkReference(value)
    if (!reference) return setError('That is not a web address. Paste a link like example.com, or drop an image.')
    if (isFigmaLink(reference)) return setError(figmaLinkLine)
    if (items.some(item => item.reference.kind === 'link' && reference.kind === 'link' && item.reference.url === reference.url)) { setText(''); return setError('That link is already here.') }
    if (room < 1) return setError('Up to ' + maxReferences + ' references.')
    setError(''); setItems(current => [...current, { reference }]); setText('')
  }
  const addImages = async (files: File[]) => {
    setError('')
    for (const picture of files.slice(0, room)) {
      const refused = refusedLine(picture)
      if (refused) { setError(refused); continue }
      try { const reference = isPdf(picture) ? await pdfReference(picture) : await imageReference(picture); setItems(current => [...current, { reference, thumb: reference.kind === 'image' ? URL.createObjectURL(picture) : undefined }]) }
      catch (e) { setError((e as Error).message) }
    }
  }
  useEffect(() => { if (seed?.length) void addImages(seed) }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  const draft = async () => {
    // A link still in the field goes with the others
    const all = typed && room > 0 && !items.some(item => item.reference.kind === 'link' && typed.kind === 'link' && item.reference.url === typed.url) ? [...items, { reference: typed }] : items
    if (!(choice.repo || choice.place) || !all.length) return
    if (all !== items) { setItems(all); setText('') }
    setBusy(true); setError('')
    try { const repo = await choice.target(); if (repo) await onDraft(repo, all.map(item => item.reference)) } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  // Discard changes? (12:55): typed text or added references
  const { leave, confirm } = useDiscard(!!text.trim() || items.length > 0, close, 'these references')
  // Open with the folder row final: wait for the repos read at start (readRepos), never "Looking for repos…" swapping in
  if (!choice.searched) return null
  if (choice.cloning) return <CloneDialog close={() => choice.setCloning(false)} onDone={choice.cloned} />
  return <><Dialog title="Start from references" icon="image" close={leave}
    lede={(onMac ? 'Add links, screenshots or PDFs' : 'Add links or screenshots') + ' you like. Declar drafts one system from them, as a change you review.'}>
    <div className={cx('rfs', drop && 'drop')} onDragOver={event => { event.preventDefault(); setDrop(true) }} onDragLeave={() => setDrop(false)}
      onDrop={event => { event.preventDefault(); setDrop(false); void addImages([...event.dataTransfer.files]) }}>
      {items.map(({ reference, thumb }, index) => <div className="rf" key={index}>
        <span className="rt">{thumb ? <img src={thumb} alt="" /> : reference.kind === 'link' ? <Favicon link={reference.url} size={20} icon={18} /> : <Icon name="file-text" size={16} />}</span>
        <div><b>{reference.kind === 'link' ? <WebLink href={reference.url}>{shown(reference)}</WebLink> : shown(reference)}</b><small>{referenceLine(reference)}</small></div>
        <button className="rx" aria-label={'Remove ' + shown(reference)} onClick={() => setItems(items.filter((_, i) => i !== index))}><Icon name="x" size={14} /></button></div>)}
      {/* A Figma link typed in the field swaps the + for the Figma mark (sc-references-figma-link) */}
      <label className="radd">{isFigmaLink(linkReference(text)) ? <Brand name="figma-color" size={14} /> : <Icon name="plus" size={14} />}
        <input value={text} disabled={room < 1} onChange={event => { setText(event.target.value); setError('') }} placeholder={'Paste a link, or drop an image' + (onMac ? ' or PDF' : '')} aria-label={'Paste a link, or drop an image' + (onMac ? ' or PDF' : '')} autoFocus
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addLink() } }}
          onPaste={event => {
            const pictures = [...event.clipboardData.files].filter(f => f.type.startsWith('image/') || isPdf(f))
            if (pictures.length) { event.preventDefault(); void addImages(pictures); return }
            // A pasted web address becomes a chip at once, when the field held nothing else
            const pasted = event.clipboardData.getData('text')
            if (!text.trim() && linkReference(pasted)) { event.preventDefault(); addLink(pasted) }
          }} />
        <button className="d-btn quiet" style={{ height: 28 }} onClick={() => file.current?.click()} disabled={room < 1}>Add files</button>
        <input ref={file} type="file" accept={'image/*' + pdfAccept} multiple hidden onChange={event => { void addImages([...(event.target.files || [])]); event.target.value = '' }} /></label>
    </div>
    <div className="dlab">Into</div>
    <SourceRow choice={choice} plain />
    {(error || choice.error) && <p className="d-err">{error || choice.error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={onBack}>Back</button>
      <button className="d-btn primary" disabled={!(choice.repo || choice.place) || !(items.length || typed) || busy} onClick={() => void draft()}>Draft a system</button></div>
  </Dialog>{confirm}</>
}

// ---------- 2 · Declar at work (workstage): the page while the draft is made. Steps are the references Declar read, as it reads them.
export type StagePill = { icon: string; label: string; state: '' | 'd' | 'n' | 'e' }
/** The one quiet "Declar at work" stage (figma_import.py workstage), shared by every flow that works before a proposal exists. */
/** The stage's status line holds one box the width of the stage, so new words (Reading, then Drafting) never move it or what is
 *  around it; the words cross-fade in --dur-fast, the old ones out as the new ones come in (16 Dec 14:26). */
function StageLine({ line, still }: { line: string; still?: boolean }) {
  const [now, setNow] = useState({ text: line, key: 0 })
  const [gone, setGone] = useState<{ text: string; key: number }>()
  useLayoutEffect(() => { if (line !== now.text) { setGone(now); setNow({ text: line, key: now.key + 1 }) } }, [line, now])
  useEffect(() => { if (!gone) return; const timer = setTimeout(() => setGone(undefined), 120); return () => clearTimeout(timer) }, [gone])
  return <p className={cx('ws-line ws-say', still && 'still')}>
    {gone && <span key={'o' + gone.key} className="out" aria-hidden>{gone.text}</span>}
    <span key={'n' + now.key} className={now.key ? 'in' : undefined}>{now.text}</span></p>
}
export function WorkStage({ sources, line, meta, pills, still }: { sources: ReactNode[]; line: string; meta: ReactNode; pills: StagePill[]
  /** Waiting on you or on the app, not working: no moving dot, the line in plain ink (sc-adopt-permission, sc-adopt-wont-start) */ still?: boolean }) {
  return <div className="ws"><div className="ws-flow"><div className="ws-src">{sources.map((source, i) => <span key={i}>{source}</span>)}</div>
    <span className="ws-wire">{!still && <i />}</span><span className="ws-dm"><Icon name="logo" size={20} /></span></div>
    <StageLine line={line} still={still} /><div className="ws-meta">{meta}</div>
    {!!pills.length && <div className="ws-steps">{pills.map((pill, i) => <span key={i} className={pill.state}>{pill.state === 'd' ? <span className="ck"><Icon name="check-circle" size={14} /></span> : pill.state === 'e' ? <Icon name="x-circle" size={14} /> : pill.state === 'n' ? <i className="spn" /> : <Icon name={pill.icon} size={14} />}{pill.label}</span>)}</div>}</div>
}
/** Whether the references show shadows: a link's own facts say so; until they are read, any link might; a picture measures a palette only. */
export function showsShadows(references: Reference[], facts?: unknown[]) {
  const links = references.filter(reference => reference.kind === 'link')
  if (!links.length) return false
  if (!facts) return true
  return facts.some(fact => ((fact as { shadows?: unknown[] }).shadows?.length ?? 0) > 0)
}
// The areas the draft is made in, as the design draws them (refs.py): Elevation only when the references show shadows
// `arrived` names the areas whose tokens are in the draft so far. The drafter doesn't report that yet, so nothing is passed: no pill is marked done and
// the current line alone says what Declar is doing (every pill reads "next"). With it, a pill is done when its area has arrived and the first one still waiting is the one at work.
export function ReferencesWorking({ references, facts, drafting, line, arrived, described }: { references: Reference[]; facts?: unknown[]; drafting: boolean; line: string; arrived?: string[]; /** Drafted from your own words (sc-first-run-typed-working) */ described?: boolean }) {
  const areas: { icon: string; label: string }[] = [{ icon: 'palette', label: 'Color' }, { icon: 'text-aa', label: 'Typography' }, { icon: 'arrows-out-line-horizontal', label: 'Spacing' }, { icon: 'corners-out', label: 'Radius and borders' },
    ...(described || showsShadows(references, facts) ? [{ icon: 'stack', label: 'Elevation' }] : [])]
  const waiting = arrived && drafting ? areas.findIndex(area => !arrived.includes(area.label)) : -1
  const pills: StagePill[] = areas.map((area, i) => ({ ...area, state: arrived?.includes(area.label) ? 'd' as const : i === waiting ? 'n' as const : '' as const }))
  return <WorkStage sources={described ? [<Icon name="chat-circle" size={20} />] : references.map(reference => reference.kind === 'link' ? <Favicon link={reference.url} size={24} icon={20} /> : <Icon name={reference.kind === 'pdf' ? 'file-text' : 'image'} size={20} />)} line={line}
    meta={<>From {described ? 'your description' : plural(references.length, 'reference')} · nothing changes until you apply</>} pills={pills} />
}

// ---------- 3 · The draft (references-draft): the system it would be, on the Overview, with the change under Needs you
// A draft with no shadows leaves the Elevation card out (D055)
export const draftAreasOf = (system: Workspace['system']): Area[] => ['color', 'typography', 'spacing', 'radius', ...(Object.values(system.tokens).some(token => token.type === 'shadow') ? ['elevation' as const] : [])]
// The draft is the system-to-be only while there is no version yet ("No version yet", D045). Once another change made a version
// (a Library system duplicated in, an import), a references draft is an ordinary pending change: it opens as its change page,
// with Reject, and no longer stands in for the project's Overview (journey sims round 1, Jo)
export function draftOf(workspace: Workspace): Proposal | undefined {
  if (workspace.proposals.some(item => item.status === 'applied')) return undefined
  // D126 K2: a second system is a choice on its change page, not a draft of the whole system
  return workspace.proposals.find(item => item.status === 'pending' && ((item.origin?.kind === 'references' && !item.origin.second) || item.origin?.kind === 'described'))
}
export function DraftOverview({ workspace, proposal, onApply, onReject, applying }: { workspace: Workspace; proposal: Proposal; onApply: () => void; /** Not this look: the draft goes, nothing else changes (journey sims round 1, Jo) */ onReject?: () => void; applying: boolean }) {
  const system = useMemo(() => { try { return applyChanges(workspace.system, proposal.changes) } catch { return workspace.system } }, [workspace.system, proposal])
  const concept = useMemo<Workspace>(() => ({ ...workspace, system, proposals: [] }), [workspace, system])
  return <>
    <h2 className="ovs">Needs you</h2>
    <div className="pfl ovn"><div className="pfw"><div className="pf"><span className="pi"><Icon name="circle-dashed" size={14} /></span><b>{proposal.title}</b><small>Pending change · by {authorName(proposal)}, just now</small>
      {onReject && <button className="d-btn" disabled={applying} onClick={onReject}>Reject</button>}<button className="d-btn primary" disabled={applying} onClick={onApply}>Apply</button></div></div></div>
    <Overview workspace={concept} onReview={() => undefined} shown={draftAreasOf(system)} heading="The draft"
      to={area => href({ page: 'project', id: workspace.repo.id, area, ...(area === 'color' || area === 'typography' ? { view: 'tokens' } : {}) })} />
  </>
}
/** The workspace as the draft would leave it, for its areas read-only before Apply (sc-references-draft-color) */
export const draftWorkspace = (workspace: Workspace, proposal: Proposal): Workspace => {
  let system = workspace.system
  try { system = applyChanges(workspace.system, proposal.changes) } catch { /* shown as is */ }
  return { ...workspace, system, proposals: [] }
}
/** "Draft · not applied · Light and Dark" */
// D066: once a follow-up revised it, the line says when (sc-references-draft-revised)
export const draftStatus = (modes: string[], revised?: string) => <><span className="d-status">Draft</span>{'\u00a0· ' + (revised ? 'revised ' + ago(revised) + ' · ' : '') + 'not applied' + (modes.length ? ' · ' + (modes.length > 1 ? modes.slice(0, -1).join(', ') + ' and ' + modes[modes.length - 1] : modes[0]) : '')}</>
// No branch here (D056, build questions 13 Dec 11:55): it shows only in Project settings and Publish
export const draftLine = (workspace: Workspace) => `No version yet · ${plural(workspace.proposals.filter(item => item.status === 'pending').length, 'pending change')}`

/** What the person asks for, in their words: "Start from a.com, b.com and c.png." */
export function startText(references: Reference[]) {
  const names = references.map(shown)
  return 'Start from ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]) + '.'
}
