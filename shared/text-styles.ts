// The text styles a system already has, read for showing only (the Typography page and the Overview's Typography tile). Many
// systems keep a style's size, weight and line height as separate values: they're joined here by the name they share. Nothing is
// saved, renamed or guessed: a value with no role in its name (font-size-300, text-lg) stays a size, never a style.
import { isAlias } from './tokens.ts'
import { inOrder, keptWhole, resolveToken, sourceParts, type System, type Token } from './system.ts'

type Part = 'size' | 'lineHeight' | 'weight' | 'family'
export type TextStyle = {
  key: string
  /** Its own name as words ("Title large", "Heading 1") */ label: string
  size?: number
  /** Line height in px */ line?: number
  weights: (number | string)[]
  /** A CSS font-family, when the system says one */ family?: string
  /** The parts put together by name, when the system keeps them apart */ joined?: Exclude<Part, 'family'>[]
}
export type Font = { name: string; css: string; keys: string[] }

// ---------- Names as words
const words = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[./\s_-]+/).filter(Boolean).map(word => word.toLowerCase())
const typeWords = new Set(['font', 'fonts', 'text', 'type', 'typography', 'typescale', 'typo', 'shorthand'])
const isStep = (word: string) => /^(\d+|\d*x*[sl]|sm|md|m|lg|x+small|x+large|small|medium|large|base|default|normal)$/.test(word)
const spelled: Record<string, string> = { xs: 'extra small', sm: 'small', s: 'small', md: 'medium', m: 'medium', lg: 'large', l: 'large', xl: 'extra large' }
function labelOf(list: string[]) {
  const text = list.flatMap((word, i) => /^h[1-6]$/.test(word) ? list[i - 1] === 'heading' ? [word[1]] : ['heading', word[1]] : [spelled[word] ?? word]).join(' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
const roleWord = /^(h[1-6]|head|heading|headline|title|subtitle|display|hero|body|paragraph|label|caption|code)$/
/** How many first words every name shares ("primitives", "responsive"). A shared word that is itself a role stays: heading-1 to
 *  heading-6 are headings */
function sharedLead(names: string[][]) {
  let lead = 0
  if (names.length > 1) while (names.every(name => name[lead] !== undefined && name[lead] === names[0][lead]) && !roleWord.test(names[0][lead])) lead++
  return lead
}

// ---------- One part of a style, as its key says it: "text.title.size.large" is the size of "title large"
const partNames: [Part, string[]][] = [
  ['size', ['font', 'size']], ['size', ['fontsize']], ['lineHeight', ['line', 'height']], ['lineHeight', ['lineheight']],
  ['weight', ['font', 'weight']], ['weight', ['fontweight']], ['family', ['font', 'family']], ['family', ['fontfamily']],
  ['size', ['size']], ['lineHeight', ['leading']], ['weight', ['weight']], ['family', ['family']]
]
const partTypes: Record<Part, string[]> = { size: ['dimension', 'number'], lineHeight: ['dimension', 'number'], weight: ['fontWeight', 'number'], family: ['fontFamily', 'string'] }
type Read = { key: string; part: Part; stem: string[]; name: string[]; /** Named only "size", which a button has too */ plain: boolean }
function readPart(key: string, type: unknown): Read | undefined {
  const all = words(key)
  for (const [part, name] of partNames) for (let i = all.length - name.length; i >= 0; i--) {
    if (!name.every((word, j) => all[i + j] === word) || !partTypes[part].includes(String(type))) continue
    const stem = [...all.slice(0, i), ...all.slice(i + name.length)]
    return { key, part, stem, name: stem.filter(word => !typeWords.has(word)), plain: name[0] === 'size' }
  }
  if (type === 'fontFamily' && all.at(-1) === 'font') return { key, part: 'family', stem: all.slice(0, -1), name: all.slice(0, -1).filter(word => !typeWords.has(word)), plain: false }
}

// ---------- Values
const pixels = (value: unknown): number | undefined => {
  if (typeof value === 'number') return value
  const { value: n, unit } = (value ?? {}) as { value?: unknown; unit?: unknown }
  return typeof n !== 'number' ? undefined : unit === 'px' ? n : unit === 'rem' ? n * 16 : undefined
}
const round = (n: number) => Math.round(n * 10) / 10
/** A line height in px: a length, a ratio of the size, or Tailwind's calc(1.25 / 0.875). A number over 4 is px, as Figma writes it */
function lineOf(value: unknown, size: number) {
  const calc = typeof value === 'string' ? /^calc\(([\d.]+) \/ ([\d.]+)\)$/.exec(value) : null
  const n = calc ? Number(calc[1]) / Number(calc[2]) : value
  if (typeof n === 'number') return Number.isFinite(n) ? round(n > 4 ? n : n * size) : undefined
  const px = pixels(n)
  return px === undefined ? undefined : round(px)
}
const generic = /^(serif|sans-serif|monospace|system-ui|ui-[a-z-]+|cursive|fantasy|-apple-system|BlinkMacSystemFont)$/
/** A font this computer doesn't have falls back to its own kind, never to the browser's serif */
const fallback = (names: string) => /mono|code/i.test(names) ? 'ui-monospace, monospace' : /serif/i.test(names) && !/sans/i.test(names) ? 'ui-serif, serif' : 'system-ui, sans-serif'
function familyCss(value: unknown): string | undefined {
  const names = typeof value === 'string' ? /^\s*["']|,/.test(value) ? value.split(',').map(name => name.trim().replace(/^['"]|['"]$/g, '')) : [value.trim()] : Array.isArray(value) ? value.map(String) : []
  if (!names.some(Boolean)) return undefined
  const list = names.filter(Boolean).map(name => generic.test(name) ? name : '"' + name.replace(/"/g, '') + '"')
  return [...list, ...(names.some(name => generic.test(name)) ? [] : [fallback(names.join(' '))])].join(', ')
}
/** The first font a CSS font-family names */
export const firstFont = (css: string) => css.split(',')[0].trim().replace(/^['"]|['"]$/g, '')

/** A value with its references followed, through values kept as written too */
function reader(system: System) {
  const kept = keptWhole(system)
  const at = (key: string, depth = 0): unknown => {
    if (depth > 20) return undefined
    if (Object.hasOwn(kept, key)) return isAlias(kept[key].value) ? at(kept[key].value.slice(1, -1), depth + 1) : kept[key].value
    try { return resolveToken(system.tokens, key).value } catch { return undefined }
  }
  return { kept, at, follow: (value: unknown) => isAlias(value) ? at(value.slice(1, -1)) : value }
}

// ---------- The styles
/** A system's text styles, largest first in each family of names: its own text styles, then the ones kept as written whose parts
 *  Declar can read, then sizes joined by name with the line height or weight that shares it */
export function textStyles(system: System): TextStyle[] {
  const { kept, at, follow } = reader(system)
  const all = Object.entries(system.tokens)
  const written = [...all.filter(([, token]) => token.type === 'typography').map(([key, token]) => ({ key, name: token.name, value: at(key), raw: token.value })),
    ...Object.entries(kept).filter(([, item]) => item.type === 'typography').map(([key, item]) => ({ key, name: undefined, value: item.value, raw: item.value }))]
  const names = written.map(item => words(item.key).filter(word => !typeWords.has(word)))
  const writtenLead = sharedLead(names)
  const out: { style: TextStyle; group: string }[] = []
  for (const [i, { key, name, value }] of written.entries()) {
    if (!value || typeof value !== 'object') continue
    const parts = value as Record<string, unknown>
    const size = pixels(follow(parts.fontSize)), family = familyCss(follow(parts.fontFamily)), weight = follow(parts.fontWeight)
    if (size === undefined || (parts.fontFamily !== undefined && !family)) continue
    const own = names[i].slice(writtenLead), role = own.length ? own : words(key)
    out.push({ group: role[0], style: { key, label: name && name !== key ? name : labelOf(role), size, line: lineOf(follow(parts.lineHeight), size),
      weights: typeof weight === 'number' || typeof weight === 'string' ? [weight] : [], family } })
  }

  const reads = [...all.map(([key, token]) => readPart(key, token.type)), ...Object.entries(kept).map(([key, item]) => readPart(key, item.type))].filter((r): r is Read => !!r)
  const by = new Map<string, string[]>()
  for (const r of reads) { const id = r.part + ' ' + r.name.join(' '); by.set(id, [...by.get(id) ?? [], r.key]) }
  // A size a written style already uses is that style's, not another one
  const used = new Set([...written.flatMap(item => item.raw && typeof item.raw === 'object' ? Object.values(item.raw).filter(isAlias).map(ref => ref.slice(1, -1)) : []),
    ...all.filter(([, token]) => token.type === 'typography').flatMap(([, token]) => Object.values(sourceParts(token) ?? {}).flatMap(text => [...text.matchAll(/var\(--([\w-]+)\)/g)].map(m => m[1])))])
  const sizes = reads.filter(r => r.part === 'size' && Object.hasOwn(system.tokens, r.key) && !used.has(r.key) && (!r.plain || r.stem.some(word => typeWords.has(word))))
  const lead = sharedLead(sizes.map(r => r.stem)), taken = new Set(out.map(item => item.style.label.toLowerCase()))
  for (const r of sizes) {
    const role = r.stem.slice(Math.max(r.stem.findIndex(word => typeWords.has(word)) + 1, lead)).filter(word => !typeWords.has(word))
    const group = role.find(word => !isStep(word))
    if (!group || taken.has(labelOf(role).toLowerCase())) continue
    // "body" holds the weight of "body large"
    let root = r.name
    while (root.length && isStep(root.at(-1)!)) root = root.slice(0, -1)
    const find = (part: Part) => by.get(part + ' ' + r.name.join(' ')) ?? (root.length ? by.get(part + ' ' + root.join(' ')) : undefined) ?? []
    const line = find('lineHeight')
    let weight = find('weight')
    // "body strong" and "body regular" are both weights of body
    if (!weight.length && root.length) weight = reads.filter(w => w.part === 'weight' && w.name.length === root.length + 1 && root.every((word, i) => w.name[i] === word) && !isStep(w.name.at(-1)!)).map(w => w.key)
    if (!line.length && !weight.length) continue
    const size = pixels(at(r.key))
    if (size === undefined) continue
    const weights = weight.map(key => at(key)).filter((w): w is number | string => typeof w === 'number' || typeof w === 'string')
    out.push({ group, style: { key: r.key, label: labelOf(role), size, line: line.length ? lineOf(at(line[0]), size) : undefined, weights, family: familyCss(at(find('family')[0] ?? '')),
      joined: ['size', ...(line.length ? ['lineHeight' as const] : []), ...(weight.length ? ['weight' as const] : [])] } })
  }

  // Largest first inside a group of names (title large, medium, small), and the group with the largest style first
  const groups = new Map<string, TextStyle[]>()
  for (const { group, style } of out) groups.set(group, [...groups.get(group) ?? [], style])
  const largest = (list: TextStyle[]) => Math.max(...list.map(style => style.size ?? 0))
  return [...groups.values()].map(list => list.sort((a, b) => (b.size ?? 0) - (a.size ?? 0)))
    .sort((a, b) => largest(b) - largest(a) || (Number(b[0].weights[0]) || 0) - (Number(a[0].weights[0]) || 0)).flat()
}

/** The order type scales are read in: headings, text, then caption and code. Only the groups the system has. A name that doesn't say
 *  its group ("Page", "Dialog") goes by size: a heading from 1.2 times the largest body text, or 16px when the system names no body */
export function styleGroups(styles: TextStyle[]): { title: string; styles: TextStyle[] }[] {
  const small = /caption|footnote|overline|code/i, heading = /head|title|display|hero/i, body = /body|paragraph/i, text = /label|lead|button|link|quote/i
  const said = (style: TextStyle) => small.test(style.label) ? 2 : heading.test(style.label) ? 0 : body.test(style.label) || text.test(style.label) ? 1 : undefined
  const bodies = styles.flatMap(style => said(style) === 1 && body.test(style.label) && style.size ? [style.size] : [])
  const from = 1.2 * (bodies.length ? Math.max(...bodies) : 16)
  const group = (style: TextStyle) => said(style) ?? ((style.size ?? 0) >= from ? 0 : 1)
  return ['Headings', 'Text', 'Caption and code'].map((title, i) => {
    const list = styles.filter(style => group(style) === i)
    return { title, styles: i === 2 ? [...list.filter(style => !/code/i.test(style.label)), ...list.filter(style => /code/i.test(style.label))] : list }
  }).filter(item => item.styles.length)
}

/** "Size and line height joined by name", when styles were put together from separate values */
export function joinedLine(styles: TextStyle[]) {
  const parts = new Set(styles.flatMap(style => style.joined ?? []))
  if (!parts.size) return ''
  const names = ['Size', ...(parts.has('lineHeight') ? ['line height'] : []), ...(parts.has('weight') ? ['weight'] : [])]
  return names.slice(0, -1).join(', ') + ' and ' + names.at(-1) + ' joined by name'
}

/** The type sizes of a system with no text styles (Tailwind's text-xs to text-9xl), largest first, each by its own name */
export function typeSizes(system: System): TextStyle[] {
  const { kept, at } = reader(system)
  const lines = new Map<string, string>()
  for (const [key, item] of [...Object.entries(system.tokens), ...Object.entries(kept)] as [string, { type: unknown }][]) {
    const r = readPart(key, item.type)
    if (r?.part === 'lineHeight' && !lines.has(r.name.join(' '))) lines.set(r.name.join(' '), key)
  }
  const found = Object.entries(system.tokens).flatMap(([key, token]: [string, Token]) => {
    const r = readPart(key, token.type), all = words(key)
    const step = !r && token.type === 'dimension' && all.length === 2 && all[0] === 'text' && isStep(all[1])
    if (!step && (r?.part !== 'size' || (r.plain && !r.stem.some(word => typeWords.has(word))))) return []
    const size = pixels(at(key)), name = step ? [all[1]] : r!.name
    return size === undefined ? [] : [{ key, size, name }]
  })
  const lead = sharedLead(found.map(item => item.name))
  return found.map(({ key, size, name }) => {
    const line = lines.get(name.join(' ')), own = name.slice(Math.min(lead, Math.max(name.length - 1, 0)))
    return { key, label: own.join(' ') || key, size, line: line && name.length ? lineOf(at(line), size) : undefined, weights: [] }
  }).sort((a, b) => b.size - a.size)
}

/** Each font once, with every value that holds it. A value that only points at another isn't listed again. The fonts the styles use
 *  come first, in the styles' order, and a code font never before the text one */
export function fontsOf(system: System, styles: TextStyle[]): Font[] {
  const { kept } = reader(system)
  const fonts = new Map<string, Font>()
  // In the source's order, kept values among the rest (Primer's sans stack is kept, its monospace one isn't)
  for (const [key, item] of inOrder(system, [...Object.entries(system.tokens), ...Object.entries(kept)] as [string, { type: unknown; value: unknown }][])) {
    if (item.type !== 'fontFamily' && !(item.type === 'string' && readPart(key, 'string')?.part === 'family')) continue
    const css = isAlias(item.value) ? undefined : familyCss(item.value)
    if (!css) continue
    const name = firstFont(css), font = fonts.get(name)
    if (font) font.keys.push(key)
    else fonts.set(name, { name, css, keys: [key] })
  }
  const order = styles.flatMap(style => style.family ? [firstFont(style.family)] : [])
  const at = (font: Font) => { const i = order.indexOf(font.name); return i >= 0 ? i : order.length + (/mono/i.test(font.css) ? 1 : 0) }
  return [...fonts.values()].sort((a, b) => at(a) - at(b))
}
const systemFonts: Record<string, string> = { 'ui-serif': 'System serif', serif: 'System serif', 'ui-monospace': 'System mono', monospace: 'System mono' }
/** A font as people read it: the computer's own fonts have no name of their own */
export const fontLabel = (name: string) => systemFonts[name] ?? (generic.test(name) && !/cursive|fantasy|ui-rounded/.test(name) ? 'System sans' : name)
