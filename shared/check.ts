// Check (build step 7): an audit of a system against the code that uses it. Pure: the server hands it the system and the
// repo's files. Four kinds of finding, each with where it is and, where one exists, the one change that fixes it:
// - a value written out in the CSS where a token holds the same value ("12px written out where spacing.3 fits")
// - text, or a focus ring, below WCAG contrast on a surface, per mode
// - tokens nothing uses, and tokens that hold the same value as another
import { contrast, distance, fromOklch, hexOf, luminance, toOklch, toRgb, type DtcgColor, type Rgb } from './color.ts'
import { readColor } from './css-tokens.ts'
import { applyChanges, cssName, hexColor, modesOf, resolveToken, valueIn, type Change, type Draft, type System, type Token } from './system.ts'
import { isAlias, weightNumbers } from './tokens.ts'
import { contrastPairs, highContrast } from './contrast.ts'

export type Source = { path: string; text: string }
export type Area = 'Contrast' | 'Color' | 'Typography' | 'Spacing' | 'Radius and borders' | 'Elevation' | 'Motion' | 'Layout' | 'Z-index' | 'Opacity' | 'Other' | 'Components'
export const checkAreas: Area[] = ['Contrast', 'Color', 'Typography', 'Spacing', 'Radius and borders', 'Elevation', 'Motion', 'Layout', 'Z-index', 'Opacity', 'Other']
// Check reads values from the code for these areas; Elevation and Motion have no check of their own yet, so they are never reported clean
const notChecked: Area[] = ['Other', 'Elevation', 'Motion']
/** What one replacement writes, and where on the line as it reads now */
export type Span = { at: number; length: number; text: string }
export type Place = { file: string; line: number; selector: string; property: string; value: string; before: string; after: string; /** What `after` replaces (none in a run saved before 0.1.6) */ spans?: Span[] }
/** The line with every span written. Spans never overlap, so each lands where it was found, whatever else the line says */
const written = (line: string, spans: Span[]) => [...spans].sort((a, b) => b.at - a.at).reduce((text, s) => text.slice(0, s.at) + s.text + text.slice(s.at + s.length), line)
/** Both lists, without a span that stands where another already does */
const joined = (spans: Span[], more: Span[]) => more.reduce((all, s) => all.some(o => s.at < o.at + o.length && o.at < s.at + s.length) ? all : [...all, s], spans)
export type Pair = { fg: string; bg: string; mode: string; ratio: number; needs: number; /** D134: an input border (sc-check-border), checked at 3 like a ring */ border?: boolean }
/** A color written out whose token holds another value in some other mode: pointing it at the token changes those modes. A Check
 *  saved by an earlier version says it in its own words */
export const changesInModes = (finding: { sub: string }) => / · (it would change in other modes|in Dark it would follow the token)$/.test(finding.sub)

export type Finding = {
  id: string; kind: 'hard-coded' | 'type-scale' | 'contrast' | 'unused' | 'duplicate' | 'missing-source'; area: Area; title: string; sub: string
  /** A component whose source file is gone (missing-source) */ component?: string
  token?: string; literal?: string; places?: Place[]; pairs?: Pair[]; tokens?: string[]
  /** A contrast finding in the system's own names ("muted.foreground on muted too low in Light, 4.3, text needs 4.5"): what an
   *  agent is asked about, while the title says it in plain words */ said?: string
  /** What the one action does, named for it (D031): "Use spacing.3", "Remove 3 tokens", "Point space.3 at spacing.3" */
  action?: string
  /** A text contrast finding asks first (build questions, "Demo Check, contrast fix"): faint text is allowed when it is only
   *  disabled or decorative, so the person says which, "Disabled only" or "Make it readable" */
  asks?: boolean
  /** Values like this one that Check left alone, with why (they aren't this area's) */
  left?: { count: number; why: string }
  /** A pending change that already fixes this finding (Check names it "Review fix" instead of drafting another) */
  fixedBy?: string
  /** The theme defined twice: the older block's lines, which the fix removes */
  theme?: ThemeTwice
}
export type ThemeTwice = { file: string; start: number; end: number; text: string; names: number; differ: number }
/** An @layer base block holding :root (and .dark) in a stylesheet that also has :root at the top level */
export function themeTwice(sources: Source[]): ThemeTwice | undefined {
  for (const { path, text } of sources) {
    if (!/\.css$/.test(path)) continue
    const lines = text.split(/\r?\n/)
    // Top-level blocks with their lines, by brace depth
    const blocks: { head: string; start: number; end: number; body: string }[] = []
    let depth = 0, start = 0, head = ''
    lines.forEach((line, i) => {
      const clean = line.replace(/\/\*.*?\*\//g, '')
      if (depth === 0 && clean.includes('{')) { start = i; head = clean.slice(0, clean.indexOf('{')).trim() }
      depth += (clean.match(/\{/g) ?? []).length - (clean.match(/\}/g) ?? []).length
      if (depth === 0 && clean.includes('}') && head) { blocks.push({ head, start, end: i, body: lines.slice(start, i + 1).join('\n') }); head = '' }
    })
    const vars = (body: string, selector: string) => {
      const at = body.search(new RegExp('(^|\\n)\\s*' + (selector === ':root' ? ':root' : '\\.dark') + '\\s*\\{'))
      if (at < 0) return new Map<string, string>()
      const open = body.indexOf('{', at), close = body.indexOf('}', open)
      return new Map([...body.slice(open + 1, close).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(v => [v[1], v[2].trim()]))
    }
    const top = { root: new Map<string, string>(), dark: new Map<string, string>() }
    for (const b of blocks) { if (b.head === ':root') for (const [k, v] of vars(b.body, ':root')) top.root.set(k, v); if (b.head === '.dark') for (const [k, v] of vars(b.body, '.dark')) top.dark.set(k, v) }
    if (!top.root.size) continue
    const old = blocks.find(b => /^@layer\s+base$/.test(b.head) && vars(b.body, ':root').size > 0)
    if (!old) continue
    const root = vars(old.body, ':root'), dark = vars(old.body, '.dark')
    const names = new Set([...root.keys(), ...dark.keys()]).size
    // shadcn's older theme wrote bare HSL triples ("0 0% 100%"); the same color as hsl(0 0% 100%) is no difference. A name only
    // the old block has (its sidebar colors) isn't a difference either: nothing else sets it
    const same = (a: string, b: string) => a.replace(/\s+/g, ' ') === b.replace(/\s+/g, ' ') || 'hsl(' + a + ')' === b.replace(/\s+/g, ' ')
    const differ = [...root].filter(([k, v]) => top.root.has(k) && !same(v, top.root.get(k)!)).length + [...dark].filter(([k, v]) => top.dark.has(k) && !same(v, top.dark.get(k)!)).length
    return { file: path, start: old.start + 1, end: old.end + 1, text: old.body, names, differ }
  }
  return undefined
}
/** A failing pair Declar couldn't confirm is used together (build questions, 14 Dec 00:52): no finding, no fix; one quiet line */
export type QuietPair = { fg: string; bg: string; kind: 'text' | 'ring' | 'border'; ratios: { mode: string; ratio: number; needs: number }[] }
export type CheckResult = { findings: Finding[]; clean: Area[]; files: number; paths?: string[]; tokens: number; modes: string[]; unconfirmed?: QuietPair[]
  /** The system's own contrast pairs Contrast checked against, for the reply's one line (design, 14 Dec 01:47) */ oracle?: { name: string; pairs: number } }
const oracleOf = (system: System) => system.contrastPairs?.owner ? { oracle: { name: system.contrastPairs.owner, pairs: system.contrastPairs.pairs.length } } : {}

// ---------- Areas, as the project's areas split tokens (src/app/model.ts areaOf)
/** A size token of the type scale (font.size.1, font-size-lg) */
export const fontSizeName = /(^|[.-])font[.-]?size([.-]|$)/i
/** A font size token: named as one (font.size.1), or a size or scale step under a typography group, as Figma files write them
 *  (figma/sds: typography_primitives.scale-03, typography.heading.size-small; numbers with no unit, px) */
export const isFontSizeKey = (key: string) => fontSizeName.test(key) || (/^typography/i.test(key) && /(^|[.-])(size|scale)([.-]|$)/i.test(key.split('.').pop()!))
/** The area a token is in (PRD d072 section 3, "Area rule (exact)", 13 Dec 19:55): by $type first, then a dimension or number
 *  by its path's segments (case-insensitive, a whole segment or a camelCase part, or a part between hyphens or underscores as
 *  CSS and Figma names write words: Root-Font-Size, outline-width); everything else is Other. One rule for every
 *  Overview, receipt, count and Check. When words of two areas are in one path, Typography wins, then Radius (letterSpacing is
 *  Typography, borderRadius is Radius). */
export function areaOf(key: string, token: Pick<Token, 'type'> & { extensions?: Token['extensions'] }): Area {
  if (token.type === 'color') return 'Color'
  // A size, line height or letter spacing added as type keeps that in its $extensions (4.12, sc-typography-add-size)
  if (token.extensions?.['org.declar.font']) return 'Typography'
  if (token.type === 'typography' || token.type === 'fontFamily' || token.type === 'fontWeight') return 'Typography'
  if (token.type === 'shadow') return 'Elevation'
  if (token.type === 'duration' || token.type === 'cubicBezier' || token.type === 'transition') return 'Motion'
  if (token.type === 'border' || token.type === 'strokeStyle') return 'Radius and borders'
  if (token.type === 'dimension' || token.type === 'number') {
    const words = new Set(key.split('.').flatMap(segment => [segment, ...segment.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[ _-]+/)]).map(word => word.toLowerCase()))
    // lineHeight and line-height are the same word
    const read = ' ' + key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[. _-]+/).join(' ').toLowerCase() + ' '
    const has = (list: string[]) => list.some(word => words.has(word))
    if (has(['font', 'fontsize', 'text', 'lineheight', 'lineboxheight', 'letterspacing']) || / (line height|letter spacing) /.test(read)) return 'Typography'
    if (has(['radius', 'radii', 'rounded', 'corner', 'border', 'stroke', 'outline'])) return 'Radius and borders'
    // Z-index, then Opacity, then Layout words, all before Spacing (PRD d072 area rule, updated 17 Dec 11:50): Codex's z-index-* and
    // opacity-*, Primer's breakpoint.* and viewportRange.*, Tailwind's screens.md, layout.md.margin and grid.gutter
    if (has(['zindex']) || (words.has('z') && words.has('index'))) return 'Z-index'
    if (has(['opacity'])) return 'Opacity'
    if (has(['layout', 'breakpoint', 'breakpoints', 'screen', 'screens', 'viewport', 'viewportrange', 'grid', 'column', 'columns', 'container'])) return 'Layout'
    if (has(['space', 'spacing', 'spacer', 'gap', 'gutter', 'inset', 'padding', 'margin'])) return 'Spacing'
  }
  return 'Other'
}

// ---------- A stylesheet's declarations, with the line each starts on and the rule it sits in
export type Declaration = { selector: string; property: string; value: string; line: number; /** Where the value starts on that line; -1 when it starts on a later one */ at: number; atRules: string[] }
export function declarations(css: string): Declaration[] {
  // Comments become spaces, keeping line breaks, so line numbers stay true
  const text = css.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
  const out: Declaration[] = []
  const stack: string[] = []
  let buf = '', bufLine = 1, bufAt = 0, pos = 0, line = 1, quote = '', paren = 0
  const flush = () => {
    const body = buf.trim()
    const colon = body.indexOf(':')
    const selector = [...stack].reverse().find(s => !s.startsWith('@')) ?? ''
    if (colon > 0 && stack.length && selector) {
      const property = body.slice(0, colon).trim().toLowerCase()
      if (/^-?-?[a-z][\w-]*$/i.test(property)) out.push({ selector, property, value: body.slice(colon + 1).trim().replace(/\s*!important$/, ''), line: bufLine + (buf.match(/^\s*/)![0].match(/\n/g)?.length ?? 0), at: startOf(buf), atRules: stack.filter(s => s.startsWith('@')) })
    }
    buf = ''; bufLine = line; bufAt = pos
  }
  /** The column of the value: found by where the declaration stands, because its text can stand earlier on the line (6px inside 36px) */
  const startOf = (buf: string) => {
    const name = buf.match(/^\s*/)![0].length, value = /^\s*/.exec(buf.slice(buf.indexOf(':') + 1))![0].length + buf.indexOf(':') + 1
    return buf.slice(name, value).includes('\n') ? -1 : bufAt + value - (text.lastIndexOf('\n', bufAt + value - 1) + 1)
  }
  for (const c of text) {
    pos += c.length
    if (quote) { buf += c; if (c === quote) quote = ''; if (c === '\n') line++; continue }
    if (c === '"' || c === "'") { quote = c; buf += c; continue }
    if (c === '(') paren++
    if (c === ')') paren--
    if (c === '{' && !paren) { stack.push(buf.trim().replace(/\s+/g, ' ')); buf = ''; bufLine = line; bufAt = pos }
    else if (c === '}' && !paren) { flush(); stack.pop() }
    else if (c === ';' && !paren) flush()
    else buf += c
    if (c === '\n') line++
  }
  return out
}

// ---------- Values
const pxOf = (value: unknown) => {
  const v = value as { value: number; unit: string }
  return v && typeof v === 'object' && typeof v.value === 'number' ? (v.unit === 'rem' ? v.value * 16 : v.value) : undefined
}
function resolved(system: System, key: string, mode?: string) {
  try { return resolveToken(system.tokens, key, mode).value } catch { return undefined }
}
const rgbOf = (value: unknown) => value && typeof value === 'object' && 'colorSpace' in (value as object) ? toRgb(value as DtcgColor) : undefined
const same = (a: Rgb, b: Rgb) => Math.round(a.r * 255) === Math.round(b.r * 255) && Math.round(a.g * 255) === Math.round(b.g * 255) && Math.round(a.b * 255) === Math.round(b.b * 255) && Math.abs(a.a - b.a) < 0.005

// ---------- Font sizes: the ones the code writes out, and the ones the system holds
export type FontSizeUse = { file: string; line: number; at: number; selector: string; value: string; px: number; before: string }
/** Every `font-size: 14px` / `0.875rem` the stylesheets write out on one line (a var() or a calc() already reads something else). */
export function fontSizeUses(sources: Source[]): FontSizeUse[] {
  const out: FontSizeUse[] = []
  for (const source of sources) {
    if (!/\.(css|scss)$/.test(source.path)) continue
    const lines = source.text.split(/\r?\n/)
    for (const decl of declarations(source.text)) {
      if (decl.property !== 'font-size') continue
      const m = /^(\d*\.?\d+)(px|rem)$/.exec(decl.value)
      const before = lines[decl.line - 1] ?? ''
      if (!m || decl.at < 0) continue
      out.push({ file: source.path, line: decl.line, at: decl.at, selector: decl.selector, value: decl.value, px: m[2] === 'rem' ? parseFloat(m[1]) * 16 : parseFloat(m[1]), before })
    }
  }
  return out
}
/** The sizes (px) the system's type tokens hold: the size of each type style and each size token. */
export function typeSizesIn(system: System) {
  const sizes = new Set<number>()
  for (const [key, token] of Object.entries(system.tokens)) {
    if ((token.type === 'dimension' || token.type === 'number') && isFontSizeKey(key)) { const value = resolved(system, key); const px = typeof value === 'number' ? value : pxOf(value); if (px !== undefined) sizes.add(px) }
    if (token.type === 'typography') {
      const size = (token.value as { fontSize?: unknown }).fontSize
      const value = typeof size === 'string' && isAlias(size) ? resolved(system, size.slice(1, -1)) : size
      const px = pxOf(value)
      if (px !== undefined) sizes.add(px)
    }
  }
  return sizes
}

const spacingProps = /^(margin|padding)(-(top|right|bottom|left|inline|block)(-(start|end))?)?$|^(row-|column-)?gap$|^inset(-(inline|block))?$/
const radiusProps = /^border(-(top|bottom|start|end)-(left|right|start|end))?-radius$/
const colorProps = /^(color|background|background-color|border(-(top|right|bottom|left|inline|block))?(-color)?|outline(-color)?|fill|stroke|caret-color|text-decoration-color|column-rule-color|accent-color)$/
// Color literals inside a value: hex, and the CSS color functions Declar reads
const colorLiteral = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\([^()]*\)/gi
const pxLiteral = /(?<![\w.-])(\d+(?:\.\d+)?)(px|rem)\b/g

const isTokenFile = (decl: Declaration) => decl.property.startsWith('--') || decl.atRules.some(rule => rule.startsWith('@theme'))

/** How often each CSS variable is read with var() across the repo's files. */
function usage(sources: Source[]) {
  const used = new Map<string, number>()
  const bump = (name: string) => used.set(name, (used.get(name) ?? 0) + 1)
  // Tailwind 4 (D118): an @theme block only exposes a variable to the classes (shadcn's `--color-primary: var(--primary)`), so
  // its var() is no read of its own. A class that names the theme variable (bg-primary, rounded-md) is the read, of the theme
  // variable and of every variable it points at.
  const theme = new Map<string, string[]>()
  const block = /@theme[^{]*\{[^}]*\}/g
  for (const { path, text } of sources) if (/\.css$/.test(path)) for (const b of text.match(block) ?? []) for (const m of b.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) theme.set(m[1], [...m[2].matchAll(/var\(\s*(--[\w-]+)/g)].map(v => v[1]))
  const read = (name: string) => { bump(name); for (const to of theme.get(name) ?? []) bump(to) }
  for (const { path, text } of sources) for (const m of (/\.css$/.test(path) ? text.replace(block, '') : text).matchAll(/var\(\s*(--[\w-]+)/g)) read(m[1])
  if (theme.size) {
    // Plain .ts and .js files hold classes too, as Tailwind reads them: a color only `variants.ts` named was called unused (23 Dec)
    const spaced = ['p', 'px', 'py', 'pt', 'pr', 'pb', 'pl', 'ps', 'pe', 'm', 'mx', 'my', 'mt', 'mr', 'mb', 'ml', 'ms', 'me', 'gap', 'gap-x', 'gap-y', 'space-x', 'space-y', 'w', 'h', 'size', 'min-w', 'min-h', 'max-w', 'max-h', 'inset', 'inset-x', 'inset-y', 'top', 'right', 'bottom', 'left', 'start', 'end', 'translate-x', 'translate-y', 'basis', 'indent', 'scroll-m', 'scroll-mt', 'scroll-p', 'scroll-pt', 'border-spacing']
    const spaces: Record<string, string[]> = { color: ['bg', 'text', 'border', 'border-x', 'border-y', 'border-t', 'border-r', 'border-b', 'border-l', 'ring', 'ring-offset', 'outline', 'fill', 'stroke', 'from', 'via', 'to', 'divide', 'placeholder', 'decoration', 'accent', 'caret', 'shadow'], radius: ['rounded', 'rounded-t', 'rounded-r', 'rounded-b', 'rounded-l', 'rounded-tl', 'rounded-tr', 'rounded-bl', 'rounded-br'], shadow: ['shadow'], font: ['font'], text: ['text'],
      // The rest of what @theme can hold (tailwindcss.com/docs/theme): a value only classes read isn't unused (22 Dec)
      'font-weight': ['font'], leading: ['leading'], tracking: ['tracking'], ease: ['ease'], animate: ['animate'], aspect: ['aspect'], perspective: ['perspective'], blur: ['blur', 'backdrop-blur'],
      'inset-shadow': ['inset-shadow'], 'drop-shadow': ['drop-shadow'], 'text-shadow': ['text-shadow'], container: ['max-w', 'min-w', 'w', 'basis', 'columns'], spacing: spaced }
    const byClass = new Map<string, string[]>()
    // text-lg reads its line height too (--text-lg--line-height)
    for (const name of theme.keys()) for (const [space, prefixes] of Object.entries(spaces)) if (name.startsWith('--' + space + '-')) for (const prefix of prefixes) { const own = prefix + '-' + name.slice(space.length + 3).split('--')[0]
      // --text-3_5xl is text-3.5xl in a class: called unused, it was offered for removal while the app used it (30 Dec)
      for (const cls of new Set([own, own.replace(/(?<=\d)_(?=\d)/g, '.')])) byClass.set(cls, [...(byClass.get(cls) ?? []), name]) }
    const step = new RegExp('^(' + spaced.join('|') + ')-[\\d.]+$')
    for (const { path, text: raw } of sources) if (/\.([cm]?[jt]sx?|mdx|html|vue|svelte|astro|css)$/.test(path))
      for (const word of (path.endsWith('.css') ? [...raw.matchAll(/@apply\s+([^;]+);/g)].map(m => m[1]).join(' ') : raw).split(/[\s"'`{}$(),;=<>]+/)) {
        const said = word.split(/:(?![^[]*\])/), cls = said.pop()!.replace(/^!/, '').replace(/\/\d+$/, '').replace(/^-/, '')
        for (const name of byClass.get(cls) ?? []) read(name)
        if (theme.has('--spacing') && !byClass.has(cls) && step.test(cls)) read('--spacing')
        for (const variant of said) { const name = variant.startsWith('@') ? '--container-' + variant.slice(1).replace(/^(max|min)-/, '') : '--breakpoint-' + variant.replace(/^(max|min)-/, ''); if (theme.has(name)) read(name) }
      }
  }
  return used
}
/** Custom properties the repo's stylesheets define. */
function defined(sources: Source[]) {
  const names = new Set<string>()
  for (const { path, text } of sources) if (/\.(css|scss|less)$/.test(path)) for (const m of text.matchAll(/(--[\w-]+)\s*:/g)) names.add(m[1])
  return names
}

// ---------- Contrast: the pairs are shared/contrast.ts contrastPairs, by role, the same as the Contrast view


/** One part of a Check, as the work stage shows it (sc-check-working): contrast once per mode, then each area Check reads from the code. */
export type CheckStep = { label: string; areas: Area[]; mode?: string }
export function checkSteps(system: System): CheckStep[] {
  const modes = modesOf(system)
  const contrast: CheckStep[] = modes.length > 1 ? modes.map(mode => ({ label: 'Contrast in ' + mode, areas: ['Contrast'], mode })) : [{ label: 'Contrast', areas: ['Contrast'] }]
  return [...contrast, ...(['Color', 'Typography', 'Spacing', 'Radius and borders'] as const).map(area => ({ label: area, areas: [area] as Area[] }))]
}
/** The areas no step names (unused or duplicate Elevation, Motion and Other tokens): read after the steps, with no step of their own */
export const unsteppedAreas: Area[] = checkAreas.filter(area => !['Contrast', 'Color', 'Typography', 'Spacing', 'Radius and borders'].includes(area))

/** Puts step results back together: one contrast finding per token across modes, in Check's order, clean areas as one run reports them. */
export function joinSteps(system: System, sources: Source[], parts: CheckResult[], failed: Area[] = []): CheckResult {
  const modes = modesOf(system)
  const contrast = new Map<string, Pair[]>()
  for (const part of parts) for (const finding of part.findings) if (finding.kind === 'contrast') contrast.set(finding.token!, [...(contrast.get(finding.token!) ?? []), ...finding.pairs!])
  // Pairs in the order one run finds them: Contrast's own pairs, mode by mode
  const pairAt = new Map<string, number>()
  contrastPairs(system).forEach((pair, i) => { if (!pairAt.has(pair.fg + '|' + pair.bg)) pairAt.set(pair.fg + '|' + pair.bg, i) })
  const modeAt = (mode: string) => (modes.length ? modes : ['']).indexOf(mode)
  const at = (pair: Pair) => (pairAt.get(pair.fg + '|' + pair.bg) ?? 0) * 100 + modeAt(pair.mode)
  for (const list of contrast.values()) list.sort((a, b) => at(a) - at(b))
  const findings = [...parts.flatMap(part => part.findings.filter(finding => finding.kind !== 'contrast')), ...contrastFindings(contrast, modes, system)]
  findings.sort((a, b) => order(a) - order(b))
  const withFindings = new Set(findings.map(f => f.area))
  const first = parts[0]
  // The quiet pairs of each mode's step, one row per pair (00:52)
  const quiet = new Map<string, QuietPair>()
  for (const part of parts) for (const q of part.unconfirmed ?? []) { const was = quiet.get(q.fg + '|' + q.bg); if (was) was.ratios.push(...q.ratios); else quiet.set(q.fg + '|' + q.bg, { ...q, ratios: [...q.ratios] }) }
  return { findings, clean: checkAreas.filter(area => !notChecked.includes(area) && !withFindings.has(area) && !failed.includes(area)), files: first?.files ?? 0, paths: first?.paths ?? [], tokens: first?.tokens ?? 0, modes, ...(quiet.size ? { unconfirmed: [...quiet.values()] } : {}), ...(notChecked.includes('Contrast') || failed.includes('Contrast') ? {} : oracleOf(system)) }
}
const order = (f: Finding) => checkAreas.indexOf(f.area) * 10 + ['contrast', 'hard-coded', 'type-scale', 'duplicate', 'unused'].indexOf(f.kind)
const r1 = (n: number) => (Math.floor(n * 10 + 1e-9) / 10).toFixed(1)  // one decimal, as everywhere the app shows a ratio
/** Text whose name or description says it is meant to be quiet (muted, subtle, placeholder, disabled, faint, a low ink step such
 *  as ink.4) may be disabled-only; role text (accent, danger, success, attention, link, default) never is (design, 14 Dec 01:47) */
const quietWords = ['muted', 'subtle', 'placeholder', 'disabled', 'faint']
const roleWords = ['accent', 'danger', 'success', 'attention', 'link', 'default']
export function deEmphasized(key: string, system: System) {
  const words = key.split(/[.\-_]|(?=[A-Z])/).map(word => word.toLowerCase()).filter(Boolean)
  if (words.some(word => roleWords.includes(word))) return false
  const lowInk = words[0] === 'ink' && Number(words.at(-1)) >= 3
  const description = (system.tokens[key]?.description ?? '').toLowerCase()
  return lowInk || words.some(word => quietWords.includes(word)) || quietWords.some(word => description.includes(word))
}

/** A text or ring token in plain words (20 Dec; sc-std-check): muted.foreground is "Muted text", destructive.foreground
 *  "Danger text", foreground "Text", ring "Ring". The token's own name stays in the row's sub. */
export function plainName(key: string, ring: boolean, border = false) {
  const words = key.replace(/^colou?r[.-]/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[.\-_\s]+/)
    .filter(w => w && !/^(fg|foreground|text|on|ink|default|color|ring|outline|focus)$/.test(w) && !(border && /^(border|line|stroke|rest)$/.test(w))).map(w => w === 'destructive' ? 'danger' : w)
  // D134: an input border reads "Input border" (shadcn's input, line.input, border.input)
  const name = [...words, border ? 'border' : ring ? 'ring' : 'text'].join(' ')
  return name[0].toUpperCase() + name.slice(1)
}

function contrastFindings(failing: Map<string, Pair[]>, modes: string[], system: System): Finding[] {
  const all = failing.size ? contrastPairs(system) : []
  return [...failing].map(([fg, list]) => {
    const inModes = [...new Set(list.map(p => p.mode).filter(Boolean))]
    const ratios = list.map(p => p.ratio)
    const lo = Math.min(...ratios), hi = Math.max(...ratios)
    const border = !!list[0].border, ring = list[0].needs === 3 && !border
    const surfaces = [...new Set(list.map(p => p.bg))]
    const where = inModes.length && inModes.length < Math.max(1, modes.length) ? ' in ' + inModes.join(' and ') : ''
    const fix = contrastFix(system, fg, list, all)
    const numbers = (r1(lo) === r1(hi) ? r1(lo) : r1(lo) + ' to ' + r1(hi)) + ', ' + (border ? 'input borders' : ring ? 'a ring' : 'text') + ' need' + (border ? '' : 's') + ' ' + list[0].needs
    const dash = (key: string) => key.replace(/\./g, '-')
    return {
      id: 'contrast|' + fg, kind: 'contrast', area: 'Contrast', token: fg, pairs: list,
      // Plain words on the row (20 Dec: "Muted text too faint in Light"); the pair by its names in the sub
      title: plainName(fg, ring, border) + ' too faint' + (surfaces.length > 1 ? ' on ' + surfaces.length + ' surfaces' : '') + where,
      sub: 'Contrast · ' + dash(fg) + (surfaces.length === 1 ? ' on ' + dash(surfaces[0]) : '') + ', ' + numbers,
      said: (ring || border ? fg + ' too faint' + where : surfaces.length === 1 ? fg + ' on ' + surfaces[0] + ' too low' + where : fg + ' too low on ' + surfaces.length + ' surfaces' + where) + ', ' + numbers,
      ...(fix ? { action: fix.title } : {}),
      // "Disabled only" is a second answer, only for de-emphasized text, never alone (design, 14 Dec 01:47)
      ...(!ring && fix && deEmphasized(fg, system) ? { asks: true } : {})
    } satisfies Finding
  })
}

/** Checks the system against the code. With only, checks just those areas (and, for contrast, one mode): one step of the work stage. */
/** shadcn's theme roles (ui.shadcn.com/docs/theming), as a system key: background, card.foreground, chart.1, sidebar.primary */
const isShadcnRole = (key: string) => /^(background|foreground|card|popover|primary|secondary|muted|accent|destructive|border|input|ring|chart|sidebar)([.-](foreground|\d+|primary|accent|border|ring)){0,2}$/.test(key.replace(/^color\./, ''))

export function check(system: System, sources: Source[], options: { level?: 'AA' | 'AAA'; only?: { areas: Area[]; mode?: string }; /** The app has a components.json: shadcn's roles are paired on purpose */ shadcn?: boolean } = {}): CheckResult {
  const wants = (area: Area) => !options.only || options.only.areas.includes(area)
  const findings: Finding[] = []
  const modes = modesOf(system)
  const level = options.level ?? system.contrast ?? 'AA'
  const used = usage(sources)
  const defs = defined(sources)
  const keys = Object.keys(system.tokens)
  // A token's variable can be written into the code when a stylesheet defines it, or the code already reads the system's
  // variables from somewhere Check doesn't see (a tokens file generated at build or run time).
  const runtime = keys.some(key => used.has(cssName(key)) && !defs.has(cssName(key)))
  // The token's own CSS variable where the import recorded one (figma/sds: --sds-typography-scale-03), else Declar's
  const bareIn = new Map(sources.filter(source => /\.css$/.test(source.path)).flatMap(({ text }) => [...text.matchAll(/(--[\w-]+)\s*:\s*(?:(-?[\d.]+(?:deg)?\s+[\d.]+%\s+[\d.]+%)|\d{1,3}[\s,]+\d{1,3}[\s,]+\d{1,3})\s*(?:\/[^;}]*)?[;}]/g)].map(m => [m[1], m[2] ? 'hsl' : 'rgb'] as const)))
  const variable = (key: string) => { const code = system.tokens[key].extensions?.['org.declar.code'] as { variable?: unknown } | undefined; return typeof code?.variable === 'string' && /^--[A-Za-z0-9_-]+$/.test(code.variable) ? code.variable : cssName(key) }
  // A Tailwind 3 color is a class name (bg-blue-600) with no variable behind it: var() would paint nothing there
  const classOnly = (key: string) => typeof (system.tokens[key].extensions?.['org.declar.code'] as { theme?: unknown } | undefined)?.theme === 'string'
  const available = (key: string) => !classOnly(key) && (runtime || defs.has(cssName(key)) || used.has(cssName(key)) || defs.has(variable(key)) || used.has(variable(key)))
  // Tokens other tokens point at (a palette's steps) come first, then the ones the code reads most
  const pointedAt = new Map<string, number>()
  for (const token of Object.values(system.tokens)) for (const mode of [undefined, ...modes.slice(1)]) JSON.stringify(valueIn(token, mode)).replace(/\{([\w.-]+)\}/g, (_, key) => { pointedAt.set(key, (pointedAt.get(key) ?? 0) + 1); return '' })
  const popularity = (key: string) => used.get(cssName(key)) ?? 0
  const better = (a: string, b: string) => (pointedAt.get(b) ?? 0) - (pointedAt.get(a) ?? 0) || popularity(b) - popularity(a) || Number(!!system.tokens[b].description) - Number(!!system.tokens[a].description) || a.length - b.length || a.localeCompare(b)

  // ---------- 1. Hard-coded values that a token holds
  const byPx = new Map<string, Map<number, string[]>>([['Spacing', new Map()], ['Radius and borders', new Map()], ['Typography', new Map()]])
  const colorTokens: [string, Rgb][] = []
  for (const key of keys) {
    const token = system.tokens[key]
    const area = areaOf(key, token)
    if (!available(key)) continue
    if (area === 'Spacing' || (area === 'Radius and borders' && /(^|[.-])(radius|radii|rounded|corner)|^r\./i.test(key))) {
      const px = pxOf(resolved(system, key))
      // Only tokens that hold the same value in every mode: swapping them in changes nothing on screen
      if (px === undefined || px <= 0 || modes.slice(1).some(mode => pxOf(resolved(system, key, mode)) !== px)) continue
      const list = byPx.get(area)!.get(px) ?? []
      byPx.get(area)!.set(px, [...list, key])
    }
    if (token.type === 'color') { const rgb = rgbOf(resolved(system, key)); if (rgb) colorTokens.push([key, rgb]) }
    // A font size a type token holds (usability capture-6304973: SDS's 16px is typography_primitives.scale-03)
    if ((token.type === 'dimension' || token.type === 'number') && isFontSizeKey(key)) {
      const pxIn = (mode?: string) => { const value = resolved(system, key, mode); return typeof value === 'number' ? value : pxOf(value) }
      const px = pxIn()
      if (px === undefined || px <= 0 || modes.slice(1).some(mode => pxIn(mode) !== px)) continue
      byPx.get('Typography')!.set(px, [...byPx.get('Typography')!.get(px) ?? [], key])
    }
  }
  const groups = new Map<string, { area: Area; token: string; literal: string; places: Place[]; dark: boolean }>()
  const allPx = new Map<string, Map<string, number>>() // literal -> property kind -> count, for "left alone"
  for (const source of (['Color', 'Spacing', 'Radius and borders', 'Typography'] as Area[]).some(wants) ? sources : []) {
    if (!/\.(css|scss)$/.test(source.path)) continue
    const lines = source.text.split(/\r?\n/)
    for (const decl of declarations(source.text)) {
      if (isTokenFile(decl)) continue
      const lineText = lines[decl.line - 1] ?? ''
      // Edit only a declaration that sits on one line, exactly as written
      const at = decl.at >= 0 && lineText.startsWith(decl.value, decl.at) ? decl.at : -1
      const multiline = at < 0
      const area: Area | undefined = spacingProps.test(decl.property) ? 'Spacing' : radiusProps.test(decl.property) ? 'Radius and borders' : decl.property === 'font-size' ? 'Typography' : colorProps.test(decl.property) ? 'Color' : undefined
      for (const m of decl.value.matchAll(pxLiteral)) {
        const px = m[2] === 'rem' ? parseFloat(m[1]) * 16 : parseFloat(m[1])
        const kinds = allPx.get(m[0]) ?? new Map<string, number>()
        kinds.set(decl.property, (kinds.get(decl.property) ?? 0) + 1); allPx.set(m[0], kinds)
        if (multiline || !area || area === 'Color' || decl.value.includes('calc(') || decl.value.startsWith('-')) continue
        const candidates = byPx.get(area)?.get(px)
        if (!candidates?.length) continue
        const token = [...candidates].sort(better)[0]
        record(area, token, m[0], source, decl, lineText, at, false)
      }
      if (area === 'Color' && !multiline) for (const m of decl.value.matchAll(colorLiteral)) {
        const parsed = readColor(m[0]); const rgb = parsed && toRgb(parsed)
        if (!rgb) continue
        const matches = colorTokens.filter(([, value]) => same(value, rgb)).map(([key]) => key)
        if (!matches.length) continue
        const steady = (key: string) => !modes.slice(1).some(mode => { const other = rgbOf(resolved(system, key, mode)); return !!other && !same(other, rgb) })
        const token = [...matches].sort((a, b) => Number(steady(b)) - Number(steady(a)) || better(a, b))[0]
        const dark = modes.slice(1).some(mode => { const other = rgbOf(resolved(system, token, mode)); return !!other && !same(other, rgb) })
        record('Color', token, m[0], source, decl, lineText, at, dark)
      }
    }
  }
  // The token as the code reads it: its own CSS variable where the import recorded one (--sds-typography-scale-03), else
  // Declar's; a plain number (Figma's unitless px) is multiplied into px
  function codeUse(key: string) {
    // A variable that holds a bare "0 0% 9%" or "59 130 246" is a color only inside hsl() or rgb()
    const fn = system.tokens[key].type === 'color' ? bareIn.get(variable(key)) : undefined
    if (fn) return fn + '(var(' + variable(key) + '))'
    if (variable(key) !== cssName(key)) return 'var(' + variable(key) + ')'
    return system.tokens[key].type === 'number' ? 'calc(var(' + cssName(key) + ') * 1px)' : 'var(' + cssName(key) + ')'
  }
  function record(area: Area, token: string, literal: string, source: Source, decl: Declaration, lineText: string, at: number, dark: boolean) {
    if (!wants(area)) return
    const id = area + '|' + token + '|' + literal.toLowerCase()
    const group = groups.get(id) ?? { area, token, literal, places: [], dark }
    groups.set(id, group)
    const spans = [...decl.value.matchAll(new RegExp('(?<![\\w.#-])' + literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w-])', 'gi'))].map(m => ({ at: at + m.index, length: m[0].length, text: codeUse(token) }))
    const existing = group.places.find(p => p.file === source.path && p.line === decl.line)
    // A line with several rules can write the value in more than one of them: one place, and every one of them is fixed
    if (existing) { existing.spans = joined(existing.spans!, spans); existing.after = written(lineText, existing.spans); return }
    group.places.push({ file: source.path, line: decl.line, selector: decl.selector, property: decl.property, value: decl.value, before: lineText, after: written(lineText, spans), spans })
  }
  for (const group of groups.values()) {
    const n = group.places.length
    const files = [...new Set(group.places.map(p => p.file))]
    const other = [...(allPx.get(group.literal)?.entries() ?? [])].filter(([prop]) => !(group.area === 'Spacing' ? spacingProps : group.area === 'Typography' ? /^font-size$/ : radiusProps).test(prop)).reduce((sum, [, count]) => sum + count, 0)
    findings.push({
      id: 'hard-coded|' + group.token + '|' + group.literal.toLowerCase(), kind: 'hard-coded', area: group.area, token: group.token, literal: group.literal,
      title: group.literal + ' written out where ' + group.token + ' fits',
      sub: group.area + ' · ' + n + (n === 1 ? ' place' : ' places') + ' in ' + (files.length === 1 ? files[0] : files.length + ' files') + (group.dark ? ' · it would change in other modes' : ''),
      places: group.places, action: 'Use ' + group.token,
      ...(group.area !== 'Color' && other ? { left: { count: other, why: 'not ' + (group.area === 'Spacing' ? 'spacing' : 'radius') } } : {})
    })
  }

  // ---------- 1b. Font sizes written out where no type token holds them: one finding, fixed by making a type scale
  const uses = fontSizeUses(sources)
  const held = typeSizesIn(system)
  const loose = uses.filter(use => !held.has(use.px))
  if (loose.length && wants('Typography')) {
    const sizes = new Set(loose.map(use => use.px))
    const files = [...new Set(loose.map(use => use.file))]
    findings.push({
      id: 'type-scale', kind: 'type-scale', area: 'Typography',
      title: sizes.size + (sizes.size === 1 ? ' font size' : ' font sizes') + ' written out where no type token exists',
      sub: 'Typography · ' + loose.length + (loose.length === 1 ? ' place' : ' places') + ' in ' + (files.length === 1 ? files[0] : files.length + ' files'),
      places: loose.map(use => ({ file: use.file, line: use.line, selector: use.selector, property: 'font-size', value: use.value, before: use.before, after: use.before })),
      action: 'Make a type scale'
    })
  }

  // ---------- 2. Contrast per mode (WCAG 2.2: text 4.5, or 7 at AAA; a focus ring against its surface 3)
  const needsText = level === 'AAA' ? 7 : 4.5
  const failing = new Map<string, Pair[]>()
  // The pairs are the Contrast view's own (shared/contrast.ts contrastPairs: by role, build questions "Contrast pairs"), so Check,
  // the Contrast page and a references draft never disagree about what fails
  // Only confirmed pairs are findings (build questions, 14 Dec 00:52); a failing pair Declar couldn't confirm goes on the quiet line
  const unconfirmed: QuietPair[] = []
  for (const pair of wants('Contrast') ? contrastPairs(system) : []) {
    const quiet: QuietPair['ratios'] = []
    for (const mode of (modes.length ? modes : ['']).filter(mode => options.only?.mode === undefined || mode === options.only.mode)) {
      const measured = pair.modes[mode]
      if (!measured) continue
      // Pass or fail on the unrounded ratio (4.4968 fails 4.5); cut to two decimals only for the row
      const ratio = Math.floor(measured.ratio * 100) / 100
      // A high-contrast mode needs 7 for text and 4.5 for a ring or border (00:50, 6)
      const need = highContrast(mode) ? (pair.kind === 'text' ? 7 : 4.5) : pair.kind !== 'text' ? 3 : needsText
      if (measured.ratio >= need) continue
      if (pair.confirmed) failing.set(pair.fg, [...(failing.get(pair.fg) ?? []), { fg: pair.fg, bg: pair.bg, mode, ratio, needs: need, ...(pair.kind === 'border' ? { border: true } : {}) }])
      else quiet.push({ mode, ratio, needs: need })
    }
    if (quiet.length) unconfirmed.push({ fg: pair.fg, bg: pair.bg, kind: pair.kind, ratios: quiet })
  }
  findings.push(...contrastFindings(failing, modes, system))

  // ---------- 3. Unused tokens: no var() reads them, and no other token points at them
  // A token another finding points the code at is not unused: the code only hasn't been pointed at it yet
  const referenced = new Set<string>([...groups.values()].map(group => group.token))
  for (const token of Object.values(system.tokens)) for (const mode of [undefined, ...modes.slice(1)]) JSON.stringify(valueIn(token, mode)).replace(/\{([\w.-]+)\}/g, (_, key) => { referenced.add(key); return '' })
  if (used.size) {
    const unused = new Map<Area, string[]>()
    for (const key of keys) {
      if (used.has(cssName(key)) || referenced.has(key)) continue
      // A typography token is read through its parts (--type-body-font-size)
      if (system.tokens[key].type === 'typography' && [...used.keys()].some(name => name.startsWith(cssName(key) + '-'))) continue
      const area = areaOf(key, system.tokens[key])
      unused.set(area, [...(unused.get(area) ?? []), key])
    }
    // A numbered family nothing reads is its own row (sc-std-check: "5 chart colors aren’t used", chart-1 to chart-5); the rest
    // of an area's unused tokens stay one row
    const familyOf = (key: string) => /^(.+)[.-]\d+$/.exec(key)?.[1]
    for (const [area, list] of unused) {
      if (!wants(area)) continue
      const families = new Map<string, string[]>()
      for (const key of list) { const f = familyOf(key); if (f) families.set(f, [...(families.get(f) ?? []), key]) }
      for (const [family, members] of families) {
        if (members.length < 2) continue
        members.sort((x, y) => x.localeCompare(y, 'en', { numeric: true }))
        findings.push({ id: 'unused|' + area + '|' + family, kind: 'unused', area, tokens: members,
          title: members.length + ' ' + family + (area === 'Color' ? ' colors' : ' tokens') + ' aren’t used',
          sub: area + ' · ' + members[0] + ' to ' + members.at(-1) + ', no code reads them and no token points at them',
          action: 'Remove ' + members.length + ' tokens' })
        for (const key of members) list.splice(list.indexOf(key), 1)
      }
      if (list.length) unused.set(area, list); else unused.delete(area)
    }
    for (const [area, list] of unused) if (wants(area)) findings.push({
      id: 'unused|' + area, kind: 'unused', area, tokens: list,
      title: list.length === 1 ? list[0] + ' isn’t used' : list.length + ' ' + area.toLowerCase() + ' tokens aren’t used',
      sub: area + ' · no code reads ' + (list.length === 1 ? 'it' : 'them') + ' and no token points at ' + (list.length === 1 ? 'it' : 'them'),
      action: list.length === 1 ? 'Remove token' : 'Remove ' + list.length + ' tokens'
    })
  }

  // ---------- 4. Duplicates: two tokens that hold the same value in every mode, neither pointing at the other
  const literalKeys = keys.filter(key => !isAlias(system.tokens[key].value))
  // A text color and a surface that happen to match aren't the same decision, so the role is part of the match
  const role = (key: string) => system.tokens[key].type !== 'color' ? '' : /(fore|text|ink|fg)/i.test(key) ? 'text' : /(border|ring|outline|divider|stroke|focus)/i.test(key) ? 'line' : 'fill'
  // So isn't a state's: colorBrandBackgroundHover and colorBrandBackgroundPressed holding one value are two states, not a
  // duplicate (PRD section 2, under D092). A state word is a path segment or camelCase part, in any case; tokens with the same
  // state word, or none, compare as before
  const signature = (key: string) => JSON.stringify([system.tokens[key].type, areaOf(key, system.tokens[key]), role(key), stateOf(key), axisOf(key), lineKindOf(key, areaOf(key, system.tokens[key])), ...(modes.length ? modes : ['']).map(mode => resolved(system, key, mode && mode !== modes[0] ? mode : undefined))])
  const bySig = new Map<string, string[]>()
  for (const key of literalKeys) { const sig = signature(key); bySig.set(sig, [...(bySig.get(sig) ?? []), key]) }
  for (const list of bySig.values()) {
    if (list.length < 2) continue
    const [keep, ...rest] = [...list].sort(better)
    const area = areaOf(keep, system.tokens[keep])
    if (area === 'Other' || !wants(area)) continue
    // answer (20 Dec): in an app with a components.json, shadcn's roles share values on purpose (card and popover on the
    // background, secondary and muted beside accent), so a group made only of them is not a duplicate; other systems' still are
    if (options.shadcn && list.every(isShadcnRole)) continue
    findings.push({
      id: 'duplicate|' + list.sort().join('|'), kind: 'duplicate', area, token: keep, tokens: rest,
      title: rest.join(', ') + (rest.length === 1 ? ' holds' : ' hold') + ' the same value as ' + keep,
      sub: area + ' · ' + list.length + ' tokens, one value' + (modes.length > 1 ? ' in every mode' : ''),
      action: 'Point ' + (rest.length === 1 ? rest[0] : rest.length + ' tokens') + ' at ' + keep
    })
  }

  // ---------- 5. The theme defined twice (D118 section 8; sc-std-check): an older :root and .dark inside @layer base, which the
  // top-level blocks after it override, so its values never show
  const twice = wants('Color') ? themeTwice(sources) : undefined
  if (twice) findings.push({ id: 'duplicate|theme|' + twice.file, kind: 'duplicate', area: 'Color', theme: twice,
    title: 'The theme is defined twice',
    // differ counts Light and Dark apart, so it can pass the names (round 7, Lena: "33 variables; 34 values differ")
    sub: 'Duplicate · an older @layer base block sets ' + twice.names + ' variables in Light and Dark; ' + twice.differ + ' of their ' + (twice.differ === 1 ? 'values differs' : 'values differ') + ', the newer block wins',
    action: 'Remove the old block' })

  findings.sort((a, b) => order(a) - order(b))
  const withFindings = new Set(findings.map(f => f.area))
  return { findings, clean: checkAreas.filter(area => wants(area) && !notChecked.includes(area) && !withFindings.has(area)), files: sources.length, paths: sources.map(source => source.path), tokens: keys.length, modes, ...(unconfirmed.length ? { unconfirmed } : {}), ...(wants('Contrast') ? oracleOf(system) : {}) }
}

/** The one change a finding's action drafts. Code edits for a hard-coded value; token changes for the rest. */
/** The description that marks a token disabled and decorative only, which the contrast rule exempts */
export const disabledOnly = 'Disabled and decorative only. Not for text people read.'
/** A component whose source file is no longer in the repo (design answer, 14 Dec 09:45): a Check finding, not a new state. Its
 *  fixes are Remove component (a pending change) and Find it (handed to Declar). Captures and Used on keep the last capture. */
export function missingSources(system: System, exists: (path: string) => boolean): Finding[] {
  return Object.entries(system.components).filter(([, c]) => c.source && !exists(c.source)).map(([id, c]) => ({
    id: 'missing-source|' + id, kind: 'missing-source' as const, area: 'Components' as const, component: id,
    title: c.source + ' is no longer in your repo', sub: 'Components · ' + c.name, action: 'Remove component' }))
}
/** What Find it asks Declar: look for the moved or renamed file and draft the new source path as a change */
export const findSourceAsk = (finding: Finding, name: string) => name + '’s source file, ' + finding.title.replace(/ is no longer in your repo$/, '') + ', is no longer in the repo. Find where it moved or was renamed, and draft the new source path as a change.'

export function fixFor(system: System, finding: Finding, choice?: 'disabled' | 'readable'): Draft | undefined {
  if (finding.kind === 'missing-source' && finding.component && system.components[finding.component]) {
    return { title: 'Remove ' + system.components[finding.component].name, rationale: finding.title + '. Removing it takes ' + system.components[finding.component].name + ' out of the system; the code is not touched.', changes: [{ kind: 'component' as const, id: finding.component, value: null }] }
  }
  if (finding.kind === 'contrast' && finding.token && choice === 'disabled' && finding.asks && system.tokens[finding.token]) return {
    // Short noun phrases, as other change titles (design questions, "Check asks first, build calls" 2)
    title: finding.token + ' for disabled text only',
    rationale: 'Text that is only disabled or decorative doesn’t need to meet contrast. With this description, Contrast and Check leave ' + finding.token + ' out; its value stays as it is.',
    changes: [{ kind: 'token' as const, id: finding.token, value: { ...system.tokens[finding.token], description: disabledOnly } }]
  }
  if (finding.kind === 'contrast' && finding.token && finding.pairs?.length) {
    const fix = contrastFix(system, finding.token, finding.pairs)
    return fix && finding.asks ? { ...fix, title: 'Readable ' + finding.token } : fix
  }
  if (finding.kind === 'hard-coded' && finding.places?.length) {
    const byFile = new Map<string, Place[]>()
    for (const place of finding.places) byFile.set(place.file, [...(byFile.get(place.file) ?? []), place])
    const n = finding.places.length
    return {
      title: 'Use ' + finding.token + ' for ' + finding.literal,
      rationale: finding.literal + ' is written out in ' + n + (n === 1 ? ' place' : ' places') + ' where ' + finding.token + ' already holds ' + finding.literal + '. Pointing ' + (n === 1 ? 'it' : 'them') + ' at the token keeps the same value today' + (changesInModes(finding) ? ' in ' + modesOf(system)[0] + '; in the other modes ' + (n === 1 ? 'it follows' : 'they follow') + ' the token' : '') + ', and ' + (n === 1 ? 'it follows' : 'they follow') + ' ' + finding.token + ' from now on.',
      changes: [...byFile].map(([file, places]) => ({ kind: 'code' as const, id: file, value: { edits: places.map(p => ({ line: p.line, before: p.before, after: p.after })) } }))
    }
  }
  if (finding.kind === 'unused' && finding.tokens?.length) return {
    title: finding.tokens.length === 1 ? 'Remove ' + finding.tokens[0] : 'Remove ' + finding.tokens.length + ' unused tokens',
    rationale: 'Nothing looks different. No code reads ' + (finding.tokens.length === 1 ? finding.tokens[0] + ' and no other token uses it, so it can go.' : 'these tokens and no other token uses them, so they can go.'),
    changes: finding.tokens.map(id => ({ kind: 'token' as const, id, value: null }))
  }
  if (finding.kind === 'duplicate' && finding.theme) return {
    title: 'Remove the old theme block',
    rationale: finding.theme.file + ' defines the theme twice. The @layer base block on lines ' + finding.theme.start + ' to ' + finding.theme.end + ' is overridden by the blocks after it, so no page reads it.',
    changes: [{ kind: 'code' as const, id: finding.theme.file, value: { edits: [{ line: finding.theme.start, before: finding.theme.text, after: '' }] } }]
  }
  if (finding.kind === 'duplicate' && finding.token && finding.tokens?.length) return {
    title: 'Point ' + finding.tokens.join(', ') + ' at ' + finding.token,
    rationale: 'Nothing looks different. ' + andList([...finding.tokens, finding.token]) + ' hold the same value today. After this, ' + andList(finding.tokens) + (finding.tokens.length === 1 ? ' follows ' + finding.token + ', so you change both in one place.' : ' follow ' + finding.token + ', so you change them all in one place.'),
    changes: finding.tokens.map(id => {
      const token = system.tokens[id]
      const { modes: _, ...rest } = token
      return { kind: 'token' as const, id, value: { ...rest, value: '{' + finding.token + '}' } as Token }
    })
  }
  return undefined
}

/** A contrast finding's fix: in each mode it fails, the token points at the step of its own scale nearest to what it holds now
 *  that passes on every surface it is read on in that mode (ink.4 at gray.600 in Dark becomes the nearest gray that reads).
 *  Only a token that points at a scale step has one; a value written out has none to offer. */
/** `all`: the system's pairs when the caller has them. Measured again per finding, a Library system's 150 findings kept Check busy for
 *  minutes (test round 9, Vera on Primer) */
export function contrastFix(system: System, fg: string, failing: Pair[], all = contrastPairs(system)): Draft | undefined {
  const modes = modesOf(system)
  const pairs = all.filter(pair => pair.confirmed && pair.fg === fg)
  const token = system.tokens[fg]
  if (!token || !pairs.length) return undefined
  const picks: [string, string][] = []
  for (const mode of [...new Set(failing.map(pair => pair.mode))]) {
    const own = mode && mode !== modes[0] ? mode : undefined
    const current = valueIn(token, own)
    if (typeof current !== 'string' || !isAlias(current)) return undefined
    const target = current.slice(1, -1), scale = target.slice(0, target.lastIndexOf('.') + 1)
    if (!scale) return undefined
    const now = rgbOf(resolved(system, fg, own))
    const surfaces = [...new Set(pairs.map(pair => pair.bg))].map(bg => rgbOf(resolved(system, bg, own)))
    if (!now || surfaces.some(rgb => !rgb)) return undefined
    const need = pairs[0].need
    const step = Object.keys(system.tokens).filter(key => key.startsWith(scale) && key !== target && system.tokens[key].type === 'color' && !key.slice(scale.length).includes('.'))
      .map(key => ({ key, rgb: rgbOf(resolved(system, key, own)) }))
      .filter((item): item is { key: string; rgb: Rgb } => !!item.rgb && surfaces.every(bg => contrast(item.rgb!, bg!) >= need))
      .sort((a, b) => distance(a.rgb, now) - distance(b.rgb, now))[0]
    if (!step) return undefined
    picks.push([mode, step.key])
  }
  if (!picks.length) return undefined
  const where = (mode: string) => mode ? ' in ' + mode : ''
  const value = { ...token, modes: { ...token.modes } } as Token
  for (const [mode, key] of picks) { if (mode && mode !== modes[0]) value.modes![mode] = '{' + key + '}'; else value.value = '{' + key + '}' }
  if (!Object.keys(value.modes ?? {}).length) delete value.modes
  return {
    title: 'Point ' + fg + ' at ' + picks.map(([mode, key]) => key + where(mode)).join(', '),
    rationale: fg + ' reads below ' + pairs[0].need + (picks.some(([mode]) => mode) ? ' in ' + picks.map(([mode]) => mode).join(' and ') : '') + '. ' + picks.map(([mode, key]) => key + where(mode)).join(' and ') + (picks.length === 1 ? ' is the nearest step' : ' are the nearest steps') + ' of its scale that ' + (picks.length === 1 ? 'reads' : 'read') + ' on every surface.',
    changes: [{ kind: 'token' as const, id: fg, value }]
  }
}

/** card 17 Dec 14:48, "Add a darker step of that color": a failing token on a numbered scale where no step passes gets
 *  a new step. In each mode it fails, the color it points at keeps its OKLCH hue and chroma (less chroma only outside sRGB) and
 *  its lightness moves in small steps, down on light surfaces and up on dark ones, until it reads on every surface it is
 *  checked on in that mode. The new token is the next free step of the scale that way, in the scale's own numbering (500 to
 *  600, then 700; lighter is 400), and the token points at it in that mode only. A scale with no numbered steps, or no free
 *  step, or no lightness that passes: nothing, and Check reports the pair as today. */
const ladder = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
export function newStepFix(system: System, fg: string, failing: Pair[], all = contrastPairs(system)): Draft | undefined {
  const modes = modesOf(system)
  const pairs = all.filter(pair => pair.confirmed && pair.fg === fg)
  const token = system.tokens[fg]
  if (!token || !pairs.length) return undefined
  const value = { ...token, modes: { ...token.modes } } as Token
  const made: Change[] = [], named: string[] = []
  const taken = new Set(Object.keys(system.tokens))
  for (const mode of [...new Set(failing.map(pair => pair.mode))]) {
    const own = mode && mode !== modes[0] ? mode : undefined
    const current = valueIn(token, own)
    if (typeof current !== 'string' || !isAlias(current)) return undefined
    const target = current.slice(1, -1), dot = target.lastIndexOf('.'), scale = target.slice(0, dot + 1), at = Number(target.slice(dot + 1))
    if (!scale || !/^\d+$/.test(target.slice(dot + 1))) return undefined
    const source = rgbOf(resolved(system, target, own))
    const surfaces = [...new Map(pairs.map(pair => [pair.bg, pair.need])).entries()].map(([bg, need]) => ({ rgb: rgbOf(resolved(system, bg, own)), need }))
    if (!source || surfaces.some(item => !item.rgb)) return undefined
    const darker = surfaces.reduce((sum, item) => sum + luminance(item.rgb!), 0) / surfaces.length > luminance(source)
    // Higher numbers are darker (Tailwind, Radix), unless the scale's own steps run the other way
    const steps = Object.keys(system.tokens).filter(key => key.startsWith(scale) && /^\d+$/.test(key.slice(scale.length)))
      .map(key => ({ n: Number(key.slice(scale.length)), rgb: rgbOf(resolved(system, key, own)) })).filter((step): step is { n: number; rgb: Rgb } => !!step.rgb).sort((a, b) => a.n - b.n)
    const up = steps.length > 1 && luminance(steps[0].rgb) < luminance(steps[steps.length - 1].rgb) ? !darker : darker
    const list = steps.every(step => step.n <= 12) ? Array.from({ length: 12 }, (_, i) => i + 1) : ladder
    if (!list.includes(at)) return undefined
    const name = (up ? list.slice(list.indexOf(at) + 1) : list.slice(0, list.indexOf(at)).reverse()).map(n => scale + n).find(key => !taken.has(key))
    if (!name) return undefined
    const { l, c, h } = toOklch(source)
    let hex: string | undefined
    for (let L = l; darker ? L >= 0 : L <= 1; L += darker ? -0.005 : 0.005) {
      let chroma = c, rgb = fromOklch(L, chroma, h)
      while (!rgb && chroma > 0) { chroma = Math.max(0, chroma - 0.005); rgb = fromOklch(L, chroma, h) }
      // Checked as it is stored, in whole 8-bit steps
      const stored = rgb && toRgb(hexColor(hexOf(rgb)))
      if (stored && surfaces.every(item => contrast(stored, item.rgb!) >= item.need)) { hex = hexOf(rgb!); break }
    }
    if (!hex) return undefined
    taken.add(name); named.push(name + (own ? ' in ' + mode : ''))
    made.push({ kind: 'token', id: name, value: { type: 'color', value: hexColor(hex), description: 'A ' + (darker ? 'darker' : 'lighter') + ' step of ' + target + ', so ' + fg + ' passes contrast' } as Token })
    if (own) value.modes![own] = '{' + name + '}'; else value.value = '{' + name + '}'
  }
  if (!made.length) return undefined
  if (!Object.keys(value.modes ?? {}).length) delete value.modes
  return {
    title: 'Add ' + made.map(change => change.id).join(' and ') + ' for ' + fg,
    rationale: fg + ' reads below ' + Math.max(...pairs.map(pair => pair.need)) + ' and no step of its scale passes. ' + named.join(' and ') + ' keeps the hue at a lightness that does.',
    changes: [{ kind: 'token' as const, id: fg, value }, ...made]
  }
}

/** D111: a draft Declar made fixes its own contrast before it is shown. Check's contrast step runs on the system the draft
 *  makes, with Check's rules, and each failing text or border pair takes contrastFix's step inside the draft (faint text
 *  too: a fresh draft has no disabled-only intent to keep). A pair with no passing step stays, and Check reports it as today. */
export function fixDraftContrast(system: System, changes: Change[], { every = false }: { every?: boolean } = {}): Change[] {
  let out = changes
  // Only the pairs the draft makes fail: a pair that already failed before it stays, and Check reports it as today (the maintainer's
  // card 20 Dec, round 5: one color asked for came with seven text colors nobody asked about). every: the whole system is
  // the draft, so every failing pair is its own
  const key = (pair: Pair) => pair.fg + '|' + pair.bg + '|' + pair.mode
  const before = new Set(every ? [] : check(system, [], { only: { areas: ['Contrast'] } }).findings.flatMap(f => f.kind === 'contrast' ? (f.pairs ?? []).map(key) : []))
  // A token whose own stylesheet line the draft writes keeps what it says there: moved only in the system, the two would disagree
  const written = changes.flatMap(c => c.kind === 'code' && /\.(css|scss|pcss|less)$/.test(c.id) ? c.value?.edits.map(e => e.after) ?? [] : []).join('\n')
  const inCode = (id: string) => new RegExp('(?:^|[\\s;{])' + cssName(id) + '\\s*:').test(written)
  for (let round = 0; round < 4; round++) {
    const after = applyChanges(system, out)
    const failing = check(after, [], { only: { areas: ['Contrast'] } }).findings
      .filter(f => f.kind === 'contrast' && f.token && !inCode(f.token) && f.pairs?.length)
      .map(f => ({ ...f, pairs: f.pairs!.filter(pair => !before.has(key(pair))) })).filter(f => f.pairs.length)
    let moved = false
    const all = failing.length ? contrastPairs(after) : []
    for (const finding of failing) {
      // No step of its own scale passes: a new step (card 17 Dec 14:48)
      const fix = contrastFix(after, finding.token!, finding.pairs!, all) ?? newStepFix(after, finding.token!, finding.pairs!, all)
      if (!fix) continue
      // A step that reads the same as another text token in that mode isn't taken (D111 follow-up, build questions 23:40): muted
      // text never becomes primary text; that pair stays as it is, and Check reports it as when no step passes
      const fg = finding.token!, modes = modesOf(after), texts = [...new Set(contrastPairs(after).filter(pair => pair.kind === 'text' && pair.fg !== fg).map(pair => pair.fg))]
      const token = after.tokens[fg], value = { ...(fix.changes[0].value as Token), modes: { ...(fix.changes[0].value as Token).modes } } as Token
      const trial = applyChanges(after, [...fix.changes.slice(1), { kind: 'token', id: fg, value } as Change])
      for (const mode of modes.length ? modes : ['']) {
        const own = mode && mode !== modes[0] ? mode : undefined
        if (JSON.stringify(valueIn(value, own)) === JSON.stringify(valueIn(token, own))) continue
        const now = rgbOf(resolved(trial, fg, own))
        if (!now || !texts.some(other => { const rgb = rgbOf(resolved(trial, other, own)); return rgb && same(rgb, now) })) continue
        if (own) { if (token.modes && own in token.modes) value.modes![own] = token.modes[own]; else delete value.modes![own] } else value.value = token.value
      }
      if (!Object.keys(value.modes ?? {}).length) delete value.modes
      if (JSON.stringify(value) === JSON.stringify(token)) continue
      // A new step the token no longer points at (the guard above kept that mode) isn't added
      fix.changes = [{ ...fix.changes[0], value } as Change, ...fix.changes.slice(1).filter(change => JSON.stringify(value).includes('{' + change.id + '}'))]
      for (const change of fix.changes) {
        const at = out.findIndex(item => item.kind === 'token' && item.id === change.id)
        out = at >= 0 ? out.map((item, i) => i === at ? { ...item, value: change.value } as Change : item) : [...out, change as Change]
      }
      moved = true
    }
    if (!moved) break
  }
  return out
}

/** card 17 Dec 09:59, "Shared values, roles point to them", for every area Check finds duplicates in (coordinator
 *  17 Dec 10:28, point 11: a fresh system lands with no findings): a value two of a draft's roles hold is written once
 *  and the roles point at it, as Primer's primitives and DTCG aliases do, so Check (unchanged) finds no duplicate right after
 *  Apply. Where the shared value lives, in order:
 *  1. a token already in the system that holds it (the draft's roles point at it, it keeps its value);
 *  2. for a color, a ramp step that holds it (a name ending in a number: color.gray.50); a color is never given a made-up name,
 *     so with no step the pair stays as written and Check reports it as today;
 *  3. otherwise a new token in the roles' own group, named the way the group's names go: weights by their OpenType
 *     weight-class names (font.weight.bold), or by number when the group already names weights by number (font.weight.700);
 *     dimensions and durations by their whole value (radius.8, font.size.17).
 *  Every role reads as before; roles in different groups, a value with no whole-number name, or a name already taken stay. */
const weightClass: Record<number, string> = { 100: 'thin', 200: 'extralight', 300: 'light', 400: 'regular', 500: 'medium', 600: 'semibold', 700: 'bold', 800: 'extrabold', 900: 'black' }
const rampStep = (key: string) => /^\d+$/.test(key.split('.').pop() ?? '')
export function shareDraftValues(system: System, changes: Change[]): Change[] {
  const after = applyChanges(system, changes)
  const drafted = new Set(changes.filter(change => change.kind === 'token' && change.value).map(change => change.id))
  const groups = check(after, []).findings.filter(f => f.kind === 'duplicate' && f.token && f.tokens?.length)
  const sameAs = (a: Token, b: Token) => a.type === b.type && !isAlias(a.value) && JSON.stringify([a.value, a.modes ?? {}]) === JSON.stringify([b.value, b.modes ?? {}])
  let out = changes
  for (const finding of groups) {
    const list = [finding.token!, ...finding.tokens!]
    if (!list.some(key => drafted.has(key))) continue
    const first = after.tokens[list[0]]
    let target = list.find(key => !drafted.has(key))
    if (!target && first.type === 'color') target = list.find(rampStep) ?? Object.keys(after.tokens).find(key => !list.includes(key) && rampStep(key) && sameAs(after.tokens[key], first))
    let made: Token | undefined
    if (!target) {
      if (first.type === 'color') continue
      const parents = new Set(list.map(key => key.split('.').slice(0, -1).join('.')))
      const parent = [...parents][0]
      if (parents.size !== 1 || !parent) continue
      let name: string | undefined
      if (first.type === 'fontWeight') {
        const weight = typeof first.value === 'number' ? first.value : weightNumbers[first.value as string]
        const byNumber = Object.entries(after.tokens).some(([key, token]) => token.type === 'fontWeight' && key.startsWith(parent + '.') && /^[1-9]00$/.test(key.slice(parent.length + 1)))
        name = weight === undefined ? undefined : byNumber ? String(weight) : weightClass[weight]
      } else if (first.type === 'dimension' || first.type === 'duration') {
        const size = first.value as { value: number; unit: string }
        name = Number.isInteger(size.value) && size.value > 0 ? String(size.value) : undefined
      }
      if (!name) continue
      const key = parent + '.' + name
      if (list.includes(key)) target = key
      else if (after.tokens[key]) { if (!sameAs(after.tokens[key], first)) continue; target = key }
      else { target = key; made = { type: first.type, value: first.value, ...(first.modes ? { modes: first.modes } : {}) } as Token }
    }
    if (made) out = [...out, { kind: 'token', id: target, value: made } as Change]
    const to = target
    // A role points at it in every mode, so it carries no values of its own per mode
    const pointing = (token: Token) => { const { modes: _modes, ...rest } = token; void _modes; return { ...rest, value: '{' + to + '}' } }
    out = out.map(change => change.kind === 'token' && change.value && change.id !== to && list.includes(change.id) && drafted.has(change.id)
      ? { ...change, value: pointing(change.value as Token) } as Change : change)
  }
  return out
}

/** Near-identical colors (Import from code asks before merging them): pairs closer than a person can tell apart. */
export function nearColors(system: Pick<System, 'tokens' | 'modes'>, limit = 0.012) {
  const keys = Object.keys(system.tokens).filter(key => system.tokens[key].type === 'color' && !isAlias(system.tokens[key].value))
  const modes = modesOf(system as System)
  const rgb = (key: string, mode?: string) => rgbOf(resolved(system as System, key, mode))
  const out: { a: string; b: string; distance: number }[] = []
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const d = Math.max(...(modes.length ? modes : ['']).map(mode => { const m = mode && mode !== modes[0] ? mode : undefined; const p = rgb(keys[i], m), q = rgb(keys[j], m); return p && q ? distance(p, q) : 1 }))
    if (d > 0 && d < limit) out.push({ a: keys[i], b: keys[j], distance: d })
  }
  return out
}
export { distance }

// ---------- What the code writes out for the areas a system may have no tokens for yet: shadows, motion, borders.
// Read with the same stylesheet reader as Check (declarations), so a line number here is the line Check reports.
export type CodeShadow = { file: string; line: number; at: number; selector: string; value: string }
export type CodeMotion = { file: string; line: number; at: number; selector: string; value: string; kind: 'animation' | 'transition' | 'reduced'; /** "0.9s linear, repeats" */ detail: string }
export type CodeBorder = { id: string; title: string; width: number; style: string; places: number; first: { file: string; line: number }; lines: number[]; selectors: string[]; files: string[]; /** Where each width stands */ spots?: { file: string; line: number; at: number }[]; color?: { value: string; count: number } }
export type CodeValues = { shadows: CodeShadow[]; motion: CodeMotion[]; borders: CodeBorder[]; borderPlaces: number }

const cssFiles = (sources: Source[]) => sources.filter(source => /\.(css|scss)$/.test(source.path))
const trim = (n: number) => String(Math.round(n * 1000) / 1000)
function timeText(value: string) {
  const m = /(?<![\w.-])(\d*\.?\d+)(ms|s)\b/.exec(value)
  return m ? (m[2] === 'ms' ? trim(parseFloat(m[1])) + 'ms' : trim(parseFloat(m[1])) + 's') : ''
}
const timing = /\b(linear|ease-in-out|ease-in|ease-out|ease|step-start|step-end|steps\([^)]*\)|cubic-bezier\([^)]*\))/
function motionDetail(value: string) {
  const parts = [timeText(value), timing.exec(value)?.[1]].filter(Boolean).join(' ')
  return parts + (/\binfinite\b/.test(value) ? (parts ? ', ' : '') + 'repeats' : '')
}

export function codeValues(sources: Source[]): CodeValues {
  const shadows: CodeShadow[] = [], motion: CodeMotion[] = []
  const found = new Map<string, { width: number; style: string; places: { file: string; line: number; at: number; selector: string; color?: string }[] }>()
  for (const source of cssFiles(sources)) {
    const all = declarations(source.text)
    const offset = new Map<string, string>()
    for (const decl of all) if (decl.property === 'outline-offset') offset.set(decl.selector, decl.value)
    for (const decl of all) {
      const at = { file: source.path, line: decl.line, at: decl.at, selector: decl.selector }
      const reduced = decl.atRules.some(rule => /prefers-reduced-motion\s*:\s*reduce/i.test(rule))
      // Keyframe steps (0%, 50%, to) are part of an animation, not rules of their own
      if (decl.atRules.some(rule => /^@(-\w+-)?keyframes/i.test(rule))) continue
      if (reduced) { if (!motion.some(m => m.kind === 'reduced' && m.file === at.file && m.line === at.line)) motion.push({ ...at, value: decl.property + ': ' + decl.value, kind: 'reduced', detail: '' }); continue }
      if (decl.property.startsWith('--')) continue
      // Values that read a token (var(...)) already come from the system
      if (decl.property === 'box-shadow' && !/^(none|inherit|initial|unset)$/i.test(decl.value) && !/var\(/.test(decl.value)) shadows.push({ ...at, value: decl.value })
      if (decl.property === 'animation' && !/^(none|inherit|initial|unset)$/i.test(decl.value) && !/var\(/.test(decl.value)) motion.push({ ...at, value: decl.value, kind: 'animation', detail: motionDetail(decl.value) })
      if (decl.property === 'transition' && !/^(none|inherit|initial|unset)$/i.test(decl.value) && !/var\(/.test(decl.value)) motion.push({ ...at, value: decl.value, kind: 'transition', detail: motionDetail(decl.value) })
      const border = /^border(-(top|right|bottom|left|inline|block)(-(start|end))?)?$/.test(decl.property), outline = decl.property === 'outline'
      if (!border && !outline) continue
      const width = /(?<![\w.-])(\d*\.?\d+)px\b/.exec(decl.value)
      const style = /\b(solid|dashed|dotted|double|groove|ridge|inset|outset)\b/.exec(decl.value)?.[1]
      if (!width || !style || parseFloat(width[1]) === 0) continue
      const w = parseFloat(width[1])
      const color = /var\(\s*(--[\w-]+)|#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\([^()]*\)/i.exec(decl.value)
      const gap = outline ? offset.get(decl.selector) : undefined
      const id = outline ? trim(w) + 'px outline' + (gap && parseFloat(gap) ? ', offset ' + trim(parseFloat(gap)) + 'px' : '') : trim(w) + 'px ' + style
      const group = found.get(id) ?? { width: w, style: outline ? 'outline' : style, places: [] }
      found.set(id, group)
      group.places.push({ ...at, at: decl.at < 0 ? -1 : decl.at + width.index, color: color ? color[1] ?? color[0] : undefined })
    }
  }
  const borders: CodeBorder[] = [...found].map(([id, group]) => {
    const tally = new Map<string, number>()
    for (const place of group.places) if (place.color) tally.set(place.color, (tally.get(place.color) ?? 0) + 1)
    const top = [...tally].sort((a, b) => b[1] - a[1])[0]
    const first = [...group.places].sort((a, b) => a.line - b.line)[0]
    return {
      id, title: id, width: group.width, style: group.style, places: group.places.length, first: { file: first.file, line: first.line },
      lines: [...new Set(group.places.map(place => place.line))].sort((a, b) => a - b), selectors: [...new Set(group.places.map(place => place.selector))],
      files: [...new Set(group.places.map(place => place.file))], spots: group.places.map(place => ({ file: place.file, line: place.line, at: place.at })), ...(top ? { color: { value: top[0], count: top[1] } } : {})
    }
  }).sort((a, b) => b.places - a.places || a.id.localeCompare(b.id))
  return { shadows, motion, borders, borderPlaces: borders.reduce((sum, border) => sum + border.places, 0) }
}

/** Before Apply, Declar says when a contrast fix makes the token the same as another one: "ink.4 will then match ink.3." */
export function matchNote(system: System, draft: Draft, finding: Finding) {
  if (finding.kind !== 'contrast' || !finding.token) return ''
  const change = draft.changes.find(c => c.kind === 'token' && c.id === finding.token)
  const token = change?.value as Token | undefined
  if (!token || JSON.stringify(token.value) === JSON.stringify(system.tokens[finding.token]?.value) && JSON.stringify(token.modes ?? {}) === JSON.stringify(system.tokens[finding.token]?.modes ?? {})) return ''
  const modes = modesOf(system)
  const after = { ...system, tokens: { ...system.tokens, [finding.token]: token } } as System
  const same = Object.keys(system.tokens).filter(key => key !== finding.token && system.tokens[key].type === 'color'
    && (modes.length ? modes : [undefined]).every((mode, i) => { const m = i ? mode : undefined; const a = rgbOf(resolved(after, key, m)), b = rgbOf(resolved(after, finding.token!, m)); return !!a && !!b && distance(a, b) === 0 }))
  return same.length ? finding.token + ' will then match ' + same.join(' and ') + '.' : ''
}
/** The person's words when they pick a finding's fix: the next step they pressed */
/** A contrast finding with no passing step on its scale goes to Declar in the conversation, the token attached (design thread,
 *  14 Dec 02:09): the person's line names the finding with its real numbers */
export const readableAsk = (finding: Finding) => 'Make ' + finding.token + (finding.pairs?.[0]?.border ? ' visible: ' : ' readable: ') + (finding.said ?? finding.title + ', ' + finding.sub.replace(/^Contrast · /, '')) + '. No step on its scale passes on every surface.'
const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)

// ---------- Fix all (D112): one change for every finding shown that has one fix; the others are left for you
type Edit = { line: number; before: string; after: string }
type Spanned = Edit & { spans?: Span[] }
/** What a Fix all change holds, per area and per finding, for its card and its page (sc-check-many-fixed, -color-fixed) */
export type FixOrigin = { version: number; area?: Area; total: number; tokens: number; lines: number; files: number; /** Components it takes out of the system */ components?: number
  areas: { area: Area; tokens: number; lines: number; files: number; components?: number; /** What it does, in words */ sub?: string; findings: { id: string; title: string; sub: string }[] }[]
  left: { id: string; title: string; area: Area; /** What the choice is about */ sub?: string }[] }
const andList = (items: string[]) => items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1] : items[0] ?? ''
/** What the fixes of one kind do, in the words of their row: "type.label-strong follows type.code, the same value" */
function fixWords(system: System, findings: Finding[], lines: number, files: number): string {
  const first = findings[0], ids = [...new Set(findings.flatMap(f => f.kind === 'contrast' && f.token ? [f.token] : f.tokens ?? []))], n = ids.length
  if (first.kind === 'missing-source') { const gone = findings.length === 1 ? system.components[first.component!]?.name ?? '1 component' : findings.length + ' components'
    return gone + (findings.length === 1 ? ' leaves' : ' leave') + ' the system: ' + (findings.length === 1 ? 'its' : 'their') + ' file is gone' }
  if (first.kind === 'duplicate' && first.theme) return 'the old theme block goes: no page reads it'
  if (first.kind === 'duplicate') return findings.length === 1 && n < 3 ? andList(ids) + (n === 1 ? ' follows ' : ' follow ') + first.token + ', the same value' : plural(n, 'token') + (n === 1 ? ' follows' : ' follow') + ' another with the same value'
  if (first.kind === 'unused') return (n === 1 ? ids[0] + ' leaves' : n + ' tokens leave') + ' the system: nothing uses ' + (n === 1 ? 'it' : 'them')
  if (first.kind === 'contrast') return n === 1 ? ids[0] + ' gets a value that reads where it’s too faint' : n + ' tokens get values that read where they’re too faint'
  return plural(lines, 'line') + ' in ' + plural(files, 'file') + (lines === 1 ? ' reads ' : ' read ') + (findings.length === 1 && first.token ? first.token : lines === 1 ? 'its token' : 'their tokens')
}
const upper = (text: string, finding: Finding) => finding.kind === 'duplicate' && finding.theme ? text[0].toUpperCase() + text.slice(1) : text
/** A finding only the person can settle, as its row under Left for you says it */
function leftWords(finding: Finding) {
  const modes = [...new Set((finding.pairs ?? []).filter(pair => pair.mode && pair.ratio < pair.needs).map(pair => pair.mode))]
  return finding.asks && finding.token ? { title: finding.token + ' is too faint to read', sub: (modes.length ? 'In ' + andList(modes) + '. ' : '') + 'Fine if it’s only for disabled text' } : { title: finding.title, sub: 'More than one answer fits, so you pick' }
}
/** Two fixes on one line (a color and a spacing value): both are written, each where it was found */
function onto(done: Spanned, next: Spanned): Spanned {
  if (next.before !== done.before || !done.spans || !next.spans) return done
  const spans = joined(done.spans, next.spans)
  return { ...done, spans, after: written(done.before, spans) }
}
/** The tokens the change itself points at: what its code edits read, and what the tokens it keeps follow. An unused token among them stays */
function pointedAt(drafts: [Finding, Draft][]) {
  const needed = new Set(drafts.flatMap(([finding]) => finding.kind === 'hard-coded' && finding.token ? [finding.token] : []))
  const leaves = new Set(drafts.flatMap(([finding]) => finding.kind === 'unused' ? finding.tokens! : []))
  const kept = drafts.flatMap(([finding, draft]) => finding.kind === 'unused' ? [] : draft.changes.filter(change => change.kind === 'token' && change.value))
  for (let size = -1; size !== needed.size;) {
    size = needed.size
    for (const change of kept) if (!leaves.has(change.id) || needed.has(change.id)) for (const m of JSON.stringify(change.value).matchAll(/\{([\w.-]+)\}/g)) needed.add(m[1])
  }
  return needed
}
export function fixAllDraft(system: System, findings: Finding[], version: number, only?: Area): { draft: Draft; origin: FixOrigin; left: Finding[]; color: boolean } {
  const left: Finding[] = [], areas: FixOrigin['areas'] = []
  const other = new Map<string, Draft['changes'][number]>(), code = new Map<string, Map<number, Spanned>>()
  const tokens = new Set<string>(), fixes = new Map<Area, Finding[]>(), areaFiles = new Map<Area, Set<string>>(), areaLines = new Map<Area, Set<string>>()
  // A finding with several answers (a type scale, text that may be disabled only) is a question, not part of the change
  const draftOf = (finding: Finding) => finding.kind === 'type-scale' || finding.asks ? undefined : fixFor(system, finding)
  const needed = pointedAt(findings.flatMap(finding => { const draft = draftOf(finding); return draft ? [[finding, draft] as [Finding, Draft]] : [] }))
  for (const all of findings) {
    const finding = all.kind === 'unused' && all.tokens?.some(id => needed.has(id)) ? { ...all, tokens: all.tokens.filter(id => !needed.has(id)) } : all
    const draft = draftOf(finding)
    if (!draft) { left.push(all); continue }
    let area = areas.find(item => item.area === finding.area)
    if (!area) areas.push(area = { area: finding.area, tokens: 0, lines: 0, files: 0, findings: [] })
    fixes.set(finding.area, [...fixes.get(finding.area) ?? [], finding])
    if (finding.kind === 'missing-source') area.components = (area.components ?? 0) + 1
    let lines = 0
    const files = new Set<string>(), own = new Set<string>()
    for (const change of draft.changes) {
      if (change.kind === 'code') {
        const edits = code.get(change.id) ?? new Map<number, Spanned>()
        code.set(change.id, edits)
        for (const at of (change.value as { edits: Edit[] }).edits) { const edit: Spanned = { ...at, spans: finding.places?.find(p => p.file === change.id && p.line === at.line)?.spans }, done = edits.get(edit.line); edits.set(edit.line, done ? onto(done, edit) : edit); lines++
          const own = areaLines.get(finding.area) ?? new Set<string>(); own.add(change.id + ':' + edit.line); areaLines.set(finding.area, own) }
        files.add(change.id)
      } else { other.set(change.kind + ':' + change.id, change); if (change.kind === 'token') { own.add(change.id); tokens.add(change.id) } }
    }
    // A line two findings of one area both rewrite is one line (the card's and page's counts add up to the change's)
    area.tokens += own.size; area.lines = areaLines.get(finding.area)?.size ?? 0
    const seen = areaFiles.get(finding.area) ?? new Set<string>(); files.forEach(file => seen.add(file)); areaFiles.set(finding.area, seen); area.files = seen.size
    area.findings.push({ id: finding.id, title: finding.title,
      sub: upper(fixWords(system, [finding], lines, files.size), finding) })
  }
  // An area's row says what each kind of its fixes does
  for (const area of areas) {
    const all = fixes.get(area.area)!
    area.sub = [...new Set(all.map(f => f.kind))].map((kind, i) => { const list = all.filter(f => f.kind === kind); const text = fixWords(system, list, area.lines, area.files); return kind === 'hard-coded' || i ? text : upper(text, list[0]) }).join(' · ')
  }
  const changes = [...other.values(), ...[...code].map(([file, edits]) => ({ kind: 'code' as const, id: file, value: { edits: [...edits.values()].sort((a, b) => a.line - b.line).map(({ spans: _, ...edit }) => edit) } }))]
  const fixed = findings.length - left.length
  const lines = [...code.values()].reduce((n, edits) => n + edits.size, 0)
  // One area of written-out colors: the values stay the same (sc-check-many-color-fixed)
  // A color typed where a token has it follows that token in the other modes, and a faint text gets a new value: those can be seen
  const same = !areas.some(area => fixes.get(area.area)!.some(f => f.kind === 'contrast' || changesInModes(f)))
  const removed = areas.reduce((n, area) => n + (area.components ?? 0), 0)
  const color = !!only && only === 'Color' && areas.length === 1 && areas[0].tokens === 0
  return {
    left, color,
    origin: { version, ...(only ? { area: only } : {}), total: findings.length, tokens: tokens.size, lines, files: code.size, ...(removed ? { components: removed } : {}), areas, left: left.map(f => ({ id: f.id, area: f.area, ...leftWords(f) })) },
    draft: {
      title: 'Fix ' + fixed + (only ? ' ' + only : '') + (fixed === 1 ? ' finding' : ' findings'),
      rationale: color ? 'Every written-out color Check found reads its token instead. The values are the same, so nothing looks different.'
        : 'This fixes ' + (left.length ? fixed + ' of the ' + plural(findings.length, 'finding') : fixed === 1 ? 'the one finding' : 'all ' + fixed + ' findings') + '. ' + (same ? 'Nothing looks different in your app.' : 'Open an area to see what each one changes.'),
      changes
    }
  }
}

export const handsOff = (finding: Finding) => finding.kind === 'contrast' && !!finding.token && !finding.action
// A type scale is asked as a sentence (sc-check-type-scale: "Make a type scale.")
export const chosenLabel = (finding: Finding, choice?: 'disabled' | 'readable') => choice === 'disabled' ? 'Disabled only' : choice === 'readable' ? 'Make it readable' : finding.kind === 'type-scale' && finding.action ? finding.action + '.' : finding.action

const words = (key: string) => key.split(/[.\-_/\s]+/).flatMap(part => part.split(/(?<=[a-z0-9])(?=[A-Z])/)).map(part => part.toLowerCase()).filter(Boolean)
const states = new Set(['rest', 'hover', 'pressed', 'active', 'selected', 'checked', 'focus', 'disabled', 'visited'])
/** A token's state word (check step 4): the first path segment or camelCase part that names one, else '' */
export function stateOf(key: string) {
  return words(key).find(part => states.has(part)) ?? ''
}

/** A token's axis (check step 4): vertical, horizontal, inline or block, or x or y as a whole part (paddingX, space.y), else ''.
 *  x and y count as the horizontal and vertical axes, so spacingX and spacingHorizontal are one axis */
export function axisOf(key: string) {
  for (const part of words(key)) {
    // inline and block are the CSS logical axes: inline runs horizontal, block vertical (PRD section 2), so paddingInline
    // can match spacingHorizontalM the way x and y do
    if (part === 'vertical' || part === 'y' || part === 'block') return 'vertical'
    if (part === 'horizontal' || part === 'x' || part === 'inline') return 'horizontal'
  }
  return ''
}
/** In Radius and borders, what a value is: a radius (radius, radii, rounded, corner) or a line width (width, stroke,
 *  strokeWidth, outline, borderWidth). A radius never matches a line width; elsewhere '' */
export function lineKindOf(key: string, area: string) {
  if (area !== 'Radius and borders') return ''
  const parts = words(key)
  if (parts.some(part => ['radius', 'radii', 'rounded', 'corner'].includes(part))) return 'radius'
  if (parts.some(part => ['width', 'stroke', 'outline'].includes(part))) return 'line'
  return ''
}
