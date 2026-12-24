// What a component's own page needs beside the running component: the choices its code lists, the code to copy that follows them, its
// source, and the files that use it. Everything here is read from the app's code and from the example its frame draws.
import { posix } from 'node:path'
import { parse } from '@babel/parser'
import type { Repo } from '../shared/workspace.ts'
import { exportName, type System } from '../shared/system.ts'
import { repoFiles } from './adopt.ts'
import { keptExamples, partNamed, textOf, writtenIn } from './examples.ts'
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
const plain = (node?: Node | null): Value | undefined => !node ? true : node.type === 'StringLiteral' || node.type === 'NumericLiteral' || node.type === 'BooleanLiteral' ? node.value : node.type === 'JSXExpressionContainer' ? plain(node.expression) : undefined

/** What a part's own code lists: choices, yes or no, numbers with a value written in the code. Nothing from a package's types */
function controlsOf(text: string, file: string, name: string): Omit<Control, 'label'>[] {
  const own = partNamed(text, name), doc = docOf(text, file, name), out: Omit<Control, 'label'>[] = choicesOf(text, name).map(c => ({ prop: c.prop, kind: 'choice', words: c.words, ...(c.fallback ? { usual: c.fallback } : {}) }))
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
const word = (text: string) => text.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase()

export function liveDoc(repo: Repo, system: System, id: string): LiveDoc | undefined {
  const item = system.components[id], file = item?.source.replace(/#.*$/, ''), text = item && writtenIn(repo, item)
  if (!item || !file || !text) return undefined
  const name = exportName(item)
  // Written only in a stylesheet: nothing to import, and its example is the code to copy
  if (!name) return { source: { file, text: text.trim() }, usage: item.example ? [item.example.trim()] : [], controls: [], uses: [], parts: 1 }
  let given: string[] = []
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
    const tree = read(kept.code), code = kept.code, imported = new Map<string, string>(), known = new Set<string>()
    for (const n of tree.body as Node[]) if (n.type === 'ImportDeclaration') for (const s of n.specifiers) { known.add(s.local.name); imported.set(s.local.name, n.source.value) }
    let top: Node | undefined
    walk(tree, n => { if (!top && n.type === 'JSXElement' && n.openingElement.name.name === name) { top = n; return false } })
    if (!top) return out
    const spreads = new Map<string, Node>()
    walk(top, n => { if (n.type === 'JSXOpeningElement') for (const a of n.attributes as Node[]) { const s = spreadOf(a); if (s !== undefined) spreads.set(s, n) } })
    for (const [part, opening] of spreads) {
      const short = part.slice(part.startsWith(name) ? name.length : 0), near = part === '' || short === 'Content'
      for (const c of controlsOf(text, file, part || name)) {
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
    // The code to copy is the example's own, without what only the example needs: its state, its handlers, the way props come in
    const edits: { start: number; end: number; piece?: Piece }[] = []
    const fixed = (node: Node) => { let ok = true; walk(node, n => { if (n.type === 'Identifier' && !known.has(n.name) || /Function/.test(n.type)) ok = false }); return ok }
    walk(top, n => {
      if (n.type === 'JSXOpeningElement') {
        const part = (n.attributes as Node[]).map(spreadOf).find(s => s !== undefined), mine = part === undefined ? [] : out.controls.filter(c => (c.part ?? '') === part)
        for (const a of n.attributes as Node[]) {
          const gap = a.start - (/\s*$/.exec(code.slice(0, a.start))![0].length)
          if (a.type === 'JSXSpreadAttribute') edits.push({ start: gap, end: a.end, ...(part !== undefined && spreadOf(a) === part ? { piece: { attrs: part } } : {}) })
          else if (mine.some(c => c.prop === a.name.name) || /^on[A-Z]/.test(String(a.name.name)) || a.value?.type === 'JSXExpressionContainer' && !fixed(a.value.expression)) edits.push({ start: gap, end: a.end })
        }
      }
      if (n.type === 'JSXExpressionContainer' && n.expression.type === 'LogicalExpression' && n.expression.left.type === 'MemberExpression' && n.expression.left.object.name === 'props' && n.expression.left.property.name === 'children' && n.expression.right.type === 'StringLiteral') {
        out.words = n.expression.right.value; edits.push({ start: n.start, end: n.end, piece: { words: true } }); return false
      }
    })
    let at = top.start
    // Written the way most apps write it
    const quotes = (t: string) => t.replace(/(?<=[\w-]=)'([^'"\n{}<>]*)'/g, '"$1"')
    const indent = /[ \t]*$/.exec(code.slice(0, top.start))![0].length, push = (piece: Piece) => { if (piece !== '') out.usage.push(typeof piece === 'string' ? quotes(piece) : piece) }, clean = (t: string) => t.replace(new RegExp('\\n[ \\t]{1,' + Math.max(1, indent) + '}', 'g'), '\n')
    const names = new Set<string>(); walk(top, n => { if (n.type === 'JSXOpeningElement' && (n.name.name === name || given.includes(n.name.name))) names.add(n.name.name) })
    // Brought in the way the example does, which runs: a file's one default thing has no braces
    const alone = (tree.body as Node[]).some(n => n.type === 'ImportDeclaration' && n.specifiers.some((s: Node) => s.type === 'ImportDefaultSpecifier' && s.local.name === name)); if (alone) names.delete(name)
    const taken = [alone ? name : '', names.size ? '{ ' + [...names].sort().join(', ') + ' }' : ''].filter(Boolean).join(', ')
    push('import ' + taken + ' from "' + (from ?? '/' + file.replace(/\.\w+$/, '')) + '"\n\n')
    for (const e of edits.sort((a, b) => a.start - b.start)) { if (e.start < at) continue; push(clean(code.slice(at, e.start))); if (e.piece) push(e.piece); at = e.end }
    push(clean(code.slice(at, top.end)))
    if (from) out.from = from
  } catch { out.usage = [] }
  return out
}
