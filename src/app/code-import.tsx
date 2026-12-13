// Import from code starts here (sc-code-import, tools/screens.py code_import): the repo, one sentence of what Declar found in
// it, the note about what happens next. Import then opens the import's own conversation (adopt.tsx), which ends at the proposal
// with both questions answered (sc-adopt-proposal-ready).
import { useEffect, useState } from 'react'
import { versionOf, type Repo } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { Icon } from './icons.tsx'
import { CloneDialog, SourceRow, useRepoChoice } from './source.tsx'
import { Dialog } from './shell.tsx'
import { Banner } from './states.tsx'


export function CodeImportDialog({ initial, close, onImport }: { initial?: Repo; close: () => void; onImport: (repo: Repo) => Promise<void> }) {
  // The folder row and its Change menu (new-project-source); with no repo given, the one used last
  const choice = useRepoChoice(initial)
  const { repo, error, setError } = choice
  const [scan, setScan] = useState<Awaited<ReturnType<typeof api.scan>>>()
  const [busy, setBusy] = useState(false)
  // A repo found on disk is opened before it is read; a system already in it shows on the row (sc-new-project-existing)
  useEffect(() => {
    setScan(undefined)
    if (repo) void api.open(repo.path).then(opened => {
      const held = opened.initialized ? versionOf(opened.proposals) : undefined
      if (held !== repo.held) choice.setRepo(current => current && current.id === repo.id ? { ...current, held } : current)
      return api.scan(opened.repo.id)
    }).then(setScan, e => setError((e as Error).message))
  }, [repo?.id])
  const go = () => { if (!repo) return; setBusy(true); setError(''); void onImport(repo).catch(e => { setError((e as Error).message); setBusy(false) }) }
  if (!choice.searched) return null
  if (choice.cloning) return <CloneDialog close={() => choice.setCloning(false)} onDone={choice.cloned} />
  return <Dialog title="Import from code" lede="Read on this Mac. Nothing is uploaded." icon="file-code" close={close}>
    <SourceRow choice={choice} />
    {scan && (scan.summary ? <p className="isum">{scan.summary}</p>
      : <Banner icon="warning" text="Declar found no colors, sizes or fonts to bring in from this repo." action="Choose another way" onAction={close} />)}
    <div className="pnote"><Icon name="arrow-right" size={14} /><span>{repo?.held ? 'This repo has a system. Declar drafts the import as a change to version ' + repo.held + '; nothing is overwritten.'
      : 'Next, Declar asks before it runs the app to capture its screens. Nothing is saved until you apply.'}</span></div>
    {error && <p className="d-err">{error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button>
      <button className="d-btn primary" disabled={!repo || !scan?.file || busy} onClick={go}>Import</button></div>
  </Dialog>
}
