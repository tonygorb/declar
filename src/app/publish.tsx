// Publish (build step 5), from the design pub_dialog() and tools/loop.py publish_focus(), publish_behind(),
// publish-update and publish-blocked, and tools/phones.py (a bottom sheet under 600): where it goes, the title you can edit, the
// files (each opens its diff), one action. The page shows the state; what happened is said in the conversation (D042).
import { useEffect, useState } from 'react'
import type { PublishFile, PublishPreview } from '../../server/publish.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { Brand, Icon } from './icons.tsx'
import { plural } from './model.ts'
import { cx, Dialog } from './shell.tsx'
import { Banner } from './states.tsx'
import { changesApi } from './changes.tsx'
import './changes.css'

function FileRow({ file }: { file: PublishFile }) {
  const [open, setOpen] = useState(false)
  const icon = file.path.endsWith('.json') ? 'file-text' : /\.(css|scss|less)$/.test(file.path) ? 'file-css' : 'file-code'
  return <div className="pfw"><button className="pf" aria-expanded={open} onClick={() => setOpen(!open)}><span className="pi"><Icon name={icon} size={14} /></span><b>{file.path}</b><small title={file.what}>{file.what}</small>
    <span className="cv"><Icon name={open ? 'caret-up' : 'caret-down'} size={12} /></span></button>
    {open && <div className="pfx"><div className="dblk">{file.diff.slice(0, 400).map((line, i) =>
      <div key={i} className={cx('dl', line.mark === '+' && 'add', line.mark === '-' && 'del')}><span className="no">{line.a ?? ''}</span><span className="no">{line.b ?? ''}</span><span className="mk">{line.mark === '-' ? '−' : line.mark.trim()}</span><code>{line.text}</code></div>)}
      {file.diff.length > 400 && <div className="dl"><span className="no" /><span className="no" /><span className="mk" /><code className="dim">{plural(file.diff.length - 400, 'more line')}</code></div>}</div></div>}</div>
}

export function PublishDialog({ workspace, thread, close, done, onRedraft }: { workspace: Workspace; thread?: string; close: () => void; done: (result: { thread?: string }) => void; onRedraft: (text: string) => void }) {
  const repo = workspace.repo.id
  const [preview, setPreview] = useState<PublishPreview>()
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [fresh, setFresh] = useState(false)  // "Open a new one" instead of updating the open pull request
  const load = () => changesApi.preview(repo).then(next => { setPreview(next); setTitle(t => t || next.title) }, e => setError((e as Error).message))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load() }, [repo])
  const update = !!preview?.open && !fresh
  // Update #N shows what differs from that pull request's branch; a new one, what differs from main
  const files = !preview ? [] : update ? preview.openFiles ?? preview.files : preview.files
  const go = async () => {
    if (!preview) return
    setBusy(true); setError('')
    try { const result = await changesApi.publish(repo, { title, digest: preview.digest, mode: update ? 'update' : 'new', update: preview.behind > 0, ...(thread ? { thread } : {}) }); done({ thread: result.thread }) }
    catch (e) { setError((e as Error).message); void load() } finally { setBusy(false) }
  }
  const b = preview?.blocked
  // What went wrong, drawn as the design's States do: one banner with its one action (sc-states-3 Offline, sc-states-4 Changed while open and Half done)
  const kind = /^Something changed since you opened this/.test(error) ? 'changed' : /is on GitHub, but the pull request wasn’t created/.test(error) ? 'half' : /^Couldn’t reach GitHub/.test(error) ? 'offline' : ''
  const banner = kind === 'changed' ? <Banner icon="arrows-clockwise" text="Something changed since you opened this. The files below are updated." action="Review" onAction={() => setError('')} />
    : kind === 'half' ? <Banner icon="x-circle" text="The branch is on GitHub, but the pull request wasn’t created." action="Create the pull request" onAction={() => void go()} busy={busy} />
    : kind === 'offline' ? <Banner icon="x-circle" text="Couldn’t reach GitHub. Your change is saved here." action="Try again" busy={busy} onAction={() => { setError(''); void (preview ? go() : load()) }} /> : null
  let lead, note, action
  if (!preview) lead = <div className="repo"><span className="oi"><Brand name="github" size={18} /></span><div><b>{workspace.remote || workspace.repo.name}</b><small>{kind ? 'Reading the repo…' : error || 'Reading the repo…'}</small></div></div>
  else if (b) {
    const gh = b.reason === 'no-gh' || b.reason === 'signed-out'
    lead = <div className="repo"><span className="oi"><Brand name="github" size={18} /></span><div><b>{gh ? 'GitHub isn’t connected' : b.reason === 'no-remote' ? 'No GitHub remote' : b.reason === 'diverged' ? 'Not on the latest main' : 'GitHub can’t find the repo'}</b><small>{b.text}</small></div></div>
    action = b.reason === 'signed-out' ? <button className="d-btn primary" onClick={() => void api.signIn('github').then(() => setError('Sign in with gh in Terminal, then open Publish again.'))}><Brand name="github" size={14} />Connect GitHub</button>
      : b.reason === 'no-gh' ? <a className="d-btn primary" href="https://cli.github.com" target="_blank" rel="noreferrer"><Icon name="arrow-square-out" size={14} />Get GitHub’s gh</a> : null
  } else if (update) {
    lead = <div className="repo"><span className="oi"><Icon name="git-pull-request" size={18} /></span><div><b>#{preview.open!.number} {preview.open!.title}</b><small>Open · {preview.slug} · into {preview.base}</small></div></div>
    note = <div className="pnote">{files.length ? 'This updates the open pull request. It gains ' + plural(files.length, 'changed file') + '.' : 'The open pull request already has everything applied here.'}</div>
    action = <button className="d-btn primary" disabled={busy || !files.length} onClick={() => void go()}>{busy ? 'Updating…' : 'Update #' + preview.open!.number}</button>
  } else {
    const behind = preview.behind > 0
    lead = <div className="repo"><span className="oi"><Brand name="github" size={18} /></span><div><b>{preview.slug}</b><small>Draft pull request into {preview.base}{behind ? '' : ' · up to date'}</small></div>
      {behind && <span className="rs"><Icon name="arrows-clockwise" size={14} />{plural(preview.behind, 'commit')} behind</span>}</div>
    if (behind && preview.conflict.length) note = <Banner icon="x-circle" text={preview.base + ' changed ' + preview.conflict.join(' and ') + ' on the same lines. Nothing was merged.'} action="Ask Declar to redraft" onAction={() => { close(); onRedraft('Redraft “' + preview.title + '” on the latest ' + preview.base + '.') }} />
    else if (behind) note = <div className="pnote">{preview.base + ' moved since you updated. ' + (preview.behind === 1 ? 'The new commit ' : 'The new commits ') + (preview.touching.length ? 'edit' + (preview.behind === 1 ? 's ' : ' ') + preview.touching.join(' and ') + ' elsewhere' : (preview.behind === 1 ? 'doesn’t' : 'don’t') + ' touch ' + files.map(f => f.path).join(' or ')) + ', so Publish brings ' + (preview.behind === 1 ? 'it' : 'them') + ' in first.'}</div>
    action = <button className="d-btn primary" disabled={busy || !files.length || !title.trim() || preview.conflict.length > 0} onClick={() => void go()}>
      <Icon name={behind ? 'arrows-clockwise' : 'git-pull-request'} size={14} />{busy ? 'Publishing…' : behind ? 'Update and publish' : 'Create draft PR'}</button>
  }
  return <Dialog title="Publish to GitHub" icon="git-pull-request" close={close} width={520}>
    {lead}{note}{banner}
    {preview && !update && files.length > 0 && <label className="pttl"><small>Title</small><input value={title} onChange={e => setTitle(e.target.value)} maxLength={200} aria-label="Pull request title" /></label>}
    {preview && (files.length > 0
      ? <><div className="dlab">{update ? 'What changes' : plural(files.length, 'file')}</div><div className="pfl">{files.map(file => <FileRow key={file.path} file={file} />)}</div></>
      : !b && !update && <div className="pnote">There’s nothing to publish: apply a change first.</div>)}
    {error && !kind && <p className="d-err">{error}</p>}
    <div className="acts">{update && <button className="d-btn quiet" style={{ marginRight: 'auto' }} onClick={() => setFresh(true)}>Open a new one</button>}
      <button className="d-btn quiet" onClick={close}>Cancel</button>{action}</div>
  </Dialog>
}
