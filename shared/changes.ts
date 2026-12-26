// What a change is, in words and numbers, for every place that shows one: the conversation's card, the change page
// (Now/After stage, why, "What changes" rows), the Changes list and Publish. Everything here is read from the proposal and
// the system it changes; nothing is invented. Revert is built here too: the opposite change, reviewed like any other.
import { here } from './platform.ts'
import { contrastPairs, ratioText, roleOf, type Pair } from './contrast.ts'
import { applyChanges, linesTouched, modesOf, resolveToken, tokenValue, valueIn, type Change, type Proposal, type System, type Token } from './system.ts'
import { isAlias, valueText } from './tokens.ts'
import { textStyles, type TextStyle } from './text-styles.ts'
import { areaOf } from './check.ts'
import { fontKey, type FontSource } from './edits.ts'
import { readValue } from './css-tokens.ts'

const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)

/** A token's value in a mode as people read it: an alias by its name, anything else as its CSS-like text. */
export function shown(token: Token, mode?: string): string {
  const value = valueIn(token, mode)
  if (isAlias(value)) return value.slice(1, -1)
  return tokenValue(token, mode)
}

/** The modes whose value a token change touches (every mode for an added or removed token). */
export function changedModes(system: Pick<System, 'modes'>, before: Token | null, after: Token | null): string[] {
  const modes = modesOf(system)
  const list = modes.length ? modes : ['']
  if (!before || !after) return list.filter(Boolean)
  return list.filter(mode => JSON.stringify(valueIn(before, mode || undefined)) !== JSON.stringify(valueIn(after, mode || undefined)) || before.type !== after.type)
}

export type Row = { icon: string; name: string; what: string; kind: Change['kind']; index: number }

/** One line per change, as the change page's "What changes" and Publish list them. */
/** The text fields that differ between two versions of an entry (a token's description, a component's source or example), with
 *  their old and new text, for the change page's −/+ lines. Values and modes are shown by the value rows, not here. */
export function textFields(now: unknown, next: unknown) { return textDiff(now, next).map(d => d.field === 'body' ? 'text' : d.field) }
export function textDiff(now: unknown, next: unknown): { field: string; before: string; after: string }[] {
  const a = (now ?? {}) as Record<string, unknown>, b = (next ?? {}) as Record<string, unknown>
  return Object.keys({ ...a, ...b }).filter(key => !['value', 'modes', 'type', 'extensions'].includes(key) && (typeof (a[key] ?? b[key]) === 'string' || typeof (a[key] ?? b[key]) === 'boolean') && a[key] !== b[key])
    .map(field => ({ field, before: a[field] === undefined ? '' : String(a[field]), after: b[field] === undefined ? '' : String(b[field]) }))
    // An imported token's empty description is no line: its row opened to nothing (test rounds 8 and 9)
    .filter(line => line.before !== line.after)
}

/** A change Add mode drafted (shared/edits.ts addModeDraft): the mode it adds and the mode its values start as a copy of,
 *  read from its why ("Every token has a value in High contrast, starting from Light."). Shown as one row only when every
 *  change is that copy and nothing else: the mode list gains just that mode, and each token change keeps the token as it was,
 *  adding only that mode's value, the source mode's own. Anything more falls back to a row per change, so an agent's draft
 *  can't hide an edit behind the one row (security review of 6f75a8c). */
export function newModeOf(proposal: Pick<Proposal, 'changes' | 'before'> & { rationale?: string }) {
  const said = proposal.rationale?.match(/^Every token has a value in (.+), starting from (.+)\.$/)
  if (!said) return undefined
  const [, mode, from] = said
  const at = proposal.changes.findIndex(change => change.kind === 'modes')
  const was = (proposal.before[at] as string[] | null | undefined) ?? []
  const modes = proposal.changes[at]?.value as string[] | null | undefined
  if (at < 0 || !was.length || !was.includes(from) || was.includes(mode) || JSON.stringify(modes) !== JSON.stringify([...was, mode])) return undefined
  const json = (value: unknown) => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v)
  const copies = proposal.changes.every((change, index) => {
    if (index === at) return true
    if (change.kind !== 'token') return false
    const now = proposal.before[index] as Token | null | undefined, next = change.value
    if (!now || !next) return false
    return json(next) === json({ ...now, modes: { ...now.modes, [mode]: valueIn(now, was[0] === from ? undefined : from) } })
  })
  return copies ? { mode, from } : undefined
}

export function describe(current: Pick<System, 'modes' | 'settings'> & Partial<Pick<System, 'tokens'>>, proposal: Pick<Proposal, 'changes' | 'before'> & { rationale?: string }): Row[] {
  // Values read in the modes and settings the change leaves (an import brings its own), so every value shows
  const modesChange = proposal.changes.find(change => change.kind === 'modes')
  const settings = { ...current.settings, ...Object.fromEntries(proposal.changes.flatMap(change => change.kind === 'setting' && change.value ? [[change.id, change.value]] : [])) }
  const system = { modes: modesChange ? modesChange.value ?? undefined : current.modes, settings }
  // A new mode is one row, the mode and the copy it starts as, never a row per token it copies (sc-change-new-mode)
  const added = newModeOf(proposal)
  if (added) return [{ icon: 'circle-half', name: added.mode, what: 'New mode · every token starts as a copy of ' + added.from, kind: 'modes', index: proposal.changes.findIndex(change => change.kind === 'modes') }]
  return proposal.changes.map((change, index) => {
    const before = proposal.before[index]
    if (change.kind === 'token') {
      const now = before as Token | null, next = change.value
      const icon = (next ?? now)?.type === 'color' ? 'circle-half' : (next ?? now)?.type === 'typography' || (next ?? now)?.type === 'fontFamily' ? 'text-aa' : 'square'
      if (!now && next) return { icon, name: change.id, what: 'New · ' + newLine(system, next, change.id), kind: change.kind, index }
      if (now && !next) return { icon, name: change.id, what: 'Removed · ' + valuesLine(system, now), kind: change.kind, index }
      if (!now || !next) return { icon, name: change.id, what: 'Nothing changes', kind: change.kind, index }
      const modes = modesOf(system)
      const touched = changedModes(system, now, next)
      // It follows another token that holds its value in every mode: nothing looks different (sc-fix-same)
      if (current.tokens && isAlias(next.value) && !Object.keys(next.modes ?? {}).length && JSON.stringify(now.value) !== JSON.stringify(next.value) && holdsAlike(current.tokens, now, next, modes)) return { icon, name: change.id, what: 'follows ' + shown(next), kind: change.kind, index }
      // Only text changed, such as the description: say which field, as component rows do (recheck-271c2d1, 2)
      const fields = textFields(now, next)
      if (!touched.length && fields.length && JSON.stringify(now.value) === JSON.stringify(next.value)) return { icon, name: change.id, what: list(fields) + ' changed', kind: change.kind, index }
      if (!modes.length || touched.length === modes.length && modes.every(m => shown(now, m) === shown(now, modes[0]) && shown(next, m) === shown(next, modes[0])))
        return { icon, name: change.id, what: shown(now, modes[0]) + ' → ' + shown(next, modes[0]) + (modes.length > 1 ? ' · all modes' : ''), kind: change.kind, index }
      const same = modes.filter(m => !touched.includes(m))
      const what = touched.map(m => m + ': ' + shown(now, m) + ' → ' + shown(next, m)).join(' · ') + (same.length ? ' · ' + list(same) + ' unchanged' : '')
      return { icon, name: change.id, what, kind: change.kind, index }
    }
    if (change.kind === 'component' || change.kind === 'guideline') {
      const icon = change.kind === 'component' ? 'cube' : 'book-open'
      const now = before as { name: string } | null, next = change.value as { name: string } | null
      const name = (next ?? now)?.name || change.id
      if (!now && next) return { icon, name, what: 'New ' + change.kind, kind: change.kind, index }
      if (now && !next) return { icon, name, what: 'Removed', kind: change.kind, index }
      const fields = Object.keys({ ...now, ...next }).filter(key => JSON.stringify((now as Record<string, unknown>)?.[key]) !== JSON.stringify((next as Record<string, unknown>)?.[key]))
      return { icon, name, what: fields.length ? list(fields.map(field => field === 'body' ? 'text' : field)) + ' changed' : 'Nothing changes', kind: change.kind, index }
    }
    // D072: a value kept as written, and a group's own description and flags
    if (change.kind === 'unread') return { icon: 'question', name: change.id, what: change.value ? 'Kept as written · ' + change.value.reason : 'Removed', kind: change.kind, index }
    if (change.kind === 'group') {
      // "<group name> group", then what changes in it, as token rows say it (build questions, D072 part 1)
      const now = (before ?? {}) as Record<string, unknown>, next = (change.value ?? {}) as Record<string, unknown>
      const parts = ['description', 'deprecated', 'extensions'].filter(key => JSON.stringify(now[key]) !== JSON.stringify(next[key]))
      return { icon: 'folder', name: change.id + ' group', what: change.value ? list(parts) || 'Nothing changes' : 'Removed', kind: change.kind, index }
    }
    // The source's token order (D072) rides with an import unseen: no design frame draws a row for it (dropped below)
    if (change.kind === 'order') return { icon: 'list-bullets', name: 'Token order', what: '', kind: change.kind, index }
    // A second setting (D075) rides unseen too, until a frame draws one (build questions, D072 lossless sources)
    if (change.kind === 'setting') return { icon: 'sliders-horizontal', name: change.id, what: '', kind: change.kind, index }
    // The Library release the system comes from rides unseen too (D072 section 4)
    if (change.kind === 'contrast-pairs') return { icon: 'circle-half', name: 'Contrast pairs', what: change.value ? change.value.pairs.length + ' pairs' : 'none', kind: change.kind, index }
    if (change.kind === 'library') return { icon: 'books', name: 'Library', what: change.value ? change.value.id + ' ' + change.value.version : 'none', kind: change.kind, index }
    if (change.kind === 'modes') {
      const now = (before as string[] | null) ?? [], next = change.value ?? []
      return { icon: 'circle-half', name: 'Modes', what: (now.length ? now.join(', ') : 'One mode') + ' → ' + (next.length ? next.join(', ') : 'one mode'), kind: change.kind, index }
    }
    const edits = change.value?.edits ?? []
    const lines = [...new Set(edits.map(edit => edit.line))].sort((a, b) => a - b)
    const what = lines.length === 1 ? 'line ' + lines[0] : lines.length ? 'lines ' + lines[0] + ' to ' + lines[lines.length - 1] + ' · ' + plural(lines.length, 'line') : 'no lines'
    return { icon: /\.(css|scss|less)$/.test(change.id) ? 'file-css' : 'file-code', name: change.id, what, kind: change.kind, index }
  }).filter(row => row.kind !== 'order' && row.kind !== 'setting' && row.kind !== 'library' && row.kind !== 'contrast-pairs')
}
const holdsAlike = (tokens: System['tokens'], a: Token, b: Token, modes: string[]) => {
  const at = (token: Token, mode?: string) => JSON.stringify(resolveToken({ ...tokens, ' ': token }, ' ', mode).value)
  try { return (modes.length ? modes : [undefined]).every(mode => at(a, mode) === at(b, mode)) } catch { return false }
}
export const list = (items: string[]) => items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1] : items[0] ?? ''
/** What a token gets in modes new to the system: "a brand_b_light value", or a plain list "a value in white, g10, g90 and g100" (recheck 96b6286, 4) */
export const modeValue = (newModes: string[]) => newModes.length === 1 ? 'a ' + newModes[0] + ' value' : newModes.length ? 'a value in ' + list(newModes) : 'a new mode value'
/** A shadow as the elevation frames write it: a zero length is 0, a spread of 0 is left out (sc-elevation-tokens, -add) */
export function shadowText(value: unknown, ref: (key: string) => string = key => key): string {
  const length = (sub: unknown) => isAlias(sub) ? ref(sub.slice(1, -1)) : (sub as { value: number }).value === 0 ? '0' : valueText('dimension', sub, ref)
  return [value].flat().map(layer => {
    if (isAlias(layer)) return ref(layer.slice(1, -1))
    const s = layer as Record<string, unknown>
    const spread = isAlias(s.spread) || (s.spread as { value: number } | undefined)?.value ? length(s.spread) : ''
    // A hex whose every pair is one digit twice reads short, as CSS writes it (#22222222 is #2222)
    const color = isAlias(s.color) ? ref(s.color.slice(1, -1)) : valueText('color', s.color, ref).replace(/^#([0-9a-f]{6}|[0-9a-f]{8})$/i, (hex, d: string) => /^((.)\2)+$/.test(d) && d.match(/../g)!.every(p => p[0] === p[1]) ? '#' + d.match(/../g)!.map(p => p[0]).join('') : hex)
    return [s.inset ? 'inset' : '', length(s.offsetX), length(s.offsetY), length(s.blur), spread, color].filter(Boolean).join(' ')
  }).join(', ')
}
/** A new token's row (4.12 Add token frames): a text style by its parts; a font by where it comes from; a value the Add dialog
 *  took per mode and that is the same in each, "in Light and Dark" (sc-change-new-size); otherwise its values. */
function newLine(system: Pick<System, 'modes' | 'settings'>, token: Token, id: string) {
  const value = token.value as unknown
  if (token.type === 'typography' && !isAlias(value)) {
    const parts = value as Record<string, unknown>
    const part = (type: Parameters<typeof valueText>[0], sub: unknown) => isAlias(sub) ? sub.slice(1, -1) : type === 'dimension' && (sub as { value: number }).value === 0 ? '0' : valueText(type, sub, key => key)
    return [part('fontFamily', parts.fontFamily), part('dimension', parts.fontSize), part('fontWeight', parts.fontWeight), 'line height ' + part('number', parts.lineHeight), 'letter spacing ' + part('dimension', parts.letterSpacing)].join(', ')
  }
  const source = (token.extensions?.[fontKey] as { source?: FontSource } | undefined)?.source
  if (token.type === 'fontFamily' && source && !isAlias(value)) {
    const name = [value as string | string[]].flat()[0]
    return name + (source === 'mac' ? ', installed on ' + here + ' · falls back to system-ui' : ', from ' + (source === 'google' ? 'Google Fonts' : 'Fontshare') + ' · the exported CSS loads it')
  }
  if (token.type === 'shadow' && !isAlias(value)) return shadowText(value)
  // The linear curve reads as its CSS keyword (sc-change-motion: "New · linear")
  if (token.type === 'cubicBezier' && Array.isArray(value) && value.join() === '0,0,1,1') return 'linear'
  const line = valuesLine(system, token, id), modes = modesOf(system)
  const perMode = areaOf(id, token) === 'Typography'
  return perMode && !isAlias(value) && modes.length > 1 && modes.every(m => shown(token, m) === shown(token, modes[0])) && line === shown(token, modes[0]) ? line + ' in ' + list(modes) : line
}
function valuesLine(system: Pick<System, 'modes' | 'settings'>, token: Token, id?: string) {
  const modes = modesOf(system)
  const one = modes.length < 2 || modes.every(m => shown(token, m) === shown(token, modes[0]))
  const line = one ? shown(token, modes[0]) : modes.map(m => m + ' ' + shown(token, m)).join(' · ')
  // A setting the token varies by (D075, sc-library-pointer): each context's value, the default first, as modes are written
  for (const setting of Object.values(system.settings ?? {})) {
    if (!id) break
    const at = (context: string) => { const given = setting.contexts[context]?.values[id]; return given ? shown({ ...token, value: given.$value, modes: undefined } as Token) : shown(token, modes[0]) }
    const contexts = Object.keys(setting.contexts)
    if (contexts.some(context => context !== setting.default && setting.contexts[context]?.values[id] && at(context) !== at(setting.default)))
      return (one ? '' : line + ' · ') + [setting.default, ...contexts.filter(context => context !== setting.default)].map(context => context + ' ' + at(context)).join(' · ')
  }
  return line
}

/** "1 token, 1 line": what a change touches, counted the way its card and page say it. */
/** Tokens made from the values the code writes out (shared/code-tokens.ts: "Make tokens from them"): how many places now read
 *  a token, each line that swaps a value for var(--…); the lines that define the variables are not places (sc-change-borders,
 *  -elevation, -motion: "2 tokens, 61 places", the token rows only) */
export function placesOf(proposal: Pick<Proposal, 'changes' | 'rationale'>) {
  if (!/each place reads its token/.test(proposal.rationale) || !proposal.changes.some(c => c.kind === 'code') || !proposal.changes.some(c => c.kind === 'token')) return undefined
  // The code rows are left out only when every edit is provably one of the two: a line that defines the variables (the line
  // as it was, plus :root braces and `--name: value;` lines) or a line where values became var(--name) of those very values.
  // Any other edit, whoever drafted it, keeps the change's code rows and line count.
  const edits = proposal.changes.flatMap(change => change.kind === 'code' && change.value ? change.value.edits : [])
  const defined = new Map<string, string>()
  const defines = (edit: (typeof edits)[number]) => {
    const lines = edit.after.split('\n'), extra = lines.filter(line => line !== edit.before)
    if (lines.length === extra.length && edit.before.trim()) return false
    const all = extra.every(line => /^\s*(:root\s*\{|\}|)\s*$/.test(line) || /^\s*--[\w-]+\s*:\s*[^;{}]+;\s*$/.test(line))
    if (all) for (const line of extra) { const m = /^\s*(--[\w-]+)\s*:\s*([^;]+);/.exec(line); if (m) defined.set(m[1], m[2].trim()) }
    return all && extra.some(line => /^\s*--/.test(line))
  }
  const definitions = edits.filter(defines)
  const norm = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase()
  const swaps = edits.filter(edit => !definitions.includes(edit) && /var\(--/.test(edit.after) &&
    norm(edit.after.replace(/var\((--[\w-]+)\)/g, (whole, name: string) => defined.get(name) ?? whole)) === norm(edit.before))
  if (!definitions.length || definitions.length + swaps.length !== edits.length) return undefined
  return swaps.length
}
export function touches(proposal: Pick<Proposal, 'changes'> & { rationale?: string }) {
  const n = (kind: Change['kind']) => proposal.changes.filter(change => change.kind === kind).length
  const places = proposal.rationale !== undefined ? placesOf(proposal as Pick<Proposal, 'changes' | 'rationale'>) : undefined
  if (places !== undefined) return plural(n('token'), 'token') + ', ' + plural(places, 'place')
  const lines = proposal.changes.reduce((sum, change) => sum + (change.kind === 'code' && change.value ? linesTouched(change.value.edits) : 0), 0)
  // An import (a mode list or values kept as written come with it): the same count its card and message give, in founder words
  // The revert of an import removes what it brought: say how many go, not "0 tokens" over a list of them (journey sims round 3, Rae)
  const removed = proposal.changes.filter(change => change.kind === 'token' && !change.value).length
  if ((n('modes') || n('unread')) && removed && !importCounts(proposal.changes).total) return plural(removed, 'token') + ' removed'
  if (n('modes') || n('unread')) { const c = importCounts(proposal.changes); return [c.tokens.toLocaleString('en-US') + (c.tokens === 1 ? ' token' : ' tokens'), c.kept ? c.kept.toLocaleString('en-US') + ' kept as written' : '', c.modes > 1 ? plural(c.modes, 'mode') : '', c.components ? plural(c.components, 'component') : '', lines ? plural(lines, 'line') : ''].filter(Boolean).join(' · ') }
  return [n('token') && plural(n('token'), 'token'), n('component') && plural(n('component'), 'component'), n('guideline') && plural(n('guideline'), 'guideline'),
    n('modes') && 'modes', lines && plural(lines, 'line')].filter(Boolean).join(', ')
}

// ---------- The Now/After stage: the first color token the change touches, measured where it matters
export type Measured = { lo: number; hi: number; surfaces: number; need: number; failing: number; worst: string; /** The range on the failing surfaces only */ failed?: { lo: number; hi: number } }
/** What one side of the stage draws: the value in words, a color or shadow as CSS, and for a duration, easing or size the resolved value itself (D056: the area's own specimen) */
export type Side = { value: string; css?: string; measured?: Measured; resolved?: unknown; /** A text style's own size, line height, weight and font */ style?: TextStyle }
export type Stage = {
  key: string; mode: string; role?: 'ring' | 'text' | 'surface'; kind: Token['type']
  /** The mode the card and the page name: "All modes" when the token reads the same in every mode, before and after */
  label: string
  now?: Side; after?: Side
  /** Every mode reads the same before and after: a token that follows another with its value (one picture, not two alike) */ same?: boolean
  surface?: string; ink?: string
}

function measured(pairs: Pair[], key: string, mode: string): Measured | undefined {
  const mine = pairs.filter(pair => pair.fg === key).map(pair => ({ pair, m: pair.modes[mode] })).filter(item => item.m)
  if (!mine.length) return undefined
  const ratios = mine.map(item => item.m!.ratio)
  const worst = mine.reduce((a, b) => a.m!.ratio <= b.m!.ratio ? a : b).pair.bg
  const low = mine.filter(item => !item.m!.pass).map(item => item.m!.ratio)
  return { lo: Math.min(...ratios), hi: Math.max(...ratios), surfaces: mine.length, need: mine[0].pair.need, failing: low.length, worst, ...(low.length ? { failed: { lo: Math.min(...low), hi: Math.max(...low) } } : {}) }
}
/** A measured ratio under what it needs: 4.5 for text, 3 for a ring or other non-text (AAA raises text to 7) */
export const failsContrast = (m: Measured) => m.failing > 0 || m.lo < m.need
/** How many surfaces a color was measured on and how many fall short, one wording for Declar's step, the finding and the change
 *  page (recheck 713a29b, 2): "3 of 4 Dark dimmed surfaces below 4.5", "4 surfaces, all below 4.5", "4 surfaces, 4.5 or more" */
export function surfacesLine(surfaces: number, failing: number, need: number, mode = '') {
  const where = surfaces + ' ' + (mode ? mode + ' ' : '') + (surfaces === 1 ? 'surface' : 'surfaces')
  return !failing ? where + ', ' + need + ' or more' : failing === surfaces ? where + (surfaces === 1 ? ', below ' : ', all below ') + need : failing + ' of ' + where + ' below ' + need
}
export const rangeText = (m: Pick<Measured, 'lo' | 'hi'>) => m.lo === m.hi || ratioText(m.lo) === ratioText(m.hi) ? ratioText(m.lo) : ratioText(m.lo) + ' to ' + ratioText(m.hi)
/** The range beside the surfaces line: the failing surfaces only when any fail, so a passing surface never widens it (recheck
 *  7bdfd29, 2): "3.6 to 4.0" with "3 of 4 surfaces below 4.5", where the four read 3.6 to 4.6 */
export const failRange = (m: Pick<Measured, 'lo' | 'hi' | 'failed'>) => rangeText(m.failed ?? m)

const cssColor = (system: System, key: string, mode?: string) => {
  try { const token = resolveToken(system.tokens, key, mode); return token.type === 'color' ? tokenValue(token, mode) : undefined } catch { return undefined }
}
/** A token's CSS with every reference inside it followed to its value (a shadow's layers point at colors), so a specimen draws it anywhere. */
export function cssFlat(system: System, key: string, mode?: string, depth = 0): string {
  const token = system.tokens[key]
  if (!token || depth > 8) return ''
  try { return valueText(token.type, valueIn(token, mode), target => cssFlat(system, target, mode, depth + 1), true) } catch { return '' }
}
const resolvedValue = (system: System, key: string, mode?: string) => { try { return resolveToken(system.tokens, key, mode).value } catch { return undefined } }
const firstSurface = (system: System) => {
  const surfaces = Object.entries(system.tokens).filter(([key, token]) => roleOf(key, token) === 'surface').map(([key]) => key)
  return surfaces.find(key => /panel|page|canvas/.test(key)) ?? surfaces[0]
}
const firstInk = (system: System) => Object.entries(system.tokens).find(([key, token]) => roleOf(key, token) === 'text')?.[0]

// ---------- Preview before Apply (21 Dec 07:04; D130, sc-change-preview): a sample page painted Now and After
// A look drafted from a description or a reference changes many colors at once, and testers could only compare it by reading
// hsl rows (test round 6, R6-16, R6-46). Theme tools render sample components with the theme's variables before the code is
// copied (shadcn/studio, tweakcn), and Figma's library review shows a side-by-side before and after: the same here, from the
// roles the system names, on its own page, card, text, button, field and border
export type Look = { page?: string; card?: string; ink?: string; muted?: string; primary?: string; onPrimary?: string; border?: string; /** The border of a form field, when the system has one of its own (shadcn's input) */ field?: string; ring?: string; radius?: string; charts?: string[] }
// Each role's names in order of preference (shadcn has both primary and accent: the button is primary)
const lookNames: Record<keyof Look, RegExp[]> = {
  page: [/^(page|background|canvas)$/, /^(bg|bg[.-]default|background[.-]default|bg[.-]canvas|surface)$/],
  card: [/^(card|window)$/, /^(popover|panel|layer|surface[.-](raised|1|card)|bg[.-](subtle|surface|card)|background[.-](card|surface))$/],
  ink: [/^(ink|foreground)$/, /^(fg|text|fg[.-]default|text[.-](default|primary)|foreground[.-]default)$/],
  muted: [/^(muted[.-]foreground)$/, /^(ink[.-]3|ink[.-]2|fg[.-](muted|subtle)|text[.-](muted|secondary|subtle)|foreground[.-](muted|secondary))$/],
  primary: [/^(primary|primary[.-]fill)$/, /^(primary[.-](default|bg|background)|brand|action[.-]primary|bg[.-]primary|button[.-]primary)$/, /^accent$/],
  onPrimary: [/^(primary[.-]foreground|on[.-]primary)$/, /^(onprimary|primary[.-](text|fg|ink))$/],
  border: [/^(border|line)$/, /^(stroke|input|border[.-]default|outline)$/],
  field: [/^(input|(border|line|stroke)[.-](input|control|field)|(input|field)[.-]border)$/],
  ring: [/^(ring|focus)$/, /^(focus[.-]ring|outline[.-]focus)$/],
  radius: [/^radius$/, /^(radius[.-](md|default|base)|rounded|corner)$/],
  charts: []
}
const dotted = (key: string) => key.toLowerCase().replaceAll('-', '.')
// A token the change moves takes its role first, of the names that fit it: brand drawn as the primary button when the change
// moves brand and leaves primary (test round 7, Maya: "Calm the brand color everywhere" showed no Preview)
// `renamed`: names the app had that now go by another (Use Primer's: primary is button.primary.bgColor.rest). They keep their role:
// without them the sample drew the pale accent as the main button, unreadable, while the app's own was green (test round 9, Vera)
function lookOf(system: System, mode?: string, moving?: Set<string>, renamed: Map<string, string> = new Map()): Look {
  const keys = Object.keys(system.tokens)
  const names = [...[...renamed].filter(([was, now]) => !system.tokens[was] && system.tokens[now]).map(([was]) => was), ...keys]
  const found = (role: keyof Look) => {
    // By how well the name fits, whether or not it moves: when everything moves (an undo of a whole look), primary comes before
    // accent, whatever their order in the file (test round 9, Mina: a pale, unreadable button on her undo)
    const best = (list: string[]) => lookNames[role].map(name => list.find(k => name.test(k.toLowerCase()))).find(key => key)
    const key = (moving && best(names.filter(k => moving.has(k)))) ?? best(names)
    return key && !system.tokens[key] ? renamed.get(key) : key
  }
  const color = (key?: string) => key ? cssColor(system, key, mode) : undefined
  // The text on the button is the one that goes with the color it is drawn in: accent takes on.accent, or an orange that comes with black keeps its white text
  const primary = found('primary'), pair = primary && keys.find(key => [primary + '.foreground', 'on.' + primary].some(name => dotted(name) === dotted(key)))
  const radius = found('radius')
  let r: string | undefined
  try { if (radius) { const token = resolveToken(system.tokens, radius, mode); r = token.type === 'dimension' || token.type === 'number' ? String(tokenValue(token, mode)) : undefined } } catch { r = undefined }
  const page = color(found('page') ?? firstSurface(system)), ink = color(found('ink') ?? firstInk(system))
  return { page, card: color(found('card')) ?? page, ink, muted: color(found('muted')) ?? ink, primary: color(primary), onPrimary: color(pair ?? found('onPrimary')),
    // A chart palette (shadcn chart.1 to chart.5) draws as bars: a drafted look often moves it most (test round 7, Maya)
    charts: keys.filter(key => /^chart[.-]?\d+$/.test(key.toLowerCase())).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(key => color(key)).filter((c): c is string => !!c),
    border: color(found('border')), field: color(found('field')), ring: color(found('ring') ?? Object.entries(system.tokens).find(([key, token]) => roleOf(key, token) === 'ring')?.[0]), radius: r && /^[\d.]+(px|rem|em)$/.test(r) ? r : undefined }
}
/** The system before and after a change, and the look of each in a mode, for the screens of Now and After. */
export function looksOf(system: System, proposal: Pick<Proposal, 'changes' | 'before' | 'origin'>, applied = false, /** The change a revert undoes */ reverted?: Proposal['origin']): { before: System; after: System; look: (mode?: string) => { now: Look; after: Look } } | undefined {
  let before: System, after: System
  try {
    if (applied) { after = applyChanges(system, proposal.changes); before = applyChanges(system, proposal.changes.map((c, i) => reverseOne(c, proposal.before[i]))) }
    else { before = system; after = applyChanges(system, proposal.changes) }
    // A color that lived in the classes is what the app shows now, so Now draws it: a teal that replaces the app's orange showed the
    // black primary button as Now (test round 9, Ravi)
    // Its revert goes back to that class color, never to black (test round 9, Ada nearly rejected her undo)
    const born = proposal.origin?.kind === 'color-roles' ? proposal.origin : reverted?.kind === 'color-roles' ? reverted : undefined
    if (born) {
      const roles = born.roles.flatMap(role => { const read = role.css && !(before.tokens[role.id ?? role.name] && after.tokens[role.id ?? role.name]) ? readValue(role.css) : undefined; return read && !('issue' in read) && read.type === 'color' ? [[role.id ?? role.name, { type: 'color', value: read.value, description: '' }] as const] : [] })
      const withRoles = (system: System) => ({ ...system, tokens: { ...Object.fromEntries(roles) as System['tokens'], ...system.tokens } })
      if (roles.length) { before = withRoles(before); after = withRoles(after) }
    }
  } catch { return undefined }
  const taken = proposal.origin?.kind === 'move-in' ? proposal.origin : reverted?.kind === 'move-in' ? reverted : undefined
  // What a Library look only adds moves nothing the app draws: with every row on Keep, Primer's outline was drawn as the app's border
  // (test round 9, Vic)
  const adds = new Set(taken?.added)
  const moving = new Set(proposal.changes.filter(change => change.kind === 'token' && !adds.has(change.id)).map(change => change.id))
  const renamed = new Map(taken?.pairs.filter(pair => pair.pick === 'use').map(pair => [pair.app, pair.incoming] as const))
  return { before, after, look: mode => ({ now: lookOf(before, mode, moving, renamed), after: lookOf(after, mode, moving, renamed) }) }
}

/** The stage a change page and its card draw, from the system before and after the change. Undefined when the change has no token. */
export function stageOf(system: System, proposal: Pick<Proposal, 'changes' | 'before'>, applied = false, /** Shown when the change touches it: the mode Declar itself is in */ prefer?: string): Stage | undefined {
  const index = proposal.changes.findIndex(change => change.kind === 'token')
  if (index < 0) return undefined
  const change = proposal.changes[index] as Extract<Change, { kind: 'token' }>
  // An applied change shows its own before and after on top of the system as it is now, so a later change (a revert)
  // doesn't rewrite what this one did
  let before: System, after: System
  try {
    if (applied) { after = applyChanges(system, proposal.changes); before = applyChanges(system, proposal.changes.map((c, i) => reverseOne(c, proposal.before[i]))) }
    else { before = system; after = applyChanges(system, proposal.changes) }
  } catch { return undefined }
  const now = before.tokens[change.id], next = after.tokens[change.id]
  // No Now/After stage when only text changed: the frames draw it for value changes (recheck-11290dc)
  if (now && next && JSON.stringify([now.value, now.modes]) === JSON.stringify([next.value, next.modes])) return undefined
  const token = next ?? now
  if (!token) return undefined
  const modes = modesOf(system)
  const changed = now && next ? changedModes(system, now, next) : modes
  const mode = prefer && changed.includes(prefer) ? prefer : changed[0] ?? ''
  const m = mode || undefined
  const role = roleOf(change.id, token) as Stage['role']
  const pairsNow = role === 'ring' || role === 'text' ? contrastPairs(before) : [], pairsAfter = role === 'ring' || role === 'text' ? contrastPairs(after) : []
  // The stage is painted with the surface where it reads worst now (where the problem shows), else the system's first surface
  const nowMeasured = measured(pairsNow, change.id, mode), afterMeasured = measured(pairsAfter, change.id, mode)
  const surface = nowMeasured?.worst ?? afterMeasured?.worst ?? firstSurface(after), ink = firstInk(after)
  // A token with no per-mode values whose value resolves alike in every mode changes in all of them, as "What changes" says
  const alike = (system: System, t: Token | undefined) => !t || (!t.modes && modes.every(each => JSON.stringify(resolvedValue(system, change.id, each)) === JSON.stringify(resolvedValue(system, change.id, modes[0]))))
  const same = !!now && !!next && (modes.length ? modes : [undefined]).every(each => JSON.stringify(resolvedValue(before, change.id, each)) === JSON.stringify(resolvedValue(after, change.id, each)))
  const style = (system: System) => token.type === 'typography' ? textStyles(system).find(item => item.key === change.id) : undefined
  const label = modes.length > 1 && alike(before, now) && alike(after, next) ? 'All modes' : mode
  return {
    key: change.id, mode, label, role, kind: token.type, same,
    now: now ? { value: shown(now, m), css: token.type === 'shadow' ? cssFlat(before, change.id, m) : cssColor(before, change.id, m), measured: nowMeasured, resolved: resolvedValue(before, change.id, m), style: style(before) } : undefined,
    after: next ? { value: shown(next, m), css: token.type === 'shadow' ? cssFlat(after, change.id, m) : cssColor(after, change.id, m), measured: afterMeasured, resolved: resolvedValue(after, change.id, m), style: style(after) } : undefined,
    surface: surface && role !== 'surface' ? cssColor(after, surface, m) : undefined, ink: ink && role === 'surface' ? cssColor(after, ink, m) : undefined
  }
}

// ---------- Revert: the opposite change
export function reverseOne(change: Change, before: Change['value']): Change {
  // An edit that turns one line into several (the variables a change defines) moves the lines after it: the undo names them where they now are
  if (change.kind === 'code') return { kind: 'code', id: change.id, value: change.value ? { edits: change.value.edits.map(edit => ({
    line: edit.line + change.value!.edits.filter(other => other.line < edit.line).reduce((sum, other) => sum + other.after.split('\n').length - other.before.split('\n').length, 0), before: edit.after, after: edit.before })),
    ...(change.value.file ? { file: change.value.file === 'new' ? 'gone' as const : 'new' as const } : {}) } : null }
  return { ...change, value: before } as Change
}
/** The system as it was just before a change was applied, or with `kept` just after it: the changes applied since are undone, the
 *  newest first. An applied change's page counts against this, so a later version never rewrites what it says it did. */
export function systemAt(system: System, proposals: Pick<Proposal, 'id' | 'status' | 'decided' | 'created' | 'changes' | 'before'>[], item: Pick<Proposal, 'id' | 'status' | 'decided' | 'created'>, kept = false): System {
  if (item.status !== 'applied') return system
  const undo = appliedSince(proposals, item, kept).flatMap(p => p.changes.map((change, i) => reverseOne(change, p.before[i])).reverse())
  return undo.length ? applyChanges(system, undo) : system
}
/** The changes applied after this one, the newest first, then the change itself unless `kept` */
export function appliedSince<T extends Pick<Proposal, 'id' | 'status' | 'decided' | 'created'>>(proposals: T[], item: Pick<Proposal, 'id' | 'decided' | 'created'>, kept = false): T[] {
  const at = (p: Pick<Proposal, 'decided' | 'created'>) => p.decided ?? p.created
  return proposals.filter(p => p.status === 'applied' && (p.id === item.id ? !kept : at(p) > at(item))).sort((a, b) => a.id === item.id ? 1 : b.id === item.id ? -1 : at(b).localeCompare(at(a)))
}
/** A draft that undoes an applied change, in reverse order, for review like any other (D031). */
export function revertDraft(proposal: Pick<Proposal, 'title' | 'changes' | 'before'>) {
  const changes = proposal.changes.map((change, i) => reverseOne(change, proposal.before[i])).reverse()
  const title = ('Revert: ' + proposal.title).slice(0, 120)
  return { title, rationale: 'Brings back what “' + proposal.title + '” changed, as it was before it was applied.', changes }
}

// ---------- Status, as Changes, the card and the page say it
export type Published = NonNullable<Proposal['published']>
export type Tracked = Proposal

/** The version an applied change made: version 1 is the file as it was first written (model.version). */
export function versionOf(proposals: Tracked[], id: string) {
  const at = (item: Tracked) => item.decided ?? item.created
  const applied = proposals.filter(item => item.status === 'applied' && item.base !== 'empty').sort((a, b) => at(a).localeCompare(at(b)))
  const index = applied.findIndex(item => item.id === id)
  return index < 0 ? undefined : index + 2
}

/** The applied revert that undid an applied change (sc-change-reverted, card 20 Dec): it reads Reverted, with no second Revert */
export function revertedBy(proposals: Tracked[], item: Tracked) {
  // The first that undid it, when an older record holds two
  return item.status === 'applied' ? proposals.filter(p => p.revertOf === item.id && p.status === 'applied').sort((a, b) => (a.decided ?? a.created).localeCompare(b.decided ?? b.created))[0] : undefined
}

export function statusOf(proposals: Tracked[], item: Tracked): { label: string; cls: '' | 'applied' | 'rejected'; icon: string; group: 'pending' | 'applied' | 'published' | 'rejected' } {
  if (item.status === 'pending') return { label: 'Pending', cls: '', icon: 'circle-dashed', group: 'pending' }
  // Undone by an applied revert: Reverted in the version that undid it, in the group it had (sc-change-reverted)
  const undone = revertedBy(proposals, item)
  if (undone) { const v = versionOf(proposals, undone.id); return { label: 'Reverted' + (v ? ' in version ' + v : ''), cls: '', icon: 'arrow-counter-clockwise', group: item.published ? 'published' : 'applied' } }
  if (item.status === 'rejected') return { label: 'Rejected', cls: 'rejected', icon: 'x-circle', group: 'rejected' }
  // Pushed as version 1 when Publish created the repo (D073): no pull request
  if (item.published?.state === 'merged' && !item.published.number) return { label: 'Published · version 1', cls: 'applied', icon: 'git-commit', group: 'published' }
  if (item.published?.state === 'merged') return { label: 'Merged · PR #' + item.published.number, cls: 'applied', icon: 'git-merge', group: 'published' }
  if (item.published?.state === 'closed') return { label: 'Closed · PR #' + item.published.number, cls: 'applied', icon: 'git-pull-request', group: 'applied' }
  // D129: the pull request's stage in GitHub's words, draft or ready for review (sc-change-published-draft, -ready)
  if (item.published) return { label: 'Published · ' + (item.published.draft ? 'draft PR #' + item.published.number : 'PR #' + item.published.number + (item.published.draft === false ? ', ready for review' : '')), cls: 'applied', icon: 'git-pull-request', group: 'published' }
  const v = versionOf(proposals, item.id)
  return { label: 'Applied' + (v ? ' · version ' + v : ''), cls: 'applied', icon: 'check-circle', group: 'applied' }
}

/** The line under Changes: "1 pending · 1 merged · 2 rejected". Once everything applied is on GitHub it names the version instead:
 *  "Version 3 · published as PR #3", "Version 3 · merged as PR #3 · up to date with main" (synced: Update from main brought the
 *  merge in, sc-publish-up-to-date), "Version 1 · on GitHub as tonygorb/my-system" (D073). */
export function changesLine(proposals: Tracked[], synced?: string) {
  const count = (test: (item: Tracked) => boolean) => proposals.filter(test).length
  const unpublished = count(item => item.status === 'applied' && !item.published)
  const at = (item: Tracked) => item.decided ?? item.created
  const latest = proposals.filter(item => item.status === 'applied').sort((a, b) => at(b).localeCompare(at(a)))[0]
  const out = latest?.published
  if (!unpublished && !count(item => item.status === 'pending') && out) {
    const v = 'Version ' + Math.max(1, 1 + count(item => item.status === 'applied' && item.base !== 'empty'))
    // Closed without merging (sc-publish-closed): still applied here, Publish on
    if (out.state === 'closed') return v + ' · PR #' + out.number + ' closed, not merged'
    if (!out.number) return v + ' · on GitHub as ' + out.url.replace(/^https:\/\/github\.com\//, '')
    return [v, (out.state === 'merged' ? 'merged' : 'published') + ' as PR #' + out.number, out.state === 'merged' && synced ? 'up to date with ' + synced : ''].filter(Boolean).join(' · ')
  }
  const parts = [count(item => item.status === 'pending') && count(item => item.status === 'pending') + ' pending',
    unpublished && unpublished + ' applied, not published',
    count(item => item.published?.state === 'open') && count(item => item.published?.state === 'open') + ' published',
    count(item => item.published?.state === 'merged') && count(item => item.published?.state === 'merged') + ' merged',
    count(item => item.status === 'rejected') && count(item => item.status === 'rejected') + ' rejected'].filter(Boolean)
  return parts.length ? parts.join(' · ') : 'Nothing pending'
}

/** What an import's change brings, counted once for its card, its page's header and Declar's message (usability
 *  capture-6304973): tokens, values kept as written (whole ones; a token's mode kept as written is part of its token, D091),
 *  and the modes it ends with. */
export function importCounts(changes: Change[]) {
  const tokens = new Set(changes.flatMap(change => change.kind === 'token' && change.value ? [change.id] : []))
  const kept = changes.filter(change => change.kind === 'unread' && change.value && !tokens.has(change.id)).length
  const modes = (changes.find(change => change.kind === 'modes')?.value as string[] | null | undefined)?.length ?? 0
  const components = changes.filter(change => change.kind === 'component' && change.value).length
  return { tokens: tokens.size, kept, total: tokens.size + kept, modes, components }
}
/** "365 from the file · 352 tokens · 13 kept as written · 3 modes · 27 components": the parts that apply, in founder words (never
 *  "unreads"). An import that brings only components says only them: its card read "0 from the file · 0 tokens" (24 Dec) */
export function importLine(changes: Change[], lead = 'from the file') {
  const n = importCounts(changes)
  const count = (value: number, one: string, many = one + 's') => value.toLocaleString('en-US') + ' ' + (value === 1 ? one : many)
  if (!n.total && n.components) return count(n.components, 'component')
  return [n.total.toLocaleString('en-US') + ' ' + lead, count(n.tokens, 'token'), n.kept ? n.kept.toLocaleString('en-US') + ' kept as written' : '', n.modes > 1 ? count(n.modes, 'mode') : '', n.components ? count(n.components, 'component') : ''].filter(Boolean).join(' · ')
}

/** The name an issue leaves out because a mode has no value for it: set in only one theme's block, or in none that counts as the first */
export const unevenName = (issue: string) => /(?:^|: )(\S+) has a .+ value but no (?:.+ value|value in every other theme)\.$/.exec(issue)?.[1]
/** What Declar's message about an import says, saved with the run so the message is written from it each time the run is
 *  read: a run saved by an earlier version reads in today's words (usability recheck-02fd62c) */
export type SummaryFacts = { kind: string; /** Some of these are in a Tailwind 3 config or its classes, not in a stylesheet */ config?: true; /** Names left out, each once: they don't have a value in every mode */ uneven?: number; /** D096: another version of the system, found and left out, in one line */ leftOut?: string; /** A JavaScript tokens package, named in the summary (D097), and the themes the app imports from it */ source?: string; used?: string[]; colors: number; other: number; modes: string[]; matching: number; replaced: number; moded: number; newModes: string[]; clashes: number; added: number; /** The components it brings in */ components?: number; kept: number; questions: number; tokens: number }
export function summaryText(f: SummaryFacts) {
  const known = f.replaced + f.moded + f.matching + f.clashes
  const lead = (f.kind === 'css' ? (f.config ? 'Your styles hold ' : 'Your CSS defines ') : f.kind === 'js' ? (f.source ?? 'The package') + ' holds ' : 'Your tokens file holds ') + plural(f.colors, 'color') + (f.other ? ' and ' + plural(f.other, 'other token') : '') + (f.modes.length > 1 ? (f.kind === 'js' ? ', in ' + f.modes.length + ' themes' + (f.used?.length ? ', ' + f.used.length + ' used by your app (' + f.used.join(', ') + ')' : '') : ', in ' + f.modes.join(' and ')) : '') + '.'
  // Same name, other value: said outright, never "updates the rest" (bug 2). Design's words (design questions, 02fd62c
  // labels): "326 of them are already tokens: 191 match, 6 get new values, 129 get a brand_b_light value. It adds 26."
  const parts = [f.matching && f.matching + (f.matching === 1 ? ' matches' : ' match'),
    f.replaced && (f.replaced === 1 ? '1 gets a new value' : f.replaced + ' get new values'),
    // Several new modes read as a plain list (recheck 96b6286, 4): "270 get a value in white, g10, g90 and g100"
    f.moded && f.moded + (f.moded === 1 ? ' gets ' : ' get ') + modeValue(f.newModes)].filter(Boolean)
  const clash = f.clashes ? ' ' + plural(f.clashes, 'is', 'are') + ' another type, so I’ll ask before replacing ' + (f.clashes === 1 ? 'it.' : 'them.') : ''
  const plan = known ? ' ' + plural(known, 'is', 'are').replace(/^(\d+) /, '$1 of them ') + ' already tokens' + (parts.length ? ': ' + parts.join(', ') : '') + '.' + clash + (f.added || f.components ? ' It adds ' + (f.components ? [f.added && plural(f.added, 'token'), plural(f.components, 'component')].filter(Boolean).join(' and ') : f.added) + '.' : '') : ' I’d bring them in as ' + plural(f.tokens, 'token') + (f.components ? ', and add ' + plural(f.components, 'component') : '') + '.'
  const kept = f.kept ? ' ' + plural(f.kept, 'value') + ' Declar can’t read yet ' + (f.kept === 1 ? 'comes' : 'come') + ' in as written.' : ''
  const uneven = f.uneven ? ' ' + plural(f.uneven, 'name') + (f.uneven === 1 ? ' doesn’t have a value in every mode, so I left it out.' : ' don’t have a value in every mode, so I left them out.') : ''
  const ask = kept + uneven + (f.questions ? ' It’s one change on the right. ' + (f.questions === 1 ? 'One thing is yours to decide.' : f.questions + ' things are yours to decide.') : ' It’s one change on the right, with nothing to decide.')
  return lead + plan + (f.leftOut ? ' ' + f.leftOut : '') + ask
}

/** Values kept as aliases, as the store holds them: each token or kept value whose value, a mode's value, or its source form
 *  is an alias, and each alias in a setting's contexts. Primer 11.10.1: 1,016 tokens that are aliases in the first theme, 7
 *  more that are in another (fgColor.danger, bgColor.success.emphasis, ...) and 8 pointer values = 1,031. Primer's docs list
 *  1,020: they resolve base.color.inset, neutral.0, neutral.13 and control.minTarget.auto, and show the light theme only. */
export function aliasCount(system: System) {
  const alias = (value: unknown) => typeof value === 'string' && /^\{[^{}]+\}$/.test(value)
  let n = 0
  for (const item of [...Object.values(system.tokens), ...Object.values(system.unread ?? {})]) {
    const source = (item.extensions as Record<string, { $value?: unknown }> | undefined)?.['org.declar.source']
    if (alias(item.value) || Object.values((item as { modes?: Record<string, unknown> }).modes ?? {}).some(alias) || alias(source?.$value)) n++
  }
  for (const setting of Object.values(system.settings ?? {})) for (const context of Object.values(setting.contexts ?? {})) for (const value of Object.values(context.values ?? {})) if (alias((value as { $value?: unknown }).$value)) n++
  return n
}

/** "60 deprecated colors and 2 deprecated dimensions come in marked as deprecated. Also kept as written: 6 viewport ranges and
 *  3 box shadows in Primer's own types, listed in Tokens." Each own type is named by the source path its values share. */
export function receiptLine(system: System, name: string) {
  const and = (list: string[]) => list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list[0] ?? ''
  const words = (camel: string) => camel.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  const plain = (n: number, noun: string) => n.toLocaleString('en-US') + ' ' + (n === 1 ? noun : noun.endsWith('s') ? noun : noun + 's')
  const deprecated: Record<string, number> = {}
  for (const token of [...Object.values(system.tokens), ...Object.values(system.unread ?? {})]) if (token.deprecated !== undefined && token.deprecated !== false) deprecated[String(token.type)] = (deprecated[String(token.type)] ?? 0) + 1
  const own: Record<string, string[]> = {}
  for (const [id, item] of Object.entries(system.unread ?? {})) if (!Object.hasOwn(system.tokens, id) && String(item.type).startsWith('custom-')) (own[String(item.type)] ??= []).push(id)
  const ownParts = Object.entries(own).map(([type, ids]) => {
    const heads = new Set(ids.map(id => id.split('.')[0]))
    return plain(ids.length, words(heads.size === 1 ? [...heads][0] : type.slice('custom-'.length)))
  })
  const parts = Object.entries(deprecated).sort((a, b) => b[1] - a[1]).map(([type, n]) => plain(n, 'deprecated ' + words(type)))
  return [parts.length ? and(parts) + ' come' + (parts.length === 1 && Object.values(deprecated)[0] === 1 ? 's' : '') + ' in marked as deprecated.' : '',
    ownParts.length ? 'Also kept as written: ' + and(ownParts) + ' in ' + name + '’s own types, listed in Tokens.' : ''].filter(Boolean).join(' ')
}

/** One status line for every change (card 16 Dec 13:45): "<Status> · <what it touches> · by <who>, <when>", the middle
 *  part only where the page has it. This is the part after the status pill. */
export const changeTail = (touches: string | undefined, who: string, when: string, ...after: (string | false | undefined)[]) =>
  [touches, 'by ' + who + (when ? ', ' + when : ''), ...after].filter(Boolean).join(' · ')
