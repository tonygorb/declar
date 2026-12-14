// Many modes (Import from Figma, review 4, #43): a table shows the modes you pick side by side, the way Figma's variables table
// does. Up to three show at once; the picker lists every mode, and "Show all" lets the columns scroll sideways with the name pinned.
// Markup follows tools/figma_import.py tokens() and contrast_scale().
import { useCallback, useState, type ReactNode } from 'react'
import { Icon } from './icons.tsx'
import { Popover, cx } from './shell.tsx'
import './figma.css'

export const shownAtOnce = 3

export function useShownModes(modes: string[], first?: string[]) {
  const [picked, setPicked] = useState<string[] | undefined>(first)
  const [all, setAll] = useState(false)
  const many = modes.length > shownAtOnce
  const chosen = (picked ?? modes.slice(0, shownAtOnce)).filter(mode => modes.includes(mode))
  const shown = !many || all ? modes : modes.filter(mode => chosen.includes(mode))
  const toggle = (mode: string) => {
    setAll(false)
    const next = chosen.includes(mode) ? chosen.filter(m => m !== mode) : [...chosen, mode]
    // At least one mode, at most three side by side; a fourth replaces the oldest pick
    if (next.length) setPicked(next.length > shownAtOnce ? next.slice(1) : next)
  }
  return { modes, many, all, setAll, shown, toggle }
}
export type ShownModes = ReturnType<typeof useShownModes>

/** "Modes · 3 of 9" (Tokens) or "Show modes · 3 of 9" (Contrast); `note` writes the right side of each row (fails per mode). */
// filled: sc-library-contrast and sc-figma-contrast draw "Show modes" on the window color, with no caret
export function ModesShown({ state, label, note, wide, filled }: { state: ShownModes; label: string; note?: (mode: string) => ReactNode; wide?: boolean; filled?: boolean }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  if (!state.many) return null
  const count = `${state.shown.length} of ${state.modes.length}`
  return <span style={{ position: 'relative', display: 'inline-flex' }}>
    <button className={cx('d-btn', open && 'is-pressed')} style={filled && !open ? { background: 'var(--window)' } : undefined} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="circle-half" size={14} /><span className="lt">{label} · {count}</span>{!filled && <Icon name="caret-down" size={12} />}</button>
    {open && <div className="mpop"><Popover className="d-menu mmenu" style={{ width: wide ? 340 : 280 }} close={close}>
      <div className="hd">{label === 'Modes' ? 'Modes shown' : label} · {count}</div>
      {state.modes.map(mode => {
        const on = state.shown.includes(mode)
        return <button key={mode} className="it mi" role="menuitemcheckbox" aria-checked={on} onClick={() => state.toggle(mode)}>
          <span className={cx('ck', on && 'on')}>{on && <Icon name="check" size={12} />}</span><span>{mode}</span>{note && <><span className="sp" /><small>{note(mode)}</small></>}</button>
      })}
      <div className="sep" />
      <button className="it" onClick={() => { state.setAll(!state.all); close() }}><Icon name="arrows-out-line-horizontal" size={14} /><span>{state.all ? 'Show ' + shownAtOnce + ' at a time' : 'Show all ' + state.modes.length + ', scroll sideways'}</span></button>
    </Popover></div>}
  </span>
}

/** Every mode side by side: the table scrolls sideways and the first column stays put. */
export const SideScroll = ({ on, n, children }: { on: boolean; n: number; children: ReactNode }) =>
  on ? <div className="mscroll" style={{ '--mcols': n } as React.CSSProperties}>{children}</div> : <>{children}</>
