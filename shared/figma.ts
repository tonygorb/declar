// Import from Figma or a tokens file (D019, D029, D043). Reads, on this computer, what a person drops on the composer:
// - Figma's own variables export: the Variables modal's "Export modes" writes one <mode>.tokens.json per mode of a collection
//   (zipped as <collection>.zip), a DTCG dialect with Figma's keys under $extensions["com.figma.*"]. Same-collection aliases are
//   "{group.name}"; an alias into another collection is the resolved value plus com.figma.aliasData naming the target.
// - A loose tokens file: DTCG 2025.10 (a file or a resolver document), a Tokens Studio export, or Adobe Spectrum's token format.
// Everything becomes Declar tokens with modes, aliases kept as aliases where their target came in too.
import { cssName, emptySystem, keptReasons, modeName, resolveToken, settingSchema, tokenSchema, validateSystem, valueIn, importTokens, type System, type Token, keptWhole } from './system.ts'
import { isAlias, referencesIn, valueText, type TokenType } from './tokens.ts'
import { tokensFormat, tokensStudioToDtcg } from './tokens-file.ts'
import { afterRest, figmaRestToResolver, isFigmaRest } from './figma-rest.ts'
import { readColor, readValue } from './css-tokens.ts'

/** One JSON file; `from` names the zip or folder it came in, when it came in one. */
export type TokenFile = { name: string; text: string; collection?: string; from?: string }
export type Read = {
  kind: 'figma' | 'tokens'
  format: string
  title: string
  modes: string[]
  tokens: System['tokens']
  // D072: values kept as written, and the source's groups' own words and flags
  unread?: System['unread']
  /** The file's own order of its tokens (D072) */
  order?: string[]
  meta?: System['groups']
  /** Each further collection's modes, as a setting (D075) */
  settings?: System['settings']
  groups: [string, string[]][]
  hidden: string[]
  deprecated: number
  variables: number
  skipped: { what: string; count: number }[]
  collections: { name: string; named: boolean; modes: string[]; variables: number }[]
  issues: string[]
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)
const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)
const list = (items: string[]) => items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1] : items[0] ?? ''
const base = (name: string) => name.split('/').pop()!.replace(/\.tokens(?: \(\d+\))?\.json$/i, '').replace(/\.json$/i, '')
const capital = (mode: string) => mode === mode.toLowerCase() ? mode[0].toUpperCase() + mode.slice(1) : mode

/** A Figma export when a file root names its mode or a token carries a Figma variable id. */
export function isFigmaExport(input: unknown) {
  if (!isObject(input)) return false
  if (isObject(input.$extensions) && typeof input.$extensions['com.figma.modeName'] === 'string') return true
  let found = false
  const walk = (node: unknown, depth: number) => {
    if (found || !isObject(node) || depth > 12) return
    if ('$value' in node) { found = isObject(node.$extensions) && typeof node.$extensions['com.figma.variableId'] === 'string'; return }
    for (const [key, child] of Object.entries(node)) if (key !== '$extensions') walk(child, depth + 1)
  }
  walk(input, 0)
  return found
}

/** Adobe Spectrum's own format: a flat map of names to { $schema, value } or { sets: { light, dark, … } }. */
export function isSpectrum(input: unknown) {
  if (!isObject(input)) return false
  const entries = Object.values(input).filter(isObject)
  return entries.length > 0 && entries.slice(0, 20).every(entry => typeof entry.$schema === 'string' && /spectrum/.test(entry.$schema) && ('value' in entry || isObject(entry.sets)))
}

// ---------- Figma's variables export
type FigmaVar = { path: string[]; type: string; scopes: string[]; hidden: boolean; description: string; values: Map<string, Json>; id?: string }
type Collection = { name: string; named: boolean; hint?: string; modes: string[]; vars: Map<string, FigmaVar>; ids: Map<string, string> }

const geometric = new Set(['CORNER_RADIUS', 'WIDTH_HEIGHT', 'GAP', 'STROKE_FLOAT', 'FONT_SIZE', 'LINE_HEIGHT', 'LETTER_SPACING', 'PARAGRAPH_SPACING', 'PARAGRAPH_INDENT', 'EFFECT_FLOAT'])
const weightScopes = new Set(['FONT_WEIGHT', 'FONT_STYLE'])

function walkExport(doc: Json, visit: (path: string[], node: Json) => void) {
  const walk = (node: Json, path: string[]) => {
    if ('$value' in node) return visit(path.filter(part => part !== '$root'), node)
    for (const [key, child] of Object.entries(node)) if ((!key.startsWith('$') || key === '$root') && isObject(child)) walk(child, [...path, key])
  }
  walk(doc, [])
}

/** The Declar type a Figma variable becomes, or undefined when Declar does not hold that kind of value. */
function declarType(v: FigmaVar): TokenType | undefined {
  const scopes = v.scopes
  if (v.type === 'color') return 'color'
  if (v.type === 'duration') return 'duration'
  if (v.type === 'number') {
    if (scopes.length && scopes.every(scope => geometric.has(scope))) return 'dimension'
    if (scopes.length && scopes.every(scope => weightScopes.has(scope))) return 'fontWeight'
    return 'number'
  }
  if (v.type === 'string' && scopes.includes('FONT_FAMILY')) return 'fontFamily'
  if (v.type === 'string' || v.type === 'easing') {
    for (const node of v.values.values()) {
      if (typeof node.$value !== 'string' || isAlias(node.$value)) continue
      const read = readValue(node.$value)
      if ('type' in read && ['color', 'dimension', 'shadow', 'cubicBezier', 'duration', 'typography'].includes(read.type)) return read.type as TokenType
      return undefined
    }
  }
  return undefined
}

function literal(type: TokenType, raw: unknown): unknown {
  if (type === 'color' && isObject(raw) && typeof raw.colorSpace === 'string' && Array.isArray(raw.components)) {
    const components = raw.components.map(part => typeof part === 'number' ? Number(part.toFixed(6)) : part)
    const alpha = typeof raw.alpha === 'number' && raw.alpha < 1 ? Number(raw.alpha.toFixed(6)) : undefined
    return { colorSpace: raw.colorSpace, components, ...(alpha !== undefined ? { alpha } : {}), ...(typeof raw.hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.hex) ? { hex: raw.hex.toUpperCase() } : {}) }
  }
  if (type === 'dimension' && typeof raw === 'number') return { value: Number(raw.toFixed(4)), unit: 'px' }
  if ((type === 'number' || type === 'fontWeight') && typeof raw === 'number') return Number(raw.toFixed(4))
  if (type === 'duration' && isObject(raw)) return raw
  if (type === 'fontFamily' && typeof raw === 'string') return raw
  if (typeof raw === 'string') { const read = readValue(raw); if ('type' in read && read.type === type) return read.value }
  return undefined
}

/** A collection's name as a setting's name (D075), when Declar can use it */
const settingName = (name: string) => /^[A-Za-z0-9][\w -]{0,79}$/.test(name) ? name : undefined
/** True when Declar writes a read value back exactly as the source wrote it */
function written(type: TokenType, raw: unknown, value: unknown): boolean {
  if (type === 'color' && isObject(raw) && isObject(value)) {
    const a = raw.components as unknown[], b = value.components as unknown[]
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((part, i) => part === b[i]) && (raw.alpha ?? 1) === (value.alpha ?? 1)
  }
  if (typeof raw === 'number') return isObject(value) ? value.value === raw : value === raw
  if (typeof raw === 'string') return typeof value === 'string' ? value === raw : valueText(type, value, key => '{' + key + '}', true) === raw
  return JSON.stringify(raw) === JSON.stringify(value)
}
const slug = (part: string) => part.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || '_'

export function readFigma(files: TokenFile[]): Read {
  const issues: string[] = []
  // 1 · Each file is one mode of one collection
  const parsed = files.flatMap(file => {
    let doc: unknown
    try { doc = JSON.parse(file.text) } catch { issues.push(file.name + ' is not JSON.'); return [] }
    if (!isFigmaExport(doc)) { issues.push(file.name + ' is not a Figma variables export.'); return [] }
    const root = doc as Json
    const mode = isObject(root.$extensions) && typeof root.$extensions['com.figma.modeName'] === 'string' ? root.$extensions['com.figma.modeName'] : base(file.name)
    const vars: { path: string[]; node: Json }[] = []
    walkExport(root, (path, node) => vars.push({ path, node }))
    return [{ file, mode, vars, ids: new Set(vars.map(v => (v.node.$extensions as Json | undefined)?.['com.figma.variableId']).filter(Boolean) as string[]) }]
  })
  // 2 · Files of one collection: the same zip or folder, or the same variable ids
  const groups: (typeof parsed)[] = []
  for (const item of parsed) {
    const home = groups.find(group => item.file.collection ? group[0].file.collection === item.file.collection
      : !group[0].file.collection && [...item.ids].some(id => group[0].ids.has(id)))
    if (home) home.push(item); else groups.push([item])
  }
  const aliasData = parsed.flatMap(item => item.vars.flatMap(v => { const data = (v.node.$extensions as Json | undefined)?.['com.figma.aliasData']; return isObject(data) ? [data] : [] }))
  const collections: Collection[] = groups.map((group, index) => {
    const vars = new Map<string, FigmaVar>()
    const modes: string[] = []
    for (const item of group) {
      if (modes.includes(item.mode)) { issues.push(item.file.name + ' repeats the mode ' + item.mode + '; the first file of that mode is used.'); continue }
      modes.push(item.mode)
      for (const { path, node } of item.vars) {
        const key = path.join('/')
        const ext = isObject(node.$extensions) ? node.$extensions : {}
        const v = vars.get(key) ?? { path, type: String(ext['com.figma.type'] ?? node.$type ?? ''), scopes: Array.isArray(ext['com.figma.scopes']) ? ext['com.figma.scopes'].map(String) : [], hidden: ext['com.figma.hiddenFromPublishing'] === true, description: typeof node.$description === 'string' ? node.$description : '', values: new Map(), id: typeof ext['com.figma.variableId'] === 'string' ? ext['com.figma.variableId'] : undefined }
        v.values.set(item.mode, node)
        vars.set(key, v)
      }
    }
    const ids = new Set(group.flatMap(item => [...item.ids]))
    const names = new Set(vars.keys())
    const named = group[0].file.collection
      ?? aliasData.find(data => ids.has(String(data.targetVariableId)))?.targetVariableSetName
      ?? aliasData.find(data => names.has(String(data.targetVariableName)) && groups.filter(other => other.some(item => item.vars.some(v => v.path.join('/') === data.targetVariableName))).length === 1)?.targetVariableSetName
    return { name: typeof named === 'string' && named ? named : 'Collection ' + (index + 1), named: typeof named === 'string' && !!named, hint: group[0].file.collection, modes, vars, ids: new Map() }
  })
  // 3 · The system's modes: the collection with modes that holds the most variables, as the REST export is read (figma-rest.ts;
  //     figma/sds: Color, not Responsive), the most modes on a tie. Light leads when there is one, as the first mode is the default.
  const moded = collections.filter(c => c.modes.length > 1)
  const primary = moded.reduce<Collection | undefined>((best, c) => !best || c.vars.size > best.vars.size || (c.vars.size === best.vars.size && c.modes.length > best.modes.length) ? c : best, undefined)
  const modes = primary && primary.modes.length > 1 ? [...primary.modes].sort((a, b) => Number(/^light$/i.test(b)) - Number(/^light$/i.test(a))) : []
  for (const name of modes) if (!modeName.safeParse(name).success) { issues.push(name + ' is not a mode name Declar can use.'); return empty(files, issues) }
  // 4 · Ids, one scheme for Figma whatever the file (imports PRD section 2, 13 Dec 17:32): the collection's name, then the
  //     variable's own name with its "/" groups as path segments ("Color Primitives" > Brand/100 is Color-Primitives.Brand.100;
  //     an id holds no spaces). The collection is always in front, so same-path variables in two collections never collide.
  //     A collection the files don't name has nothing to put in front: its own name, and its collection's on a clash.
  const own = (c: Collection, v: FigmaVar) => (c.named ? slug(c.name) + '.' : '') + v.path.map(slug).join('.')
  const owners = new Map<string, number>()
  for (const c of collections) for (const v of c.vars.values()) { const id = own(c, v); owners.set(id, (owners.get(id) ?? 0) + 1) }
  const taken = new Set<string>()
  for (const c of collections) for (const [key, v] of c.vars) {
    let id = own(c, v)
    if (owners.get(id)! > 1 && !c.named) id = slug(c.name) + '.' + id
    for (let n = 2, base = id; taken.has(id) || [...taken].some(other => cssName(other) === cssName(id)); n++) id = base + '-' + n
    taken.add(id); c.ids.set(key, id)
  }
  // 5 · Types; a number and a size joined by an alias become sizes together
  const typeOf = new Map<FigmaVar, TokenType | undefined>()
  for (const c of collections) for (const v of c.vars.values()) typeOf.set(v, declarType(v))
  const target = (c: Collection, node: Json): { c: Collection; key: string } | undefined => {
    if (typeof node.$value === 'string' && isAlias(node.$value)) {
      const key = node.$value.slice(1, -1).split('.').filter(part => part !== '$root').join('/')
      return c.vars.has(key) ? { c, key } : undefined
    }
    const data = isObject(node.$extensions) ? node.$extensions['com.figma.aliasData'] : undefined
    if (!isObject(data)) return undefined
    const name = String(data.targetVariableName ?? '')
    const byId = collections.find(other => [...other.vars.values()].some(v => v.id === data.targetVariableId))
    const into = byId ?? collections.find(other => other.name === data.targetVariableSetName && other.vars.has(name))
    if (!into) return undefined
    const key = byId ? [...into.vars].find(([, v]) => v.id === data.targetVariableId)![0] : name
    return { c: into, key }
  }
  for (let changed = true; changed;) {
    changed = false
    for (const c of collections) for (const v of c.vars.values()) for (const node of v.values.values()) {
      const to = target(c, node)
      if (!to) continue
      const other = to.c.vars.get(to.key)!
      const [a, b] = [typeOf.get(v), typeOf.get(other)]
      if (a === 'dimension' && b === 'number') { typeOf.set(other, 'dimension'); changed = true }
      if (a === 'number' && b === 'dimension') { typeOf.set(v, 'dimension'); changed = true }
    }
  }
  // 6 · Values per mode. D072: nothing stays out: a variable Declar can't read is kept as written with every mode's value; each
  // keeps its Figma name, its own $extensions (scopes, ids) and its collection; a further collection with modes is a setting (D075).
  const tokens: System['tokens'] = {}
  const unread: NonNullable<System['unread']> = {}
  const settings: NonNullable<System['settings']> = {}
  const hidden: string[] = []
  const groupOf = new Map<string, string>()
  let unresolved = 0
  let variables = 0
  for (const c of collections) {
    const own = c === primary ? modes : c.modes
    const setting = c !== primary && c.modes.length > 1 && settingName(c.name)
    const contexts: Record<string, Record<string, Record<string, unknown>>> = Object.fromEntries(setting ? c.modes.map(mode => [mode, {}]) : [])
    for (const [key, v] of c.vars) {
      variables++
      const id = c.ids.get(key)!
      const first = v.values.get(own[0] ?? c.modes[0]) ?? [...v.values.values()][0]
      const { 'com.figma.aliasData': _, ...ext } = isObject(first.$extensions) ? first.$extensions : {}
      // An alias whose target isn't in these files comes in as its value; the variable it names is kept, mode by mode. So is
      // every alias of a variable kept as written (a string pointing at another collection's: figma/sds Font Style Italic)
      const away = Object.fromEntries(c.modes.flatMap(mode => {
        const node = v.values.get(mode), data = node && isObject(node.$extensions) ? node.$extensions['com.figma.aliasData'] : undefined
        return isObject(data) && (!typeOf.get(v) || !target(c, node!)) ? [[mode, data]] : []
      }))
      const extensions: Json = { ...ext, 'org.declar.figma': { collection: c.name, modes: c.modes, type: first.$type ?? v.type, ...(Object.keys(away).length ? { aliasData: away } : {}) } }
      const rawIn = (mode: string) => (v.values.get(mode) ?? first).$value
      const type = typeOf.get(v)
      const valueIn = (mode: string): unknown => {
        if (!type) return undefined
        const node = v.values.get(mode) ?? v.values.get(c.modes[0])
        if (!node) return undefined
        const to = target(c, node)
        const toType = to && typeOf.get(to.c.vars.get(to.key)!)
        if (to && toType === type) return '{' + to.c.ids.get(to.key) + '}'
        if (to && typeof node.$value === 'string' && isAlias(node.$value)) return undefined
        if (!to && isObject(node.$extensions) && isObject(node.$extensions['com.figma.aliasData'])) unresolved++
        return literal(type, node.$value)
      }
      const order = own.length ? own : c.modes.slice(0, 1)
      const values = order.map(valueIn)
      // Exact means exact (D072 §2): where Declar's own form is less exact than the source's or writes it otherwise (a float
      // Figma stores, rgba() in a CSS string), the value as written is kept beside what it read as, and written back from there
      const exact = type ? order.flatMap((mode, i) => {
        const raw = rawIn(mode), value = values[i]
        return value !== undefined && !(typeof value === 'string' && isAlias(value)) && !written(type, raw, value) ? [[mode, { $value: raw, read: value }] as const] : []
      }) : []
      if (exact.length) extensions['org.declar.source'] = { ...(exact[0][0] === order[0] ? exact[0][1] : {}), ...(exact.some(([mode]) => mode !== order[0]) ? { modes: Object.fromEntries(exact.filter(([mode]) => mode !== order[0])) } : {}) }
      const others = order.length > 1 && !setting ? Object.fromEntries(order.slice(1).map((mode, i) => [mode, values[i + 1]]).filter(([, value]) => JSON.stringify(value) !== JSON.stringify(values[0]))) : {}
      const parsed = type && !values.some(value => value === undefined) ? tokenSchema.safeParse({ type, value: values[0], ...(Object.keys(others).length ? { modes: others } : {}), description: v.description, name: v.path.join('/'), extensions }) : undefined
      if (parsed?.success) {
        tokens[id] = parsed.data
        if (setting) c.modes.forEach((mode, i) => { contexts[mode][id] = { $type: type, $value: values[i] ?? values[0] } })
      } else {
        // Kept as written: the source's own type and each mode's value
        const raw = order.map(rawIn)
        const rawOthers = order.length > 1 && !setting ? Object.fromEntries(order.slice(1).map((mode, i) => [mode, raw[i + 1]]).filter(([, value]) => JSON.stringify(value) !== JSON.stringify(raw[0]))) : {}
        unread[id] = { type: first.$type ?? v.type, value: raw[0], ...(Object.keys(rawOthers).length ? { modes: rawOthers } : {}), ...(v.description ? { description: v.description } : {}), name: v.path.join('/'), extensions, reason: type ? keptReasons.value : keptReasons.unread }
        if (setting) for (const mode of c.modes) contexts[mode][id] = { $type: first.$type ?? v.type, $value: rawIn(mode) }
      }
      // A collection is a group when there are several and it has a name; otherwise its own top groups are
      groupOf.set(id, collections.length > 1 && c.named ? c.name : v.path[0])
      if (v.hidden) hidden.push(id)
    }
    if (setting) {
      const read = settingSchema.safeParse({ default: c.modes[0], contexts: Object.fromEntries(Object.entries(contexts).map(([mode, values]) => [mode, { values }])) })
      if (read.success) settings[setting] = read.data
      else issues.push(`${c.name}’s modes (${list(c.modes)}) aren’t names Declar can use, so ${c.name} comes in with ${c.modes[0]}.`)
    }
  }
  if (unresolved) issues.push(plural(unresolved, 'value') + ' point to variables in a collection that isn’t in these files; they come in as plain values.')
  // What settle leaves out is kept as written below, so only a system that can't be made is said
  const settled: string[] = []
  const partial: NonNullable<System['unread']> = {}
  const kept = settle(tokens, modes, settled, partial)
  issues.push(...settled.filter(issue => !issue.endsWith('so it stays out.')))
  // A token that doesn't resolve (its alias points at a kept value or at nothing) is kept as written too
  for (const [id, token] of Object.entries(tokens)) if (!kept[id]) {
    const refs = [token.value, ...Object.values(token.modes ?? {})].flatMap(referencesIn)
    unread[id] = { ...token, reason: refs.some(ref => ref in unread) ? keptReasons.kept : keptReasons.missing }
  }
  // Kept as written is per mode value (D091 edge): a token whose own value reads, and only some modes don't, stays a token;
  // those modes are kept as written under its id
  for (const [id, part] of Object.entries(partial)) if (kept[id]) unread[id] = part
  const byGroup = new Map<string, string[]>()
  // Kept-as-written values sit in their own collection's group too (usability rerun 86a9fb3: they were 11 groups of one)
  for (const id of new Set([...Object.keys(kept), ...Object.keys(unread)])) { const g = groupOf.get(id); if (g) byGroup.set(g, [...(byGroup.get(g) ?? []), id]) }
  return {
    kind: 'figma', format: 'Figma variables export', title: titleOf(files), modes, tokens: kept, groups: [...byGroup],
    ...(Object.keys(unread).length ? { unread } : {}), ...(Object.keys(settings).length ? { settings } : {}),
    hidden: hidden.filter(id => kept[id]), deprecated: 0, variables,
    skipped: [],
    collections: collections.map(c => ({ name: c.name, named: c.named, modes: c.modes, variables: c.vars.size })), issues
  }
}

// ---------- Written back as Figma's "Export modes" writes it (the round trip, D072)
const hex2 = (n: number) => Math.round(n * 255).toString(16).padStart(2, '0').toUpperCase()
type FigmaHome = { collection: string; modes: string[]; type?: unknown; aliasData?: Record<string, Json> }
const homeOf = (item: { extensions?: Record<string, unknown> }) => {
  const home = item.extensions?.['org.declar.figma']
  return isObject(home) && typeof home.collection === 'string' && Array.isArray(home.modes) ? home as FigmaHome : undefined
}

/** Each collection's modes as files: <collection>/<mode>.tokens.json, every variable under its Figma name with its own $extensions. */
export function writeFigmaVariables(system: System): TokenFile[] {
  const items = [...Object.entries(system.tokens), ...Object.entries(system.unread ?? {})] as [string, (Token | NonNullable<System['unread']>[string])][]
  const own = new Map(items.map(([id, item]) => [id, { item, home: homeOf(item) }]))
  const modes = system.modes ?? []
  // A value in one of its collection's modes: the system's modes, a setting's context, or its one value
  const valueOf = (id: string, mode: string): unknown => {
    const { item, home } = own.get(id)!
    const setting = home && system.settings?.[home.collection]
    if (setting) return setting.contexts[mode]?.values[id]?.$value ?? item.value
    if (mode !== modes[0] && item.modes && Object.hasOwn(item.modes, mode)) return (item.modes as Record<string, unknown>)[mode]
    return item.value
  }
  const literalOf = (type: unknown, figmaType: unknown, value: unknown): unknown => {
    if (type === 'color' && isObject(value) && Array.isArray(value.components)) {
      const [r, g, b] = value.components as number[]
      return { colorSpace: value.colorSpace, components: value.components, ...(typeof value.alpha === 'number' && value.alpha !== 1 ? { alpha: value.alpha } : {}), hex: '#' + [r, g, b].map(hex2).join('') }
    }
    if (type === 'dimension' && isObject(value) && typeof value.value === 'number') return value.unit === 'rem' ? value.value * 16 : value.value
    if (figmaType === 'string' && typeof type === 'string' && type !== 'fontFamily' && typeof value !== 'string') return valueText(type as TokenType, value, key => '{' + key + '}', true)
    return value
  }
  const files = new Map<string, Json>()
  for (const [id, { item, home }] of own) {
    if (!home) continue
    for (const mode of home.modes) {
      const doc = files.get(home.collection + '/' + mode) ?? { $extensions: { 'com.figma.modeName': mode } }
      files.set(home.collection + '/' + mode, doc)
      const ext: Json = Object.fromEntries(Object.entries(item.extensions ?? {}).filter(([key]) => key !== 'org.declar.figma'))
      let value = valueOf(id, mode)
      const target = typeof value === 'string' && isAlias(value) ? own.get(value.slice(1, -1)) : undefined
      if (target?.home && !('reason' in item)) {
        const name = target.item.name ?? value
        if (target.home.collection === home.collection) value = '{' + String(name).split('/').join('.') + '}'
        else {
          // Into another collection: the value it resolves to, and the variable it names
          let resolved: unknown = value
          try { resolved = resolveToken(system.tokens, (value as string).slice(1, -1), mode === modes[0] ? undefined : modes.includes(mode) ? mode : undefined).value } catch { /* kept as it is */ }
          ext['com.figma.aliasData'] = { targetVariableName: name, targetVariableSetName: target.home.collection }
          value = literalOf(item.type, home.type, resolved)
        }
      } else if (!('reason' in item)) {
        // The value as the source wrote it, while it still reads as the token's value (D072 §2: exact means exact)
        const src = item.extensions?.['org.declar.source']
        const first = modes.length > 1 && !system.settings?.[home.collection] && modes.every(m => home.modes.includes(m)) ? modes[0] : home.modes[0]
        const entry = isObject(src) ? (mode === first ? src : isObject(src.modes) ? src.modes[mode] : undefined) : undefined
        value = isObject(entry) && 'read' in entry && JSON.stringify(entry.read) === JSON.stringify(value) ? entry.$value : literalOf(item.type, home.type, value)
        if (home.aliasData?.[mode]) ext['com.figma.aliasData'] = home.aliasData[mode]
      } else if (home.aliasData?.[mode]) ext['com.figma.aliasData'] = home.aliasData[mode]
      const path = (item.name ?? id).split('/')
      if (path.some(part => part === '__proto__' || part === 'constructor' || part === 'prototype')) continue
      let at = doc
      for (const part of path.slice(0, -1)) at = (Object.hasOwn(at, part) && isObject(at[part]) ? at[part] : (at[part] = Object.create(null))) as Json
      at[path[path.length - 1]] = { $type: home.type ?? item.type, $value: value, ...(item.description ? { $description: item.description } : {}), $extensions: ext }
    }
  }
  return [...files].map(([key, doc]) => { const [collection, mode] = key.split('/'); return { name: mode + '.tokens.json', collection, text: JSON.stringify(doc, null, 2) + '\n' } })
}

/** What was dropped: each zip or folder once, and each loose file. */
function titleOf(files: TokenFile[]) {
  const names = [...new Set(files.map(file => file.from ?? file.name))]
  return names.length > 2 ? names[0] + ' and ' + (names.length - 1) + ' more' : list(names)
}

/** Drops a token that does not resolve in every mode (an alias whose target stayed out), until the rest is a valid system. */
function settle(tokens: System['tokens'], modes: string[], issues: string[], partial: NonNullable<System['unread']> = {}) {
  const kept = { ...tokens }
  const reads = (id: string, token: Token, mode?: string) => {
    try { resolveToken(kept, id, mode); return referencesIn(valueIn(token, mode)).every(ref => kept[ref]) } catch { return false }
  }
  for (let changed = true; changed;) {
    changed = false
    for (const [id, token] of Object.entries(kept)) {
      const bad = [undefined, ...modes.slice(1)].filter(mode => !reads(id, token, mode))
      if (!bad.length) continue
      // Only some modes don't read: those are kept as written on the token (D091 edge), the token stays
      const own = bad.filter((mode): mode is string => !!mode && !!token.modes && Object.hasOwn(token.modes, mode))
      if (!bad.includes(undefined) && own.length === bad.length) {
        const { modes: all, ...rest } = token
        const left = Object.fromEntries(Object.entries(all ?? {}).filter(([mode]) => !own.includes(mode)))
        kept[id] = { ...rest, ...(Object.keys(left).length ? { modes: left } : {}) } as Token
        const refs = own.flatMap(mode => referencesIn(valueIn(token, mode)))
        partial[id] = { type: token.type, modes: Object.fromEntries(own.map(mode => [mode, all![mode]])), reason: refs.some(ref => ref in tokens) ? keptReasons.kept : keptReasons.missing }
        changed = true; continue
      }
      delete kept[id]; issues.push(id + ' points to a value that didn’t come in, so it stays out.'); changed = true
    }
  }
  try { validateSystem({ ...emptySystem(), ...(modes.length ? { modes } : {}), tokens: kept }) }
  catch (error) { issues.push((error as Error).message); return {} }
  return kept
}

function empty(files: TokenFile[], issues: string[]): Read {
  return { kind: 'figma', format: 'Figma variables export', title: files[0]?.name ?? '', modes: [], tokens: {}, groups: [], hidden: [], deprecated: 0, variables: 0, skipped: [], collections: [], issues }
}

// ---------- A loose tokens file
function spectrumToResolver(input: Json, issues: string[]) {
  const modes: string[] = []
  const baseTree: Json = {}
  const perMode: Record<string, Json> = {}
  let deprecated = 0
  const value = (entry: Json, name: string) => {
    const raw = entry.value
    const kind = typeof entry.$schema === 'string' ? entry.$schema.split('/').pop()!.replace(/\.json$/, '') : ''
    if (typeof raw === 'string' && isAlias(raw)) return { $value: raw }
    if (kind.startsWith('color') && typeof raw === 'string') { const color = readColor(raw); if (color) return { $type: 'color', $value: color } }
    if (typeof raw === 'string') { const read = readValue(raw); if ('type' in read && read.type) return { $type: read.type, $value: read.value } }
    if (typeof raw === 'number') return { $type: 'number', $value: raw }
    issues.push(name + ' has a value Declar can’t read.')
    return undefined
  }
  for (const [name, entry] of Object.entries(input)) {
    if (!isObject(entry) || name.startsWith('$')) continue
    const description = entry.deprecated ? 'Deprecated' + (typeof entry.deprecated_comment === 'string' ? ': ' + entry.deprecated_comment : '.') : ''
    if (entry.deprecated) deprecated++
    const id = slug(name)
    if (isObject(entry.sets)) {
      const sets = Object.entries(entry.sets).filter(([, set]) => isObject(set)) as [string, Json][]
      if (sets.some(([, set]) => isObject(set.sets))) { issues.push(name + ' has sets inside sets, which Declar doesn’t read yet.'); continue }
      for (const [set] of sets) if (!modes.includes(capital(set))) modes.push(capital(set))
      const read = sets.map(([set, body]) => [capital(set), value(body, name)] as const)
      if (read.some(([, v]) => !v)) continue
      const first = read.find(([mode]) => mode === modes[0]) ?? read[0]
      baseTree[id] = { ...first[1], ...(description ? { $description: description } : {}) }
      for (const [mode, v] of read) if (mode !== modes[0]) (perMode[mode] ??= {})[id] = v
    } else {
      const v = value(entry, name)
      if (v) baseTree[id] = { ...v, ...(description ? { $description: description } : {}) }
    }
  }
  const doc = modes.length < 2 ? baseTree : {
    version: '2025.10', sets: { tokens: { sources: [baseTree] } },
    modifiers: { mode: { contexts: Object.fromEntries(modes.map((mode, i) => [mode, i === 0 ? [] : [perMode[mode] ?? {}]])), default: modes[0] } },
    resolutionOrder: [{ $ref: '#/sets/tokens' }, { $ref: '#/modifiers/mode' }]
  }
  return { doc, deprecated }
}

export function readTokensFile(file: TokenFile): Read {
  const issues: string[] = []
  let input: unknown
  try { input = JSON.parse(file.text) } catch { return { ...empty([file], [file.name + ' is not JSON.']), kind: 'tokens' } }
  let doc: unknown = input, format = 'DTCG 2025.10', deprecated = 0, rest: ReturnType<typeof figmaRestToResolver> | undefined
  if (isFigmaRest(input)) { rest = figmaRestToResolver(input as Json, base(file.name)); doc = rest.document; issues.push(...rest.issues); format = 'Figma variables (REST export)' }
  else if (isSpectrum(input)) { const out = spectrumToResolver(input as Json, issues); doc = out.doc; deprecated = out.deprecated; format = 'Spectrum token format' }
  else if (tokensFormat(input) === 'tokens-studio') { const out = tokensStudioToDtcg(input, base(file.name)); doc = out.document; issues.push(...out.issues); format = 'Tokens Studio' }
  else if (isObject(input) && Array.isArray(input.resolutionOrder)) format = 'DTCG resolver'
  else if (tokensFormat(input) !== 'dtcg') return { ...empty([file], [file.name + ' holds no tokens Declar can read: DTCG, Tokens Studio or Spectrum.']), kind: 'tokens' }
  const result = importTokens(doc)
  // Each alias target's Figma name, as the file writes it (D072), and why a value pointing outside the file is kept
  if (rest) afterRest(result, rest)
  // importTokens reports, it does not drop: keep what resolves, say what stayed out
  const tokens = result.issues.length ? settle(result.tokens, result.modes, issues) : result.tokens
  issues.push(...result.issues)
  const groupOf = (id: string) => id.includes('.') ? id.split('.')[0] : id.replace(/-\d+$/, '')
  const byGroup = new Map<string, string[]>()
  for (const id of Object.keys(tokens)) byGroup.set(groupOf(id), [...(byGroup.get(groupOf(id)) ?? []), id])
  return {
    kind: 'tokens', format, title: file.name, modes: result.modes, tokens, unread: result.unread, order: result.order, meta: result.groups, settings: result.settings, groups: [...byGroup], hidden: [], deprecated,
    variables: Object.keys(tokens).length, skipped: [], collections: rest?.collections ?? [], issues: [...new Set(issues)]
  }
}

// ---------- What a file holds, in one sentence (the dialog's summary)
const nouns: Partial<Record<TokenType, [string, string]>> = {
  color: ['color', 'colors'], dimension: ['size', 'sizes'], number: ['number', 'numbers'], fontFamily: ['font family', 'font families'],
  fontWeight: ['font weight', 'font weights'], duration: ['duration', 'durations'], cubicBezier: ['easing curve', 'easing curves'],
  shadow: ['shadow', 'shadows'], typography: ['type style', 'type styles'], border: ['border', 'borders'], gradient: ['gradient', 'gradients'],
  strokeStyle: ['stroke style', 'stroke styles'], transition: ['transition', 'transitions']
}
/** "31 colors", "1 type style": tokens of one kind, counted */
export const kindCount = (type: TokenType, n: number) => plural(n, nouns[type]![0], nouns[type]![1])
export function countsOf(tokens: System['tokens']) {
  const counts = new Map<TokenType, number>()
  for (const token of Object.values(tokens)) counts.set(token.type, (counts.get(token.type) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1]).map(([type, n]) => kindCount(type, n))
}
export const aliasCount = (tokens: System['tokens']) => Object.values(tokens).filter(token => [token.value, ...Object.values(token.modes ?? {})].some(isAlias)).length
export const singleCount = (tokens: System['tokens']) => Object.values(tokens).filter(token => !token.modes).length

export function summary(read: Read) {
  const n = Object.keys(read.tokens).length
  const modes = read.modes.length > 1 ? ` in ${read.modes.length} modes` : ''
  const kinds = countsOf(read.tokens)
  const skipped = read.skipped.reduce((sum, s) => sum + s.count, 0)
  if (read.kind === 'figma') {
    // Nothing Declar reads as a color, size or font: no list after the colon ("2 variables: .", build questions 16 Dec 14:35)
    const out = [`${plural(read.variables, 'variable')}${modes}${kinds.length ? ': ' + list(kinds) : ''}.`]
    if (skipped) out.push(`${list(read.skipped.map(s => plural(s.count, s.what.replace(/s$/, ''), s.what)))} stay in Figma; Declar doesn’t hold those yet.`)
    const unread = Object.keys(keptWhole(read)).length
    if (unread) out.push(`${plural(unread, 'value')} Declar can’t read yet ${unread === 1 ? 'comes' : 'come'} in as written.`)
    out.push(...settingsSentence(read))
    // A .fig has its components too; Declar reads its variables only (D019), so the sentence is for an export
    if (read.format !== 'Figma file') out.push('A variables export has no components.')
    return out.join(' ')
  }
  const all = read.modes.length === 2 ? 'both' : read.modes.length === 3 ? 'all three' : 'all ' + read.modes.length
  const out = [`${list(kinds)}${read.modes.length > 1 ? ` in ${read.modes.length} modes: ${list(read.modes)}` : ''}.`]
  const single = singleCount(read.tokens)
  if (read.modes.length > 1 && single) out.push(`${single.toLocaleString('en-US')} ${single === 1 ? 'has' : 'have'} one value for ${all}.`)
  if (read.deprecated) out.push(`${read.deprecated.toLocaleString('en-US')} ${read.deprecated === 1 ? 'is' : 'are'} marked deprecated.`)
  const unread = Object.keys(keptWhole(read)).length
  if (unread) out.push(`${plural(unread, 'value')} Declar can’t read yet ${unread === 1 ? 'comes' : 'come'} in as written.`)
  if (!n) return 'No tokens Declar can read.'
  out.push(...settingsSentence(read))
  return out.join(' ')
}

/** Every setting the file has, in its own words (D070, D087; build questions, usability rerun 7c80981): "It has two settings:
 *  color (sds_light, sds_dark, brand_b_light) and responsive (desktop, mobile, tablet)." Names and modes as the file writes them. */
function settingsSentence(read: Read) {
  const settings = read.collections.filter(c => c.named && c.modes.length > 1)
  if (!settings.length) return []
  const count = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][settings.length - 1] ?? String(settings.length)
  return [`It has ${count} setting${settings.length === 1 ? '' : 's'}: ${list(settings.map(c => c.name + ' (' + c.modes.join(', ') + ')'))}.`]
}

/** Reads what was dropped: Figma export files together, or one tokens file. */
export function readDropped(files: TokenFile[]): Read {
  const figma = files.filter(file => { try { return isFigmaExport(JSON.parse(file.text)) } catch { return false } })
  if (figma.length) {
    const read = readFigma(figma)
    if (figma.length < files.length) read.issues.push(plural(files.length - figma.length, 'file') + ' that aren’t part of the Figma export stayed out.')
    return read
  }
  const read = readTokensFile(files[0])
  if (files.length > 1) read.issues.push('Declar reads one tokens file at a time; ' + files[0].name + ' was read.')
  return read
}

export type { Token }
