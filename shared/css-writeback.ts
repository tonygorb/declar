// D117 (design sc-reach-apply-css, sc-reach-publish-css): a change to a token that the app's own stylesheet declares edits that
// declaration too, so Apply shows the change in the running app and Publish carries the stylesheet with the system file.
// The line edited is the one the browser uses for the mode: an unlayered declaration beats one inside @layer, and among
// equals the later one wins (CSS Cascade 5). Every other declaration of the variable for that mode is left as it is, and said
// so. The new value is written in the notation the line already uses (hsl stays hsl, oklch stays oklch, a hex stays a hex).
import { toOklch, toRgb, type DtcgColor } from './color.ts'
import { cssName, valueIn, type Change, type Token } from './system.ts'
import { valueText } from './tokens.ts'
import { cssToResolver, hasPair, modeOf, pageSelector, pairOf, readValue, sidesOf, themeOwns, themeValues, type Side } from './css-tokens.ts'

/** One custom property declared in a stylesheet: where, for which mode, and whether it sits inside an @layer */
type Declaration = { name: string; value: string; line: number; /** Where on its line the value starts */ at: number; text: string; mode: string; layered: boolean; layer?: string; /** Inside Tailwind's @theme, its lowest layer */ theme?: boolean; /** One side of a light-dark(); `stuck`: it can't be written by itself */ side?: Side; stuck?: boolean; order: number }
/** One line the change edits, as the change page lists it (sc-reach-apply-css: Line, Variable, Mode, Now, After) */
export type WriteRow = { line: number; variable: string; token: string; mode: string; now: string; after: string }
/** What a change does to one stylesheet: its rows, and the other declarations of those variables it leaves as they are */
export type WriteBack = { path: string; rows: WriteRow[]; left: { line: number; variable: string; why: string }[] }
/** The lines it edits, each once: a light-dark() line has a row for each of its two values */
export const writtenLines = (file: Pick<WriteBack, 'rows'>) => [...new Set(file.rows.map(row => row.line))].sort((a, b) => a - b)

const isRoot = (selector: string) => /(^|,)\s*:root\s*(,|$)/.test(selector)

/** The line of a place in a text. Counted from the start each time, a Primer-size stylesheet took eight seconds */
function lineFinder(text: string) {
  const starts = [0]
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) starts.push(at + 1)
  return (index: number) => {
    let low = 0, high = starts.length - 1
    while (low < high) { const mid = (low + high + 1) >> 1; if (starts[mid] <= index) low = mid; else high = mid - 1 }
    return low + 1
  }
}
/** The mode a block sets, from the rules around it: a theme selector, a prefers-color-scheme block or the bare :root */
function modeOfBlock(stack: string[], first: string) {
  const whole = stack[stack.length - 1], selector = whole && !whole.startsWith('@') ? pageSelector(whole) : ''
  if (!selector) return undefined
  const media = stack.slice(0, -1).find(rule => rule.startsWith('@media'))
  const scheme = media && /prefers-color-scheme:\s*(dark|light)/.exec(media)?.[1]
  return scheme ? (isRoot(selector) ? scheme[0].toUpperCase() + scheme.slice(1) : undefined) : media ? undefined : modeOf(selector) ?? (isRoot(selector) ? first : undefined)
}
/** Text put in at places on a line, each over `drop` characters */
type Put = { at: number; drop: number; text: string }
const putIn = (line: string, puts: Put[]) => [...puts].sort((a, b) => b.at - a.at).reduce((out, put) => out.slice(0, put.at) + put.text + out.slice(put.at + put.drop), line)

/** Every custom property a stylesheet declares on :root, a theme selector or a prefers-color-scheme block, in file order. The
 *  bare :root is the system's first mode, and so are the values Tailwind 4's @theme holds (cssToResolver reads both the same way);
 *  `themed` lists the names it only gives to outside variables too. A light-dark() is one declaration for each side, in the modes that
 *  show it by the color-scheme set here or in `around` (the app's other stylesheets and its page). Comments are blanked so lines keep their numbers. */
export function declarations(css: string, first: string, themed = false, around = ''): Declaration[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '))
  const lineAt = lineFinder(text)
  const lines = css.split(/\r?\n/)
  const held = themeValues(css)
  const sides = hasPair(text) ? sidesOf(css, around) : undefined
  const fills = new Set<Declaration>()
  const out: Declaration[] = []
  const stack: string[] = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '{') { stack.push(text.slice(start, i).trim()); start = i + 1; continue }
    if (c !== ';' && c !== '}') continue
    // A block's last declaration may end at its brace, with no semicolon (:root { --radius: 0.5rem })
    const piece = text.slice(start, i)
    start = i + 1
    const selector = stack[stack.length - 1], theme = /^@theme\b/.test(selector ?? '')
    const match = selector && (theme || !selector.startsWith('@')) ? /^(\s*)(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/d.exec(piece) : null
    const mode = theme ? first : modeOfBlock(stack, first)
    if (c === '}') stack.pop()
    if (!match || !mode || (theme && !themed && !themeOwns(held, match[2]))) continue
    const at = start - 1 - piece.length + match[1].length
    const value = start - 1 - piece.length + match.indices![3][0]
    const line = lineAt(at)
    // One declaration on one line is what can be edited in place; one that spans lines is left as it is
    const pair = sides && pairOf(match[3])
    if (lineAt(i) !== line && !pair) continue
    const layer = stack.find(rule => rule.startsWith('@layer'))
    const put = (mode: string, value: string, at: number, side?: Side, stuck?: boolean) => { const made = { name: match[2], value, line, at, text: lines[line - 1], mode, layered: !!layer || theme, ...(theme ? { theme } : {}), ...(layer ? { layer: layer.replace(/^@layer\s*/, '') } : {}), ...(side ? { side } : {}), ...(stuck ? { stuck } : {}), order: out.length }; out.push(made); return made }
    const from = value - (text.lastIndexOf('\n', value - 1) + 1)
    if (!pair) { put(mode, match[3], from); continue }
    // One side is written where it stands; a pair inside a longer value, or over several lines, can't be
    const side = (mode: string, side: Side) => put(mode, pair[side], from + (pair.at?.[side === 'light' ? 0 : 1] ?? 0), side, !pair.at || lineAt(i) !== line)
    const page = theme || (!stack.some(rule => rule.startsWith('@media')) && !modeOf(selector))
    side(mode, page ? sides.base : sides.of(mode))
    if (page) for (const other of sides.others) if (other !== mode) fills.add(side(other, sides.base === 'light' ? 'dark' : 'light'))
  }
  // A theme's own block says more than the pair does
  return fills.size ? out.filter(d => !fills.has(d) || !out.some(o => !fills.has(o) && o.name === d.name && o.mode === d.mode)) : out
}

/** The declaration the browser uses for a variable in a mode, and the others it doesn't */
export function winner(list: Declaration[]) {
  const unlayered = list.filter(d => !d.layered)
  const over = list.filter(d => !d.theme)
  const pool = unlayered.length ? unlayered : over.length ? over : list
  const win = pool.reduce((a, b) => (b.order > a.order ? b : a))
  return { win, rest: list.filter(d => d !== win) }
}

const trim = (n: number, places: number) => String(Number(n.toFixed(places)))
function hslOf(color: DtcgColor) {
  if (color.colorSpace === 'hsl') return color.components.map(c => (c === 'none' ? 0 : c)) as number[]
  const rgb = toRgb(color)
  if (!rgb) return undefined
  const { r, g, b } = rgb
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  let h = 0
  if (d) h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4)
  return [(h + 360) % 360, s * 100, l * 100]
}

/** A DTCG color written the way `old` writes its color: hsl(), oklch(), rgb() or a hex, commas kept if the old one had them */
export function colorLike(old: string, color: DtcgColor): string | undefined {
  // transparent holds no notation of its own
  if (/^transparent$/i.test(old.trim())) old = '#ffffff'
  const fn = /^(hsla?|oklch|rgba?)\(/i.exec(old.trim())?.[1].toLowerCase()
  const commas = old.includes(',')
  const rgb = toRgb(color)
  if (!rgb) return undefined
  const alpha = color.alpha ?? 1
  const tail = alpha < 1 ? (commas ? ', ' : ' / ') + trim(alpha, 3) : ''
  if (!fn && /^#[0-9a-f]+$/i.test(old.trim())) {
    const hex = [rgb.r, rgb.g, rgb.b, ...(alpha < 1 ? [alpha] : [])].map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('')
    return '#' + (old === old.toUpperCase() ? hex.toUpperCase() : hex)
  }
  if (fn?.startsWith('hsl')) {
    const hsl = hslOf(color)
    if (!hsl) return undefined
    const [h, s, l] = [trim(hsl[0], 1), trim(hsl[1], 1) + '%', trim(hsl[2], 1) + '%']
    return fn + '(' + (commas ? [h, s, l].join(', ') : [h, s, l].join(' ')) + tail + ')'
  }
  if (fn === 'oklch') {
    const parts = color.colorSpace === 'oklch' ? color.components.map(c => (c === 'none' ? 0 : c)) as number[] : (() => { const o = toOklch(rgb); return [o.l, o.c, o.h] })()
    const percent = /^oklch\(\s*[\d.]+%/i.test(old.trim())
    const l = percent ? trim(parts[0] * 100, 2) + '%' : trim(parts[0], 4)
    return 'oklch(' + [l, trim(parts[1], 4), trim(parts[2], 3)].join(' ') + tail + ')'
  }
  if (fn?.startsWith('rgb')) {
    const [r, g, b] = [rgb.r, rgb.g, rgb.b].map(c => String(Math.round(c * 255)))
    return fn + '(' + (commas ? [r, g, b].join(', ') : [r, g, b].join(' ')) + tail + ')'
  }
  // A bare RGB triple ("255 102 0", read through the stylesheet's own rgb(var(--x))) stays one
  if (notation(old) === 'rgb') return [rgb.r, rgb.g, rgb.b].map(c => String(Math.round(c * 255))).join(commas ? ', ' : ' ') + (alpha < 1 && !commas ? ' / ' + trim(alpha, 3) : '')
  // A bare HSL triple ("0 0% 98%", read through the stylesheet's own hsl(var(--x))) stays a bare triple
  if (!fn && /^-?[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%(\s*\/\s*[\d.]+%?)?$/.test(old.trim())) {
    const hsl = hslOf(color)
    if (!hsl) return undefined
    return [trim(hsl[0], 1), trim(hsl[1], 1) + '%', trim(hsl[2], 1) + '%'].join(' ') + (alpha < 1 ? ' / ' + trim(alpha, 3) : '')
  }
  return undefined
}

/** How a line writes its value: bare numbers ("0 0% 98%", "255 102 0") are no color by themselves, so they never stand in for a
 *  whole one, nor one kind for another. Numbers of a kind Declar can't tell (an oklch triple) are left as they are */
function notation(value: string) {
  const text = value.trim()
  if (/^(var|calc|min|max|clamp)\(/.test(text)) return undefined
  if (/^-?[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%/.test(text)) return 'hsl'
  if (/^\d{1,3}(\s*,\s*|\s+)\d{1,3}(\s*,\s*|\s+)\d{1,3}(\s*\/\s*[\d.]+%?)?$/.test(text)) return 'rgb'
  return /^-?[\d.]+%?(\s*,\s*|\s+)-?[\d.]+%?(\s*,\s*|\s+)-?[\d.]/.test(text) ? 'bare' : 'whole'
}
/** What a token comes to in a mode with the change applied, following the tokens it points at */
export type Resolve = (key: string, mode?: string) => unknown
/** A token's value in a mode, as the line should read it; undefined when it can't be written in that line's notation */
function written(line: string, token: Token, value: unknown, declared: (name: string, anyMode?: boolean) => string | undefined = () => undefined, resolve?: (key: string) => unknown): string | undefined {
  // A line that reads a variable writes as the variable it ends at does: --ring: var(--primary) over a bare triple is read inside
  // hsl(), where a whole color is no color (review, 22 Dec)
  const reads = /^var\(/.test(line.trim())
  const end = (text: string) => { let at: string | undefined = text; for (let i = 0; i < 12 && at !== undefined; i++) { const name: string | undefined = /^var\(\s*(--[\w-]+)/.exec(at.trim())?.[1]; if (!name) return at; at = declared(name) ?? declared(name, true) } return undefined }
  const old = reads ? end(line) ?? '#ffffff' : line
  if (typeof value === 'string' && /^\{[^}]+\}$/.test(value)) {
    const name = cssName(value.slice(1, -1)), target = declared(name)
    // A token pointed at another reads its variable, also where the line held a value of its own, when both are written the same
    // way (a whole color, or a bare triple); before, the ring stayed as it was while the draft said it follows primary (test round 9, Priya)
    const reached = target === undefined ? undefined : end(target)
    if (reached !== undefined && notation(old) !== undefined && notation(reached) === notation(old)) return 'var(' + name + ')'
    if (reads && !resolve) return 'var(' + name + ')'
    // The token it points at isn't in the stylesheet (a palette color of a Library system): the line gets the color itself. It was
    // left as it was, so an applied deep blue stayed orange in the app while Declar said it shows it now (test round 9, Elif)
    const comes = resolve?.(value.slice(1, -1))
    return comes === undefined || typeof comes === 'string' ? undefined : written(old, token, comes)
  }
  if (token.type === 'color' && value && typeof value === 'object') return colorLike(old, value as DtcgColor)
  if (token.type === 'dimension' && value && typeof value === 'object' && 'value' in value) { const v = value as { value: number; unit: string }; return trim(v.value, 4) + v.unit }
  if ((token.type === 'number' || token.type === 'fontWeight') && typeof value === 'number') return String(value)
  if (token.type === 'color' || token.type === 'dimension') return undefined
  // A font, a shadow, a duration, an easing, a text style: written as Declar's own CSS export writes them. Left out, the system file
  // said Georgia, the app stayed in Newsreader, and the page said "Your app shows it now" (22 Dec). A part that points at a token
  // reads its variable, or its value when the stylesheet doesn't hold it
  try {
    const text = valueText(token.type, value, key => {
      if (declared(cssName(key)) !== undefined) return 'var(' + cssName(key) + ')'
      const comes = resolve?.(key)
      if (typeof comes === 'number') return String(comes)
      if (comes && typeof comes === 'object' && 'colorSpace' in comes) { const text = colorLike('#ffffff', comes as DtcgColor); if (text) return text }
      if (comes && typeof comes === 'object' && 'unit' in comes) return valueText('dimension', comes, () => '', true)
      if (Array.isArray(comes) && comes.every(part => typeof part === 'string')) return valueText('fontFamily', comes, () => '', true)
      throw new Error('Nothing to write for ' + key)
    }, true)
    // A text style whose line height is in px keeps it so (600 20px/28px): as a plain number, Import no longer read the line
    const size = token.type === 'typography' && /\/\s*[\d.]+px\b/.test(old) ? (value as { fontSize?: { value?: number; unit?: string }; lineHeight?: number }) : undefined
    return size?.fontSize?.unit === 'px' && typeof size.lineHeight === 'number' ? text.replace(/(px)\/[\d.]+/, (_, unit) => unit + '/' + trim(size.fontSize!.value! * size.lineHeight!, 2) + 'px') : text
  } catch { return undefined }
}

/** A stylesheet's declarations by name and mode, and the value the browser uses for one; `anyMode`: any mode's, for how it is written */
function finder(all: Declaration[]) {
  const byMode = new Map<string, Declaration[]>(), byName = new Map<string, Declaration[]>()
  const put = (map: Map<string, Declaration[]>, key: string, d: Declaration) => { const list = map.get(key); if (list) list.push(d); else map.set(key, [d]) }
  for (const d of all) { put(byMode, d.name + '\n' + d.mode, d); put(byName, d.name, d) }
  const of = (name: string, mode: string) => byMode.get(name + '\n' + mode)
  return { of, value: (mode: string) => (name: string, anyMode?: boolean) => { const own = anyMode ? byName.get(name) : of(name, mode); return own?.length ? winner(own).win.value : undefined } }
}

/** The app's stylesheets, each with its declarations by the system's modes */
function readSheets(files: { path: string; text: string }[], first: string, shown: string[], around: string) {
  return files.map(file => {
    const all = declarations(file.text, first, false, hasPair(file.text) ? around + '\n' + files.filter(other => other !== file).map(other => other.text).join('\n') : '')
    // A stylesheet's only theme ([data-theme="paper"], or ":root, .dark" together) came in as the system's first mode, by no name
    const base = all.some(d => !shown.includes(d.mode)) ? cssToResolver(file.text).base : undefined, theme = base && !shown.includes(base) ? base : undefined
    const mine = theme ? all.map(d => d.mode === theme ? { ...d, mode: first } : d) : all
    return { file, theme, mine, count: (file.text.match(/--[\w-]+\s*:/g) ?? []).length, lookup: finder(mine) }
  })
}

/** A value the system holds and the app's stylesheet doesn't: the line that still has the old one */
export type Missed = { path: string; line: number; variable: string; token: string; mode: string; now: string; after: string }
/** The values of a saved change that didn't reach the stylesheets as they read now: a line sets the token, and still gives the old
 *  value. Said only where a line is read to have it, so a token no stylesheet sets, or a mode it has no line for, is no old value */
export function missedValues(files: { path: string; text: string }[], changes: Change[], before: (Change['value'])[], modes: string[], around = '', resolve?: Resolve): Missed[] {
  const first = modes[0] ?? 'Default', shown = modes.length ? modes : [first], out: Missed[] = []
  let sheets: ReturnType<typeof readSheets> | undefined
  const same = (a: unknown, b: unknown) => {
    if (JSON.stringify(a) === JSON.stringify(b)) return true
    const [x, y] = [a, b].map(v => v && typeof v === 'object' && 'colorSpace' in v ? toRgb(v as DtcgColor) : undefined)
    return !!x && !!y && (['r', 'g', 'b'] as const).every(k => Math.abs(x[k] - y[k]) < .003) && ((a as DtcgColor).alpha ?? 1) === ((b as DtcgColor).alpha ?? 1)
  }
  changes.forEach((change, i) => {
    if (change.kind !== 'token' || !change.value || !before[i]) return
    const now = change.value as Token, was = before[i] as Token, name = cssName(change.id)
    for (const mode of shown) {
      const a = valueIn(was, mode === first ? undefined : mode), b = valueIn(now, mode === first ? undefined : mode)
      if (same(a, b)) continue
      sheets ??= readSheets(files, first, shown, around)
      const reads = (value: string, wanted: unknown) => { const found = readValue(value); return 'value' in found && same(found.value, wanted) }
      const lines = sheets.flatMap(({ file, lookup }) => (lookup.of(name, mode) ?? []).map(d => ({ ...d, path: file.path })))
      if (lines.some(d => reads(d.value, b))) continue
      const old = lines.filter(d => reads(d.value, a))
      // The line the browser uses, in the stylesheet that has the old value: it can be written in a way Declar can't read
      let at: { path: string; line: number; value: string } | undefined = old.length ? { path: old[0].path, ...pick(winner(lines.filter(d => d.path === old[0].path)).win) } : undefined
      // A block of the app's own kind (:root[data-preset="ink"]) or a value over several lines: no line of a mode Declar knows
      if (!lines.length) for (const { file, mine } of sheets) {
        const text = file.text.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' ')), known = new Set(mine.filter(d => d.name === name).map(d => d.line)), lineAt = lineFinder(text)
        for (const found of text.matchAll(new RegExp('(?<![\\w-])' + name + '\\s*:\\s*([^;{}]+)', 'g'))) if (!at && !known.has(lineAt(found.index)) && reads(found[1].replace(/\s+/g, ' ').trim(), a)) at = { path: file.path, line: lineAt(found.index), value: found[1].replace(/\s+/g, ' ').trim() }
      }
      if (at) out.push({ path: at.path, line: at.line, variable: name, token: change.id, mode, now: at.value, after: afterText(at.value, now, b, name => sheets!.some(sheet => sheet.lookup.value(mode)(name, true) !== undefined), resolve && (key => resolve(key, mode === first ? undefined : mode))) })
    }
  })
  return out
}
const pick = ({ line, value }: { line: number; value: string }) => ({ line, value })
/** The new value as CSS: in the line's own notation, or the way Declar's export writes it */
function afterText(line: string, token: Token, value: unknown, declared: (name: string) => boolean, resolve?: (key: string) => unknown): string {
  if (typeof value === 'string' && /^\{[^}]+\}$/.test(value)) {
    const name = cssName(value.slice(1, -1)), comes = declared(name) ? undefined : resolve?.(value.slice(1, -1))
    return comes === undefined || typeof comes === 'string' ? 'var(' + name + ')' : afterText(line, token, comes, declared)
  }
  return written(line, token, value) ?? valueText(token.type, value, key => 'var(' + cssName(key) + ')', true)
}

/** The stylesheet edits that carry a change's token values into the app (D117). `files` are the stylesheets Import from code reads;
 *  `modes` the system's modes, the first one being the bare :root. A token the files don't declare, or a value that can't be
 *  written the way its line writes it, changes only in the system file. One side of a light-dark() that can't be written by itself
 *  stops the change instead: the line would go on showing the old color. `around`: the app's page, where it sets color-scheme. */
export function writeBack(files: { path: string; text: string }[], changes: Change[], before: (Change['value'])[], modes: string[], resolve?: Resolve, around = '') {
  const first = modes[0] ?? 'Default'
  const shown = modes.length ? modes : [first]
  const code: Change[] = [], report: WriteBack[] = []
  const sheets = readSheets(files, first, shown, around)
  // The theme a token's first value came from, or none: where that value stands, :root before a theme, else the biggest stylesheet
  // that sets it, as the import reads them (server/adopt.ts). Another theme's line stays as it is
  const bySize = [...sheets].sort((a, b) => b.count - a.count || a.file.path.localeCompare(b.file.path))
  const themeFor = (name: string, was: unknown) => {
    const set = bySize.filter(sheet => sheet.lookup.of(name, first)), holds = set.filter(sheet => { const found = readValue(sheet.lookup.value(first)(name)!); return 'value' in found && JSON.stringify(found.value) === JSON.stringify(was) })
    const from = holds.length ? holds : set
    return (from.find(sheet => !sheet.theme) ?? from[0])?.theme
  }
  for (const { file, theme, lookup } of sheets) {
    const rows: WriteRow[] = [], left: WriteBack['left'] = []
    const edits = new Map<number, { before: string; puts: Put[] }>()
    changes.forEach((change, i) => {
      if (change.kind !== 'token' || !change.value || !before[i]) return
      const now = change.value as Token, was = before[i] as Token
      const name = cssName(change.id)
      for (const mode of shown) {
        const a = valueIn(was, mode === first ? undefined : mode), b = valueIn(now, mode === first ? undefined : mode)
        if (JSON.stringify(a) === JSON.stringify(b)) continue
        const mine = lookup.of(name, mode)
        if (!mine?.length || mode === first && themeFor(name, a) !== theme) continue
        const { win, rest } = winner(mine)
        const value = win.stuck ? undefined : written(win.value, now, b, lookup.value(mode), resolve && (key => resolve(key, mode === first ? undefined : mode)))
        if (value === undefined) {
          const has = win.side && readValue(win.value)
          if (has && !('value' in has && JSON.stringify(has.value) === JSON.stringify(b))) throw new Error(name + ' holds its light and dark values together in ' + file.path + ', line ' + win.line + ', and Declar can’t change one of them there safely. Nothing was changed.')
          continue
        }
        if (value === win.value) continue
        // By its place: on a line with two variables of one value (:root { --gap: 8px; --radius: 8px; }) the other one was written
        const line = edits.get(win.line) ?? { before: win.text, puts: [] }
        line.puts.push({ at: win.at, drop: win.value.length, text: value }); edits.set(win.line, line)
        rows.push({ line: win.line, variable: name, token: change.id, mode, now: win.value, after: value })
        for (const other of rest) if (!left.some(l => l.line === other.line)) left.push({ line: other.line, variable: name, why: other.theme ? 'the @theme line, which :root overrides' : other.layered && !win.layered ? 'an older @layer ' + other.layer + ' block the app doesn’t use' : 'an earlier line the app doesn’t use' })
      }
    })
    if (!edits.size) continue
    code.push({ kind: 'code', id: file.path, value: { edits: [...edits].sort(([a], [b]) => a - b).map(([line, edit]) => ({ line, before: edit.before, after: putIn(edit.before, edit.puts) })) } })
    report.push({ path: file.path, rows: rows.sort((a, b) => a.line - b.line), left: left.sort((a, b) => a.line - b.line) })
  }
  return { code, report }
}

/** The lines a draft adds itself (a new token's --brand under :root and .dark) say what its tokens now say. A follow-up that gives
 *  a new token another value changed only the system file: the page said teal while the stylesheet line still wrote orange (test
 *  round 9, Priya). `ids`: the tokens the follow-up drafted. */
export function syncAddedLines(files: { path: string; text: string }[], changes: Change[], modes: string[], ids: Set<string>, resolve?: Resolve): Change[] {
  const first = modes[0] ?? 'Default'
  const tokens = new Map(changes.flatMap(change => change.kind === 'token' && change.value && ids.has(change.id) ? [[cssName(change.id), change.value as Token] as const] : []))
  if (!tokens.size) return changes
  return changes.map(change => {
    const file = change.kind === 'code' && change.value ? files.find(f => f.path === change.id) : undefined
    if (change.kind !== 'code' || !change.value || !file) return change
    // Read in the stylesheet as it will be, so each new line has the mode of the block it lands in, one-line blocks included
    const all = declarations(file.text, first), lookup = finder(all), now = [...change.value.edits].sort((a, b) => a.line - b.line)
    const lines = file.text.split(/\r?\n/), spans = new Map<number, { from: number; count: number }>()
    let shift = 0
    for (const edit of now) { const text = edit.after.split('\n'), was = spanOf(edit); spans.set(edit.line, { from: edit.line + shift, count: text.length }); lines.splice(edit.line - 1 + shift, was, ...text); shift += text.length - was }
    const puts = new Map<number, Put[]>()
    for (const found of declarations(lines.join('\n'), first, true)) {
      const token = tokens.get(found.name)
      // A variable the stylesheet had is written where it stands, by writeBack
      if (!token || lookup.of(found.name, found.mode) || /^(var|calc|min|max|clamp)\(/.test(found.value)) continue
      const mode = found.mode === first ? undefined : found.mode
      const value = written(found.value, token, valueIn(token, mode), lookup.value(found.mode), resolve && (key => resolve(key, mode)))
      if (value !== undefined && value !== found.value) puts.set(found.line, [...(puts.get(found.line) ?? []), { at: found.at, drop: found.value.length, text: value }])
    }
    if (!puts.size) return change
    return { ...change, value: { ...change.value, edits: change.value.edits.map(edit => {
      const span = spans.get(edit.line)!, after = edit.after.split('\n').map((text, i) => { const own = puts.get(span.from + i); return own ? putIn(text, own) : text }).join('\n')
      return after === edit.after ? edit : { ...edit, after }
    }) } }
  })
}

type Hunk = { from: number; to: number; words: string[] }
const wordsOf = (text: string) => text.split(/(\s+|["'`;:{}])/).filter(Boolean)
/** What turns one list of words into another: the words from `from` to `to` become `words` */
function hunksOf(was: string[], now: string[]): Hunk[] {
  let head = 0, tail = 0
  while (head < was.length && head < now.length && was[head] === now[head]) head++
  while (tail < was.length - head && tail < now.length - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++
  const a = was.slice(head, was.length - tail), b = now.slice(head, now.length - tail)
  if (!a.length && !b.length) return []
  // A minified stylesheet is one line of thousands of words: past this, what changed is one piece
  if (!a.length || !b.length || a.length * b.length > 4_000_000) return [{ from: head, to: head + a.length, words: b }]
  const same = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) same[i][j] = a[i] === b[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1])
  const out: Hunk[] = []
  let i = 0, j = 0, open: Hunk | undefined
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; open = undefined; continue }
    if (!open) out.push(open = { from: head + i, to: head + i, words: [] })
    if (j >= b.length || i < a.length && same[i + 1][j] >= same[i][j + 1]) { i++; open.to = head + i } else open.words.push(b[j++])
  }
  return out
}
/** Two edits of one line, as one: what each changed, and the lines each adds inside or beside it. The newer wins where both say
 *  something about the same variable or word. Kept whole, the newer dropped the variables the older added on that line, whose
 *  classes then had no color (review, 22 Dec: "make orange a token and tighten the corners"), on a one-line :root too */
export function mergeLineEdits(older: { line: number; before: string; after: string }, newer: { line: number; before: string; after: string }) {
  if (older.before !== newer.before) return newer
  const was = wordsOf(older.before), theirs = hunksOf(was, wordsOf(newer.after))
  const nameOf = (line: string) => /^\s*([\w-]+)\s*:/.exec(line)?.[1] ?? line.trim()
  const hunks = [...theirs]
  for (const own of hunksOf(was, wordsOf(older.after))) {
    const met = theirs.filter(hunk => hunk.from < own.to && own.from < hunk.to || hunk.from === own.from && hunk.to === own.to)
    if (!met.length) { hunks.push(own); continue }
    // Both add lines at one place: the older's come first, but those the newer says again
    if (met.length > 1 || was.slice(Math.min(met[0].from, own.from), Math.max(met[0].to, own.to)).some(word => word.trim())) continue
    const said = new Set(met[0].words.join('').split('\n').map(nameOf)), kept = own.words.join('').split('\n').filter(line => line.trim() && !said.has(nameOf(line)))
    if (kept.length) hunks[hunks.indexOf(met[0])] = { ...met[0], words: ['\n' + kept.join('\n'), ...met[0].words] }
  }
  let after = '', at = 0
  for (const hunk of hunks.sort((a, b) => a.from - b.from || a.to - b.to)) { after += was.slice(at, hunk.from).join('') + hunk.words.join(''); at = hunk.to }
  return { ...newer, after: after + was.slice(at).join('') }
}

type LineEdit = { line: number; before: string; after: string }
/** How many lines of the file an edit stands for */
export const spanOf = (edit: { before: string }) => edit.before.split('\n').length
/** The first line two of these edits both hold: applied one after the other, the second no longer finds what it changes */
export const sharedLine = (edits: LineEdit[]) => { let end = 0; for (const edit of [...edits].sort((a, b) => a.line - b.line)) { if (edit.line < end) return edit.line; end = edit.line + spanOf(edit) } return undefined }
/** An edit over several lines, as what becomes of each: its new text, or null where the line goes. A line is matched by the variable
 *  it sets, else by its text; lines put in go with the one above them */
function piecesOf(edit: LineEdit): (Omit<LineEdit, 'after'> & { after: string | null })[] {
  const was = edit.before.split('\n'), now = edit.after.split('\n')
  if (was.length === 1) return [edit]
  const keyOf = (line: string) => /^\s*(--[\w-]+)\s*:/.exec(line)?.[1] ?? line.trim()
  const out = was.map((): string[] => [])
  let from = 0, at = 0
  const same = (to: number) => { while (from < to) out[from++].push(now[at++]) }
  for (const hunk of hunksOf(was.map(keyOf), now.map(keyOf))) {
    same(hunk.from)
    const put = now.slice(at, at += hunk.words.length), gone = hunk.to - hunk.from
    if (!gone) { if (from) out[from - 1].push(...put); else out[0].push(...put) }
    else if (gone === put.length) put.forEach((line, i) => out[from + i].push(line))
    else out[from].push(...put)
    from = hunk.to
  }
  same(was.length)
  return was.map((before, i) => ({ line: edit.line + i, before, after: out[i].length ? out[i].join('\n') : null }))
}
/** Pieces as edits again: a line that goes is one edit with the line beside it, and a line left as it is needs none */
function editsOf(pieces: ReturnType<typeof piecesOf>): LineEdit[] {
  const out: LineEdit[] = []
  let gone: LineEdit | undefined
  for (const piece of [...pieces].sort((a, b) => a.line - b.line)) {
    const last = out.at(-1), { line, before, after } = piece
    if (after === null) {
      if (last && last.line + spanOf(last) === line) last.before += '\n' + before
      else if (gone) gone.before += '\n' + before
      else gone = { line, before, after: '' }
    } else { out.push(gone ? { line: gone.line, before: gone.before + '\n' + before, after } : { line, before, after }); gone = undefined }
  }
  return out.filter(edit => edit.before !== edit.after)
}
/** An edit over several lines as one for each line it changes. An agent may write a whole block as one edit (propose_change) */
export const oneLineEach = (edits: LineEdit[]) => editsOf(edits.flatMap(piecesOf))
/** The lines an edit changes, not the ones it only passes over */
export const linesChanged = (edits: LineEdit[]) => new Set(edits.flatMap(piecesOf).filter(piece => piece.before !== piece.after).map(piece => piece.line))
/** Two sets of edits of one file, as one that holds each line once, whichever lines each edit covers. The newer wins on a line both change */
export function joinEdits(older: LineEdit[], newer: LineEdit[]): LineEdit[] {
  const meets = (edit: LineEdit, others: LineEdit[]) => others.some(other => other.line < edit.line + spanOf(edit) && edit.line < other.line + spanOf(other) && (other.line !== edit.line || other.before !== edit.before))
  const byLine = new Map<number, ReturnType<typeof piecesOf>[number]>()
  for (const edit of older) for (const piece of meets(edit, newer) ? piecesOf(edit) : [edit]) byLine.set(piece.line, piece)
  for (const edit of newer) for (const piece of meets(edit, older) ? piecesOf(edit) : [edit]) {
    const was = byLine.get(piece.line)
    if (was && piece.before === piece.after) continue
    byLine.set(piece.line, was && was.after !== null && piece.after !== null ? mergeLineEdits(was as LineEdit, piece as LineEdit) : piece)
  }
  return editsOf([...byLine.values()])
}

/** An edit with another edit of its line taken out of it: a rename the picks may take back, under what a conversation changed there */
export function withoutEdit<T extends { before: string; after: string }>(edit: T, other: { before: string; after: string }): T {
  if (edit.after.includes(other.after)) return { ...edit, after: edit.after.replace(other.after, () => other.before) }
  const words = (line: string) => line.split(/(\s+|["'`;])/), [was, x, y] = [words(edit.before), words(other.after), words(edit.after)]
  return was.length === x.length && x.length === y.length ? { ...edit, after: y.map((word, i) => word === x[i] ? was[i] : word).join('') } : edit
}
