// Re-import merges, never loses (D072 PRD section 2; usability rerun d10643c): a token the system already has takes what the
// new source says without losing what the old one gave it.
//   1. $extensions merge key by key: keys the new source carries are updated, keys it doesn't carry stay (codeSyntax, scopes).
//   2. A type is never downgraded: 16 from a JSON export over 16px stays 16px, a dimension.
//   3. A less precise form that rounds to the current value is the same value (an 8-bit hex against an exact alpha): the exact
//      value stays.
//   4. A token is changed only when its value, alias or modes really differ after 2 and 3.
//   5. A description written in Declar stays where the source has none (24 Dec: importing again emptied it without a word).
import type { Token } from './system.ts'
import { toRgb, type DtcgColor } from './color.ts'

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)
const raw = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// 1rem is 16px, the browsers' default root size, as Check and Primer's own px and rem files count it
const length = (n: number, unit: string) => n === 0 ? 0 : unit === 'rem' ? n * 16 + 'px' : n + unit
/** A source definition with its formatting taken out, the one comparison every path uses (D091; PRD section 4, 13 Dec 21:07):
 *  colors as 8-bit hex with alpha (sRGB and HSL alike), lengths as px ("0.125rem" and "2px", "0px" and 0), object keys in
 *  order. An alias stays its alias text: a token that only points at a value that changed has not changed itself. */
export function plainValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(plainValue)
  if (typeof value === 'string') { const m = /^(-?\d*\.?\d+)(px|rem|em|ms|s|%)$/.exec(value.trim()); return m ? length(Number(m[1]), m[2]) : value }
  if (!isObject(value)) return value
  if (typeof value.colorSpace === 'string' && Array.isArray(value.components)) {
    const rgb = toRgb(value as unknown as DtcgColor)
    if (rgb) return '#' + [rgb.r, rgb.g, rgb.b, rgb.a].map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('')
  }
  if (typeof value.value === 'number' && typeof value.unit === 'string' && Object.keys(value).length === 2) return length(value.value, value.unit)
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, plainValue(value[key])]))
}
/** Two definitions say the same value */
export const sameValue = (a: unknown, b: unknown) => raw(a, b) || JSON.stringify(plainValue(a)) === JSON.stringify(plainValue(b))
const same = sameValue

/** One value against the current one: the current one when the new one says the same in a less precise or less specific form */
function keepOrTake(current: unknown, incoming: unknown, currentType: string, incomingType: string): unknown {
  if (raw(current, incoming)) return current
  // 2 · a plain number over a dimension of that number
  if (currentType === 'dimension' && incomingType === 'number' && typeof incoming === 'number') {
    if (isObject(current) && current.value === incoming) return current
    // A different number still keeps the type: the dimension's own unit
    if (isObject(current) && typeof current.unit === 'string') return { value: incoming, unit: current.unit }
  }
  // 3 · a color written less precisely (8-bit hex) that rounds to the current one
  if (isObject(current) && isObject(incoming) && Array.isArray(current.components) && Array.isArray(incoming.components) && current.colorSpace === incoming.colorSpace) {
    const near = (a: unknown, b: unknown) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 0.5 / 255 + 1e-9
    const a = current.components as unknown[], b = incoming.components as unknown[]
    if (a.length === b.length && a.every((part, i) => near(part, b[i])) && near(current.alpha ?? 1, incoming.alpha ?? 1)) return current
  }
  return incoming
}

/** Rule 5, for a token or a value kept as written */
export const keepDescription = <T extends { description?: unknown }>(current: { description?: unknown } | undefined, incoming: T): T =>
  current?.description && !incoming.description ? { ...incoming, description: current.description } : incoming

/** The token the system ends up with: the new source's, merged into the current one by rules 1 to 3 and 5 */
export function mergeToken(current: Token, incoming: Token): Token {
  const type = current.type === 'dimension' && incoming.type === 'number' ? current.type : incoming.type
  const value = keepOrTake(current.value, incoming.value, current.type, incoming.type)
  const modes = incoming.modes && Object.fromEntries(Object.entries(incoming.modes).map(([mode, slot]) =>
    [mode, keepOrTake((current.modes as Json | undefined)?.[mode] ?? current.value, slot, current.type, incoming.type)]))
  // 1 · extensions key by key; where every value stayed the current one, so does its source form (org.declar.source)
  const kept = raw(value, current.value) && raw(modes ?? {}, current.modes ?? {})
  const extensions = { ...(current.extensions ?? {}), ...(incoming.extensions ?? {}), ...(kept && current.extensions?.['org.declar.source'] ? { 'org.declar.source': current.extensions['org.declar.source'] } : {}) }
  if (kept && !current.extensions?.['org.declar.source']) delete extensions['org.declar.source']
  const { modes: _, ...rest } = { ...current, ...keepDescription(current, incoming) }
  return { ...rest, type, value, ...(modes && Object.keys(modes).length ? { modes } : {}), ...(Object.keys(extensions).length ? { extensions } : {}) } as Token
}

/** Rule 4: whether a token really changed, by its type, value, aliases and modes */
export const reallyChanged = (before: Token | null | undefined, after: Token | null | undefined) =>
  !before || !after || before.type !== after.type || !same(before.value, after.value) || !same(before.modes ?? {}, after.modes ?? {})

/** Rule 4 by kind, the one diff every import path uses (D091; usability modeclash-6304973): "value" when a value the token
 *  had changes (its own value, an alias, a mode the system has); "mode" when it only gains a value for a mode the system
 *  doesn't have yet (brand_b_light); "same" when nothing but metadata differs (a Figma id, a used-in-code link). */
export function howChanged(before: Token, after: Token, systemModes: string[] = []): 'same' | 'mode' | 'value' {
  if (before.type !== after.type || !same(before.value, after.value)) return 'value'
  let mode = false
  const was = (before.modes ?? {}) as Json, now = (after.modes ?? {}) as Json
  for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (Object.hasOwn(was, key) && Object.hasOwn(now, key)) { if (!same(was[key], now[key])) return 'value'; continue }
    if (Object.hasOwn(was, key)) continue
    // A mode the system has, where the token used its first value: a different value there is a change
    if (systemModes.includes(key)) { if (!same(now[key], before.value)) return 'value'; continue }
    mode = true
  }
  return mode ? 'mode' : 'same'
}
