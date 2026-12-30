// The text sizes, corners, borders and rings an app types in its classes, given names as part of the cleanup (D124; 23 Dec: all kinds before launch).
// Declar works this out alone: a size name says how big it is, not what it's for, so there is nothing for the agent to judge.
// Drafted here, offered only after the app itself showed that nothing moved (server/screen-proof.ts).
import type { Change, Token } from '../shared/system.ts'
import { lineEdits as cssEdits, linesIn, looksFor, spotIn, typedKinds, type Source, type TypedKind } from '../shared/color-roles.ts'
import { readValue, themeValues, tokenKey } from '../shared/css-tokens.ts'
import { countSizes, countsSizes, nameSizes, otherReader, sizeSwapper, tailwindText, typedSizes, type Step } from './class-sizes.ts'
import { cornerReader, lineNames, lineReader, nameCorners, nameLines, nameShadows, nameSpaces, shadowReader, shadowText, spaceReader, type GivenShadow } from './class-steps.ts'
import { addSteps, configBlocked, configSizes, lineEdits, sizeVariable as variableOf, withEdits, type StepKey } from './tailwind-colors.ts'
import type { Named } from './value-proof.ts'

export type SizeName = { /** text-2xs */ name: string; /** 11px, as it was typed */ value: string; classes: number; /** A name the app or Tailwind has already: nothing is added for it */ own?: 'app' | 'tailwind'; /** The token it adds */ id?: string }
export type SizeDraft = { sizes: SizeName[]; changes: Change[]; /** For the check: what each new name stands for */ named: Named[]; /** Classes that still type a size */ left: number; /** Different sizes that stay typed somewhere */ leftValues: number; /** Where the stylesheet gets them: @theme inline */ block?: string }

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
/** The app's root size changes with its screen: a size counted from the window, or a wider screen that gets a larger one. rootSizes can't
 *  tell this from a fixed 18px, or from a size it couldn't read */
export function rootGrows(files: Source[]): boolean {
  const html = (css: string) => [...css.matchAll(/([^{};]*)\{([^{}]*)\}/g)].filter(rule => rule[1].split(',').some(one => /^\s*(?:html|:root)\s*$/.test(one)))
    .flatMap(rule => [...rule[2].matchAll(/(?:^|[;\s])font(?:-size)?\s*:\s*([^;]+)/g)].map(m => m[1].trim()))
  const px = (value: string) => { const m = /^(\d*\.?\d+)(px|rem|em|%)$/.exec(value); return m ? Number(m[1]) * (m[2] === 'px' ? 1 : m[2] === '%' ? 0.16 : 16) : undefined }
  let base = 16
  const wide: { value: number; up: boolean }[] = []
  for (const file of files) if (/\.(css|scss)$/.test(file.path)) {
    let css = quiet(file.text)
    if (html(css).some(value => /\d(?:[sld]?v[wi]|vmin|vmax)\b/.test(value))) return true
    for (let m; (m = /@media([^{]*)\{/.exec(css));) {
      let end = m.index + m[0].length
      for (let deep = 1; end < css.length && deep; end++) deep += css[end] === '{' ? 1 : css[end] === '}' ? -1 : 0
      const up = /min-width|width\s*>/.test(m[1]), down = /max-width|width\s*</.test(m[1])
      if (up !== down) for (const value of html(css.slice(m.index + m[0].length, end - 1))) { const size = px(value); if (size !== undefined) wide.push({ value: size, up }) }
      css = css.slice(0, m.index) + css.slice(end)
    }
    for (const value of html(css)) base = px(value) ?? base
  }
  return wide.some(({ value, up }) => up ? value > base : value < base)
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
  const counts = countsSizes(files, own), all = counts ? [...new Set(wanted.flatMap(value => [...countSizes([value], [], roots).values()]))] : ['md', ...[2, 3, 4, 5, 6, 7].map(n => n + 'xs'), ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => n + '.5xl')]
  const used = all.filter(name => !steps.some(s => s.name === name)
    && (taken(tokenKey(variableOf(name))) || files.some(f => new RegExp('(?<![\\w-])(?:' + variableOf(name) + '|text-' + escaped(name) + ')(?![\\w.-])').test(f.text))))
  const names = (counts ? countSizes : nameSizes)(wanted, [...steps, ...used.map(name => ({ name, value: '' }))], roots)
  if (!names.size) return undefined

  return written(files, sheet, config, file => swap(file, names), typed, [...names].map(([value, name]) => ({ key: value, value, name: 'text-' + name, variable: variableOf(name), says: 'The text size ' + value,
    config: { key: 'fontSize' as const, name }, named: [{ from: 'text-[' + value + ']', to: 'text-' + name, variable: variableOf(name), value }] })))
}
/** A name that was given: its class, and what has to be written for it to work. One without config adds nothing */
type Given = { key: string; value: string; name: string; variable?: string; config?: { key: StepKey; name: string }; says: string; own?: 'app' | 'tailwind'; named: Named[] }
/** The files with the names in, and the lines that hold what each one stands for */
function written(files: Source[], sheet: Source, config: Source | undefined, swap: (file: Source) => { text: string; swapped: Map<string, number> }, typed: Map<string, number>, names: Given[]): SizeDraft {
  const swaps: Change[] = [], classes = new Map<string, number>()
  for (const file of files) {
    const { text, swapped } = swap(file)
    for (const [value, n] of swapped) classes.set(value, (classes.get(value) ?? 0) + n)
    const was = file.text.split(/\r?\n/), now = text.split(/\r?\n/), edits = was.flatMap((before, i) => before === now[i] ? [] : [{ line: i + 1, before, after: now[i] }])
    if (edits.length) swaps.push({ kind: 'code', id: file.path, value: { edits } })
  }
  const given = [...names].sort((a, b) => classes.get(b.key)! - classes.get(a.key)!), fresh = given.filter(name => name.config), lines = fresh.map(name => name.variable + ': ' + name.value + ';')
  // Tailwind 4 reads a name in @theme. In Tailwind 3 the name goes in the config and its value in a variable, so a new value from
  // Declar goes back to the stylesheet as every token's does
  let block: string | undefined
  const homes: Change[] = []
  if (fresh.length) {
    let named = config ? ':root' : '@theme'
    const home = config ? spotIn(sheet.text, s => s === ':root', /^@(layer(?!\s+base\b)|media)/) : spotIn(sheet.text, s => /^@theme(?:\s+(?:inline|static|default))*$/.test(s) && !!(named = s))
    const inserts = home ? linesIn(home, lines) : [{ at: sheet.text.trimEnd().length, text: '\n\n' + (config ? ':root' : '@theme') + ' {\n' + lines.map(line => '  ' + line).join('\n') + '\n}' }]
    homes.push({ kind: 'code', id: sheet.path, value: { edits: cssEdits(sheet.text, inserts) } }); block = named
    if (config) {
      const closed = configBlocked([config])?.why
      if (closed) throw new Error(closed)
      let text = config.text
      for (const key of new Set(fresh.map(name => name.config!.key))) text = withEdits(text, addSteps({ path: config.path, text }, key, fresh.filter(name => name.config!.key === key).map(name => ({ name: name.config!.name, variable: name.variable! }))))!
      homes.push({ kind: 'code', id: config.path, value: { edits: lineEdits(config.text, text) } })
    }
  }
  const tokens: Change[] = fresh.map(name => { const description = name.says + ', typed out in classes until now.'
    if (name.config!.key === 'boxShadow') return { kind: 'token', id: tokenKey(name.variable!), value: shadowToken(name.value, description) }
    const [, n, unit] = /^([\d.]+)(px|rem)$/.exec(name.value)!; return { kind: 'token', id: tokenKey(name.variable!), value: { type: 'dimension', value: { value: Number(n), unit }, description } as Token } })
  return { sizes: given.map(name => ({ name: name.name, value: name.value, classes: classes.get(name.key)!, ...(name.own ? { own: name.own } : { id: tokenKey(name.variable!) }) })), changes: [...tokens, ...homes, ...swaps],
    named: given.flatMap(name => name.named),
    left: [...typed.values()].reduce((a, b) => a + b, 0) - [...classes.values()].reduce((a, b) => a + b, 0),
    leftValues: [...typed].filter(([value, n]) => n > (classes.get(value) ?? 0)).length, block }
}
/** The same for corners, and for borders and rings. grows: they stay typed because the app's sizes grow with the screen */
const spaced = (kind: TypedKind) => kind === 'space' || kind === 'leading'
export function stepDraft(kind: Exclude<TypedKind, 'text'>, files: Source[], sheet: Source | undefined, config: Source | undefined, taken: (id: string) => boolean, shadows: GivenShadow[] = [], enough = 3): SizeDraft | { none: true; leftValues: number; grows?: true } | undefined {
  const reader = kind === 'corner' ? cornerReader : kind === 'shadow' ? shadowReader : kind === 'line' ? lineReader(lineNames(files, config)) : spaceReader(kind, !!config), typed = typedSizes(files, reader)
  if (!typed.size || !sheet) return undefined
  const swap = sizeSwapper(files, [], reader), counted = new Map<string, number>(), same = new Map([...typed.keys()].map(key => [key, '']))
  for (const file of files) for (const [key, n] of swap(file, same).swapped) counted.set(key, (counted.get(key) ?? 0) + n)
  const utilitiesOf = (key: string) => kind === 'corner' ? ['rounded'] : kind === 'shadow' ? ['shadow'] : kind === 'leading' ? ['leading'] : kind === 'space' ? ['p', 'm', 'px', 'py', 'mt', 'mb', 'gap'] : [key.slice(0, key.lastIndexOf(' '))], valueOf = (key: string) => key.slice(key.lastIndexOf(' ') + 1)
  const wanted = [...counted].filter(([key, n]) => n >= enough && !utilitiesOf(key).some(u => files.some(f => looksFor(f.text, u + '-[' + valueOf(key) + ']')))).sort((a, b) => b[1] - a[1]).map(([key]) => key)
  const none = (grows?: true) => ({ none: true as const, leftValues: typed.size, ...(grows ? { grows } : {}) })
  if (!wanted.length) return none()
  const roots = rootSizes(files), found = kind === 'line' ? nameLines(wanted, files, config) : kind === 'shadow' ? nameShadows(wanted.filter(key => 'value' in readValue(shadowText(key))), shadows, files, config) : roots && (kind === 'corner' ? nameCorners(wanted, files, config, roots) : nameSpaces(kind, wanted, files, config, roots))
  if (!found) return none((!roots || roots[1] > 16) && rootGrows(files) ? true : undefined)
  // A new name something already answers to: a token, a variable, a class that does nothing today
  const free = found.filter(n => n.own || !taken(tokenKey(n.variable!)) && !files.some(f => f.text.includes(n.variable!) || new RegExp('(?<![\\w-])(?:' + (spaced(kind) ? '[a-z][a-z-]*' : n.utilities.join('|')) + ')' + escapedPattern(n.put) + '(?![\\w.-])').test(f.text)))
  if (!free.length) return none()
  const puts = new Map(free.map(n => [n.key, n.put]))
  return written(files, sheet, config, file => swap(file, puts), typed, free.map(n => ({ key: n.key, value: n.value, name: n.name, says: (kind === 'corner' ? 'The corner ' : kind === 'shadow' ? 'The shadow ' : kind === 'space' ? 'The spacing ' : kind === 'leading' ? 'The line height ' : 'The line width ') + n.value, ...(n.own ? { own: n.own } : {}), ...(n.variable ? { variable: n.variable } : {}), ...(n.config && !n.own ? { config: n.config } : {}),
    named: n.utilities.flatMap(u => {
      const one = { from: u + '-[' + (kind === 'shadow' ? n.key : n.value) + ']', to: u + n.put, value: n.value, ...(n.variable ? { variable: n.variable } : {}), ...(n.written ? { written: n.written } : {}) }
      if (kind !== 'space' || !n.own || !/^(?:m|scroll-m|space)/.test(u)) return [one]
      // Tailwind 4 counts a negative step down itself, and a typed one as that value times -1; 3 writes a minus before both
      const times = /^calc\(var\(--spacing\) \* ([\d.]+)\)$/.exec(n.written ?? '')?.[1]
      return [one, { ...one, from: '-' + one.from, to: '-' + one.to, ...(times ? { value: 'calc(' + n.value + ' * -1)', written: 'calc(var(--spacing) * -' + times + ')' } : {}) }]
    }) })))
}
/** As the app wrote it, so the stylesheet's line stays the same */
function shadowToken(css: string, description: string) {
  const read = readValue(css) as { type: 'shadow'; value: unknown }
  return { type: 'shadow', value: read.value, description, extensions: { 'org.declar.source': { $value: css, read: read.value } } } as Token
}
/** An edited cleanup with its names typed out again, for its second check: every class that got a name reads the value the name has
 *  now, so the person's edit stays and only the names are compared. edits: the change's, by file; valueOf: what a token is in the edited
 *  change. 'more' where a line was rewritten so that its names can't be told from its other classes; undefined when the files moved on */
export function typedAgain(files: Source[], edits: Map<string, { line: number; before: string; after: string }[]>, named: Named[], valueOf: (id: string) => string | undefined): { files: { path: string; before: string; after: string }[]; named: Named[] } | 'more' | undefined {
  const now = new Map<Named, Named>()
  const nowOf = (name: Named) => { const own = now.get(name); if (own) return own
    const value = name.variable && !name.written ? valueOf(tokenKey(name.variable)) ?? name.value! : name.value!, at = name.from.indexOf('[')
    const next = value === name.value ? name : { ...name, value, from: name.from.slice(0, at) + '[' + value.replaceAll(' ', '_') + ']' }
    now.set(name, next); return next }
  const parts = (line: string) => line.split(/([\s"'`]+)/), core = /^((?:.*:)?!?)(.+?)(!?)$/, out: { path: string; before: string; after: string }[] = []
  for (const [path, own] of edits) {
    const source = files.find(f => f.path === path), after = source && withEdits(source.text, own)
    if (!source || after === undefined) return undefined
    const back: typeof own = []
    for (const edit of own) {
      const was = parts(edit.before), is = parts(edit.after), names = (words: string[]) => words.some(w => { const m = core.exec(w); return !!m && named.some(n => n.to === m[2]) })
      if (/\.(css|scss)$/.test(path) || !was.some(w => w.includes('-[')) ) { back.push(edit); continue }
      if (was.length !== is.length) { if (names(is)) return 'more'; back.push(edit); continue }
      back.push({ ...edit, after: is.map((word, i) => {
        const a = core.exec(was[i]), b = core.exec(word)
        if (!a || !b || word === was[i]) return word
        const typed = a[2].replace('-[length:', '-['), name = named.find(n => n.to === b[2] && n.from === typed)
        return name ? b[1] + nowOf(name).from + b[3] : word
      }).join('') })
    }
    out.push({ path, before: withEdits(source.text, back)!, after })
  }
  return now.size ? { files: out, named: named.map(nowOf) } : 'more'
}
const escapedPattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** How a kind is read in the classes */
export const readerOf = (kind: TypedKind) => kind === 'text' ? undefined : kind === 'corner' ? cornerReader : kind === 'shadow' ? shadowReader : kind === 'line' ? lineReader() : spaceReader(kind)
export type ValuesDraft = { names: (SizeName & { kind: TypedKind })[]; changes: Change[]; named: Named[]; leftValues: number; /** Kinds that stay typed because the app's sizes grow with the screen */ grows: TypedKind[]; blocks: string[] }
/** A cleanup's change with the other kinds put in: each drafted on the files as the ones before leave them, then written as one set
 *  of edits on the files as they are, since one line can hold several. Undefined when nothing but colors can be named */
export function withSizes(files: Source[], changes: Change[], paths: { sheet?: string; config?: string }, taken: (id: string) => boolean, shadows: GivenShadow[] = [], kinds: TypedKind[] = typedKinds): ValuesDraft | undefined {
  const edits = new Map(changes.flatMap(c => c.kind === 'code' && c.value ? [[c.id, c.value.edits] as const] : []))
  let now = files.map(file => { const own = edits.get(file.path); if (!own) return file
    const text = withEdits(file.text, own)
    if (text === undefined) throw new Error(file.path + ' changed since this was drafted. Reject the cleanup, then ask for it again.')
    return { ...file, text } })
  const given = new Set(changes.flatMap(c => c.kind === 'token' ? [c.id] : [])), tokens: Change[] = [], out: Omit<ValuesDraft, 'changes'> = { names: [], named: [], leftValues: 0, grows: [], blocks: [] }
  for (const kind of kinds) {
    const at = (path?: string) => now.find(file => file.path === path), code = now.filter(file => file.path !== paths.config), has = (id: string) => given.has(id) || taken(id)
    let draft: SizeDraft | { none: true; leftValues: number; grows?: true } | undefined
    // A config that can't take this kind may take the next one
    try { draft = kind === 'text' ? sizeDraft(code, at(paths.sheet), at(paths.config), has) : stepDraft(kind, code, at(paths.sheet), at(paths.config), has, shadows) } catch { draft = undefined }
    draft ??= { none: true, leftValues: typedSizes(code, readerOf(kind)).size }
    out.leftValues += draft.leftValues
    if ('none' in draft) { if (draft.grows) out.grows.push(kind); continue }
    const own = new Map(draft.changes.flatMap(c => c.kind === 'code' && c.value ? [[c.id, c.value.edits] as const] : []))
    now = now.map(file => own.has(file.path) ? { ...file, text: withEdits(file.text, own.get(file.path)!)! } : file)
    for (const c of draft.changes) if (c.kind === 'token') { tokens.push(c); given.add(c.id) }
    out.names.push(...draft.sizes.map(size => ({ ...size, kind }))); out.named.push(...draft.named)
    if (draft.block && !out.blocks.includes(draft.block)) out.blocks.push(draft.block)
  }
  if (!out.names.length) return undefined
  const both = files.flatMap((file, i): Change[] => { const text = now[i].text, own = edits.get(file.path)
    return text === file.text ? [] : [{ kind: 'code', id: file.path, value: { edits: own && withEdits(file.text, own) === text ? own : lineEdits(file.text, text) } }] })
  out.leftValues += typedSizes(files, otherReader).size
  // The stylesheet and the config first, as the page lists them
  const home = (c: Change) => c.id === paths.sheet || c.id === paths.config ? 0 : 1
  return { ...out, changes: [...changes.filter(c => c.kind !== 'code'), ...tokens, ...both.sort((a, b) => home(a) - home(b))] }
}
