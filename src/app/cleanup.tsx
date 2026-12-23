// The page of a cleanup (sc-clean-change and the pages that follow it: -run, -long, -colors, -later, -tailwind, -edited…, -applied,
// -undone, and their phones): one sentence, the names as cards and rows, then rows that open. The words are in cleanup-words.ts.
import { useState, type ReactNode } from 'react'
import { cssValue, type Proposal } from '../../shared/system.ts'
import { shadowText } from '../../shared/changes.ts'
import type { ColorRoles } from '../../shared/color-roles.ts'
import { CodeBlocks } from './changes.tsx'
import { cardsAndRows, namesOf, rowsOf, saidOf, type NameItem } from './cleanup-words.ts'
import { Icon } from './icons.tsx'
import { plural } from './model.ts'
import { OpenRows, stylesTip } from './open-rows.tsx'
import { undoneLine } from './part-words.ts'
import { useCompact } from './shell.tsx'

const px = (value: string) => { const m = /^([\d.]+)(px|rem|em)$/.exec(value); return m ? Number(m[1]) * (m[2] === 'px' ? 1 : 16) : undefined }
/** A card's drawing. Text is five times its real size, so 8px looks smaller than 11px */
function Shown({ item }: { item: NameItem }) {
  const size = px(item.value)
  return item.kind === 'text' ? <span style={{ fontSize: size ? Math.min(size * 5, 110) : item.value, lineHeight: 1, fontWeight: 600 }}>Aa</span>
    : item.kind === 'corner' ? <span className="cpcrn" style={{ borderRadius: item.value }} /> : <span className="cpshd" style={{ boxShadow: item.value }} />
}
/** A row's drawing, the size of a swatch */
function Sample({ kind, value, css }: NameItem) {
  if (kind === 'color') return <span className="sw" style={{ background: css }} />
  if (kind === 'text') return <span className="mk1" style={{ fontSize: value }}>Aa</span>
  return <span className="mk1"><i style={kind === 'corner' ? { width: 18, height: 18, boxSizing: 'border-box', border: 'solid var(--ink-3)', borderWidth: '2px 2px 0 0', borderTopRightRadius: `min(${value}, 18px)` } : kind === 'leading' ? { width: 14, height: `min(${value}, 24px)`, boxSizing: 'border-box', border: 'solid var(--ink-3)', borderWidth: '2px 0' } : kind === 'shadow' ? { width: 14, height: 14, borderRadius: 3, background: 'var(--object)', boxShadow: value } : kind === 'line' ? { width: 18, height: value, background: 'var(--ink)' } : { width: `min(${value}, 20px)`, height: 8, borderRadius: 2, background: 'var(--ink-3)' }} /></span>
}
export const Tile = ({ shows, name, sub }: { shows: ReactNode; name: string; sub: string }) => <div className="ovk"><div className="t">{shows}</div><b title={name}>{name}</b><small title={sub}>{sub}</small></div>

function Names({ items }: { items: NameItem[] }) {
  const [all, setAll] = useState(false), compact = useCompact(), { cards, rows } = cardsAndRows(items, compact ? 2 : 3), long = rows.length > 5
  return <div className="blk"><h2 className="s">Names<small>{items.length}</small></h2>
    {cards.length > 0 && <div className="ovg2">{cards.map(item => <Tile key={item.name} shows={<Shown item={item} />} name={item.name} sub={item.sub + ' · ' + item.count} />)}</div>}
    {rows.length > 0 && <div className="sl">{(long && !all ? rows.slice(0, 4) : rows).map(item => <div key={item.kind + item.name}><span className="nm"><Sample {...item} /><b title={item.name}>{item.name}</b></span><small title={item.sub}>{item.sub}</small><small className="u">{item.count}</small></div>)}</div>}
    {long && <button className="mo" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show all ' + rows.length}</button>}</div>
}

/** undone: the applied change that took it back */
export function CleanupBody({ proposal, undone, revised }: { proposal: Proposal; undone?: Proposal; /** What the last follow-up did, with Undo revision */ revised?: ReactNode }) {
  const o = proposal.origin as ColorRoles, applied = proposal.status === 'applied', items = namesOf(o, proposal.changes), code = proposal.changes.filter(c => c.kind === 'code' && c.value)
  const sw = (css?: string) => css && <span className="sw" style={{ background: css }} />
  return <div className="cp">
    <div className="blk"><div className="why">{undone ? undoneLine(code.length, !!proposal.published) : saidOf(o, items, applied)}</div></div>
    {revised}
    <Names items={items} />
    {/* Colors the person asked to change on screen, before and after */}
    {!!o.merged?.length && <div className="blk"><h2 className="s">Colors that change<small>{o.merged.length}</small></h2>
      <div className="sl">{o.merged.map(m => <div key={m.value}><span className="nm">{sw(m.css)}<b>{m.value}</b></span><small className="to" title={m.value + ' → ' + m.into}><Icon name="arrow-right" size={14} />{sw(m.intoCss)}{m.into}</small><small className="u">{plural(m.classes, 'place')}</small></div>)}</div></div>}
    {o.questions.length > 0 && <div className="blk"><h2 className="s">Questions<small>{o.questions.length}</small></h2>
      <div className="sl">{o.questions.map(q => <div className="q" key={q.value}><span className="nm">{sw(q.css)}<b>{q.value}</b></span><small>{q.text}</small></div>)}</div></div>}
    <div className="blk"><OpenRows rows={rowsOf(o, items, proposal.changes, applied, !!undone).map(({ code: lines, ...row }) => ({ ...row, ...(lines ? { more: () => <CodeBlocks code={code} /> } : {}) }))} />{stylesTip(proposal, undone)}</div>
  </div>
}

/** Elevation tokens made from the code's own shadows (sc-change-elevation): drawn as the Elevation page draws them */
export const shadowNames = (proposal: Proposal) => !proposal.origin && !proposal.revertOf && !proposal.revised && proposal.rationale.startsWith('box-shadow is written out in ') && proposal.changes.every(c => c.kind === 'code' || c.kind === 'token' && c.value?.type === 'shadow')
export function ShadowsBody({ proposal }: { proposal: Proposal }) {
  const shadow = (id: string) => { const token = proposal.changes.find(c => c.kind === 'token' && c.id === id); return token?.kind === 'token' && token.value ? { css: cssValue(token.value), text: shadowText(token.value.value) } : { css: '', text: '' } }
  const applied = proposal.status === 'applied', ids = proposal.changes.flatMap(c => c.kind === 'token' ? [c.id] : []), code = proposal.changes.filter(c => c.kind === 'code' && c.value), one = ids.length === 1
  const places = Number(/written out in ([\d,]+) place/.exec(proposal.rationale)?.[1].replaceAll(',', '') ?? 0), sheet = code.find(c => c.kind === 'code' && c.value?.edits.some(e => e.after.includes('--')))?.id
  return <div className="cp">
    <div className="blk"><div className="why">The {one ? 'shadow' : ids.length + ' shadows'} in your code {applied ? one ? 'has a name now' : 'have names now' : one ? 'gets a name' : 'get names'}{one ? '' : ', from the softest to the strongest'}. Nothing {applied ? 'changed' : 'changes'} on screen.</div></div>
    <div className="blk"><h2 className="s">New {one ? 'name' : 'names'}<small>{ids.length}</small></h2><div className="ovg2">{ids.map(id => <Tile key={id} shows={<span className="cpshd" style={{ boxShadow: shadow(id).css }} />} name={id} sub={shadow(id).text} />)}</div></div>
    <div className="blk"><OpenRows rows={[{ key: 'files', icon: 'file-code', title: plural(places, 'place') + (applied ? ' changed' : places === 1 ? ' changes' : ' change'), sub: 'Each reads its name' + (sheet ? ' from ' + sheet : ''), more: () => <CodeBlocks code={code} /> }]} />{stylesTip(proposal)}</div>
  </div>
}
