// A newer release of a system onto a repo that has an older one (D072 PRD section 4, sc-library-replaces): which tokens the
// change replaces, which are new, which are unchanged and which only the repo has (kept as they are). Only real value changes
// count, never formatting: a color written in sRGB in one release and in HSL in the next is the same color when it is the
// same 8-bit value; an alias and the value it points at are compared by the value; "0px" and "0" are the same length.
import { toRgb, type DtcgColor } from './color.ts'
import { cssName, modesOf, resolveToken, type System } from './system.ts'
import { valueText } from './tokens.ts'

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)

// 1rem is 16px, the browsers' default root size, as Check and Primer's own px and rem files count it
const length = (n: number, unit: string) => n === 0 ? 0 : unit === 'rem' ? n * 16 + 'px' : n + unit
/** A value with its formatting taken out: colors as 8-bit hex with alpha, dimensions as number and unit (0 has no unit) */
function plain(value: unknown, system?: System, mode?: string, depth = 0): unknown {
  const again = (inner: unknown) => plain(inner, system, mode, depth + 1)
  if (Array.isArray(value)) return value.map(again)
  // An alias, inside a composite too, is compared by what it points at
  if (system && depth < 20 && typeof value === 'string' && /^\{[^{}]+\}$/.test(value)) {
    const target = value.slice(1, -1)
    if (Object.hasOwn(system.tokens, target)) { try { return again(resolveToken(system.tokens, target, mode).value) } catch { return value } }
    if (Object.hasOwn(system.unread ?? {}, target)) return again(system.unread![target].value)
  }
  // A length or a duration written as text ("2px", "0ms"), as a release that kept it as written has it
  if (typeof value === 'string') { const m = /^(-?\d*\.?\d+)(px|rem|em|ms|s|%)$/.exec(value.trim()); return m ? length(Number(m[1]), m[2]) : value }
  if (!isObject(value)) return value
  if (typeof value.colorSpace === 'string' && Array.isArray(value.components)) {
    const rgb = toRgb(value as unknown as DtcgColor)
    if (rgb) return '#' + [rgb.r, rgb.g, rgb.b, rgb.a].map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('')
  }
  if (typeof value.value === 'number' && typeof value.unit === 'string' && Object.keys(value).length === 2) return length(value.value, value.unit)
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, again(value[key])]))
}

/** The token's value in a mode, resolved through aliases and without formatting */
function valueAt(system: System, id: string, mode?: string): string {
  const entry = Object.hasOwn(system.tokens, id) ? system.tokens[id] : system.unread?.[id]
  const value = entry && mode && 'modes' in entry && entry.modes && Object.hasOwn(entry.modes, mode) ? (entry.modes as Json)[mode] : entry?.value
  return JSON.stringify(plain(value, system, mode))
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
    if (!Object.hasOwn(incoming.tokens, id) || !Object.hasOwn(current.tokens, id)) {
      // Kept as written on one side or both: the same when the values say the same, whatever the reason or notes beside them
      const before = valueAt(current, id), after = valueAt(incoming, id)
      if (before === after) plan.unchanged.push(id)
      else plan.replaces.push({ id, modes: modes.slice(0, 1), before, after })
      continue
    }
    const differ = (modes.length ? modes : [undefined]).filter((mode, i) => valueAt(current, id, i ? mode : undefined) !== valueAt(incoming, id, i ? mode : undefined))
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
/** What a Replaces row needs: the themes it changes in, and the value before and after in the first of them */
export type ReplaceRow = { id: string; type: string; modes: string[]; before: string; after: string }
export function replaceRows(current: System, incoming: System, plan: UpdatePlan): ReplaceRow[] {
  const first = modesOf(incoming)[0]
  return plan.replaces.map(item => {
    const mode = item.modes[0] && item.modes[0] !== first ? item.modes[0] : undefined
    return { id: item.id, type: (incoming.tokens[item.id] ?? current.tokens[item.id])?.type ?? 'other', modes: item.modes, before: shownValue(current, item.id, mode), after: shownValue(incoming, item.id, mode) }
  })
}
