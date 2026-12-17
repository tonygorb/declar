// Color math for Import from code and Check: any DTCG color to sRGB, relative luminance and WCAG 2.2 contrast.
// Conversions follow CSS Color 4 (https://www.w3.org/TR/css-color-4/#color-conversion-code).

export type DtcgColor = { colorSpace: string; components: (number | 'none')[]; alpha?: number }
export type Rgb = { r: number; g: number; b: number; a: number }

const n = (part: number | 'none') => part === 'none' ? 0 : part
const clamp = (x: number) => Math.min(1, Math.max(0, x))
const toLinear = (c: number) => { const a = Math.abs(c); return a <= 0.04045 ? c / 12.92 : Math.sign(c) * ((a + 0.055) / 1.055) ** 2.4 }
const toGamma = (c: number) => { const a = Math.abs(c); return a > 0.0031308 ? Math.sign(c) * (1.055 * a ** (1 / 2.4) - 0.055) : 12.92 * c }

function oklabToLinear(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377773761749 * a + 0.2158037573099136 * b) ** 3
  const m = (L - 0.1055613458156586 * a - 0.0638541728258133 * b) ** 3
  const s = (L - 0.0894841775298119 * a - 1.2914855480194092 * b) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  // DTCG hsl components: hue in degrees, saturation and lightness 0 to 100
  s /= 100; l /= 100
  const f = (k: number) => { const t = (k + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(t - 3, 9 - t, 1)) }
  return [f(0), f(8), f(4)]
}

/** The color in sRGB, gamut-clipped, or undefined for a space Declar does not convert. */
/** The source's own hex for a color written in hsl or hwb, when it is that color: Primer writes hsl(124 38.9 37.8) with hex
 *  #3b8640, the value its CSS ships, and the one-decimal components are a rounded copy of it (#ffffff on #3b8640 is 4.4968,
 *  on the rounded hsl 4.5037). A hex further than 2/255 from the components is stale and not used. */
export function sourceHex(color: { colorSpace: string; hex?: string }, computed: [number, number, number]): [number, number, number] | undefined {
  if ((color.colorSpace !== 'hsl' && color.colorSpace !== 'hwb') || typeof color.hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(color.hex)) return
  const exact = [1, 3, 5].map(at => parseInt(color.hex!.slice(at, at + 2), 16) / 255) as [number, number, number]
  return exact.every((part, i) => Math.abs(part - computed[i]) <= 2 / 255) ? exact : undefined
}

export function toRgb(color: DtcgColor): Rgb | undefined {
  const [x, y, z] = color.components.map(n)
  const a = color.alpha ?? 1
  let rgb: [number, number, number]
  switch (color.colorSpace) {
    case 'srgb': rgb = [x, y, z]; break
    case 'srgb-linear': rgb = [toGamma(x), toGamma(y), toGamma(z)]; break
    case 'hsl': rgb = hslToRgb(x, y, z); break
    case 'oklab': rgb = oklabToLinear(x, y, z).map(toGamma) as [number, number, number]; break
    case 'oklch': { const h = (z * Math.PI) / 180; rgb = oklabToLinear(x, y * Math.cos(h), y * Math.sin(h)).map(toGamma) as [number, number, number]; break }
    default: return undefined
  }
  rgb = sourceHex(color as { colorSpace: string; hex?: string }, rgb.map(clamp) as [number, number, number]) ?? rgb
  return { r: clamp(rgb[0]), g: clamp(rgb[1]), b: clamp(rgb[2]), a }
}

export const hexOf = (rgb: Rgb) => '#' + [rgb.r, rgb.g, rgb.b].map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('').toUpperCase()

/** A translucent color laid over an opaque one. */
export function over(top: Rgb, below: Rgb): Rgb {
  return { r: top.r * top.a + below.r * (1 - top.a), g: top.g * top.a + below.g * (1 - top.a), b: top.b * top.a + below.b * (1 - top.a), a: 1 }
}

/** WCAG 2.2 relative luminance. */
export const luminance = (c: Rgb) => 0.2126 * toLinear(c.r) + 0.7152 * toLinear(c.g) + 0.0722 * toLinear(c.b)

/** WCAG 2.2 contrast ratio, 1 to 21. A translucent foreground is laid over the background first. */
export function contrast(fg: Rgb, bg: Rgb) {
  const front = fg.a < 1 ? over(fg, bg) : fg
  const [hi, lo] = [luminance(front), luminance(bg)].sort((p, q) => q - p)
  return (hi + 0.05) / (lo + 0.05)
}

/** Distance between two colors in OKLab (0 = same; under 0.02 reads as the same color). */
export function distance(p: Rgb, q: Rgb) {
  const lab = (c: Rgb) => {
    const [r, g, b] = [c.r, c.g, c.b].map(toLinear)
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s]
  }
  const [a, b] = [lab(p), lab(q)]
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2], (p.a - q.a) * 0.5)
}

/** sRGB to OKLCH (Björn Ottosson's OKLab, as CSS Color 4): lightness 0 to 1, chroma, hue in degrees */
export function toOklch(rgb: Rgb) {
  const [r, g, b] = [rgb.r, rgb.g, rgb.b].map(toLinear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
  return { l: L, c: Math.hypot(A, B), h: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360 }
}

/** OKLCH to sRGB, or undefined when the color is outside sRGB */
export function fromOklch(l: number, c: number, h: number): Rgb | undefined {
  const rad = h * Math.PI / 180
  const rgb = oklabToLinear(l, c * Math.cos(rad), c * Math.sin(rad)).map(toGamma)
  if (rgb.some(x => x < -1e-4 || x > 1 + 1e-4)) return undefined
  const [r, g, b] = rgb.map(clamp)
  return { r, g, b, a: 1 }
}
