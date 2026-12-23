// WCAG 2.2 contrast for a system's own colors: the ratio of two colors (1.4.3 text, 1.4.11 non-text), per mode.
import { resolveToken, modesOf, type System, type Token } from './system.ts'
import { sourceHex } from './color.ts'

export type Rgba = [number, number, number, number]
type ColorValue = { colorSpace: string; components: (number | 'none')[]; alpha?: number; hex?: string }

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

/** A color as the Color page writes it: #RRGGBB, #RRGGBBAA when translucent; undefined for a space toRgba doesn't convert */
export function shownHex(value: ColorValue): string | undefined {
  const rgba = toRgba(value)
  if (!rgba) return undefined
  const byte = (c: number) => Math.round(c * 255).toString(16).padStart(2, '0')
  return ('#' + rgba.slice(0, 3).map(byte).join('') + (rgba[3] < 1 ? byte(rgba[3]) : '')).toUpperCase()
}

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
      const rgb: [number, number, number] = [clamp(f(0)), clamp(f(8)), clamp(f(4))]
      return [...(sourceHex(value, rgb) ?? rgb), alpha]
    }
    case 'hwb': {
      const white = b / 100, black = c / 100
      if (white + black >= 1) { const grey = white / (white + black); return [grey, grey, grey, alpha] }
      const hue = toRgba({ colorSpace: 'hsl', components: [a, 100, 50] })!
      const rgb = [0, 1, 2].map(i => clamp(hue[i] * (1 - white - black) + white)) as [number, number, number]
      return [...(sourceHex(value, rgb) ?? rgb), alpha]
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

// ---------- Which tokens are text, surfaces, fills and focus rings (build questions "Contrast pairs", answered 13 Dec 19:35)
// By role, from the name, never from how code uses a token:
// - text: ink.*, action.text, feedback.* that isn't a fill (no soft, subtle, bg or muted in its name), and names that say fg or text
//   (Primer fgColor.*, SDS Color.Text.*, shadcn card.foreground);
// - on-tokens (a last part that starts with "on": onAction, On-Brand, onEmphasis) are text for the fills they name only;
// - surfaces: surface.* and names that say bg or background (Primer bgColor.*, SDS Color.Background.*), except a fill an on-token
//   names (Primer bgColor.*.emphasis, SDS Color.Background.Brand.*): those are fills, not surfaces;
// - a focus ring: a last part focus or ring. A name with no role is not paired (no guessing).
const surfaceWords = new Set(['surface', 'bg', 'background', 'canvas', 'page', 'window', 'object', 'inset', 'panel', 'card', 'popover', 'sidebar'])
const textWords = new Set(['ink', 'text', 'fg', 'foreground'])
export type Role = 'surface' | 'text' | 'ring' | 'on'
// Role words are matched after splitting camelCase and dropping a trailing number: Foreground1, Background2 and Stroke3 read as
// foreground, background and stroke (build questions, contrast follow-ups (d), 14 Dec 00:15)
// Read once per name: a big system's Check asks for the same names millions of times (Fluent's 484 tokens took 86 s, all here)
const wordsSeen = new Map<string, string[]>()
const words = (segment: string) => {
  let found = wordsSeen.get(segment)
  if (!found) { found = [segment.toLowerCase(), ...segment.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[ _-]+/).map(word => word.replace(/(?<=[a-z])\d+$/, '')).filter(Boolean)]; wordsSeen.set(segment, found) }
  return found
}
/** The fill an on-token names: "action" for ink.onAction, "brand" for On-Brand-Secondary, "emphasis" for fgColor.onEmphasis */
export function onFill(key: string) {
  const last = key.split('.').pop()!
  const m = /^[Oo]n(?:-([A-Za-z0-9]+)|([A-Z][a-z0-9]*))/.exec(last)
  return m ? (m[1] ?? m[2]).toLowerCase() : undefined
}

/** By name, as design systems name them. */
export function roleOf(key: string, token: Token): Role | undefined {
  if (token.type !== 'color') return undefined
  const segments = key.split('.'), parts = key.toLowerCase().split('.')
  const first = parts[0], last = parts[parts.length - 1]
  if (onFill(key)) return 'on'
  // Primer's focus.outline-color and focus.outlineColor are the focus ring (its contrast config checks them at 3)
  if (last === 'focus' || last === 'ring' && parts.length > 1 || first === 'focus' && parts.length === 2 && /^outline-?color$/i.test(segments[1])) return 'ring'
  // A feedback token named surface, background, fill or container is a fill too (QA 17 Dec: feedback.error-surface)
  if (first === 'feedback') return /soft|subtle|bg|muted|surface|background|fill|container/.test(parts.slice(1).join('.')) ? undefined : 'text'
  // An action.* token is text when a name part says so (action.text, action.link, action.fg); the rest are fills that on-tokens
  // go on (build questions, "Contrast: action fills vs action text")
  if (first === 'action') return segments.slice(1).flatMap(words).some(word => ['text', 'link', 'fg', 'foreground', 'ink'].includes(word)) ? 'text' : undefined
  const all = segments.flatMap(words)
  // Role words are matched after splitting camelCase and dropping a trailing number (follow-ups (d)): Fluent's
  // colorNeutralForeground1 is text; the family rule (00:25) keeps it on its own family's fills
  if (textWords.has(first) || last === 'foreground' || last === 'text' || last === 'ink' || all.some(word => word === 'fg' || word === 'text' || word === 'foreground')) return 'text'
  // A surface word alone is a surface (Starter's page, window; shadcn's card, sidebar); inside a longer name it is a scope, so
  // shadcn's sidebar.primary is the sidebar's fill, not a surface
  // layer and field name plain fills text sits on (build questions, 14 Dec 00:18: plain text on background, layer-*, field-*, surface)
  // A field's border is a line, not a field to write on (test round 9, Lena: "foreground on field-border")
  if (all.includes('field') && all.some(word => word === 'border' || word === 'stroke' || word === 'outline')) return undefined
  if (first === 'surface' || parts.length === 1 && surfaceWords.has(first) || all.some(word => word === 'bg' || word === 'background' || word === 'layer' || word === 'field')) return 'surface'
  return undefined
}
// Inverse and on-color text (build questions, "Contrast: on-color and inverse text", answered 13 Dec 23:58, Carbon's own token
// descriptions: text-on-color is text on interactive and button colors, text-inverse goes on background-inverse):
// 1. text with a name word "inverse" goes only on fills named inverse (background-inverse, layer-selected-inverse); plain text
//    never goes on them;
// 2. text named on-X, where X names no fill in the system (Carbon's text-on-color), goes only on fills with a colored role
//    word, never on plain background, layer, surface or field fills, and never on text, icon, border or focus tokens.
// A pair these rules don't make is not counted, as a pass or a fail.
const nameWordsSeen = new Map<string, string[]>()
const nameWords = (key: string) => {
  let found = nameWordsSeen.get(key)
  if (!found) { found = key.split('.').flatMap(segment => words(segment).slice(1)); nameWordsSeen.set(key, found) }
  return found
}
// Fluent spells it inverted (colorNeutralForegroundInverted on colorNeutralBackgroundInverted)
const isInverse = (key: string) => nameWords(key).some(word => word === 'inverse' || word === 'inverted')
const isStatic = (key: string) => nameWords(key).includes('static')
const colored = new Set(['brand', 'accent', 'interactive', 'button', 'emphasis', 'danger', 'error', 'success', 'warning', 'info', 'highlight', 'support'])
const notFill = new Set(['text', 'icon', 'border', 'stroke', 'outline', 'focus', 'ring', 'fg', 'foreground', 'ink', 'link'])
/** The X of a text token named on-X inside its name (text-on-color: "color"); onFill covers a last part that starts with on */
function onWord(key: string) {
  const all = nameWords(key), at = all.indexOf('on')
  return at >= 0 && at < all.length - 1 ? all[at + 1] : undefined
}
const fillLike = (key: string, token: Token) => token.type === 'color' && !nameWords(key).some(word => notFill.has(word))
// (a) layer, field and surface name a plain fill and win over a colored word (Carbon's layer-accent-01 is a gray layer); background
// doesn't win (background-brand is Carbon's blue brand fill). (b) A transient state fill (a name word hover, active or pressed) is
// a momentary tint under an item whose rest state is checked: never paired with text, not counted. selected stays a surface.
const plainFill = new Set(['layer', 'field', 'surface'])
/** D134: a border that marks a control: shadcn's input, or a line or border token named for an input or a control (line.input,
 *  border.input, borderColor.control); never its text, fill or ring */
export function inputBorder(key: string) {
  const all = key.split('.').flatMap(part => part.split(/(?<=[a-z0-9])(?=[A-Z])/)).flatMap(part => part.toLowerCase().split(/[-_]/)).filter(Boolean)
  const parts = all.filter(word => word !== 'color' && word !== 'colour')
  if (parts.length === 1 && parts[0] === 'input') return true
  return parts.some(word => word === 'input' || word === 'control' || word === 'field') && parts.some(word => ['border', 'line', 'stroke', 'outline'].includes(word))
    && !parts.some(word => ['text', 'fg', 'foreground', 'bg', 'background', 'fill', 'surface', 'ring', 'focus', 'placeholder', 'disabled'].includes(word))
}
// On-color goes only on a bare colored role or a primary fill, never a secondary, tertiary, ghost, separator, highlight or
// notification one, and an outline is never a fill (build questions, 14 Dec 00:50, 3)
const notOnColor = new Set(['secondary', 'tertiary', 'ghost', 'separator', 'highlight', 'notification', 'outline', 'inverse', 'inverted'])
const bareColored = (key: string) => {
  const all = nameWords(key).filter(word => word !== 'color')
  return !all.some(word => notOnColor.has(word)) && (all.includes('primary') || all.every(word => colored.has(word) || familyRoles.has(word)))
}
const transient = (key: string) => nameWords(key).some(word => word === 'hover' || word === 'active' || word === 'pressed')

// The family rule (build questions, 14 Dec 00:25): a token's family is the part of its name before its role word, after a
// leading "color" and the system's own prefix (a first word every color token shares: cds, sds, Fluent's color). Text pairs
// only with fills of its own family, and the empty family is global: text-primary on background and layer-01,
// colorNeutralForeground1 on colorNeutralBackground*, tag text on tag fills. A family fill with no text of its family isn't
// paired. A name with no role word (Declar's ink.*, shadcn's card) has no family and pairs as before.
const familyRoles = new Set(['text', 'fg', 'foreground', 'bg', 'background', 'surface', 'layer', 'field'])
// primary to quaternary right after a role word are levels of text, so the global family too (build questions 14 Dec 15:30,
// Lightspark's text.primary on surface.*)
const roleFirstGlobal = new Set(['default', 'muted', 'subtle', 'inset', 'primary', 'secondary', 'tertiary', 'quaternary', 'base', 'canvas', 'page', 'raised', 'sunken'])
function familyFor(system: System) {
  const colorKeys = Object.keys(system.tokens).filter(key => system.tokens[key].type === 'color')
  const firstWord = (key: string) => nameWords(key)[0]
  const shared = colorKeys.length > 1 && colorKeys.every(key => firstWord(key) === firstWord(colorKeys[0])) ? firstWord(colorKeys[0]) : undefined
  // Safety net, both ways (14 Dec 15:30, 16:08): a role-first text family with no fill of its own family is global, and a role-first
  // fill family with no text of its own family is global too (surface.panel, surface.handle), or neither would ever pair
  let sides: { fill: Set<string | undefined>; text: Set<string | undefined> } | undefined
  const family = (key: string): string | undefined => {
    const found = raw(key)
    if (!found?.roleFirst || !found.family) return found?.family
    sides ??= {
      fill: new Set(colorKeys.filter(other => roleOf(other, system.tokens[other]) === 'surface').map(other => raw(other)?.family)),
      text: new Set(colorKeys.filter(other => roleOf(other, system.tokens[other]) === 'text').map(other => raw(other)?.family))
    }
    const fill = roleOf(key, system.tokens[key]) === 'surface'
    return (fill ? sides.text : sides.fill).has(found.family) ? found.family : ''
  }
  const rawSeen = new Map<string, { family: string; roleFirst?: boolean } | undefined>()
  const raw = (key: string) => { if (!rawSeen.has(key)) rawSeen.set(key, rawOf(key)); return rawSeen.get(key) }
  const rawOf = (key: string): { family: string; roleFirst?: boolean } | undefined => {
    // Declar's own roles (ink.*, action.text, feedback.*) are global, as scopeOf has them; surface.* reads by the role-first rule
    // like any fill, so surface.purple is of the family purple (build questions 14 Dec 16:05, 1)
    if (['ink', 'action', 'feedback'].includes(key.split('.')[0].toLowerCase())) return { family: '' }
    let all = nameWords(key)
    let segments = key.split('.')
    if (shared && all[0] === shared) { all = all.slice(1); if (words(segments[0]).slice(1).join(' ') === shared) segments = segments.slice(1) }
    if (all[0] === 'color') { all = all.slice(1); if (segments[0]?.toLowerCase() === 'color') segments = segments.slice(1) }
    const at = all.findIndex(word => familyRoles.has(word))
    if (at < 0) return undefined
    // Role first (14 Dec 01:10): fgColor.accent and bgColor.danger.muted are of the next segment's family (accent, danger), and
    // default, muted, subtle and inset there mean the global family
    if (at === 0 && segments.length > 1 && words(segments[0]).slice(1).some(word => familyRoles.has(word))) {
      // One rule for text and fills: the family is the next segment's first part, so surface.purple-strong is of purple, as
      // text.purple is (14 Dec 16:05, 1)
      const part = segments[1].split(/[-_]/)[0]
      const next = part.toLowerCase()
      return { family: roleFirstGlobal.has(next) ? '' : words(part).slice(1).join(' '), roleFirst: true }
    }
    return { family: all.slice(0, at).join(' ') }
  }
  return family
}

/** The fills an on-token goes on: backgrounds (or Declar's action.* fills) with the word it names in their path */
function fillsOf(system: System, word: string) {
  return Object.entries(system.tokens).filter(([key, token]) => token.type === 'color' && key.split('.').flatMap(words).includes(word) && (roleOf(key, token) === 'surface' || key.split('.')[0].toLowerCase() === 'action' && !roleOf(key, token))).map(([key]) => key)
}
/** Where a role word sits decides what a token belongs to: button.danger.fgColor.active is the danger button's text, and goes on
 *  the danger button's own bgColor.*; fgColor.default (nothing before) goes on the page's bgColor.*. */
const states = new Set(['rest', 'hover', 'active', 'selected', 'focus', 'pressed', 'checked'])
function scopeOf(key: string, role: 'text' | 'surface' | 'ring') {
  const segments = key.split('.')
  // A ring sits on the surfaces of what it belongs to: shadcn's sidebar.ring on sidebar, ring on the page
  // (Primer's focus.outlineColor is the page's ring: focus names the role, not a scope)
  if (role === 'ring') return segments.length > 1 && !['ink', 'action', 'feedback', 'surface', 'focus'].includes(segments[0].toLowerCase()) ? segments.slice(0, -1).join('.').toLowerCase() : ''
  // Declar's own roles (ink.*, action.text, feedback.*) are the page's text
  if (['ink', 'action', 'feedback', 'surface'].includes(segments[0].toLowerCase())) return ''
  const roleWords = role === 'text' ? new Set([...textWords]) : role === 'surface' ? new Set([...surfaceWords, 'bg', 'background']) : new Set<string>()
  const at = segments.findIndex(segment => words(segment).some(word => roleWords.has(word)))
  return at > 0 ? segments.slice(0, at).join('.').toLowerCase() : ''
}

export type Level = 'AAA' | 'AA' | 'Fails'
export type Measure = { ratio: number; level: Level; pass: boolean }
/** confirmed: a pair Declar knows is used together (build questions, 14 Dec 00:52): global text on global plain fills, on-X on
 *  its named fill, inverse on inverse, a family's text on its own fills in the same state (and rest text on its hover and
 *  active fills), focus on global plain fills, or a pair a shipped oracle lists for tokens this system has. Only confirmed
 *  pairs are findings; the rest are shown on one quiet line. */
export type Pair = { fg: string; bg: string; kind: 'text' | 'ring' | 'border'; need: number; modes: Record<string, Measure | undefined>; confirmed: boolean }

/** What a pair must reach: text 4.5 (AA) or 7 (AAA), a focus ring 3 (WCAG 1.4.11). */
export const needed = (kind: 'text' | 'ring' | 'border', level: 'AA' | 'AAA' = 'AA') => kind !== 'text' ? 3 : level === 'AAA' ? 7 : 4.5

/** High-contrast themes (high_contrast, HighContrast, HC) need 7 for text and 4.5 for a ring, as Primer's own config does
 *  (build questions, 14 Dec 00:50, 6) */
export const highContrast = (mode?: string) => !!mode && /high[\s_-]?contrast|\bhc\b/i.test(mode)

export function measure(ratio: number, kind: 'text' | 'ring' | 'border', level: 'AA' | 'AAA' = 'AA', high = false): Measure {
  const need = high ? (kind !== 'text' ? 4.5 : 7) : needed(kind, level)
  const pass = ratio >= need
  return { ratio, pass, level: !pass ? 'Fails' : kind !== 'text' ? 'AA' : ratio >= 7 ? 'AAA' : 'AA' }
}

function rgbaIn(system: System, key: string, mode?: string): Rgba | undefined {
  try {
    const token = resolveToken(system.tokens, key, mode)
    return token.type === 'color' ? toRgba(token.value as ColorValue) : undefined
  } catch { return undefined }
}

/** The pairs Contrast checks, the same for the Contrast view, Check and the references draft: every text token on every surface
 *  (4.5), every on-token on the fills it names (4.5), every focus ring on every surface (3), measured in each mode. A pair whose
 *  two colors are the same in every mode is never made, so a 1.0 can't appear. */
// The leading segment the importer recorded as the token's collection (org.declar.figma.collection, written as its slug and a
// dot, shared/figma.ts) is not part of its name: origin.text.primary reads as text.primary. Only that recorded segment is dropped,
// and only where no other token already has the shorter name (build questions 14 Dec 16:05, 2)
const collectionSlug = (part: string) => part.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || '_'
function withoutCollections(system: System): { system: System; back: Map<string, string> } | undefined {
  const rename = new Map<string, string>()
  for (const [key, token] of Object.entries(system.tokens)) {
    const recorded = (token.extensions?.['org.declar.figma'] as { collection?: unknown } | undefined)?.collection
    const prefix = typeof recorded === 'string' ? collectionSlug(recorded) + '.' : ''
    if (prefix && key.startsWith(prefix) && key.length > prefix.length) rename.set(key, key.slice(prefix.length))
  }
  const taken = new Map<string, number>()
  for (const key of Object.keys(system.tokens)) { const name = rename.get(key) ?? key; taken.set(name, (taken.get(name) ?? 0) + 1) }
  for (const [key, name] of rename) if (taken.get(name)! > 1) rename.delete(key)
  if (!rename.size) return undefined
  const alias = (value: unknown): unknown => typeof value === 'string' ? value.replace(/\{([^{}]+)\}/g, (all, ref) => rename.has(ref) ? '{' + rename.get(ref) + '}' : all)
    : Array.isArray(value) ? value.map(alias) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, alias(v)])) : value
  const tokens = Object.fromEntries(Object.entries(system.tokens).map(([key, token]) => [rename.get(key) ?? key, alias(token) as Token]))
  return { system: { ...system, tokens }, back: new Map([...rename].map(([key, name]) => [name, key])) }
}
export function contrastPairs(system: System): Pair[] {
  const plain = withoutCollections(system)
  if (!plain) return pairsOf(system)
  return pairsOf(plain.system).map(pair => ({ ...pair, fg: plain.back.get(pair.fg) ?? pair.fg, bg: plain.back.get(pair.bg) ?? pair.bg }))
}
function pairsOf(system: System): Pair[] {
  // Exempt only when a name part is "disabled" or the description says it is for disabled or decorative use (WCAG 2.2, 1.4.3:
  // "part of an inactive user interface component", "pure decoration"; build questions "Contrast pairs, follow-ups", 13 Dec 20:15)
  const exempt = (key: string, token: Token) => key.split('.').flatMap(words).includes('disabled') || /\b(disabled|decorative)\b/i.test(token.description ?? '')
  const roles = Object.entries(system.tokens).map(([key, token]) => [key, exempt(key, token) ? undefined : roleOf(key, token)] as const)
  const fills = new Set(roles.filter(([, role]) => role === 'on').flatMap(([key]) => fillsOf(system, onFill(key)!)))
  // An overlay (a name part overlay, scrim, blanket or backdrop) dims what is under it; text isn't read on it (follow-ups, 20:15)
  const overlay = (key: string) => key.split('.').flatMap(words).some(word => ['overlay', 'scrim', 'blanket', 'backdrop'].includes(word))
  // Plain text never goes on an inverse fill (rule 1)
  const surfaces = roles.filter(([key, role]) => role === 'surface' && !fills.has(key) && !overlay(key) && !isInverse(key)).map(([key]) => key)
  const inverseFills = Object.entries(system.tokens).filter(([key, token]) => isInverse(key) && fillLike(key, token)).map(([key]) => key)
  const coloredFills = Object.entries(system.tokens).filter(([key, token]) => fillLike(key, token) && nameWords(key).some(word => colored.has(word)) && !nameWords(key).some(word => plainFill.has(word))).map(([key]) => key)
  // A state fill pairs only with its own family's text, never global on-color text (00:50, 5)
  const onColorFills = coloredFills.filter(key => bareColored(key) && !transient(key))
  const modes = modesOf(system).length ? modesOf(system) : [undefined]
  const level = system.contrast ?? 'AA'
  const pairs: Pair[] = []
  // A translucent background lies on the page in that mode (Primer's transparent button.invisible.bgColor.rest is the dark page in
  // Dark, never white): the first opaque page-level surface, by its name page, canvas or default first
  const pages = surfaces.filter(key => scopeOf(key, 'surface') === '').sort((a, b) => Number(!/(^|\.)(page|canvas|default)$/i.test(a)) - Number(!/(^|\.)(page|canvas|default)$/i.test(b)))
  const ground = (mode?: string): Rgba => pages.map(key => rgbaIn(system, key, mode)).find(rgba => rgba && rgba[3] === 1) ?? [1, 1, 1, 1]
  const made = new Map<string, Pair>()
  const add = (fg: string, bg: string, kind: 'text' | 'ring' | 'border', confirmed = false) => {
    const was = made.get(fg + '|' + bg)
    if (was) { if (confirmed) was.confirmed = true; return }
    // Fluent sanity (founder recheck aab2974): an inverse or Inverted fill only takes inverse text (never ForegroundOnBrand on
    // BrandBackgroundInverted), and a Static fill only Static text, as Static text only goes on Static fills: a static token
    // keeps one color whatever the mode, so it only reads against another that does
    if (kind === 'text' && (isInverse(bg) && !isInverse(fg) || isStatic(fg) !== isStatic(bg))) return
    const measured: Pair['modes'] = {}
    let same = true
    for (const mode of modes) {
      // A fill with alpha 0 in a mode isn't a fill there: whatever is under it is, so that mode isn't measured (build questions
      // 14 Dec 16:20); a partly transparent fill is blended over the page
      if (rgbaIn(system, bg, mode)?.[3] === 0) { measured[mode ?? ''] = undefined; continue }
      const a = rgbaIn(system, fg, mode), raw = rgbaIn(system, bg, mode), b = raw && raw[3] < 1 ? over(raw, ground(mode)) : raw
      if (!a || !b || a.some((v, i) => Math.abs(v - b[i]) > 1e-6)) same = false
      measured[mode ?? ''] = a && b ? measure(contrastRatio(a, b), kind, level, highContrast(mode)) : undefined
    }
    // A disabled fill is part of an inactive component (WCAG 1.4.3), like disabled text: not paired
    if (kind === 'text' && nameWords(bg).includes('disabled')) return
    if (!same && Object.values(measured).some(Boolean)) { const pair = { fg, bg, kind, need: needed(kind, level), modes: measured, confirmed }; made.set(fg + '|' + bg, pair); pairs.push(pair) }
  }
  // Text goes on the surfaces of its own scope; with none of its own, on the page's (no scope)
  const scoped = new Map<string, string[]>()
  for (const bg of surfaces) { const scope = scopeOf(bg, 'surface'); scoped.set(scope, [...(scoped.get(scope) ?? []), bg]) }
  // Inside a component, its text in a state goes on its background in that state (button.danger.fgColor.rest on
  // button.danger.bgColor.rest); text that names no state goes on each
  const state = (key: string) => key.split('.').flatMap(words).findLast(word => states.has(word))
  const named = (scope: string) => Object.keys(system.tokens).filter(bg => bg.toLowerCase() === scope && system.tokens[bg].type === 'color')
  const family = familyFor(system)
  // The fill an on-X token names: X is the fill's family, or a whole part of its name (SDS text-on-overlay on
  // background.utilities.overlay), never a word inside a longer family (Fluent's Light inside PaletteLightGreen)
  const exactFill = (bg: string, word: string) => family(bg) === undefined || family(bg) === word || bg.toLowerCase().split(/[.\/_-]/).includes(word)
  // Which states each family has text for (01:22, b)
  const textStates = new Set(Object.keys(system.tokens).filter(key => roleOf(key, system.tokens[key]) === 'text').map(key => family(key) + '|' + state(key)))
  const plainGlobal = (bg: string) => family(bg) !== '' ? family(bg) === undefined : !nameWords(bg).some(word => colored.has(word)) || nameWords(bg).some(word => plainFill.has(word))
  // The focus ring pairs only with global plain fills (00:25); a ring of a scope (shadcn's sidebar.ring) on its own surfaces
  for (const [fg, role] of roles) if (role === 'ring') { const scope = scopeOf(fg, 'ring'); for (const bg of scoped.get(scope) ?? (scope ? named(scope) : [])) if (scope || plainGlobal(bg) && !transient(bg)) add(fg, bg, 'ring', true) }
  // D134 (sc-check-border): a border that marks a control (shadcn's input, line.input, border.input) on the global plain fills, at 3
  // (WCAG 1.4.11); a decorative divider or a plain border isn't checked
  // A system that lists its own pairs (Primer's config) is checked by those, so this adds none there; a state or a feedback border
  // (hover, checked, danger) isn't the one that marks the control at rest
  if (!system.contrastPairs?.pairs.length) for (const [fg] of roles) if (inputBorder(fg) && system.tokens[fg].type === 'color' && !nameWords(fg).some(word => word !== 'rest' && (states.has(word) || colored.has(word))))
    for (const bg of surfaces) if (scopeOf(bg, 'surface') === '' && plainGlobal(bg) && !transient(bg)) add(fg, bg, 'border', true)
  // A colored fill an on-token covers belongs to it: plain text isn't paired with it (build questions, 14 Dec 00:18). With no
  // on-token covering a colored fill, plain text pairs with it as before, so the text that must sit there is still checked
  const covered = new Set<string>()
  for (const [fg, role] of roles) {
    if (role === 'on') for (const bg of fillsOf(system, onFill(fg)!)) covered.add(bg)
    const on = role === 'text' && !isInverse(fg) ? onWord(fg) : undefined
    const exact = on ? fillsOf(system, on).filter(bg => exactFill(bg, on)) : []
    if (on) for (const bg of exact.length ? exact : fillsOf(system, on).length ? [] : coloredFills) covered.add(bg)
  }
  const colorFill = (key: string) => coloredFills.includes(key) || nameWords(key).some(word => colored.has(word)) && !nameWords(key).some(word => plainFill.has(word))
  for (const [fg, role] of roles) if (role === 'text') {
    // State fills pair with their own family's text, rest text and text of the same state, never with global text
    // (build questions, 14 Dec 00:50, 5, revising (b) of 00:15): control.fgColor.rest on control.bgColor.hover, as Primer checks it
    const global = !family(fg)
    if (transient(fg) && global) continue
    // Inverse text keeps to its own family's inverse fills too (Fluent's colorNeutralForegroundInverted never on colorBrandBackgroundInverted)
    if (isInverse(fg)) { for (const bg of inverseFills) if (family(fg) === undefined || family(bg) === undefined || family(bg) === family(fg)) add(fg, bg, 'text', true); continue }
    // shadcn's X-foreground goes on X (sidebar.primary-foreground on sidebar.primary, card-foreground on card), now that a
    // foreground inside a name part is text (follow-ups (d))
    const base = fg.replace(/[-_]?foreground$/i, '')
    if (base !== fg && !base.endsWith('.') && system.tokens[base]?.type === 'color') { add(fg, base, 'text', true); continue }
    // On-X names a fill only where a fill family exactly X exists (00:50, 4; founder recheck 9ca4a63): Fluent's
    // BrandForegroundOnLight never goes on PaletteLightGreen, whose family is "palette light green", not "light"
    const onFills = (word: string) => fillsOf(system, word).filter(bg => exactFill(bg, word))
    const onRaw = onWord(fg)
    const on = onRaw && (onFills(onRaw).length || !fillsOf(system, onRaw).length) ? onRaw : undefined
    // Only where X names no fill; text named after a fill keeps the pairs it had (SDS text-on-overlay, text-on-measurement)
    if (on && !fillsOf(system, on).length) { for (const bg of onColorFills) add(fg, bg, 'text', true); continue }
    // Where X names fills, on-X text goes only on them (Fluent's colorNeutralForegroundOnBrand on colorBrandBackground*, never on
    // colorNeutralBackground1; SDS text-on-overlay on background.utilities.overlay)
    if (on) { for (const bg of onFills(on)) add(fg, bg, 'text', true); continue }
    const scope = scopeOf(fg, 'text')
    // With no surfaces of its own scope, text named after a color goes on that color (shadcn card.foreground on card,
    // muted.foreground on muted, primary.foreground on primary);
    // other scoped text (a component's cursor) has no surface to measure against and is not paired
    // A family whose rest fill is clear in every mode (Primer's button.invisible.bgColor.rest) shows what is under it, so its text
    // goes on the page's plain fills too
    const clear = !global && Object.keys(system.tokens).some(key => family(key) === family(fg) && roleOf(key, system.tokens[key]) === 'surface' && state(key) === 'rest' && modes.every(mode => (rgbaIn(system, key, mode)?.[3] ?? 1) === 0))
    const own = [...(scoped.get(scope) ?? (scope ? named(scope) : scoped.get('') ?? [])), ...(clear ? (scoped.get('') ?? []).filter(bg => plainGlobal(bg) && !transient(bg)) : [])]
    // Text named after a fill (SDS text-on-measurement) still goes on the fill it names
    const mine = on ? fillsOf(system, on) : []
    const mineFamily = family(fg)
    const sameFamily = (bg: string) => mine.includes(bg) || mineFamily === undefined || family(bg) === undefined || family(bg) === mineFamily || clear && plainGlobal(bg)
    // Text in a state goes on a fill in the same state, page-level text too (Fluent's colorNeutralForeground1Selected on
    // colorNeutralBackground1Selected, not on colorNeutralBackground1); inside a scope a fill with no state takes any text.
    // Rest text goes on its family's fill in a state only when the family has no text of that state (01:22, b): control's
    // fgColor.rest on control.bgColor.hover, but never button.danger's fgColor.rest on its hover fill, since it has fgColor.hover
    const restOn = (bg: string) => state(fg) === 'rest' && !textStates.has(family(fg) + '|' + state(bg))
    const stateOk = (bg: string) => transient(bg) ? !global && family(bg) === family(fg) && (!state(fg) || restOn(bg) || state(fg) === state(bg))
      : !state(fg) || state(bg) === state(fg) || !!scope && !state(bg) || restOn(bg) && !global && family(bg) === family(fg)
    for (const bg of own) if (stateOk(bg) && !(covered.has(bg) && colorFill(bg) && !mine.includes(bg)) && sameFamily(bg)) add(fg, bg, 'text',
      // global text on a global plain fill, a family's text on its own fills, or text named after the color it goes on
      global ? !family(bg) && plainGlobal(bg) : family(bg) === family(fg) || !scoped.has(scope) && named(scope).includes(bg))
  }
  for (const [fg, role] of roles) if (role === 'on') for (const bg of fillsOf(system, onFill(fg)!)) add(fg, bg, 'text', true)
  // A system that carries its own contrast pairs (Library Primer and its Duplicates) has those as the confirmed set: every pair
  // Declar's rules make is quiet unless the list has it too (build questions, 14 Dec 01:10)
  const own = system.contrastPairs?.pairs.filter(pair => system.tokens[pair.fg]?.type === 'color' && system.tokens[pair.bg]?.type === 'color')
  if (own?.length) {
    for (const pair of pairs) pair.confirmed = false
    // Primer's config lists its focus outline as a border; it is the focus ring, the same 3 (4.5 in high contrast)
    // An oracle says which pairs are confirmed, not which themes are exempt: a confirmed pair is measured in every mode
    // (build questions, 01:35, revising 01:22 (a)); the themes it lists are kept with it but hide nothing
    for (const pair of own) add(pair.fg, pair.bg, roleOf(pair.fg, system.tokens[pair.fg]) === 'ring' ? 'ring' : pair.kind, true)
  }
  return pairs
}

/** The lowest failing pairs, three at most, in the reply's words: "feedback.warning on surface.page is 3.9, below 4.5 for text" */
export function failingExamples(system: System) {
  const fails = contrastPairs(system).filter(pair => pair.confirmed).flatMap(pair => Object.entries(pair.modes).filter(([, m]) => m && !m.pass).map(([mode, m]) => ({ pair, mode, ratio: m!.ratio })))
    .sort((a, b) => a.ratio - b.ratio)
  return fails.slice(0, 3).map(({ pair, mode, ratio }) => pair.fg + ' on ' + pair.bg + (mode ? ' in ' + mode : '') + ' is ' + ratioText(ratio) + ', below ' + pair.need + (pair.kind === 'ring' ? ' for a focus ring' : pair.kind === 'border' ? ' for a border' : ' for text'))
}


/** The system's own page color in a mode, as Contrast blends translucent fills over it: the first opaque page-level surface,
 *  by its name page, canvas or default first; white when it has none. The Color Overview draws translucent swatches over it. */
export function pageGround(system: System, mode?: string): Rgba {
  const overlay = (key: string) => key.split('.').flatMap(words).some(word => ['overlay', 'scrim', 'blanket', 'backdrop'].includes(word))
  const surfaces = Object.entries(system.tokens).filter(([key, token]) => token.type === 'color' && roleOf(key, token) === 'surface' && !overlay(key) && !isInverse(key) && scopeOf(key, 'surface') === '').map(([key]) => key)
  const pages = surfaces.sort((a, b) => Number(!/(^|\.)(page|canvas|default)$/i.test(a)) - Number(!/(^|\.)(page|canvas|default)$/i.test(b)))
  return pages.map(key => rgbaIn(system, key, mode)).find(rgba => rgba && rgba[3] === 1) ?? [1, 1, 1, 1]
}
