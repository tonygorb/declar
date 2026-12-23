// The proof behind a component cleanup (23 Dec): no proof, no change. A component is read back from its own source, each use of
// it is expanded into the markup it draws, and the whole file has to equal the file as it was, node by node. A lost handler, type,
// ref, spread, condition, label or import can't pass, and neither can any other edit in the file. This is how a codemod is
// trusted: the check reads the finished code, and knows nothing of how it was written.
import { attrsOf, childrenOf, classList, fixed, parseCode, tagOf, walk, type Node, type Source } from './parts.ts'

// ---------- One form for code that means the same
type Form = unknown
const skipped = new Set(['start', 'end', 'loc', 'extra', 'range', 'leadingComments', 'trailingComments', 'innerComments', 'comments', 'errors', 'tokens'])
const attrName = (a: Node) => tagOf(a.name)
/** An attribute's value: "x", {"x"} and {`x`} are one; classes are a set; anything read from the code stays as written */
function attrForm(a: Node): Form {
  const name = attrName(a), value = fixed(a.value)
  if (value !== undefined) return [name, 'is', name === 'className' && typeof value === 'string' ? classList(value) : value]
  return [name, 'code', formOf(a.value.type === 'JSXExpressionContainer' ? a.value.expression : a.value)]
}
/** Attributes in any order draw the same element, except across a spread, which can replace the ones before it */
function attrsForm(attributes: Node[]): Form {
  const out: Form[] = []
  let run: Form[] = []
  const close = () => { if (run.length) out.push([...run].sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)); run = [] }
  for (const a of attributes) if (a.type === 'JSXAttribute') run.push(attrForm(a)); else { close(); out.push(['...', formOf(a.argument)]) }
  close()
  return out
}
/** What JSX keeps of the text between tags: lines trimmed and joined by one space (the JSX transform's own rule) */
export function jsxText(value: string) {
  const lines = value.split(/\r\n|\n|\r/)
  let last = 0
  lines.forEach((line, i) => { if (/[^ \t]/.test(line)) last = i })
  let out = ''
  lines.forEach((line, i) => {
    let text = line.replace(/\t/g, ' ')
    if (i) text = text.replace(/^ +/, '')
    if (i !== lines.length - 1) text = text.replace(/ +$/, '')
    if (text) out += text + (i === last ? '' : ' ')
  })
  return out
}
function kidsForm(children: Node[]): Form[] {
  return children.flatMap((c): Form[] => {
    if (c.type === 'JSXText') { const text = jsxText(c.value); return text ? [['text', text]] : [] }
    if (c.type === 'JSXExpressionContainer') {
      if (c.expression.type === 'JSXEmptyExpression') return []
      if (c.expression.type === 'StringLiteral') return [['text', c.expression.value]]
      return [['code', formOf(c.expression)]]
    }
    return [formOf(c)]
  })
}
export function formOf(node: Node): Form {
  if (node.type === 'JSXElement') return ['element', tagOf(node.openingElement.name), node.openingElement.typeParameters ? formOf(node.openingElement.typeParameters) : null, attrsForm(node.openingElement.attributes), kidsForm(node.children)]
  if (node.type === 'JSXFragment') return ['fragment', kidsForm(node.children)]
  const out: Record<string, Form> = {}
  for (const [key, value] of Object.entries(node)) {
    if (skipped.has(key)) continue
    out[key] = Array.isArray(value) ? value.map(v => v && typeof v === 'object' && typeof v.type === 'string' ? formOf(v) : v ?? null)
      : value && typeof value === 'object' && typeof (value as Node).type === 'string' ? formOf(value as Node) : value ?? null
  }
  return out
}

// ---------- A component, read from its source
export type Part = {
  name: string
  /** Its props by name, each with its default when it has one */ params: Map<string, unknown>
  /** ...props */ rest?: string
  root: Node
  /** const looks = { primary: '…' }: fixed values by key, read by the element it draws */ tables: Map<string, Record<string, unknown>>
  /** Where each tag it draws comes from: "lucide-react Loader2" */ from: Map<string, string>
}
const unwrap = (node: Node): Node => /^(ParenthesizedExpression|TSAsExpression|TSSatisfiesExpression|TSNonNullExpression)$/.test(node.type) ? unwrap(node.expression) : node

/** Each name a file imports: the module and the name there */
export function importsOf(ast: Node, path: string, resolve: (from: string, name: string) => string): Map<string, string> {
  const out = new Map<string, string>()
  for (const n of ast.program.body as Node[]) if (n.type === 'ImportDeclaration') for (const s of n.specifiers as Node[])
    out.set(s.local.name, resolve(path, n.source.value) + ' ' + (s.type === 'ImportDefaultSpecifier' ? 'default' : s.type === 'ImportNamespaceSpecifier' ? '*' : s.imported.name ?? s.imported.value))
  return out
}
/** The function a name holds at the top of a file, and how it is exported */
function functionNamed(ast: Node, name: string): { fn: Node; exported?: 'named' | 'default' } | undefined {
  let found: { fn: Node; exported?: 'named' | 'default' } | undefined
  for (const n of ast.program.body as Node[]) {
    const d = /^Export(Named|Default)Declaration$/.test(n.type) ? n.declaration as Node | null : n
    const exported = n.type === 'ExportNamedDeclaration' ? 'named' as const : n.type === 'ExportDefaultDeclaration' ? 'default' as const : undefined
    if (d?.type === 'FunctionDeclaration' && d.id?.name === name) found = { fn: d, exported }
    if (d?.type === 'VariableDeclaration') for (const v of d.declarations as Node[]) if (v.id.name === name && v.init && /^(ArrowFunctionExpression|FunctionExpression)$/.test(v.init.type)) found = { fn: v.init, exported }
    if (found && !found.exported && n.type === 'ExportNamedDeclaration' && !d) for (const s of n.specifiers as Node[]) if (s.local.name === name) found.exported = s.exported.name === 'default' ? 'default' : 'named'
    if (found && !found.exported && n.type === 'ExportDefaultDeclaration' && d?.type === 'Identifier' && d.name === name) found.exported = 'default'
  }
  return found
}
/** A component that only draws: one element from its props, with nothing else going on. Any other kind is not read, and so is never
 *  used to replace anything */
export function readPart(source: Source, name: string, resolve: (from: string, name: string) => string): Part | undefined {
  const ast = parseCode(source.path, source.text)
  const found = ast && functionNamed(ast, name)
  if (!ast || !found || found.fn.async || found.fn.generator) return undefined
  const { fn } = found
  const body = unwrap(fn.body), only = body.type === 'BlockStatement' ? (body.body as Node[]).length === 1 && !body.directives.length && body.body[0].type === 'ReturnStatement' && body.body[0].argument ? unwrap(body.body[0].argument) : undefined : body
  if (only?.type !== 'JSXElement' || fn.params.length > 1) return undefined
  const params = new Map<string, unknown>()
  let rest: string | undefined
  if (fn.params[0]) {
    if (fn.params[0].type !== 'ObjectPattern') return undefined
    for (const p of fn.params[0].properties as Node[]) {
      if (p.type === 'RestElement') { rest = p.argument.name; continue }
      if (p.computed || !p.shorthand) return undefined
      if (p.value.type === 'AssignmentPattern') { const value = fixed(p.value.right); if (value === undefined) return undefined; params.set(p.key.name, value) }
      else params.set(p.key.name, undefined)
    }
  }
  const tables = new Map<string, Record<string, unknown>>()
  for (const n of ast.program.body as Node[]) if (n.type === 'VariableDeclaration' && n.kind === 'const') for (const v of n.declarations as Node[]) {
    const value = v.init && fixed(unwrap(v.init))
    if (value && typeof value === 'object' && !Array.isArray(value) && v.id.type === 'Identifier') tables.set(v.id.name, value as Record<string, unknown>)
  }
  return { name, params, rest, root: only, tables, from: importsOf(ast, source.path, resolve) }
}

// ---------- A use, expanded into the markup it draws
const asValue = (value: unknown): Node => ({ type: 'JSXExpressionContainer', expression: literal(value) }) as unknown as Node
const literal = (value: unknown): Node => (typeof value === 'string' ? { type: 'StringLiteral', value } : typeof value === 'number' ? { type: 'NumericLiteral', value } : typeof value === 'boolean' ? { type: 'BooleanLiteral', value }
  : Array.isArray(value) ? { type: 'ArrayExpression', elements: value.map(literal) }
  : { type: 'ObjectExpression', properties: Object.entries(value as object).map(([k, v]) => ({ type: 'ObjectProperty', computed: false, shorthand: false, key: { type: 'StringLiteral', value: k }, value: literal(v) })) }) as unknown as Node
class NoProof extends Error {}
const no = (why: string): never => { throw new NoProof(why) }

/** The element a use draws, as if it had been written there */
export function expandUse(part: Part, use: Node, here: Map<string, string>): Node {
  const attributes = use.openingElement.attributes as Node[], given = attrsOf(use.openingElement)
  if (!given) return no('an attribute is written twice')
  const hasSpread = attributes.some(a => a.type !== 'JSXAttribute')
  // A spread could set any of the props the component names itself, and nobody could tell from the code
  if (hasSpread && [...part.params.keys()].some(p => p !== 'children')) no('it spreads props into a component that names its own')
  const kids = (use.children as Node[]), used = new Set<string>(['key'])
  const childProp = given.get('children')
  if (childProp !== undefined || hasSpread && part.params.has('children')) no('its children come from a prop')
  let kidsPlaced = false, restPlaced = false
  const valueOf = (e: Node): { value: Node } | { none: true } | undefined => {
    const x = unwrap(e)
    if (x.type === 'Identifier' && part.params.has(x.name) && x.name !== 'children') {
      used.add(x.name)
      if (given.has(x.name)) { const v = given.get(x.name); return { value: v ?? asValue(true) } }
      const fallback = part.params.get(x.name)
      return fallback === undefined ? { none: true } : { value: asValue(fallback) }
    }
    if (x.type === 'MemberExpression' && x.computed && x.object.type === 'Identifier' && part.tables.has(x.object.name)) {
      const key = valueOf(x.property), read = key && 'value' in key ? fixed(key.value) : undefined, table = part.tables.get(x.object.name)!
      if (typeof read !== 'string' || !Object.hasOwn(table, read)) return no('its variant isn’t one the component has')
      return { value: asValue(table[read]) }
    }
    return undefined
  }
  const build = (node: Node, top: boolean): Node => {
    const attrs: Node[] = []
    for (const a of node.openingElement.attributes as Node[]) {
      if (a.type !== 'JSXAttribute') {
        if (!top || a.argument.type !== 'Identifier' || a.argument.name !== part.rest) no('the component spreads something else')
        restPlaced = true
        for (const own of attributes) if (own.type !== 'JSXAttribute' || attrName(own) !== 'key' && !part.params.has(attrName(own))) attrs.push(own)
        continue
      }
      if (fixed(a.value) !== undefined) { attrs.push(a); continue }
      const found = a.value.type === 'JSXExpressionContainer' ? valueOf(a.value.expression) : undefined
      if (!found) return no('the component works out ' + attrName(a) + ' itself')
      if ('value' in found) attrs.push({ ...a, value: found.value })
    }
    const children = (node.children as Node[]).flatMap((c): Node[] => {
      if (c.type === 'JSXText') return [c]
      if (c.type === 'JSXElement') return [build(c, false)]
      if (c.type === 'JSXExpressionContainer') {
        const x = c.expression.type === 'JSXEmptyExpression' ? undefined : unwrap(c.expression)
        if (!x) return []
        if (fixed(x) !== undefined) return [c]
        if (x.type === 'Identifier' && x.name === 'children' && part.params.has('children')) { if (kidsPlaced) no('the component draws its children twice'); kidsPlaced = true; return kids }
        const found = valueOf(x)
        if (found) return 'none' in found ? [] : [found.value.type === 'JSXExpressionContainer' ? found.value : { type: 'JSXExpressionContainer', expression: found.value } as unknown as Node]
      }
      return no('the component works out what it draws')
    })
    const tag = tagOf(node.openingElement.name), base = tag.split('.')[0]
    // The same tag has to be the same thing in both files
    if (/^[A-Z]/.test(base) || tag.includes('.')) { const there = part.from.get(base); if (!there || here.get(base) !== undefined && here.get(base) !== there) no('<' + tag + '> isn’t the same component there') }
    return { ...node, openingElement: { ...node.openingElement, attributes: attrs }, children } as Node
  }
  const out = build(part.root, true)
  if (part.rest && !part.params.has('children') && restPlaced) { if ((out.children as Node[]).some(c => c.type !== 'JSXText' || jsxText(c.value))) { if (kids.some(k => k.type !== 'JSXText' || jsxText(k.value))) no('the component draws its own children') } else { out.children = kids; kidsPlaced = true } }
  if (!kidsPlaced && kidsForm(kids).length) no('the component would drop what is inside it')
  for (const name of given.keys()) if (!used.has(name) && !(part.rest && restPlaced && !part.params.has(name))) no('the component would drop ' + name)
  // A key belongs to the place in its list, so it stays with the use
  const key = attributes.find(a => a.type === 'JSXAttribute' && attrName(a) === 'key')
  if (key) out.openingElement.attributes = [key, ...out.openingElement.attributes]
  return out
}

/** Whether a file with a component in it draws exactly what it drew before. Returns why not, or nothing when it does. `part` was
 *  read from the component's own source, `specifier` is where the file has to import it from */
export function provesSame(before: Source, after: Source, part: Part, from: string, resolve: (from: string, name: string) => string): string | undefined {
  const old = parseCode(before.path, before.text), now = parseCode(after.path, after.text)
  if (!old || !now) return 'the file can’t be read'
  const here = importsOf(now, after.path, resolve), was = importsOf(old, before.path, resolve)
  const local = [...here].filter(([name, at]) => at === from && !was.has(name)).map(([name]) => name)
  const held = [...was].filter(([, at]) => at === from).map(([name]) => name)
  const name = local[0] ?? held[0]
  if (!name || local.length > 1) return 'it uses ' + part.name + ' without importing it'
  // Nothing in the old file may already go by the new name
  if (local[0]) { let taken = false; walk(old, n => { if ((n.type === 'Identifier' || n.type === 'JSXIdentifier') && n.name === name) taken = true }); if (taken) return 'the file already has something named ' + name }
  try {
    const expand = (node: any): any => {
      if (!node || typeof node !== 'object') return node
      if (Array.isArray(node)) return node.map(expand)
      if (typeof node.type !== 'string') return node
      const next = Object.fromEntries(Object.entries(node).map(([k, v]) => skipped.has(k) ? [k, v] : [k, expand(v)])) as Node
      return next.type === 'JSXElement' && tagOf(next.openingElement.name) === name && (local[0] || replacedHere.has(next.start)) ? expandUse(part, next, was) : next
    }
    // A component the file already used: only the uses that weren't there before are new
    const replacedHere = new Set<number>()
    if (!local[0]) {
      const oldUses = new Map<string, number>()
      walk(old, n => { if (n.type === 'JSXElement' && tagOf(n.openingElement.name) === name) { const k = JSON.stringify(formOf(n)); oldUses.set(k, (oldUses.get(k) ?? 0) + 1) } })
      // Which of two equal uses is the old one doesn't matter: expanded or not, the file has to match somewhere, so each is tried as old first
      walk(now, n => { if (n.type === 'JSXElement' && tagOf(n.openingElement.name) === name) { const k = JSON.stringify(formOf(n)), left = oldUses.get(k) ?? 0; if (left) oldUses.set(k, left - 1); else replacedHere.add(n.start) } })
    }
    const back = expand(now.program) as Node
    // The one import it needed, and imports nothing in the file reads any more
    const names = new Set<string>()
    walk({ ...now, program: { ...now.program, body: (now.program.body as Node[]).filter(n => n.type !== 'ImportDeclaration') } } as Node, n => { if (n.type === 'Identifier' || n.type === 'JSXIdentifier') names.add(n.name) })
    const gone = new Set([...was].filter(([n, at]) => !here.has(n) && !names.has(n) && [...part.from.values()].includes(at)).map(([n]) => n))
    const strip = (body: Node[], drop: (local: string) => boolean) => body.flatMap(n => {
      if (n.type !== 'ImportDeclaration' || !n.specifiers.length) return [n]
      const specifiers = (n.specifiers as Node[]).filter(s => !drop(s.local.name))
      return specifiers.length ? [{ ...n, specifiers } as Node] : []
    })
    const a = formOf({ ...old.program, body: strip(old.program.body, n => gone.has(n)) } as Node)
    const b = formOf({ ...back, body: strip(back.body, n => n === local[0]) } as Node)
    const at = differs(a, b)
    return at === undefined ? undefined : 'something else in the file changed: ' + at
  } catch (error) { if (error instanceof NoProof) return error.message; throw error }
}
/** The first place two forms differ, in a few words, or nothing when they are the same */
export function differs(a: Form, b: Form): string | undefined {
  if (a === b) return undefined
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return short(a) + ' became ' + short(b)
    for (let i = 0; i < a.length; i++) { const d = differs(a[i], b[i]); if (d) return d }
    return undefined
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    for (const k of keys) { const d = differs((a as Record<string, Form>)[k], (b as Record<string, Form>)[k]); if (d) return d }
    return undefined
  }
  return short(a) + ' became ' + short(b)
}
const short = (f: Form) => { const t = JSON.stringify(f) ?? 'nothing'; return t.length > 120 ? t.slice(0, 117) + '...' : t }

// ---------- Places that can't be replaced, whatever they look like
// A parent that reads or changes the element it is given (Radix's asChild, cloneElement) would find a component there instead, so
// its element is left alone unless what the parent does with it is known
const known = /^(react|react-dom|next(\/.*)?|@radix-ui\/.*|radix-ui|framer-motion|motion(\/.*)?|vaul|cmdk|sonner|react-router(-dom)?|lucide-react)$/
export type Around = {
  /** Where a name in a file comes from: a package, or a file of the app */ resolve: (from: string, name: string) => string
  source: (path: string) => string | undefined
  /** React 19 passes ref as a prop; before it, a plain component loses it */ react: number; /** Next's Link before 13 changes the element it wraps */ next?: number
}
export function whyNot(element: Node, above: Node[], source: Source, imports: Map<string, string>, around: Around): string | undefined {
  const opening = element.openingElement as Node, attributes = opening.attributes as Node[]
  if (opening.typeParameters) return 'it takes a type'
  if (around.react < 19 && attributes.some(a => a.type !== 'JSXAttribute' || attrName(a) === 'ref')) return 'it holds a ref'
  if (attributes.some(a => a.type === 'JSXAttribute' && /^(children|dangerouslySetInnerHTML|asChild)$/.test(attrName(a)))) return 'its children come from a prop'
  // A spread before the look could be replaced by it; after it, it still can replace the look, as it does now
  const spread = attributes.findIndex(a => a.type !== 'JSXAttribute'), look = attributes.map(a => a.type === 'JSXAttribute' && /^(className|style)$/.test(attrName(a))).lastIndexOf(true)
  if (spread >= 0 && spread < look) return 'its props come in before its look'
  // Styles that reach an element through the file it is written in, or through a prop its own compiler reads
  if (attributes.some(a => a.type === 'JSXAttribute' && /^(css|sx|tw|styleName|jsx|class)$/.test(attrName(a)))) return 'its styles are read where it is written'
  if (/<style\s+jsx|@jsx(ImportSource|Runtime|Frag)?\s+(?!react\b|automatic\b|classic\b)\S/.test(source.text)) return 'its file styles what is written in it'
  const base = tagOf(opening.name).split('.')[0]
  // One name for two things in a file: which one a place means can't be told by its name
  if (!/^[a-z][^.]*$/.test(tagOf(opening.name)) && boundIn(above[0]).has(base)) return 'its name means two things in this file'
  if (/^[A-Z]/.test(base) || tagOf(opening.name).includes('.')) if (!imports.has(base)) return 'it is a component of this file only'
  return receiver(element, above, source, imports, around)
}
const bound = new WeakMap<Node, Set<string>>()
/** Every name a file declares itself, wherever: a parameter, a variable, a function */
function boundIn(file: Node): Set<string> {
  const had = bound.get(file)
  if (had) return had
  const out = new Set<string>()
  const names = (n: Node | null) => { if (!n) return; if (n.type === 'Identifier') out.add(n.name); else if (n.type === 'ObjectPattern') for (const p of n.properties as Node[]) names(p.type === 'RestElement' ? p.argument : p.value); else if (n.type === 'ArrayPattern') for (const e of n.elements as (Node | null)[]) names(e); else if (n.type === 'AssignmentPattern') names(n.left); else if (n.type === 'RestElement') names(n.argument) }
  walk(file, n => { if (/Function|ClassMethod|ObjectMethod/.test(n.type)) for (const p of (n.params ?? []) as Node[]) names(p); if (n.type === 'VariableDeclarator' || /^(Function|Class)(Declaration|Expression)$/.test(n.type)) names(n.id); if (n.type === 'CatchClause') names(n.param) })
  bound.set(file, out)
  return out
}
function receiver(element: Node, above: Node[], source: Source, imports: Map<string, string>, around: Around): string | undefined {
  let child: Node = element
  for (let i = above.length - 1; i >= 0; i--) {
    const n = above[i]
    switch (n.type) {
      case 'JSXExpressionContainer': case 'LogicalExpression': case 'ParenthesizedExpression': case 'TSAsExpression': case 'ArrayExpression': break
      case 'ConditionalExpression': if (n.test === child) return 'the code reads it'; break
      case 'JSXFragment': return undefined
      case 'JSXElement': return givenTo(n, source, imports, around)
      case 'JSXAttribute': return givenTo(above[i - 2], source, imports, around)
      case 'JSXOpeningElement': break
      case 'ReturnStatement': case 'BlockStatement': case 'IfStatement': case 'SwitchStatement': case 'SwitchCase': case 'TryStatement': break
      case 'ArrowFunctionExpression': case 'FunctionExpression': case 'FunctionDeclaration': case 'ClassMethod': {
        const up = above[i - 1]
        if (n.type === 'ClassMethod') return n.key.name === 'render' ? undefined : 'a function hands it on'
        const name = n.id?.name ?? (up?.type === 'VariableDeclarator' ? up.id.name : undefined)
        if (name ? /^[A-Z]/.test(name) : up?.type === 'ExportDefaultDeclaration') return undefined
        if (up?.type === 'CallExpression') {
          const callee = up.callee as Node
          if (callee.type === 'MemberExpression' && (/^(map|flatMap)$/.test(callee.property.name) || callee.property.name === 'from' && callee.object.name === 'Array')) { child = up; i--; continue }
          if (/^(memo|forwardRef)$/.test(callee.name ?? callee.property?.name ?? '')) return undefined
        }
        return 'a function hands it on'
      }
      default: return 'the code keeps it for later'
    }
    child = n
  }
  return 'the code keeps it for later'
}
function givenTo(parent: Node | undefined, source: Source, imports: Map<string, string>, around: Around): string | undefined {
  if (!parent || parent.type !== 'JSXElement') return 'the code keeps it for later'
  const tag = tagOf(parent.openingElement.name), base = tag.split('.')[0], attrs = parent.openingElement.attributes as Node[]
  if (/^[a-z]/.test(tag) && !tag.includes('.')) return undefined
  if (attrs.some(a => a.type === 'JSXAttribute' && /^(asChild|as|legacyBehavior)$/.test(attrName(a)))) return '<' + tag + '> puts its own props on it'
  const at = imports.get(base)
  if (tag === 'Fragment' || tag === 'React.Fragment') return undefined
  const [module, name] = at ? at.split(' ') : [source.path, base]
  // Radix's Slot is its child; AnimatePresence measures and keeps the ones it is given
  if (/^(Slot|Slottable|AnimatePresence)$/.test(name) || /^(Slot|Slottable)\b/.test(tag) || /react-slot$/.test(module)) return '<' + tag + '> puts its own props on it'
  return handsOn(module, name === 'default' ? undefined : name, around, new Set()) ? '<' + tag + '> may change it' : undefined
}
/** Whether a component may read or change the elements it is given. One of the app's own is read; a package is one Declar knows, or
 *  it may */
function handsOn(module: string, name: string | undefined, around: Around, seen: Set<string>): boolean {
  const text = around.source(module)
  if (text === undefined) return !known.test(module) || module === 'next/link' && (around.next ?? 13) < 13
  const key = module + ' ' + (name ?? '')
  if (seen.has(key)) return false
  seen.add(key)
  const ast = parseCode(module, text)
  if (!ast) return true
  const imports = importsOf(ast, module, around.resolve)
  // The component's own code, or the whole file when it can't be told apart
  const own = name ? (ast.program.body as Node[]).map(n => /^ExportNamed|^ExportDefault/.test(n.type) && n.declaration ? n.declaration as Node : n).find(n => n.id?.name === name || n.type === 'VariableDeclaration' && (n.declarations as Node[]).some(v => v.id.name === name)) : undefined
  // A re-export: the file it comes from
  if (name && !own) for (const n of ast.program.body as Node[]) if (/^Export(Named|All)Declaration$/.test(n.type) && n.source && (n.type === 'ExportAllDeclaration' || (n.specifiers as Node[]).some(s => s.exported.name === name))) return handsOn(around.resolve(module, n.source.value), name, around, seen)
  const code = own ? text.slice(own.start, own.end) : text
  // A helper beside it may do the reading, so the whole file counts
  if (/\b(cloneElement|isValidElement|createElement)\b|\bChildren\s*\.|(?<!\bthis)(\?\.|\.)\s*props\b|\.type\s*[!=]==?\s*(['"](a|button|input|div|span|li|option|img|svg|label)['"]|[A-Z])/.test(text)) return true
  // Reading its children, or giving them to a function
  if (/\bchildren\s*(\?\.|\.|\[)/.test(code)) return true
  // Slot takes the place of the tag only when the use says asChild, which is looked at there
  if (/\bSlot(table)?\b/.test(code) && !/\basChild\s*\?/.test(code)) return true
  let hands = false
  walk(own ?? ast, n => {
    if (n.type === 'JSXAttribute' && attrName(n) === 'asChild' || n.type === 'CallExpression' && (n.arguments as Node[]).some(a => a.type === 'Identifier' && a.name === 'children' || a.type === 'MemberExpression' && a.property.name === 'children')) hands = true
    if (hands || n.type !== 'JSXElement' && !(n.type === 'VariableDeclarator' && n.init?.type === 'MemberExpression')) return
    if (n.type === 'VariableDeclarator') { const from = imports.get(tagRoot(n.init)); if (from && around.source(from.split(' ')[0]) === undefined && !known.test(from.split(' ')[0])) hands = true; return }
    const base = tagOf(n.openingElement.name).split('.')[0], from = imports.get(base)
    // Only the ones that are handed the children on
    if (!from || !/\{\s*children\s*\}|\{\s*\.\.\./.test(text.slice(n.start, n.end))) return
    const [m, as] = from.split(' ')
    if (handsOn(m, as === 'default' || as === '*' ? undefined : as, around, seen)) hands = true
  })
  return hands
}
const tagRoot = (n: Node): string => n.type === 'MemberExpression' ? tagRoot(n.object) : n.name ?? ''

/** The elements an expression can draw at its place in the tree: through conditions, lists, fragments and map() */
function drawn(n: Node | null | undefined): Node[] {
  if (!n) return []
  switch (n.type) {
    case 'JSXElement': return [n]
    case 'JSXFragment': return (n.children as Node[]).flatMap(drawn)
    case 'JSXExpressionContainer': case 'ParenthesizedExpression': case 'TSAsExpression': case 'TSNonNullExpression': case 'TSSatisfiesExpression': return drawn(n.expression)
    case 'ConditionalExpression': return [...drawn(n.consequent), ...drawn(n.alternate)]
    case 'LogicalExpression': return [...drawn(n.left), ...drawn(n.right)]
    case 'ArrayExpression': return (n.elements as (Node | null)[]).flatMap(drawn)
    case 'CallExpression': return (n.arguments as Node[]).flatMap(a => /Function/.test(a.type) ? returned(a) : drawn(a))
    default: return []
  }
}
const returns = new WeakMap<Node, Node[]>()
/** The elements a function can return */
function returned(fn: Node): Node[] {
  const had = returns.get(fn)
  if (had) return had
  const out: Node[] = [], body = fn.body as Node
  const read = (n: Node) => { if (/Function|ClassMethod/.test(n.type)) return; if (n.type === 'ReturnStatement') { out.push(...drawn(n.argument)); return } for (const c of childrenOf(n)) read(c) }
  if (body.type === 'BlockStatement') read(body); else out.push(...drawn(body))
  returns.set(fn, out)
  return out
}
/** The elements React could reuse for this one: at the same place, under the same tags, in another branch or another return of the
 *  same component. When only one of them became a component, React would rebuild it where it used to keep it, and lose its focus,
 *  what was typed in it, and the state of everything inside. A place that only might be the same counts */
export function swapsWith(element: Node, above: Node[]): Node[] {
  const out = new Set<Node>(), path = [tagOf(element.openingElement.name)]
  let root = element
  const compare = (candidates: Node[]) => {
    for (const other of candidates) {
      if (other === root) continue
      let level = [other]
      for (const [i, tag] of path.entries()) level = (i ? level.flatMap(n => (n.children as Node[]).flatMap(drawn)) : level).filter(n => tagOf(n.openingElement.name) === tag)
      for (const n of level) if (n !== element) out.add(n)
    }
  }
  for (let i = above.length - 1; i >= 0; i--) {
    const n = above[i]
    if (n.type === 'JSXElement') { path.unshift(tagOf(n.openingElement.name)); root = n }
    else if (n.type === 'JSXExpressionContainer') compare(drawn(n.expression))
    else if (/Function|ClassMethod/.test(n.type)) {
      // A function given to map() draws at the place of the call; any other is a component's own
      const up = above[i - 1]
      if (up?.type === 'CallExpression' && up.callee.type === 'MemberExpression') continue
      compare(returned(n)); break
    }
  }
  return [...out]
}
