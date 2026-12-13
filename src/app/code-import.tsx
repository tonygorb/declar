// Import from code starts here (sc-code-import, tools/screens.py code_import): the repo, one sentence of what Declar found in
// it, the note about what happens next. Import then opens the import's own conversation (adopt.tsx), which ends at the proposal
// with both questions answered (sc-adopt-proposal-ready).
import { useEffect, useState } from 'react'
import type { Repo } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { plural } from './model.ts'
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
  const [more, setMore] = useState(false)
  // Try again on a JavaScript package Declar couldn't read (sc-code-import-js-failed) reads the folder again
  const [tries, setTries] = useState(0)
  // The folder is read, not opened: a system already in it shows on the row (sc-new-project-existing), and Projects stays as it
  // was until Import (build question 4, 13 Dec)
  useEffect(() => {
    setScan(undefined)
    if (repo) void api.folder(repo.path).then(found => {
      if (found.held !== repo.held) choice.setRepo(current => current && current.id === repo.id ? { ...current, held: found.held } : current)
      setScan(found.scan)
    }, e => setError((e as Error).message))
  }, [repo?.id, tries])
  const go = () => { if (!repo) return; setBusy(true); setError(''); void onImport(repo).catch(e => { setError((e as Error).message); setBusy(false) }) }
  if (!choice.searched) return null
  if (choice.cloning) return <CloneDialog close={() => choice.setCloning(false)} onDone={choice.cloned} />
  return <Dialog title="Import from code" lede="Read on this Mac. Nothing is uploaded." icon="file-code" close={close}>
    <SourceRow choice={choice} />
    {scan?.file && scan.summary && scan.kind !== 'js' && <div className="pfiles">
      {/* The source file, then one folded row for every other file read (build questions, 13 Dec 16:57); closed until opened */}
      <div className="f"><Icon name={scan.file.endsWith('.css') ? 'file-css' : 'file-text'} /><span>{scan.file}</span></div>
      {!!scan.files?.length && <>
        <button className="f more" aria-expanded={more} onClick={() => setMore(!more)}><Icon name="caret-right"  style={more ? { transform: 'rotate(90deg)' } : undefined} />
          <span>And {plural(scan.files.length, 'more file')}</span><small>styles Declar read for where tokens are used</small></button>
        {more && scan.files.map(file => <div key={file} className="f sub">{file}</div>)}</>}
    </div>}
    {/* D097: a JavaScript package that couldn't be read is one red line; anything else in the folder still comes in */}
    {scan?.js?.state === 'failed' && <p className="isum jerr"><Icon name="x-circle" size={14} /><span>Couldn’t read {scan.js.name}: {scan.js.reason}.</span></p>}
    {scan && (scan.summary ? <p className="isum">{scan.summary}</p>
      : scan.js?.state === 'failed' ? null : <Banner icon="warning" text="Declar found no colors, sizes or fonts to bring in from this repo." action="Choose another way" onAction={close} />)}
    {!scan?.js && <div className="pnote"><Icon name="arrow-right" size={14} /><span>{repo?.held ? 'This repo has a system. Declar drafts the import as a change to version ' + repo.held + '; nothing is overwritten.'
      : 'Next, Declar asks before it runs the app to capture its screens. Nothing is saved until you apply.'}</span></div>}
    {error && <p className="d-err">{error}</p>}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button>
      {scan?.js?.state === 'failed' && !scan.file ? <button className="d-btn primary" onClick={() => setTries(n => n + 1)}>Try again</button>
        : <button className="d-btn primary" disabled={!repo || !(scan?.file || scan?.js?.state === 'missing') || busy} onClick={go}>Import</button>}</div>
  </Dialog>
}
