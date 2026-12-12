// Tailwind CSS's default theme, from the tailwindcss package (MIT): theme.css, the variables Tailwind writes in @theme default.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { System, Token } from '../../shared/system.ts'
import { readValue, variables } from './css.ts'
import { fetchPackage } from './fetch.ts'

export const version = '4.3.5'
const key = (variable: string) => { const name = variable.replace(/^--/, ''), dash = name.indexOf('-'); return dash > 0 ? name.slice(0, dash) + '.' + name.slice(dash + 1) : name }

/** oklch(97.1% 0.013 17.38) as a DTCG oklch color (lightness 0 to 1). */
function oklch(text: string) {
  const m = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(text)
  if (!m) return undefined
  const alpha = m[5] === undefined ? undefined : m[5].endsWith('%') ? parseFloat(m[5]) / 100 : parseFloat(m[5])
  return { colorSpace: 'oklch', components: [m[2] ? Number((parseFloat(m[1]) / 100).toFixed(5)) : parseFloat(m[1]), parseFloat(m[3]), parseFloat(m[4])], ...(alpha === undefined ? {} : { alpha }) }
}

export function convert() {
  const { root, license } = fetchPackage('tailwindcss', version)
  const theme = variables(readFileSync(join(root, 'theme.css'), 'utf8'))
  const tokens: System['tokens'] = {}
  for (const [name, { value, description }] of theme) {
    const id = key(name)
    let token: unknown
    if (name.startsWith('--color-')) {
      const color = oklch(value) ?? (() => { const f = readValue(value); return 'issue' in f || f.type !== 'color' ? undefined : f.value })()
      if (color) token = { type: 'color', value: color }
    } else if (name.startsWith('--font-weight-')) token = { type: 'fontWeight', value: Number(value) }
    else if (/^--font-(sans|serif|mono)$/.test(name)) { const f = readValue(value); if (!('issue' in f)) token = { type: 'fontFamily', value: f.value } }
    else if (/^--(radius|text|container|breakpoint|blur|perspective)-[\w]+$/.test(name) || name === '--spacing') {
      const f = readValue(value)
      if (!('issue' in f) && f.type === 'dimension') token = { type: 'dimension', value: f.value }
    } else if (/^--leading-/.test(name)) token = { type: 'number', value: Number(value) }
    else if (/^--(shadow|inset-shadow|drop-shadow|text-shadow)-/.test(name)) { const f = readValue(value); if (!('issue' in f) && f.type === 'shadow') token = { type: 'shadow', value: f.value } }
    else if (name.startsWith('--ease-')) { const f = readValue(value); if (!('issue' in f)) token = { type: 'cubicBezier', value: f.value } }
    if (token) tokens[id] = { ...(token as object), description } as Token
  }
  return {
    license, source: 'https://www.npmjs.com/package/tailwindcss/v/' + version, package: 'tailwindcss ' + version,
    system: { version: 1, name: 'Tailwind CSS', description: 'Tailwind CSS’s default theme, from tailwindcss ' + version + ' (MIT): colors, fonts, text sizes, spacing, radius and shadows. Animations, tracking and aspect ratios are not included.', tokens, components: {}, guidelines: {} } as System,
    groups: undefined as Record<string, string[]> | undefined,
    strip: ['color.blue-500', 'color.emerald-500', 'color.slate-900', 'color.slate-500'],
    mark: 'tailwindcss', kind: 'Component library', org: 'Tailwind Labs'
  }
}
