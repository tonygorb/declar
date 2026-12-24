import type { ImportRun } from '../../server/adopt.ts'
// Pieces the area pages share: the panel table (D022 blocks), the toolbar, the mode picker, the pending-change view.
import { Fragment, useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { applyChanges, type System } from '../../shared/system.ts'
import type { Workspace } from '../../shared/workspace.ts'
import { Icon } from './icons.tsx'
import type { Route } from './route.ts'
import { FloatBar, Popover, cx, useCompact, useRowMenu } from './shell.tsx'
import { plural } from './model.ts'
import type { CheckState } from './check.tsx'

export type ProjectRoute = Extract<Route, { page: 'project' }>
export type AreaUi = { editing: string; setEditing: (value: string) => void; dialog: string; setDialog: (value: string) => void }
export type AreaProps = {
  workspace: Workspace; route: ProjectRoute; bar: ReactNode; compact: boolean; ui: AreaUi
  onEntry: (key: string) => void; /** Adds a picture to the composer as a chip, as a dropped screenshot (D101) */ onPicture?: (file: File) => void; onExport: () => void; onReview: (id: string) => void; onRefresh: () => Promise<void>
  /** A draft's area, before Apply (sc-references-draft-color): values only, no way to add or edit */
  readOnly?: boolean
  /** The footer count for this area page: its own findings, "1 finding" or "No findings" (build questions 16 Dec 22:40) */
  checks?: string
  /** The app's captures, for components as they really appear (sc-components, sc-component) */
  run?: ImportRun | null
  /** Captures the app's screens (Components without pictures); none for a system with no app, or while the captures load */
  onCapture?: () => void
  /** The sign-in row, while pages wait for one (sc-components-behind-signin); what Components says first goes in */
  signIn?: (also?: string) => ReactNode
  /** The last Check, for a component whose source file is gone (its finding on the tile and the page) */
  check?: CheckState
  /** A finding handed to Declar in the conversation (Find it) */
  onAsk?: (text: string, context: string[]) => void
}

// ---------- Pending changes: the system with every pending proposal applied, and what differs
export type Pending = { view: System; tokens: Set<string>; components: Set<string>; guidelines: Set<string>; list: Workspace['proposals'] }
export function pendingOf(workspace: Workspace): Pending {
  const list = workspace.proposals.filter(item => item.status === 'pending')
  let view = workspace.system
  for (const item of list) { try { view = applyChanges(view, item.changes) } catch { /* a conflicting proposal shows in Changes, not here */ } }
  const differs = (a: Record<string, unknown>, b: Record<string, unknown>) => new Set([...Object.keys(a), ...Object.keys(b)].filter(key => JSON.stringify(a[key]) !== JSON.stringify(b[key])))
  const { system } = workspace
  return { view, list, tokens: differs(system.tokens, view.tokens), components: differs(system.components, view.components), guidelines: differs(system.guidelines, view.guidelines) }
}
export const pendingLine = (n: number) => n ? plural(n, 'pending change') : ''
export const changeOf = (list: Workspace['proposals'], onReview: (id: string) => void) =>
  list.length ? { title: list.length === 1 ? list[0].title : plural(list.length, 'pending change'), onReview: () => onReview(list[0].id) } : undefined

export const copy = (text: string) => { void navigator.clipboard?.writeText(text) }

// ---------- The panel table (system.ptable): a block per group, the mode names over their columns, no header row (D022)
export type Cells = { key: string; cells: ReactNode[]; removed?: boolean }
export type TableProps = { /** The token the panel is editing: its row keeps the selected fill until the panel closes (17 Dec 12:34) */ editing?: string; cols: string; labels: string[]; groups: { name: string; rows: Cells[]; labels?: string[] }[]; selected?: string; onSelect?: (key: string) => void
  onEdit?: (key: string) => void; menu?: (key: string, close: () => void) => ReactNode; empty?: ReactNode
  /** A header row over a list with no group headings (sc-guidelines: "Guideline") */ head?: string[] }
/** A token's name in a table: on a phone a long name wraps, after a ".", "-" or "/" first, never cut (design thread, 13 Dec) */
export function TokenName({ text }: { text: string }) {
  // A long name breaks only between its words: after . / - _ and where camelCase starts a new word (coordinator, 14 Dec 02:07)
  const parts = text.split(/(?<=[./_-])|(?<=[a-z0-9])(?=[A-Z])/)
  return <>{parts.map((part, i) => <Fragment key={i}>{part}{i < parts.length - 1 && <wbr />}</Fragment>)}</>
}

export function Table({ cols, labels, groups, selected, editing, onSelect, onEdit, menu, empty, head }: TableProps) {
  const [open, setOpen] = useState('')
  // Where a right-click or long-press opened the row's menu; none when its … did (build questions 16 Dec 21:50)
  const [at, setAt] = useState<{ x: number; y: number }>()
  const close = useCallback(() => { setOpen(''); setAt(undefined) }, [])
  // A phone's rows have no … (the token is a read-only sheet), so no right-click menu either
  const compact = useCompact()
  const rowMenu = useRowMenu<string>((key, point) => { setOpen(key); setAt(point) })
  const keys = (event: React.KeyboardEvent<HTMLDivElement>, key: string) => {
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect?.(key) }
    else if (event.key === 'e' && onEdit && !event.metaKey && !event.ctrlKey) { event.preventDefault(); onEdit(key) }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const rows = [...event.currentTarget.closest('.pt')!.querySelectorAll<HTMLElement>('.tr[tabindex]')]
      rows[rows.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
    }
  }
  if (!groups.length) return typeof empty === 'object' && empty ? <>{empty}</> : <div className="pt"><div className="empty">{empty ?? 'Nothing here yet.'}</div></div>
  return <div className="pt" style={{ '--cols': cols } as CSSProperties}>{head && <div className="th">{head.map((label, i) => <span key={i}>{label}</span>)}</div>}{groups.map(group => <Fragment key={group.name}>
    {group.name && <div className="gh"><span>{group.name}<small>{group.rows.length}</small></span>{(group.labels ?? labels).map((label, i) => <span className="hl" key={i}>{label}</span>)}</div>}
    {group.rows.map(row => {
      const sel = selected === row.key || editing === row.key
      return <div key={row.key} className={cx('tr', sel && 'sel')} tabIndex={onSelect ? 0 : undefined} role={onSelect ? 'button' : undefined} aria-pressed={onSelect ? sel : undefined}
        onClick={onSelect ? () => onSelect(row.key) : undefined} onKeyDown={onSelect ? event => keys(event, row.key) : undefined}
        onDoubleClick={onEdit ? () => onEdit(row.key) : undefined} title={onEdit ? 'Double-click to edit' : undefined} {...(menu && !compact ? rowMenu(row.key) : {})}>
        {row.cells}
        {menu && <><button className="rowmore" aria-label={'More for ' + row.key} aria-expanded={open === row.key} onClick={event => { event.stopPropagation(); setAt(undefined); setOpen(open === row.key ? '' : row.key) }}><Icon name="dots-three" /></button>
          {open === row.key && <div style={{ position: 'absolute', right: 8, top: 'calc(100% - 4px)', zIndex: 6 }} onClick={event => event.stopPropagation()}><Popover key={at ? at.x + ',' + at.y : 'more'} className="d-menu" style={{ width: 200 }} close={close} at={at}>{menu(row.key, close)}</Popover></div>}</>}
      </div>
    })}
  </Fragment>)}</div>
}

// ---------- Toolbar: a search that works, the page's own controls, then the one add action
export function Toolbar({ placeholder, q, setQ, more, children, onAdd, add }: { placeholder: string; q: string; setQ: (value: string) => void; more?: ReactNode; children?: ReactNode; onAdd?: () => void; add?: string }) {
  return <div className="d-tbar">
    <label className="d-find"><Icon name="magnifying-glass" size={14} /><input value={q} onChange={event => setQ(event.target.value)} placeholder={placeholder} aria-label={placeholder} /></label>
    {children}{more}
    {onAdd && <button className="d-btn" onClick={onAdd}><Icon name="plus" size={14} /><span className="lt">{add}</span></button>}
  </div>
}
// Import, Export and Check live with the project; from here the menu reaches Export
export function More({ onExport }: { onExport: () => void }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return <span style={{ position: 'relative', display: 'inline-flex' }}>
    <button className="d-ib" title="More" aria-label="More" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="dots-three" /></button>
    {open && <div style={{ position: 'absolute', right: 0, top: 'calc(100% + 4px)', zIndex: 6 }}><Popover className="d-menu" style={{ width: 200 }} close={close}>
      <button className="it" onClick={() => { close(); onExport() }}><Icon name="export" /><span>Export…</span></button></Popover></div>}
  </span>
}
export function ModePick({ modes, mode, setMode }: { modes: string[]; mode: string; setMode: (mode: string) => void }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  if (modes.length < 2) return null
  return <span style={{ position: 'relative', display: 'inline-flex' }}>
    <button className="d-btn" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="circle-half" size={14} />{mode}<Icon name="caret-down" size={12} /></button>
    {open && <div style={{ position: 'absolute', right: 0, top: 'calc(100% + 4px)', zIndex: 6 }}><Popover className="d-menu" style={{ width: 200 }} close={close}>
      {modes.map(m => <button className={cx('it', m === mode && 'on')} key={m} onClick={() => { setMode(m); close() }}><span>{m}</span><span className="sp" style={{ flex: 1 }} />{m === mode && <Icon name="check" size={14} />}</button>)}</Popover></div>}
  </span>
}

export const colsFor = (n: number, compact: boolean) => compact ? 'minmax(0,1fr) auto' : n === 2 ? 'minmax(160px,1fr) minmax(0,240px) minmax(0,320px)' : 'minmax(160px,1fr) ' + Array(Math.max(n, 1)).fill('minmax(0,260px)').join(' ')
// A name matches in its dotted and its hyphenated form alike (D072: bgColor.success.emphasis is bgColor-success-emphasis)
const searchable = (text: string) => text.toLowerCase().replace(/[.\-/]/g, '-')
export const matches = (q: string, ...texts: string[]) => !q.trim() || texts.some(text => searchable(text).includes(searchable(q.trim())))


export const Frame = ({ p, children, seg, on, onSeg }: { p: AreaProps; children: ReactNode; seg?: string[]; on?: string; onSeg?: (value: string) => void }) => {
  // A pending change shows in the bottom bar with Review (sc-change-tokens-proposed: "Focus ring in dark · ready")
  const pending = p.workspace.proposals.filter(item => item.status === 'pending')
  return <>{children}{!p.readOnly && <FloatBar seg={seg} on={on} onSeg={onSeg} checks={p.checks} change={changeOf(pending, p.onReview)} />}</>
}


// Under 900 a token row has no room for the word Pending: the struck old value and the arrow say it (regions.py)
export function useNarrow() {
  const query = '(max-width: 899px)'
  const [narrow, setNarrow] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const list = matchMedia(query)
    const change = () => setNarrow(list.matches)
    list.addEventListener('change', change)
    return () => list.removeEventListener('change', change)
  }, [])
  return narrow
}
