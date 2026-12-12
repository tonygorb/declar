// Import from code starts here (sc-code-import, tools/screens.py code_import): the repo, one sentence of what Declar found in
// it, the note about what happens next. Import then opens the import's own conversation (adopt.tsx), which ends at the proposal
// with both questions answered (sc-adopt-proposal-ready).
import { useEffect, useState } from 'react'
import type { Repo } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { Icon, RepoTile } from './icons.tsx'
import { Dialog } from './shell.tsx'
import { Banner } from './states.tsx'

const home = (path: string) => path.replace(/^\/(Users|home)\/[^/]+/, '~')

export function CodeImportDialog({ initial, close, onImport }: { initial?: Repo; close: () => void; onImport: (repo: Repo) => Promise<void> }) {
  const [repo, setRepo] = useState<Repo | undefined>(initial)
  const [scan, setScan] = useState<Awaited<ReturnType<typeof api.scan>>>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // With no repo given, the one opened last
  useEffect(() => { if (!initial) void api.repos().then(list => setRepo(list[0]), e => setError((e as Error).message)) }, [initial])
  // A repo found on disk is opened before it is read
  useEffect(() => { setScan(undefined); if (repo) void api.open(repo.path).then(opened => api.scan(opened.repo.id)).then(setScan, e => setError((e as Error).message)) }, [repo])
  const change = async () => {
    setError('')
    try {
      const picked = await api.chooseFolder()
      if (picked.path) setRepo((await api.open(picked.path)).repo)
    } catch (e) { setError((e as Error).message) }
  }
  const go = () => { if (!repo) return; setBusy(true); setError(''); void onImport(repo).catch(e => { setError((e as Error).message); setBusy(false) }) }
  return <Dialog title="Import from code" lede="Read on this Mac. Nothing is uploaded." icon="file-code" close={close}>
    <div className="repo"><span className="oi"><RepoTile /></span>
      <div><b>{repo?.name ?? 'Looking for repos…'}</b><small>{repo ? home(repo.path) + ' · Git · ' + repo.branch : 'Any folder with a Git repo'}</small></div>
      <button className="d-btn on-window" onClick={() => void change()}>{repo ? 'Change' : 'Choose'}</button></div>
    {scan && (scan.summary ? <p className="isum">{scan.summary}</p>
      : <Banner icon="warning" text="Declar found no colors, sizes or fonts to bring in from this repo." action="Choose another way" onAction={close} />)}
    <div className="pnote"><Icon name="arrow-right" size={14} /><span>Next, Declar asks before it runs the app to capture its screens. Nothing is saved until you apply.</span></div>
    {error && <p className="d-err">{error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" disabled={!repo || !scan?.file || busy} onClick={go}>Import</button></div>
  </Dialog>
}
