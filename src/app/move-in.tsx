// The move-in change page (D077, frame move-in-change; design answers 13 Dec 13:20 and 14:12): "Move my-system into declar", one
// row per matched pair with Keep declar's (the default) or Use my-system's, Set all to at the head, then what is added and
// what is left as it is. A pair Declar's agent found by role carries its reason; each pair's "…" menu has Not a pair. Use on a
// pair whose name the code writes another way needs the agent, and is off until that rename can ship with every edit.
import { DiffCode } from './code-block.tsx'
import { useEffect, useState } from 'react'
import { linesTouched, type Proposal } from '../../shared/system.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { stylesTip } from './open-rows.tsx'
import { revertedBy } from '../../shared/changes.ts'
import { Icon } from './icons.tsx'
import { ago } from './pages.tsx'
import { ActionError, AppliedBar, ChangeBar, PageHead, Popover, UndoReject, cx, useCompact, useRowMenu } from './shell.tsx'
import { href } from './route.ts'
import { diffRows } from './check.tsx'
import { compareOf } from './changes.tsx'
import { Compare, useScreens } from './compare.tsx'

type Origin = Extract<NonNullable<Proposal['origin']>, { kind: 'move-in' }>
const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)
// A Library system can add hundreds: the first dozen by name, then the count
const names = (ids: string[]) => ids.length <= 12 ? ids.join(', ') : ids.slice(0, 12).join(', ') + ' and ' + (ids.length - 12) + ' more'

export function MoveInChange({ workspace, proposal, agentReady, onUndo, onDecide, onChanged, onRevert, onPublish }: {
  workspace: Workspace; proposal: Proposal; agentReady: boolean; onUndo?: () => Promise<void>; onDecide: (decision: 'apply' | 'reject') => Promise<void>; onChanged: (next: Workspace) => void
  /** Applied, Revert, as every change page has it until it's merged (test round 7, Kai: a duplicated Library system had no way back) */ onRevert?: () => Promise<void>; /** On a phone, in the bar */ onPublish?: () => void
}) {
  const [reverting, setReverting] = useState(false)
  const origin = proposal.origin as Origin
  const compact = useCompact()
  // While Declar's agent pairs by use or renames, the page reads the change again every 2 seconds
  const renamingNow = origin.pairs.some(pair => pair.renaming === 'running')
  const working = origin.roles === 'running' || renamingNow
  useEffect(() => {
    if (!working) return
    const timer = setInterval(() => void api.workspace(workspace.repo.id).then(onChanged, () => undefined), 2000)
    return () => clearInterval(timer)
  }, [working, workspace.repo.id, onChanged])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [menu, setMenu] = useState<string>()
  // Right-click or long-press on a pair opens its … menu at the pointer (build questions 16 Dec 21:50)
  const [at, setAt] = useState<{ x: number; y: number }>()
  const rowMenu = useRowMenu<string>((app, point) => { setMenu(app); setAt(point) })
  const [setAll, setSetAll] = useState(false)
  const app = workspace.repo.name, from = origin.from
  const pending = proposal.status === 'pending'
  const pick = async (choice: 'keep' | 'use' | 'unpair', pair?: string) => {
    setBusy(true); setError(''); setMenu(undefined); setSetAll(false)
    try { onChanged(await api.movePick(workspace.repo.id, proposal.id, choice, pair)) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const screens = useScreens({ ...compareOf(workspace, proposal, proposal.status === 'applied'), always: true })
  const allUse = origin.pairs.every(pair => pair.pick === 'use')
  const edited = proposal.changes.filter(change => change.kind === 'code')
  const renamed = origin.pairs.filter(pair => pair.pick === 'use' && pair.app !== pair.incoming)
  const line = (proposal.status === 'pending' ? 'One change' : proposal.status === 'applied' ? 'Applied' : 'Rejected') + ' · ' + plural(origin.pairs.length, 'pair') + (renamed.length ? ' · ' + renamed.length + ' renamed' : '') + ' · ' + origin.added.length + ' added · nothing deleted' + (proposal.status === 'rejected' && proposal.decided ? ' · by you, ' + ago(proposal.decided) : '')
  // Apply with every row on Keep leaves the app looking as it did: said here, before Apply, not found out after (23 Dec)
  const kept = origin.pairs.filter(pair => pair.pick === 'keep').length
  const keeps = !pending || !kept ? '' : origin.pairs.length === 1 ? 'The pair below keeps ' + app + '’s name and value. Pick “Use ' + from + '’s” to switch it.'
    : kept === origin.pairs.length ? 'Every pair below keeps ' + app + '’s name and value. Pick “Use ' + from + '’s” to switch one.' : kept + ' of ' + origin.pairs.length + ' pairs ' + (kept === 1 ? 'keeps ' : 'keep ') + app + '’s name and value.'
  // The added tokens' lines are in the stylesheet's edits too, so the section says which it holds
  const adds = edited.some(change => change.kind === 'code' && change.value?.edits.some(edit => !edit.before || edit.after.split('\n').length > edit.before.split('\n').length))
  const [file, setFile] = useState<string>()
  const lineCount = edited.reduce((sum, change) => sum + (change.kind === 'code' && change.value ? linesTouched(change.value.edits) : 0), 0)
  // The lines a rename changes by number, then how many lines are added: a large system adds hundreds (sc-move-in-change)
  const linesOf = (edits: { line: number; before: string; after: string }[]) => {
    const more = (edit: { before: string; after: string }) => edit.before ? Math.max(0, edit.after.split('\n').length - edit.before.split('\n').length) : linesTouched([edit])
    const n = edits.filter(edit => !more(edit)).map(edit => edit.line), added = edits.reduce((sum, edit) => sum + more(edit), 0)
    return [n.length === 1 ? 'line ' + n[0] : n.length ? 'lines ' + n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : '', !added ? '' : n.length ? added.toLocaleString('en-US') + ' added' : plural(added, 'line') + ' added'].filter(Boolean).join(', ')
  }
  const side = (look: { text: string; swatch?: string }, name: string) => <span className="mvc">{look.swatch && <i className="mv-sw" style={{ background: look.swatch }} />}<b>{name}</b><small>{look.text}</small></span>
  const undo = proposal.status === 'applied' && proposal.published?.state !== 'merged' && onRevert ? () => { setReverting(true); void onRevert().finally(() => setReverting(false)) } : undefined
  const decide = (choice: 'apply' | 'reject') => { setBusy(true); setError(''); void onDecide(choice).catch(e => setError((e as Error).message)).finally(() => setBusy(false)) }
  const decideActs = pending && <><button className="d-btn quiet" disabled={busy} onClick={() => decide('reject')}>Reject</button><button className="d-btn primary" disabled={busy || renamingNow} onClick={() => decide('apply')}>Apply</button></>
    || undo && <button className="d-btn" disabled={reverting} onClick={undo}><Icon name="arrow-counter-clockwise" size={14} />Revert</button>
    || proposal.status === 'rejected' && onUndo && <UndoReject run={onUndo} />
  return <>
    {/* Design answer (D077 undrawn states): the import note is one quiet line under the header's summary */}
    <PageHead title={proposal.title} up={{ text: 'Changes', to: href({ page: 'project', id: workspace.repo.id, area: 'changes' }) }}
      line={<>{line}{origin.imported && <span className="mvimp">Imported {origin.imported} first, in this change.</span>}{keeps && <span className="mvimp">{keeps}</span>}</>}
      acts={decideActs} />
    <div className="body" aria-busy={busy || undefined}>
      <ActionError text={error} />
      {origin.roles === 'running' && <div className="d-status-line" role="status" aria-live="polite"><span className="shine">Pairing by use</span></div>}
      {/* D143, decided overnight 22 Dec: Now and After, from the first pair on, so a row picked shows at once and never moves
          the rows (test round 9, Vera took Primer without seeing it) */}
      {origin.pairs.length > 0 && proposal.status !== 'rejected' && screens && <Compare screens={screens} applied={proposal.status === 'applied'} />}
      {origin.pairs.length > 0 && <>
        <div className="mvh"><span>{app} has</span><span>{from} has</span>
          <span className="sa">Set all to<span style={{ position: 'relative' }}>
            <button className="d-btn on-window" disabled={!pending || busy} aria-expanded={setAll} onClick={() => setSetAll(!setAll)}>{allUse ? 'Use ' + from + '’s' : origin.pairs.every(pair => pair.pick === 'keep') ? 'Keep ' + app + '’s' : 'Mixed'}<Icon name="caret-down" size={12} /></button>
            {setAll && <Popover className="d-menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 4px)', width: 220, zIndex: 5 }} close={() => setSetAll(false)}>
              <button className="it" onClick={() => void pick('keep')}><span>Keep {app}’s</span></button>
              <button className="it" onClick={() => void pick('use')}><span>Use {from}’s</span></button></Popover>}</span></span></div>
        {origin.pairs.map(pair => {
          const blocked = pair.elsewhere.length > 0 && !pair.agentEdits && !agentReady
          const renaming = pair.renaming === 'running', failed = typeof pair.renaming === 'object' ? pair.renaming.failed : undefined
          const why = blocked ? 'Renaming needs an agent to edit the code' : failed?.replace(/`/g, '') || pair.reason
          return <div className={cx('mvr', menu === pair.app && 'is-hover')} key={pair.app} {...(pending ? rowMenu(pair.app) : {})}>
            {side(pair.look.app, pair.app)}
            {side(pair.look.incoming, pair.incoming)}
            <span className="mvs"><span className="two mvseg" role="radiogroup" aria-label={pair.app}>
              <button role="radio" aria-checked={pair.pick === 'keep'} className={cx(pair.pick === 'keep' && 'on')} disabled={!pending || busy} onClick={() => void pick('keep', pair.app)}>Keep {app}’s</button>
              <button role="radio" aria-checked={pair.pick === 'use'} className={cx(pair.pick === 'use' && 'on')} disabled={!pending || busy || blocked || renaming} onClick={() => void pick('use', pair.app)}>Use {from}’s</button></span>
              {pending && <span className="mvmore" style={{ position: 'relative' }}><button className="d-ib" title="More" aria-label="More" aria-expanded={menu === pair.app} onClick={() => { setAt(undefined); setMenu(menu === pair.app ? undefined : pair.app) }}><Icon name="dots-three" /></button>
                {menu === pair.app && <Popover key={at ? at.x + ',' + at.y : 'more'} className="d-menu" style={{ position: 'absolute', right: 0, top: 34, width: 180, zIndex: 5 }} close={() => { setMenu(undefined); setAt(undefined) }} at={at}>
                  <button className="it" onClick={() => void pick('unpair', pair.app)}><Icon name="x-circle" /><span>Not a pair</span></button></Popover>}</span>}</span>
            {/* The row's reason line: why a role pair pairs, or why Use is off, or how the agent's rename went */}
            {renaming ? <span className="mvy d-status-line" role="status" aria-live="polite"><span className="shine">Renaming in the code</span></span> : why && <span className="mvy">{why}</span>}
          </div>
        })}
        {origin.roles === 'skipped' && !agentReady && <p className="mvy mvlast">Pairs by use need an agent</p>}</>}
      {edited.length > 0 && <div className="mvsec"><h3>{!renamed.length ? 'Added to the code' : adds ? 'Changed in the code' : 'Renamed in the code'}<small>{(renamed.length === 1 ? renamed[0].app + ' becomes ' + renamed[0].incoming + ' · ' : renamed.length ? plural(renamed.length, 'token') + ' renamed · ' : '') + plural(lineCount, 'line') + ' in ' + plural(edited.length, 'file')}</small></h3>
        <div className="pfl">{edited.map(change => {
          const edits = change.kind === 'code' && change.value ? change.value.edits : [], on = file === change.id
          return <div className="pfw" key={change.id}><div className="pf tap" onClick={() => setFile(on ? undefined : change.id)}><span className="pi"><Icon name={/\.(css|scss|less)$/.test(change.id) ? 'file-css' : 'file-code'} size={14} /></span><b>{change.id}</b><small>{linesOf(edits)}</small>
            <button className="cv cvb" aria-expanded={on} aria-label={on ? 'Hide' : 'Show'} onClick={event => { event.stopPropagation(); setFile(on ? undefined : change.id) }}><Icon name={on ? 'caret-up' : 'caret-down'} size={12} /></button></div>
            {on && <div className="pfx"><div className="dblk">{diffRows(edits, change.id)}</div></div>}</div>
        })}</div></div>}
      <div className="mvsec"><h3>Added from {from}</h3><p>{origin.added.length ? plural(origin.added.length, 'token') + ' ' + app + ' doesn’t have: ' + names(origin.added) + '.' : 'Nothing: ' + app + ' has every token ' + from + ' has.'}</p>
        <p className="mvleft">{origin.left.length ? app + '’s other ' + plural(origin.left.length, 'token') + (origin.left.length === 1 ? ' is' : ' are') + ' left as they are. ' : ''}Nothing is deleted.</p></div>
      {stylesTip(proposal, revertedBy(workspace.proposals, proposal))}
    </div>
    {/* On a phone the decision sits in the floating bar, as on the Library's duplicate change */}
    {compact && (decideActs && !undo ? <ChangeBar>{decideActs}</ChangeBar> : undo && <AppliedBar published={proposal.published} revert={{ busy: reverting, run: undo }} onPublish={onPublish}>{decideActs}</AppliedBar>)}
  </>
}
