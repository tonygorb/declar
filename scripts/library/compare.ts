// Compares DTCG documents value by value (D072 round trips): a tree flattened by path, and a resolver document per mode.
type Flat = Record<string, Record<string, unknown>>
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
// A DTCG tree, flat: each token by path with $type (inherited), $value, $description, $deprecated, $extensions; each group's own words
export function flatten(node: Record<string, unknown>, into: Flat = {}, path: string[] = [], type?: unknown): Flat {
  const own = node.$type ?? type
  if ('$value' in node) {
    into[path.join('.')] = Object.fromEntries(Object.entries({ $type: own, $value: node.$value, $description: node.$description, $deprecated: node.$deprecated, $extensions: node.$extensions }).filter(([, v]) => v !== undefined))
    return into
  }
  const group = Object.fromEntries(['$description', '$deprecated', '$extensions'].filter(key => key in node).map(key => [key, node[key]]))
  if (path.length && Object.keys(group).length) into['group:' + path.join('.')] = group
  // A group's own token is its $root (DTCG 2025.10)
  for (const [key, child] of Object.entries(node)) if ((key === '$root' || !key.startsWith('$')) && isObject(child)) flatten(child, into, key === '$root' ? path : [...path, key], own)
  return into
}
// Every mode of a resolver document: the set, then each context's overrides of values
export function modes(doc: Record<string, unknown>) {
  const sets = doc.sets as Record<string, { sources: Record<string, unknown>[] }>
  const base: Flat = {}
  for (const set of Object.values(sets)) for (const source of set.sources) flatten(source, base)
  const modifier = Object.values(doc.modifiers as Record<string, { contexts: Record<string, Record<string, unknown>[]> }>)[0]
  return Object.fromEntries(Object.entries(modifier.contexts).map(([mode, sources]) => {
    const values = structuredClone(base)
    for (const source of sources) for (const [key, entry] of Object.entries(flatten(source))) values[key] = { ...values[key], $value: entry.$value }
    return [mode, values]
  }))
}


// Key order in a JSON object isn't data
const canon = (value: unknown): unknown => Array.isArray(value) ? value.map(canon) : isObject(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canon(value[key])])) : value
const differing = (before: Flat, after: Flat) => Object.keys(before).filter(key => JSON.stringify(canon(after[key])) !== JSON.stringify(canon(before[key]))).length
/** The differences between the source document and Declar's export of what it read (the receipt's "differences on the round
 *  trip", D072 PRD section 4): per mode for a resolver document (Declar writes one back), else the tree (Declar's .tokens.json) */
export function roundTripDifferences(doc: Record<string, unknown>, written: { resolver: string; dtcg: string }) {
  if (doc.modifiers) {
    const before = modes(doc), after = modes(JSON.parse(written.resolver))
    return Object.keys(before).reduce((n, mode) => n + (after[mode] ? differing(before[mode], after[mode]) : Object.keys(before[mode]).length), 0)
  }
  return differing(flatten(doc), flatten(JSON.parse(written.dtcg)))
}
