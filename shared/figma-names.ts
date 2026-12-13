// The same Figma file again (D089, card 13 Dec 17:23; imports PRD section 2): a .fig after a REST or plugin export,
// or the other way round. Modes and variables match by Figma id first, then by name ("SDS Light" is "sds_light"). Values
// update; every name the new file spells another way is a row of the change, starting on keeping the system's name (the
// D077 row pattern, sc-move-in-change). Use renames the system's to the file's spelling.
import { modeSlug, modesOf, type System, type Token } from './system.ts'
import type { Read } from './figma.ts'

export type NameRow = { kind: 'mode' | 'setting' | 'context' | 'token'; current: string; incoming: string; pick: 'keep' | 'use'
  /** A context row's setting, as the system names it */
  setting?: string
  /** Files that name the variable some other way than its CSS variable: Use needs an agent there (D077), so it is off */
  elsewhere?: string[]
  /** A variable's collection, as the file writes it: its rows fold under it (design answer, 13 Dec 18:00) */
  collection?: string
  /** A variable's value on each side, as the move-in change shows a pair's (lookOf) */
  look?: { current: { text: string; swatch?: string }; incoming: { text: string; swatch?: string } } }

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)
/** A token's Figma variable id, wherever its source kept it: Export modes' com.figma.variableId, or an exporter's own
 *  namespace with a figmaId (figma/sds tokens.json: com.figma.sds) */
export function figmaIdOf(item: { extensions?: unknown } | undefined): string | undefined {
  const ext = item?.extensions
  if (!isObject(ext)) return undefined
  if (typeof ext['com.figma.variableId'] === 'string') return ext['com.figma.variableId']
  for (const [key, value] of Object.entries(ext)) if (key.startsWith('com.figma') && isObject(value) && typeof value.figmaId === 'string' && value.figmaId.startsWith('VariableID:')) return value.figmaId
  return undefined
}
/** The collection a variable came from, as the file names it: a Figma export's own record, else its id's first part */
function collectionOf(item: { extensions?: unknown }, id: string) {
  const home = isObject(item.extensions) ? item.extensions['org.declar.figma'] : undefined
  return isObject(home) && typeof home.collection === 'string' ? home.collection : id.split('.')[0]
}
const same = (a: string, b: string) => a === b || modeSlug(a) === modeSlug(b)

/** The rows for a file read onto a system: each mode, setting, setting context and variable the system already has under
 *  another spelling. Choices already made (by current name) are kept. */
export function nameRows(read: Read, system: System, picked: NameRow[] = []): NameRow[] {
  const pick = (kind: NameRow['kind'], current: string) => picked.find(row => row.kind === kind && row.current === current)?.pick ?? 'keep'
  const rows: NameRow[] = []
  const own = modesOf(system)
  if (own.length && Object.keys(system.tokens).length) for (const mode of read.modes) {
    const match = own.find(item => same(item, mode))
    if (match && match !== mode) rows.push({ kind: 'mode', current: match, incoming: mode, pick: pick('mode', match) })
  }
  for (const [id, setting] of Object.entries(read.settings ?? {})) {
    const match = Object.keys(system.settings ?? {}).find(item => same(item, id))
    if (!match) continue
    if (match !== id) rows.push({ kind: 'setting', current: match, incoming: id, pick: pick('setting', match) })
    for (const context of Object.keys(setting.contexts)) {
      const known = Object.keys(system.settings![match].contexts).find(item => same(item, context))
      if (known && known !== context) rows.push({ kind: 'context', setting: match, current: match + '/' + known, incoming: context, pick: pick('context', match + '/' + known) })
    }
  }
  // Variables: by Figma id; one with no id match keeps its own id (a name match is the same id)
  const byId = new Map<string, string>()
  for (const [id, item] of [...Object.entries(system.tokens), ...Object.entries(system.unread ?? {})]) { const fid = figmaIdOf(item); if (fid && !byId.has(fid)) byId.set(fid, id) }
  const taken = new Set([...Object.keys(read.tokens), ...Object.keys(read.unread ?? {})])
  for (const [id, item] of [...Object.entries(read.tokens), ...Object.entries(read.unread ?? {})]) {
    const match = byId.get(figmaIdOf(item) ?? '')
    // The system's name is free to keep unless the file itself uses it for another variable
    if (match && match !== id && !taken.has(match)) rows.push({ kind: 'token', current: match, incoming: id, pick: pick('token', match), collection: collectionOf(item, id) })
  }
  return rows
}

/** Every alias in a value pointed through `rename`, the rest as written */
export function retarget<T>(value: T, rename: Map<string, string>): T {
  if (typeof value === 'string' && /^\{[^{}]+\}$/.test(value)) { const to = rename.get(value.slice(1, -1)); return (to ? '{' + to + '}' : value) as T }
  if (Array.isArray(value)) return value.map(part => retarget(part, rename)) as T
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([key, part]) => [key, retarget(part, rename)])) as T
  return value
}
const rekey = <T>(record: Record<string, T> | undefined, rename: Map<string, string>) => record && Object.fromEntries(Object.entries(record).map(([key, value]) => [rename.get(key) ?? key, value]))

/** The file as the system names it: every row on Keep puts the system's name on the file's mode, setting, context or variable.
 *  A row on Use leaves the file's spelling, which the change then gives the system's own (renamedSystem). */
export function keepNames(read: Read, rows: NameRow[]): Read {
  const keep = (kind: NameRow['kind']) => new Map(rows.filter(row => row.kind === kind && row.pick === 'keep').map(row => [row.incoming, row.current]))
  const modes = keep('mode'), ids = keep('token'), settings = keep('setting')
  const contexts = rows.filter(row => row.kind === 'context' && row.pick === 'keep')
  if (!modes.size && !ids.size && !settings.size && !contexts.length) return read
  const token = <T extends { value?: unknown; modes?: Record<string, unknown> }>(item: T): T => ({ ...item, ...(item.value !== undefined ? { value: retarget(item.value, ids) } : {}), ...(item.modes ? { modes: retarget(rekey(item.modes, modes), ids) } : {}) })
  const out: Read = {
    ...read,
    modes: read.modes.map(mode => modes.get(mode) ?? mode),
    tokens: Object.fromEntries(Object.entries(read.tokens).map(([id, item]) => [ids.get(id) ?? id, token(item as Token)])) as System['tokens'],
    ...(read.unread ? { unread: Object.fromEntries(Object.entries(read.unread).map(([id, item]) => [ids.get(id) ?? id, token(item)])) as System['unread'] } : {}),
    ...(read.order ? { order: read.order.map(id => ids.get(id) ?? id) } : {}),
    hidden: read.hidden.map(id => ids.get(id) ?? id),
    groups: read.groups.map(([name, list]) => [name, list.map(id => ids.get(id) ?? id)])
  }
  if (read.settings) out.settings = Object.fromEntries(Object.entries(read.settings).map(([id, setting]) => {
    const name = settings.get(id) ?? id
    const own = new Map(contexts.filter(row => row.setting === name).map(row => [row.incoming, row.current.slice(name.length + 1)]))
    return [name, { ...setting, default: own.get(setting.default) ?? setting.default,
      contexts: Object.fromEntries(Object.entries(setting.contexts).map(([context, value]) => [own.get(context) ?? context, { ...value, values: Object.fromEntries(Object.entries(value.values).map(([key, node]) => [ids.get(key) ?? key, node])) }])) }]
  })) as System['settings']
  // A group the file names that no variable is in any more (its variables kept the system's names) doesn't come in
  if (read.meta) out.meta = Object.fromEntries(Object.entries(read.meta).filter(([group]) => [...Object.keys(out.tokens), ...Object.keys(out.unread ?? {})].some(id => id === group || id.startsWith(group + '.'))))
  return out
}

/** Rows on Use: the system's own names become the file's. Modes and contexts are renamed in place; a variable's old name
 *  goes and every alias to it follows the new one (its code uses are the caller's edits, as D077's Use). */
export function useNames(system: System, rows: NameRow[]) {
  const use = (kind: NameRow['kind']) => new Map(rows.filter(row => row.kind === kind && row.pick === 'use').map(row => [row.current, row.incoming]))
  const modes = use('mode'), ids = use('token')
  const renamed: System = structuredClone(system)
  if (modes.size) renamed.modes = modesOf(system).map(mode => modes.get(mode) ?? mode)
  for (const [id, token] of Object.entries(system.tokens)) {
    if (ids.has(id)) { delete renamed.tokens[id]; continue }
    renamed.tokens[id] = { ...token, value: retarget(token.value, ids), ...(token.modes ? { modes: retarget(rekey(token.modes as Record<string, unknown>, modes), ids) } : {}) } as Token
  }
  for (const id of ids.keys()) if (renamed.unread?.[id]) delete renamed.unread[id]
  for (const id of use('setting').keys()) if (renamed.settings?.[id]) delete renamed.settings[id]
  return { system: renamed, ids }
}

/** Import from code onto a system that came from Figma (D089, usability capture-9879839): the code's modes take the system's
 *  spelling when they are the same name ("sds_light" is "SDS Light"), and a variable the system has under its Figma id keeps
 *  the system's id. Nothing is renamed in the system; the code is read in the system's names. */
export function inSystemNames<R extends { tokens: System['tokens']; modes?: string[]; unread?: System['unread']; groups?: System['groups']; order?: string[] }>(read: R, system: System): { read: R; ids: Map<string, string> } {
  const own = modesOf(system)
  const modes = new Map((read.modes ?? []).flatMap(mode => { const match = own.find(item => same(item, mode)); return match && match !== mode ? [[mode, match] as [string, string]] : [] }))
  const byId = new Map<string, string>()
  for (const [id, item] of [...Object.entries(system.tokens), ...Object.entries(system.unread ?? {})]) { const fid = figmaIdOf(item); if (fid && !byId.has(fid)) byId.set(fid, id) }
  const taken = new Set([...Object.keys(read.tokens), ...Object.keys(read.unread ?? {})])
  const ids = new Map<string, string>()
  for (const [id, item] of [...Object.entries(read.tokens), ...Object.entries(read.unread ?? {})]) {
    const match = byId.get(figmaIdOf(item) ?? '')
    if (match && match !== id && !taken.has(match)) ids.set(id, match)
  }
  if (!modes.size && !ids.size) return { read, ids }
  const item = <T extends { value?: unknown; modes?: Record<string, unknown> }>(entry: T): T => ({ ...entry, ...(entry.value !== undefined ? { value: retarget(entry.value, ids) } : {}), ...(entry.modes ? { modes: retarget(rekey(entry.modes, modes), ids) } : {}) })
  return { ids, read: {
    ...read,
    ...(read.modes ? { modes: read.modes.map(mode => modes.get(mode) ?? mode) } : {}),
    tokens: Object.fromEntries(Object.entries(read.tokens).map(([id, token]) => [ids.get(id) ?? id, item(token)])) as System['tokens'],
    ...(read.unread ? { unread: Object.fromEntries(Object.entries(read.unread).map(([id, entry]) => [ids.get(id) ?? id, item(entry)])) as System['unread'] } : {}),
    ...(read.order ? { order: read.order.map(id => ids.get(id) ?? id) } : {})
  } }
}
