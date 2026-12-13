// GitHub Primer, from @primer/primitives (MIT), in full (D072): every token the package documents in dist/docs, with Primer's
// own names, aliases, descriptions, $deprecated and $extensions, plus the base color scales the functional colors point at
// (src/tokens/base/color). Each of the 14 themes is a mode. A theme's value is the alias Primer's source gives it (its
// org.primer.overrides entry for that theme, else the token's $value), checked against the value the package publishes for
// that theme (dist/docs/functional/themes/<theme>.json); where the alias doesn't give that value (an alpha applied to an
// alias, which DTCG can't write), the published value is used. Nothing is typed in by hand.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { applyChanges, emptySystem, importChanges, importTokens, type System } from '../../shared/system.ts'
import { fetchPackage } from './fetch.ts'
import { parseJson5 } from './json5.ts'

export const version = '11.10.1'
export const modeNames: Record<string, string> = {
  light: 'Light', dark: 'Dark', 'light-colorblind': 'Light colorblind', 'dark-colorblind': 'Dark colorblind',
  'light-tritanopia': 'Light tritanopia', 'dark-tritanopia': 'Dark tritanopia', 'dark-dimmed': 'Dark dimmed',
  'light-high-contrast': 'Light high contrast', 'dark-high-contrast': 'Dark high contrast',
  'light-colorblind-high-contrast': 'Light colorblind high contrast', 'dark-colorblind-high-contrast': 'Dark colorblind high contrast',
  'light-tritanopia-high-contrast': 'Light tritanopia high contrast', 'dark-tritanopia-high-contrast': 'Dark tritanopia high contrast',
  'dark-dimmed-high-contrast': 'Dark dimmed high contrast'
}
type Node = Record<string, unknown>
type Doc = { path: string[]; value: unknown; type?: string; original: Node }
const isObject = (value: unknown): value is Node => !!value && typeof value === 'object' && !Array.isArray(value)

/** Each token leaf of a DTCG tree, by dotted path, in source order. */
function leaves(node: unknown, path: string[] = [], out = new Map<string, Node>()) {
  if (isObject(node) && '$value' in node) { out.set(path.join('.'), node); return out }
  if (isObject(node)) for (const [key, child] of Object.entries(node)) if (!key.startsWith('$')) leaves(child, [...path, key], out)
  return out
}
// The base color files each theme stacks, later ones winning. Found by matching every theme's published values (the
// package doesn't ship its theme config): colorblind and tritanopia themes use the plain scales with their own overrides.
const highContrast = (theme: string) => theme.endsWith('high-contrast')
const stackOf = (theme: string) => theme.startsWith('light')
  ? ['display-light', 'light', ...(highContrast(theme) ? ['light.high-contrast'] : [])]
  : ['display-dark', 'dark', ...(theme.startsWith('dark-dimmed') ? ['dark.dimmed'] : highContrast(theme) ? ['dark.high-contrast'] : [])]
// Primer's overrides name the colorblind themes by their filter
const overrideKey = (theme: string) => theme.replace('colorblind', 'protanopia-deuteranopia')

const hex2 = (n: number) => Math.round(n * 255).toString(16).padStart(2, '0')
function hexOf(color: Node): string {
  if (typeof color.hex === 'string') return color.hex.toLowerCase()
  let [r, g, b] = color.components as number[]
  if (color.colorSpace === 'hsl') {
    const s = g / 100, l = b / 100, h = r, a = s * Math.min(l, 1 - l)
    const f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }
    ;[r, g, b] = [f(0), f(8), f(4)]
  }
  return '#' + [r, g, b].map(hex2).join('')
}
/** A published #rrggbb(aa) as a DTCG 2025.10 color, its hex kept beside the components */
const colorOf = (hex: string) => {
  const [r, g, b, a] = [1, 3, 5, 7].map(i => hex.length > i ? parseInt(hex.slice(i, i + 2), 16) / 255 : undefined)
  return { colorSpace: 'srgb', components: [r, g, b], ...(a === undefined ? {} : { alpha: Number(a.toFixed(4)) }), hex: hex.slice(0, 7) }
}
const withAlpha = (hex: string, alpha?: unknown) => typeof alpha !== 'number' || alpha === 1 ? hex : hex.slice(0, 7) + hex2(alpha)

/** The package read: a DTCG Resolver document of every token, and what the package publishes for each theme's colors. */
export function source() {
  const { root, license } = fetchPackage('@primer/primitives', version)
  const docsDir = join(root, 'dist/docs')
  const themes = Object.keys(modeNames).filter(id => readdirSync(join(docsDir, 'functional/themes')).includes(id + '.json'))
  if (themes.length !== 14) throw new Error('Expected 14 Primer themes, found ' + themes.length)
  const read = (file: string) => Object.values(JSON.parse(readFileSync(file, 'utf8')) as Record<string, Doc>)
  const themeDocs = Object.fromEntries(themes.map(theme => [theme, read(join(docsDir, 'functional/themes', theme + '.json'))]))
  // Every other documented file: one value in every theme
  const files = readdirSync(docsDir, { recursive: true }).map(String).filter(file => file.endsWith('.json') && !file.startsWith('functional/themes')).sort()
  const plain = files.flatMap(file => read(join(docsDir, file)))
  // size-fine and size-coarse give the same names for fine and coarse pointers: a second dimension Declar's one mode set
  // can't hold yet (D075's second modifier). The fine pointer's values are kept; the coarse ones are listed as left out.
  const coarse = files.filter(file => file.endsWith('size-coarse.json')).flatMap(file => read(join(docsDir, file))).map(doc => doc.path.join('.'))
  const single = plain.filter((doc, index) => !(coarse.includes(doc.path.join('.')) && plain.findIndex(other => other.path.join('.') === doc.path.join('.')) !== index))

  // Base colors, per theme from its stack of files
  const colorDir = join(root, 'src/tokens/base/color')
  const layer = (name: string) => leaves(parseJson5(readFileSync(join(colorDir, name.startsWith('dark') || name === 'display-dark' ? 'dark' : 'light', name + '.json5'), 'utf8')))
  const layers = Object.fromEntries([...new Set(themes.flatMap(stackOf))].map(name => [name, layer(name)]))
  const baseIn = (theme: string) => new Map(stackOf(theme).flatMap(name => [...layers[name]]))
  const baseOrder = [...new Set(['light', 'light.high-contrast', 'display-light', 'dark', 'dark.dimmed', 'dark.high-contrast', 'display-dark'].flatMap(name => [...(layers[name]?.keys() ?? [])]))]

  const publishedIn: Record<string, Map<string, string>> = Object.fromEntries(themes.map(theme => [theme, new Map(themeDocs[theme].filter(doc => doc.type === 'color').map(doc => [doc.path.join('.'), String(doc.value).toLowerCase()]))]))
  const originals = new Map<string, Node>()
  for (const doc of themeDocs.light) originals.set(doc.path.join('.'), doc.original)
  // What a token says for a theme: its override for that theme (an alias, a value, or only an alpha), else its own value
  const said = (original: Node, theme: string): { value: unknown; alpha?: unknown } => {
    const overrides = (original.$extensions as Node | undefined)?.['org.primer.overrides'] as Node | undefined
    const own = overrides?.[overrideKey(theme)]
    if (own === undefined) return { value: original.$value, alpha: original.alpha }
    if (isObject(own) && ('$value' in own || 'alpha' in own)) return { value: '$value' in own ? own.$value : original.$value, alpha: 'alpha' in own ? own.alpha : original.alpha }
    return { value: own, alpha: original.alpha }
  }
  // Resolves a color as Primer's build does, to compare with what it publishes
  const resolve = (value: unknown, alpha: unknown, theme: string, base: Map<string, Node>, depth = 0): string | undefined => {
    if (typeof value === 'string' && /^\{.+\}$/.test(value)) {
      const id = value.slice(1, -1), functional = originals.get(id)
      if (depth > 8) return undefined
      // An alias in Declar carries no alpha: a token on the way that applies one can't be pointed at for this value
      // A color token on the way holds what the package publishes for this theme (built that way below)
      const held = depth > 0 || alpha === undefined ? publishedIn[theme]?.get(id) : undefined
      if (functional && held) return held
      if (functional) { const next = said(functional, theme); return typeof next.alpha === 'number' && next.alpha !== 1 ? undefined : resolve(next.value, alpha, theme, base, depth + 1) }
      const node = base.get(id)
      return node && resolve(node.$value, alpha ?? node.alpha, theme, base, depth + 1)
    }
    if (isObject(value) && Array.isArray(value.components)) return withAlpha(hexOf(value), alpha ?? value.alpha)
    return typeof value === 'string' && value.startsWith('#') ? withAlpha(value.toLowerCase(), alpha) : undefined
  }

  type Entry = { node: Node; values: Record<string, unknown> }
  const entries = new Map<string, Entry>()
  const published: Record<string, Record<string, string>> = {}
  let literal = 0
  for (const id of baseOrder) {
    // Primer puts some alphas beside $value (not DTCG); a color takes it in, as DTCG 2025.10 writes alpha
    const values = Object.fromEntries(themes.map(theme => {
      const node = baseIn(theme).get(id)
      if (!node || typeof node.alpha !== 'number' || node.alpha === 1) return [theme, node?.$value]
      return [theme, isObject(node.$value) ? { ...node.$value, alpha: node.alpha } : colorOf(resolve(node.$value, node.alpha, theme, baseIn(theme))!)]
    }))
    const top = stackOf('light').map(name => layers[name].get(id)).filter(Boolean).pop() ?? [...Object.values(layers)].map(map => map.get(id)).find(Boolean)!
    entries.set(id, { node: top, values })
  }
  for (const theme of themes) {
    published[modeNames[theme]] = {}
    const base = baseIn(theme)
    for (const doc of themeDocs[theme]) {
      const id = doc.path.join('.'), original = originals.get(id)!
      const entry = entries.get(id) ?? (entries.set(id, { node: original, values: {} }), entries.get(id)!)
      const given = said(original, theme)
      if (doc.type !== 'color') { entry.values[theme] = given.value; continue }
      published[modeNames[theme]][id] = String(doc.value).toLowerCase()
      const alias = typeof given.value === 'string' && /^\{.+\}$/.test(given.value) && (given.alpha === undefined || given.alpha === 1)
      const same = resolve(given.value, given.alpha, theme, base) === String(doc.value).toLowerCase()
      // A hex string (Primer's older form) is written as a DTCG 2025.10 color, its hex kept
      if (same && (alias || given.alpha === undefined || given.alpha === 1)) entry.values[theme] = typeof given.value === 'string' && given.value.startsWith('#') ? colorOf(given.value.toLowerCase()) : given.value
      else { entry.values[theme] = colorOf(String(doc.value).toLowerCase()); literal++ }
    }
  }
  for (const doc of single) {
    const id = doc.path.join('.')
    if (!entries.has(id)) entries.set(id, { node: doc.original, values: Object.fromEntries(themes.map(theme => [theme, doc.original.$value])) })
  }

  // The DTCG tree: the Light value with the token's own words; each other theme overrides what differs
  const words = (node: Node) => Object.fromEntries(['$type', '$description', '$deprecated', '$extensions'].filter(key => key in node).map(key => [key, node[key]]))
  const put = (tree: Node, id: string, node: Node) => {
    const path = id.split('.')
    let at = tree
    for (const part of path.slice(0, -1)) at = (isObject(at[part]) ? at[part] : (at[part] = {})) as Node
    at[path[path.length - 1]] = node
  }
  const tree: Node = {}
  const contexts: Record<string, Node[]> = Object.fromEntries(themes.map(theme => [modeNames[theme], theme === 'light' ? [] : [{}]]))
  for (const [id, { node, values }] of entries) {
    put(tree, id, { ...words(node), $value: values.light })
    for (const theme of themes.slice(1)) {
      if (JSON.stringify(values[theme]) === JSON.stringify(values.light)) continue
      put(contexts[modeNames[theme]][0], id, { ...('$type' in node ? { $type: node.$type } : {}), $value: values[theme] })
    }
  }
  const doc = {
    $schema: 'https://www.designtokens.org/schemas/2025.10/resolver.json', version: '2025.10', name: 'Primer',
    sets: { tokens: { sources: [tree] } },
    modifiers: { theme: { contexts, default: modeNames.light } },
    resolutionOrder: [{ $ref: '#/sets/tokens' }, { $ref: '#/modifiers/theme' }]
  }
  return { doc, published, license, count: entries.size, literal, leftOut: coarse.map(id => id + ' (coarse pointer)') }
}

export function convert() {
  const { doc, license, leftOut } = source()
  const result = importTokens(doc)
  if (result.issues.length) throw new Error('Primer: ' + result.issues.join(' '))
  const system = applyChanges({ ...emptySystem('Primer'), version: 2 }, importChanges(result, emptySystem()))
  system.description = 'GitHub’s design system, from @primer/primitives ' + version + ' (MIT), in full: every token in 14 themes with Primer’s own names, aliases and notes.' +
    (leftOut.length ? ' Touch-pointer sizes (' + leftOut.length + ') wait for a second setting beside the themes.' : '')
  // Color groups, as Primer's own Figma extension names them
  const groups: Record<string, string[]> = {}
  for (const [id, token] of Object.entries(system.tokens)) {
    if (token.type !== 'color') continue
    const group = ((token.extensions?.['org.primer.figma'] as { group?: string } | undefined)?.group || '').trim()
    const name = group ? (group === 'component (internal)' ? 'internal component' : group) + ' colors' : id.startsWith('base.') ? 'base colors' : 'component colors'
    ;(groups[name] ??= []).push(id)
  }
  return {
    license, source: 'https://www.npmjs.com/package/@primer/primitives/v/' + version, package: '@primer/primitives ' + version,
    system: system as System, groups,
    strip: ['bgColor.success.emphasis', 'fgColor.accent', 'fgColor.default', 'fgColor.muted'],
    mark: 'github', kind: 'Product system', org: 'GitHub'
  }
}
