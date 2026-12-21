// What the code writes out under an area with no tokens yet (D053; design elevation_page, motion_page, radius_page):
// one line saying so, then a quiet tile for each value with its selector and line. Nothing here is invented: every tile is a
// declaration the repo's stylesheets hold, read by Check's own scanner (shared/check.ts codeValues).
import type { CSSProperties } from 'react'
import type { CodeBorder, CodeMotion, CodeShadow, CodeValues } from '../../shared/check.ts'
import { Icon } from './icons.tsx'
import { useCompact } from './shell.tsx'
import { whereOf } from './code.ts'
import { plural } from './model.ts'


// The app's one empty pattern (d-empty): a mark, its words, the one action that fills it ("Make tokens from them" drafts one change, D055).
// A part whose code holds values says so as a count, with "Not tokens yet" under it, one line each at every width, and the action
// as the primary button; on a phone the button reads "Make tokens" (design sc-std-*, 21 Dec: one row everywhere)
export function EmptyRow({ icon, text, title, action, onAction, busy }: { icon: string; text?: string; title?: string; action?: string; onAction?: () => void; busy?: boolean }) {
  const compact = useCompact()
  const make = action === 'Make tokens from them'
  return <div className="d-empty" style={{ padding: '12px 12px 12px 16px' }}><Icon name={icon} />
    {title ? <span className="tx"><b title={title}>{title}</b><small>Not tokens yet</small></span> : <span>{text}</span>}<span className="sp" style={{ flex: 1 }} />
    {action && <button className={'d-btn ' + (make ? 'primary' : 'on-window')} aria-label={make && compact ? action : undefined} disabled={busy || !onAction} onClick={onAction}>{make && compact ? 'Make tokens' : action}</button>}</div>
}

function Tiles({ title, n, children }: { title: string; n: number; children: React.ReactNode }) {
  return <><h2 className="ovs">{title}<small>{n}</small></h2><div className="ovg2">{children}</div></>
}
const Tile = ({ name, small, children }: { name: string; small: string; children: React.ReactNode }) =>
  <div className="ovk"><div className="t">{children}</div><b title={name}>{name}</b><small title={small}>{small}</small></div>
const at = (item: { file: string }, items: { file: string }[], line: number | string) => (whereOf(items) === 'the code' ? item.file + ' ' : '') + 'line ' + line

export const shadowsIn = (code?: CodeValues) => code?.shadows ?? []
export const motionIn = (code?: CodeValues) => (code?.motion ?? []).filter(item => item.kind !== 'reduced')

export function elevationEmpty(shadows: CodeShadow[]) {
  return plural(shadows.length, 'shadow')
}
export function ShadowTiles({ shadows }: { shadows: CodeShadow[] }) {
  if (!shadows.length) return null
  return <Tiles title={'Shadows in ' + whereOf(shadows)} n={shadows.length}>{shadows.map(item =>
    <Tile key={item.file + item.line + item.value} name={item.selector} small={item.value + ' · ' + at(item, shadows, item.line)}><span className="shv" style={{ boxShadow: item.value }} /></Tile>)}</Tiles>
}

export function motionEmpty(motion: CodeMotion[]) {
  const animations = motion.filter(item => item.kind === 'animation').length, transitions = motion.filter(item => item.kind === 'transition').length
  return [animations && plural(animations, 'animation'), transitions && plural(transitions, 'transition')].filter(Boolean).join(', ')
}
export function MotionTiles({ motion }: { motion: CodeMotion[] }) {
  if (!motion.length) return null
  return <Tiles title={'Motion in ' + whereOf(motion)} n={motion.length}>{motion.map(item => {
    const spinner = item.kind === 'animation' && /\bspin\b/.test(item.value) && /\binfinite\b/.test(item.value)
    const mark = item.kind === 'reduced' ? <span style={{ color: 'var(--ink-3)', display: 'inline-flex' }}><Icon name="pause-circle" size={28} /></span>
      : spinner ? <span className="spn0" /> : <span style={{ color: 'var(--ink-3)', display: 'inline-flex' }}><Icon name="wave-sine" size={28} /></span>
    const name = item.kind === 'reduced' ? 'Reduce motion' : item.selector
    const what = item.kind === 'reduced' ? 'the prefers-reduced-motion rule' : item.detail || item.value
    return <Tile key={item.kind + item.file + item.line + item.value} name={name} small={what + ' · ' + at(item, motion, item.line)}>{mark}</Tile>
  })}</Tiles>
}

// A border as a specimen: a hairline is the system's own, any other style is drawn as written
function borderStyle(border: CodeBorder): CSSProperties {
  const w = border.width
  if (border.style === 'outline') return { outline: w + 'px solid var(--ink-2)', outlineOffset: /offset (\d*\.?\d+)px/.exec(border.id)?.[1] ? /offset (\d*\.?\d+)px/.exec(border.id)![1] + 'px' : 0 }
  if (border.style === 'solid') return { boxShadow: 'inset 0 0 0 ' + w + 'px var(--ink-4)' }
  return { border: w + 'px ' + border.style + ' var(--ink-4)', boxSizing: 'border-box' }
}
export const bordersEmpty = (borders: CodeBorder[], places: number, files: { file: string }[]) =>
  borders.length && files.length ? plural(places, 'border') : ''
export function borderNote(border: CodeBorder) {
  const lines = border.places <= 3 ? border.selectors.join(', ') + ' · line ' + border.lines.join(', ')
    : border.places + ' places' + (border.color ? ', ' + (border.color.count === border.places ? 'all ' : border.color.count + ' of them ') + border.color.value : '') + ' · line ' + border.first.line + ' first'
  return lines
}
export function BorderTiles({ borders, where }: { borders: CodeBorder[]; where: string }) {
  if (!borders.length) return null
  return <Tiles title={'Borders in ' + where} n={borders.length}>{borders.map(border =>
    <Tile key={border.id} name={border.title} small={borderNote(border)}><span style={{ display: 'block', width: 96, height: 64, borderRadius: 10, background: 'var(--object)', ...borderStyle(border) }} /></Tile>)}</Tiles>
}
