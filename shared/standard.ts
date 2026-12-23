// D118 (the Declar standard): every system is read into one fixed shape of parts. Each value is In the system (a token), In the
// code only (a class or literal no token holds, read at its exact value) or Not found. This reads the code-only values of a
// Tailwind app: its classes over the app's markup files, resolved against the app's own installed tailwindcss/theme.css (never a
// copy in Declar), and against the app's own CSS, where a variable it declares (an @theme inline name) makes a class a token.
// Design: research/declar-standard.md sections 3, 4 and 6; frames sc-std-overview and the part pages (sc-std-color …).

export const parts = ['Color', 'Typography', 'Spacing', 'Radius and borders', 'Elevation', 'Motion', 'Layout', 'Z-index', 'Opacity', 'Components'] as const
export type Part = typeof parts[number]
/** Z-index and Opacity show only when the app has some (D118 pick 1a); the rest always show, with "Not found" when empty */
export const optionalParts: Part[] = ['Z-index', 'Opacity']

/** One value the code uses that no token holds */
export type CodeValue = {
  /** As the class writes it: gray-900, text-sm, 2, shadow-xs, lg: */
  key: string
  /** Its exact value, as Tailwind's theme writes it */
  value: string
  /** The CSS a specimen draws with */
  css?: string
  uses: number
  files: string[]
  /** How the uses read, for a color's role: fill, text, line, placeholder, hover fill … */
  kinds?: Record<string, number>
  /** Of its uses, the ones only Dark shows (dark:text-gray-400) */ dark?: number
  /** Where it sits on its scale; groups sort by it (rows sort by scale order, never by count), except colors */
  order: number
  /** Extra words a row shows after the value: a size's line height, a weight's number */
  note?: string
}
export type Group = { title: string; values: CodeValue[]; note?: string }
export type PartReading = { part: Part; groups: Group[]; /** The family, for Typography */ family?: { name: string; from: string } }
export type Standard = { tailwind: boolean; parts: PartReading[]; files: number }

export type Source = { path: string; text: string }
const markup = /\.(tsx|jsx|mdx|html|vue|svelte|astro)$/

/** Tailwind's theme variables, as the installed theme.css declares them: "--color-orange-500" → "oklch(…)" */
export function themeOf(themeCss: string) {
  const out = new Map<string, string>()
  for (const m of themeCss.matchAll(/(--[\w.-]+)\s*:\s*([^;]+);/g)) if (!out.has(m[1])) out.set(m[1], m[2].trim().replace(/\s+/g, ' '))
  return out
}

/** The variables the app's own CSS declares: a class that reads one of them is a token, not a code-only value */
export function declaredOf(css: string) {
  // Tailwind's utilities read theme variables, so only what the app declares in an @theme block (shadcn's @theme inline) makes
  // a class a token; a :root --radius doesn't change what `rounded` means
  const out = new Set<string>()
  for (const block of css.matchAll(/@theme[^{]*\{([^}]*)\}/g)) for (const m of block[1].matchAll(/(--[\w-]+)\s*:/g)) out.add(m[1])
  return out
}

/** Every class written in the app's markup, with its variants and the file it's in */
function classesOf(sources: Source[]) {
  const out: { cls: string; variants: string[]; file: string }[] = []
  for (const source of sources) {
    if (!markup.test(source.path)) continue
    // Class names sit in string literals, often nested (a template string holding a ternary of quoted classes), so every word of
    // the file is read, split at quotes, braces and spaces; only words that are a utility the parts know count
    for (const word of source.text.split(/[\s"'`{}$(),;=<>]+/)) {
      if (!word || !/^[!-]?[\w:@[\]/.%#-]+$/.test(word) || !/[a-z]/.test(word)) continue
      const parts_ = word.split(/:(?![^[]*\])/)
      const cls = parts_.pop()!.replace(/^!/, '')
      out.push({ cls, variants: parts_, file: source.path })
    }
  }
  return out
}

const rem = (value: string) => { const m = /^(-?[\d.]+)rem$/.exec(value); return m ? Number(m[1]) * 16 : undefined }
const px = (n: number) => (Math.round(n * 100) / 100) + 'px'
function add(map: Map<string, CodeValue>, key: string, file: string, fill: Omit<CodeValue, 'key' | 'uses' | 'files'>, kind?: string, dark = false) {
  const v = map.get(key) ?? { key, uses: 0, files: [], ...fill }
  v.uses++
  if (!v.files.includes(file)) v.files.push(file)
  if (dark) v.dark = (v.dark ?? 0) + 1
  if (kind) v.kinds = { ...v.kinds, [kind]: (v.kinds?.[kind] ?? 0) + 1 }
  map.set(key, v)
}
const sorted = (map: Map<string, CodeValue>) => [...map.values()].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key))
const scale = ['2xs', 'xs', 'sm', '', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl']
const stepOf = (name: string) => { const i = scale.indexOf(name); return i < 0 ? 99 : i }

const colorUtility = /^(bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|divide|placeholder|decoration|accent|caret|shadow|inset-shadow|inset-ring)-(.+)$/
export const kindOf = (utility: string, variants: string[]) => {
  const k = utility === 'bg' || utility === 'fill' || utility === 'from' || utility === 'via' || utility === 'to' ? 'fill'
    : utility === 'text' || utility === 'decoration' || utility === 'caret' ? 'text'
      : utility === 'placeholder' ? 'placeholder' : 'line'
  return (variants.includes('hover') ? 'hover ' : '') + k
}

/** The app's code read into the parts: what its classes use that no token holds (D118 state 2) */
export function readStandard(sources: Source[], themeCss: string, appCss: string, fonts: { name: string; from: string }[] = []): Standard {
  const theme = themeOf(themeCss), own = declaredOf(appCss)
  const has = (name: string) => own.has(name)
  const color = new Map<string, CodeValue>(), sizes = new Map<string, CodeValue>(), weights = new Map<string, CodeValue>(), space = new Map<string, CodeValue>()
  const radius = new Map<string, CodeValue>(), borders = new Map<string, CodeValue>(), shadows = new Map<string, CodeValue>(), motion = new Map<string, CodeValue>()
  const breakpoints = new Map<string, CodeValue>(), widths = new Map<string, CodeValue>(), grids = new Map<string, CodeValue>(), layers = new Map<string, CodeValue>()
  const opacity = new Map<string, CodeValue>(), alphas = new Map<string, CodeValue>()
  const unit = rem(theme.get('--spacing') ?? '0.25rem') ?? 4
  const classes = classesOf(sources)
  const files = new Set(classes.map(c => c.file))
  for (const { cls, variants, file } of classes) {
    for (const v of variants) {
      const bp = theme.get('--breakpoint-' + v)
      if (bp && !has('--breakpoint-' + v)) add(breakpoints, v + ':', file, { value: px(rem(bp) ?? 0) + ' · ' + bp, order: rem(bp) ?? 0 })
    }
    const neg = cls.startsWith('-'), c = neg ? cls.slice(1) : cls
    let m: RegExpExecArray | null
    // Color: a palette name (or white, black) the app doesn't declare itself; an /alpha after it is an Opacity value too
    if ((m = colorUtility.exec(c))) {
      const [name, alpha] = m[2].split('/')
      const value = theme.get('--color-' + name)
      if (value && !has('--color-' + name)) add(color, name, file, { value, css: value, order: 0 }, kindOf(m[1], variants), variants.includes('dark'))
      if (alpha && /^\d+$/.test(alpha) && (value || has('--color-' + name))) add(alphas, '/' + alpha, file, { value: String(Number(alpha) / 100) + ' on a color', order: Number(alpha) })
      if (value || has('--color-' + name)) continue
    }
    // Typography: text-<size> with its line height, font-<weight>
    if ((m = /^text-(xs|sm|base|lg|[2-9]?xl)$/.exec(c)) && theme.has('--text-' + m[1]) && !has('--text-' + m[1])) {
      const size = rem(theme.get('--text-' + m[1])!) ?? 0
      const lh = theme.get('--text-' + m[1] + '--line-height') ?? ''
      const ratio = /calc\(([\d.]+) \/ ([\d.]+)\)/.exec(lh)
      const line = ratio ? Math.round(Number(ratio[1]) * 16) : Number(lh) * size || undefined
      add(sizes, c, file, { value: size + (line ? '/' + line : '') + 'px', css: size + 'px', order: size, note: line ? String(line) : undefined }); continue
    }
    if ((m = /^font-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)$/.exec(c)) && theme.has('--font-weight-' + m[1]) && !has('--font-weight-' + m[1])) {
      const w = theme.get('--font-weight-' + m[1])!
      add(weights, c, file, { value: w, css: w, order: Number(w) }); continue
    }
    // Spacing: padding, margin, gap and space at a step of Tailwind's one unit (--spacing)
    if ((m = /^(?:p[xytrblse]?|m[xytrblse]?|gap(?:-[xy])?|space-[xy])-(\d+(?:\.\d+)?)$/.exec(c)) && !has('--spacing-' + m[1])) {
      const n = Number(m[1])
      add(space, m[1], file, { value: px(n * unit) + ' · ' + (n * unit / 16) + 'rem', css: px(n * unit), order: n }); continue
    }
    // Radius: a rounded class whose radius the app doesn't declare
    if ((m = /^rounded(?:-(?:[trbl]|[se]|t[lr]|b[lr]|s[se]|e[se]))?(?:-(none|xs|sm|md|lg|xl|2xl|3xl|4xl|full))?$/.exec(c))) {
      const name = m[1] ?? ''
      if (name && has('--radius-' + name)) continue
      if (!name && has('--radius')) continue
      const value = name === 'full' ? 'fully round' : name === 'none' ? '0' : theme.get(name ? '--radius-' + name : '--radius')
      if (value) add(radius, 'rounded' + (name ? '-' + name : ''), file, { value: value === 'fully round' || value === '0' ? value : value + ' · ' + px(rem(value) ?? 0), css: name === 'full' ? '9999px' : value === '0' ? '0' : value, order: name === 'full' ? 999 : name === 'none' ? -1 : (rem(value!) ?? 0) })
      continue
    }
    // Border widths: border, border-2, ring, ring-2, ring-[3px] (a width, not a color)
    if ((m = /^(border|ring)(?:-([trblxyse]))?(?:-(\d+|\[\d+px\]))?$/.exec(c)) && !(m[1] === 'border' && m[3] === undefined && m[2] === undefined && false)) {
      const w = m[3] ? Number(m[3].replace(/[[\]px]/g, '')) : 1
      // A side (border-b) has the same width as its whole border, so it counts there
      add(borders, m[1] + (m[3] ? '-' + m[3] : ''), file, { value: w + 'px', css: w + 'px', order: w + (m[1] === 'ring' ? 0.5 : 0) }); continue
    }
    // Elevation: Tailwind's shadows
    if ((m = /^shadow(?:-(2xs|xs|sm|md|lg|xl|2xl|inner))?$/.exec(c))) {
      const name = m[1] ? '--shadow-' + m[1] : '--shadow'
      const value = theme.get(name)
      if (value && !has(name)) add(shadows, c, file, { value, css: value, order: m[1] ? stepOf(m[1]) : stepOf('') })
      continue
    }
    // Motion: transitions (Tailwind's default duration and easing, 150ms and cubic-bezier(0.4, 0, 0.2, 1) when the theme doesn't
    // set them, as sc-std-motion shows), durations, easings and animations
    if (/^transition(?:-(all|colors|opacity|shadow|transform))?$/.test(c)) {
      add(motion, 'transition-*', file, { value: (theme.get('--default-transition-duration') ?? '150ms') + ' · ' + (theme.get('--default-transition-timing-function') ?? 'cubic-bezier(0.4, 0, 0.2, 1)'), order: 0 }); continue
    }
    if ((m = /^duration-(\d+)$/.exec(c))) { add(motion, c, file, { value: m[1] + 'ms', order: 1 + Number(m[1]) / 10000 }); continue }
    if ((m = /^ease-(in|out|in-out|linear)$/.exec(c))) { const v = theme.get('--ease-' + m[1]); if (v || m[1] === 'linear') { add(motion, c, file, { value: v ?? 'linear', order: 2 }); continue } }
    if ((m = /^animate-([\w-]+)$/.exec(c))) { const v = theme.get('--animate-' + m[1]); if (v && !has('--animate-' + m[1])) { add(motion, c, file, { value: v, order: 3 }); continue } }
    // Layout: widths and grids (breakpoints come from the variants above)
    if ((m = /^max-w-([\w.]+)$/.exec(c))) {
      const v = theme.get('--container-' + m[1]) ?? (/^\d+(\.\d+)?$/.test(m[1]) ? Number(m[1]) * unit / 16 + 'rem' : undefined)
      if (v && !has('--container-' + m[1])) add(widths, c, file, { value: px(rem(v) ?? 0) + ' · ' + v, order: rem(v) ?? 0 })
      continue
    }
    if ((m = /^grid-cols-(\d+|\[.+\])$/.exec(c))) { add(grids, c, file, { value: /^\d+$/.test(m[1]) ? m[1] + ' columns' : 'written out', order: /^\d+$/.test(m[1]) ? Number(m[1]) : 99 }); continue }
    // Z-index and opacity
    if ((m = /^z-(\d+)$/.exec(c))) { add(layers, c, file, { value: m[1], order: Number(m[1]) }); continue }
    if ((m = /^opacity-(\d+)$/.exec(c))) { add(opacity, c, file, { value: String(Number(m[1]) / 100), css: String(Number(m[1]) / 100), order: Number(m[1]) }); continue }
  }
  const g = (title: string, map: Map<string, CodeValue>, note?: string): Group => ({ title, values: sorted(map), ...(note ? { note } : {}) })
  const colors: Group = { title: 'In the code only', values: [...color.values()].sort((a, b) => b.uses - a.uses || a.key.localeCompare(b.key)) }
  const groups: Record<Part, Group[]> = {
    Color: [colors],
    Typography: [g('Sizes in the code', sizes), g('Weights in the code', weights)],
    Spacing: [g('Steps in the code', space, 'p-, m-, gap- and space- classes. Step × ' + (theme.get('--spacing') ?? '0.25rem') + ' (Tailwind’s --spacing).')],
    'Radius and borders': [g('Radius in the code only', radius), g('Border widths in the code only', borders)],
    Elevation: [g('Shadows in the code', shadows)],
    Motion: [g('Motion in the code', motion, 'transition-* without a duration uses Tailwind’s default, ' + (theme.get('--default-transition-duration') ?? '150ms') + '.')],
    Layout: [g('Breakpoints in the code', breakpoints), g('Widths in the code', widths), g('Grids in the code', grids)],
    'Z-index': [g('Layers in the code', layers)],
    Opacity: [g('Opacity in the code', opacity), g('Color alphas in the code', alphas)],
    Components: []
  }
  return {
    tailwind: theme.size > 0, files: files.size,
    parts: parts.map(part => ({ part, groups: groups[part].filter(group => group.values.length), ...(part === 'Typography' && fonts[0] ? { family: fonts[0] } : {}) }))
  }
}

/** next/font families an app loads: `import { Manrope } from 'next/font/google'` in app/layout.tsx */
export function fontsOf(sources: Source[]) {
  const out: { name: string; from: string }[] = []
  for (const source of sources) for (const m of source.text.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]next\/font\/(?:google|local)['"]/g))
    for (const name of m[1].split(',').map(s => s.trim().split(/\s+as\s+/)[0]).filter(Boolean)) out.push({ name: name.replace(/_/g, ' '), from: 'next/font in ' + source.path })
  return out
}

/** How many values a part has in the code only */
export const codeCount = (reading?: PartReading) => reading ? reading.groups.reduce((n, g) => n + g.values.length, 0) : 0
