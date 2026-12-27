// Manual edits as proposals: what a person types in the editor panel, the Add token and Add mode dialogs, turned into a
// draft the same way an agent's is. Nothing is written to the repo until the person applies the change.
import { isAlias, valueText, type TokenType } from './tokens.ts'
import { applyChanges, componentSchema, guidelineSchema, hexColor, modeName, modesOf, tokenSchema, valueIn, type Change, type Draft, type System, type Token } from './system.ts'
import { readValue } from './css-tokens.ts'

/** The types the editor panel can write. The rest (typography, shadow, border, transition, gradient, stroke style) show their value and change only the description. */
export const editableTypes: TokenType[] = ['color', 'dimension', 'number', 'duration', 'fontWeight', 'fontFamily', 'cubicBezier']
export const isEditable = (type: TokenType) => editableTypes.includes(type)

/** A value as it is typed: references as {name}, colors as hex, sizes as 12px. */
export const valueToText = (token: Token, mode?: string) => valueText(token.type, valueIn(token, mode), key => '{' + key + '}')

const fail = (message: string): never => { throw new Error(message) }

/** Reads what a person typed as a value of the given type. Throws a sentence that says what is wrong. */
export function parseValue(type: TokenType, input: string): unknown {
  const text = input.trim()
  if (!text) fail('Enter a value.')
  if (isAlias(text as unknown)) return text
  if (/^\{.*\}$/.test(text)) fail('A reference is written {token.name}.')
  switch (type) {
    case 'color': {
      if (/^#[0-9a-f]{3}$/i.test(text)) return hexColor('#' + [...text.slice(1)].map(c => c + c).join(''))
      if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(text)) return hexColor(text)
      const found = readValue(text)
      return 'type' in found && found.type === 'color' ? found.value : fail('Enter a hex color such as #304EE2, or a reference such as {action.primary}.')
    }
    case 'dimension': {
      const match = /^(-?\d*\.?\d+)\s*(px|rem)?$/.exec(text)
      return match ? { value: parseFloat(match[1]), unit: match[2] || 'px' } : fail('Enter a size such as 12px or 0.75rem.')
    }
    case 'duration': {
      const match = /^(\d*\.?\d+)\s*(ms|s)?$/.exec(text)
      return match ? { value: parseFloat(match[1]), unit: match[2] || 'ms' } : fail('Enter a time such as 200ms or 1.6s.')
    }
    case 'number': return /^-?\d*\.?\d+$/.test(text) ? Number(text) : fail('Enter a number.')
    case 'fontWeight': {
      if (/^\d+$/.test(text)) return Number(text)
      return tokenSchema.safeParse({ type: 'fontWeight', value: text }).success ? text : fail('Enter a weight from 1 to 1000, or a name such as bold.')
    }
    case 'fontFamily': {
      const names = text.split(',').map(name => name.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
      return names.length ? (names.length === 1 ? names[0] : names) : fail('Enter a font name.')
    }
    case 'cubicBezier': {
      const numbers = text.replace(/^cubic-bezier\(|\)$/g, '').split(',').map(part => Number(part.trim()))
      return numbers.length === 4 && numbers.every(Number.isFinite) ? numbers : fail('Enter four numbers, such as 0, 0, 0.2, 1.')
    }
    default: return fail('Declar edits this kind of value through the conversation. Ask it for the change.')
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** A token with a value per mode: the first mode is `value`. Another mode follows it only when it has no value of its own; one that
 *  matches keeps its value, so a later edit of the first mode never moves it. */
function withValues(base: Token, system: Pick<System, 'modes'>, values: Record<string, unknown>): Token {
  const modes = modesOf(system)
  const first = modes.length ? values[modes[0]] : values['']
  const others: Record<string, unknown> = {}
  for (const mode of modes.slice(1)) if (mode in values) others[mode] = values[mode]
  const { modes: _dropped, ...rest } = base
  const next = { ...rest, value: first, ...(Object.keys(others).length ? { modes: others } : {}) }
  return tokenSchema.parse(next)
}

/** What changed, in a line: `action.focus Dark: {action.primary} to #3452E2`. */
export function summary(key: string, before: Token, after: Token, system: System) {
  const lines: string[] = []
  for (const mode of modesOf(system).length ? modesOf(system) : ['']) {
    const a = valueToText(before, mode || undefined), b = valueToText(after, mode || undefined)
    if (a !== b) lines.push(key + (mode ? ' ' + mode : '') + ': ' + a + ' to ' + b)
  }
  // The new text leads, so the summary says what the description now is (recheck-11290dc)
  if (before.description !== after.description) lines.push(key + ' description: ' + (after.description || 'removed'))
  return lines.join('\n')
}

export type TokenEdit = { description: string; values: Record<string, string>
  /** A shadow's or a text style's fields, as its Add dialog has them, keyed by mode as `values` (sc-elevation-edit) */ parts?: Record<string, Record<string, string>>
  /** A new name: the token moves to it and every alias to it follows (build questions 17 Dec 13:35) */ name?: string
  /** A font family picked from Google Fonts, Fontshare or this Mac, as in its Add dialog */ font?: FontSource }

/** The fields of a one-layer shadow or a text style as they are typed, references as {name}; undefined for any other value */
export function partsOf(token: Token, mode?: string): Record<string, string> | undefined {
  const fields = token.type === 'shadow' ? shadowParts : token.type === 'typography' ? typographyParts : undefined
  const value = valueIn(token, mode) as Record<string, unknown> | unknown[] | string
  if (!fields || typeof value !== 'object' || Array.isArray(value)) return undefined
  return Object.fromEntries(fields.map(([part, , type]) => [part, value[part] === undefined ? '' : valueText(type, value[part], key => '{' + key + '}')]))
}

/** A shadow or text style from its typed fields; a field left as it was keeps its exact value */
function fromParts(token: Token, mode: string | undefined, typed: Record<string, string>) {
  const fields = token.type === 'shadow' ? shadowParts : typographyParts
  const now = valueIn(token, mode) as Record<string, unknown>, shown = partsOf(token, mode) ?? {}
  const value: Record<string, unknown> = {}
  for (const [part, label, type] of fields) {
    const text = (typed[part] ?? '').trim()
    if (text === shown[part]) { if (now[part] !== undefined) value[part] = now[part]; continue }
    try { value[part] = parseValue(type, text) } catch (error) { fail(label + ': ' + (text ? (error as Error).message : 'enter a value or a token.')) }
  }
  return value
}

/**
 * The draft for editing a token. `values` holds the text in each mode, keyed by mode name ('' when the system has no modes).
 * Returns undefined when nothing changed. Throws a sentence for a value that cannot be read.
 */
export function editTokenDraft(system: System, key: string, edit: TokenEdit): Draft | undefined {
  const before = system.tokens[key]
  if (!before) fail('There is no token ' + key + '.')
  const values: Record<string, unknown> = {}
  if (isEditable(before.type)) {
    for (const mode of modesOf(system).length ? modesOf(system) : ['']) {
      const text = edit.values[mode] ?? ''
      if (!text.trim() && mode !== (modesOf(system)[0] ?? '')) continue
      // A value left as it was keeps its exact numbers; reading it back from text would round them
      if (text.trim() === valueToText(before, mode || undefined)) { values[mode] = valueIn(before, mode || undefined); continue }
      try { values[mode] = parseValue(before.type, text) } catch (error) { fail((mode ? mode + ': ' : '') + (error as Error).message) }
    }
  }
  // A shadow or a text style takes a value per mode from its Add dialog's fields, as every type does (Mode values FINAL v2,
  // 17 Dec 14:00); a later mode with no field typed follows the first
  const composite = !!edit.parts && !!partsOf(before)
  if (composite) for (const mode of modesOf(system).length ? modesOf(system) : ['']) {
    const typed = edit.parts![mode]
    if (typed && Object.values(typed).some(text => text.trim())) values[mode] = fromParts(before, mode || undefined, typed)
    else if (mode === (modesOf(system)[0] ?? '')) values[mode] = valueIn(before)
  }
  // A font from this Mac falls back to system-ui, and where it comes from is kept, as Add does (sc-typography-add-family-mac-filled)
  if (before.type === 'fontFamily' && edit.font === 'mac') for (const mode of Object.keys(values)) values[mode] = [...[values[mode] as string | string[]].flat().filter(name => name !== 'system-ui'), 'system-ui']
  const sourced = before.type === 'fontFamily' && edit.font ? { extensions: { ...before.extensions, [fontKey]: { ...(before.extensions?.[fontKey] as object | undefined), source: edit.font } } } : {}
  const after = isEditable(before.type) || composite
    ? withValues({ ...before, ...sourced, description: edit.description.trim() }, system, values)
    : { ...before, description: edit.description.trim() }
  const name = (edit.name ?? key).trim()
  if (name !== key) return renameDraft(system, key, name, before, after)
  if (same(after, before)) return undefined
  const draft: Draft = { title: 'Edit ' + key, rationale: summary(key, before, after, system) || 'Edited ' + key + '.', changes: [{ kind: 'token', id: key, value: after }] }
  applyChanges(system, draft.changes)
  return draft
}

/** Every alias to `from` in a value pointed at `to`, the rest as written */
function realias(value: unknown, from: string, to: string): unknown {
  if (typeof value === 'string') return value === '{' + from + '}' ? '{' + to + '}' : value
  if (Array.isArray(value)) return value.map(part => realias(part, from, to))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, part]) => [k, realias(part, from, to)]))
  return value
}

/** A rename from the Edit panel (build questions 17 Dec 13:35, card "Yes, and references follow"): one change that moves
 *  the token to its new name, with any edit made with it, and rewrites every alias to it in the system. Code that uses the old
 *  CSS name is the saver's to list (saveOwnEdit); Declar edits no app code. */
export function renameDraft(system: System, key: string, name: string, before: Token, after: Token): Draft {
  if (!name) fail('Name the token.')
  if (!/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(name)) fail('A name uses letters, digits, - and _, in parts split by dots.')
  if (Object.hasOwn(system.tokens, name) || system.unread?.[name]) fail(name + ' already exists.')
  if (Object.keys(system.tokens).some(other => other.startsWith(name + '.')) || Object.keys(system.tokens).some(other => other !== key && name.startsWith(other + '.'))) fail(name + ' is a group of other tokens.')
  const moved = realias(after, key, name) as Token
  const changes: Change[] = [{ kind: 'token', id: key, value: null }, { kind: 'token', id: name, value: moved }]
  for (const [id, token] of Object.entries(system.tokens)) {
    if (id === key) continue
    const next = realias(token, key, name) as Token
    if (!same(next, token)) changes.push({ kind: 'token', id, value: next })
  }
  const follows = changes.length - 2
  const edited = summary(name, before, after, system)
  const rationale = 'Renamed ' + key + ' to ' + name + (follows ? '; ' + follows + (follows === 1 ? ' reference follows' : ' references follow') : '') + '.' + (edited ? '\n' + edited : '')
  const draft: Draft = { title: 'Rename ' + key + ' to ' + name, rationale, changes }
  applyChanges(system, draft.changes)
  return draft
}

/** Where a font family token's font comes from (build questions 16 Dec 17:45, 20:50 answer): kept in $extensions, so the
 *  exported CSS loads a Google Fonts or Fontshare family; a Mac's own font is written with the system-ui fallback */
export type FontSource = 'google' | 'fontshare' | 'mac'
export const fontKey = 'org.declar.font'
export const typographyParts = [['fontFamily', 'Font family', 'fontFamily'], ['fontSize', 'Font size', 'dimension'], ['fontWeight', 'Font weight', 'fontWeight'], ['lineHeight', 'Line height', 'number'], ['letterSpacing', 'Letter spacing', 'dimension']] as const
export const shadowParts = [['offsetX', 'X', 'dimension'], ['offsetY', 'Y', 'dimension'], ['blur', 'Blur', 'dimension'], ['spread', 'Spread', 'dimension'], ['color', 'Color', 'color']] as const
export type NewToken = { key: string; type: TokenType; description: string; values: Record<string, string>
  /** A text style's five parts, each a value or a {token} (typography: one value for every mode) */ parts?: Record<string, string>
  /** A font family picked from Google Fonts, Fontshare or this Mac */ font?: FontSource
  /** What a size or number is for in type (a font size named size.display is Typography whatever its name) */ role?: FontRole }
export type FontRole = 'fontSize' | 'lineHeight' | 'letterSpacing'

/** The draft for a new token. Every mode needs a value, or reads the first mode's when it is left empty. */
export function addTokenDraft(system: System, input: NewToken): Draft {
  const key = input.key.trim()
  if (!key) fail('Name the token.')
  if (Object.hasOwn(system.tokens, key)) fail(key + ' already exists.')
  const values: Record<string, unknown> = {}
  const modes = modesOf(system).length ? modesOf(system) : ['']
  // A text style: its five parts, the same in every mode (sc-typography-add-style)
  if (input.type === 'typography') {
    const value: Record<string, unknown> = {}
    for (const [part, label, type] of typographyParts) {
      const text = input.parts?.[part] ?? ''
      try { value[part] = parseValue(type, text) } catch (error) { fail(label + ': ' + (text.trim() ? (error as Error).message : 'enter a value or a token.')) }
      const ref = isAlias(value[part]) ? (value[part] as string).slice(1, -1) : undefined
      if (ref && !system.tokens[ref]) fail(label + ': there is no token ' + ref + '.')
    }
    const token = { type: 'typography', value, description: input.description.trim() } as Token
    const draft: Draft = { title: 'Add ' + key, rationale: key + ': ' + valueToText(token) + '.', changes: [{ kind: 'token', id: key, value: token }] }
    applyChanges(system, draft.changes)
    return draft
  }
  // A shadow: X, Y, Blur, Spread and Color, one value for every mode (sc-elevation-add; DTCG shadow)
  if (input.type === 'shadow') {
    const value: Record<string, unknown> = {}
    for (const [part, label, type] of shadowParts) {
      const text = input.parts?.[part] ?? ''
      try { value[part] = parseValue(type, text) } catch (error) { fail(label + ': ' + (text.trim() ? (error as Error).message : 'enter a value.')) }
    }
    const token = withValues({ type: 'shadow', value, description: input.description.trim() } as Token, system, { [modes[0]]: value })
    const draft: Draft = { title: 'Add ' + key, rationale: key + ': ' + valueToText(token) + '.', changes: [{ kind: 'token', id: key, value: token }] }
    applyChanges(system, draft.changes)
    return draft
  }
  for (const mode of modes) {
    const text = input.values[mode] ?? ''
    if (!text.trim() && mode !== modes[0]) continue
    try { values[mode] = parseValue(input.type, text) } catch (error) { fail((mode ? mode + ': ' : '') + (error as Error).message) }
  }
  // A font on this Mac only falls back to system-ui where the app doesn't ship it (sc-typography-add-family-mac-filled)
  if (input.type === 'fontFamily' && input.font === 'mac') for (const mode of Object.keys(values)) values[mode] = [...[values[mode] as string | string[]].flat().filter(name => name !== 'system-ui'), 'system-ui']
  const base = { type: input.type, value: values[modes[0]], description: input.description.trim(), ...(input.type === 'fontFamily' && input.font ? { extensions: { [fontKey]: { source: input.font } } } : input.role ? { extensions: { [fontKey]: { role: input.role } } } : {}) } as Token
  const token = withValues(base, system, values)
  const draft: Draft = { title: 'Add ' + key, rationale: key + ': ' + modes.map(mode => (mode ? mode + ' ' : '') + valueToText(token, mode || undefined)).join(', ') + '.', changes: [{ kind: 'token', id: key, value: token }] }
  applyChanges(system, draft.changes)
  return draft
}

/**
 * The draft for a new mode: the system's mode list, and a value for the new mode on every token that differs there from the
 * first mode. A mode with no value of its own follows the first, so copies of the first mode need nothing written.
 * A system without modes names the one it has (`first`).
 */
export function addModeDraft(system: System, input: { name: string; from?: string; first?: string }): Draft {
  const name = modeName.safeParse(input.name)
  if (!name.success) fail('Name the mode with letters, numbers, spaces, dashes or underscores.')
  const existing = modesOf(system)
  const first = input.first?.trim()
  const list = existing.length ? existing : [first || fail('Name the mode this system has now.')]
  const added = name.data!
  if (list.some(mode => mode.toLowerCase() === added.toLowerCase())) fail('There is already a mode called ' + added + '.')
  const from = input.from && list.includes(input.from) ? input.from : list[0]
  const changes: Change[] = [{ kind: 'modes', id: 'modes', value: [...list, added] }]
  if (from !== list[0]) {
    for (const [key, token] of Object.entries(system.tokens)) {
      const value = valueIn(token, existing.length ? from : undefined)
      if (!same(value, token.value)) changes.push({ kind: 'token', id: key, value: tokenSchema.parse({ ...token, modes: { ...token.modes, [added]: value } }) })
    }
  }
  const draft: Draft = { title: 'Add ' + added + ' mode', rationale: 'Every token has a value in ' + added + ', starting from ' + from + '.', changes }
  applyChanges(system, draft.changes)
  return draft
}

/** The draft that removes a token. Throws when another token still refers to it. */
export function removeTokenDraft(system: System, key: string): Draft {
  if (!system.tokens[key]) fail('There is no token ' + key + '.')
  const draft: Draft = { title: 'Remove ' + key, rationale: 'Removes ' + key + '.', changes: [{ kind: 'token', id: key, value: null }] }
  applyChanges(system, draft.changes)
  return draft
}

// ---------- Components and guidelines
export const slugOf = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

export type ComponentFields = { name: string; description: string; source: string; example: string; story: string }
const componentFields = ['name', 'description', 'source', 'example', 'story'] as const

/** The draft for editing a component, or for adding one when `id` is not in the system yet (its id is made from the name). */
export function componentDraft(system: System, id: string | undefined, fields: ComponentFields): Draft | undefined {
  const before = id ? system.components[id] : undefined
  const key = id ?? slugOf(fields.name)
  if (!key) fail('Name the component.')
  if (!before && Object.hasOwn(system.components, key)) fail('There is already a component called ' + system.components[key].name + '.')
  const parsed = componentSchema.safeParse({ ...before, ...fields, name: fields.name.trim(), story: fields.story.trim() })
  if (!parsed.success) fail(parsed.error.issues.some(issue => issue.path[0] === 'story') ? 'The Storybook link must start with http:// or https://.' : 'Name the component.')
  const after = parsed.data!
  if (before && same(before, after)) return undefined
  const changed = componentFields.filter(field => !before || before[field] !== after[field])
  const draft: Draft = before
    ? { title: 'Edit ' + before.name, rationale: 'Changed ' + changed.join(', ') + ' of ' + before.name + '.', changes: [{ kind: 'component', id: key, value: after }] }
    : { title: 'Add ' + after.name, rationale: 'Adds the ' + after.name + ' component.', changes: [{ kind: 'component', id: key, value: after }] }
  applyChanges(system, draft.changes)
  return draft
}

export type GuidelineFields = { name: string; body: string }
export function guidelineDraft(system: System, id: string | undefined, fields: GuidelineFields): Draft | undefined {
  const before = id ? system.guidelines[id] : undefined
  const key = id ?? slugOf(fields.name)
  if (!key) fail('Name the guideline.')
  if (!before && Object.hasOwn(system.guidelines, key)) fail('There is already a guideline called ' + system.guidelines[key].name + '.')
  const parsed = guidelineSchema.safeParse({ name: fields.name.trim(), body: fields.body })
  if (!parsed.success) fail('Name the guideline.')
  const after = parsed.data!
  if (before && same(before, after)) return undefined
  const draft: Draft = before
    ? { title: 'Edit ' + before.name, rationale: 'Changed ' + (['name', 'body'] as const).filter(field => before[field] !== after[field]).join(' and ') + ' of ' + before.name + '.', changes: [{ kind: 'guideline', id: key, value: after }] }
    : { title: 'Add ' + after.name, rationale: 'Adds the ' + after.name + ' guideline.', changes: [{ kind: 'guideline', id: key, value: after }] }
  applyChanges(system, draft.changes)
  return draft
}
