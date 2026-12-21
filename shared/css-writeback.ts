// D117 (design sc-reach-apply-css, sc-reach-publish-css): a change to a token that the app's own stylesheet declares edits that
// declaration too, so Apply shows the change in the running app and Publish carries the stylesheet with the system file.
// The line edited is the one the browser uses for the mode: an unlayered declaration beats one inside @layer, and among
// equals the later one wins (CSS Cascade 5). Every other declaration of the variable for that mode is left as it is, and said
// so. The new value is written in the notation the line already uses (hsl stays hsl, oklch stays oklch, a hex stays a hex).
import { toOklch, toRgb, type DtcgColor } from './color.ts'
import { cssName, valueIn, type Change, type Token } from './system.ts'

/** One custom property declared in a stylesheet: where, for which mode, and whether it sits inside an @layer */
type Declaration = { name: string; value: string; line: number; text: string; mode: string; layered: boolean; layer?: string; order: number }
/** One line the change edits, as the change page lists it (sc-reach-apply-css: Line, Variable, Mode, Now, After) */
export type WriteRow = { line: number; variable: string; token: string; mode: string; now: string; after: string }
/** What a change does to one stylesheet: its rows, and the other declarations of those variables it leaves as they are */
export type WriteBack = { path: string; rows: WriteRow[]; left: { line: number; variable: string; why: string }[] }

const isRoot = (selector: string) => /(^|,)\s*:root\s*(,|$)/.test(selector)
function themeOf(selector: string) {
  const named = /data-theme=["']?([\w-]+)/.exec(selector)?.[1] ?? /(?:^|[\s,])\.(dark|light)\b/.exec(selector)?.[1]
  return named ? named[0].toUpperCase() + named.slice(1) : undefined
}

/** Every custom property a stylesheet declares on :root, a theme selector or a prefers-color-scheme block, in file order. The
 *  bare :root is the system's first mode (cssToResolver reads it the same way). Comments are blanked so lines keep their numbers. */
export function declarations(css: string, first: string): Declaration[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\n]/g, ' '))
  const lineAt = (index: number) => text.slice(0, index).split('\n').length
  const lines = css.split(/\r?\n/)
  const out: Declaration[] = []
  const stack: string[] = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '{') { stack.push(text.slice(start, i).trim()); start = i + 1; continue }
    if (c === '}') { stack.pop(); start = i + 1; continue }
    if (c !== ';') continue
    const piece = text.slice(start, i)
    start = i + 1
    const selector = stack[stack.length - 1]
    if (!selector || selector.startsWith('@')) continue
    const match = /^(\s*)(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(piece)
    if (!match) continue
    const media = stack.slice(0, -1).find(rule => rule.startsWith('@media'))
    const scheme = media && /prefers-color-scheme:\s*(dark|light)/.exec(media)?.[1]
    const mode = scheme ? (isRoot(selector) ? scheme[0].toUpperCase() + scheme.slice(1) : undefined) : media ? undefined : themeOf(selector) ?? (isRoot(selector) ? first : undefined)
    if (!mode) continue
    const at = start - 1 - piece.length + match[1].length
    const line = lineAt(at)
    // One declaration on one line is what can be edited in place; one that spans lines is left as it is
    if (lineAt(i) !== line) continue
    const layer = stack.find(rule => rule.startsWith('@layer'))
    out.push({ name: match[2], value: match[3], line, text: lines[line - 1], mode, layered: !!layer, ...(layer ? { layer: layer.replace(/^@layer\s*/, '') } : {}), order: out.length })
  }
  return out
}

/** The declaration the browser uses for a variable in a mode, and the others it doesn't */
export function winner(list: Declaration[]) {
  const unlayered = list.filter(d => !d.layered)
  const pool = unlayered.length ? unlayered : list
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
  // A bare HSL triple ("0 0% 98%", read through the stylesheet's own hsl(var(--x))) stays a bare triple
  if (!fn && /^-?[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%(\s*\/\s*[\d.]+%?)?$/.test(old.trim())) {
    const hsl = hslOf(color)
    if (!hsl) return undefined
    return [trim(hsl[0], 1), trim(hsl[1], 1) + '%', trim(hsl[2], 1) + '%'].join(' ') + (alpha < 1 ? ' / ' + trim(alpha, 3) : '')
  }
  return undefined
}

/** How a line writes its value: a bare triple ("0 0% 98%") is no color by itself, so it never stands in for a whole one */
const notation = (value: string) => /^(var|calc|min|max|clamp)\(/.test(value.trim()) ? undefined : /^-?[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%/.test(value.trim()) ? 'triple' : 'whole'
/** What a token comes to in a mode with the change applied, following the tokens it points at */
export type Resolve = (key: string, mode?: string) => unknown
/** A token's value in a mode, as the line should read it; undefined when it can't be written in that line's notation */
function written(old: string, token: Token, value: unknown, declared: (name: string) => string | undefined = () => undefined, resolve?: (key: string) => unknown): string | undefined {
  if (typeof value === 'string' && /^\{[^}]+\}$/.test(value)) {
    const name = cssName(value.slice(1, -1)), target = declared(name)
    // A token pointed at another reads its variable, also where the line held a value of its own, when both are written the same
    // way (a whole color, or a bare triple); before, the ring stayed as it was while the draft said it follows primary (test round 9, Priya)
    if (target !== undefined && (/^var\(/.test(old.trim()) || notation(old) !== undefined && notation(target) === notation(old))) return 'var(' + name + ')'
    if (/^var\(/.test(old.trim()) && !resolve) return 'var(' + name + ')'
    // The token it points at isn't in the stylesheet (a palette color of a Library system): the line gets the color itself. It was
    // left as it was, so an applied deep blue stayed orange in the app while Declar said it shows it now (test round 9, Elif)
    const end = resolve?.(value.slice(1, -1))
    return end === undefined || typeof end === 'string' ? undefined : written(/^var\(/.test(old.trim()) ? '#000000' : old, token, end)
  }
  if (/^var\(/.test(old.trim())) return undefined
  if (token.type === 'color' && value && typeof value === 'object') return colorLike(old, value as DtcgColor)
  if (token.type === 'dimension' && value && typeof value === 'object' && 'value' in value) { const v = value as { value: number; unit: string }; return trim(v.value, 4) + v.unit }
  if ((token.type === 'number' || token.type === 'fontWeight') && typeof value === 'number') return String(value)
  return undefined
}

/** The stylesheet edits that carry a change's token values into the app (D117). `files` are the stylesheets Import from code reads;
 *  `modes` the system's modes, the first one being the bare :root. A token the files don't declare, or a value that can't be
 *  written the way its line writes it, changes only in the system file. */
export function writeBack(files: { path: string; text: string }[], changes: Change[], before: (Change['value'])[], modes: string[], resolve?: Resolve) {
  const first = modes[0] ?? 'Default'
  const shown = modes.length ? modes : [first]
  const code: Change[] = [], report: WriteBack[] = []
  for (const file of files) {
    const all = declarations(file.text, first)
    const rows: WriteRow[] = [], left: WriteBack['left'] = []
    const edits = new Map<number, { before: string; after: string }>()
    changes.forEach((change, i) => {
      if (change.kind !== 'token' || !change.value || !before[i]) return
      const now = change.value as Token, was = before[i] as Token
      const name = cssName(change.id)
      for (const mode of shown) {
        const a = valueIn(was, mode === first ? undefined : mode), b = valueIn(now, mode === first ? undefined : mode)
        if (JSON.stringify(a) === JSON.stringify(b)) continue
        const mine = all.filter(d => d.name === name && d.mode === mode)
        if (!mine.length) continue
        const { win, rest } = winner(mine)
        const value = written(win.value, now, b, target => { const own = all.filter(d => d.name === target && d.mode === mode); return own.length ? winner(own).win.value : undefined }, resolve && (key => resolve(key, mode === first ? undefined : mode)))
        if (value === undefined) continue
        const line = edits.get(win.line)?.after ?? win.text
        const after = line.replace(win.value, value)
        if (after === line) continue
        edits.set(win.line, { before: win.text, after })
        rows.push({ line: win.line, variable: name, token: change.id, mode, now: win.value, after: value })
        for (const other of rest) if (!left.some(l => l.line === other.line)) left.push({ line: other.line, variable: name, why: other.layered && !win.layered ? 'an older @layer ' + other.layer + ' block the app doesn’t use' : 'an earlier line the app doesn’t use' })
      }
    })
    if (!edits.size) continue
    code.push({ kind: 'code', id: file.path, value: { edits: [...edits].sort(([a], [b]) => a - b).map(([line, edit]) => ({ line, ...edit })) } })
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
    const all = declarations(file.text, first)
    const edits = change.value.edits.map(edit => {
      const was = new Set(edit.before.split('\n')), at = all.find(d => d.line === edit.line)
      const mode = at?.mode ?? first
      const after = edit.after.split('\n').map(line => {
        const found = was.has(line) ? null : /^(\s*)(--[\w-]+)(\s*:\s*)([^;]+)(;.*)$/.exec(line)
        const token = found && tokens.get(found[2])
        if (!found || !token || /^(var|calc|min|max|clamp)\(/.test(found[4].trim())) return line
        const value = written(found[4], token, valueIn(token, mode === first ? undefined : mode), name => all.find(d => d.name === name && d.mode === mode)?.value, resolve && (key => resolve(key, mode === first ? undefined : mode)))
        return value === undefined ? line : found[1] + found[2] + found[3] + value + found[5]
      }).join('\n')
      return after === edit.after ? edit : { ...edit, after }
    })
    return { ...change, value: { ...change.value, edits } }
  })
}
