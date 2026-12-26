// Publish (build step 5), from the design pub_dialog() and tools/loop.py publish_focus(), publish_behind(),
// publish-update and publish-blocked, and tools/phones.py (a bottom sheet under 600): where it goes, the title you can edit, the
// files (each opens its diff), one action. The page shows the state; what happened is said in the conversation (D042).
import { DiffCode } from './code-block.tsx'
import { useEffect, useState } from 'react'
import type { PublishFile, PublishPreview } from '../../server/publish.ts'
import type { GithubSetup } from '../../server/gh.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { Brand, Icon } from './icons.tsx'
import { plural, version } from './model.ts'
import { codeLine, cx, Dialog, Popover } from './shell.tsx'
import { Banner } from './states.tsx'
import { changesApi } from './changes.tsx'
import './changes.css'

function FileRow({ file }: { file: PublishFile }) {
  const [open, setOpen] = useState(false)
  const icon = file.path.endsWith('.json') ? 'file-text' : /\.(css|scss|less)$/.test(file.path) ? 'file-css' : 'file-code'
  return <div className="pfw"><button className="pf" aria-expanded={open} onClick={() => setOpen(!open)}><span className="pi"><Icon name={icon} size={14} /></span><b>{file.path}</b><small title={file.what}>{file.what}</small>
    <span className="cv"><Icon name={open ? 'caret-up' : 'caret-down'} size={12} /></span></button>
    {open && <div className="pfx"><div className="dblk">{file.diff.slice(0, 400).map((line, i) =>
      <div key={i} className={cx('dl', line.mark === '+' && 'add', line.mark === '-' && 'del')}><span className="no">{line.a ?? ''}</span><span className="no">{line.b ?? ''}</span><span className="mk">{line.mark.trim()}</span><DiffCode text={line.text} path={file.path} /></div>)}
      {file.diff.length > 400 && <div className="dl"><span className="no" /><span className="no" /><span className="mk" /><code className="dim">{plural(file.diff.length - 400, 'more line')}</code></div>}</div></div>}</div>
}

/** A colors change's class edits as one row (sc-std-publish): "13 files  80 classes read the roles", every file's diff inside */
function ClassesRow({ files }: { files: PublishFile[] }) {
  const [open, setOpen] = useState(false)
  const total = files.reduce((n, file) => n + (file.classes ?? 0), 0)
  return <div className="pfw"><button className="pf" aria-expanded={open} onClick={() => setOpen(!open)}><span className="pi"><Icon name="file-code" size={14} /></span><b>{plural(files.length, 'file')}</b><small>{plural(total, 'class', 'classes')} read the roles</small>
    <span className="cv"><Icon name={open ? 'caret-up' : 'caret-down'} size={12} /></span></button>
    {open && <div className="pfx">{files.map(file => <div className="dblk" key={file.path}><div className="dh"><b>{file.path}</b><span className="sp" /><span className="st"><i className="p">+{file.added}</i> <i className="m">−{file.removed}</i></span></div>
      {file.diff.slice(0, 200).map((line, i) => <div key={i} className={cx('dl', line.mark === '+' && 'add', line.mark === '-' && 'del')}><span className="no">{line.a ?? ''}</span><span className="no">{line.b ?? ''}</span><span className="mk">{line.mark.trim()}</span><DiffCode text={line.text} path={file.path} /></div>)}</div>)}</div>}</div>
}
/** The files as rows; two or more files of a colors change's class edits are one row */
const FileRows = ({ files }: { files: PublishFile[] }) => {
  const edited = files.filter(file => file.classes !== undefined)
  if (edited.length < 2) return <>{files.map(file => <FileRow key={file.path} file={file} />)}</>
  return <>{files.filter(file => file.classes === undefined).map(file => <FileRow key={file.path} file={file} />)}<ClassesRow files={edited} /></>
}

/** The pull request's description, as a row like a file's (sc-publish-update): "Description  + Font sizes: left for later…" */
function NotesRow({ notes }: { notes: string[] }) {
  const [open, setOpen] = useState(false)
  return <div className="pfw"><button className="pf" aria-expanded={open} onClick={() => setOpen(!open)}><span className="pi"><Icon name="note-pencil" size={14} /></span><b>Description</b><small title={notes.join('\n')}>{notes.map(line => '+ ' + line).join(' ')}</small>
    <span className="cv"><Icon name={open ? 'caret-up' : 'caret-down'} size={12} /></span></button>
    {open && <div className="pfx"><div className="dblk">{notes.map(line => <div key={line} className="dl add"><span className="no" /><span className="no" /><span className="mk">+</span><code>{'- ' + line}</code></div>)}</div></div>}</div>
}

export function PublishDialog({ workspace, thread, close, done, onRedraft }: { workspace: Workspace; thread?: string; close: () => void; done: (result: { thread?: string }) => void; onRedraft: (text: string) => void }) {
  const repo = workspace.repo.id
  const [preview, setPreview] = useState<PublishPreview>()
  const [title, setTitle] = useState('')
  // D134: a branch's own commits go along unless the person leaves them out
  const [leave, setLeave] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [fresh, setFresh] = useState(false)  // "Open a new one" instead of updating the open pull request
  const load = () => changesApi.preview(repo).then(next => { setPreview(next); setTitle(t => t || next.title) }, e => setError((e as Error).message))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load() }, [repo])
  // D115: Install gh, then the sign-in, followed here until gh is signed in; then Publish reads the repo again (sc-publish-connected)
  const [setup, setSetup] = useState<GithubSetup>()
  const waiting = setup?.step === 'installing' || setup?.step === 'signing-in'
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => void api.githubSetup().then(next => {
      if (next.step === 'done') { setSetup(undefined); void load() }
      else if (next.step === 'failed') { setSetup(undefined); setError(next.error ?? 'GitHub isn’t connected yet.') }
      else setSetup(next)
    }, () => undefined), 1000)
    return () => clearInterval(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting])
  const startSetup = (action: 'install' | 'connect') => { setError(''); void api.githubSetup(action).then(setSetup, e => setError((e as Error).message)) }
  const update = !!preview?.open && !fresh
  // Update #N shows what differs from that pull request's branch; a new one, what differs from main
  const files = !preview ? [] : update ? preview.openFiles ?? preview.files : preview.files
  const go = async () => {
    if (!preview) return
    setBusy(true); setError('')
    try { const result = await changesApi.publish(repo, { title, digest: preview.digest, mode: update ? 'update' : 'new', update: preview.behind > 0, ...(thread ? { thread } : {}), ...(leave && preview.from ? { leaveOut: true } : {}) }); done({ thread: result.thread }) }
    catch (e) { setError((e as Error).message); void load() } finally { setBusy(false) }
  }
  // D073 (frame publish-new-repo): a system's own folder that isn't on GitHub yet
  if (preview?.newRepo) return <NewRepo workspace={workspace} preview={preview} thread={thread} close={close} done={done} reload={() => void load()} />
  const b = preview?.blocked
  // What went wrong, drawn as the design's States do: one banner with its one action (sc-states-3 Offline, sc-states-4 Changed while open and Half done)
  const kind = /^Something changed since you opened this/.test(error) ? 'changed' : /is on GitHub, but the pull request wasn’t created/.test(error) ? 'half' : /^Couldn’t reach GitHub/.test(error) ? 'offline' : ''
  const banner = kind === 'changed' ? <Banner icon="arrows-clockwise" text="Something changed since you opened this. The files below are updated." action="Review" onAction={() => setError('')} />
    : kind === 'half' ? <Banner icon="x-circle" text="The branch is on GitHub, but the pull request wasn’t created." action="Create the pull request" onAction={() => void go()} busy={busy} />
    : kind === 'offline' ? <Banner icon="x-circle" text="Couldn’t reach GitHub. Your change is saved here." action="Try again" busy={busy} onAction={() => { setError(''); void (preview ? go() : load()) }} /> : null
  let lead, note, action
  if (!preview) lead = <div className="repo"><span className="oi"><Brand name="github" size={18} /></span><div><b>{workspace.remote || workspace.repo.name}</b><small>{kind || !error ? 'Reading the repo…' : 'Couldn’t read the repo'}</small></div></div>
  else if (b) {
    const gh = b.reason === 'no-gh' || b.reason === 'signed-out'
    // D115: Install gh keeps GitHub's own release in Declar's folder, then the sign-in runs in the browser, with no Terminal
    const signing = setup?.step === 'signing-in' && !!setup.code
    const row = setup?.step === 'installing' ? ['Installing gh', 'GitHub’s own release, kept in Declar’s folder. Then you sign in once.']
      : signing ? ['Finish signing in on GitHub', codeLine(setup!)] : undefined
    lead = <div className="repo"><span className="oi"><Brand name="github" size={18} /></span><div><b>{row ? row[0] : gh ? 'GitHub isn’t connected' : b.reason === 'no-remote' ? 'No GitHub remote' : b.reason === 'diverged' ? 'Not on the latest main' : 'GitHub can’t find the repo'}</b><small>{row ? row[1] : b.text}</small></div>
      {row && <span className="d-dots" style={{ marginLeft: 'auto' }}><i /><i /><i /><i /></span>}</div>
    action = setup?.step === 'installing' ? null
      : signing ? <button className="d-btn on-window" onClick={() => void api.githubSetup('reopen')}><Icon name="arrow-square-out" size={14} />Open GitHub again</button>
      : b.reason === 'signed-out' ? <button className="d-btn primary" disabled={waiting} aria-busy={waiting || undefined} onClick={() => startSetup('connect')}>{waiting ? <span className="spn" /> : <Icon name="github-logo" size={14} />}Connect GitHub</button>
      : b.reason === 'no-gh' ? <button className="d-btn primary" onClick={() => startSetup('install')}><Icon name="download-simple" size={14} />Install gh</button> : null
  } else if (update) {
    lead = <div className="repo"><span className="oi"><Icon name="git-pull-request" size={18} /></span><div><b>#{preview.open!.number} {preview.open!.title}</b><small>Open · {preview.slug} · into {preview.base}</small></div></div>
    // sc-publish-update: lines asked for in the pull request go into its description; the code may not change at all
    const lines = preview.notes?.length ?? 0, gains = lines === 1 ? 'one line' : plural(lines, 'line')
    note = <div className="pnote">{files.length ? 'This updates the open pull request: ' + plural(files.length, 'file') + (files.length === 1 ? ' changes' : ' change') + (lines ? ', and its description gains ' + gains : '') + '.' : lines ? 'This updates the open pull request. Its description gains ' + gains + '; the code doesn’t change.' : 'The open pull request already has everything applied here.'}</div>
    action = <button className="d-btn primary" disabled={busy || (!files.length && !lines)} aria-busy={busy || undefined} onClick={() => void go()}>{busy && <span className="spn" />}{'Update #' + preview.open!.number}</button>
  } else {
    const behind = preview.behind > 0
    lead = <div className="repo"><span className="oi"><Brand name="github" size={18} /></span><div><b>{preview.slug}</b><small>Draft pull request into {preview.base}{behind || preview.ahead ? '' : ' · up to date'}</small></div>
      {behind && <span className="rs"><Icon name="arrows-clockwise" size={14} />{plural(preview.behind, 'commit')} behind</span>}
      {!!preview.ahead && <span className="rs"><Icon name="git-commit" size={14} />{plural(preview.ahead, 'commit')} not on {preview.from ? preview.base : 'GitHub'}</span>}</div>
    if (behind && preview.conflict.length) note = <Banner icon="x-circle" text={preview.base + ' changed ' + preview.conflict.join(' and ') + ' on the same lines. Nothing was merged.'} action="Ask Declar to redraft" onAction={() => { close(); onRedraft('Redraft “' + preview.title + '” on the latest ' + preview.base + '.') }} />
    // D129, sc-publish-branch-commits: a branch with its own commits; the pull request starts from it
    // D134, sc-publish-leave-out: take them along (the default, D129) or leave them out
    else if (preview.ahead && preview.from) { const them = preview.ahead === 1 ? 'it' : 'them'; note = <><div className="pnote">{preview.from + ' has ' + plural(preview.ahead, 'commit') + ' that ' + (preview.ahead === 1 ? 'isn’t' : 'aren’t') + ' on ' + preview.base + '.'}</div>
      <div className="k2os" role="radiogroup" aria-label={'Commits on ' + preview.from}>{([[false, 'Take ' + them + ' along', 'The pull request starts from ' + preview.from + ', with its ' + plural(preview.ahead, 'commit') + '.'], [true, 'Leave ' + them + ' out', 'The pull request starts from ' + preview.base + ' and holds only ' + (files.length === 1 ? 'this file' : 'these ' + plural(files.length, 'file')) + '.']] as const).map(([value, name, text]) =>
        <button key={name} type="button" role="radio" aria-checked={leave === value} disabled={busy} className={cx('k2o', leave === value && 'on')} onClick={() => setLeave(value)}><span className="d-radio" /><span><b>{name}</b><small>{text}</small></span></button>)}</div></> }
    else if (preview.ahead) note = <div className="pnote">{preview.base + ' here has ' + plural(preview.ahead, 'commit') + ' that ' + (preview.ahead === 1 ? 'isn’t' : 'aren’t') + ' on GitHub yet. The pull request takes ' + (preview.ahead === 1 ? 'it' : 'them') + ' along with the change.'}</div>
    else if (behind) note = <div className="pnote">{preview.base + ' moved since you updated. ' + (preview.behind === 1 ? 'The new commit ' : 'The new commits ') + (preview.touching.length ? 'edit' + (preview.behind === 1 ? 's ' : ' ') + preview.touching.join(' and ') + ' elsewhere' : (preview.behind === 1 ? 'doesn’t' : 'don’t') + ' touch ' + files.map(f => f.path).join(' or ')) + ', so Publish brings ' + (preview.behind === 1 ? 'it' : 'them') + ' in first.'}</div>
    action = <button className="d-btn primary" disabled={busy || !files.length || !title.trim() || preview.conflict.length > 0} onClick={() => void go()}>
      {busy ? <span className="spn" /> : <Icon name={behind ? 'arrows-clockwise' : 'git-pull-request'} size={14} />}{behind ? 'Update and publish' : 'Create draft PR'}</button>
  }
  return <Dialog title="Publish to GitHub" icon="git-pull-request" close={close} width={520} lede="Opens a draft pull request: your change, waiting for review. Your main code changes only when you merge it.">
    {lead}{note}{banner}
    {preview && !update && files.length > 0 && <label className="pttl"><small>Title</small><input autoFocus={matchMedia('(pointer: fine)').matches} value={title} onChange={e => setTitle(e.target.value)} maxLength={200} aria-label="Pull request title" /></label>}
    {preview && (files.length > 0 || (update && !!preview.notes?.length)
      ? <><div className="dlab">{update ? 'What changes' : plural(files.length, 'file')}</div><div className="pfl">{update && !!preview.notes?.length && <NotesRow notes={preview.notes} />}<FileRows files={files} /></div></>
      : !b && !update && <div className="pnote">There’s nothing to publish: apply a change first.</div>)}
    {/* Any other failure (journey sims round 1, M3): what happened in words, git's own line under it, and Try again, never Cancel alone */}
    {error && !kind && <Banner icon="x-circle" text={/^(Command failed|fatal:|error:)/.test(error) ? 'Declar couldn’t read this repo’s GitHub state. Nothing was published; your change is saved here.' : error} action="Try again" busy={busy} onAction={() => { setError(''); void (preview ? go() : load()) }} />}
    {error && !kind && /^(Command failed|fatal:|error:)/.test(error) && <p className="d-err">{error.split('\n').filter(Boolean).slice(-1)[0]}</p>}
    <div className="acts">{update && <button className="d-btn quiet" style={{ marginRight: 'auto' }} onClick={() => setFresh(true)}>Open a new one</button>}
      <button className="d-btn quiet" onClick={close}>Cancel</button>{action}</div>
  </Dialog>
}

// Publish to a new GitHub repo (D073, frame publish-new-repo): the repo Declar creates with your gh sign-in, Private or Public, the
// files of version 1, and one action. Pattern: GitHub Desktop's Publish repository and github.com/new.
function NewRepo({ workspace, preview, thread, close, done, reload }: { workspace: Workspace; preview: PublishPreview; thread?: string; close: () => void; done: (result: { thread?: string }) => void; reload: () => void }) {
  const [visibility, setVisibility] = useState<'private' | 'public'>('private')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Change turns the row into an Owner menu (you, then your organizations) and a Name field, in place (design answer, 13 Dec)
  const [owner, setOwner] = useState(preview.newRepo!.owner)
  const [name, setName] = useState(preview.newRepo!.name)
  const [editing, setEditing] = useState(false)
  const [owners, setOwners] = useState<string[]>([preview.newRepo!.owner])
  const [menu, setMenu] = useState(false)
  useEffect(() => { if (editing) void api.githubOwners().then(who => { if (who.state === 'ready') setOwners(who.owners) }, () => undefined) }, [editing])
  const valid = /^[\w.-]+$/.test(name) && !/^\.+$/.test(name)
  const go = async () => {
    setBusy(true); setError('')
    try { const result = await changesApi.publishNew(workspace.repo.id, { owner, name, visibility, digest: preview.digest, ...(thread ? { thread } : {}) }); done({ thread: result.thread }) }
    catch (e) { setError((e as Error).message); reload() } finally { setBusy(false) }
  }
  const choice = (id: 'private' | 'public', icon: string, title: string, line: string) =>
    <button role="radio" aria-checked={visibility === id} className={cx('np-o', visibility === id && 'on')} onClick={() => setVisibility(id)}>
      <span className="oi"><Icon name={icon} size={18} /></span><div><b>{title}</b><small>{line}</small></div><span className="rd" /></button>
  return <Dialog title="Publish to GitHub" icon="git-pull-request" close={close} width={520}
    lede={preview.newRepo!.app ? workspace.repo.name + ' has no GitHub remote yet. Declar creates the repo with your GitHub sign-in, pushes main, then opens the pull request.'
      : workspace.repo.name + ' isn’t on GitHub yet. Declar creates the repo with your GitHub sign-in, then pushes version ' + version(workspace) + '.'}>
    <div className="dlab">New repository</div>
    {editing ? <div className="repo nrepo" style={{ position: 'relative' }}><span className="oi"><Brand name="github" size={18} /></span>
      <button className={cx('d-btn on-window', menu && 'is-press')} aria-label="Owner" aria-expanded={menu} onClick={() => setMenu(!menu)}>{owner}<Icon name="caret-down" size={12} /></button>
      <span className="sl">/</span>
      <label className="d-field"><input value={name} onChange={e => setName(e.target.value.trim())} maxLength={100} aria-label="Repository name" /></label>
      {menu && <Popover className="d-menu" style={{ width: 220 }} close={() => setMenu(false)}>
        {owners.map(item => <button key={item} className={cx('it', item === owner && 'on')} onClick={() => { setOwner(item); setMenu(false) }}><span>{item}</span></button>)}</Popover>}</div>
      : <div className="repo"><span className="oi"><Brand name="github" size={18} /></span><div><b>{owner + '/' + name}</b><small>{'From ' + workspace.repo.path.replace(/^\/(Users|home)\/[^/]+/, '~')}</small></div>
        <button className="d-btn on-window" onClick={() => setEditing(true)}>Change</button></div>}
    {editing && !valid && <p className="d-err">A repo name can use letters, numbers, ., - and _.</p>}
    {/* Nothing applied yet: no choices to make, and the reason in words (sc-publish-nothing) */}
    {!preview.files.length ? <div className="pnote">There’s nothing to publish: apply a change first.</div> : <>
    <div className="np" role="radiogroup" aria-label="Who can see it">
      {choice('private', 'lock-simple', 'Private', 'Only you and people you add')}
      {choice('public', 'globe-simple', 'Public', 'Anyone can see it; only you change it')}</div>
    <div className="dlab">{plural(preview.files.length, 'file')}</div>
    <div className="pfl"><FileRows files={preview.files} /></div>
    {!preview.newRepo!.app && <p className="pnote2">Later changes open pull requests, as usual.</p>}</>}
    {error && <p className="d-err">{error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" disabled={busy || !preview.files.length || !valid} aria-busy={busy || undefined} onClick={() => void go()}>{busy ? <span className="spn" /> : <Icon name="github-logo" size={14} />}Create repo and publish</button></div>
  </Dialog>
}
