// The values the Overview's tiles draw (sc-overview-tiles), read from tokens and from Tailwind code alike

/** A CSS length in pixels: 640px, 40rem, 48em, or a bare number of pixels. */
export function lengthPx(value: string | number | undefined): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  // The first length in it: Tailwind's code reading writes "640px · 40rem"
  const m = /^\s*(-?[\d.]+)\s*(px|rem|em)?\s*(?:$|·)/i.exec(value ?? '')
  if (!m) return undefined
  const n = parseFloat(m[1])
  return m[2] && /r?em/i.test(m[2]) ? n * 16 : n
}

/** An opacity from 0 to 1: 0.5, .5 or 50%. */
export function opacityOf(value: string | number | undefined): number | undefined {
  if (typeof value === 'number') return value >= 0 && value <= 1 ? value : value > 1 && value <= 100 ? value / 100 : undefined
  const m = /^\s*([\d.]+)\s*(%)?\s*$/.exec(value ?? '')
  if (!m) return undefined
  const n = parseFloat(m[1]) / (m[2] ? 100 : 1)
  return n >= 0 && n <= 1 ? n : undefined
}

const named: Record<string, number[]> = { linear: [0, 0, 1, 1], ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1] }
/** An easing as its four cubic-bezier numbers: cubic-bezier(0, 0, .2, 1), a CSS keyword, or the numbers themselves. */
export function bezierOf(value: unknown): number[] | undefined {
  if (Array.isArray(value) && value.length === 4 && value.every(n => typeof n === 'number')) return value as number[]
  if (typeof value !== 'string') return undefined
  const m = /cubic-bezier\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/.exec(value)
  if (m) return m.slice(1).map(Number)
  return named[value.trim().toLowerCase()]
}

/** Up to three steps spread over a sorted list: its first, middle and last. */
export function spread<T>(list: T[]): T[] {
  if (list.length <= 3) return list
  return [list[0], list[Math.floor((list.length - 1) / 2)], list[list.length - 1]]
}

/** At most n of a sorted list, evenly spread, the first and the last kept: as many bars as Spacing's tile draws. */
export function pick<T>(list: T[], n: number): T[] {
  if (list.length <= n) return list
  return Array.from({ length: n }, (_, i) => list[Math.round(i * (list.length - 1) / (n - 1))])
}

/** Other's groups: a token's group is its name up to the last dot; the three biggest, each with its count. */
export function otherGroups(keys: string[]): { name: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const key of keys) { const i = key.lastIndexOf('.'); const g = i > 0 ? key.slice(0, i) : key; counts.set(g, (counts.get(g) ?? 0) + 1) }
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 3)
}

/** A duration in milliseconds, the first in a value: 150ms, 0.3s, or "150ms cubic-bezier(…)". */
export function lengthMs(value: string | undefined): number | undefined {
  const m = /(-?[\d.]+)\s*(ms|s)\b/i.exec(value ?? '')
  if (!m) return undefined
  const n = parseFloat(m[1]) * (m[2].toLowerCase() === 's' ? 1000 : 1)
  return Number.isFinite(n) ? Math.round(n) : undefined
}

/** Text that reads on a fill: near-black on a light one, white on a dark one (a dark system's near-white primary, D111). */
export function inkOn(fill: string): string {
  const dark = '#1A1A1A'
  // The app's own ink, for a system with no primary yet: its opposite is the window, in Light and in Dark
  if (fill === 'var(--ink)') return 'var(--window)'
  const hex = /^#([0-9a-f]{6})/i.exec(fill)
  if (hex) { const n = parseInt(hex[1], 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150 ? dark : '#fff' }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(fill)
  if (rgb) return (+rgb[1] * 299 + +rgb[2] * 587 + +rgb[3] * 114) / 1000 > 150 ? dark : '#fff'
  // oklch(0.985 0 0) or oklch(98.5% 0 0), lab(…), and hsl(0 0% 98%): their lightness
  const ok = /^(?:oklch|oklab|lab|lch)\(\s*([\d.]+)(%?)/i.exec(fill)
  if (ok) { const l = +ok[1] / (ok[2] || /^(lab|lch)/i.test(fill) ? 100 : 1); return l > 0.7 ? dark : '#fff' }
  const hsl = /^hsla?\(\s*[\d.]+(?:deg)?[\s,]+[\d.]+%[\s,]+([\d.]+)%/i.exec(fill)
  if (hsl) return +hsl[1] > 70 ? dark : '#fff'
  return '#fff'
}
