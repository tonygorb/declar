// The browser demo's Now and After (D150): the same sign-in screen Preview draws, twice, with the system as it is and as the
// change leaves it. On a phone one at a time, After first.
import { useMemo, useState } from 'react'
import { revertDraft } from '../../shared/changes.ts'
import { applyChanges, type Proposal, type System } from '../../shared/system.ts'
import { lightDark, previewColors, previewRoles } from '../app/preview-roles.ts'
import { Signin, stageVars, useAppearance } from '../app/preview.tsx'
import { cx, useCompact } from '../app/shell.tsx'

function Screen({ system }: { system: System }) {
  const appearance = useAppearance(), roles = useMemo(() => previewRoles(system), [system])
  return <div data-st="" style={stageVars(system, roles, previewColors(system, roles, lightDark(system)?.[appearance], appearance === 'dark'))}><Signin /></div>
}
export function DemoCompare({ system, proposal, applied }: { system: System; proposal: Proposal; applied: boolean }) {
  const compact = useCompact(), [side, setSide] = useState(1)
  const other = useMemo(() => applyChanges(system, applied ? revertDraft(proposal).changes : proposal.changes), [system, proposal, applied])
  const sides: [string, System][] = applied ? [['Before', other], ['Now', system]] : [['Now', system], ['After', other]]
  if (compact) return <div className="blk d-cmp"><span data-mt=""><span className="d-tabs" role="tablist" aria-label="Compare">{sides.map(([name], i) =>
    <button type="button" key={name} role="tab" aria-selected={i === side} className={cx(i === side && 'on')} onClick={() => setSide(i)}>{name}</button>)}</span></span><Screen system={sides[side][1]} /></div>
  return <div className="blk d-cmp sides">{sides.map(([name, shown]) => <div key={name}><h2 className="s">{name}</h2><Screen system={shown} /></div>)}</div>
}
