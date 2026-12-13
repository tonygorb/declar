// A newer release of a system onto a repo that has an older one (D072 PRD section 4, sc-library-replaces): which tokens the
// change replaces, which are new, which are unchanged and which only the repo has (kept as they are). Each token's own source
// definition is compared as written, in every theme (PRD section 4 ruling, 13 Dec 21:07), never built output: an alias
// compares as its alias text, so a token that only points at a changed value hasn't changed. Formatting is never a change:
// sRGB and HSL of the same 8-bit color, "0px" and 0, rem and px, and a value rewritten as an alias to that same value.
import { plainValue } from './reimport.ts'
import { cssName, modesOf, resolveToken, type System } from './system.ts'
import { valueText } from './tokens.ts'

type Json = Record<string, unknown>

/** The token's source definition in a mode, as written (an alias as its alias text), without formatting (shared/reimport.ts) */
export function valueAt(system: System, id: string, mode?: string): string {
  const entry = Object.hasOwn(system.tokens, id) ? system.tokens[id] : system.unread?.[id]
  const value = entry && mode && 'modes' in entry && entry.modes && Object.hasOwn(entry.modes, mode) ? (entry.modes as Json)[mode] : entry?.value
  return JSON.stringify(plainValue(value))
}
/** The same value with every alias followed (inside composites too), to tell a refactor from a change */
export function resolvedAt(system: System, id: string, mode?: string): string {
  const follow = (value: unknown, depth: number): unknown => {
    if (Array.isArray(value)) return value.map(inner => follow(inner, depth + 1))
    if (depth < 20 && typeof value === 'string' && /^\{[^{}]+\}$/.test(value)) {
      const target = value.slice(1, -1)
      if (Object.hasOwn(system.tokens, target)) { try { return follow(resolveToken(system.tokens, target, mode).value, depth + 1) } catch { return value } }
      if (Object.hasOwn(system.unread ?? {}, target)) return follow(system.unread![target].value, depth + 1)
    }
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, follow(inner, depth + 1)]))
    return value
  }
  const entry = Object.hasOwn(system.tokens, id) ? system.tokens[id] : system.unread?.[id]
  const value = entry && mode && 'modes' in entry && entry.modes && Object.hasOwn(entry.modes, mode) ? (entry.modes as Json)[mode] : entry?.value
  return JSON.stringify(plainValue(follow(value, 0)))
}

export type Replace = { id: string; modes: string[]; before: string; after: string }
export type UpdatePlan = { replaces: Replace[]; added: string[]; unchanged: string[]; kept: string[] }

/** The current system against the incoming release, by id. A token's modes are compared in every mode the incoming release
 *  has; `modes` lists the ones whose value really differs, in the release's order. Values kept as written compare as written. */
export function updatePlan(current: System, incoming: System): UpdatePlan {
  const plan: UpdatePlan = { replaces: [], added: [], unchanged: [], kept: [] }
  const modes = modesOf(incoming)
  const has = (system: System, id: string) => Object.hasOwn(system.tokens, id) || Object.hasOwn(system.unread ?? {}, id)
  for (const id of [...Object.keys(incoming.tokens), ...Object.keys(incoming.unread ?? {})]) {
    if (!has(current, id)) { plan.added.push(id); continue }
    // Kept as written on one side or both is compared the same way, in every theme: the same when the values say the same,
    // whatever the reason or notes beside them (a border kept as written in 11.0.0 changes in Light colorblind in 11.10.1)
    // A theme counts when the token's own definition changed there and it now gives a different value: a definition that only
    // points at a changed value hasn't changed (ruling a), and one rewritten to say the same value (16px to {base.text.size.md}
    // at 16px) is formatting
    const differ = (modes.length ? modes : [undefined]).filter((mode, i) => {
      const at = i ? mode : undefined
      return valueAt(current, id, at) !== valueAt(incoming, id, at) && resolvedAt(current, id, at) !== resolvedAt(incoming, id, at)
    })
    if (!differ.length) { plan.unchanged.push(id); continue }
    const first = modes.indexOf(differ[0] as string)
    plan.replaces.push({ id, modes: differ.map(mode => mode ?? ''), before: valueAt(current, id, first > 0 ? differ[0] : undefined), after: valueAt(incoming, id, first > 0 ? differ[0] : undefined) })
  }
  for (const id of [...Object.keys(current.tokens), ...Object.keys(current.unread ?? {})]) if (!has(incoming, id)) plan.kept.push(id)
  return plan
}

/** A value as the Replaces rows show it (sc-library-replaces): CSS text with every alias followed to its value, in a mode */
export function shownValue(system: System, id: string, mode?: string, depth = 0): string {
  if (!Object.hasOwn(system.tokens, id)) { const kept = system.unread?.[id]?.value; return typeof kept === 'string' ? kept : JSON.stringify(kept ?? '') }
  try {
    const token = resolveToken(system.tokens, id, mode)
    return valueText(token.type, token.value, key => depth < 20 && Object.hasOwn(system.tokens, key) ? shownValue(system, key, mode, depth + 1) : 'var(' + cssName(key) + ')', true)
  } catch { return valueText(system.tokens[id].type, system.tokens[id].value, key => 'var(' + cssName(key) + ')', true) }
}
/** A shadow's layers as CSS, each layer's alpha applied to its color (sc-library-replaces draws its tiles from the layer objects) */
function shadowCss(value: unknown): string {
  const layers = (Array.isArray(value) ? value : [value]) as Json[]
  const len = (v: unknown) => typeof v === 'number' ? v + 'px' : String(v ?? 0)
  return layers.map(layer => {
    const hex = String(layer.color ?? '#000000ff').replace('#', '').padEnd(8, 'f')
    const [r, g, b, a] = [0, 2, 4, 6].map(i => parseInt(hex.slice(i, i + 2), 16))
    const alpha = Math.round((a / 255) * (typeof layer.alpha === 'number' ? layer.alpha : 1) * 1000) / 1000
    return (layer.inset ? 'inset ' : '') + [layer.offsetX, layer.offsetY, layer.blur, layer.spread].map(len).join(' ') + ` rgba(${r},${g},${b},${alpha})`
  }).join(', ')
}
/** A value as a Replaces row shows it, aliases followed: a color as 8-digit hex, a shadow as CSS, a number as written, text as is */
function rowValue(system: System, id: string, type: string, mode?: string): string {
  const value = JSON.parse(resolvedAt(system, id, mode)) as unknown
  if (type === 'shadow') return shadowCss(value)
  return typeof value === 'string' || typeof value === 'number' ? String(value) : JSON.stringify(value)
}
/** What a Replaces row needs: the themes it changes in, and the value before and after in the theme it is shown in (the first
 *  light or dark theme it changes in, else the first) */
export type ReplaceRow = { id: string; type: string; modes: string[]; before: string; after: string }
export function replaceRows(current: System, incoming: System, plan: UpdatePlan): ReplaceRow[] {
  const all = modesOf(incoming), first = all[0], pair = all.slice(0, 2)
  return plan.replaces.map(item => {
    const shown = item.modes.find(mode => pair.includes(mode)) ?? item.modes[0]
    const mode = shown && shown !== first ? shown : undefined
    const entry = incoming.tokens[item.id] ?? incoming.unread?.[item.id] ?? current.tokens[item.id] ?? current.unread?.[item.id]
    const type = (entry as { type?: string } | undefined)?.type ?? 'other'
    return { id: item.id, type, modes: item.modes, before: rowValue(current, item.id, type, mode), after: rowValue(incoming, item.id, type, mode) }
  })
}
