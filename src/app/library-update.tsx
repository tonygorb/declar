// The Replaces view (sc-library-replaces, D072 PRD section 4, approved 13 Dec 21:28): a newer release of a Library system onto
// a repo that has an older one. One short lead; a switch between the first light and dark themes and all of them; the tokens
// whose own definition changes, by Declar area, the first 4 of each then "Show all N"; each row the value before and after as
// tiles (a color on its theme's canvas, a shadow from its layers, a font as "Aa", a number as itself), its name, the themes it
// changes in, the values in text, and Keep current (a kept row dims, with Undo). Then what else the update does.
import { useMemo, useState, type CSSProperties } from 'react'
import { areaOf, type Area } from '../../shared/check.ts'
import { roleOf } from '../../shared/contrast.ts'
import { cssName, modesOf, type LibraryUpdate, type System } from '../../shared/system.ts'
import { cssFlat } from './model.ts'
import { previewOf } from '../../shared/preview.ts'
import { cx } from './shell.tsx'

const order: Area[] = ['Color', 'Typography', 'Spacing', 'Radius and borders', 'Elevation', 'Motion', 'Other']
const n = (value: number) => value.toLocaleString('en-US')
const plural = (value: number, one: string) => n(value) + ' ' + (value === 1 ? one : one + 's')

/** The page color of a theme, for color tiles: the system's own page or canvas surface */
function canvasKey(system: System) {
  const surfaces = Object.entries(system.tokens).filter(([key, token]) => roleOf(key, token) === 'surface').map(([key]) => key)
  return surfaces.find(key => /^(bgColor|bg|background|surface)\.(default|page|canvas)$/.test(key)) ?? surfaces.find(key => /page|canvas/.test(key)) ?? surfaces[0]
}

/** The pending line: "36 updates · 1 kept · 201 new" */
export const updateLine = (update: LibraryUpdate) => plural(update.replaces.length - update.skip.length, 'update') + ' · ' + n(update.skip.length) + ' kept · ' + n(update.added) + ' new'

const Arrow = () => <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
/** An opaque color reads as 6 digits (#82071E, not #82071EFF: library-update-00b13f1, 5) */
const hex = (value: string) => value.toUpperCase().replace(/^(#[0-9A-F]{6})FF$/, '$1')
const firstFamily = (stack: string) => stack.split(',')[0].trim().replace(/^['"]|['"]$/g, '')
const short = (value: string) => { const x = Number(value); return Number.isFinite(x) ? String(Math.round(x * 100) / 100) : value }

export function LibraryUpdateBody({ system, update, pending, onKeep }: { system: System; update: LibraryUpdate; pending: boolean; onKeep: (id: string, keep: boolean) => void }) {
  const modes = modesOf(system)
  const pair = modes.slice(0, 2)
  const [scope, setScope] = useState<'pair' | 'all'>('pair')
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [yours, setYours] = useState(false)
  const canvas = useMemo(() => canvasKey(system), [system])
  const inPair = update.replaces.filter(row => row.modes.some(mode => pair.includes(mode)))
  const rows = modes.length > 1 && scope === 'pair' ? inPair : update.replaces
  const byArea = new Map<Area, typeof rows>()
  for (const row of rows) { const area = areaOf(row.id, { type: row.type } as never); byArea.set(area, [...(byArea.get(area) ?? []), row]) }
  const themes = (list: string[]) => {
    if (list.length === modes.length) return 'All themes'
    const shown = list.find(mode => pair.includes(mode)) ?? list[0]
    return shown + (list.length > 1 ? ' + ' + (list.length - 1) + ' more' : '')
  }
  const tile = (row: (typeof rows)[number], value: string, mode: string) => {
    if (row.type === 'color') return <i className="tl c" style={{ '--c': value, '--bg': (canvas && cssFlat(system, canvas, mode === modes[0] ? undefined : mode)) || 'var(--page)' } as CSSProperties} />
    if (row.type === 'shadow') return <i className="tl s" style={{ '--s': value } as CSSProperties} />
    if (row.type === 'fontFamily') return <i className="tl t" style={{ fontFamily: value }}>Aa</i>
    if (row.type === 'number') return <i className="tl t n">{short(value)}</i>
    return <i className="tl t">—</i>
  }
  const text = (row: (typeof rows)[number]) => {
    if (row.type === 'color') return hex(row.before) + ' → ' + hex(row.after)
    if (row.type === 'shadow') return ''
    if (row.type === 'fontFamily') return firstFamily(row.before) + ' → ' + firstFamily(row.after)
    return row.before + ' → ' + row.after
  }
  const total = update.replaces.length
  // The lead is live: what Apply change will update, one fewer for each kept row, as the pending line (PRD D072 section 4)
  const live = total - update.skip.length
  return <div className="lupd">
    <p className="lead"><b>{plural(live, 'token')} {live === 1 ? 'changes' : 'change'}</b> and <b>{n(update.added)} {update.added === 1 ? 'is' : 'are'} new</b>.{update.kept ? ` Your own ${n(update.kept)} stay as they are.` : ''}</p>
    {modes.length > 1 && <div className="ubar"><div className="d-tabs" role="tablist">
      <button role="tab" aria-selected={scope === 'pair'} className={cx(scope === 'pair' && 'on')} onClick={() => setScope('pair')}>{pair.join(' and ')}<small>{inPair.length}</small></button>
      <button role="tab" aria-selected={scope === 'all'} className={cx(scope === 'all' && 'on')} onClick={() => setScope('all')}>All themes<small>{total}</small></button>
    </div></div>}
    {order.filter(area => byArea.has(area)).map(area => {
      const list = byArea.get(area)!, all = open.has(area)
      return <section className="ua" key={area}><h2>{area}<small>{list.length}</small></h2>
        {(all ? list : list.slice(0, 4)).map(row => {
          const kept = update.skip.includes(row.id)
          const mode = row.modes.find(m => pair.includes(m)) ?? row.modes[0]
          return <div className={cx('ur', kept && 'kept')} key={row.id}>
            <span className="pv">{tile(row, row.before, mode)}<Arrow />{tile(row, row.after, mode)}</span>
            <span className="nm"><b>{cssName(row.id).replace(/^--/, '')}</b><small>{themes(row.modes)}</small></span>
            <span className="vl">{text(row)}</span>
            {kept ? <span className="kp">Kept{pending && <button className="d-btn quiet" onClick={() => onKeep(row.id, false)}>Undo</button>}</span>
              : pending ? <button className="d-btn quiet" onClick={() => onKeep(row.id, true)}>Keep current</button> : <span />}
          </div>
        })}
        {list.length > 4 && !all && <button className="mo" onClick={() => setOpen(new Set([...open, area]))}>Show all {list.length}</button>}
      </section>
    })}
    <section className="ua"><h2>Also</h2><div className="also"><span><b>{n(update.added)}</b> new</span><span><b>{n(update.unchanged)}</b> unchanged</span><span><b>{n(update.kept)}</b> of yours, kept</span></div>
      {/* "Show your 7" (sc-library-replaces): the frame draws the control, not the list; the list is the same rows, each its own
          value now, with nothing to decide (overnight decision 58) */}
      {yours && update.yours?.map(id => {
        // A kept value can be one Declar keeps as written (an alias to a size): read it as the token it would be
        const own = system.tokens[id] ?? (system.unread?.[id] as unknown as System['tokens'][string] | undefined)
        const view = own ? previewOf({ ...system.tokens, [id]: own }, id) : { kind: 'plain' as const, text: '' }
        const value = view.css ?? view.text
        const pv = view.kind === 'color' ? <i className="tl c" style={{ '--c': value, '--bg': (canvas && cssFlat(system, canvas)) || 'var(--page)' } as CSSProperties} />
          : view.kind === 'shadow' ? <i className="tl s" style={{ '--s': value } as CSSProperties} /> : <i className="tl t n">{view.text && view.text.length < 6 ? view.text : '—'}</i>
        return <div className="ur yours" key={id}><span className="pv">{pv}</span>
          <span className="nm"><b>{cssName(id).replace(/^--/, '')}</b><small>Stays as it is</small></span><span className="vl">{view.kind === 'color' ? hex(view.text) : view.text || (typeof own?.value === 'string' && /^\{[^}]+\}$/.test(own.value) ? 'points to ' + own.value.slice(1, -1) : '')}</span><span /></div> })}
      {!!update.yours?.length && <button className="mo" onClick={() => setYours(!yours)}>{yours ? 'Hide your ' + n(update.yours.length) : 'Show your ' + n(update.yours.length)}</button>}</section>
  </div>
}
