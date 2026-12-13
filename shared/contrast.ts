// WCAG 2.2 contrast for a system's own colors: the ratio of two colors (1.4.3 text, 1.4.11 non-text), per mode.
import { resolveToken, modesOf, type System, type Token } from './system.ts'

export type Rgba = [number, number, number, number]
type ColorValue = { colorSpace: string; components: (number | 'none')[]; alpha?: number }

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const encode = (linear: number) => linear <= 0.0031308 ? 12.92 * linear : 1.055 * Math.pow(linear, 1 / 2.4) - 0.055
const decode = (channel: number) => channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4)
const mul = (m: number[][], v: number[]) => m.map(row => row[0] * v[0] + row[1] * v[1] + row[2] * v[2])
const xyzD65ToLinear = [[3.2409699419, -1.5373831776, -0.4986107603], [-0.9692436363, 1.8759675015, 0.0415550574], [0.0556300797, -0.2039769589, 1.0569715142]]
const xyzD50ToD65 = [[0.9555766, -0.0230393, 0.0631636], [-0.0282895, 1.0099416, 0.0210077], [0.0122982, -0.0204830, 1.3299098]]
const p3ToXyz = [[0.4865709486, 0.2656676932, 0.1982172852], [0.2289745641, 0.6917385218, 0.0792869141], [0, 0.0451133819, 1.0439443689]]

function labToLinear(l: number, a: number, b: number) {
  const fy = (l + 16) / 116, fx = fy + a / 500, fz = fy - b / 200
  const f = (t: number) => t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27)
  const xyz50 = [0.3457 / 0.3585 * f(fx), l > 8 ? fy ** 3 : l / (24389 / 27), (1 - 0.3457 - 0.3585) / 0.3585 * f(fz)]
  return mul(xyzD65ToLinear, mul(xyzD50ToD65, xyz50))
}
function oklabToLinear(l: number, a: number, b: number) {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3, m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3, s_ = (l - 0.0894841775 * a - 1.2914855480 * b) ** 3
  return [4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_, -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_, -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_]
}
const polar = (c: number, h: number): [number, number] => [c * Math.cos(h * Math.PI / 180), c * Math.sin(h * Math.PI / 180)]

/** A DTCG color as gamma-encoded sRGB (0 to 1) and alpha. Spaces this does not convert (a98, prophoto, rec2020, xyz) give undefined. */
export function toRgba(value: ColorValue): Rgba | undefined {
  const [a, b, c] = value.components.map(part => part === 'none' ? 0 : part)
  const alpha = value.alpha ?? 1
  let linear: number[]
  switch (value.colorSpace) {
    case 'srgb': return [clamp(a), clamp(b), clamp(c), alpha]
    case 'srgb-linear': linear = [a, b, c]; break
    case 'hsl': {
      const h = (((a % 360) + 360) % 360) / 30, s = b / 100, l = c / 100, k = (n: number) => (n + h) % 12
      const f = (n: number) => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
      return [clamp(f(0)), clamp(f(8)), clamp(f(4)), alpha]
    }
    case 'hwb': {
      const white = b / 100, black = c / 100
      if (white + black >= 1) { const grey = white / (white + black); return [grey, grey, grey, alpha] }
      const hue = toRgba({ colorSpace: 'hsl', components: [a, 100, 50] })!
      return [0, 1, 2].map(i => clamp(hue[i] * (1 - white - black) + white)).concat(alpha) as Rgba
    }
    case 'lab': linear = labToLinear(a, b, c); break
    case 'lch': linear = labToLinear(a, ...polar(b, c)); break
    case 'oklab': linear = oklabToLinear(a, b, c); break
    case 'oklch': linear = oklabToLinear(a, ...polar(b, c)); break
    case 'display-p3': linear = mul(xyzD65ToLinear, mul(p3ToXyz, [decode(a), decode(b), decode(c)])); break
    default: return undefined
  }
  return [clamp(encode(clamp(linear[0]))), clamp(encode(clamp(linear[1]))), clamp(encode(clamp(linear[2]))), alpha]
}

/** The color laid over a background: what the eye sees for a translucent text or line color. */
export function over(top: Rgba, bottom: Rgba): Rgba {
  const alpha = top[3] + bottom[3] * (1 - top[3])
  if (alpha === 0) return [0, 0, 0, 0]
  return [0, 1, 2].map(i => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / alpha).concat(alpha) as Rgba
}

export function luminance([r, g, b]: Rgba) {
  return 0.2126 * decode(r) + 0.7152 * decode(g) + 0.0722 * decode(b)
}

/** The WCAG contrast ratio of a foreground on a background (1 to 21). A translucent background lies on white, then the foreground on it. */
export function contrastRatio(foreground: Rgba, background: Rgba) {
  const ground = over(background, [1, 1, 1, 1])
  const l1 = luminance(over(foreground, ground)), l2 = luminance(ground)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

/** Rounded down to one decimal, so 4.49 never reads as 4.5. */
export const ratioText = (ratio: number) => (Math.floor(ratio * 10 + 1e-9) / 10).toFixed(1)

// ---------- Which tokens are text, surfaces and focus rings
const surfaceWords = new Set(['surface', 'bg', 'background', 'canvas', 'page', 'window', 'object', 'inset', 'panel', 'card', 'popover', 'sidebar'])
const textWords = new Set(['ink', 'text', 'fg', 'foreground'])
export type Role = 'surface' | 'text' | 'ring'

/** By name, as design systems name them: surface.*, ink.*, text.*, foreground; and anything named focus or ring that is a color. */
export function roleOf(key: string, token: Token): Role | undefined {
  if (token.type !== 'color') return undefined
  const parts = key.toLowerCase().split('.')
  const first = parts[0], last = parts[parts.length - 1]
  if (last === 'focus' || last === 'ring' && parts.length > 1) return 'ring'
  if (textWords.has(first) || last === 'foreground' || last === 'text' || last === 'ink') return 'text'
  if (surfaceWords.has(first)) return 'surface'
  return undefined
}

export type Level = 'AAA' | 'AA' | 'Fails'
export type Measure = { ratio: number; level: Level; pass: boolean }
export type Pair = { fg: string; bg: string; kind: 'text' | 'ring'; need: number; modes: Record<string, Measure | undefined> }

/** What a pair must reach: text 4.5 (AA) or 7 (AAA), a focus ring 3 (WCAG 1.4.11). */
export const needed = (kind: 'text' | 'ring', level: 'AA' | 'AAA' = 'AA') => kind === 'ring' ? 3 : level === 'AAA' ? 7 : 4.5

export function measure(ratio: number, kind: 'text' | 'ring', level: 'AA' | 'AAA' = 'AA'): Measure {
  const pass = ratio >= needed(kind, level)
  return { ratio, pass, level: !pass ? 'Fails' : kind === 'ring' ? 'AA' : ratio >= 7 ? 'AAA' : 'AA' }
}

function rgbaIn(system: System, key: string, mode?: string): Rgba | undefined {
  try {
    const token = resolveToken(system.tokens, key, mode)
    return token.type === 'color' ? toRgba(token.value as ColorValue) : undefined
  } catch { return undefined }
}

/** Every text token on every surface, and every focus ring on every surface, measured in each mode. */
export function contrastPairs(system: System): Pair[] {
  const roles = Object.entries(system.tokens).map(([key, token]) => [key, roleOf(key, token)] as const)
  const surfaces = roles.filter(([, role]) => role === 'surface').map(([key]) => key)
  const modes = modesOf(system).length ? modesOf(system) : [undefined]
  const level = system.contrast ?? 'AA'
  const pairs: Pair[] = []
  for (const kind of ['ring', 'text'] as const) {
    for (const [fg, role] of roles) {
      if (role !== (kind === 'ring' ? 'ring' : 'text')) continue
      for (const bg of surfaces) {
        const measured: Pair['modes'] = {}
        for (const mode of modes) {
          const a = rgbaIn(system, fg, mode), b = rgbaIn(system, bg, mode)
          measured[mode ?? ''] = a && b ? measure(contrastRatio(a, b), kind, level) : undefined
        }
        if (Object.values(measured).some(Boolean)) pairs.push({ fg, bg, kind, need: needed(kind, level), modes: measured })
      }
    }
  }
  return pairs
}

/** The sentence a draft's reply ends with when pairs fail (build questions, 13 Dec 11:55: drafts get the Contrast check, and the
 *  reply names it). The lowest ratios first, three at most; nothing when every pair passes. */
export function contrastNote(system: System) {
  const fails = contrastPairs(system).flatMap(pair => Object.entries(pair.modes).filter(([, m]) => m && !m.pass).map(([mode, m]) => ({ pair, mode, ratio: m!.ratio })))
    .sort((a, b) => a.ratio - b.ratio)
  if (!fails.length) return ''
  const named = fails.slice(0, 3).map(({ pair, mode, ratio }) => pair.fg + ' on ' + pair.bg + (mode ? ' in ' + mode : '') + ' is ' + ratioText(ratio) + ', below ' + pair.need)
  const pairs = new Set(fails.map(f => f.pair.fg + ' ' + f.pair.bg)).size
  return (pairs === 1 ? 'One pair fails contrast: ' : pairs + ' pairs fail contrast, for example ') + named.join('; ') + '. Apply stays on; Color › Contrast lists them.'
}
