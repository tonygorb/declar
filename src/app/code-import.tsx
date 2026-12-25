// Import from code starts here (sc-code-import, tools/screens.py code_import): the repo, one sentence of what Declar found in
// it, the note about what happens next. Import then opens the import's own conversation (adopt.tsx), which ends at the proposal
// with both questions answered (sc-adopt-proposal-ready).
import { plural } from './model.ts'
import { here } from '../../shared/platform.ts'
import { useEffect, useState } from 'react'
import type { Repo } from '../../shared/workspace.ts'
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
  return <Dialog title="Import from code" lede={'Read on ' + here + '. Nothing is uploaded.'} icon="file-code" close={close}>
    <SourceRow choice={choice} />
    {/* No source-file row here (sc-code-import, sc-new-project-existing): the files Declar read show in the import's result */}
    {/* D097: a JavaScript package that couldn't be read is one red line; anything else in the folder still comes in */}
    {scan?.js?.state === 'failed' && <p className="isum jerr"><Icon name="x-circle" size={14} /><span>Couldn’t read {scan.js.name}: {scan.js.reason}.</span></p>}
    {/* Only a Mac can read it (sc-code-import-js-mac-only): the same sentence with a stylesheet beside it, and Import stays on */}
    {scan?.js?.state === 'mac' && <Banner icon="warning" text={'Declar can read ' + scan.js.name + ' only on a Mac.'} action="Choose another way" onAction={close} />}
    {/* No summary line and no helper note (build questions 23:35, 23:50): only what needs you. The next step lists everything */}
    {scan?.js?.state === 'missing' ? <p className="isum">{scan.js.name} isn’t installed yet.</p>
      : scan && !scan.file && !scan.js && <Banner icon="warning" text={scan.tailwind ? 'Declar can’t read this app’s colors yet: ' + scan.tailwind + '.' : 'Declar found no colors, sizes or fonts to bring in from this repo.'} action="Choose another way" onAction={close} />}
    {/* Only a part of the look is in the stylesheets (sc-code-import-partial): Import stays on, and the person knows what it leaves out */}
    {!!scan?.unset && <Banner icon="warning" text={'This app’s stylesheets set only ' + plural(scan.tokens, 'token') + '. Its styles also read ' + plural(scan.unset.length, 'variable') + ' that are set somewhere else, such as ' + scan.unset.slice(0, 2).join(' and ') + '.'} action="Choose another way" onAction={close} />}
    {/* Nothing new (sc-code-import-uptodate): the dialog's red line, as D097's */}
    {error && (/already has every token/.test(error) ? <p className="isum jerr"><Icon name="x-circle" size={14} /><span>{error}</span></p> : <p className="d-err">{error}</p>)}
    <div className="acts"><button className="d-btn quiet" onClick={close}>Cancel</button>
      {scan?.js?.state === 'failed' && !scan.file ? <button className="d-btn primary" onClick={() => setTries(n => n + 1)}>Try again</button>
        : <button className="d-btn primary" disabled={!repo || !(scan?.file || scan?.js?.state === 'missing') || busy} onClick={go}>Import</button>}</div>
  </Dialog>
}
