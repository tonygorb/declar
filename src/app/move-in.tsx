// The move-in change page (D077, frame move-in-change; design answers 13 Dec 13:20 and 14:12): "Move my-system into declar", one
// row per matched pair with Keep declar's (the default) or Use my-system's, Set all to at the head, then what is added and
// what is left as it is. A pair Declar's agent found by role carries its reason; each pair's "…" menu has Not a pair. Use on a
// pair whose name the code writes another way needs the agent, and is off until that rename can ship with every edit.
import { useState } from 'react'
import type { Proposal } from '../../shared/system.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { api } from '../api.ts'
import { Icon } from './icons.tsx'
import { PageHead, Popover, cx, useCompact } from './shell.tsx'
import { href } from './route.ts'

type Origin = Extract<NonNullable<Proposal['origin']>, { kind: 'move-in' }>
const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many)

export function MoveInChange({ workspace, proposal, agentReady, onDecide, onChanged }: {
  workspace: Workspace; proposal: Proposal; agentReady: boolean; onDecide: (decision: 'apply' | 'reject') => void; onChanged: (next: Workspace) => void
}) {
  const origin = proposal.origin as Origin
  const compact = useCompact()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [menu, setMenu] = useState<string>()
  const [setAll, setSetAll] = useState(false)
  const app = workspace.repo.name, from = origin.from
  const pending = proposal.status === 'pending'
  const pick = async (choice: 'keep' | 'use' | 'unpair', pair?: string) => {
    setBusy(true); setError(''); setMenu(undefined); setSetAll(false)
    try { onChanged(await api.movePick(workspace.repo.id, proposal.id, choice, pair)) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const allKeep = origin.pairs.every(pair => pair.pick === 'keep')
  const edited = proposal.changes.filter(change => change.kind === 'code')
  const line = (proposal.status === 'pending' ? 'One change' : proposal.status === 'applied' ? 'Applied' : 'Rejected') + ' · ' + plural(origin.pairs.length, 'matched pair') + ' · ' + origin.added.length + ' added · nothing deleted'
  const side = (look: { text: string; swatch?: string }, name: string) => <span className="mvc">{look.swatch && <i className="mv-sw" style={{ background: look.swatch }} />}<b>{name}</b><small>{look.text}</small></span>
  const decideActs = pending && <><button className="d-btn quiet" disabled={busy} onClick={() => onDecide('reject')}>Reject</button><button className="d-btn primary" disabled={busy} onClick={() => onDecide('apply')}>Apply</button></>
  return <>
    <PageHead title={proposal.title} up={{ text: 'Changes', to: href({ page: 'project', id: workspace.repo.id, area: 'changes' }) }} line={line}
      acts={decideActs} />
    <div className="body" aria-busy={busy || undefined}>
      {origin.imported && <p className="mvnote">Imported {origin.imported} first, in this change.</p>}
      {origin.roles === 'skipped' && !agentReady && <p className="mvnote">Pairs by use need an agent</p>}
      {origin.pairs.length > 0 && <>
        <div className="mvh"><span>{app} has</span><span>{from} has</span>
          <span className="sa">Set all to<span style={{ position: 'relative' }}>
            <button className="d-btn on-window" disabled={!pending || busy} aria-expanded={setAll} onClick={() => setSetAll(!setAll)}>{allKeep ? 'Keep ' + app + '’s' : 'Use ' + from + '’s'}<Icon name="caret-down" size={12} /></button>
            {setAll && <Popover className="d-menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 4px)', width: 220, zIndex: 5 }} close={() => setSetAll(false)}>
              <button className="it" onClick={() => void pick('keep')}><span>Keep {app}’s</span></button>
              <button className="it" onClick={() => void pick('use')}><span>Use {from}’s</span></button></Popover>}</span></span></div>
        {origin.pairs.map(pair => {
          const blocked = pair.elsewhere.length > 0
          return <div className="mvr" key={pair.app}>
            {side(pair.look.app, pair.app)}
            <span className="mvc2">{side(pair.look.incoming, pair.incoming)}{pair.reason && <small className="mvwhy">{pair.reason}</small>}</span>
            <span className="mvseg"><span className="two" role="radiogroup" aria-label={pair.app}>
              <button role="radio" aria-checked={pair.pick === 'keep'} className={cx(pair.pick === 'keep' && 'on')} disabled={!pending || busy} onClick={() => void pick('keep', pair.app)}>Keep {app}’s</button>
              <button role="radio" aria-checked={pair.pick === 'use'} className={cx(pair.pick === 'use' && 'on')} disabled={!pending || busy || blocked}
                title={blocked ? 'Renaming needs an agent to edit the code' : undefined} onClick={() => void pick('use', pair.app)}>Use {from}’s</button></span>
              {blocked && <small className="mvwhy">Renaming needs an agent to edit the code</small>}</span>
            <span className="mvmore">{pending && <span style={{ position: 'relative' }}><button className="d-ib" aria-label="More" aria-expanded={menu === pair.app} onClick={() => setMenu(menu === pair.app ? undefined : pair.app)}><Icon name="dots-three" /></button>
                {menu === pair.app && <Popover className="d-menu" style={{ position: 'absolute', right: 0, top: 34, width: 180, zIndex: 5 }} close={() => setMenu(undefined)}>
                  <button className="it" onClick={() => void pick('unpair', pair.app)}><Icon name="x-circle" /><span>Not a pair</span></button></Popover>}</span>}</span>
          </div>
        })}</>}
      {error && <p className="d-err">{error}</p>}
      {edited.length > 0 && <div className="mvsec"><h3>Renamed in the code</h3><p>{edited.map(change => change.id + ' · ' + plural(change.kind === 'code' && change.value ? change.value.edits.length : 0, 'line')).join(', ')}.</p></div>}
      <div className="mvsec"><h3>Added from {from}</h3><p>{origin.added.length ? plural(origin.added.length, 'token') + ' ' + app + ' doesn’t have: ' + origin.added.join(', ') + '.' : 'Nothing: ' + app + ' has every token ' + from + ' has.'}</p></div>
      <div className="mvsec"><h3>Left as they are</h3><p>{app}’s other {plural(origin.left.length, 'token')}. Nothing is deleted.</p></div>
    </div>
    {/* On a phone the decision sits in the floating bar, as on the Library's duplicate change */}
    {compact && decideActs && <div className="fb"><span className="fr">{decideActs}</span></div>}
  </>
}
