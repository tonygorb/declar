// Repeated markup that never became a component, found in the parsed code (component cleanup, 23 Dec). A look is an element's tag
// with the attributes that dress it, written as fixed values: its classes and its style. Copies of one look are only listed here
// with what each one says and does. What they are for is judged by the person's own agent, never by the look (a red Delete and a
// red Sale button match, and mean different things). shared/part-proof.ts holds what makes replacing them safe.
import { parse } from '@babel/parser'

export type Source = { path: string; text: string }
// Babel's nodes, read by shape: every node has a type and a place in the text
export type Node = { type: string; start: number; end: number; loc: { start: { line: number } }; [key: string]: any }

export function parseCode(path: string, text: string): Node | undefined {
  try {
    const ts = /\.tsx?$/.test(path)
    return parse(text, { sourceType: 'module', plugins: ['jsx', ...(ts ? ['typescript' as const] : [])] }) as unknown as Node
  } catch { return undefined }
}
/** A file that may hold markup: by its ending, and a .js file, where many apps keep their screens, by what is written in it. Most .js
 *  files hold none, so only the ones that may are parsed */
export const holdsMarkup = ({ path, text }: Source) => /\.[jt]sx$/.test(path) || /\.js$/.test(path) && /<\/[A-Za-z>]|\/>/.test(text)
const isNode = (value: unknown): value is Node => !!value && typeof value === 'object' && typeof (value as Node).type === 'string'
export const childrenOf = (node: Node): Node[] => Object.entries(node).flatMap(([key, value]) => key === 'loc' || /omments$/.test(key) ? [] : Array.isArray(value) ? value.filter(isNode) : isNode(value) ? [value] : [])

/** Every node of a file with the nodes above it, outermost first */
export function walk(node: Node, visit: (node: Node, above: Node[]) => void, above: Node[] = []) {
  visit(node, above)
  const next = [...above, node]
  for (const child of childrenOf(node)) walk(child, visit, next)
}
export const tagOf = (name: Node): string => name.type === 'JSXMemberExpression' ? tagOf(name.object) + '.' + tagOf(name.property) : name.type === 'JSXNamespacedName' ? name.namespace.name + ':' + name.name.name : name.name

/** A value written out whole: a string, number, or an object or list of them. Nothing in it is read from the code around it, so it
 *  means the same in another file */
export function fixed(node: Node | null | undefined): unknown {
  const none = undefined
  if (!node) return true
  switch (node.type) {
    case 'JSXExpressionContainer': return fixed(node.expression)
    case 'StringLiteral': case 'NumericLiteral': case 'BooleanLiteral': return node.value
    case 'TemplateLiteral': return node.expressions.length ? none : node.quasis[0].value.cooked
    case 'UnaryExpression': { const n = fixed(node.argument); return node.operator === '-' && typeof n === 'number' ? -n : none }
    case 'ArrayExpression': { const items = node.elements.map((e: Node | null) => e ? fixed(e) : none); return items.includes(none) ? none : items }
    case 'ObjectExpression': {
      const out: [string, unknown][] = []
      for (const p of node.properties as Node[]) {
        if (p.type !== 'ObjectProperty' || p.computed || p.shorthand) return none
        const value = fixed(p.value)
        if (value === none) return none
        out.push([p.key.name ?? String(p.key.value), value])
      }
      return Object.fromEntries(out)
    }
    default: return none
  }
}
/** Classes as written, whatever space is between them. Their order stays: a component that merges classes, and a rule like
 *  [class^="icon-"], read it */
export const classList = (value: string) => value.trim().replace(/\s+/g, ' ')

export type Copy = {
  file: string; line: number; /** Where it starts in the file: two can share a line */ at: number
  /** What the element says: its text, or its label for a screen reader */ says: string
  /** What it does: onClick={remove}, href="/pricing" */ does: string
  /** The component it is written in */ in: string
  /** Why Declar leaves this one alone */ blocked?: string
}
export type Look = { id: string; tag: string; className: string; style?: Record<string, unknown>; copies: Copy[] }

export const attrsOf = (opening: Node): Map<string, Node | null> | undefined => {
  const out = new Map<string, Node | null>()
  for (const a of opening.attributes as Node[]) {
    if (a.type !== 'JSXAttribute') continue
    const name = tagOf(a.name)
    if (out.has(name)) return undefined
    out.set(name, a.value)
  }
  return out
}
const oneLine = (text: string, max = 90) => { const t = text.replace(/\s+/g, ' ').trim(); return t.length > max ? t.slice(0, max - 1) + '…' : t }
/** The words in an element, as a person reads them; an expression is given as written */
export function wordsOf(node: Node, text: string): string {
  if (node.type === 'JSXText') return node.value.replace(/\s+/g, ' ')
  if (node.type === 'StringLiteral') return node.value
  if (node.type === 'JSXExpressionContainer') return node.expression.type === 'JSXEmptyExpression' ? '' : node.expression.type === 'StringLiteral' ? node.expression.value : '{' + oneLine(text.slice(node.expression.start, node.expression.end), 40) + '}'
  if (node.type === 'JSXElement' || node.type === 'JSXFragment') return (node.children as Node[]).map(c => wordsOf(c, text)).join(' ')
  return ''
}
const lookAttrs = new Set(['className', 'class', 'style'])
/** The component (or function) an element is written in */
const homeOf = (above: Node[]) => {
  for (let i = above.length - 1; i >= 0; i--) {
    const n = above[i]
    if (n.type === 'FunctionDeclaration' && n.id) return n.id.name as string
    if (/^(Arrow)?Function(Expression)?$/.test(n.type) || n.type === 'ArrowFunctionExpression') for (let j = i - 1; j >= Math.max(0, i - 3); j--) if (above[j].type === 'VariableDeclarator') return above[j].id.name ?? ''
    if (n.type === 'ClassDeclaration' && n.id) return n.id.name
  }
  return ''
}

/** The looks written more than once, the most copied first. `blocked` says why a place can't be replaced (part-proof.ts) */
export function repeatedLooks(sources: Source[], blockedOf: (element: Node, above: Node[], source: Source, ast: Node) => string | undefined = () => undefined,
  /** Where a component's name comes from: two files' <Check> can be two different icons */ originOf: (name: string, source: Source, ast: Node) => string = () => ''): { looks: Look[]; unread: string[]; elements: number } {
  const looks = new Map<string, Look>(), unread: string[] = []
  let elements = 0
  for (const source of sources) {
    if (!holdsMarkup(source)) continue
    const ast = parseCode(source.path, source.text)
    if (!ast) { unread.push(source.path); continue }
    walk(ast, (node, above) => {
      if (node.type !== 'JSXElement') return
      elements++
      const opening = node.openingElement as Node, attrs = attrsOf(opening), tag = tagOf(opening.name)
      if (!attrs) return
      const cls = attrs.has('className') ? fixed(attrs.get('className')) : '', style = attrs.has('style') ? fixed(attrs.get('style')) : undefined
      if (typeof cls !== 'string' || attrs.has('style') && (style === undefined || typeof style !== 'object')) return
      const className = classList(cls)
      // Tailwind reads the letters in the file, not what they stand for: a class written with an escape stays where it is
      if (className && className !== classList(source.text.slice(attrs.get('className')!.start, attrs.get('className')!.end).replace(/^\{\s*|\s*\}$/g, '').slice(1, -1))) return
      if (!className && !style) return
      const key = JSON.stringify([tag, /^[a-z][^.]*$/.test(tag) ? '' : originOf(tag.split('.')[0], source, ast), className, style ?? null])
      const src = (v: Node | null | undefined) => v ? source.text.slice(v.start, v.end) : ''
      const label = ['aria-label', 'title', 'placeholder', 'alt'].map(n => attrs.get(n)).find(Boolean)
      const says = oneLine(wordsOf(node, source.text)) || (label ? oneLine(src(label).replace(/^\{?["']|["']\}?$/g, '')) : '')
      const does = [...attrs].filter(([name]) => !lookAttrs.has(name) && /^(on[A-Z]|href$|to$|type$|role$|htmlFor$|name$)/.test(name)).map(([name, value]) => name + (value ? '=' + oneLine(src(value), 60) : '')).join(' ')
      const blocked = blockedOf(node, above, source, ast)
      const copy: Copy = { file: source.path, line: node.loc.start.line, at: node.start, says, does, in: homeOf(above), ...(blocked ? { blocked } : {}) }
      const look = looks.get(key)
      if (look) look.copies.push(copy); else looks.set(key, { id: '', tag, className, ...(style ? { style: style as Record<string, unknown> } : {}), copies: [copy] })
    })
  }
  return { looks: [...looks.values()].filter(l => l.copies.length > 1).sort((a, b) => b.copies.length - a.copies.length), unread, elements }
}
