// What a component's own page needs beside the running component: the choices its code lists, the code to copy that follows them, its
// source, and the files that use it. Everything here is read from the app's code and from the example its frame draws.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { parse } from '@babel/parser'
import type { Repo } from '../shared/workspace.ts'
import { exportName, type System } from '../shared/system.ts'
import { repoFiles } from './adopt.ts'
import { keptExamples, packagesOf, partNamed, textOf, writtenIn } from './examples.ts'
import { choicesOf, docOf } from './props.ts'

type Node = { type: string; start: number; end: number; [key: string]: any }
export type Value = string | number | boolean
/** One thing to change. `part` is the part it belongs to, for a component made of several */
export type Control = { prop: string; label: string; part?: string; kind: 'choice' | 'switch' | 'number' | 'text'; words?: string[]; usual?: Value; start?: Value }
/** The code to copy, in pieces: text as it is, a tag's chosen attributes, or the words it holds */
export type Piece = string | { attrs: string } | { words: true }
export type LiveDoc = {
  source: { file: string; text: string }; from?: string; usage: Piece[]; controls: Control[]
  /** The part that has looks or states of its own, "DropdownMenuItem", and what its code styles */ part?: { name: string; label: string; highlighted: boolean; disabled: boolean; /** How often the app writes each of its looks; none when one of them is worked out as it runs */ places?: Record<string, number> }
  /** The words its example holds: a person can type others */ words?: string
  uses: { file: string; count: number }[]; parts: number
}

const read = (text: string) => parse(text, { sourceType: 'module', errorRecovery: true, plugins: ['typescript', 'jsx', 'decorators-legacy'] }).program as unknown as Node
const walk = (node: Node, see: (node: Node) => boolean | void) => {
  if (see(node) === false) return
  for (const [key, value] of Object.entries(node)) if (key !== 'loc' && !key.endsWith('Comments')) for (const child of Array.isArray(value) ? value : [value]) if (child && typeof child === 'object' && typeof child.type === 'string') walk(child, see)
}
/** The names a file gives out, wherever they are written */
function exportsIn(tree: Node) {
  const out: string[] = []
  for (const node of tree.body as Node[]) {
    if (node.type === 'ExportNamedDeclaration') { for (const s of node.specifiers as Node[]) out.push(s.exported.name ?? s.exported.value); const d = node.declaration; if (d?.id) out.push(d.id.name); for (const v of d?.declarations ?? []) if (v.id?.name) out.push(v.id.name) }
    if (node.type === 'ExportDefaultDeclaration' && (node.declaration.id?.name ?? node.declaration.name)) out.push(node.declaration.id?.name ?? node.declaration.name)
  }
  return out
}
/** The spread a prop comes in through: {...props} on the component, {...props.parts?.DropdownMenuItem} on a part */
const spreadOf = (a: Node) => {
  if (a.type !== 'JSXSpreadAttribute') return undefined
  const arg = a.argument as Node
  if (arg.type === 'Identifier' && arg.name === 'props') return ''
  if (/^(Optional)?MemberExpression$/.test(arg.type) && !arg.computed && /^(Optional)?MemberExpression$/.test(arg.object.type) && arg.object.object.name === 'props' && arg.object.property.name === 'parts') return arg.property.name as string
  return undefined
}
const gapBefore = (code: string, at: number) => at - /\s*$/.exec(code.slice(0, at))![0].length
/** An example may reach a part's props through a helper of its own, part('MenuItem'): read as if each place said props.parts?.MenuItem.
 *  A helper used in any other way stays */
function withoutHelper(code: string) {
  const bare = (n?: Node | null): Node | undefined => !n ? undefined : /^TS(As|Satisfies|NonNull)Expression$/.test(n.type) ? bare(n.expression) : n.type === 'LogicalExpression' && bare(n.right)?.type === 'ObjectExpression' && !bare(n.right)!.properties.length ? bare(n.left) : n
  const member = (n: Node | undefined): n is Node => !!n && /^(Optional)?MemberExpression$/.test(n.type)
  const helps = (f?: Node | null) => {
    if (!f || !/Function/.test(f.type) || f.params.length !== 1 || f.params[0].type !== 'Identifier') return false
    const said = bare(f.body.type !== 'BlockStatement' ? f.body : f.body.body.length === 1 && f.body.body[0].type === 'ReturnStatement' ? f.body.body[0].argument : undefined), parts = member(said) && said.computed && said.property.name === f.params[0].name ? bare(said.object) : undefined
    return member(parts) && !parts.computed && bare(parts.object)?.name === 'props' && parts.property.name === 'parts'
  }
  const tree = read(code), helpers = new Map<string, Node>()
  walk(tree, n => { if (n.type === 'FunctionDeclaration' && n.id && helps(n)) helpers.set(n.id.name, n); if (n.type === 'VariableDeclaration' && n.declarations.length === 1 && n.declarations[0].id.type === 'Identifier' && helps(n.declarations[0].init)) helpers.set(n.declarations[0].id.name, n) })
  for (const [name, own] of helpers) {
    const edits = [{ start: gapBefore(code, own.start), end: own.end, text: '' }]; let other = false
    walk(tree, n => {
      if (n === own) return false
      if (n.type === 'CallExpression' && n.callee.name === name && n.arguments.length === 1 && n.arguments[0].type === 'StringLiteral' && /^\w+$/.test(n.arguments[0].value)) { edits.push({ start: n.start, end: n.end, text: 'props.parts?.' + n.arguments[0].value }); return false }
      if (n.type === 'Identifier' && n.name === name) other = true
    })
    if (other) continue
    for (const e of edits.sort((a, b) => b.start - a.start)) code = code.slice(0, e.start) + e.text + code.slice(e.end)
    return withoutHelper(code)
  }
  // One that gives a part's props only sometimes, to the last row of a list: they're nothing the code to copy can show, so those places go with it
  const makers: [string, Node][] = []
  walk(tree, n => {
    const id = n.type === 'FunctionDeclaration' ? n.id : n.type === 'VariableDeclaration' && n.declarations.length === 1 ? n.declarations[0].id : undefined, made = n.type === 'FunctionDeclaration' ? n : n.declarations?.[0].init
    if (id?.type === 'Identifier' && made && /Function/.test(made.type) && missingIn(made).has('props')) makers.push([id.name, n])
  })
  for (const [name, own] of makers) {
    const places: Node[] = []; let other = false
    walk(tree, n => {
      if (n === own) return false
      if (n.type === 'JSXSpreadAttribute' && n.argument.type === 'CallExpression' && n.argument.callee.name === name) { places.push(n); return false }
      if ((n.type === 'Identifier' || n.type === 'JSXIdentifier') && n.name === name) other = true
    })
    if (other || !places.length) continue
    for (const e of [own, ...places].sort((a, b) => b.start - a.start)) code = code.slice(0, gapBefore(code, e.start)) + code.slice(e.end)
    return withoutHelper(code)
  }
  return code
}
/** The names a piece of code uses and doesn't make or bring in itself */
function missingIn(tree: Node) {
  const named = (n: Node, out: Set<string>) => walk(n, m => {
    if (m.type === 'Identifier') out.add(m.name)
    if (m.type === 'ObjectProperty') { named(m.value, out); return false }
    if (m.type === 'AssignmentPattern') { named(m.left, out); return false }
    if (m.type === 'TSTypeAnnotation') return false
  })
  const free = (node: Node): Set<string> => {
    const used = new Set<string>(), made = new Set<string>()
    if (/Function/.test(node.type)) { for (const p of node.params as Node[]) named(p, made); if (node.type === 'FunctionExpression' && node.id) made.add(node.id.name) }
    const see = (n: Node): boolean | void => {
      if (n !== node && (/Function(Declaration|Expression)$/.test(n.type) || n.type === 'ObjectMethod' || n.type === 'ClassMethod')) { if (n.type === 'FunctionDeclaration' && n.id) made.add(n.id.name); for (const name of free(n)) used.add(name); return false }
      if (n.type === 'ImportDeclaration') { for (const s of n.specifiers as Node[]) made.add(s.local.name); return false }
      if (/^(Class|TSTypeAlias|TSInterface|TSEnum)(Declaration|Expression)$/.test(n.type) && n.id) made.add(n.id.name)
      if (n.type === 'TSTypeParameter') made.add(typeof n.name === 'string' ? n.name : n.name.name)
      if (n.type === 'VariableDeclarator') named(n.id, made)
      if (n.type === 'CatchClause' && n.param) named(n.param, made)
      if (/MemberExpression$/.test(n.type) && !n.computed) { walk(n.object, see); return false }
      if (/^(ObjectProperty|ClassProperty|TSPropertySignature|TSMethodSignature)$/.test(n.type) && !n.computed) { for (const k of ['value', 'typeAnnotation'] as const) if (n[k]) walk(n[k], see); return false }
      if (n.type === 'TSQualifiedName') { walk(n.left, see); return false }
      if (n.type === 'JSXAttribute') { if (n.value) walk(n.value, see); return false }
      if (n.type === 'JSXMemberExpression') { walk(n.object, see); return false }
      if (n.type === 'JSXIdentifier' && !/^[a-z]/.test(n.name) || n.type === 'Identifier') used.add(n.name)
    }
    walk(node, see)
    for (const name of made) used.delete(name)
    return used
  }
  return free(tree)
}
/** An example may take its props apart first ({ parts, ...rest }): read as if it hadn't, so one way of writing it is enough below */
function wholeProps(code: string) {
  const tree = read(code), main = (tree.body as Node[]).find(n => n.type === 'ExportDefaultDeclaration')?.declaration as Node | undefined
  if (!main || !/Function/.test(main.type)) return code
  const names = new Map<string, string>(), edits: { start: number; end: number; text: string }[] = [], skip = new Set<Node>()
  const apart = (pattern: Node, of: string) => { for (const p of pattern.properties as Node[]) if (p.type === 'RestElement') names.set(p.argument.name, of); else { const local = p.value.type === 'AssignmentPattern' ? p.value.left : p.value; if (local.type === 'Identifier' && !p.computed) names.set(local.name, of + '.' + (p.key.name ?? p.key.value)) } }
  const param = main.params[0] as Node | undefined
  if (param?.type === 'ObjectPattern') { apart(param, 'props'); edits.push({ start: param.start, end: param.end, text: 'props' }); skip.add(param) }
  else if (param?.type === 'Identifier' && param.name !== 'props') names.set(param.name, 'props')
  for (const n of (main.body.body ?? []) as Node[]) if (n.type === 'VariableDeclaration' && n.declarations.length === 1 && n.declarations[0].id.type === 'ObjectPattern' && n.declarations[0].init?.type === 'Identifier' && /^props$/.test(names.get(n.declarations[0].init.name) ?? n.declarations[0].init.name)) {
    apart(n.declarations[0].id, 'props'); skip.add(n); edits.push({ start: gapBefore(code, n.start), end: n.end, text: '' })
  }
  if (!names.size) return code
  walk(tree, n => {
    if (skip.has(n) || n.type === 'ImportDeclaration' || /^TS/.test(n.type) && n.type !== 'TSAsExpression' && n.type !== 'TSNonNullExpression') return false
    if (n.type === 'ObjectProperty' && !n.computed) { if (n.shorthand && names.has(n.key.name)) edits.push({ start: n.start, end: n.end, text: n.key.name + ': ' + names.get(n.key.name) }); skip.add(n.key); if (n.shorthand) return false }
    if (/MemberExpression$/.test(n.type) && !n.computed) skip.add(n.property)
    if (n.type === 'Identifier' && n !== param && names.has(n.name)) edits.push({ start: n.start, end: n.start + n.name.length, text: names.get(n.name)! })
    if (n === main && param?.type === 'Identifier' && param.name !== 'props') edits.push({ start: param.start, end: param.start + param.name.length, text: 'props' })
  })
  let out = code; for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return out
}
const plain = (node?: Node | null): Value | undefined => !node ? true : node.type === 'StringLiteral' || node.type === 'NumericLiteral' || node.type === 'BooleanLiteral' ? node.value : node.type === 'JSXExpressionContainer' ? plain(node.expression) : undefined

/** What a part's own code lists: choices, yes or no, numbers with a value written in the code */
function controlsOf(text: string, file: string, name: string, once: Parameters<typeof docOf>[3]): Omit<Control, 'label'>[] {
  const own = partNamed(text, name)
  // Another name for a package's own part: what its neighbors in the file take isn't its
  if (/^(export\s+)?const\s+\w+\s*=\s*[\w.]+;?\s*$/.test(own)) return []
  const doc = docOf(text, file, name, once), out: Omit<Control, 'label'>[] = choicesOf(text, name).map(c => ({ prop: c.prop, kind: 'choice', words: c.words, ...(c.fallback ? { usual: c.fallback } : {}) }))
  // Its looks, when they come from a file of styles, belong to the component only when it takes them
  for (const p of doc?.props ?? []) {
    if (out.some(c => c.prop === p.name) || /^(on[A-Z]|class|style$|ref$|key$|children$|asChild$|open$|defaultOpen$|modal$|id$|href$|src$)/.test(p.name)) continue
    const words = p.type.split(' · ').map(w => w.trim()), usual = p.default
    if (words.length > 1 && words.every(w => /^[\w-]+$/.test(w) && !/^(string|number|boolean|undefined|null|true|false)$/.test(w))) out.push({ prop: p.name, kind: 'choice', words, ...(usual && words.includes(usual) ? { usual } : {}) })
    else if (p.type === 'boolean' || usual === 'true' || usual === 'false') out.push({ prop: p.name, kind: 'switch', usual: usual === 'true' })
    else if (/^-?\d+(\.\d+)?$/.test(usual ?? '') && (p.type === 'number' || p.type === '—')) out.push({ prop: p.name, kind: 'number', usual: Number(usual) })
  }
  const kept = choicesOf(text, name)[0]?.named, takes: string[] = []
  // Its own styles are the ones on the element that takes its props: a dialog's close button is not the dialog
  try { walk(read(own), n => { if (n.type === 'JSXOpeningElement' && (n.attributes as Node[]).some(a => a.type === 'JSXSpreadAttribute')) takes.push(own.slice(n.start, n.end)) }) } catch { /* read as a whole */ }
  const mine = takes.length ? takes.join(' ') : own, looks = mine + (kept && kept !== name && mine.includes(kept) ? partNamed(text, kept) : '')
  if (!out.some(c => c.prop === 'disabled') && /(^|[\s"'`:])(disabled:|(group-)?data-\[disabled\]|\[disabled\]|aria-disabled:)|\bdisabled\b/.test(looks)) out.push({ prop: 'disabled', kind: 'switch', usual: false })
  return out
}
/** The words a package's own types list for a prop: undefined unless every place that names it lists the same ones */
function packageWords(repo: Repo, file: string, from: string, prop: string) {
  const start = join(repo.path, posix.dirname(file)), seen = new Set<string>(), found = new Set<string>(), queue: [string, string][] = [[start, from]]
  const typesAt = (dir: string, spec: string): string | undefined => {
    if (/^\./.test(spec)) return ['', '.d.ts', '.d.mts', '/index.d.ts'].map(end => join(dir, spec.replace(/\.m?js$/, '')) + end).find(f => /\.d\.m?ts$/.test(f) && existsSync(f))
    const name = spec.split('/').slice(0, spec[0] === '@' ? 2 : 1).join('/'), sub = spec.slice(name.length)
    // React's own types name the same words for plain elements
    if (/^(react|react-dom|csstype|@types\/.*|node:.*)$/.test(name)) return undefined
    for (let at = dir; at !== dirname(at); at = dirname(at)) {
      const home = join(at, 'node_modules', name)
      if (!existsSync(join(home, 'package.json'))) continue
      const own = JSON.parse(readFileSync(join(home, 'package.json'), 'utf8')), first = (v: any): string | undefined => typeof v === 'string' ? v : v && (first(v.types) ?? first(v.import) ?? first(v.default) ?? first(v.require))
      return [first(own.exports?.['.' + sub] ?? (sub ? undefined : own.exports)), sub ? undefined : own.types ?? own.typings, sub + '/index.d.ts', sub + '.d.ts', 'dist/index.d.ts'].filter((f): f is string => !!f && /\.d\.m?ts$/.test(f)).map(f => join(realpathSync(home), f)).find(f => existsSync(f))
    }
  }
  const listed = (type: string, text: string, deep = 0): string[] | undefined => {
    const sides = type.split('|').map(s => s.trim()).filter(s => s && s !== 'undefined')
    if (sides.length && sides.every(s => /^(['"])[\w-]+\1$/.test(s))) return sides.map(s => s.slice(1, -1))
    if (sides.length !== 1 || deep > 3) return undefined
    const array = /^\(?typeof (\w+)\)?\[number\]$/.exec(sides[0])
    if (array) return new RegExp('\\b' + array[1] + ':\\s*readonly \\[([^\\]]*)\\]').exec(text)?.[1].split(',').map(s => s.trim().slice(1, -1))
    const alias = /^\w+$/.test(sides[0]) && new RegExp('\\btype ' + sides[0] + '\\s*=\\s*([^;]+);').exec(text)
    return alias ? listed(alias[1].trim(), text, deep + 1) : undefined
  }
  while (queue.length && seen.size < 60) {
    const [dir, spec] = queue.shift()!, at = typesAt(dir, spec)
    if (!at || seen.has(at)) continue
    seen.add(at)
    const text = readFileSync(at, 'utf8')
    for (const m of text.matchAll(new RegExp('(?<![\\w$])' + prop + '\\??:\\s*([^;\\n]+)', 'g'))) { const words = listed(m[1].trim(), text); if (words && words.length > 1) found.add(JSON.stringify(words)) }
    for (const m of text.matchAll(/(?:from|import\()\s*(['"])([^'"]+)\1/g)) queue.push([dirname(at), m[2]])
  }
  return found.size === 1 ? JSON.parse([...found][0]) as string[] : undefined
}
/** What a part hands on to a package, where the app itself sets it and the package's types list what it can be: a menu's align. Only where it stands and which way it runs:
 *  others, a calendar's mode, change what the component must be given */
function handedOn(repo: Repo, file: string, text: string, part: string, files: string[], has: string[]): Omit<Control, 'label'>[] {
  let root: string | undefined
  const own = read(partNamed(text, part)), set = new Map<string, Set<string>>()
  walk(own, n => { if (!root && n.type === 'JSXOpeningElement' && (n.attributes as Node[]).some(a => a.type === 'JSXSpreadAttribute')) { let tag = n.name as Node; while (tag.type === 'JSXMemberExpression') tag = tag.object; if (/^[A-Z]/.test(tag.name)) root = tag.name } })
  const from = root && (read(text).body as Node[]).find(n => n.type === 'ImportDeclaration' && (n.specifiers as Node[]).some(s => s.local.name === root))?.source.value as string | undefined
  if (!from || /^(\.|@\/|~)/.test(from)) return []
  for (const f of files) {
    const body = textOf(repo, f) ?? ''
    if (!body.includes('<' + part)) continue
    try { walk(read(body), n => { if (n.type === 'JSXOpeningElement' && n.name.name === part) for (const a of n.attributes as Node[]) { const v = a.type === 'JSXAttribute' && a.value ? plain(a.value) : undefined; if (typeof v === 'string' && /^(align|side|orientation)$/.test(a.name.name) && !has.includes(a.name.name)) set.set(a.name.name, (set.get(a.name.name) ?? new Set()).add(v)) } }) } catch { /* not a use we can read */ }
  }
  return [...set].flatMap(([prop, values]) => { const words = packageWords(repo, file, from, prop); return words && [...values].every(v => words.includes(v)) ? [{ prop, kind: 'choice' as const, words }] : [] })
}
const word = (text: string) => text.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase()

const lately = new Map<string, { stamp: string; doc: LiveDoc | undefined }>()
/** The same as last time until something it reads has changed: the app's code, its packages, the component, or its example */
export function liveDoc(repo: Repo, system: System, id: string): LiveDoc | undefined {
  const at = (file: string) => { try { const s = statSync(join(repo.path, file)); return file + ' ' + s.mtimeMs + ' ' + s.size } catch { return file } }
  const stamp = JSON.stringify([system.components[id], keptExamples(repo).made[id], at('node_modules'), ...repoFiles(repo, ['*.tsx', '*.jsx', '*.ts', '*.js', '*.mjs', '*.vue', '*.css', '*.scss', '*.less', '*.json', '*lock*'], 1_000_000).map(at)])
  const key = repo.id + ' ' + id, last = lately.get(key)
  if (last?.stamp === stamp) return last.doc
  const doc = readDoc(repo, system, id)
  lately.delete(key); lately.set(key, { stamp, doc })
  if (lately.size > 50) lately.delete(lately.keys().next().value!)
  return doc
}
function readDoc(repo: Repo, system: System, id: string): LiveDoc | undefined {
  const item = system.components[id], file = item?.source.replace(/#.*$/, ''), text = item && writtenIn(repo, item)
  if (!item || !file || !text) return undefined
  const name = exportName(item)
  // Written only in a stylesheet: nothing to import, and its example is the code to copy
  if (!name) return { source: { file, text: text.trim() }, usage: item.example ? [item.example.trim()] : [], controls: [], uses: [], parts: 1 }
  let given: string[] = []; const once: Parameters<typeof docOf>[3] = new Map()
  try { given = exportsIn(read(text)) } catch { /* read without its parts */ }
  const parts = given.filter(n => n !== name && n.startsWith(name) && /^[A-Z]/.test(n))
  // A file that is about one component shows whole; one that holds a kit shows this component alone
  const others = given.filter(n => /^[A-Z][a-z]/.test(n) && n !== name && !n.startsWith(name)), source = others.length ? partNamed(text, name) : text
  const files = repoFiles(repo, ['*.tsx', '*.jsx', '*.js', '*.vue'], 1_000_000).filter(f => f !== file && !/\.(test|spec|stories)\.\w+$|(^|\/)(__tests__|e2e|tests?)\//.test(f))
  const uses: LiveDoc['uses'] = [], tag = new RegExp('<' + name + '(?=[\\s/>])', 'g')
  let from: string | undefined
  const base = posix.basename(file).replace(/\.\w+$/, ''), stem = base === 'index' ? posix.basename(posix.dirname(file)) : base
  for (const f of files) {
    const body = textOf(repo, f) ?? '', at = new RegExp('import[^;]*?\\b' + name + '\\b[^;]*?from\\s*([\'"])((?:[^\'"]*/)?' + stem.replace(/[^\w-]/g, '\\$&') + '(?:\\.\\w+)?)\\1').exec(body)
    if (!at) continue
    // The app's own way of writing it: a path from the app's root before one from where another file lies
    if (!from || /^\./.test(from) && !/^\./.test(at[2])) from = at[2]
    const count = body.match(tag)?.length ?? 0
    if (count) uses.push({ file: f, count })
  }
  uses.sort((a, b) => b.count - a.count)
  const out: LiveDoc = { source: { file, text: source.replace(/\s+$/, '') }, usage: [], controls: [], uses, parts: parts.length + 1 }
  const kept = keptExamples(repo).made[id]
  if (!kept) return out
  try {
    const code = withoutHelper(wholeProps(kept.code)), tree = read(code)
    let top: Node | undefined
    walk(tree, n => { if (!top && n.type === 'JSXElement' && n.openingElement.name.name === name) { top = n; return false } })
    if (!top) return out
    const spreads = new Map<string, Node>()
    walk(top, n => { if (n.type === 'JSXOpeningElement') for (const a of n.attributes as Node[]) { const s = spreadOf(a); if (s !== undefined) spreads.set(s, n) } })
    for (const [part, opening] of spreads) {
      const short = part.slice(part.startsWith(name) ? name.length : 0), near = part === '' || short === 'Content'
      const own = controlsOf(text, file, part || name, once); let handed: typeof own = []
      try { handed = handedOn(repo, file, text, part || name, files, own.map(c => c.prop)) } catch { /* its own choices are enough */ }
      for (const c of [...handed, ...own]) {
        const attr = (opening.attributes as Node[]).find(a => a.type === 'JSXAttribute' && a.name.name === c.prop), start = attr ? plain(attr.value) : undefined
        // Set by the example itself, from its own state: not a person's to change
        if (attr && start === undefined) continue
        const taken = out.controls.some(o => o.label === c.prop), said = near && !taken ? c.prop : (word(short).replace(/^./, l => l.toUpperCase()) + ' ' + c.prop).trim()
        out.controls.push({ ...c, label: said, ...(part ? { part } : {}), ...(start !== undefined ? { start } : {}) })
      }
    }
    // Choices first, then yes or no, each part's together
    const order = [...spreads.keys()]
    out.controls.sort((a, b) => order.indexOf(a.part ?? '') - order.indexOf(b.part ?? '') || Number(a.kind === 'switch') - Number(b.kind === 'switch'))
    const own = [...spreads.keys()].filter(Boolean).map(part => ({ part, code: partNamed(text, part) })).find(p => /Item$/.test(p.part) && out.controls.some(c => c.part === p.part))
    if (own) out.part = { name: own.part, label: word(own.part.slice(own.part.startsWith(name) ? name.length : 0)).replace(/^./, l => l.toUpperCase()), highlighted: /(focus|data-\[highlighted\]|data-highlighted|hover):/.test(own.code), disabled: out.controls.some(c => c.part === own.part && c.prop === 'disabled') }
    const look = own && out.controls.find(c => c.part === own.part && c.kind === 'choice')
    if (own && look) {
      const places: Record<string, number> = Object.fromEntries(look.words!.map(w => [w, 0])); let sure = true
      for (const f of files) {
        const body = textOf(repo, f) ?? ''
        if (!body.includes('<' + own.part)) continue
        try { walk(read(body), n => { if (n.type !== 'JSXOpeningElement' || n.name.name !== own.part) return; const a = (n.attributes as Node[]).find(a => a.type === 'JSXAttribute' && a.name.name === look.prop), v = a ? plain(a.value) : look.usual; if (typeof v === 'string' && v in places) places[v]++; else sure = false }) } catch { sure = false }
      }
      if (sure) out.part!.places = places
    }
    // The code to copy is the example's own, without the way props come in. Where the component needs something of the example's to
    // work as shown (what opens a dialog, a list it goes through), it is the whole example: pasted as it is, it runs
    const outer = new Set<string>(), inTop = (n: Node) => n.start >= top!.start && n.end <= top!.end
    const names = (n: Node, out: Set<string>): void => walk(n, m => { if (m.type === 'Identifier') out.add(m.name); if (m.type === 'ObjectProperty') names(m.value, out); if (m.type === 'ObjectProperty' || m.type === 'TSTypeAnnotation') return false })
    walk(tree, n => {
      if (n === top) return false
      if (n.type === 'VariableDeclarator') names(n.id, outer)
      if (/Function/.test(n.type) && !inTop(n)) { if (n.id && n.id.name !== 'Example') outer.add(n.id.name); for (const param of n.params as Node[]) names(param, outer) }
    })
    outer.delete('props')
    const needed = new Set((docOf(text, file, name, once)?.props ?? []).filter(p => p.required).map(p => p.name)), handler = (a: Node) => a.type === 'JSXAttribute' && /^on[A-Z]/.test(String(a.name.name))
    /** A handler only the example has a use for: what it does shows nowhere */
    const spare = (a: Node, opening: Node) => handler(a) && !(opening === top!.openingElement && needed.has(a.name.name))
    let whole = false
    const uses2 = (node: Node, all: boolean) => walk(node, n => {
      if (n.type === 'JSXOpeningElement') for (const a of n.attributes as Node[]) if (a.type === 'JSXAttribute' && a.value && (all || !spare(a, n))) uses2(a.value, all)
      if (n.type === 'JSXAttribute') return false
      if (n.type === 'MemberExpression' && !n.computed) { uses2(n.object, all); return false }
      if (n.type === 'ObjectProperty' && !n.computed) { uses2(n.value, all); return false }
      if ((n.type === 'Identifier' || n.type === 'JSXIdentifier') && outer.has(n.name)) whole = true
    })
    uses2(top, false)
    const edits: { start: number; end: number; piece?: Piece }[] = [], body = tree.body as Node[], first = body.find(n => n.type !== 'ImportDeclaration')!, range = whole ? { start: first.start, end: body.at(-1)!.end } : top
    const cut = (start: number, end: number) => { if (end > start) edits.push({ start, end }) }, column = (at: number) => at - (code.lastIndexOf('\n', at - 1) + 1), pad = (at: number) => /^[ \t]*/.exec(code.slice(code.lastIndexOf('\n', at - 1) + 1))![0].length
    const main = body.find(n => n.type === 'ExportDefaultDeclaration')?.declaration as Node | undefined
    if (whole && main && /Function/.test(main.type)) { if (main.id) edits.push({ start: main.id.start, end: main.id.end, piece: name + 'Example' }); if (main.params.length) cut(main.params[0].start, main.params.at(-1).end) }
    // A type only its props had goes with them
    if (whole) for (const n of body) if (/^TS(TypeAlias|Interface)Declaration$/.test(n.type)) { let used = false; for (const other of body) if (other !== n) walk(other, m => { if (m === main?.params[0]) return false; if (m.type === 'Identifier' && m.name === n.id.name) used = true }); if (!used) cut(n.start, n.end + /^\s*/.exec(code.slice(n.end))![0].length) }
    const ofProps = (n?: Node): boolean => !!n && (n.type === 'Identifier' ? n.name === 'props' : /MemberExpression$/.test(n.type) && ofProps(n.object))
    const holds = (n: Node) => { let has = false; walk(n, m => { if (m !== n && /^JSX(Spread)?Attribute$/.test(m.type)) return false; if (m.type === 'LogicalExpression' && ofProps(m.left)) return false; if (m.type === 'Identifier' && m.name === 'props') has = true }); return has }
    walk(whole ? tree : top, n => {
      if (n.type === 'ImportDeclaration') return false
      if (n.type === 'JSXOpeningElement') {
        const part = (n.attributes as Node[]).map(spreadOf).find(s => s !== undefined), mine = part === undefined ? [] : out.controls.filter(c => (c.part ?? '') === part)
        for (const a of n.attributes as Node[]) {
          const gap = a.start - (/\s*$/.exec(code.slice(0, a.start))![0].length)
          if (a.type === 'JSXSpreadAttribute') { if (holds(a)) edits.push({ start: gap, end: a.end, ...(part !== undefined && spreadOf(a) === part ? { piece: { attrs: part } } : {}) }) }
          else if (mine.some(c => c.prop === a.name.name) || !whole && spare(a, n) || a.value && holds(a.value)) cut(gap, a.end)
        }
      }
      if (n.type === 'JSXExpressionContainer' && n.expression.type === 'LogicalExpression' && ofProps(n.expression.left)) {
        const right = n.expression.right as Node
        if (right.type === 'StringLiteral') { if (out.words === undefined) { out.words = right.value; edits.push({ start: n.start, end: n.end, piece: { words: true } }) } else edits.push({ start: n.start, end: n.end, piece: right.value }); return false }
        // What stood in brackets because it could be replaced stands on its own, as far in as its place
        const kids = right.type === 'JSXFragment' ? (right.children as Node[]).filter(k => k.type !== 'JSXText' || k.value.trim()) : right.type === 'JSXElement' ? [right] : []
        if (kids.length) {
          const from = kids[0].type === 'JSXText' ? kids[0].start + /^\s*/.exec(code.slice(kids[0].start))![0].length : kids[0].start, last = kids.at(-1)!, to = last.end - (last.type === 'JSXText' ? /\s*$/.exec(code.slice(last.start, last.end))![0].length : 0)
          cut(n.start, from)
          const more = pad(from) - pad(n.start)
          if (more > 0) for (let at = code.indexOf('\n', from); at >= 0 && at < to; at = code.indexOf('\n', at + 1)) cut(at + 1, at + 1 + Math.min(more, /^[ \t]*/.exec(code.slice(at + 1))![0].length))
          cut(to, n.end)
        } else { cut(n.start + 1, right.start); cut(right.end, n.end - 1) }
        return
      }
      if (n.type === 'LogicalExpression' && ofProps(n.left)) cut(n.start, n.right.start)
    })
    let at = range.start
    // Written the way most apps write it
    const quotes = (t: string) => t.replace(/(?<=[\w-]=)'([^'"\n{}<>]*)'/g, '"$1"')
    const indent = whole ? 0 : Math.max(1, column(top.start) && pad(top.start)), push = (piece: Piece) => { if (piece !== '') out.usage.push(typeof piece === 'string' ? quotes(piece) : piece) }, clean = (t: string) => indent ? t.replace(new RegExp('\\n[ \\t]{1,' + indent + '}', 'g'), '\n') : t
    const pieces: Piece[] = [], add = (piece: Piece) => { if (typeof piece === 'string' && typeof pieces.at(-1) === 'string') pieces[pieces.length - 1] += piece; else pieces.push(piece) }
    for (const e of edits.sort((a, b) => a.start - b.start || b.end - a.end)) { if (e.start < at) { if (e.end > at && !e.piece) at = e.end; continue } add(code.slice(at, e.start)); if (e.piece) add(e.piece); at = e.end }
    add(code.slice(at, range.end))
    // Brought in the way the example does, which runs, and only what the code still names; the app's own files by the path the app uses
    const left = pieces.map(p => typeof p === 'string' ? p : '').join(''), inUse = (local: string) => new RegExp('(?<![\\w$.-])' + local.replace(/\$/g, '\\$') + '(?![\\w$-])').test(left)
    const path = (written: string, one: string) => {
      if (one === name || given.includes(one)) return from ?? '/' + file.replace(/\.\w+$/, '')
      if (!/^[./]/.test(written)) return written
      const base = posix.basename(written).replace(/\.\w+$/, ''), stem = base === 'index' ? posix.basename(posix.dirname(written)) : base; let found: string | undefined
      for (const f of files) { const at = new RegExp('import[^;]*?\\b' + one + '\\b[^;]*?from\\s*([\'"])((?:[^\'"]*/)' + stem.replace(/[^\w-]/g, '\\$&') + '(?:\\.\\w+)?)\\1').exec(textOf(repo, f) ?? ''); if (at && (!found || /^\./.test(found) && !/^\./.test(at[2]))) found = at[2] }
      return found ?? written
    }
    const lines = new Map<string, { alone: string; names: string[]; types: boolean }>()
    for (const n of body) if (n.type === 'ImportDeclaration') for (const s of n.specifiers as Node[]) {
      if (!inUse(s.local.name)) continue
      const types = n.importKind === 'type' || s.importKind === 'type', spec = path(n.source.value, s.imported?.name ?? s.local.name), line = lines.get(spec + types) ?? { alone: '', names: [], types }
      if (s.type === 'ImportSpecifier') line.names.push(s.imported.name === s.local.name ? s.local.name : (s.imported.name ?? JSON.stringify(s.imported.value)) + ' as ' + s.local.name); else line.alone = s.type === 'ImportDefaultSpecifier' ? s.local.name : '* as ' + s.local.name
      lines.set(spec + types, line)
    }
    if (whole && /^\s*['"]use client/.test(code) && packagesOf(repo, '').has('next')) push('"use client"\n\n')
    push([...lines].map(([key, l]) => 'import ' + (l.types ? 'type ' : '') + [l.alone, l.names.length ? '{ ' + l.names.sort().join(', ') + ' }' : ''].filter(Boolean).join(', ') + ' from "' + key.replace(/(true|false)$/, '') + '"\n').join('') + '\n')
    pieces.forEach(p => push(typeof p === 'string' ? clean(p) : p))
    if (from) out.from = from
    // It has to work where it is pasted: every name the example made or brought in is still made or brought in. When one isn't, the component
    // itself, brought in and used once
    const has = new Set<string>(), around = missingIn(tree); walk(tree, n => { if (n.type === 'Identifier' || n.type === 'JSXIdentifier') has.add(n.name) })
    const works = () => { try { return ![...missingIn(parse(out.usage.map(p => typeof p === 'string' ? p : '').join(''), { sourceType: 'module', plugins: ['typescript', 'jsx', 'decorators-legacy'] }).program as unknown as Node)].some(n => n === 'props' || has.has(n) && !around.has(n)) } catch { return false } }
    if (!works()) {
      const brought = body.flatMap(n => n.type === 'ImportDeclaration' ? (n.specifiers as Node[]).map(s => ({ s, from: n.source.value as string })) : []).find(b => b.s.local.name === name)
      const said = brought && (brought.s.type === 'ImportSpecifier' ? '{ ' + (brought.s.imported.name === name ? name : (brought.s.imported.name ?? JSON.stringify(brought.s.imported.value)) + ' as ' + name) + ' }' : brought.s.type === 'ImportDefaultSpecifier' ? name : '* as ' + name)
      out.usage = said ? ['import ' + said + ' from "' + path(brought.from, name) + '"\n\n<' + name, { attrs: '' }, ...(out.words !== undefined ? ['>', { words: true as const }, '</' + name + '>'] : [' />'])] : []
    }
  } catch { out.usage = [] }
  return out
}
