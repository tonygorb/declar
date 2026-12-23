// The text sizes an app types in its classes, given names as part of the cleanup (D124; 23 Dec: all kinds before launch).
// Declar works this out alone: a size name says how big it is, not what it's for, so there is nothing for the agent to judge.
// Drafted here, offered only after the app itself showed that nothing moved (server/screen-proof.ts).
import type { Change, Token } from '../shared/system.ts'
import { lineEdits as cssEdits, linesIn, looksFor, spotIn, type Source } from '../shared/color-roles.ts'
import { themeValues, tokenKey } from '../shared/css-tokens.ts'
import { nameSizes, sizeSwapper, tailwindText, typedSizes, type Step } from './class-sizes.ts'
import { addFontSizes, configClosed, configSizes, sizeVariable as variableOf } from './tailwind-colors.ts'
import type { Named } from './value-proof.ts'

export type SizeName = { /** text-2xs */ name: string; /** 11px, as it was typed */ value: string; classes: number }
export type SizeDraft = { sizes: SizeName[]; changes: Change[]; /** For the check: what each new name stands for */ named: Named[]; /** Classes that still type a size */ left: number }

const quiet = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
/** The smallest and largest size the app gives its page root, 16 when it gives none; undefined when that can't be read. The size of
 *  everything in rem follows it, and a size typed in px doesn't */
export function rootSizes(files: Source[]): number[] | undefined {
  const out = [16]
  for (const file of files) {
    if (/\.(css|scss)$/.test(file.path)) for (const rule of quiet(file.text).matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
      if (!rule[1].split(',').some(one => /^\s*(?:html|:root)(?:[.:[][^\s>+~]*)?\s*$/.test(one))) continue
      for (const m of rule[2].matchAll(/(?:^|[;\s])font(?:-size)?\s*:\s*([^;]+)/g)) {
        const read = (value: string) => { const n = /^(\d*\.?\d+)(px|rem|em|%)$/.exec(value.trim()); return n ? Number(n[1]) * (n[2] === 'px' ? 1 : n[2] === '%' ? 0.16 : 16) : undefined }
        const value = m[1].replace(/!important/, '').trim(), between = /^clamp\(\s*([^,]+),[\s\S]*,\s*([^,]+)\)$/.exec(value)
        const sizes = between ? [read(between[1]), read(between[2])] : [read(value)]
        if (sizes.some(size => size === undefined)) return undefined
        out.push(...sizes as number[])
      }
    } else if (/documentElement\.style\.(?:fontSize|setProperty\(\s*["']font-size)/.test(file.text)) return undefined
  }
  return [Math.min(...out), Math.max(...out)]
}
const escaped = (text: string) => text.replace(/[^\w-]/g, '\\$&')

/** files: the app's code and stylesheets; sheet: the stylesheet Tailwind starts in; config: tailwind.config, in a Tailwind 3 app.
 *  Undefined when nothing can be named; throws, in words for the person, when the names have nowhere safe to go */
export function sizeDraft(files: Source[], sheet: Source | undefined, config: Source | undefined, taken: (id: string) => boolean, enough = 3): SizeDraft | undefined {
  const typed = typedSizes(files), roots = rootSizes(files)
  if (!typed.size || !roots || !sheet) return undefined
  const theme = config ? new Map<string, string>() : themeValues(files.filter(f => f.path.endsWith('.css')).map(f => f.text).join('\n'))
  // The app's own sizes stand between Tailwind's. An app that clears Tailwind's (--text-*: initial) has another scale altogether
  if (/--(?:text-)?\*\s*:\s*initial/.test(quiet(sheet.text))) return undefined
  const own: Step[] = config ? configSizes(config.text) : [...theme].flatMap(([name, value]) => /^--text-(?!shadow)[a-z\d_]+$/.test(name) ? [{ name: name.slice(7).replace('_', '.'), value }] : [])
  const steps = [...tailwindText.filter(step => !own.some(o => o.name === step.name)), ...own]
  const swap = sizeSwapper(files, steps)
  // Which places can take a name doesn't depend on the name, so they are counted first: a size in one or two places stays typed
  const counted = new Map<string, number>(), same = new Map([...typed.keys()].map(value => [value, value]))
  for (const file of files) for (const [value, n] of swap(file, same).swapped) counted.set(value, (counted.get(value) ?? 0) + n)
  const looked = (value: string) => files.some(f => looksFor(f.text, 'text-[' + value + ']'))
  const wanted = [...counted].filter(([value, n]) => n >= enough && !looked(value)).sort((a, b) => b[1] - a[1]).map(([value]) => value)
  // A name something already answers to: a token, a variable, a class of that name. It is no step, but no size may take it
  const used = ['md', ...[2, 3, 4, 5, 6, 7].map(n => n + 'xs'), ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => n + '.5xl')].filter(name => !steps.some(s => s.name === name)
    && (taken(tokenKey(variableOf(name))) || files.some(f => new RegExp('(?<![\\w-])(?:' + variableOf(name) + '|text-' + escaped(name) + ')(?![\\w.-])').test(f.text))))
  const names = nameSizes(wanted, [...steps, ...used.map(name => ({ name, value: '' }))], roots)
  if (!names.size) return undefined

  const swaps: Change[] = [], classes = new Map<string, number>()
  for (const file of files) {
    const { text, swapped } = swap(file, names)
    for (const [value, n] of swapped) classes.set(value, (classes.get(value) ?? 0) + n)
    const was = file.text.split(/\r?\n/), now = text.split(/\r?\n/), edits = was.flatMap((before, i) => before === now[i] ? [] : [{ line: i + 1, before, after: now[i] }])
    if (edits.length) swaps.push({ kind: 'code', id: file.path, value: { edits } })
  }
  const given = [...names].sort((a, b) => classes.get(b[0])! - classes.get(a[0])!), lines = given.map(([value, name]) => variableOf(name) + ': ' + value + ';')
  // Tailwind 4 reads a name in @theme. In Tailwind 3 the name goes in the config and its value in a variable, so a new value from
  // Declar goes back to the stylesheet as every token's does
  const homes: Change[] = [], block = config ? spotIn(sheet.text, s => s === ':root', /^@(layer(?!\s+base\b)|media)/) : spotIn(sheet.text, s => /^@theme(?:\s+(?:inline|static|default))*$/.test(s))
  const inserts = block ? linesIn(block, lines) : [{ at: sheet.text.trimEnd().length, text: '\n\n' + (config ? ':root' : '@theme') + ' {\n' + lines.map(line => '  ' + line).join('\n') + '\n}' }]
  homes.push({ kind: 'code', id: sheet.path, value: { edits: cssEdits(sheet.text, inserts) } })
  if (config) {
    const closed = configClosed([config])
    if (closed) throw new Error(closed)
    homes.push({ kind: 'code', id: config.path, value: { edits: addFontSizes(config, given.map(([, name]) => name)) } })
  }
  const tokens: Change[] = given.map(([value, name]) => { const [, n, unit] = /^([\d.]+)(px|rem)$/.exec(value)!; return { kind: 'token', id: tokenKey(variableOf(name)), value: { type: 'dimension', value: { value: Number(n), unit }, description: 'The text size ' + value + ', typed out in classes until now.' } as Token } })
  return { sizes: given.map(([value, name]) => ({ name: 'text-' + name, value, classes: classes.get(value)! })), changes: [...tokens, ...homes, ...swaps],
    named: given.map(([value, name]) => ({ from: 'text-[' + value + ']', to: 'text-' + name, variable: variableOf(name), value })),
    left: [...typed.values()].reduce((a, b) => a + b, 0) - [...classes.values()].reduce((a, b) => a + b, 0) }
}
