// The rows a cleanup's page is made of (sc-clean-change, sc-clean-group-run, -lines): each says one thing closed and opens to its
// words, its list and its files' lines. And the one gray line for an app whose dev server can start with styles it kept.
import { useState, type ReactNode } from 'react'
import type { Proposal } from '../../shared/system.ts'
import { Icon } from './icons.tsx'
import { cx, useCompact } from './shell.tsx'

export type OpenRow = { key: string; icon: string; title: string; sub: string; says?: string[]; list?: string[]; more?: () => ReactNode; open?: true; /** Its words need the second line, which a phone's row has no room for */ lead?: true }
export function OpenRows({ rows }: { rows: OpenRow[] }) {
  // A phone's row has no room for its second line: it is inside where the words need it, or where it is all there is
  const compact = useCompact(), [turned, setTurned] = useState<Record<string, boolean>>({})
  return <div className="pfl cpr">{rows.map(row => {
    const inside = compact || !!row.says?.length || !!row.list?.length || !!row.more, on = inside && (turned[row.key] ?? !!row.open), toggle = () => setTurned(was => ({ ...was, [row.key]: !on }))
    return <div className="pfw" key={row.key}><div className={cx('pf', inside && 'tap')} onClick={inside ? toggle : undefined}><span className="pi"><Icon name={row.icon} size={14} /></span><b>{row.title}</b><small title={row.sub}>{row.sub}</small>
      {inside && <button className="cv cvb" aria-expanded={on} aria-label={(on ? 'Hide' : 'Show') + ': ' + row.title} onClick={event => { event.stopPropagation(); toggle() }}><Icon name={on ? 'caret-up' : 'caret-down'} size={12} /></button>}</div>
      {on && <div className={cx('pfin', !!row.more && 'wide')}>{compact && (row.lead || !row.says?.length && !row.list?.length && !row.more) && <p>{row.sub}</p>}{row.says?.map(text => <p key={text}>{text}</p>)}{!!row.list?.length && <ul>{row.list.map(text => <li key={text}>{text}</li>)}</ul>}{row.more?.()}</div>}</div>
  })}</div>
}

/** After Apply and after Undo of a change that edits the stylesheet with other files, where Next's dev server has run: while it is
 *  off it keeps the old styles, and only a real change to the stylesheet makes it read the new ones (server/store.ts notes which) */
export const stylesTip = (proposal: Pick<Proposal, 'status' | 'stylesKept'>, undone?: Pick<Proposal, 'stylesKept'>) => { const sheet = proposal.status === 'applied' ? undone?.stylesKept ?? proposal.stylesKept : undefined
  return sheet && <p className="cptip">If something looks off when you start the app, add an empty line to {sheet} and save it.</p> }
