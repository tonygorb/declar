// The specimens the area pages draw for a token, as small pieces the change page reuses on its Now/After stage (D056): the same box, bar, corner,
// duration bar and easing curve in both places, so a value reads the same wherever it appears.
import type { CSSProperties } from 'react'

const block: CSSProperties = { display: 'block' }

/** Elevation: a card that carries the shadow. `big` is the one a stage draws; the table draws it small. */
export const ShadowSpecimen = ({ css, big }: { css: string; big?: boolean }) =>
  <span style={{ ...block, width: big ? 96 : 40, height: big ? 64 : 28, borderRadius: big ? 10 : 6, background: 'var(--object)', boxShadow: css }} />

/** Spacing: a bar three pixels long for each pixel, at most `max` wide (the column's width). */
export const SpacingBar = ({ px, max = 320 }: { px: number; max?: number }) =>
  <span className="sp-bar" style={{ ...block, width: Math.min(px * 3, max), maxWidth: '100%' }} />

/** Radius: a corner of that radius. */
export const RadiusCorner = ({ px, size = 28 }: { px: number; size?: number }) =>
  <span style={{ ...block, width: size, height: size, borderRadius: px, background: 'var(--inset)', boxShadow: 'inset 0 0 0 1px var(--ink-4)' }} />

/** A line as wide as a radius or border width is thick (Radius and borders' own bar). */
export const WidthBar = ({ px }: { px: number }) => <span style={{ ...block, width: 96, height: Math.max(px, 1), background: 'var(--ink-3)' }} />

/** Motion, a duration: a bar a half pixel long for each millisecond, capped at the column's width, drawn like Spacing's bars. */
export const DurationBar = ({ ms, max = 320 }: { ms: number; max?: number }) =>
  <span className="sp-bar" style={{ ...block, width: Math.min(Math.max(ms / 2, 2), max), maxWidth: '100%' }} />

/** Motion, an easing: its cubic-bezier curve from (0, 0) to (1, 1), in ink-2. */
export function EasingCurve({ bezier, width = 64, height = 32 }: { bezier: number[]; width?: number; height?: number }) {
  const [x1, y1, x2, y2] = bezier
  // Overshoot (a y outside 0 to 1) gets room, so the curve is never cut
  const lo = Math.min(0, y1, y2), hi = Math.max(1, y1, y2), pad = 3
  const sx = (x: number) => pad + x * (width - 2 * pad)
  const sy = (y: number) => height - pad - ((y - lo) / (hi - lo)) * (height - 2 * pad)
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={block} aria-hidden="true">
    <path d={`M${sx(0)},${sy(0)} C${sx(x1)},${sy(y1)} ${sx(x2)},${sy(y2)} ${sx(1)},${sy(1)}`} fill="none" stroke="var(--ink-2)" strokeWidth="2" strokeLinecap="round" />
  </svg>
}

/** A duration token's value, in milliseconds. */
export const msOf = (value: unknown) => {
  const v = value as { value?: number; unit?: string } | undefined
  return v && typeof v.value === 'number' ? (v.unit === 's' ? v.value * 1000 : v.value) : undefined
}

/** A radius token (a corner) as against a border width, by its name. */
export const isCorner = (key: string) => /(^|[.-])(radius|radii|rounded|corner)|[a-z]Radius|^r\./i.test(key)
