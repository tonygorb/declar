// Tailwind 3 keeps an app's colors outside its stylesheets: the ones it adds are typed in tailwind.config, and the rest are
// Tailwind's own (bg-blue-600), written down nowhere in the repo. Of 57 public Bolt and Lovable apps, 39 had no others (22 Dec).
// Here they become tokens named as Tailwind 4 names them (color.blue-600), and a new value goes back as one line in the config.
// The config is read as code and never run. A name whose value it works out or brings in from elsewhere is left out, so no
// color is shown that the app doesn't have.
import { parse } from '@babel/parser'
import { colorLike } from '../shared/css-writeback.ts'
import type { DtcgColor } from '../shared/color.ts'
import { readColor } from '../shared/css-tokens.ts'
import { classEnd, cssName, themePath, type Change, type Token } from '../shared/system.ts'
import { sameColor, type ConfigHome } from '../shared/color-roles.ts'
import { tailwind3Colors } from '../shared/tailwind3-colors.ts'

type Node = { type: string; start: number; end: number; [key: string]: unknown }
/** One color the app has: its class name (blue-600), its place in the theme (colors.blue.600) and its value as written */
export type ConfigColor = { name: string; path: string[]; value: string; /** Where the config writes it; without it, the color is Tailwind's own */ at?: { start: number; end: number; /** Written as code there (colors.blue[500]), so a new value brings its own quotes */ code?: true } }
type Read = {
  written: ConfigColor[]
  /** Names the config gives another way, each with its group (a variable, a calculation, a group brought in): no value here, and not Tailwind's either */ other: Map<string, string>
  /** Tailwind's own groups under the name the config gives them: gray → zinc, from `gray: colors.zinc` */ groups: Map<string, string>
  /** Tailwind's own colors still stand under these */ stock: boolean
  /** Colors can come from code this file only names (a preset, a plugin, a spread, a prefix), so a missing name proves nothing */ unknown: false | 'file' | 'plugin'
  /** Names the config works out or brings in, which nothing else Declar reads holds either, each with its group */ left: Map<string, string>
  /** What the config writes for a name when it is a string and no color: hsl(var(--primary)) */ strings: Map<string, string>
}

const dig = (node: unknown): Node | undefined => {
  let at = node as Node | undefined
  while (at && ['TSAsExpression', 'TSSatisfiesExpression', 'ParenthesizedExpression', 'TSNonNullExpression'].includes(at.type)) at = at.expression as Node
  return at
}
const keyOf = (property: Node) => {
  const key = property.key as Node
  if (property.computed) return undefined
  return key.type === 'Identifier' ? key.name as string : key.type === 'StringLiteral' || key.type === 'NumericLiteral' ? String(key.value) : undefined
}
const properties = (object: Node) => object.properties as Node[]
const prop = (object: Node | undefined, name: string) => object?.type === 'ObjectExpression' ? properties(object).findLast(item => item.type === 'ObjectProperty' && keyOf(item) === name) : undefined
/** Every name written in a piece of code */
const wordsIn = (node: unknown): string[] => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(wordsIn)
  : [...((node as Node).type === 'Identifier' ? [(node as Node).name as string] : []), ...((node as Node).type === 'ThisExpression' ? ['this'] : []), ...Object.entries(node).filter(([key]) => !/^(loc|leadingComments|trailingComments|innerComments|extra)$/.test(key)).flatMap(([, value]) => wordsIn(value))]
/** colors: () => ({ … }) is the object it returns, as long as nothing in it comes from what Tailwind hands the function (Horizon UI, 23 Dec) */
const returned = (node: Node | undefined): Node | undefined => {
  if (node?.type !== 'ArrowFunctionExpression' && node?.type !== 'FunctionExpression' || node.async || node.generator) return node
  const body = dig(node.body), steps = body?.type === 'BlockStatement' ? body.body as Node[] : undefined
  const object = steps ? steps.length === 1 && steps[0].type === 'ReturnStatement' ? dig(steps[0].argument) : undefined : body
  if (object?.type !== 'ObjectExpression') return node
  const given = new Set([...wordsIn(node.params), 'this', 'arguments'])
  return wordsIn(object).some(name => given.has(name)) ? node : object
}
const objectAt = (object: Node | undefined, name: string) => { const inner = dig(prop(object, name)?.value), value = name === 'colors' ? returned(inner) : inner; return value?.type === 'ObjectExpression' ? value : undefined }

/** The config object: the outermost one with a theme or a content list, whatever wraps it (module.exports, defineConfig, withUt) */
function configObject(text: string): { root: Node; body: Node[] } | undefined {
  let body: Node[]
  try { body = (parse(text, { sourceType: 'unambiguous', plugins: ['typescript'], errorRecovery: false }) as unknown as { program: { body: Node[] } }).program.body } catch { return undefined }
  const find = (node: unknown): Node | undefined => {
    if (Array.isArray(node)) { for (const item of node) { const found = find(item); if (found) return found } return undefined }
    if (!node || typeof node !== 'object' || typeof (node as Node).type !== 'string') return undefined
    const at = node as Node
    if (at.type === 'ObjectExpression' && (prop(at, 'theme') || prop(at, 'content'))) return at
    for (const [key, value] of Object.entries(at)) if (key !== 'loc' && key !== 'leadingComments' && key !== 'trailingComments' && value && typeof value === 'object') { const found = find(value); if (found) return found }
    return undefined
  }
  const root = find(body)
  return root && { root, body }
}
/** What the config calls Tailwind's own colors: `const colors = require('tailwindcss/colors')` or an import of it */
function stockNames(body: Node[]) {
  const names = new Set<string>()
  for (const item of body) {
    if (item.type === 'ImportDeclaration' && /^tailwindcss\/colors(\.js)?$/.test(String((item.source as Node).value))) for (const part of item.specifiers as Node[]) if (part.type !== 'ImportSpecifier') names.add((part.local as Node).name as string)
    if (item.type === 'VariableDeclaration') for (const part of item.declarations as Node[]) {
      const call = dig(part.init), id = part.id as Node
      if (id.type === 'Identifier' && call?.type === 'CallExpression' && (call.callee as Node).name === 'require' && /^tailwindcss\/colors(\.js)?$/.test(String(((call.arguments as Node[])[0] ?? {}).value))) names.add(id.name as string)
    }
  }
  return names
}

// Plugins that name no color of Tailwind's own. Any other can set a theme, and reading its code to find out would be a guess
const quietPlugins = /^(@tailwindcss\/(typography|forms|aspect-ratio|container-queries|line-clamp)|tailwindcss-animate|tailwind-scrollbar|tailwind-scrollbar-hide)$/
function quiet(root: Node, body: Node[]) {
  const list = prop(root, 'plugins')
  if (!list) return true
  const value = dig(list.value)
  if (value?.type !== 'ArrayExpression') return false
  const required = (node: Node | undefined) => node?.type === 'CallExpression' && (node.callee as Node).name === 'require' ? String(((node.arguments as Node[])[0] ?? {}).value) : undefined
  const from = new Map<string, string>()
  for (const item of body) {
    if (item.type === 'ImportDeclaration') for (const part of item.specifiers as Node[]) from.set((part.local as Node).name as string, String((item.source as Node).value))
    if (item.type === 'VariableDeclaration') for (const part of item.declarations as Node[]) { const name = required(dig(part.init)); if (name) from.set((part.id as Node).name as string, name) }
  }
  const source = (node: Node | undefined) => required(node) ?? (node?.type === 'Identifier' ? from.get(node.name as string) : undefined)
  return (value.elements as (Node | null)[]).every(element => {
    const node = dig(element ?? undefined)
    if (!node) return true
    if (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') return true
    if (quietPlugins.test(source(node) ?? '')) return true
    if (node.type !== 'CallExpression') return false
    const callee = dig(node.callee), name = source(callee) ?? ''
    // plugin(({ addUtilities }) => …) adds classes; its second argument would be a theme
    return quietPlugins.test(name) || /^tailwindcss\/plugin(\.js)?$/.test(name) && (node.arguments as Node[]).length === 1
  })
}

/** A class prefix (tw-). shadcn and Lovable write prefix: "", which is none */
const prefixed = (root: Node | undefined) => { const at = prop(root, 'prefix'), value = dig(at?.value); return !!at && !(value?.type === 'StringLiteral' && value.value === '') }

function readConfig(text: string): Read | undefined {
  const found = configObject(text)
  if (!found) return undefined
  const { root, body } = found, stock = stockNames(body)
  const out: Read = { written: [], other: new Map(), groups: new Map(), stock: true, unknown: false, left: new Map(), strings: new Map() }
  // A preset or a class prefix changes names from outside this file
  if (prop(root, 'presets') || prefixed(root) || properties(root).some(item => item.type !== 'ObjectProperty')) return { ...out, stock: false, unknown: 'file' }
  const drop = (name: string) => { out.written = out.written.filter(color => color.path[0] !== name); out.groups.delete(name); for (const names of [out.other, out.left]) for (const [other, group] of names) if (group === name) names.delete(other) }
  // colors.white, colors.blue[500]: one of Tailwind's own, by its place
  const stockValue = (node: Node | undefined): string | undefined => {
    const keys: string[] = []
    let at = node
    while (at?.type === 'MemberExpression') { const key = at.property as Node; keys.unshift(at.computed ? String(key.value) : key.name as string); at = dig(at.object) }
    if (at?.type !== 'Identifier' || !stock.has(at.name as string) || !keys.length || keys.length > 2) return undefined
    const group = Object.hasOwn(tailwind3Colors, keys[0]) ? tailwind3Colors[keys[0]] : undefined
    return typeof group === 'string' ? keys.length === 1 ? group : undefined : keys.length === 2 && group ? group[keys[1]] : undefined
  }
  const walk = (object: Node, path: string[]) => {
    for (const item of properties(object)) {
      const key = item.type === 'ObjectProperty' ? keyOf(item) : undefined
      if (key === undefined) {
        // `...colors` spreads Tailwind's own; anything else could hold any name
        const spread = item.type === 'SpreadElement' ? dig(item.argument) : undefined
        const group = spread?.type === 'MemberExpression' && !spread.computed && stock.has((spread.object as Node).name as string) ? (spread.property as Node).name as string : undefined
        // What is spread later wins over the names typed before it
        if (!path.length && spread?.type === 'Identifier' && stock.has(spread.name as string)) { for (const name of Object.keys(tailwind3Colors)) drop(name); out.stock = true }
        else if (path.length === 1 && group && typeof tailwind3Colors[group] === 'object') { drop(path[0]); out.groups.set(path[0], group) }
        else if (path.length) for (const names of [out.other, out.left]) names.set(path.join('-'), path[0])
        else { out.stock = false; out.unknown = 'file'; out.written = []; out.groups.clear() }
        continue
      }
      // A name with a dot in it has no place Declar can write down (colors.a.b)
      if (!/^[\w-]+$/.test(key)) { for (const names of [out.other, out.left]) names.set([...path, key].join('-'), path[0] ?? key); continue }
      const at = [...path, key], name = (key === 'DEFAULT' ? path : at).join('-'), value = dig(item.value)
      if (!path.length) drop(name)
      const literal = value?.type === 'StringLiteral' ? String(value.value) : value?.type === 'TemplateLiteral' && !(value.expressions as Node[]).length ? String(((value.quasis as Node[])[0].value as { cooked: string }).cooked) : undefined
      const own = stockValue(value), put = (color: ConfigColor) => { out.other.delete(name); out.left.delete(name); out.written = [...out.written.filter(other => other.name !== name), color] }
      if (value?.type === 'ObjectExpression') walk(value, at)
      else if (literal !== undefined && readColor(literal)) put({ name, path: at, value: literal, at: { start: value!.start + 1, end: value!.end - 1 } })
      else if (own && readColor(own)) put({ name, path: at, value: own, at: { start: value!.start, end: value!.end, code: true } })
      else if (!path.length && value?.type === 'MemberExpression' && !value.computed && stock.has((value.object as Node).name as string) && typeof tailwind3Colors[(value.property as Node).name as string] === 'object') out.groups.set(name, (value.property as Node).name as string)
      else {
        out.other.set(name, at[0])
        if (literal !== undefined) out.strings.set(name, literal); else out.strings.delete(name)
        // A string (hsl(var(--brand)), transparent) says what it is: a variable is read where the stylesheet sets it
        if (literal === undefined && !(value?.type === 'TemplateLiteral' && /var\(/.test(text.slice(value.start, value.end)))) out.left.set(name, at[0])
      }
    }
  }
  const theme = prop(root, 'theme')
  if (theme && dig(theme.value)?.type !== 'ObjectExpression') return { ...out, stock: false, unknown: 'file' }
  const own = objectAt(root, 'theme'), extend = objectAt(own, 'extend')
  if (own && properties(own).some(item => item.type !== 'ObjectProperty') || prop(own, 'extend') && !extend) { out.stock = false; out.unknown = 'file' }
  // theme.colors stands in for Tailwind's own; theme.extend.colors adds to what is there, one name at a time
  const colors = prop(own, 'colors'), added = prop(extend, 'colors')
  if (colors) { out.stock = false; const object = objectAt(own, 'colors'); if (object) walk(object, []); else out.unknown = 'file' }
  if (added) {
    const object = objectAt(extend, 'colors')
    if (!object) return { ...out, written: [], groups: new Map(), stock: false, unknown: 'file' }
    const before = new Map([...out.groups]), base = out.written
    walk(object, [])
    // Extending a group keeps its other steps: blue: { 600: … } leaves blue-500 as it was
    for (const item of properties(object)) {
      const key = item.type === 'ObjectProperty' ? keyOf(item) : undefined
      if (key === undefined || dig(item.value)?.type !== 'ObjectExpression') continue
      if (before.has(key) && !out.groups.has(key)) out.groups.set(key, before.get(key)!)
      for (const color of base) if (color.path[0] === key && !out.written.some(other => other.name === color.name)) out.written.push(color)
    }
  }
  if (extend && properties(extend).some(item => item.type !== 'ObjectProperty')) { out.stock = false; out.unknown = 'file' }
  if (!quiet(root, body)) { out.stock = false; out.unknown ||= 'plugin' }
  return out
}

const stops = /[\s"'`{}$(),;=<>]+/
const colorClass = /^(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|divide|placeholder|decoration|accent|caret|shadow)-([a-z]+(?:-\d{2,3})?)$/
/** Tailwind's own names (blue-600, white) the app's classes and @apply lines use */
export function usedNames(files: { path: string; text: string }[]) {
  const names = new Set<string>()
  for (const { path, text } of files) {
    const said = /\.(css|scss)$/.test(path) ? [...text.matchAll(/@apply\s+([^;}]+)/g)].map(m => m[1]).join(' ') : text
    for (const word of said.split(stops)) { const name = colorClass.exec(word.split(/:(?![^[]*\])/).pop()!.replace(/^!/, '').replace(/\/(\d+|\[[^\]]*\])$/, ''))?.[1]; if (name) names.add(name) }
    if (/\.(css|scss)$/.test(path)) for (const m of text.matchAll(/theme\(\s*['"]?colors\.([a-z]+)(?:\.(\d{2,3}))?/g)) names.add(m[1] + (m[2] ? '-' + m[2] : ''))
  }
  return names
}

/** The colors a Tailwind 3 app has beside its variables: every one its config types out, and each of Tailwind's own its code uses */
export function configColors(config: string, files: { path: string; text: string }[]): ConfigColor[] {
  const read = readConfig(config)
  if (!read) return []
  const out = [...read.written], have = new Set(out.map(color => color.name)), used = usedNames(files)
  const other = (name: string, group: string) => read.other.has(name) || read.other.has(group)
  // Tailwind's own order: slate to rose, 50 to 950
  for (const group of new Set([...Object.keys(tailwind3Colors), ...read.groups.keys()])) {
    const steps = tailwind3Colors[read.groups.get(group) ?? (read.stock ? group : '')]
    // A group the config replaces with one color of its own (blue: '#1d4ed8') has no steps left
    if (!steps || read.written.some(color => color.name === group && color.path.length === 1)) continue
    if (typeof steps === 'string') { if (used.has(group) && !have.has(group) && !other(group, group)) out.push({ name: group, path: [group], value: steps }); continue }
    for (const [step, value] of Object.entries(steps)) { const name = group + '-' + step; if (used.has(name) && !have.has(name) && !other(name, group)) out.push({ name, path: [group, step], value }) }
  }
  return out
}

/** What an import says of the colors in a config it didn't bring in, one line each, the name first */
export function configIssues(file: string, config: string, files: { path: string; text: string }[]): string[] {
  const read = readConfig(config)
  if (!read) return [file + ' is built by code Declar doesn’t run, so its colors were left out.']
  const shades = read.unknown === 'plugin' && !read.written.length ? [...usedNames(files)].filter(name => { const [group, step] = name.split('-'), steps = tailwind3Colors[group]; return typeof steps === 'string' ? !step : !!steps?.[step] }).length : 0
  return [...[...read.left.keys()].map(name => name + ' is worked out or brought in by ' + file + ', so Declar left it out.'),
    ...(read.unknown === 'file' ? [file + ' brings in settings from another file, so the colors there were left out.'] : []),
    ...(shades ? [file + ' loads a plugin that can change Tailwind’s own colors, so the ' + shades + ' your classes use were left out.'] : [])]
}
/** One color by its place in the theme, used in the code or not: 'unknown' when the config can hold it in a way Declar can't read,
 *  undefined when the app has no such color */
function colorAt(config: string, place: string): ConfigColor | 'unknown' | undefined {
  const read = readConfig(config), path = place.split('.').slice(1), name = path.filter((key, i) => key !== 'DEFAULT' || i < path.length - 1).join('-')
  if (!read) return 'unknown'
  const typed = read.written.find(color => color.name === name)
  if (typed) return typed
  if (read.other.has(name) || read.other.has(path[0])) return 'unknown'
  const steps = tailwind3Colors[read.groups.get(path[0]) ?? (read.stock ? path[0] : '')], value = typeof steps === 'string' ? path.length === 1 ? steps : undefined : steps?.[path[1]]
  return value ? { name, path, value } : read.unknown ? 'unknown' : undefined
}
export const configToken = (color: ConfigColor) => 'color.' + color.name
/** The colors as a tokens document, each with its place in the theme */
export const configDocument = (colors: ConfigColor[], file: string) => ({ color: { $type: 'color', ...Object.fromEntries(colors.map(color => [color.name, {
  $value: readColor(color.value), ...(color.at ? {} : { $description: 'Tailwind’s own ' + color.name + '.' }), $extensions: { 'org.declar.code': { theme: ['colors', ...color.path].join('.'), file } }
}])) } })
/** The same colors as the @theme block Tailwind 4 would hold them in: what Check and the code reader know how to read */
export const configTheme = (colors: ConfigColor[]) => colors.length ? '@theme {\n' + colors.map(color => '  --color-' + color.name + ': ' + color.value + ';').join('\n') + '\n}\n' : ''

const quoteOf = (text: string) => (text.match(/"/g)?.length ?? 0) > (text.match(/'/g)?.length ?? 0) ? '"' : "'"
const plain = /^[A-Za-z_$][\w$]*$|^[1-9]\d*$/
/** The config with new values for some of its colors. One it types out is edited where it stands; one of Tailwind's own gets a line
 *  under theme.extend.colors, where it leaves the rest of Tailwind's colors as they are. */
export function writeConfig(text: string, next: { color: ConfigColor; value: string }[], /** What theme.extend names them under: colors, fontSize */ kind = 'colors'): string | undefined {
  const found = configObject(text)
  if (!found) return undefined
  const { root } = found, q = quoteOf(text), eol = text.includes('\r\n') ? '\r\n' : '\n'
  const puts: { from: number; to: number; text: string }[] = next.flatMap(({ color, value }) => color.at ? [{ from: color.at.start, to: color.at.end, text: color.at.code ? q + value + q : value }] : [])
  const added = next.filter(({ color }) => !color.at)
  if (added.length) {
    const indentAt = (at: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1))![0]
    const step = /\n([ \t]+)\S/.exec(text)?.[1].slice(0, 8) || '  '
    const named = (key: string) => plain.test(key) ? key : q + key + q
    type Tree = Map<string, Tree | string>
    const lines = (tree: Tree, indent: string): string[] => [...tree].map(([key, value]) => typeof value === 'string' ? indent + named(key) + ': ' + q + value + q
      // One color per group reads best on one line: blue: { 600: '#7c3aed' }
      : [...value.values()].every(item => typeof item === 'string') ? indent + named(key) + ': { ' + [...value].map(([k, v]) => named(k) + ': ' + q + v + q).join(', ') + ' }'
        : indent + named(key) + ': {' + eol + lines(value, indent + step).join(',' + eol) + eol + indent + '}')
    const into = (object: Node, tree: Tree) => {
      const items = properties(object), last = items.at(-1), fresh: Tree = new Map()
      for (const [key, value] of tree) {
        const has = prop(object, key), inner = key === 'colors' ? returned(dig(has?.value)) : dig(has?.value)
        if (typeof value !== 'string' && inner?.type === 'ObjectExpression') into(inner, value)
        // gray: colors.zinc keeps zinc's other steps under the one that changes
        else if (typeof value !== 'string' && inner?.type === 'MemberExpression' && [...value.values()].every(item => typeof item === 'string')) puts.push({ from: inner.start, to: inner.end, text: '{ ...' + text.slice(inner.start, inner.end) + ', ' + lines(value, '').join(', ') + ' }' })
        else if (has) stuck = true
        else fresh.set(key, value)
      }
      if (!fresh.size) return
      const oneLine = !text.slice(object.start, object.end).includes('\n')
      // A comment in an empty object stays
      if (!last) { const base = indentAt(object.start), note = text.slice(object.start + 1, object.end - 1).trimEnd(); puts.push({ from: object.start + 1 + note.length, to: object.end - 1, text: eol + lines(fresh, base + step).join(',' + eol) + eol + base }); return }
      const tail = /^\s*,/.exec(text.slice(last.end, object.end))
      if (oneLine) puts.push({ from: last.end, to: last.end, text: ', ' + lines(fresh, '').map(line => line.trim()).join(', ') })
      else {
        // A comment at the end of the last line stays with that line
        const end = last.end + (tail?.[0].length ?? 0), note = /^[ \t]*(?:\/\/[^\r\n]*|\/\*[^\r\n]*?\*\/[ \t]*)(?=\r?\n)/.exec(text.slice(end))?.[0].length ?? 0
        if (note && !tail) puts.push({ from: end, to: end, text: ',' })
        puts.push({ from: end + note, to: end + note, text: (tail || note ? '' : ',') + eol + lines(fresh, indentAt(last.start)).join(',' + eol) + (tail ? ',' : '') })
      }
    }
    let stuck = false
    const colors: Tree = new Map()
    for (const { color, value } of added) {
      let at = colors
      for (const key of color.path.slice(0, -1)) { if (!at.has(key)) at.set(key, new Map()); at = at.get(key) as Tree }
      at.set(color.path.at(-1)!, value)
    }
    into(root, new Map([['theme', new Map([['extend', new Map([[kind, colors]])]])]]))
    if (stuck) return undefined
  }
  return puts.sort((a, b) => b.from - a.from).reduce((out, put) => out.slice(0, put.from) + put.text + out.slice(put.to), text)
}

type LineEdit = { line: number; before: string; after: string }
const linesOf = (text: string) => text.split(/\r?\n/)
/** A file with its line edits made, or undefined when a line no longer reads as they say */
export function withEdits(text: string, edits: LineEdit[]) {
  const lines = linesOf(text)
  for (const edit of [...edits].sort((a, b) => b.line - a.line)) {
    const was = edit.before.split('\n').length
    if (lines.slice(edit.line - 1, edit.line - 1 + was).join('\n') !== edit.before) return undefined
    lines.splice(edit.line - 1, was, ...edit.after.split('\n'))
  }
  return lines.join(text.includes('\r\n') ? '\r\n' : '\n')
}
/** One changed file as line edits: what each run of lines read before, and reads now */
export function lineEdits(was: string, now: string): LineEdit[] {
  const a = linesOf(was), b = linesOf(now), edits: LineEdit[] = []
  // Each line stands where it was or has lines added after it, so both texts are walked once
  for (let i = 0, j = 0; i < a.length; i++) {
    let end = j
    if (i === a.length - 1) end = b.length - 1
    else { while (end < b.length && b.slice(end + 1, end + 1 + Math.min(3, a.length - i - 1)).join('\n') !== a.slice(i + 1, i + 1 + Math.min(3, a.length - i - 1)).join('\n')) end++; if (end >= b.length) end = j }
    const after = b.slice(j, end + 1).join('\n')
    if (after !== a[i]) edits.push({ line: i + 1, before: a[i], after })
    j = end + 1
  }
  if (withEdits(was, edits) === now) return edits
  // Two changes too close to tell apart: everything between the first and the last line that differs, as one edit
  let top = 0, tail = 0
  while (top < Math.min(a.length, b.length) - 1 && a[top] === b[top]) top++
  while (tail < Math.min(a.length, b.length) - top - 1 && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  return [{ line: top + 1, before: a.slice(top, a.length - tail).join('\n'), after: b.slice(top, b.length - tail).join('\n') }]
}

export type ConfigWrite = { edits: LineEdit[]; rows: { line: number; variable: string; token: string; mode: string; now: string; after: string }[] }
const list = (items: string[]) => items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items.at(-1)
/** What a change does to the config: every line edit it holds, those `own` already makes included, so that each color it changes
 *  has its new value there, in the config's own notation. Undefined when nothing in the config changes. Throws when the app would go on showing another color than the
 *  system says. */
export function configBack(file: { path: string; text: string }, changes: Change[], before: (Change['value'])[], modes: string[], resolve: (key: string, mode?: string) => unknown, own: LineEdit[] = []): ConfigWrite | undefined {
  const wanted = changes.flatMap((change, i) => {
    if (change.kind !== 'token' || !change.value) return []
    const was = before[i] as Token | null, place = themePath(was)
    if (!was || !place || JSON.stringify([was.value, was.modes ?? {}]) === JSON.stringify([(change.value as Token).value, (change.value as Token).modes ?? {}])) return []
    return [{ id: change.id, place }]
  })
  if (!wanted.length) return undefined
  const text = withEdits(file.text, own)
  // Another edit of this change no longer fits the file: applying it says so
  if (text === undefined) return undefined
  const stuck: string[] = [], next: { id: string; color: ConfigColor; value: string }[] = []
  for (const { id, place } of wanted) {
    const value = resolve(id, modes[0]) as DtcgColor | undefined
    const color = colorAt(text, place)
    // The app has no such color any more, so none of its classes shows one
    if (!color) continue
    if (color === 'unknown' || !value || typeof value !== 'object' || !('colorSpace' in value)) { stuck.push(id); continue }
    const other = modes.slice(1).find(mode => !sameColor(resolve(id, mode), value))
    if (other) throw new Error(id + ' has one value in ' + file.path + ', so ' + list(modes) + ' show the same color. Give them the same value. Nothing was changed.')
    if (sameColor(readColor(color.value), value)) continue
    // A word (white, transparent) has no form of its own to keep, and a hex of digits alone doesn't say which case it is
    const written = colorLike(/^([a-z]+|#\d+)$/i.test(color.value) ? styleOf(text) : color.value, value)
    if (written === undefined) throw new Error('Declar can’t write the new ' + id + ' the way ' + file.path + ' writes it (' + color.value + '). Nothing was changed.')
    next.push({ id, color, value: written })
  }
  const now = next.length && !stuck.length ? writeConfig(text, next) : text
  if (stuck.length || now === undefined) throw new Error(file.path + ' works out ' + list(stuck.length ? stuck : next.map(item => item.id)) + ' or brings it in from somewhere else, and Declar never runs that file, so it can’t change the color there. Nothing was changed.')
  if (!next.length) return undefined
  // Read back before it is offered: every color it means to change has its new value, and no other color changed
  const after = new Map(next.map(item => [item.color.name, item.value])), had = readConfig(text)!, has = readConfig(now)
  const all = (read: Read) => new Map(read.written.map(color => [color.name, color.value]))
  if (!has || has.unknown !== had.unknown || has.stock !== had.stock || [...all(has)].some(([name, value]) => value !== (after.get(name) ?? all(had).get(name))) || [...all(had).keys(), ...after.keys()].some(name => !all(has).has(name)) || [...had.other.keys()].sort().join() !== [...has.other.keys()].sort().join() || [...had.groups].sort().join() !== [...has.groups].sort().join())
    throw new Error('Declar can’t change ' + list(next.map(item => item.id)) + ' in ' + file.path + ' without touching other colors there. Nothing was changed.')
  const edits = lineEdits(file.text, now)
  const lineOf = (color: ConfigColor, value: string) => color.at && !own.length ? file.text.slice(0, color.at.start).split('\n').length : edits.find(edit => edit.after.includes(value))?.line ?? edits[0].line
  return { edits, rows: next.map(({ id, color, value }) => ({ line: lineOf(color, value), variable: color.name, token: id, mode: modes[0] ?? 'Default', now: color.value, after: value })) }
}
const ownLists = ['backgroundColor', 'textColor', 'borderColor', 'ringColor', 'ringOffsetColor', 'outlineColor', 'divideColor', 'placeholderColor', 'gradientColorStops', 'textDecorationColor', 'accentColor', 'caretColor', 'boxShadowColor', 'fill', 'stroke']
/** Why no name can be added to the app's config, in words for the person, and what their own agent can be asked to do about it (approved
 *  23 Dec, each tried with a real agent). None is safe for a prefix */
export function configBlocked(configs: { path: string; text: string }[]): { why: string; request?: string } | undefined {
  const same = ' Keep the app looking the same: build it before and after, and check that the built CSS is the same. If you can’t keep it the same, put everything back and tell me why. Change nothing else.'
  // A request is pasted into an agent, so a file name in it is only ever a plain one: a repo could write instructions in a name
  const ordinary = configs.every(config => config.path.length <= 120 && /^[\w@.()[\]/-]+$/.test(config.path)), ask = (request: string) => ordinary ? { request: request + same } : {}
  if (!configs.length) return { why: 'This app uses Tailwind 3 but has no Tailwind config file, so there is nowhere to add the color names. Nothing was changed.',
    ...ask('This app uses Tailwind 3 but has no Tailwind config file. Find where its Tailwind settings are now, and move them as they are into tailwind.config.js next to package.json, as one plain object.') }
  if (configs.length > 1) return { why: 'This app has ' + configs.length + ' Tailwind config files, and Declar can’t tell which one to add the color names to. Nothing was changed.',
    ...ask('This app has ' + configs.length + ' Tailwind config files: ' + list(configs.map(config => config.path)) + '. Find out which one the app builds with. '
      + (configs.length === 2 ? 'If nothing uses the other one, delete it. If both are used' : 'If nothing uses the others, delete them. If more than one is used') + ', change nothing and tell me which part uses each.') }
  const { path, text } = configs[0], read = readConfig(text)
  // theme.textColor stands in for the colors text classes read, so text-brand would name nothing
  const theme = objectAt(configObject(text)?.root, 'theme'), own = ownLists.find(name => prop(theme, name))
  if (own && read?.unknown !== 'file') {
    const kind = own === 'gradientColorStops' ? 'gradient' : own.replace(/Color$/, '').replace(/[A-Z]/g, c => ' ' + c.toLowerCase())
    return { why: 'Declar can’t add color names to ' + path + ', because it has a separate list of ' + kind + ' colors (' + own + '), so some classes couldn’t use the new names. Nothing was changed.',
      ...ask('In ' + path + ', move ' + own + ' from theme to theme.extend, so ' + kind + ' classes can use the app’s other colors too.') }
  }
  if (read && prefixed(configObject(text)?.root)) return { why: 'Declar can’t safely add color names to ' + path + ', because it puts a prefix on every class. Nothing was changed.' }
  // colors: () => ({ … }) types them out in this file, inside a function
  const made = [prop(configObject(text)?.root, 'theme'), prop(theme, 'colors'), prop(theme, 'extend'), prop(objectAt(theme, 'extend'), 'colors')].some(item => /Function|^Call/.test(returned(dig(item?.value))?.type ?? ''))
  if (!read || made) return { why: 'Declar can’t add color names to ' + path + ', because code that Declar doesn’t run puts the file together. Nothing was changed.',
    ...ask('In ' + path + ', code works out some of the settings. Write those settings out as plain values in the same file, so the config is one plain object.') }
  if (read.unknown === 'file') return { why: 'Declar can’t safely add color names to ' + path + ', because it brings in settings from another file. Nothing was changed.',
    ...ask(path + ' brings in settings from another file. Write those settings out as plain values in ' + path + ', with no presets or spreads left.') }
}
/** An app's Tailwind 3 config as the place new color names go (D118, D124). `sheet`: the stylesheet its variables are in; `code`: the
 *  app's files; `tokenOf`: a token the system has, with its color */
export function configHome(file: { path: string; text: string }, sheet: string | undefined, code: { text: string }[], tokenOf: (id: string) => { token: Token; value: unknown } | undefined): ConfigHome {
  const had = readConfig(file.text)!
  const set = new Set([...(sheet ?? '').matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]))
  const wraps = (variable: string, value: string) => new RegExp('^(?:rgb|hsl)a?\\(\\s*var\\(\\s*' + variable + '\\s*\\)\\s*(/\\s*<alpha-value>\\s*)?\\)$').exec(value.trim())
  // bg-opacity-50 fades a typed color and one with <alpha-value>, and does nothing to rgb(var(--brand))
  const fades = code.some(f => /(?:bg|text|border|ring|divide|placeholder)-opacity-[\d[]/.test(f.text))
  return { ...file, variables: [...had.strings.values()].some(value => [...value.matchAll(/var\(\s*(--[\w-]+)/g)].some(m => set.has(m[1]))),
    // As any key: a font size or a background image called brand would answer to text-brand or bg-brand too
    has: name => new RegExp('(?<![\\w-])(["\']?)' + name + '\\1\\s*:').test(file.text) || [...had.written.map(color => color.name), ...had.other.keys()].includes(name),
    classOf: id => {
      const found = tokenOf(id), place = found && themePath(found.token)
      if (!found) return undefined
      if (place) { const color = colorAt(file.text, place); return color && color !== 'unknown' && sameColor(readColor(color.value), found.value) ? classEnd(found.token) : undefined }
      return [...had.strings].find(([, value]) => { const m = wraps(cssName(id), value); return m && (m[1] || !fades) })?.[0]
    },
    add: colors => {
      const now = writeConfig(file.text, colors.map(({ name, value }) => ({ color: { name, path: [name], value: '' }, value }))), has = now === undefined ? undefined : readConfig(now)
      // Read back before it is offered: the new names are there, and nothing else differs
      const seen = (read: Read, but: Set<string>) => JSON.stringify([read.unknown, read.stock, [...read.groups], read.written.filter(c => !but.has(c.name)).map(c => [c.name, c.value]), ...[read.other, read.left, read.strings].map(map => [...map].filter(([name]) => !but.has(name)))])
      const names = new Set(colors.map(c => c.name))
      if (now === undefined || !has || seen(has, names) !== seen(had, new Set()) || colors.some(({ name, value }) => (has.written.find(c => c.name === name)?.value ?? has.strings.get(name)) !== value))
        throw new Error('Declar can’t add ' + list([...names]) + ' to ' + file.path + ' without touching other colors there. Nothing was changed.')
      return lineEdits(file.text, now)
    } }
}
/** The form the config types its colors in, for one it doesn't have yet: a hex, in the case most of its own have */
const styleOf = (text: string) => { const typed = (text.match(/#[0-9a-f]{3,8}\b/gi) ?? []).filter(hex => /[a-f]/i.test(hex)), upper = typed.filter(hex => hex === hex.toUpperCase()).length; return upper > typed.length / 2 ? '#FFFFFF' : '#ffffff' }

/** The variable a text size reads. Tailwind 4 writes the dot of a name as an underscore there: text-1.5xl reads --text-1_5xl */
export const sizeVariable = (name: string) => cssName('text.' + name.replace('.', '_'))
export const addFontSizes = (file: { path: string; text: string }, names: string[]) => addSteps(file, 'fontSize', names.map(name => ({ name, variable: sizeVariable(name) })))
/** What the config's own keys hold, in words for the person */
const holds = { fontSize: 'text sizes', borderWidth: 'border widths', ringWidth: 'ring widths', ringOffsetWidth: 'ring widths', outlineWidth: 'outline widths', borderRadius: 'corners', boxShadow: 'shadows', spacing: 'spacing', lineHeight: 'line heights' }
export type StepKey = keyof typeof holds
/** An app's Tailwind 3 config with names added under one key of theme.extend, as line edits. Each reads its variable. Throws, in
 *  words for the person, where that can't be done without touching anything else */
export function addSteps(file: { path: string; text: string }, under: StepKey, steps: { name: string; variable: string }[]): LineEdit[] {
  const names = steps.map(s => s.name), place = '/theme/extend/' + under
  const cannot = (why: string) => new Error(file.path + why + ' Nothing was changed.')
  const root = configObject(file.text)?.root, theme = objectAt(root, 'theme'), extend = objectAt(theme, 'extend')
  // The app's own list stands in for Tailwind's sizes, so what stands between which isn't known here
  if (prop(theme, under)) throw cannot(' gives ' + holds[under] + ' a list of its own, so Declar can’t tell which names fit.')
  const own = prop(extend, under), sizes = objectAt(extend, under)
  if (own && (!sizes || properties(sizes).some(item => item.type !== 'ObjectProperty' || keyOf(item) === undefined))) throw cannot(' brings its ' + holds[under] + ' in from somewhere else, so Declar can’t add names there safely.')
  const now = writeConfig(file.text, steps.map(({ name, variable }) => ({ color: { name, path: [name], value: '' }, value: 'var(' + variable + ')' })), under)
  // Read back before it is offered: with the new names taken out again, it is the config it was
  const plain = (node: unknown, trail: string): unknown => {
    if (Array.isArray(node)) return node.map(item => plain(item, trail))
    if (!node || typeof node !== 'object') return node
    const at = node as Node, key = at.type === 'ObjectProperty' ? keyOf(at) : undefined, here = key === undefined ? trail : trail + '/' + key
    const out = Object.fromEntries(Object.entries(at).filter(([name]) => !['start', 'end', 'loc', 'extra', 'leadingComments', 'trailingComments', 'innerComments'].includes(name)).map(([name, value]) => [name, plain(value, here)]))
    if (at.type !== 'ObjectExpression') return out
    const gone = (item: Node) => trail === place ? names.includes(keyOf(item) ?? '')
      : (trail === '/theme/extend' && keyOf(item) === under && !own || trail === '/theme' && keyOf(item) === 'extend' && !prop(theme, 'extend') || trail === '' && keyOf(item) === 'theme' && !theme) && !left(dig(item.value), trail + '/' + keyOf(item))
    return { ...out, properties: properties(at).flatMap(item => gone(item) ? [] : [plain(item, trail)]) }
  }
  /** Whether an object the names brought along holds anything else */
  const left = (object: Node | undefined, trail: string): boolean => object?.type !== 'ObjectExpression' || properties(object).some(item => trail === place ? !names.includes(keyOf(item) ?? '') : left(dig(item.value), trail + '/' + keyOf(item)))
  const after = now === undefined ? undefined : configObject(now)?.root, added = objectAt(objectAt(objectAt(after, 'theme'), 'extend'), under)
  if (now === undefined || !root || !after || JSON.stringify(plain(after, '')) !== JSON.stringify(plain(root, '')) || steps.some(({ name, variable }) => (dig(prop(added, name)?.value) as { value?: unknown } | undefined)?.value !== 'var(' + variable + ')')) throw cannot(' is built in a way Declar can’t add names to safely.')
  return lineEdits(file.text, now)
}
/** The names the config adds under a key, with the value where it is typed as one */
export function configSizes(text: string, key: StepKey = 'fontSize'): { name: string; value: string }[] {
  const sizes = objectAt(objectAt(objectAt(configObject(text)?.root, 'theme'), 'extend'), key)
  return sizes ? properties(sizes).flatMap(item => { const name = item.type === 'ObjectProperty' ? keyOf(item) : undefined, value = dig(item.value); return name === undefined ? [] : [{ name, value: value?.type === 'StringLiteral' ? String(value.value) : '' }] }) : []
}
/** Every name the config gives under a key, whatever its value is */
export function configNames(text: string, key: StepKey | 'colors'): Set<string> {
  if (key === 'colors') { const read = readConfig(text); return new Set(read ? [...read.written.map(color => color.name), ...read.other.keys()] : []) }
  const theme = objectAt(configObject(text)?.root, 'theme')
  return new Set([objectAt(theme, key), objectAt(objectAt(theme, 'extend'), key)].flatMap(list => list ? properties(list).flatMap(item => { const name = item.type === 'ObjectProperty' ? keyOf(item) : undefined; return name && name !== 'DEFAULT' ? [name] : [] }) : []))
}
/** The config gives a key a list of its own, or adds to it in a way that can't be read: Tailwind's own names can't be counted on */
export function ownSteps(text: string, key: StepKey) {
  const theme = objectAt(configObject(text)?.root, 'theme'), extend = objectAt(theme, 'extend'), added = prop(extend, key), sizes = objectAt(extend, key)
  return !!prop(theme, key) || !!added && (!sizes || properties(sizes).some(item => item.type !== 'ObjectProperty' || keyOf(item) === undefined))
}
