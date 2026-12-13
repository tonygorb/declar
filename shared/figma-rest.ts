// Figma variables as the REST API or a plugin exporter writes them (figma/sds scripts/tokens/fromFigma.mjs, "SDS Token
// Generator"): one group per collection, keyed "@" + the collection's key, with $extensions[<namespace>] = { figmaId, modes };
// each variable's $value is its first mode's value and $extensions[<namespace>].modes holds every mode's; an alias names its
// target by collection and Figma name ("{@color_primitives.White.1000}"), while the target's key is that name made safe
// ("white"/"1000"). D072: read whole, written back the same way.
import { keptReasons, type System } from './system.ts'
import { isAlias as isRef } from './tokens.ts'

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)
// A key that would reach an object's prototype is never walked into or written (a file is untrusted input)
const unsafe = (key: string) => key === '__proto__' || key === 'constructor' || key === 'prototype'
/** Sets a value at a path in a tree of prototype-free objects */
function setAt(tree: Json, path: string[], value: unknown) {
  if (path.some(unsafe)) return
  let at = tree
  for (const part of path.slice(0, -1)) at = (Object.hasOwn(at, part) && isObject(at[part]) ? at[part] : (at[part] = Object.create(null))) as Json
  at[path[path.length - 1]] = value
}

// The exporter's own rule for a key from a Figma name segment (fromFigma.mjs: split on non-alphanumerics, join with "-", lower case)
const safe = (segment: string) => segment.split(/[^\da-zA-Z]+/).join('-').toLowerCase()

/** The namespace a collection's $extensions use for Figma's data, when the group is one exported collection. */
function namespaceOf(group: unknown) {
  if (!isObject(group) || !isObject(group.$extensions)) return undefined
  return Object.entries(group.$extensions).find(([, value]) => isObject(value) && Array.isArray(value.modes) && value.modes.every(mode => typeof mode === 'string'))?.[0]
}

/** True for a file whose top-level groups are all exported collections ("@name" with a namespace that lists modes). */
export function isFigmaRest(input: unknown) {
  if (!isObject(input)) return false
  const groups = Object.entries(input).filter(([key]) => !key.startsWith('$'))
  if (groups.some(([key]) => unsafe(key.slice(1)))) return false
  return groups.length > 0 && groups.every(([key, group]) => key.startsWith('@') && !!namespaceOf(group))
}

type Variable = { path: string[]; node: Json }
function variablesOf(group: Json) {
  const found: Variable[] = []
  const walk = (node: Json, path: string[]) => {
    if ('$value' in node) { found.push({ path, node }); return }
    for (const [key, child] of Object.entries(node)) if (!key.startsWith('$') && !unsafe(key) && isObject(child)) walk(child, [...path, key])
  }
  walk(group, [])
  return found
}

/**
 * The file as a DTCG resolver document: every collection's variables in one set with their first mode's values, the collection
 * with the most variables in several modes as the modes, and any other collection with modes as a setting (D075) of its own.
 * `names` holds each alias target's Figma name as the file writes it ("White/1000"), the name Declar shows and writes back.
 */
export function figmaRestToResolver(input: Json, name: string) {
  const issues: string[] = []
  const names: Record<string, string> = {}
  // Variables with a value that points at a variable the file doesn't have (sds: "Brand B/800")
  const missing = new Set<string>()
  let current = ''
  const collections = Object.entries(input).filter(([key]) => !key.startsWith('$')).map(([key, group]) => {
    const namespace = namespaceOf(group)!
    const own = (group as Json).$extensions as Json
    return { key, id: key.slice(1), namespace, modes: (own[namespace] as { modes: string[] }).modes, group: group as Json, variables: variablesOf(group as Json) }
  })
  const ids = new Set(collections.map(c => c.id))
  const known = new Set(collections.flatMap(c => c.variables.map(variable => [c.id, ...variable.path].join('.'))))
  // An alias as Declar writes it: the target's collection and its key
  const alias = (value: unknown) => {
    if (typeof value !== 'string') return value
    const match = /^\{@([^.{}]+)\.([^{}]+)\}$/.exec(value)
    if (!match) return value
    // A target that isn't in the file (sds: "Brand B" in brand_b_light) stays exactly as written, kept with why
    const target = match[1] + '.' + match[2].split('.').map(safe).join('.')
    if (!ids.has(match[1]) || !known.has(target)) { missing.add(current); return value }
    names[target] = match[2].split('.').join('/')
    return '{' + target + '}'
  }
  const node = (variable: Variable, namespace: string, value: unknown, words: boolean): Json => {
    const { $type, $description, $extensions } = variable.node
    const ext = isObject($extensions) ? $extensions : {}
    const figma = isObject(ext[namespace]) ? Object.fromEntries(Object.entries(ext[namespace] as Json).filter(([key]) => key !== 'modes')) : undefined
    const extensions = { ...ext, ...(figma ? { [namespace]: figma } : {}) }
    return { ...($type !== undefined ? { $type } : {}), $value: alias(value), ...(words && $description !== undefined ? { $description } : {}), ...(words && Object.keys(extensions).length ? { $extensions: extensions } : {}) }
  }
  const valueIn = (variable: Variable, namespace: string, mode: string) => {
    const modes = isObject(variable.node.$extensions) && isObject(variable.node.$extensions[namespace]) ? (variable.node.$extensions[namespace] as Json).modes : undefined
    return isObject(modes) && Object.hasOwn(modes, mode) ? modes[mode] : variable.node.$value
  }
  const put = setAt
  // One set: each collection a group with its own $extensions, each variable in its first mode with its own words
  const tree: Json = Object.create(null)
  for (const c of collections) {
    tree[c.id] = { $extensions: c.group.$extensions }
    for (const variable of c.variables) { current = [c.id, ...variable.path].join('.'); put(tree, [c.id, ...variable.path], node(variable, c.namespace, valueIn(variable, c.namespace, c.modes[0]), true)) }
  }
  // The collections with modes: the one with the most variables is the modes, the others are settings
  const moded = collections.filter(c => c.modes.length > 1).sort((a, b) => b.variables.length - a.variables.length)
  const modifiers: Json = {}
  const order: Json[] = [{ $ref: '#/sets/tokens' }]
  for (const [index, c] of moded.entries()) {
    const label = index === 0 ? 'mode' : c.id
    const contexts = Object.fromEntries(c.modes.map((mode, i) => {
      // The modes' first is the set itself; a setting states every context's values, as the file does
      if (i === 0 && index === 0) return [mode, []]
      const values: Json = Object.create(null)
      for (const variable of c.variables) { current = [c.id, ...variable.path].join('.'); put(values, [c.id, ...variable.path], node(variable, c.namespace, valueIn(variable, c.namespace, mode), false)) }
      return [mode, [values]]
    }))
    modifiers[label] = { contexts, default: c.modes[0] }
    order.push({ $ref: '#/modifiers/' + label })
  }
  const document = {
    $schema: 'https://www.designtokens.org/schemas/2025.10/resolver.json', version: '2025.10', name,
    sets: { tokens: { sources: [tree] } }, ...(moded.length ? { modifiers } : {}), resolutionOrder: order
  }
  const named = collections.map(c => ({ name: c.id, named: true, modes: c.modes, variables: c.variables.length }))
  return { document, names, missing, collections: named, issues, count: collections.reduce((sum, c) => sum + c.variables.length, 0) }
}

type Imported = { tokens: System['tokens']; unread?: System['unread'] }
/** After the import: each alias target's Figma name, and why a value pointing outside the file is kept as written */
export function afterRest(result: Imported, out: { names: Record<string, string>; missing: Set<string> }) {
  for (const [id, name] of Object.entries(out.names)) { const item = result.tokens[id] ?? result.unread?.[id]; if (item && !item.name) item.name = name }
  for (const id of out.missing) { const item = result.unread?.[id]; if (item) item.reason = keptReasons.missing }
}

// ---------- Written back the way the exporter writes it
const hex2 = (n: number) => Math.round(n * 255).toString(16).padStart(2, '0')
function written(value: unknown, system: System): unknown {
  if (typeof value === 'string' && isRef(value)) {
    const target = value.slice(1, -1), [collection] = target.split('.')
    const item = system.tokens[target] ?? system.unread?.[target]
    return '{@' + collection + '.' + (item?.name ?? target.slice(collection.length + 1).split('.').join('/')).split('/').join('.') + '}'
  }
  if (isObject(value) && value.colorSpace === 'srgb' && Array.isArray(value.components)) {
    const [r, g, b] = value.components as number[]
    return '#' + [r, g, b].map(hex2).join('') + (typeof value.alpha === 'number' && value.alpha !== 1 ? hex2(value.alpha) : '')
  }
  return value
}

/** The system as the exporter's file: each collection a "@" group with every variable's value in each of its modes. */
export function writeFigmaRest(system: System) {
  const out: Json = Object.create(null)
  const settings = system.settings ?? {}
  for (const [group, meta] of Object.entries(system.groups ?? {})) {
    const extensions = meta.extensions
    const namespace = namespaceOf({ $extensions: extensions })
    if (group.includes('.') || unsafe(group) || !extensions || !namespace) continue
    const modes = ((extensions[namespace] as Json).modes as string[])
    const setting = settings[group]
    const collection: Json = Object.assign(Object.create(null), { $extensions: extensions })
    // A token's modes kept as written (D091 edge) are written back verbatim, in its own node
    for (const [id, item] of [...Object.entries(system.tokens), ...Object.entries(system.unread ?? {}).filter(([id]) => !Object.hasOwn(system.tokens, id))]) {
      if (!id.startsWith(group + '.')) continue
      const part = Object.hasOwn(system.tokens, id) ? system.unread?.[id]?.modes : undefined
      const valueIn = (mode: string, index: number) => {
        if (setting) return index === 0 ? item.value : setting.contexts[mode]?.values[id]?.$value ?? item.value
        if (index === 0) return item.value
        if (part && Object.hasOwn(part, mode)) return part[mode]
        return item.modes && Object.hasOwn(item.modes, mode) ? (item.modes as Json)[mode] : item.value
      }
      const ext = (item.extensions ?? {}) as Json
      const node: Json = {
        $type: item.type, $value: written(valueIn(modes[0], 0), system), $description: item.description ?? '',
        $extensions: { ...ext, [namespace]: { ...(ext[namespace] as Json | undefined), modes: Object.fromEntries(modes.map((mode, index) => [mode, written(valueIn(mode, index), system)])) } }
      }
      setAt(collection, id.slice(group.length + 1).split('.'), node)
    }
    out['@' + group] = collection
  }
  return JSON.stringify(out, null, 2) + '\n'
}
