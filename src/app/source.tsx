// Where a way in puts its project (D069 as redone on 13 Dec cards): each way's own dialog has the folder row, and its
// Change opens one menu, the repos on this Mac, Choose a folder… and Clone from GitHub… (frame new-project-source). Clone from
// GitHub (frame clone-github) lists your repos through the gh sign-in, says which are already here, and returns the folder.
import { here, lastPart, shortPath, terminal } from '../../shared/platform.ts'
import { Fragment, useEffect, useRef, useState } from 'react'
import type { Repo } from '../../shared/workspace.ts'
import { api, knownRepos, readRepos, type FoundRepo } from '../api.ts'
import { Brand, Icon, RepoTile, Tile, tileColor } from './icons.tsx'
import { useSkeleton } from './skeleton.ts'
import { Dialog, Popover, cx } from './shell.tsx'

const home = shortPath
export type Chosen = Repo & { held?: number }

/** The folder a dialog puts its project in. Starts at the given repo or the one used last; `held` is the version of a system
 *  the folder already has (sc-new-project-existing). While Clone from GitHub is open, the dialog shows it in its place. */
export function useRepoChoice(initial?: Repo, options: { fresh?: boolean } = {}) {
  // Nothing is picked unless the dialog opened inside a project (build questions, 13 Dec 11:55: no default from Home). With
  // `fresh` (Start from references), it starts at a new folder, ~/Projects/my-system, made when the way completes.
  const known = knownRepos()
  const held = (repo?: Repo) => repo && known?.find(item => item.id === repo.id)?.held
  const [repo, setRepo] = useState<Chosen | undefined>(() => initial ? { ...initial, held: held(initial) } : undefined)
  const [place, setPlace] = useState<string>()
  const [searched, setSearched] = useState(!!known && (!!initial || !options.fresh))
  const [error, setError] = useState('')
  const [cloning, setCloning] = useState(false)
  useEffect(() => {
    const reading = readRepos().catch(e => setError(e.message))
    const placing = !initial && options.fresh ? api.blankPlace().then(found => setPlace(found.path), e => setError(e.message)) : undefined
    void Promise.all([reading, placing]).finally(() => setSearched(true))
  }, [])
  // Any folder: read first, so a system already in it shows on the row. Reading adds no project; the way does, once it completes.
  const open = async (path: string) => {
    const { scan: _scan, ...found } = await api.folder(path)
    setPlace(undefined)
    setRepo(found)
  }
  const choose = async () => {
    setError('')
    try { const picked = await api.chooseFolder(); if (picked.path) await open(picked.path) } catch (e) { setError((e as Error).message) }
  }
  const pick = (next: FoundRepo) => { setError(''); setPlace(undefined); setRepo(next) }
  // The repo the way goes into: the one picked, or the new folder, made now
  const target = async () => repo ?? (place ? await api.createFolder(place) : undefined)
  const cloned = (path: string) => { setCloning(false); setError(''); void open(path).catch(e => setError((e as Error).message)) }
  return { repo, place, target, setRepo, choose, pick, error, setError, searched, cloning, setCloning, cloned, list: knownRepos }
}
export type RepoChoice = ReturnType<typeof useRepoChoice>

/** The folder row: the repo, its path and what it holds; Change opens this Mac's repos, Choose a folder… and Clone from GitHub… */
/** `plain`: the folder only, never "Git" or a branch (D056: Start blank and references never say repo or Git) */
/** `app`: nothing picked reads as D068's "Choose your app’s folder" (Connect to an app) */
export function SourceRow({ choice, plain, app, release }: { choice: RepoChoice; plain?: boolean; app?: boolean
  /** The Library release the repo already holds (sc-library-duplicate-update: "~/Projects/ui · Git · main · Primer 11.0.0") */ release?: string }) {
  const { repo, place } = choice
  const folder = lastPart
  const [menu, setMenu] = useState(false)
  const close = () => setMenu(false)
  const mac = (choice.list() ?? []).slice(0, 6)
  // The app picked in Connect to an app reads as an app (sc-connect-app: app-window); every other repo row is a folder
  return <div className="repo" style={{ position: 'relative' }}><span className="oi">{app && repo ? <Tile icon="app-window" color={tileColor.repo} /> : <RepoTile />}</span>
    <div><b>{repo ? repo.name : place ? folder(place) : app ? 'Choose your app’s folder' : 'No repo yet'}</b><small>{!repo && place ? 'New folder · ' + home(place) : repo ? home(repo.path) + (release ? ' · Git · ' + repo.branch + ' · ' + release : repo.held ? ' · Has a system · version ' + repo.held : plain ? '' : ' · Git · ' + repo.branch) : app ? '' : 'Any folder with a Git repo'}</small></div>
    <button className={cx('d-btn on-window', menu && 'is-press')} aria-expanded={menu} onClick={() => setMenu(!menu)}>{repo || place ? 'Change' : 'Choose'}</button>
    {menu && <Popover className="d-menu srcm" style={{ width: 288 }} close={close}>
      {!!mac.length && <><div className="hd">On {here}</div>
        {mac.map(item => <button key={item.id} className={cx('it', item.id === repo?.id && 'on')} title={home(item.path)} onClick={() => { close(); choice.pick(item) }}>
          <Icon name="folder" /><span>{item.name}</span><span className="sp" style={{ flex: 1 }} /><small>{home(item.path)}</small></button>)}
        <div className="sep" /></>}
      <button className="it" onClick={() => { close(); void choice.choose() }}><Icon name="folder-open" /><span>Choose a folder…</span></button>
      <button className="it" onClick={() => { close(); choice.setCloning(true) }}><Brand name="github" size={16} /><span>Clone from GitHub…</span></button>
    </Popover>}
  </div>
}

/** Clone from GitHub (clone-github): search your repos; one already on this Mac offers "Open instead"; Clone to a folder of its own. */
// Your GitHub repos, kept for the page's session: the dialog opens on them at once and checks again behind them. They come
// in one owner at a time, yours first, each owner's list on its own request (13 Dec: the dialog waited on all of them).
type GhRepo = { slug: string; private: boolean; local?: string }
type Found = { state: 'ready'; login: string; owners: string[]; lists: Record<string, GhRepo[] | undefined> } | { state: 'signed-out' | 'no-gh' | 'off' }
let kept: Found | undefined
export function CloneDialog({ close, onDone }: { close: () => void; onDone: (path: string) => void }) {
  const [found, setFoundState] = useState<Found | undefined>(kept)
  const [query, setQuery] = useState('')
  const [slug, setSlug] = useState('')
  const [place, setPlace] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const live = useRef(true)
  useEffect(() => () => { live.current = false }, [])
  const setFound = (next: Found) => { kept = next; if (live.current) setFoundState(next) }
  const load = () => {
    setError('')
    void api.githubOwners().then(who => {
      if (who.state !== 'ready') return setFound(who)
      const before = kept?.state === 'ready' && kept.login === who.login ? kept.lists : {}
      let lists: Record<string, GhRepo[] | undefined> = Object.fromEntries(who.owners.map(owner => [owner, before[owner]]))
      setFound({ ...who, lists })
      who.owners.forEach((owner, i) => void api.githubOwnerRepos(owner, i === 0).catch(() => [] as GhRepo[]).then(list => {
        lists = { ...lists, [owner]: list }; setFound({ ...who, lists })
      }))
    }, e => setError((e as Error).message))
  }
  useEffect(load, [])
  const owners = found?.state === 'ready' ? found.owners : []
  const repos = found?.state === 'ready' ? owners.flatMap(owner => found.lists[owner] ?? []) : []
  // Owners whose list hasn't come in yet keep their place as Loading rows (sc-states-2: rows fill in, no words of their own)
  const waiting = found?.state === 'ready' ? owners.filter(owner => !found.lists[owner]) : []
  const held = useSkeleton(!found || waiting.length > 0)
  const pick = (next: string) => { setSlug(next); setError(''); void api.clonePlace(next).then(p => setPlace(p.path), e => setError((e as Error).message)) }
  // The first repo that isn't on this Mac yet starts picked
  useEffect(() => { if (!slug) { const first = repos.find(item => !item.local); if (first) pick(first.slug) } }, [repos.length])
  const change = async () => {
    setError('')
    try { const picked = await api.chooseFolder(); if (picked.path && slug) setPlace((await api.clonePlace(slug, picked.path)).path) } catch (e) { setError((e as Error).message) }
  }
  const clone = () => {
    if (!slug || !place) return
    setBusy(true); setError('')
    void api.clone(slug, place).then(repo => onDone(repo.path), e => { setError((e as Error).message); setBusy(false) })
  }
  const q = query.trim().toLowerCase()
  // A pasted github.com link (or owner/name) shows that repo as the one row, yours or not (build questions, 13 Dec 11:55)
  const link = /github\.com\/[\w.-]+\/[\w.-]+|^[\w.-]+\/[\w.-]+$/i.test(query.trim())
  const [linked, setLinked] = useState<{ q: string; repo?: typeof repos[number] & { canPush?: boolean } }>()
  useEffect(() => {
    if (!link) return
    const asked = query.trim()
    const timer = setTimeout(() => void api.githubRepo(asked).then(found => setLinked({ q: asked, repo: found.repo ?? undefined }), () => setLinked({ q: asked })), 300)
    return () => clearTimeout(timer)
  }, [query])
  const pasted = link && linked?.q === query.trim() ? linked.repo : undefined
  const shown = link ? (pasted ? [pasted] : []) : repos.filter(item => !q || item.slug.toLowerCase().includes(q))
  // The pasted repo is picked once it shows
  useEffect(() => { if (pasted && !pasted.local && slug !== pasted.slug) pick(pasted.slug) }, [pasted?.slug])
  // No match, no selection: Clone is off until a row shows (walkthrough B1 + B3, 13 Dec)
  const selected = shown.find(item => item.slug === slug)
  const name = lastPart
  const owner = (slug: string) => slug.split('/')[0]
  // Without a GitHub sign-in it asks for that first, as Publish does
  if (found && found.state !== 'ready') return <Dialog title="Clone from GitHub" lede={'Declar copies one of your repos to ' + here + '.'} icon="github-logo" close={close}>
    <div className="repo"><span className="oi"><Brand name="github" size={18} /></span>
      <div><b>{found.state === 'no-gh' ? 'GitHub’s gh isn’t on this computer' : 'GitHub isn’t connected'}</b><small>{found.state === 'no-gh' ? 'Declar clones with gh and your own sign-in' : found.state === 'off' ? 'Connect it in Settings › Profile' : 'Declar clones with your own sign-in'}</small></div>
      {found.state === 'signed-out' && <button className="d-btn on-window" onClick={() => void api.signIn('github').then(sent => setError(sent.opened ? 'Sign in with gh in ' + terminal + ', then Try again.' : 'Run ' + sent.command + ' in ' + terminal + ', then Try again.'), e => setError((e as Error).message))}>Sign in</button>}</div>
    {error && <p className="d-err">{error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button><button className="d-btn primary" onClick={load}>Try again</button></div>
  </Dialog>
  const loading = !found || (!link && waiting.length > 0)
  return <Dialog title="Clone from GitHub" lede={'Declar copies one of your repos to ' + here + '.'} icon="github-logo" close={close}>
    <label className="d-find" style={{ flex: 'none' }}><Icon name="magnifying-glass" size={14} /><input value={query} placeholder="Search your repos" aria-label="Search your repos" onChange={event => setQuery(event.target.value)} /></label>
    {/* The list is the dialog's growing part: it scrolls between the search and Clone to (the dialog height rule, 13 Dec) */}
    <div className="dbody dlist" aria-busy={loading || undefined} aria-label={loading ? "Reading your repos" : undefined}><div className="np" role="radiogroup">{shown.map((item, i) => <Fragment key={item.slug}>
      {/* Grouped by owner, yours first, the owner's name above its rows (build question 2, 13 Dec; GitHub Desktop's list) */}
      {owner(item.slug) !== owner(shown[i - 1]?.slug ?? '') && <div className="dlab">{owner(item.slug)}</div>}
      <button role="radio" aria-checked={slug === item.slug} className={cx('np-o', slug === item.slug && 'on')}
      onClick={() => item.local ? onDone(item.local) : pick(item.slug)}>
      <span className="oi"><Brand name="github" size={18} /></span><div><b>{item.slug}</b><small>{item.local ? 'Already on ' + here + ' · ' + home(item.local) : ('canPush' in item && item.canPush === false ? 'You can’t publish here' : item.private ? 'Private' : 'Public')}</small></div>
      {item.local && <span className="rec">Open instead</span>}<span className="rd" /></button></Fragment>)}
      {!shown.length && !loading && <p className="dupnote">{link && linked?.q !== query.trim() ? 'Looking it up…' : repos.length || link ? 'No repo matches' : 'Your GitHub account has no repos yet.'}</p>}</div>
      {/* Reading your repos (D081): repo-shaped rows after 200 ms, kept at least 400 ms; the dialog is full size from the start */}
      {held && <div className="skel repos" aria-hidden="true">{[0, 1, 2].map(i => <div key={i}><i className="sk t" /><span className="l"><i className="sk" /><i className="sk" /></span></div>)}</div>}</div>
    <div className="dlab">Clone to</div>
    <div className="repo"><span className="oi"><RepoTile /></span>
      <div><b>{selected && place ? name(place) : 'Pick a repo'}</b><small>{selected && place ? home(place) : ' '}</small></div>
      <button className="d-btn on-window" disabled={!selected} onClick={() => void change()}>Change</button></div>
    {error && <p className="d-err">{error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" disabled={!selected || !place || busy} aria-busy={busy || undefined} onClick={clone}>{busy && <span className="spn" />}Clone</button></div>
  </Dialog>
}
