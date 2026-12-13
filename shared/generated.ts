// D072 §2: Import from code reads the source, not what is generated from it. When a repo holds a tokens file and CSS made
// from it (figma/sds: scripts/tokens/tokens.json and src/theme.css), a CSS variable is a source token's code name, not a
// second token, when its name is the token's path joined with the file's prefix (--sds-color-background-brand-default for
// color.background.brand.default) and its value equals the token's in every mode. A CSS block of a mode (a prefers-color-scheme
// block) maps to the source mode whose values it equals exactly, found by values. Matching is per variable, never by a
// "generated" header or by a file's or block's name; anything that doesn't match exactly stays its own token and says why.
import { cssName, resolveToken, type System, type Token } from './system.ts'

type Tokens = System['tokens']
type Side = { tokens: Tokens; modes: string[]; unread?: System['unread'] }
export type CodeNames = {
  /** CSS token id → the source token it names in code */
  match: Map<string, string>
  /** CSS mode → the source mode its values equal */
  modes: Map<string, string>
  /** Each CSS mode no source mode equals, with why */
  unmapped: { mode: string; reason: string }[]
  /** Each CSS token that stays its own, with why */
  reasons: Map<string, string>
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
// ASCII case-insensitive, as CSS Fonts 4 matches family names: Inter and inter are one family
const asciiLower = (text: string) => text.replace(/[A-Z]/g, letter => letter.toLowerCase())
/** A resolved value as a comparable string: a number as itself whatever its type (a weight, a size in px, 1rem = 16px); a
 *  font family by its first family name (D072 §2: "inter", sans-serif names the source's Inter, its fallbacks are code's own) */
function key(token: Token | undefined) {
  if (!token) return undefined
  const value = token.value as unknown
  const family = token.type === 'fontFamily' ? (Array.isArray(value) ? value[0] : value) : undefined
  if (typeof family === 'string') return 'fontFamily ' + asciiLower(family.trim())
  if (typeof value === 'number') return 'number ' + value
  if (isObject(value) && typeof value.value === 'number' && (value.unit === 'px' || value.unit === 'rem')) return 'number ' + (value.unit === 'rem' ? value.value * 16 : value.value)
  return token.type + ' ' + JSON.stringify(value)
}
const resolved = (tokens: Tokens, id: string, mode: string | undefined) => { try { return key(resolveToken(tokens, id, mode)) } catch { return undefined } }

export function codeNames(source: Side, css: Side, file = 'the file'): CodeNames {
  const all = { ...source.tokens, ...css.tokens }
  const sourceModes = source.modes.length ? source.modes : ['']
  const cssModes = css.modes.length ? css.modes : ['']
  const at = (tokens: Tokens, modes: string[], id: string, mode: string) => resolved(tokens, id, mode === modes[0] || !mode ? undefined : mode)
  // A value kept as written takes part by what it reads as where it can: an alias to a token, mode by mode
  const kept = source.unread ?? {}
  const src = (id: string, mode: string) => {
    // A token's modes kept as written (D091 edge): only those modes read as kept, the rest as the token
    if (!kept[id] || (source.tokens[id] && !(mode !== sourceModes[0] && kept[id].modes && Object.hasOwn(kept[id].modes!, mode)))) return at(all, sourceModes, id, mode)
    const item = kept[id], raw = mode !== sourceModes[0] && item.modes && Object.hasOwn(item.modes, mode) ? item.modes[mode] : item.value
    return typeof raw === 'string' && /^\{[^{}]+\}$/.test(raw) && all[raw.slice(1, -1)] ? resolved(all, raw.slice(1, -1), mode === sourceModes[0] ? undefined : mode) : 'kept ' + JSON.stringify(raw)
  }
  const code = (id: string, mode: string) => at(all, cssModes, id, mode)

  // 1 · Name candidates: the CSS name ends with the token's path joined (with or without its first group); what's before is the prefix
  const paths = [...new Set([...Object.keys(source.tokens), ...Object.keys(kept)])].flatMap(id => {
    const parts = id.split('.')
    return [...new Set([parts.join('-'), ...(parts.length > 1 ? [parts.slice(1).join('-')] : [])])].map(path => ({ id, path, group: parts[0] }))
  })
  const byEnd = new Map<string, typeof paths>()
  for (const entry of paths) byEnd.set(entry.path, [...(byEnd.get(entry.path) ?? []), entry])
  const candidates = new Map<string, { id: string; prefix: string; group: string }[]>()
  for (const id of Object.keys(css.tokens)) {
    const name = cssName(id).slice(2)
    const found: { id: string; prefix: string; group: string }[] = []
    for (let i = name.indexOf('-'); i > 0; i = name.indexOf('-', i + 1)) for (const entry of byEnd.get(name.slice(i + 1)) ?? []) found.push({ id: entry.id, prefix: name.slice(0, i + 1), group: entry.group })
    if (found.length) candidates.set(id, found)
  }
  // The file's prefix for each of the source's top groups: the one most of its names use
  const tally = new Map<string, Map<string, number>>()
  for (const found of candidates.values()) for (const { group, prefix } of found) { const t = tally.get(group) ?? new Map(); t.set(prefix, (t.get(prefix) ?? 0) + 1); tally.set(group, t) }
  const prefixOf = new Map([...tally].map(([group, t]) => [group, [...t].sort((a, b) => b[1] - a[1])[0][0]]))
  for (const [id, found] of candidates) candidates.set(id, found.filter(entry => prefixOf.get(entry.group) === entry.prefix))

  // 2 · Each CSS mode is the source mode whose values it equals exactly, over the named tokens whose values differ by mode
  const varying = [...candidates].flatMap(([id, found]) => found.filter(entry => new Set(sourceModes.map(mode => src(entry.id, mode))).size > 1).map(entry => [id, entry.id] as const))
  const modes = new Map<string, string>()
  const unmapped: CodeNames['unmapped'] = []
  for (const mode of cssModes) {
    const hit = sourceModes.find(s => varying.length > 0 && varying.every(([id, sourceId]) => code(id, mode) === src(sourceId, s)))
    if (hit !== undefined) modes.set(mode, hit)
    else if (mode === cssModes[0] && !varying.length) modes.set(mode, sourceModes[0])
    else unmapped.push({ mode, reason: `The ${mode} values don’t equal any of ${file}’s modes exactly, so they come in as their own.` })
  }

  // 3 · A variable is the token's code name when its value equals the token's in every mode
  const match = new Map<string, string>()
  const reasons = new Map<string, string>()
  for (const id of Object.keys(css.tokens)) {
    const found = candidates.get(id) ?? []
    const same = found.find(entry => cssModes.every(mode => modes.has(mode) ? code(id, mode) === src(entry.id, modes.get(mode)!) : code(id, mode) === code(id, cssModes[0])))
    if (same) match.set(id, same.id)
    else reasons.set(id, found.length ? `${cssName(id)} stays its own token: its value isn’t the same as ${found[0].id}’s.` : `${cssName(id)} stays its own token: no token in ${file} has its name.`)
  }
  return { match, modes, unmapped, reasons }
}
