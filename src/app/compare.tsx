// Now and After (sc-change-color, D150): the sign-in screen Preview draws, twice, with the system as it is and as the change
// leaves it. On a phone one at a time, After first. The browser demo and every page that shows a change draw this one.
import { useMemo, useState, type CSSProperties } from 'react'
import type { Proposal, System } from '../../shared/system.ts'
import { screensOf, type Screens } from './preview-roles.ts'
import { Signin, useAppearance } from './preview.tsx'
import { cx, useCompact } from './shell.tsx'

export type CompareOf = { system: System; proposal: Proposal; applied: boolean; /** The change a revert undoes */ reverted?: Proposal['origin']; /** Drawn even while nothing it paints moves yet: every pair on Keep (D143) */ always?: boolean }
export function useScreens({ system, proposal, applied, reverted, always }: CompareOf): Screens | undefined {
  const appearance = useAppearance()
  return useMemo(() => screensOf(system, proposal, { applied, appearance, reverted, always }), [system, proposal, applied, appearance, reverted, always])
}
/** What a change's two halves are called: applied it is Before and Now; undone, Before and After (sc-change-reverted) */
export const sideNames = (applied: boolean, undone = false) => undone ? ['Before', 'After'] : applied ? ['Before', 'Now'] : ['Now', 'After']
const Screen = ({ vars }: { vars: Record<string, string> }) =>
  <div data-st="" data-flat={vars['--p-panel'].toLowerCase() === vars['--p-canvas'].toLowerCase() ? '' : undefined} style={vars as CSSProperties}><Signin /></div>
export function Compare({ screens, applied, undone }: { screens: Screens; applied: boolean; undone?: boolean }) {
  const compact = useCompact(), [side, setSide] = useState(1)
  const names = sideNames(applied, undone), sides = [screens.now, screens.after]
  if (compact) return <div className="blk d-cmp"><span data-mt=""><span className="d-tabs" role="tablist" aria-label="Compare">{names.map((name, i) =>
    <button type="button" key={name} role="tab" aria-selected={i === side} className={cx(i === side && 'on')} onClick={() => setSide(i)}>{name}</button>)}</span></span><Screen vars={sides[side]} /></div>
  return <div className="blk d-cmp sides">{names.map((name, i) => <div key={name}><h2 className="s">{name}</h2><Screen vars={sides[i]} /></div>)}</div>
}
