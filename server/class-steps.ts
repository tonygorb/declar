// Borders, rings and corners typed in classes (border-[1.5px], ring-[3px], rounded-[10px]) and the names they can take (the maintainer,
// 23 Dec: all kinds before launch, "Size names"). The name Tailwind or the app already has when it is exactly the same, else a size.
// What each class writes was built and compared on Tailwind 3.3.6, 3.4.17, 4.2.4 and 4.3.3 (23 Dec).
import { cssName } from '../shared/system.ts'
import type { Source } from '../shared/color-roles.ts'
import type { Reader } from './class-sizes.ts'
import { configSizes, ownSteps, type StepKey } from './tailwind-colors.ts'

const quiet = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
/** A name a typed value can take. put: what stands in the class after the utility, '-1.5', or nothing for border and rounded */
export type StepName = { /** As the reader gives it: "ring 3px" */ key: string; value: string; put: string; /** How the page calls it */ name: string; /** The classes it can be in: border-b, divide-x */ utilities: string[]
  /** One the app or Tailwind has already: nothing is added */ own?: 'app' | 'tailwind'; variable?: string; /** How that one writes the value */ written?: string; /** Where a Tailwind 3 config adds it, and as what */ config?: { key: StepKey; name: string } }

type Family = { utilities: string[]; /** Tailwind 4: --border-width-thin */ theme: string; config: StepKey; /** Tailwind 3's own steps; '' is the class alone */ three: Record<string, number>; /** What the class alone is in Tailwind 4 */ alone?: string }
const sides = ['', '-x', '-y', '-t', '-r', '-b', '-l', '-s', '-e'], wide = { '0': 0, '1': 1, '2': 2, '4': 4, '8': 8 }
const lines: Record<string, Family> = {
  border: { utilities: [...sides.map(s => 'border' + s), 'divide-x', 'divide-y'], theme: 'border-width', config: 'borderWidth', three: { '0': 0, '2': 2, '4': 4, '8': 8, '': 1 }, alone: '1px' },
  ring: { utilities: ['ring'], theme: 'ring-width', config: 'ringWidth', three: { ...wide, '': 3 } },
  'ring-offset': { utilities: ['ring-offset'], theme: 'ring-offset-width', config: 'ringOffsetWidth', three: wide },
  outline: { utilities: ['outline'], theme: 'outline-width', config: 'outlineWidth', three: wide }
}
const familyOf = (utility: string) => Object.keys(lines).find(name => lines[name].utilities.includes(utility))!
const lineClass = /^((?:.*:)?!?)(border(?:-[xytrblse])?|divide-[xy]|ring-offset|ring|outline)(?:-(\d+(?:\.\d+)?|\[(?:length:)?-?[\d.][^\]]*\]|\[(?:length:|calc\(|var\()[^\]]*\]|\(length:[^)]+\)))?(!?)$/
const lineProperty = /^((?:.*:)?!?)\[(border|outline|box-shadow)(?:-[a-z-]+)?:.+\](!?)$/
/** names: what the app's own theme calls its widths, by family */
export const lineReader = (names: Record<string, string[]> = {}): Reader => ({ quick: '-[', read: text => {
  const property = lineProperty.exec(text)
  // Written as a property it can set any side
  if (property) return { groups: Object.entries(lines).filter(([name]) => name.startsWith(property[2] === 'box-shadow' ? 'ring' : property[2])).flatMap(([, f]) => f.utilities.map(u => property[1] + property[3] + u)), start: 0, end: 0 }
  const m = lineClass.exec(text)
  if (!m) {
    const own = /^((?:.*:)?!?)(border(?:-[xytrblse])?|divide-[xy]|ring-offset|ring|outline)-([\w.-]+?)(!?)$/.exec(text)
    return own && names[familyOf(own[2])]?.includes(own[3]) ? { groups: [own[1] + own[4] + own[2]], start: 0, end: 0 } : undefined
  }
  const typed = m[3] && /^\[(?:length:)?(\d{1,2}(?:\.\d{1,2})?px)\]$/.exec(m[3])?.[1], start = m[1].length + m[2].length
  return { groups: [m[1] + m[4] + m[2]], start, end: text.length - m[4].length, value: typed ? familyOf(m[2]) + ' ' + typed : undefined }
} })
const rounded = ['', '-s', '-e', '-t', '-r', '-b', '-l', '-ss', '-se', '-es', '-ee', '-tl', '-tr', '-bl', '-br'].map(s => 'rounded' + s)
const cornerClass = /^((?:.*:)?!?)(rounded(?:-(?:ss|se|es|ee|tl|tr|bl|br|[setrbl]))?)(?:-([\w.-]+|\[[^\]]+\]|\([^)]+\)))?(!?)$/
export const cornerReader: Reader = { quick: 'rounded', read: text => {
  const property = /^((?:.*:)?!?)\[border-(?:[a-z-]+-)?radius:.+\](!?)$/.exec(text)
  if (property) return { groups: rounded.map(u => property[1] + property[2] + u), start: 0, end: 0 }
  const m = cornerClass.exec(text)
  if (!m) return undefined
  const start = m[1].length + m[2].length
  return { groups: [m[1] + m[4] + m[2]], start, end: text.length - m[4].length, value: m[3] && /^\[(?:length:)?(\d*\.?\d+(?:px|rem))\]$/.exec(m[3])?.[1] }
} }

/** What a variable comes to in pixels, when the app gives it one value and that can be worked out; the root size is 16 */
export function pixelsOf(value: string, set: Map<string, Set<string>>, deep = 0): number | undefined {
  const text = value.trim()
  if (deep > 5) return undefined
  if (/^0$/.test(text)) return 0
  const plain = /^(-?\d*\.?\d+)(px|rem)$/.exec(text)
  if (plain) return Number(plain[1]) * (plain[2] === 'rem' ? 16 : 1)
  const variable = /^var\(\s*(--[\w-]+)\s*\)$/.exec(text)
  if (variable) { const own = set.get(variable[1]); return own?.size === 1 ? pixelsOf([...own][0], set, deep + 1) : undefined }
  const sum = /^calc\(\s*(var\([^()]+\)|[\w.]+)\s+([+-])\s+([\d.]+(?:px|rem))\s*\)$/.exec(text), times = /^calc\(\s*(var\([^()]+\)|[\w.]+)\s*\*\s*([\d.]+)\s*\)$/.exec(text)
  const a = pixelsOf((sum ?? times)?.[1] ?? '', set, deep + 1)
  if (a === undefined) return undefined
  return times ? a * Number(times[2]) : a + (sum![2] === '-' ? -1 : 1) * pixelsOf(sum![3], set)!
}
/** Every value the app's stylesheets give each variable */
export function variablesIn(files: Source[]) {
  const out = new Map<string, Set<string>>()
  for (const file of files) if (/\.(css|scss)$/.test(file.path)) for (const m of quiet(file.text).matchAll(/(--[\w-]+)\s*:\s*([^;{}]+)/g)) (out.get(m[1]) ?? out.set(m[1], new Set()).get(m[1])!).add(m[2].trim())
  return out
}
/** The names under a Tailwind 4 theme key, whatever block gives them */
const themed = (set: Map<string, Set<string>>, key: string) => [...set].flatMap(([name, values]) => name.startsWith('--' + key + '-') && !name.includes('*') ? [{ name: name.slice(key.length + 3).replace('_', '.'), variable: name, value: values.size === 1 ? [...values][0] : '' }] : [])
const variableOf = (key: string, name: string) => cssName(key + '.' + name.replace('.', '_'))

/** Names for the typed widths, "ring 3px", most used first. Widths are pixels in Tailwind too, so the root size never matters */
export function nameLines(keys: string[], files: Source[], config: Source | undefined): StepName[] {
  const set = variablesIn(files)
  return keys.flatMap((key): StepName[] => {
    const at = key.lastIndexOf(' '), family = key.slice(0, at), value = key.slice(at + 1), n = Number(value.slice(0, -2)), f = lines[family], says = f.utilities[0]
    const own = (name: string, more: Partial<StepName>): StepName[] => [{ key, value, put: name && '-' + name, name: says + (name && '-' + name), utilities: f.utilities, ...more }]
    if (config) {
      if (ownSteps(config.text, f.config)) return []
      const added = configSizes(config.text, f.config), same = added.find(s => s.value === value)
      if (same) return own(same.name === 'DEFAULT' ? '' : same.name, { own: 'app' })
      const step = Object.keys(f.three).find(name => f.three[name] === n && !added.some(s => (s.name === 'DEFAULT' ? '' : s.name) === name))
      if (step !== undefined) return own(step, { own: 'tailwind' })
      if (added.some(s => s.name === String(n))) return []
    } else {
      const app = themed(set, f.theme), same = app.find(s => s.value === value)
      if (same) return own(same.name, { own: 'app', variable: same.variable })
      if (app.some(s => s.name === String(n))) return []
      if (value === f.alone && !set.has('--default-border-width')) return own('', { own: 'tailwind' })
      if (Number.isInteger(n)) return own(String(n), { own: 'tailwind' })
    }
    return own(String(n), { variable: variableOf(f.theme, String(n)), config: { key: f.config, name: String(n) } })
  })
}
/** The app's own names for widths, so a class that uses one is seen as setting it */
export const lineNames = (files: Source[], config: Source | undefined) => { const set = variablesIn(files); return Object.fromEntries(Object.entries(lines).map(([name, f]) => [name, (config ? configSizes(config.text, f.config) : themed(set, f.theme)).map(s => s.name)])) }

const radius4 = { xs: '0.125rem', sm: '0.25rem', md: '0.375rem', lg: '0.5rem', xl: '0.75rem', '2xl': '1rem', '3xl': '1.5rem', '4xl': '2rem' }
const radius3 = { sm: '0.125rem', DEFAULT: '0.25rem', md: '0.375rem', lg: '0.5rem', xl: '0.75rem', '2xl': '1rem', '3xl': '1.5rem', full: '9999px' }
/** Names for the typed corners, most used first. A name says where a corner stands between two steps: 10px, between lg and xl, is
 *  1.25 times lg. Undefined where the app's own steps can't be worked out, or grow with the screen: a name could stop being true */
export function nameCorners(values: string[], files: Source[], config: Source | undefined, roots: number[]): StepName[] | undefined {
  if (roots.some(root => root !== 16)) return undefined
  const set = variablesIn(files)
  if (config ? ownSteps(config.text, 'borderRadius') : files.some(f => /--(?:radius-)?\*\s*:\s*initial/.test(f.text))) return undefined
  const app = config ? configSizes(config.text, 'borderRadius').map(s => ({ ...s, variable: undefined })) : themed(set, 'radius')
  const steps = [...app.map(s => ({ ...s, own: 'app' as const })), ...Object.entries(config ? radius3 : radius4).filter(([name]) => !app.some(s => s.name === name)).map(([name, value]) => ({ name, value, variable: config ? undefined : '--radius-' + name, own: 'tailwind' as const }))].map(s => ({ ...s, px: pixelsOf(s.value, set) }))
  if (steps.some(s => s.px === undefined)) return undefined
  const out: StepName[] = [], taken = new Map<string, number>()
  for (const value of values) {
    const px = pixelsOf(value, set)!, same = steps.find(s => s.px === px && s.own === 'app') ?? steps.find(s => s.px === px)
    const base = (name: string) => ({ key: value, value, put: name === 'DEFAULT' ? '' : '-' + name, name: name === 'DEFAULT' ? 'rounded' : 'rounded-' + name, utilities: rounded })
    if (same) { out.push({ ...base(same.name), own: same.own, ...(same.variable ? { variable: same.variable } : {}), written: same.value }); continue }
    // Only steps shaped as a size can say what is between them
    const sized = steps.filter(s => /^\d*\.?\d*(?:xs|sm|md|lg|xl)$/.test(s.name)).sort((a, b) => a.px! - b.px!), below = sized.findLast(s => s.px! < px), above = sized.find(s => s.px! > px)
    if (!below || !above) continue
    const [, n, word] = /^(\d*\.?\d*)([a-z]+)$/.exec(below.name)!, next = /^(\d*\.?\d*)xl$/.exec(above.name)
    // xl, 2xl, 3xl count up: 20px, halfway from 2xl to 3xl, is 2.5xl. Under them a name is a multiple of the step below
    const times = word === 'xl' && next ? Number(n || 1) + (Number(next[1] || 1) - Number(n || 1)) * (px - below.px!) / (above.px! - below.px!) : px / below.px! * Number(n || 1), name = times + word
    if (!/^\d+(?:\.\d{1,3})?$/.test(String(times)) || steps.some(s => s.name === name) || taken.has(name) && taken.get(name) !== px) continue
    taken.set(name, px)
    out.push({ ...base(name), variable: variableOf('radius', name), config: { key: 'borderRadius', name } })
  }
  return out
}

/** A shadow typed in a class, by what is in its brackets. Any other shadow- class stands against it, a shadow's color too: Tailwind 3
 *  colors a typed shadow and can't color one that reads a variable (built with 3.3.6 and 3.4.17, 23 Dec) */
export const shadowReader: Reader = { quick: 'shadow', unknown: true, read: text => {
  const m = /^((?:.*:)?!?)(?:\[box-shadow:.+\]|shadow(?:-(\[.+\]|[^\s!]+))?)(!?)$/.exec(text)
  if (!m) return undefined
  const value = m[2] && /^\[([^\\'"]*_[^\\'"]*)\]$/.exec(m[2])?.[1], start = m[1].length + 'shadow'.length
  // var() and theme() can come to something else in another mode; a color alone has no lengths
  return { groups: [m[1] + m[3]], start, end: text.length - m[3].length, value: value && /^(?:inset_)?-?[\d.]/.test(value) && !/var\(|theme\(|--|\/\*|[;{}\[\]]/.test(value) ? value : undefined }
} }
export type GivenShadow = { value: string; name: string }
/** A typed shadow as CSS writes it */
export const shadowText = (key: string) => key.replaceAll('_', ' ')
/** Tailwind's own that are the same in 3 and 4 */
const shadows = { md: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)', lg: '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)', xl: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)', '2xl': '0 25px 50px -12px rgb(0 0 0 / 0.25)' }
/** Names for the typed shadows. A shadow's name says what it is for (23 Dec), so it is the agent's to give; one the app or
 *  Tailwind has already, at exactly this value, comes first. One without a name stays typed */
export function nameShadows(keys: string[], given: GivenShadow[], files: Source[], config: Source | undefined): StepName[] {
  if (config && ownSteps(config.text, 'boxShadow')) return []
  const app = config ? configSizes(config.text, 'boxShadow').map(s => ({ ...s, variable: undefined })) : themed(variablesIn(files), 'shadow'), taken = new Set<string>()
  const steps = [...app.map(s => ({ ...s, own: 'app' as const })), ...Object.entries(shadows).filter(([name]) => !app.some(s => s.name === name)).map(([name, value]) => ({ name, value, variable: config ? undefined : '--shadow-' + name, own: 'tailwind' as const }))]
  return keys.flatMap((key): StepName[] => {
    const value = shadowText(key), same = steps.find(s => s.value === value), base = (name: string) => ({ key, value, put: name === 'DEFAULT' ? '' : '-' + name, name: name === 'DEFAULT' ? 'shadow' : 'shadow-' + name, utilities: ['shadow'] })
    if (same) return [{ ...base(same.name), own: same.own, ...(same.variable ? { variable: same.variable } : {}) }]
    const name = given.find(g => g.value === value)?.name
    if (!name || app.some(s => s.name === name) || taken.has(name)) return []
    taken.add(name)
    return [{ ...base(name), variable: '--shadow-' + name, config: { key: 'boxShadow', name } }]
  })
}
/** Why a name can't be a shadow's, for the agent that gave it */
export function shadowNameWrong(name: string, files: Source[], config: Source | undefined, isColor: (name: string) => boolean): string | undefined {
  if (!/^[a-z][a-z\d]*(?:-[a-z][a-z\d]*){0,2}$/.test(name)) return 'write it as one to three lowercase words with dashes, such as popover'
  if (/^(?:\d*x*s|sm|md|lg|x+l|inner|none|inherit|initial|current|transparent|color|default|black|white|size|large|small|medium)$/.test(name)) return 'say what the shadow is for, not how big it is or a word Tailwind uses'
  if (/^(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe)$/.test(name) || isColor(name) || variablesIn(files).has('--color-' + name) || config && new RegExp('\\b' + name + '\\b').test(config.text)) return 'a color of the app may already answer to shadow-' + name + ', so give another word'
}

const spaces = [...['p', 'm', 'scroll-p', 'scroll-m'].flatMap(u => ['', 'x', 'y', 't', 'r', 'b', 'l', 's', 'e'].map(side => u + side)), 'gap', 'gap-x', 'gap-y', 'space-x', 'space-y']
/** Spacing typed in a class, and line heights: "space 7px", "leading 22px". A typed width, height or position is the size of one thing,
 *  not spacing, so it isn't read. below: a Tailwind 3 name reads a variable, which it can't turn negative as it does a typed value */
export const spaceReader = (kind: 'space' | 'leading', below = false): Reader => {
  const cls = new RegExp('^((?:.*:)?!?)(-?)(' + (kind === 'leading' ? 'leading' : [...spaces].sort((a, b) => b.length - a.length).join('|')) + ')-(\\[.+\\]|[^\\s!]+)(!?)$')
  const property = kind === 'leading' ? /^((?:.*:)?!?)\[line-height:.+\](!?)$/ : /^((?:.*:)?!?)\[(?:scroll-)?(?:padding|margin|(?:row-|column-)?gap)(?:-[a-z-]+)?:.+\](!?)$/
  return { quick: '-[', read: text => {
    const own = property.exec(text)
    if (own) return { groups: (kind === 'leading' ? ['leading'] : spaces).map(u => own[1] + own[2] + u), start: 0, end: 0 }
    const m = cls.exec(text)
    if (!m) return undefined
    const start = m[1].length + m[2].length + m[3].length, value = /^\[(?:length:)?(\d*\.?\d+(?:px|rem))\]$/.exec(m[4])?.[1]
    return { groups: [m[1] + m[5] + m[3]], start, end: text.length - m[5].length, value: value && !(m[2] && below) ? value : undefined }
  } }
}
/** Tailwind 3's own steps, each a quarter of a rem; its line heights stop at 10 */
const space3 = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96], leading3 = [3, 4, 5, 6, 7, 8, 9, 10]
/** Names for typed spacing or line heights, most used first: 7px is 1.75, as Tailwind counts, four pixels to one. A number is a name
 *  tailwind-merge knows (2.3.0 to 3.6.0, 23 Dec). Undefined where the page's root size or --spacing isn't what those numbers mean */
export function nameSpaces(kind: 'space' | 'leading', values: string[], files: Source[], config: Source | undefined, roots: number[]): StepName[] | undefined {
  if (roots.some(root => root !== 16)) return undefined
  const set = variablesIn(files), key: StepKey = kind === 'leading' ? 'lineHeight' : 'spacing', theme = kind === 'leading' ? 'leading' : 'spacing', utilities = kind === 'leading' ? ['leading'] : spaces
  if (config ? ownSteps(config.text, key) : files.some(f => /--(?:spacing-|leading-)?\*\s*:\s*initial/.test(quiet(f.text))) || [...set.get('--spacing') ?? []].some(v => pixelsOf(v, set) !== 4)) return undefined
  const app = config ? configSizes(config.text, key).map(s => ({ ...s, variable: undefined })) : themed(set, theme), taken = new Set<string>()
  return values.flatMap((value): StepName[] => {
    const px = pixelsOf(value, set)!, name = String(px / 4), same = app.find(s => s.value && pixelsOf(s.value, set) === px)
    const base = (step: string) => ({ key: value, value, put: '-' + step, name: (kind === 'leading' ? 'leading-' : '') + step, utilities })
    if (!px) return []
    if (same) return [{ ...base(same.name), own: 'app', ...(same.variable ? { variable: same.variable } : {}), written: same.value }]
    // Tailwind 4 takes quarters. Another fraction would say nothing: 5.3px is 1.325
    if (px % 1 || app.some(s => s.name === name) || taken.has(name)) return []
    taken.add(name)
    if (px === 1 && kind === 'space') return [{ ...base('px'), own: 'tailwind', written: '1px' }]
    if (!config) return [{ ...base(name), own: 'tailwind', written: 'calc(var(--spacing) * ' + name + ')' }]
    if ((kind === 'leading' ? leading3 : space3).includes(px / 4)) return [{ ...base(name), own: 'tailwind', written: String(px / 16).replace(/^0(?=\.)/, '0') + 'rem' }]
    return [{ ...base(name), variable: variableOf(theme, name), config: { key, name } }]
  })
}
