import { z } from 'zod'

const id = z.string().min(1).max(160).regex(/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/)
const title = z.string().trim().min(1).max(120)
const text = z.string().max(30000)
const alias = z.string().regex(/^\{[a-zA-Z0-9_.-]+\}$/)
const color = z.object({ colorSpace: z.literal('srgb'), components: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)]), alpha: z.number().min(0).max(1).optional() })
const dimension = z.object({ value: z.number(), unit: z.enum(['px', 'rem']) })
const family = z.string().min(1).max(120)
export const tokenSchema = z.object({ description: text.default('') }).and(z.discriminatedUnion('type', [
  z.object({ type: z.literal('color'), value: z.union([color, alias]) }),
  z.object({ type: z.literal('dimension'), value: z.union([dimension, alias]) }),
  z.object({ type: z.literal('fontFamily'), value: z.union([alias, family, z.array(family).min(1).max(12)]) })
]))
export const componentSchema = z.object({ name: title, description: text, source: z.string().max(500).default(''), example: text.default(''), story: z.url({ protocol: /^https?$/ }).or(z.literal('')).default(''), specimen: z.enum(['button', 'input', 'badge', 'card', 'select', 'toggle']).optional() })
export const guidelineSchema = z.object({ name: title, body: text })
export const systemSchema = z.object({
  version: z.literal(1), name: title, description: text.default(''),
  tokens: z.record(id, tokenSchema),
  components: z.record(id, componentSchema),
  guidelines: z.record(id, guidelineSchema)
})
export const changeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('token'), id, value: tokenSchema.nullable() }),
  z.object({ kind: z.literal('component'), id, value: componentSchema.nullable() }),
  z.object({ kind: z.literal('guideline'), id, value: guidelineSchema.nullable() })
])
export const proposalInput = z.object({ title, rationale: z.string().trim().min(1).max(4000), changes: z.array(changeSchema).min(1).max(3000) })
export const section = { token: 'tokens', component: 'components', guideline: 'guidelines' } as const

export type System = z.infer<typeof systemSchema>
export type Token = z.infer<typeof tokenSchema>
export type Change = z.infer<typeof changeSchema>
export type EntryKind = Change['kind']
export type Draft = z.infer<typeof proposalInput>
export type Proposal = Draft & {
  id: string; author: string; base: string; created: string
  status: 'pending' | 'applied' | 'rejected'
  before: (Change['value'])[]
  appliedRevision?: string
}

export const emptySystem = (name = 'Untitled system'): System => ({ version: 1, name, description: '', tokens: {}, components: {}, guidelines: {} })

export function resolveToken(tokens: System['tokens'], key: string, visited = new Set<string>()): Token {
  const token = Object.hasOwn(tokens, key) ? tokens[key] : undefined
  if (!token) throw new Error('Unknown token ' + key)
  if (visited.has(key)) throw new Error('Circular token alias at ' + key)
  if (typeof token.value !== 'string' || !alias.safeParse(token.value).success) return token
  visited.add(key)
  const target = resolveToken(tokens, token.value.slice(1, -1), visited)
  if (target.type !== token.type) throw new Error('Alias type mismatch at ' + key)
  return target
}

export function cssName(key: string) {
  return '--' + key.replaceAll('.', '-')
}

export function validateSystem(input: unknown): System {
  const system = systemSchema.parse(input)
  const cssNames = new Set<string>()
  for (const key of Object.keys(system.tokens)) {
    resolveToken(system.tokens, key)
    const css = cssName(key)
    if (cssNames.has(css)) throw new Error('Conflicting CSS variable ' + css)
    cssNames.add(css)
  }
  return system
}

export function applyChanges(system: System, changes: Change[]): System {
  const next = structuredClone(system)
  for (const change of changes) {
    const entries = next[section[change.kind]] as Record<string, Change['value']>
    if (change.value === null) delete entries[change.id]
    else Object.defineProperty(entries, change.id, { value: change.value, enumerable: true, writable: true, configurable: true })
  }
  return validateSystem(next)
}

export function makeProposal(draftInput: unknown, system: System, base: string, author: string): Proposal {
  const draft = proposalInput.parse(draftInput)
  applyChanges(system, draft.changes)
  return {
    ...draft, base, author, id: crypto.randomUUID(), created: new Date().toISOString(), status: 'pending',
    before: draft.changes.map(change => {
      const entries = system[section[change.kind]]
      return Object.hasOwn(entries, change.id) ? entries[change.id] : null
    })
  }
}

// Role words agents use for an entry that its name may not contain.
const synonymGroups = [
  ['input', 'field', 'textfield', 'textbox', 'entry', 'form'],
  ['button', 'action', 'cta', 'submit'],
  ['select', 'dropdown', 'picker', 'combobox', 'choice', 'option'],
  ['toggle', 'switch', 'checkbox', 'preference'],
  ['badge', 'tag', 'chip', 'pill', 'status'],
  ['card', 'tile', 'container'],
  ['border', 'stroke', 'outline', 'hairline', 'divider', 'rule'],
  ['radius', 'corner', 'rounded', 'rounding'],
  ['spacing', 'gap', 'padding', 'margin', 'space'],
  ['color', 'colour', 'fill'],
  ['font', 'typeface', 'typography']
]
const stopWords = new Set(['a', 'an', 'and', 'or', 'the', 'of', 'for', 'to', 'in', 'on', 'with', 'by', 'is', 'use', 'using', 'my', 'our', 'need', 'want', 'component', 'components', 'token', 'tokens'])

/** Lowercase words of a query or identifier, with camelCase and PascalCase split apart. */
export function searchWords(text: string) {
  return text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(word => word && !stopWords.has(word))
}

function expand(word: string) {
  const stem = word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word
  const group = synonymGroups.find(group => group.includes(word) || group.includes(stem))
  return [...new Set([word, stem, ...(group ?? [])])]
}

/** The component name to import, taken from the example, such as TextInput from <TextInput />. */
export function exportName(component: { example?: string; name: string }) {
  return /^\s*<([A-Z][A-Za-z0-9]*)/.exec(component.example ?? '')?.[1] ?? component.name.replace(/(?:^|\s+)(\w)/g, (_, letter: string) => letter.toUpperCase())
}

/**
 * Rank approved entries by how many query words, or their synonyms, they contain.
 * Entries that match every word come first, then entries whose name or id matches.
 */
export function searchSystem(system: System, query: string, kind?: EntryKind) {
  const entries = (Object.keys(section) as EntryKind[]).filter(key => !kind || key === kind).flatMap(key =>
    Object.entries(system[section[key]]).map(([id, value]) => ({
      id, kind: key, name: 'name' in value ? value.name : id, value
    })))
  const words = [...new Set(searchWords(query))]
  if (!words.length) return entries
  return entries.map((entry, order) => {
    const title = ' ' + searchWords(entry.id + ' ' + entry.name + ('example' in entry.value ? ' ' + exportName(entry.value) : '')).join(' ') + ' '
    const raw = JSON.stringify(entry).toLowerCase()
    const body = title + searchWords(JSON.stringify(entry.value)).join(' ') + ' ' + raw
    let matched = 0
    let named = 0
    for (const word of words) {
      const options = expand(word)
      if (options.some(option => body.includes(option))) matched++
      if (options.some(option => title.includes(' ' + option))) named++
    }
    return { entry, order, matched, named }
  }).filter(result => result.matched > 0)
    .sort((a, b) => Number(b.matched === words.length) - Number(a.matched === words.length) || b.named - a.named || b.matched - a.matched || a.order - b.order)
    .map(result => result.entry)
}

export function hexColor(hex: string): z.infer<typeof color> {
  if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) throw new Error('Enter a six- or eight-digit hex color.')
  const parts = hex.slice(1).match(/.{2}/g)!.map(pair => parseInt(pair, 16) / 255)
  return { colorSpace: 'srgb', components: [parts[0], parts[1], parts[2]], ...(parts.length === 4 ? { alpha: parts[3] } : {}) }
}

export function tokenValue(token: Token): string {
  if (typeof token.value === 'string') return token.value
  if (Array.isArray(token.value)) return token.value.join(', ')
  if ('unit' in token.value) return token.value.value + token.value.unit
  const rgba = [...token.value.components, ...(token.value.alpha !== undefined && token.value.alpha !== 1 ? [token.value.alpha] : [])]
  return '#' + rgba.map(channel => Math.round(channel * 255).toString(16).padStart(2, '0')).join('')
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function importTokens(input: unknown, existing: System['tokens'] = {}) {
  if (!isObject(input)) throw new Error('Choose a DTCG JSON object.')
  const pending = new Map<string, Record<string, unknown>>()
  const issues: string[] = []
  function walk(node: Record<string, unknown>, path: string[], inherited: unknown) {
    const type = node.$type ?? inherited
    if (Object.hasOwn(node, '$value')) {
      const key = path.join('.')
      if (!id.safeParse(key).success || pending.has(key)) issues.push((key || 'Root') + ' has an invalid or duplicate token name.')
      else pending.set(key, { type, value: node.$value, description: node.$description })
      return
    }
    if ('$extends' in node) issues.push((path.join('.') || 'Root') + ' uses unsupported group extension.')
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('$') && key !== '$root') continue
      if (isObject(child)) walk(child, key === '$root' ? path : [...path, key], type)
      else issues.push([...path, key].join('.') + ' is not a token or group.')
    }
  }
  walk(input, [], undefined)
  function typeOf(key: string, trail = new Set<string>()): unknown {
    if (trail.has(key)) return undefined
    if (!pending.has(key)) return Object.hasOwn(existing, key) ? existing[key].type : undefined
    const entry = pending.get(key)!
    const value = entry.value
    if (entry.type || typeof value !== 'string' || !alias.safeParse(value).success) return entry.type
    trail.add(key)
    return typeOf(value.slice(1, -1), trail)
  }
  const tokens = new Map<string, Token>()
  for (const [key, entry] of pending) {
    const type = typeOf(key)
    let value = entry.value
    if (type === 'color' && typeof value === 'string' && value.startsWith('#')) {
      try { value = hexColor(value) } catch { /* Report below. */ }
    }
    const parsed = tokenSchema.safeParse({ ...entry, type, value })
    if (parsed.success) tokens.set(key, parsed.data)
    else issues.push(key + ' has an unsupported type or value.')
  }
  const combined = { ...existing, ...Object.fromEntries(tokens) }
  for (const key of tokens.keys()) {
    try { resolveToken(combined, key) } catch (error) { issues.push((error as Error).message) }
  }
  if (!pending.size && !issues.length) issues.push('This file contains no tokens.')
  if (!issues.length) {
    try { validateSystem({ ...emptySystem(), tokens: combined }) } catch (error) { issues.push((error as Error).message) }
  }
  return { tokens: Object.fromEntries(tokens), issues: [...new Set(issues)] }
}

export function writeDtcg(system: System) {
  const root: Record<string, unknown> = Object.create(null)
  for (const [key, token] of Object.entries(system.tokens).sort(([a], [b]) => a.localeCompare(b))) {
    const path = key.split('.')
    let group = root
    for (const part of path) {
      group = (group[part] ??= Object.create(null)) as Record<string, unknown>
    }
    group.$root = { $type: token.type, $value: token.value, ...(token.description ? { $description: token.description } : {}) }
  }
  function simplify(group: Record<string, unknown>): Record<string, unknown> {
    if (Object.keys(group).length === 1 && isObject(group.$root)) return group.$root
    return Object.fromEntries(Object.entries(group).map(([key, value]) => [key, key === '$root' ? value : simplify(value as Record<string, unknown>)]))
  }
  return JSON.stringify(simplify(root), null, 2) + '\n'
}

const genericFonts = new Set(['serif', 'sans-serif', 'monospace', 'system-ui', 'cursive', 'fantasy', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong'])

export function cssValue(token: Token) {
  if (typeof token.value === 'string' && alias.safeParse(token.value).success) return 'var(' + cssName(token.value.slice(1, -1)) + ')'
  if (token.type !== 'fontFamily') return tokenValue(token)
  return [token.value].flat().map(font => genericFonts.has(font) ? font : '"' + font.replace(/["\\\x00-\x1f\x7f]/g, character => '\\' + character.charCodeAt(0).toString(16) + ' ') + '"').join(', ')
}

export function writeCss(system: System) {
  return ':root {\n' + Object.entries(system.tokens).sort(([a], [b]) => a.localeCompare(b)).map(([key, token]) => '  ' + cssName(key) + ': ' + cssValue(token) + ';').join('\n') + '\n}\n'
}

export function writeDesign(system: System) {
  const groups = [['Colors', 'color'], ['Typography', 'fontFamily'], ['Layout', 'dimension']] as const
  const tokenSections = groups.map(([heading, type]) => {
    const lines = Object.entries(system.tokens).filter(([, token]) => token.type === type).map(([key, token]) => '- `' + key + '` — ' + tokenValue(token) + (token.description ? '. ' + token.description : ''))
    return lines.length ? '## ' + heading + '\n\n' + lines.join('\n') : ''
  })
  const fields = [
    ['colors', 'color', (key: string) => tokenValue(resolveToken(system.tokens, key))],
    ['typography', 'fontFamily', (key: string) => ({ fontFamily: tokenValue(resolveToken(system.tokens, key)) })],
    ['spacing', 'dimension', (key: string) => tokenValue(resolveToken(system.tokens, key))]
  ] as const
  const yaml = fields.flatMap(([name, type, convert]) => {
    const entries = Object.entries(system.tokens).filter(([, token]) => token.type === type)
    return entries.length ? [name + ':', ...entries.map(([key]) => '  ' + JSON.stringify(cssName(key).slice(2)) + ': ' + JSON.stringify(convert(key)))] : []
  })
  const frontMatter = ['---', 'version: alpha', 'name: ' + JSON.stringify(system.name), 'description: ' + JSON.stringify(system.description), ...yaml, '---'].join('\n')
  const components = Object.values(system.components).map(item => '### ' + item.name + '\n\n' + item.description + (item.source ? '\n\nImport from `' + item.source + '`.' : '') + (item.story ? '\n\n[Storybook](' + item.story + ')' : '') + (item.example ? '\n\n' + item.example : ''))
  const guidelines = Object.values(system.guidelines).map(item => '### ' + item.name + '\n\n' + item.body)
  return [frontMatter, '# ' + system.name, '## Overview\n\n' + system.description, ...tokenSections, components.length ? '## Components\n\n' + components.join('\n\n') : '', guidelines.length ? "## Do’s and Don’ts\n\n" + guidelines.join('\n\n') : ''].filter(Boolean).join('\n\n') + '\n'
}

export const exportSystem = { json: writeDtcg, css: writeCss, md: writeDesign } as const
export type ExportFormat = keyof typeof exportSystem
