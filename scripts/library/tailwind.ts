// Tailwind CSS's default theme, from the tailwindcss package (MIT), in full (D072): every variable theme.css writes in
// @theme default, in its order. A value Declar reads becomes a token; any other (line heights as calc(), tracking in em,
// animations, aspect ratios, the default-* settings) comes in as written and is listed in Tokens.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyChanges, cssName, emptySystem, importChanges, importTokens, type System } from '../../shared/system.ts'
import { readValue, variables } from './css.ts'
import { fetchPackage } from './fetch.ts'

export const version = '4.3.5'
// `--color-red-50` is color.red-50: the first dash starts the group (the same rule Import from code uses).
const key = (variable: string) => { const name = variable.replace(/^--/, ''), dash = name.indexOf('-'); return dash > 0 ? name.slice(0, dash) + '.' + name.slice(dash + 1) : name }
// The DTCG type a variable's name gives, for a value Declar can't read yet (so it's kept under its type)
const typeByName = (name: string) => /^--(leading-|text-[\w]+--line-height)/.test(name) ? 'number' : /^--tracking-/.test(name) ? 'dimension' : undefined

/** theme.css read: a DTCG document of every variable, in file order. */
export function source() {
  const { root, license } = fetchPackage('tailwindcss', version)
  const theme = variables(readFileSync(join(root, 'theme.css'), 'utf8'))
  const tree: Record<string, unknown> = {}
  for (const [name, { value, description }] of theme) {
    const [group, rest] = key(name).split(/\.(.*)/s)
    const found = readValue(value) as { type?: string; value?: unknown; issue?: string }
    const node = found.issue === undefined && found.type
      ? { $type: found.type, $value: found.value }
      : { ...(typeByName(name) ? { $type: typeByName(name) } : {}), $value: value }
    // `--shadow` beside `--shadow-sm`: the group's own token is its $root (DTCG 2025.10)
    const at = (tree[group] ??= {}) as Record<string, unknown>
    at[rest ?? '$root'] = { ...node, ...(description ? { $description: description } : {}) }
  }
  return { doc: tree, license, count: theme.size }
}

export function convert() {
  const { doc, license } = source()
  const result = importTokens(doc)
  if (result.issues.length) throw new Error('Tailwind: ' + result.issues.join(' '))
  const system = applyChanges(emptySystem('Tailwind CSS'), importChanges(result, emptySystem()))
  system.version = 1
  // Each variable's own name, as theme.css writes it without the dashes (color-red-500, shadow)
  for (const [id, item] of [...Object.entries(system.tokens), ...Object.entries(system.unread ?? {})]) item.name = cssName(id).slice(2)
  system.description = 'Tailwind CSS’s default theme, from tailwindcss ' + version + ' (MIT), in full: every variable theme.css writes, in its order.'
  return {
    license, source: 'https://www.npmjs.com/package/tailwindcss/v/' + version, package: 'tailwindcss ' + version,
    system: system as System,
    groups: undefined as Record<string, string[]> | undefined,
    strip: ['color.blue-500', 'color.emerald-500', 'color.slate-900', 'color.slate-500'],
    mark: 'tailwindcss', kind: 'Component library', org: 'Tailwind Labs'
  }
}
