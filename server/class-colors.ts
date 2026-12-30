// Where a color class can be renamed without changing what the app does (23 Dec: "only the safe color part"): the class
// attributes of a page file, and the class strings given to cn, cva and their kind. A color anywhere else (a drawing, a
// comparison, a value that is saved, a code sample, an email) is left as it is. So is a class whose new name could lose to, or win
// over, another color on the same element: Tailwind 4 writes its classes in the order of their names, and the last one shows, so
// "bg-gray-100 bg-orange-500" is orange and "bg-gray-100 bg-brand" is gray (23 Dec, built with 4.2.2 and 4.3.5).
import { parse } from '@babel/parser'
import { notColor, utility, type Source, type Swap } from '../shared/color-roles.ts'
import { kindOf } from '../shared/standard.ts'

type Node = { type: string; start: number; end: number; [key: string]: unknown }
export type Span = { start: number; end: number; /** Joined to something else on this side, so its first or last class may be half a class */ openStart?: boolean; openEnd?: boolean; /** The branches it is in: two sides of one condition never show together */ sides: string[] }
/** The classes one element or one helper call can give. open: others can join them that aren't written here */
export type Group = { spans: Span[]; open: boolean; /** Classes from elsewhere can reach it through tailwind-merge, which drops the one it knows and keeps a name it doesn't */ mixes?: boolean }
const helpers = new Set(['cn', 'cx', 'clsx', 'cva', 'tv', 'twMerge', 'twJoin', 'classNames', 'classnames'])
const classAttribute = /^(class|className|classNames|\w+Class(Name|Names)?)$/
// An email or a share image is drawn without the app's stylesheet, where the new name lives; a native app has no stylesheet at all
const apart = /from\s*["'](?:@react-email\/|react-email|next\/og|@vercel\/og|satori|react-native|nativewind)|(?:^|\/)emails?\//

const lineAt = (text: string, at: number) => text.slice(0, at).split('\n').length
const isNode = (value: unknown): value is Node => !!value && typeof value === 'object' && typeof (value as Node).type === 'string'
const names = new Set(['StringLiteral', 'NullLiteral', 'BooleanLiteral', 'NumericLiteral'])
/** The class strings an expression can give, and nothing else in it: not what it compares, calls or looks up */
function classesIn(node: unknown, out: Group, at: { start?: boolean; end?: boolean; sides?: string[] } = {}) {
  if (!isNode(node)) return
  const sides = at.sides ?? [], side = (name: string | number) => [...sides, node.start + ':' + name]
  const each = (list: unknown) => { for (const item of list as unknown[]) classesIn(item, out, { sides }) }
  switch (node.type) {
    case 'StringLiteral': out.spans.push({ start: node.start + 1, end: node.end - 1, openStart: at.start, openEnd: at.end, sides }); return
    case 'TemplateLiteral': {
      const parts = node.quasis as Node[]
      parts.forEach((part, i) => out.spans.push({ start: part.start, end: part.end, openStart: i > 0 || at.start, openEnd: i < parts.length - 1 || at.end, sides }))
      each(node.expressions); return
    }
    case 'JSXExpressionContainer': case 'TSAsExpression': case 'TSSatisfiesExpression': case 'TSNonNullExpression': case 'ParenthesizedExpression': classesIn(node.expression, out, at); return
    case 'ConditionalExpression': classesIn(node.consequent, out, { ...at, sides: side('a') }); classesIn(node.alternate, out, { ...at, sides: side('b') }); return
    case 'LogicalExpression': if (node.operator !== '&&') classesIn(node.left, out, at); classesIn(node.right, out, at); return
    case 'BinaryExpression': if (node.operator === '+') { classesIn(node.left, out, { ...at, end: true }); classesIn(node.right, out, { ...at, start: true }) } return
    case 'ArrayExpression': each(node.elements); return
    case 'ObjectExpression': for (const item of node.properties as Node[]) {
      if (item.type !== 'ObjectProperty') { out.open = true; continue }
      if (item.computed) out.open = true; else classesIn(item.key, out, { sides })
      // cva's variants: { size: { a, b } }: one of a and b shows
      const key = isNode(item.key) ? item.key.name : undefined, value = item.value
      if (key === 'variants' && isNode(value) && value.type === 'ObjectExpression') for (const variant of value.properties as Node[]) {
        const options = variant.value
        if (isNode(options) && options.type === 'ObjectExpression') for (const option of options.properties as Node[]) classesIn(option.value, out, { sides: [...sides, options.start + ':' + option.start] })
        else classesIn(options, out, { sides })
      } else classesIn(value, out, { sides })
    } return
    case 'CallExpression': if (helpers.has(String((node.callee as Node).name))) { each(node.arguments); return } out.open = true; return
    // className={({ isActive }) => ...}: a link that styles itself by its state gives what the function gives
    case 'ArrowFunctionExpression': case 'FunctionExpression': {
      const body = node.body as Node, given = body.type !== 'BlockStatement' ? body : (body.body as Node[]).length === 1 && (body.body as Node[])[0].type === 'ReturnStatement' ? (body.body as Node[])[0].argument : undefined
      if (given) classesIn(given, out, at); else out.open = true
      return
    }
    default: if (!names.has(node.type)) out.open = true
  }
}
const blank = (m: string) => m.replace(/[^\n]/g, ' ')
export function groupsOf({ path, text }: Source, app: App): Group[] {
  const out: Group[] = []
  if (apart.test(text) || apart.test(path)) return out
  if (/\.(tsx|jsx)$/.test(path)) {
    let tree: unknown
    try { tree = parse(text, { sourceType: 'module', plugins: path.endsWith('.tsx') ? ['jsx', 'typescript', 'decorators-legacy'] : ['jsx', 'flow'] }).program } catch { return out }
    const walk = (node: unknown) => {
      if (Array.isArray(node)) { node.forEach(walk); return }
      if (!isNode(node)) return
      if (node.type === 'JSXOpeningElement') {
        const name = isNode(node.name) && node.name.type === 'JSXIdentifier' ? String(node.name.name) : 'Other.Name'
        for (const item of node.attributes as Node[]) {
          if (item.type !== 'JSXAttribute' || !classAttribute.test(String((item.name as Node).name))) { walk(item); continue }
          // cn(…) as the whole value: tailwind-merge keeps the last color given, whatever its name
          const value = isNode(item.value) && item.value.type === 'JSXExpressionContainer' ? item.value.expression as Node : item.value as Node
          const merged = isNode(value) && value.type === 'CallExpression' && app.merges.has(String((value.callee as Node).name))
          const group: Group = { spans: [], open: false }
          classesIn(value, group)
          // A component adds classes of its own, unless it comes from a package or merges the ones it is given
          group.mixes = group.open || !/^[a-z]/.test(name)
          group.open = /^[a-z]/.test(name) ? group.open && !merged : !app.takes(name) && !(merged && !app.has(name))
          if (merged || (!/^[a-z]/.test(name) && app.takes(name) && group.spans.length < 2)) for (const span of group.spans) out.push({ spans: [span], open: group.open, mixes: group.mixes || group.spans.length > 1 })
          else out.push(group)
        }
        return
      }
      if (node.type === 'CallExpression' && helpers.has(String((node.callee as Node).name))) {
        const group: Group = { spans: [], open: true, mixes: true }
        classesIn(node, group)
        // Where its classes go isn't known here; with tailwind-merge they are merged there, as shadcn's cn(buttonVariants()) does
        if (app.merges.size) group.open = false
        out.push(group); return
      }
      for (const key in node) if (key !== 'loc') walk(node[key])
    }
    walk(tree)
    return out
  }
  if (/\.(html|vue|svelte|astro)$/.test(path)) {
    // A plain class="…" of the page itself; scripts, styles, comments and code samples are blanked first
    const page = text.replace(/<!--[\s\S]*?-->|<(script|style|pre|code)\b[\s\S]*?<\/\1\s*>|^---\n[\s\S]*?\n---/g, blank)
    for (const tag of page.matchAll(/<([\w.-]+)((?:"[^"]*"|'[^']*'|\{[^{}]*\}|[^<>"'{}])*)>/g)) for (const m of tag[2].matchAll(/\sclass="([^"{}]*)"/g)) {
      const start = tag.index! + 1 + tag[1].length + m.index! + m[0].length - 1 - m[1].length
      out.push({ spans: [{ start, end: start + m[1].length, sides: [] }], open: /[A-Z.-]/.test(tag[1]) || /class:|:class|v-bind|\{\s*\.\.\./.test(tag[2]) })
    }
  }
  return out
}

/** A class as Tailwind orders it: what it shares with the colors it can stand against, and the name that decides */
const word = new RegExp('^((?:.*:)?!?' + utility + ')-(.+?)(!?)$')
const classOf = (text: string) => { const m = word.exec(text); return m && !notColor(m[2]) ? { group: m[1] + m[3], name: m[2] } : undefined }
/** Tailwind 4's own order for two names: letter by letter, numbers as numbers */
export function order(a: string, z: string) {
  for (let i = 0; i < Math.min(a.length, z.length); i++) {
    if (/\d/.test(a[i]) && /\d/.test(z[i])) { const x = /^\d+/.exec(a.slice(i))![0], y = /^\d+/.exec(z.slice(i))![0]; if (Number(x) !== Number(y)) return Math.sign(Number(x) - Number(y)); if (x !== y) return x < y ? -1 : 1; i += x.length - 1; continue }
    if (a[i] !== z[i]) return a.charCodeAt(i) < z.charCodeAt(i) ? -1 : 1
  }
  return Math.sign(a.length - z.length)
}
/** Tailwind 3's: the plain order of their characters, so gray-100 comes before gray-50 (23 Dec, built with 3.3.6 and 3.4.17) */
export const order3 = (a: string, z: string) => a < z ? -1 : a > z ? 1 : 0
export type App = { /** cn and twMerge, when they are tailwind-merge */ merges: Set<string>; has: (component: string) => boolean; /** A component from a package, or one whose file merges the classes it is given */ takes: (component: string) => boolean; /** Every color class the app writes, by group */ all: Map<string, Set<string>> }
export function appOf(sources: Source[]): App {
  const code = sources.filter(f => /\.(tsx|jsx|ts|js|mjs|vue|svelte|astro)$/.test(f.path)), merges = new Set<string>()
  if (code.some(f => /from\s*["']tailwind-merge["']/.test(f.text))) {
    merges.add('twMerge')
    if (code.some(f => /tailwind-merge/.test(f.text) && /\bcn\b[^;]{0,300}?twMerge\(/.test(f.text))) merges.add('cn')
  }
  // Every name a file declares, read once: looked for one component at a time, each asked for every file again (26 Dec)
  let declared: Map<string, Source[]> | undefined
  const homes = (name: string): Source[] => {
    if (!declared) { declared = new Map(); for (const f of code) for (const at of new Set([...f.text.matchAll(/\b(?:function|const|let|var|class)\s+(?=(\w+))/g)].map(m => m[1]))) { const list = declared.get(at); if (list) list.push(f); else declared.set(at, [f]) } }
    return declared.get(name) ?? []
  }
  const takes = new Map<string, boolean>()
  const all = new Map<string, Set<string>>()
  for (const f of sources) for (const text of f.text.split(/[\s"'`<>{},;]+/)) { const c = classOf(text); if (c) all.set(c.group, (all.get(c.group) ?? new Set()).add(c.name)) }
  return { merges, all, has: name => name === 'Other.Name' || homes(name).length > 0, takes: name => {
    if (!takes.has(name)) takes.set(name, name !== 'Other.Name' && homes(name).every(f => [...merges].some(m => new RegExp('\\b' + m + '\\([^;]*?\\bclassName\\b').test(f.text)) && !/className=\{\s*className\s*\}|\$\{\s*className\s*\}|className\s*\+|\+\s*className/.test(f.text)))
    return takes.get(name)!
  } }
}

const paintAttribute = /^(?:fill|stroke|color|stopColor|stop-color|floodColor|flood-color|lightingColor|lighting-color)$/
/** Points the colors typed in a page's own drawings (<circle stroke="#1fcb6b" />) at their names, as #hex in lowercase to var(--name).
 *  A drawing with three colors or more changes only when each of them has a name: one color of another brand's logo can be the app's */
export function drawingSwap(source: Source, names: Map<string, string>, skip?: (value: string, line: number) => boolean): { text: string; painted: Map<string, number> } {
  const painted = new Map<string, number>(), none = { text: source.text, painted }, lower = source.text.toLowerCase()
  if (!/\.(tsx|jsx)$/.test(source.path) || !lower.includes('<svg') || apart.test(source.text) || apart.test(source.path) || ![...names.keys()].some(value => lower.includes(value))) return none
  let tree: unknown
  try { tree = parse(source.text, { sourceType: 'module', plugins: source.path.endsWith('.tsx') ? ['jsx', 'typescript', 'decorators-legacy'] : ['jsx', 'flow'] }).program } catch { return none }
  const edits: { start: number; end: number; text: string }[] = []
  type Typed = { value: string; start: number; end: number }
  const walk = (node: unknown, drawing?: Typed[]) => {
    if (Array.isArray(node)) { for (const item of node) walk(item, drawing); return }
    if (!isNode(node)) return
    let own = drawing
    if (node.type === 'JSXElement') {
      const tag = (node.openingElement as Node).name as Node, name = tag.type === 'JSXIdentifier' ? String(tag.name) : ''
      if (name === 'svg' && !drawing) own = []
      if (own && /^[a-z]/.test(name)) for (const item of (node.openingElement as Node).attributes as Node[]) {
        if (item.type !== 'JSXAttribute' || !paintAttribute.test(String((item.name as Node).name)) || !isNode(item.value)) continue
        const value = item.value.type === 'JSXExpressionContainer' ? item.value.expression as Node : item.value
        const hex = value.type === 'StringLiteral' ? /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(String(value.value))?.[0].toLowerCase() : undefined
        if (hex) own.push({ value: hex, start: value.start + 1, end: value.end - 1 })
      }
    }
    for (const key in node) if (key !== 'loc') walk(node[key], own)
    if (own && !drawing) {
      const all = new Set(own.map(c => c.value))
      if (all.size < 3 || [...all].every(value => names.has(value))) for (const c of own) if (names.has(c.value) && !skip?.(c.value, lineAt(source.text, c.start))) {
        edits.push({ ...c, text: 'var(' + names.get(c.value) + ')' })
        painted.set(c.value, (painted.get(c.value) ?? 0) + 1)
      }
    }
  }
  walk(tree)
  let text = source.text
  for (const e of edits.sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.text + text.slice(e.end)
  return { text, painted }
}

/** Points each color class at its name, where that is safe in this app. A color is as the class writes it: orange-500, or
 *  [#9bdf26] in lowercase */
export function classSwapper(sources: Source[], sorts = order): Swap {
  const app = appOf(sources), read = new Map<string, Group[]>()
  return Object.assign((source: Source, names: Map<string, string>, skip?: (value: string, line: number) => boolean) => {
    const swapped: ReturnType<Swap>['swapped'] = new Map()
    const lower = source.text.toLowerCase()
    if (![...names.keys()].some(value => lower.includes(value))) return { text: source.text, swapped }
    let groups = read.get(source.path)
    if (!groups) read.set(source.path, groups = groupsOf(source, app))
    const renamed = (name: string) => { const m = /^(.+?)(\/(?:\d+(?:\.\d+)?|\[[^\]\s]+\]))?$/.exec(name)!, to = names.get(m[1].toLowerCase()); return to === undefined ? undefined : { value: m[1].toLowerCase(), name: to + (m[2] ?? '') } }
    const edits: { start: number; end: number; text: string }[] = []
    for (const group of groups) {
      const words = group.spans.flatMap(span => [...source.text.slice(span.start, span.end).matchAll(/\S+/g)].flatMap(m => {
        const c = classOf(m[0]), end = m.index + m[0].length
        // Half a class: the rest of it is worked out when the page runs
        const half = (span.openStart && m.index === 0) || (span.openEnd && end === span.end - span.start)
        return c ? [{ ...c, start: span.start + m.index, end: span.start + end, sides: span.sides, to: half || skip?.(c.name.replace(/\/[^/\]]+$/, '').toLowerCase(), lineAt(source.text, span.start + m.index)) ? undefined : renamed(c.name) }] : []
      }))
      const together = (a: string[], b: string[]) => !a.some(x => b.some(y => x !== y && x.split(':')[0] === y.split(':')[0]))
      // The color that shows is the same before and after: each pair that can meet keeps its order
      const keeps = (w: typeof words[number], other: string, now?: string) => {
        const was = sorts(w.name, other)
        return was === 0 || (was === sorts(w.to!.name, other) && (now === undefined || was === sorts(w.to!.name, now)))
      }
      const safe = (w: typeof words[number]) => words.every(o => o === w || o.group !== w.group || !together(w.sides, o.sides) || keeps(w, o.name, o.to?.name))
        && (!group.open || [...app.all.get(w.group) ?? []].every(name => keeps(w, name, renamed(name)?.name)))
      const stays = new Set(words.filter(w => w.to && !safe(w)).map(w => w.group))
      for (const w of words) if (w.to && !stays.has(w.group)) {
        const text = source.text.slice(w.start, w.end), important = text.endsWith('!') ? 1 : 0
        edits.push({ start: w.end - important - w.name.length, end: w.end - important, text: w.to.name })
        const m = /^((?:.*:)?)!?(.+?)!?$/.exec(w.group)!, kind = kindOf(m[2], m[1].split(':')), seen = swapped.get(w.to.value) ?? { classes: 0, kinds: {} }
        // bg-white dark:bg-[#1E2635]: each shows in one mode only
        const plain = (group: string) => group.replace(/(^|:)dark:/, '$1'), inDark = plain(w.group) !== w.group
        if (inDark) seen.dark = (seen.dark ?? 0) + 1
        else if (words.some(o => o.group !== w.group && plain(o.group) === w.group && together(w.sides, o.sides))) seen.light = (seen.light ?? 0) + 1
        seen.classes++; seen.kinds[kind] = (seen.kinds[kind] ?? 0) + 1
        swapped.set(w.to.value, seen)
      }
    }
    let text = source.text
    for (const e of edits.sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.text + text.slice(e.end)
    return { text, swapped }
  }, { draw: drawingSwap })
}
