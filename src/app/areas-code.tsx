// What the code writes out under an area with no tokens yet (D053; design elevation_page, motion_page, radius_page):
// one line saying so, then a quiet tile for each value with its selector and line. Nothing here is invented: every tile is a
// declaration the repo's stylesheets hold, read by Check's own scanner (shared/check.ts codeValues).
import type { CSSProperties } from 'react'
import type { CodeBorder, CodeMotion, CodeShadow, CodeValues } from '../../shared/check.ts'
import { Icon } from './icons.tsx'
import { whereOf } from './code.ts'
import { plural } from './model.ts'

// "no", "one", "2": how the design writes a count inside a sentence
const count = (n: number, one: string, many = one + 's') => (n === 0 ? 'no' : n === 1 ? 'one' : String(n)) + ' ' + (n === 1 ? one : many)

// The app's one empty pattern (d-empty): a mark, one line, the one action that fills it ("Make tokens from them" drafts one change, D055).
export function EmptyRow({ icon, text, action, onAction, busy }: { icon: string; text: string; action?: string; onAction?: () => void; busy?: boolean }) {
  return <div className="d-empty ee" style={{ alignItems: 'center', padding: '12px 12px 12px 16px' }}><Icon name={icon} style={{ margin: 0 }} /><span>{text}</span><span className="sp" style={{ flex: 1 }} />
    {action && <button className="d-btn on-window" disabled={busy || !onAction} onClick={onAction}>{action}</button>}</div>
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
  return shadows.length ? 'No elevation tokens yet. ' + whereOf(shadows) + ' writes out ' + plural(shadows.length, 'shadow') + '.' : 'No elevation tokens yet.'
}
export function ShadowTiles({ shadows }: { shadows: CodeShadow[] }) {
  if (!shadows.length) return null
  return <Tiles title={'Shadows in ' + whereOf(shadows)} n={shadows.length}>{shadows.map(item =>
    <Tile key={item.file + item.line + item.value} name={item.selector} small={item.value + ' · ' + at(item, shadows, item.line)}><span className="shv" style={{ boxShadow: item.value }} /></Tile>)}</Tiles>
}

export function motionEmpty(motion: CodeMotion[]) {
  const animations = motion.filter(item => item.kind === 'animation').length, transitions = motion.filter(item => item.kind === 'transition').length
  if (!animations && !transitions) return 'No motion tokens yet.'
  return 'No motion tokens yet. ' + whereOf(motion) + ' has ' + count(animations, 'animation') + ' and ' + count(transitions, 'transition') + '.'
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
  borders.length ? 'No border tokens yet. ' + whereOf(files) + ' writes out ' + places + ' borders and outlines.' : ''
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
