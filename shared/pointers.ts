// DTCG 2025.10 JSON-pointer references inside a value: {"colorSpace": {"$ref": "#/gray/50/$value/colorSpace"}, "alpha": 0.5}
// (Carbon's themes). Each $ref is read from the same document (a resolver's sets and its context, its files already
// brought inline); its own fields beside $ref are merged over what it points at. Guards: same-document pointers only (never
// a URL or a file), cycles stop, depth 32 at most, ~1 and ~0 unescaped per RFC 6901, and no path through __proto__,
// constructor or prototype.
const banned = new Set(['__proto__', 'constructor', 'prototype'])
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
export const maxDepth = 32

/** Whether a value holds a $ref anywhere */
export function hasRef(value: unknown, depth = 0): boolean {
  if (depth > maxDepth) return false
  if (Array.isArray(value)) return value.some(item => hasRef(item, depth + 1))
  if (!isObject(value)) return false
  return typeof value.$ref === 'string' || Object.values(value).some(item => hasRef(item, depth + 1))
}

/** A pointer's path, unescaped (RFC 6901: ~1 is /, then ~0 is ~); undefined for anything but a same-document pointer */
export function pointerPath(ref: string): string[] | undefined {
  if (ref === '#') return []
  if (!ref.startsWith('#/')) return undefined
  return ref.slice(2).split('/').map(part => part.replace(/~1/g, '/').replace(/~0/g, '~'))
}

/** The value with every $ref read from `root`, or why it couldn't be */
export function resolvePointers(value: unknown, root: unknown): { value: unknown } | { error: string } {
  const walk = (node: unknown, trail: string[], depth: number): unknown => {
    if (depth > maxDepth) throw new Error('it points more than ' + maxDepth + ' levels deep')
    if (Array.isArray(node)) return node.map(item => walk(item, trail, depth + 1))
    if (!isObject(node)) return node
    if (typeof node.$ref === 'string') {
      const ref = node.$ref
      const path = pointerPath(ref)
      if (!path) throw new Error(ref + ' is not a pointer into this document')
      if (path.some(part => banned.has(part))) throw new Error(ref + ' points through a name Declar never follows')
      if (trail.includes(ref)) throw new Error(ref + ' points back at itself')
      let at: unknown = root
      for (const part of path) {
        if (Array.isArray(at) && /^(0|[1-9]\d*)$/.test(part) && Number(part) < at.length) at = at[Number(part)]
        else if (isObject(at) && Object.hasOwn(at, part)) at = at[part]
        else throw new Error(ref + ' points at nothing')
      }
      const target = walk(at, [...trail, ref], depth + 1)
      const own = Object.entries(node).filter(([key]) => key !== '$ref' && !banned.has(key))
      if (!own.length) return target
      if (!isObject(target)) throw new Error(ref + ' has fields of its own beside a value that is not an object')
      return Object.fromEntries([...Object.entries(target), ...own.map(([key, item]) => [key, walk(item, trail, depth + 1)] as const)])
    }
    return Object.fromEntries(Object.entries(node).filter(([key]) => !banned.has(key)).map(([key, item]) => [key, walk(item, trail, depth + 1)]))
  }
  try { return { value: walk(value, [], 0) } } catch (error) { return { error: (error as Error).message } }
}

/** The sources of a resolver as one document, later ones over earlier ones, for pointers to read from */
export function mergeDocuments(documents: unknown[]): Record<string, unknown> {
  const merge = (into: Record<string, unknown>, from: unknown, depth: number) => {
    if (!isObject(from) || depth > maxDepth) return
    for (const [key, value] of Object.entries(from)) {
      if (banned.has(key)) continue
      if (isObject(value) && isObject(into[key])) merge(into[key] as Record<string, unknown>, value, depth + 1)
      else into[key] = isObject(value) ? merge2(value, depth + 1) : value
    }
  }
  const merge2 = (value: Record<string, unknown>, depth: number) => { const copy: Record<string, unknown> = {}; merge(copy, value, depth); return copy }
  const root: Record<string, unknown> = {}
  for (const document of documents) merge(root, document, 0)
  return root
}
