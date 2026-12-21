// The font picker (Components › Overlays "Font picker"; build questions 16 Dec 17:45, 19:25, 19:30, 20:50 answer): one
// search over every source, a tab row to show one source, groups in this order: Tokens (a text style's family, D017), the
// system font, Google Fonts, Fontshare, then the fonts on this Mac. Each name is drawn in its own font. It opens from a font
// family field as a popover over the dialog, its list 264px high and scrolling inside.
import { here } from '../../shared/platform.ts'
import { useEffect, useMemo, useState } from 'react'
import { api } from '../api.ts'
import type { FontSource } from '../../shared/edits.ts'
import { Icon } from './icons.tsx'
import { cx, Popover } from './shell.tsx'

type Catalog = Awaited<ReturnType<typeof api.fonts>>
let kept: Promise<Catalog> | undefined
export const fontCatalog = () => (kept ??= api.fonts().catch(() => ({ google: [], fontshare: [], mac: [], load: false })))
export function useFonts() {
  const [catalog, setCatalog] = useState<Catalog>()
  useEffect(() => { void fontCatalog().then(setCatalog) }, [])
  return catalog
}
/** A name in its own font: CSS family syntax, the system font behind it */
export const ownFont = (name: string) => name === 'system-ui' ? 'system-ui' : "'" + name.replace(/'/g, "\\'") + "', system-ui"
// Web fonts load only the letters of their own name (Google's text=), so a long list stays light
const loaded = new Set<string>()
function load(name: string, source: 'google' | 'fontshare') {
  if (loaded.has(name)) return
  loaded.add(name)
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = source === 'google' ? 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(name).replace(/%20/g, '+') + '&text=' + encodeURIComponent(name) + '&display=swap'
    : 'https://api.fontshare.com/v2/css?f[]=' + name.toLowerCase().replace(/\s+/g, '-') + '@400&display=swap'
  document.head.append(link)
}

export type Picked = { name: string; source?: FontSource; token?: string }
const tabs = ['All', 'Google', 'Fontshare', 'On ' + here]
export function FontPicker({ value, tokens, close, onPick }: { value?: string; tokens?: string[]; close: () => void; onPick: (picked: Picked) => void }) {
  const catalog = useFonts()
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState('All')
  const q = query.trim().toLowerCase()
  const match = (name: string) => !q || name.toLowerCase().includes(q)
  // A long source shows its first 100 matches; search finds the rest
  const groups = useMemo(() => {
    if (!catalog) return []
    const all: { title: string; source?: FontSource | 'system' | 'token'; names: string[] }[] = [
      { title: 'Tokens', source: 'token', names: tab === 'All' ? (tokens ?? []).filter(match) : [] },
      { title: 'System', source: 'system', names: tab === 'All' && match('System font system-ui') ? ['system-ui'] : [] },
      { title: 'Google Fonts', source: 'google', names: tab === 'All' || tab === 'Google' ? catalog.google.filter(match).slice(0, 100) : [] },
      { title: 'Fontshare', source: 'fontshare', names: tab === 'All' || tab === 'Fontshare' ? catalog.fontshare.filter(match).slice(0, 100) : [] },
      { title: 'On ' + here, source: 'mac', names: tab === 'All' || tab === 'On ' + here ? catalog.mac.filter(match).slice(0, 100) : [] }]
    return all.filter(group => group.names.length)
  }, [catalog, q, tab, tokens])
  useEffect(() => {
    if (!catalog?.load) return
    for (const group of groups) if (group.source === 'google' || group.source === 'fontshare') for (const name of group.names.slice(0, 40)) load(name, group.source)
  }, [groups, catalog])
  return <Popover className="d-picker fpk" style={{ width: 340 }} close={close}>
    <label className="top"><Icon name="magnifying-glass" size={14} /><input className="q" autoFocus value={query} placeholder="Search fonts" aria-label="Search fonts" spellCheck={false} onChange={event => setQuery(event.target.value)} /></label>
    <div className="d-tabs" role="tablist">{tabs.map(name => <button type="button" key={name} role="tab" aria-selected={tab === name} className={cx(tab === name && 'on')} onClick={() => setTab(name)}>{name}</button>)}</div>
    <div className="list" role="listbox" aria-label="Fonts">
      {!catalog && <div className="grp">Looking…</div>}
      {catalog && !groups.length && <div className="grp">No font matches “{query.trim()}”.</div>}
      {groups.map(group => <div key={group.title} role="group" aria-label={group.title}><div className="grp">{group.title}</div>
        {group.names.map(name => {
          const token = group.source === 'token'
          const label = group.source === 'system' ? 'System font' : name
          return <button type="button" role="option" aria-selected={value === name} key={name} className={cx('it', value === name && 'on')}
            onClick={() => { close(); onPick(token ? { name, token: name } : { name, source: group.source === 'system' ? undefined : group.source as FontSource }) }}>
            {token ? <span className="nm"><span className="d-alias">{name}</span></span> : <span className="nm" style={{ fontFamily: ownFont(name) }}>{label}</span>}
            <small>{group.source === 'system' ? 'system-ui' : ''}</small></button>
        })}</div>)}
    </div>
  </Popover>
}

/** A font family field: the name in its own font (no chip, 19:25), or a token's chip; its caret opens the picker */
export function FontField({ label, value, placeholder, tokens, quiet, bare, tip, onPick }: { label: string; value?: Picked; placeholder: string; tokens?: string[]; quiet?: boolean
  /** An info tip after the label (17 Dec 14:15) */ tip?: React.ReactNode
  /** In the token panel: the field alone, its label in the panel's row (Edit = Add, 17 Dec 13:20) */ bare?: boolean; onPick: (picked: Picked) => void }) {
  const [open, setOpen] = useState(false)
  return <div className={bare ? undefined : 'fl2'} style={{ position: 'relative', minWidth: 0 }}>{!bare && <small>{label}{tip}</small>}
    <button type="button" className={bare ? 'd-field fbtn' : 'in fbtn'} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
      {value ? value.token ? <span className="d-alias">{value.token}</span> : <span style={{ fontFamily: ownFont(value.name) }}>{value.name === 'system-ui' ? 'System font' : value.name}</span> : <span className="ph">{placeholder}</span>}
      <span className="sp" />{!quiet && <Icon name="caret-down" size={14} />}</button>
    {open && <FontPicker value={value?.token ?? value?.name} tokens={tokens} close={() => setOpen(false)} onPick={onPick} />}
  </div>
}
