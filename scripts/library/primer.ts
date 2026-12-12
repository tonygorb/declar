// GitHub Primer, from @primer/primitives (MIT): dist/css/functional (themes/*.css, typography, spacing/space.css, size/radius.css),
// with each token's group from dist/docs/functional/themes/light.json.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { System, Token } from '../../shared/system.ts'
import { readValue, variables } from './css.ts'
import { fetchPackage } from './fetch.ts'

export const version = '11.10.1'
const modeNames: Record<string, string> = {
  light: 'Light', dark: 'Dark', 'light-colorblind': 'Light colorblind', 'dark-colorblind': 'Dark colorblind',
  'light-tritanopia': 'Light tritanopia', 'dark-tritanopia': 'Dark tritanopia', 'dark-dimmed': 'Dark dimmed',
  'light-high-contrast': 'Light high contrast', 'dark-high-contrast': 'Dark high contrast',
  'light-colorblind-high-contrast': 'Light colorblind high contrast', 'dark-colorblind-high-contrast': 'Dark colorblind high contrast',
  'light-tritanopia-high-contrast': 'Light tritanopia high contrast', 'dark-tritanopia-high-contrast': 'Dark tritanopia high contrast',
  'dark-dimmed-high-contrast': 'Dark dimmed high contrast'
}
// `--bgColor-default` is bgColor.default: the first dash starts the group (the same rule Import from code uses).
const key = (variable: string) => { const name = variable.replace(/^--/, ''), dash = name.indexOf('-'); return dash > 0 ? name.slice(0, dash) + '.' + name.slice(dash + 1) : name }
const dim = (text: string) => { const m = /^(-?[\d.]+)(px|rem)$/.exec(text.trim()); return m ? { value: Number(m[1]), unit: m[2] as 'px' | 'rem' } : undefined }

export function convert() {
  const { root, license } = fetchPackage('@primer/primitives', version)
  const css = join(root, 'dist/css')
  const themes = Object.keys(modeNames).filter(id => readdirSync(join(css, 'functional/themes')).includes(id + '.css'))
  if (themes.length !== 14) throw new Error('Expected 14 Primer themes, found ' + themes.length)
  const perTheme = themes.map(id => variables(readFileSync(join(css, 'functional/themes', id + '.css'), 'utf8')))
  const [first] = perTheme
  const tokens: System['tokens'] = {}
  // Colors: every variable that reads as a color (or points at one) in every theme. Deprecated names are left out.
  const colorVar = (name: string, theme: Map<string, { value: string }>, seen = new Set<string>()): boolean => {
    const entry = theme.get(name)
    if (!entry || seen.has(name)) return false
    const found = readValue(entry.value)
    if ('issue' in found) return false
    if (found.type === 'color') return true
    const target = /^\{(.+)\}$/.exec(String(found.value))
    return !!target && found.type === '' && [...theme.keys()].some(v => key(v) === target[1]) && colorVar('--' + target[1].replace('.', '-'), theme, seen.add(name))
  }
  const names = [...first.keys()].filter(name => !/^Deprecated/i.test(first.get(name)!.description) && perTheme.every(theme => colorVar(name, theme)))
  const included = new Set(names.map(key))
  for (const name of names) {
    const values = perTheme.map(theme => {
      const found = readValue(theme.get(name)!.value) as { value: unknown }
      const text = String(found.value)
      return typeof found.value === 'string' && /^\{.+\}$/.test(text) && !included.has(text.slice(1, -1)) ? undefined : found.value
    })
    if (values.some(value => value === undefined)) continue
    const description = first.get(name)!.description
    tokens[key(name)] = { type: 'color', value: values[0], modes: Object.fromEntries(values.slice(1).map((value, i) => [modeNames[themes[i + 1]], value])), description } as Token
  }
  // Groups, as Primer's own docs file names them
  const docs = JSON.parse(readFileSync(join(root, 'dist/docs/functional/themes/light.json'), 'utf8')) as Record<string, { $extensions?: Record<string, { group?: string }> }>
  const groups: Record<string, string[]> = {}
  for (const [name, entry] of Object.entries(docs)) {
    const id = key('--' + name.replace(/\.original$/, ''))
    const group = (entry.$extensions?.['org.primer.figma']?.group || '').trim()
    if (tokens[id] && group) (groups[(group === 'component (internal)' ? 'internal component' : group) + ' colors'] ??= []).push(id)
  }
  const grouped = new Set(Object.values(groups).flat())
  const rest = Object.keys(tokens).filter(id => !grouped.has(id))
  // One button token has no group in Primer's docs; it is a component color like its neighbours.
  if (rest.length) groups['component colors'] = [...(groups['component colors'] ?? []), ...rest]

  // Typography: font stacks, then each text style from its size, line height and weight
  const base = variables(readFileSync(join(css, 'base/typography/typography.css'), 'utf8'))
  const text = variables(readFileSync(join(css, 'functional/typography/typography.css'), 'utf8'))
  const literal = (name: string, seen = 0): string => {
    const v = (text.get(name) ?? base.get(name))?.value ?? ''
    const m = /^var\((--[\w-]+)\)$/.exec(v)
    return m && seen < 5 ? literal(m[1], seen + 1) : v
  }
  const stacks: Record<string, string> = {}
  for (const [name, { value, description }] of text) {
    if (!name.startsWith('--fontStack-')) continue
    const found = readValue(value)
    if ('issue' in found) continue
    tokens[key(name)] = { type: 'fontFamily', value: found.value, description } as Token
    stacks[name] = key(name)
  }
  for (const [name, { description }] of text) {
    const m = /^--text-([\w]+(?:-\w+)?)-shorthand(?:-(\w+))?$/.exec(name)
    if (!m) continue
    const style = m[1] + (m[2] ? '-' + m[2] : '')
    const parts = /^var\((--[\w-]+)\)\s+var\((--[\w-]+)\)\s*\/\s*var\((--[\w-]+)\)\s+var\((--[\w-]+)\)$/.exec(text.get(name)!.value)
    if (!parts) continue
    const size = dim(literal(parts[2])), weight = Number(literal(parts[1])), height = Number(literal(parts[3]))
    if (!size || !weight || !height || !stacks[parts[4]]) continue
    tokens['text.' + style] = { type: 'typography', description, value: { fontFamily: '{' + stacks[parts[4]] + '}', fontSize: size, fontWeight: weight, letterSpacing: { value: 0, unit: 'px' }, lineHeight: height } } as Token
  }
  // Spacing and radius
  for (const file of ['functional/spacing/space.css', 'functional/size/radius.css']) {
    for (const [name, { value, description }] of variables(readFileSync(join(css, file), 'utf8'))) {
      const size = dim(value), alias = /^var\((--[\w-]+)\)$/.exec(value)
      if (size) tokens[key(name)] = { type: 'dimension', value: size, description } as Token
      else if (alias) tokens[key(name)] = { type: 'dimension', value: '{' + key(alias[1]) + '}', description } as Token
    }
  }
  // Semantic colors lead the file, so a system's first colors are the ones that name its look
  const lead = new Set(groups['semantic colors'] ?? [])
  const ordered: System['tokens'] = {}
  for (const id of [...Object.keys(tokens).filter(id => lead.has(id)), ...Object.keys(tokens).filter(id => !lead.has(id))]) ordered[id] = tokens[id]
  const modes = themes.map(id => modeNames[id])
  return {
    license, source: 'https://www.npmjs.com/package/@primer/primitives/v/' + version, package: '@primer/primitives ' + version,
    system: { version: 2, name: 'Primer', description: 'GitHub’s design system, from @primer/primitives ' + version + ' (MIT). Colors in 14 themes, text styles, spacing and radius. Shadows, borders, motion and deprecated names are not included.', modes, tokens: ordered, components: {}, guidelines: {} } as System,
    groups,
    strip: ['bgColor.success-emphasis', 'fgColor.accent', 'fgColor.default', 'fgColor.muted'],
    mark: 'github', kind: 'Product system', org: 'GitHub'
  }
}
