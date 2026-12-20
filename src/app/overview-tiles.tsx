// The Overview's tiles (sc-overview-tiles, version 7, card 20 Dec). After six drawn versions missed, the maintainer picked a
// reference on a card: Vercel Geist's overview cards. Every tile copies that grammar with the system's real values: hairlines,
// dashed construction lines, the value drawn precisely, color only where the content is color, no illustration. The values come
// from the system's tokens, or, for an area with none, from the code (D118). Class names are og-, so they meet nothing else.

import type { CSSProperties, ReactNode } from 'react'
import { inkOn, pick, spread } from './overview-values.ts'

const vars = (v: Record<string, string | number>) => v as CSSProperties

/** Color: Geist's pills, an outlined capsule per color with the color as a bar inside. */
export function ColorTile({ colors }: { colors: string[] }) {
  return <span className="og og-pills" data-tile="color">{colors.slice(0, 8).map((c, i) => <i key={i} style={vars({ '--c': c })} />)}</span>
}

/** Typography: Geist's dashed cells, each style set in itself, at most 17px so four fit. */
export function TypeTile({ styles }: { styles: { label: string; font: CSSProperties }[] }) {
  return <span className="og og-cells" data-tile="typography">{styles.slice(0, 4).map(s => <span key={s.label} style={s.font} title={s.label}>{s.label}</span>)}</span>
}

/** Spacing: a bar per value, twice its size up to 72, the value beside it. */
export function SpaceTile({ values }: { values: { v: number; label: string }[] }) {
  return <span className="og og-space" data-tile="spacing">{values.map(r => <span key={r.label}><i style={{ width: Math.max(4, Math.min(r.v * 2, 72)) }} /><em>{r.label}</em></span>)}</span>
}

/** Radius: the round corner over the square one, dashed, the value under it. */
export function RadiusTile({ radii }: { radii: number[] }) {
  return <span className="og og-rd" data-tile="radius">{radii.slice(0, 3).map(r => <span key={r}><u style={vars({ '--r': r + 'px' })} /><em>{r}</em></span>)}</span>
}

/** Elevation: the card with the system's shadow, its box dashed. */
export function ElevationTile({ shadow }: { shadow: string }) {
  return <span className="og og-el" data-tile="elevation"><i style={vars({ '--sh': shadow })} /></span>
}

/** Motion: the easing on its dashed grid with its handles, the durations on a time axis under it. */
export function MotionTile({ durations, bezier = [0, 0, 0.58, 1] }: { durations: number[]; bezier?: number[] }) {
  const shown = pick([...new Set(durations)].sort((a, b) => a - b), 4)
  const max = Math.max(...shown, 1)
  // Every duration keeps its tick; a label too close to the next one (under 32px on the 176px axis) is left off, the last kept
  // (the last label sits right-aligned on its tick, about 44px wide; the others centered, about 32px wide)
  const at = shown.map(ms => ms / max * 176), labeled = new Set<number>([shown.length - 1])
  let edge = at[shown.length - 1] - 48
  for (let i = shown.length - 2; i >= 0; i--) if (at[i] + 16 <= edge) { labeled.add(i); edge = at[i] - 20 }
  const [x1, y1, x2, y2] = bezier
  const X = (x: number) => 1 + x * 174, Y = (y: number) => 71 - y * 70
  return <span className="og og-mo" data-tile="motion">
    <svg width="176" height="72" viewBox="0 0 176 72" fill="none" aria-hidden="true">
      <g stroke="var(--line)" strokeDasharray="2 3"><path d="M0.5 0v72M44 0v72M88 0v72M132 0v72M175.5 0v72M0 0.5h176M0 36h176M0 71.5h176" /></g>
      <g stroke="var(--ink-3)" strokeDasharray="2 2"><path d={`M1 71L${X(x1)} ${Y(y1)}M175 1L${X(x2)} ${Y(y2)}`} /></g>
      <path d={`M1 71C${X(x1)} ${Y(y1)} ${X(x2)} ${Y(y2)} 175 1`} stroke="var(--ink)" strokeWidth="1.5" />
      <circle cx={X(x1)} cy={Y(y1)} r="2.5" fill="var(--window)" stroke="var(--ink-3)" /><circle cx={X(x2)} cy={Y(y2)} r="2.5" fill="var(--window)" stroke="var(--ink-3)" />
      <circle cx="1" cy="71" r="3" fill="var(--ink)" /><circle cx="175" cy="1" r="3" fill="var(--ink)" />
    </svg>
    <span className="og-ax">{shown.map((ms, i) => <em key={ms} style={{ left: ms / max * 100 + '%' }}>{labeled.has(i) ? ms + (i === shown.length - 1 ? 'ms' : '') : ''}</em>)}</span>
  </span>
}

/** Layout: the page with its twelve columns, the breakpoints under it. */
export function LayoutTile({ breakpoints }: { breakpoints: { name: string; px: number }[] }) {
  const shown = pick([...new Map(breakpoints.filter(b => b.px > 0).map(b => [b.px, b])).values()].sort((a, b) => a.px - b.px), 4)
  return <span className="og og-ly" data-tile="layout"><span className="og-pg">{Array.from({ length: 12 }, (_, i) => <i key={i} />)}</span>
    <span className="og-bp">{shown.map(b => <em key={b.px}>{b.px}</em>)}</span></span>
}

/** Z-index: sheets stacked, each numbered, the top one outlined. */
export function ZTile({ layers }: { layers: number[] }) {
  const shown = spread([...new Set(layers)].sort((a, b) => a - b))
  return <span className="og og-zi" data-tile="z-index">{shown.map((z, k) => <i key={z} style={{ left: k * 36, top: 44 - k * 22 }}>{z}</i>)}</span>
}

/** Opacity: Geist's pills, ink at each step, the step under it. */
export function OpacityTile({ steps }: { steps: number[] }) {
  const shown = spread([...new Set(steps)].sort((a, b) => a - b))
  return <span className="og og-op" data-tile="opacity">{shown.map(v => <span key={v}><i style={vars({ '--o': Math.max(v, 0.08) })} /><em>{String(+v.toFixed(2))}</em></span>)}</span>
}

/** Other: Geist's cells, the value large, its name under it; the fourth cell counts the rest. */
export function OtherTile({ rows, total }: { rows: { name: string; value: string; color?: string }[]; total: number }) {
  const cells: ReactNode[] = rows.slice(0, total > 4 ? 3 : 4).map(r => <span key={r.name} title={r.name}><strong>{r.color && <i style={vars({ '--c': r.color })} />}{r.value}</strong><small>{r.name}</small></span>)
  if (total > 4) cells.push(<span key="more"><strong>+{total - 3}</strong><small>more</small></span>)
  return <span className="og og-cells og-vals" data-tile="other">{cells}</span>
}

/** Components: the system's real controls, its primary button, a quiet one and a field. */
export function ComponentsTile({ primary, ink }: { primary: string; ink: string }) {
  return <span className="og og-cp" data-tile="components"><span className="og-r"><span className="og-btn" style={{ background: primary, color: inkOn(primary) }}>Save changes</span><span className="og-cmd" style={{ color: ink }}>Cancel</span></span>
    <span className="og-r"><span className="og-fld"><span>Label</span><span>Value</span></span></span></span>
}

/** Guidelines: the list, numbered, with dashed rules. */
export function GuidelinesTile({ names }: { names: string[] }) {
  return <span className="og og-gl" data-tile="guidelines">{names.slice(0, 4).map((g, i) => <span key={g}><em>{String(i + 1).padStart(2, '0')}</em>{g}</span>)}</span>
}

/** Screens: a page skeleton in hairlines, a second page behind it (20 Dec: "skeleton-related, minimal, intuitive"). */
export function ScreensTile() {
  return <span className="og og-sc" data-tile="screens"><i /><span><nav><b /><b /><b /><b /></nav><main><b /><u /><s><i /><i /><i /></s></main></span></span>
}
