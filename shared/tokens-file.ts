// A tokens file in the repo is code too (D043): Import from code finds DTCG files and Tokens Studio exports next to the CSS.
// DTCG goes to importTokens as it is; a Tokens Studio file (value/type without $, sets at the top, $themes) becomes DTCG
// first, each theme a mode.
import { readColor, readValue } from './css-tokens.ts'

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)

/** dtcg when any token has $value, tokens-studio when tokens carry value and type, otherwise undefined. */
export function tokensFormat(input: unknown): 'dtcg' | 'tokens-studio' | undefined {
  let found: 'dtcg' | 'tokens-studio' | undefined
  const walk = (node: unknown, depth: number) => {
    if (found || !isObject(node) || depth > 12) return
    if ('$value' in node) { found = 'dtcg'; return }
    if ('value' in node && typeof node.type === 'string') { found = 'tokens-studio'; return }
    for (const [key, child] of Object.entries(node)) if (key !== '$themes' && key !== '$metadata') walk(child, depth + 1)
  }
  walk(input, 0)
  return found
}

/** How many tokens a file holds (the scan compares it with the stylesheets). */
export function countTokens(input: unknown) {
  let n = 0
  const walk = (node: unknown) => {
    if (!isObject(node)) return
    if ('$value' in node || ('value' in node && typeof node.type === 'string')) { n++; return }
    for (const [key, child] of Object.entries(node)) if (key !== '$themes' && key !== '$metadata') walk(child)
  }
  walk(input)
  return n
}

// Tokens Studio types, as DTCG types
const types: Record<string, string> = {
  color: 'color', spacing: 'dimension', sizing: 'dimension', dimension: 'dimension', borderRadius: 'dimension', borderWidth: 'dimension',
  fontSizes: 'dimension', letterSpacing: 'dimension', paragraphSpacing: 'dimension', fontFamilies: 'fontFamily', fontWeights: 'fontWeight',
  lineHeights: 'number', opacity: 'number', number: 'number', duration: 'duration'
}

function value(type: string, raw: unknown): unknown {
  if (typeof raw === 'string' && /^\{[^}]+\}$/.test(raw.trim())) return raw.trim()
  if (type === 'color' && typeof raw === 'string') return raw.startsWith('#') ? raw : readColor(raw) ?? raw
  if (type === 'dimension') {
    if (typeof raw === 'number') return { value: raw, unit: 'px' }
    if (typeof raw === 'string' && /^-?[\d.]+$/.test(raw)) return { value: parseFloat(raw), unit: 'px' }
    const read = typeof raw === 'string' ? readValue(raw) : undefined
    return read && 'value' in read && read.type === 'dimension' ? read.value : raw
  }
  if (type === 'number' && typeof raw === 'string' && /^-?[\d.]+%?$/.test(raw)) return raw.endsWith('%') ? parseFloat(raw) / 100 : parseFloat(raw)
  if (type === 'fontWeight' && typeof raw === 'string' && /^\d+$/.test(raw)) return Number(raw)
  if (type === 'fontWeight' && typeof raw === 'string') return raw.toLowerCase().replace(/\s+/g, '-')
  if (type === 'duration' && typeof raw === 'string') { const m = /^([\d.]+)(ms|s)$/.exec(raw); return m ? { value: parseFloat(m[1]), unit: m[2] } : raw }
  return raw
}

function convert(node: unknown, issues: string[], path: string[] = []): Json {
  const out: Json = {}
  if (!isObject(node)) return out
  for (const [key, child] of Object.entries(node)) {
    if (key.startsWith('$') || !isObject(child)) continue
    if ('value' in child && typeof child.type === 'string') {
      const type = types[child.type]
      if (!type) { issues.push([...path, key].join('.') + ' is a ' + child.type + ' token, which Declar doesn’t read yet.'); continue }
      out[key] = { $type: type, $value: value(type, child.value), ...(typeof child.description === 'string' && child.description ? { $description: child.description } : {}) }
    } else {
      const group = convert(child, issues, [...path, key])
      if (Object.keys(group).length) out[key] = group
    }
  }
  return out
}

function merge(target: Json, source: Json) {
  for (const [key, child] of Object.entries(source)) {
    if (isObject(child) && !('$value' in child) && isObject(target[key])) merge(target[key] as Json, child)
    else target[key] = child
  }
  return target
}

/** A Tokens Studio export as a DTCG file, or a DTCG resolver document when it has two or more themes. */
export function tokensStudioToDtcg(input: unknown, name = 'Tokens') {
  const issues: string[] = []
  const doc = isObject(input) ? input : {}
  const order = isObject(doc.$metadata) && Array.isArray(doc.$metadata.tokenSetOrder) ? doc.$metadata.tokenSetOrder.map(String) : Object.keys(doc).filter(key => !key.startsWith('$'))
  // A single-file export with no sets holds tokens at the top level
  const hasSets = order.some(set => isObject(doc[set]) && !('value' in (doc[set] as Json)) && tokensFormat(doc[set]) === 'tokens-studio')
  const sets = hasSets ? Object.fromEntries(order.filter(set => isObject(doc[set])).map(set => [set, convert(doc[set], issues)])) : { tokens: convert(doc, issues) }
  const themes = Array.isArray(doc.$themes) ? doc.$themes.filter(isObject) : []
  const tree = (enabled: string[]) => enabled.reduce((all, set) => merge(all, structuredClone(sets[set] ?? {})), {} as Json)
  if (themes.length < 2) return { document: tree(Object.keys(sets)), modes: [] as string[], issues }
  const modes = themes.map(theme => String(theme.name ?? 'Theme'))
  const enabledOf = (theme: Json) => Object.entries(isObject(theme.selectedTokenSets) ? theme.selectedTokenSets : {}).filter(([, state]) => state !== 'disabled').map(([set]) => set)
  const contexts = Object.fromEntries(themes.map((theme, index) => [modes[index], index === 0 ? [] : [tree(enabledOf(theme))]]))
  return {
    document: { version: '2025.10', name, sets: { tokens: { sources: [tree(enabledOf(themes[0]))] } }, modifiers: { mode: { contexts, default: modes[0] } }, resolutionOrder: [{ $ref: '#/sets/tokens' }, { $ref: '#/modifiers/mode' }] },
    modes, issues
  }
}
