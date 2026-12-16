// 4.12 previews: what a new token looks like beside the tokens it sits between (build questions 16 Dec 17:25, 19:25, 19:45,
// 19:55, 20:05), and the Elevation and Motion tiles (sc-elevation-tokens, sc-motion-tokens): a white card with the shadow,
// and the same card moving across its lane with the duration and easing, pausing at the ends, still under reduced motion.
import { useRef, type CSSProperties } from 'react'
import { shadowText } from '../../shared/changes.ts'
import { cssValue, resolveToken, type System } from '../../shared/system.ts'
import { valueText } from '../../shared/tokens.ts'
import { cx } from './shell.tsx'

export type Shown = { key: string; text: string; px?: number; css?: string; fresh?: boolean }
const px = (value: unknown) => { const v = value as { value?: number; unit?: string } | undefined; return typeof v?.value === 'number' ? v.value * (v.unit === 'rem' ? 16 : 1) : undefined }
const resolved = (system: System, key: string) => { try { return resolveToken(system.tokens, key) } catch { return undefined } }

/** The new token and its nearest neighbors by value: one below, one above, fewer at the ends (19:25) */
export function neighbors(list: Shown[], fresh: Shown): Shown[] {
  if (fresh.px === undefined) return [fresh]
  const others = list.filter(item => item.px !== undefined && item.key !== fresh.key).sort((a, b) => a.px! - b.px!)
  const below = others.filter(item => item.px! <= fresh.px!).at(-1), above = others.find(item => item.px! > fresh.px!)
  return [below, fresh, above].filter((item): item is Shown => !!item)
}
/** Sizes in an area, each resolved to px */
export function sizes(system: System, keys: string[]): Shown[] {
  return keys.flatMap(key => { const t = resolved(system, key); const n = t && px(t.value); return n === undefined ? [] : [{ key, px: n, text: valueText('dimension', t!.value, k => k) }] })
}

export function SpacingBars({ items }: { items: Shown[] }) {
  const most = Math.max(...items.map(item => item.px ?? 0), 1)
  return <div className="nbr">{items.map(item => <div className={cx('nb', item.fresh && 'on')} key={item.key}><span>{item.key}</span><span>{item.text}</span>
    <span className="bar" style={{ width: (100 * (item.px ?? 0) / most).toFixed(1) + '%' }} /></div>)}</div>
}
export function RadiusTiles({ items }: { items: Shown[] }) {
  return <div className="nrt">{items.map(item => <div className={cx('nr', item.fresh && 'on')} key={item.key}><span className="box" style={{ borderRadius: (item.px ?? 0) + 'px' }} />
    <span className="n">{item.key}</span><small>{item.text}</small></div>)}</div>
}
export function BorderLines({ items }: { items: Shown[] }) {
  return <div className="nbr">{items.map(item => <div className={cx('nb', item.fresh && 'on')} key={item.key}><span>{item.key}</span><span>{item.text}</span>
    <span className="ln" style={{ borderTopWidth: (item.px ?? 0) + 'px' }} /></div>)}</div>
}

/** An elevation tile: the white card with the shadow (sc-elevation-tokens) */
export const ShadowCard = ({ shadow }: { shadow: string }) => <span className="shc" style={{ boxShadow: shadow }} />
/** A motion tile: the card runs its lane over the duration with the easing, pausing at each end (20:05). The keyframes hold
 *  15% at each end, so the whole run is the duration / 0.7. */
export function MotionCard({ seconds, easing }: { seconds: number; easing: string }) {
  return <span className="mvt" style={{ '--t': (seconds / 0.7).toFixed(2) + 's', '--e': easing } as CSSProperties}><i /></span>
}
export function Tile({ name, small, children }: { name: string; small: string; children: React.ReactNode }) {
  return <div className="ovk"><div className="t">{children}</div><b title={name}>{name}</b><small title={small}>{small}</small></div>
}

/** A token's shadow as CSS, and as the frames write it */
export function shadowOf(system: System, key: string) {
  const token = system.tokens[key]
  try { return { css: cssValue(resolveToken(system.tokens, key)), text: shadowText(token.value) } } catch { return undefined }
}
/** A duration in seconds, and an easing as CSS */
export const secondsOf = (value: unknown) => { const v = value as { value: number; unit: string }; return v.unit === 's' ? v.value : v.value / 1000 }
export const easingCss = (value: unknown) => { const [a, b, c, d] = value as number[]; return a === 0 && b === 0 && c === 1 && d === 1 ? 'linear' : 'cubic-bezier(' + [a, b, c, d].join(', ') + ')' }
export function motionOf(system: System, key: string): { seconds?: number; easing?: string; text: string } | undefined {
  const t = resolved(system, key)
  if (!t) return undefined
  if (t.type === 'duration') return { seconds: secondsOf(t.value), text: valueText('duration', t.value, k => k) }
  if (t.type === 'cubicBezier') return { easing: easingCss(t.value), text: easingCss(t.value) }
  return undefined
}
/** The system's duration: an easing plays at it, so only the easing differs (sc-motion-add) */
export function systemDuration(system: System): { key: string; seconds: number; text: string } | undefined {
  for (const [key, token] of Object.entries(system.tokens)) if (token.type === 'duration') { const m = motionOf(system, key); if (m?.seconds !== undefined) return { key, seconds: m.seconds, text: m.text } }
  return undefined
}

// ---------- The easing editor (19:55): a 96px box with the curve and two handles; X stays 0 to 1, Y may leave the box
export function BezierEditor({ value, onChange }: { value: number[]; onChange: (value: number[]) => void }) {
  const svg = useRef<SVGSVGElement>(null)
  const [x1, y1, x2, y2] = value
  const at = (x: number, y: number) => [14 + x * 96, 110 - y * 96]
  const [p1, p2] = [at(x1, y1), at(x2, y2)]
  const r = (n: number) => Math.round(n * 100) / 100
  const drag = (handle: 0 | 1) => (event: React.PointerEvent) => {
    event.preventDefault()
    const box = svg.current!.getBoundingClientRect()
    const move = (e: PointerEvent) => {
      const x = r(Math.min(1, Math.max(0, (e.clientX - box.left - 14) / 96))), y = r(Math.min(2, Math.max(-1, (box.top + 110 - e.clientY) / 96)))
      onChange(handle === 0 ? [x, y, value[2], value[3]] : [value[0], value[1], x, y])
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  const f = (n: number) => n.toFixed(1)
  return <div className="bzw"><svg ref={svg} width="124" height="124" viewBox="0 0 124 124" aria-label="Curve" role="img">
    <rect x="14" y="14" width="96" height="96" fill="none" stroke="var(--line)" />
    <path d={'M14.0 110.0 L' + f(p1[0]) + ' ' + f(p1[1]) + ' M110.0 14.0 L' + f(p2[0]) + ' ' + f(p2[1])} stroke="var(--ink-3)" strokeWidth="1" />
    <path d={'M14.0 110.0 C' + f(p1[0]) + ' ' + f(p1[1]) + ' ' + f(p2[0]) + ' ' + f(p2[1]) + ' 110.0 14.0'} stroke="var(--ink)" strokeWidth="2" fill="none" />
    {[p1, p2].map((p, i) => <circle key={i} className="bzh" data-handle={i + 1} cx={f(p[0])} cy={f(p[1])} r="6" fill="var(--object)" stroke="var(--ink)" strokeWidth="1.5" onPointerDown={drag(i as 0 | 1)} />)}
  </svg></div>
}
export const curves: [string, string, number[] | undefined][] = [['linear', 'Linear', [0, 0, 1, 1]], ['in', 'Ease in', [0.42, 0, 1, 1]], ['out', 'Ease out', [0, 0, 0.58, 1]], ['inout', 'Ease in and out', [0.42, 0, 0.58, 1]], ['custom', 'Custom bezier', undefined]]
export const curveOf = (value: number[]) => curves.find(([, , v]) => v && v.every((n, i) => n === value[i]))?.[0] ?? 'custom'
