// The Color Overview of an imported or Library system (D072, D093; PRD d072-lossless-import section 3; sc-library-color,
// sc-library-color-tailwind). Sections are the store's own groups in store order; ramps sit on a grid under their step
// numbers; the groups the source labels semantic (or every group, when the source labels none) are Sample | Name | Value
// tables; every other labeled group is one line. A system built on Declar's own roles keeps sc-color's cards (areas.tsx).
import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { resolveToken, tokenValue, type System, type Token } from '../../shared/system.ts'
import { contrastRatio, pageGround, roleOf, toRgba } from '../../shared/contrast.ts'
import { Icon } from './icons.tsx'
import { css, plural } from './model.ts'
import { copy } from './areas-parts.tsx'

type Entry = [string, Token]
// Which layout (build questions 14 Dec 17:00, 1): a system Declar built on its own roles (Starter, a fresh or drafted system)
// keeps sc-color's cards; an imported or Library system is drawn here. An import is what keeps its source: the source's order
// (D072), values kept as written, or its tokens' own extensions (Figma ids, Primer's groups)
export const imported = (system: System) => !!system.order?.length || Object.keys(system.unread ?? {}).length > 0
  || Object.values(system.tokens).some(token => token.extensions && Object.keys(token.extensions).length > 0)

type Figma = { group?: unknown; scopes?: unknown; collection?: unknown }
const ext = (token: Token, name: string) => token.extensions?.[name] as Figma | undefined
// The group the store records: Primer's Figma group verbatim, a Figma import's collection; else none
const labelOf = (token: Token) => {
  const primer = ext(token, 'org.primer.figma')?.group, figma = ext(token, 'org.declar.figma')?.collection
  return typeof primer === 'string' && primer.trim() ? primer.trim() : typeof figma === 'string' && figma.trim() ? figma.trim() : ''
}
// Ramp rule (PRD 3): a last path segment that is a number is a step, keyed by the segment before it (base.color.blue.5 is
// "blue" under base.color); a last segment ending in -number is one too (Tailwind's color.red-50 is "red" under color)
type Place = { parent: string; name: string; step?: number }
function placeOf(key: string): Place {
  const segments = key.split('.'), last = segments[segments.length - 1]
  if (/^\d+$/.test(last) && segments.length > 2) return { parent: segments.slice(0, -2).join('.'), name: segments[segments.length - 2], step: Number(last) }
  const dashed = /^(.+)-(\d+)$/.exec(last)
  if (dashed && segments.length > 1) return { parent: segments.slice(0, -1).join('.'), name: dashed[1], step: Number(dashed[2]) }
  return { parent: segments.slice(0, -1).join('.'), name: last }
}
const groupBy = <T,>(items: T[], by: (item: T) => string) => {
  const out = new Map<string, T[]>()
  for (const item of items) { const key = by(item); out.set(key, [...(out.get(key) ?? []), item]) }
  return out
}
const hexText = (text: string) => /^#[0-9a-f]{6,8}$/i.test(text) ? text.toUpperCase() : text

export function ColorSections({ system, entries, mode, onEntry, onTokens }: {
  system: System; entries: Entry[]; mode?: string; onEntry: (key: string) => void; onTokens: () => void
}) {
  const [copied, setCopied] = useState('')
  const timer = useRef<number>(0)
  const grab = (id: string, text: string) => { copy(text); setCopied(id); clearTimeout(timer.current); timer.current = window.setTimeout(() => setCopied(''), 1200) }
  const ground = pageGround(system, mode)
  const groundCss = `rgb(${ground.slice(0, 3).map(c => Math.round(c * 255)).join(' ')})`
  // Translucent colors are drawn over the system's own page for the mode shown
  const fill = (key: string) => { const color = css(system, key, mode); return `linear-gradient(${color}, ${color}), ${groundCss}` }
  // The value in the mode shown, as hex (#RRGGBB, #RRGGBBAA when translucent), as Primer's own color page writes it
  const valueOf = (key: string) => {
    try {
      const token = resolveToken(system.tokens, key, mode), rgba = toRgba(token.value as never)
      if (!rgba) return hexText(tokenValue(token, mode))
      const byte = (c: number) => Math.round(c * 255).toString(16).padStart(2, '0')
      return ('#' + rgba.slice(0, 3).map(byte).join('') + (rgba[3] < 1 ? byte(rgba[3]) : '')).toUpperCase()
    } catch { return '' }
  }
  const nameOf = (key: string) => system.tokens[key]?.name ?? key

  const live = entries.filter(([, token]) => !token.deprecated)
  const deprecated = entries.length - live.length
  const labeled = live.some(([, token]) => labelOf(token))
  // A key with no group (no dot) is under Other, as on every area page
  const sections = groupBy(live, ([key, token]) => labelOf(token) || (key.includes('.') ? key.split('.')[0] : 'Other'))
  // A group's sub-groups: the first id segment after the section's own prefix (bgColor, ansi, button)
  const subOf = (section: string, key: string) => { const segments = key.split('.'); return segments[0] === section && segments.length > 2 ? segments[1] : segments[0] }

  const ramps = (list: Entry[]) => {
    const parents = groupBy(list, ([key]) => placeOf(key).parent)
    // Every ramp in a section keeps the widest one's columns, so steps line up across ramps (sc-library-color, sc-phone-library-color)
    const stepsOf = (items: Entry[]) => new Set(items.map(([key]) => placeOf(key).step).filter(step => step !== undefined)).size
    const width = Math.max(1, ...[...parents.values()].map(stepsOf))
    return [...parents].map(([parent, items]) => {
      const placed = items.map(([key]) => ({ key, ...placeOf(key) }))
      const steps = [...new Set(placed.filter(item => item.step !== undefined).map(item => item.step!))].sort((a, b) => a - b)
      const rows = groupBy(placed.filter(item => item.step !== undefined), item => item.name)
      const singles = placed.filter(item => item.step === undefined)
      const n = width, pad = (key: string) => Array.from({ length: n - steps.length }, (_, i) => <span key={key + '-pad' + i} />)
      const swatch = (key: string) => <i key={key} style={{ background: fill(key) }} data-v={valueOf(key)} title={nameOf(key) + ' · ' + valueOf(key)} role="button" tabIndex={0}
        aria-label={'Add ' + nameOf(key) + ' to the message'} onClick={() => onEntry('token:' + key)} onKeyDown={event => { if (event.key === 'Enter') onEntry('token:' + key) }} />
      const cells = [<span key="c" />, ...steps.map(step => <span className="hd" key={'h' + step}>{step}</span>), ...pad('h')]
      for (const [name, row] of rows) {
        cells.push(<span className="nm" key={'n' + name}>{name}</span>)
        // A step the group uses and this row lacks is an empty hairline square (sc-color-ramps-partial)
        for (const step of steps) { const at = row.find(item => item.step === step); cells.push(at ? swatch(at.key) : <i key={name + step} data-empty="" title="No token at this step" />) }
        cells.push(...pad('r' + name))
      }
      // A parent path's single colors: stacked under the ramps, one per row, one swatch under the first step
      for (const single of singles) {
        cells.push(<span className="nm" key={'s' + single.key}>{single.name}</span>, swatch(single.key))
        for (let i = 1; i < n; i++) cells.push(<span key={single.key + i} />)
      }
      return { parent, count: items.length, grid: <div className="rpw xscr" key={parent}><div className="rp" style={{ '--n': n } as CSSProperties}>{cells}</div></div> }
    })
  }

  const scopes = (token: Token) => {
    const list = ext(token, 'org.primer.figma')?.scopes ?? ext(token, 'com.figma')?.scopes ?? token.extensions?.['com.figma.scopes']
    return Array.isArray(list) ? list.join(' ') : ''
  }
  // "Aa" too faint on the page (under 1.5:1) sits on the system's default text color (PRD 3: fgColor-default)
  const rgbaOf = (key: string) => { try { return toRgba(resolveToken(system.tokens, key, mode).value as never) } catch { return undefined } }
  const ink = entries.filter(([key, token]) => roleOf(key, token) === 'text' && /(^|\.)default$/i.test(key)).map(([key]) => key)
    .sort((a, b) => contrastRatio(rgbaOf(b) ?? ground, ground) - contrastRatio(rgbaOf(a) ?? ground, ground))[0]
  const onTile = ink ? css(system, ink, mode) : (ground[0] + ground[1] + ground[2]) / 3 > .5 ? '#1F2328' : '#F0F6FC'
  const table = (list: Entry[]) => <div className="ctb">
    <div className="cth"><span>Sample</span><span>Name</span><span>Value</span></div>
    {list.map(([key, token]) => {
      const scope = scopes(token), value = valueOf(key), color = css(system, key, mode)
      const kind = /fg|text/i.test(scope) ? 'st' : /border|stroke/i.test(scope) ? 'sb' : 'sf'
      const rgba = toRgba(resolveToken(system.tokens, key, mode).value as never)
      const faint = kind === 'st' && rgba && contrastRatio(rgba, ground) < 1.5
      return <div className="ctr" key={key}>
        <i className={'s ' + kind + (faint ? ' on' : '')} style={kind === 'sf' ? { background: fill(key) } : kind === 'sb' ? { boxShadow: `inset 0 0 0 2px ${color}` } : faint ? { color, background: onTile } : { color }}>{kind === 'st' ? 'Aa' : null}</i>
        <button type="button" className={'cy nmb' + (copied === 'n:' + key ? ' ok' : '')} title="Copy name" onClick={() => grab('n:' + key, nameOf(key))}><span>{nameOf(key)}</span><span className="cp"><Icon name="copy" size={14} /></span></button>
        <button type="button" className={'cy hx' + (copied === 'v:' + key ? ' ok' : '')} title="Copy value" onClick={() => grab('v:' + key, value)}><span>{value}</span><span className="cp"><Icon name="copy" size={14} /></span></button>
      </div>
    })}
  </div>

  const blocks: ReactNode[] = [], lines: ReactNode[] = []
  for (const [section, list] of sections) {
    const hasRamp = list.some(([key]) => placeOf(key).step !== undefined)
    // A group the source labels, other than semantic, is one line whatever its names hold (component, syntax)
    const sourceLabeled = list.some(([, token]) => labelOf(token) === section)
    if (hasRamp && !(sourceLabeled && section !== 'semantic')) {
      const parents = ramps(list)
      blocks.push(<section className="nz-sec" key={section}><div className="nz-h">{section}<small>{list.length.toLocaleString('en-US')}</small></div>
        {parents.length > 1 ? parents.map(part => <div className="nz-g" key={part.parent}><div className="nz-h2">{part.parent.split('.').join('-')}<small>{part.count}</small></div>{part.grid}</div>)
          : parents.map(part => part.grid)}</section>)
    } else if (section === 'semantic' || !labeled) {
      const subs = section === 'Other' ? new Map([['Other', list]]) : groupBy(list, ([key]) => subOf(section, key))
      blocks.push(<section className="nz-sec" key={section}><div className="nz-h">{section}<small>{list.length.toLocaleString('en-US')}</small></div>
        {[...subs].map(([sub, items]) => <div className="nz-g" key={sub}>{(subs.size > 1 || sub !== section) && <div className="nz-h2">{sub}<small>{items.length}</small></div>}<div className="xscr">{table(items)}</div></div>)}</section>)
    } else {
      const subs = [...groupBy(list, ([key]) => key.split('.')[0]).keys()]
      const named = subs.length > 4 ? subs.slice(0, 4).join(', ') + ' and ' + (subs.length - 4) + ' more' : subs.join(', ')
      lines.push(<a className="oln" key={section} href="#" onClick={event => { event.preventDefault(); onTokens() }}><b>{section}</b><span className="c">{plural(list.length, 'color')}</span><span className="ex">{named}</span><span className="cx">{plural(list.length, 'color')} · {named}</span><em>View in Tokens</em></a>)
    }
  }
  return <div className="nz">
    {blocks}
    {(lines.length > 0 || deprecated > 0) && <section className="nz-sec ol">{lines}
      {deprecated > 0 && <div className="dl">{deprecated.toLocaleString('en-US')} deprecated, not shown · <a href="#" onClick={event => { event.preventDefault(); onTokens() }}>View in Tokens</a></div>}</section>}
  </div>
}
