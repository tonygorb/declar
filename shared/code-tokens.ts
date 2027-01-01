// "Make tokens from them" / "Draft motion tokens" (D055): the values the code writes out for Elevation, Radius and borders and
// Motion become tokens in one pending change, and the same change swaps each place in the code for var(--token). Names come from
// the values alone (elevation.1 is the softest shadow, duration.fast the shortest), so no agent is needed. Pure: the server hands
// it the system and the repo's files.
import { codeValues, declarations, fontSizeUses, typeSizesIn, type CodeBorder, type CodeMotion, type CodeShadow, type Source } from './check.ts'
import { readValue } from './css-tokens.ts'
import { cssName, type Draft, type System, type Token } from './system.ts'

export type CodeArea = 'elevation' | 'radius' | 'motion'
const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)
const trim = (n: number) => String(Math.round(n * 1000) / 1000)
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Lines of every file the change touches, as they are now (`was`) and as the change leaves them (`now`)
class Files {
  was = new Map<string, string[]>()
  now = new Map<string, string[]>()
  sources: Source[]
  constructor(sources: Source[]) { this.sources = sources }
  lines(file: string) {
    if (!this.now.has(file)) { const lines = (this.sources.find(s => s.path === file)?.text ?? '').split(/\r?\n/); this.was.set(file, [...lines]); this.now.set(file, lines) }
    return this.now.get(file)!
  }
  moved = new Map<string, { at: number; by: number }[]>()
  /** Writes `after` where `before` stands on that line: `at` is its column in the line as the file has it, whatever was written on the line
   *  since. False when the line doesn't read so (a value spread over lines). */
  swap(file: string, line: number, before: string, after: string, at: number) {
    const lines = this.lines(file)
    const text = lines[line - 1] ?? ''
    const moved = this.moved.get(file + ':' + line) ?? [], now = at + moved.reduce((n, m) => m.at < at ? n + m.by : n, 0)
    if (at < 0 || !text.startsWith(before, now)) return false
    lines[line - 1] = text.slice(0, now) + after + text.slice(now + before.length)
    this.moved.set(file + ':' + line, [...moved, { at, by: after.length - before.length }])
    return true
  }
  line(file: string, line: number) { return this.lines(file)[line - 1] }
  edits() {
    const byFile = new Map<string, { line: number; before: string; after: string }[]>()
    for (const [file, now] of this.now) {
      const was = this.was.get(file)!
      const edits = now.flatMap((after, index) => after === was[index] ? [] : [{ line: index + 1, before: was[index], after }])
      if (edits.length) byFile.set(file, edits)
    }
    return byFile
  }
}

/** The variables go at the top of the stylesheet's :root block (the one that defines the most variables), or in a new block at its end. */
function define(files: Files, sources: Source[], defs: [string, string][], near: string) {
  const sheets = sources.filter(s => /\.(css|scss)$/.test(s.path))
  const count = (s: Source) => (s.text.match(/--[\w-]+\s*:/g) ?? []).length
  const root = [...sheets].sort((a, b) => count(b) - count(a)).map(s => ({ s, at: s.text.split(/\r?\n/).findIndex(l => /^\s*:root\s*\{\s*$/.test(l)) })).find(item => item.at >= 0)
  const body = (indent: string) => defs.map(([name, value]) => indent + name + ': ' + value + ';').join('\n')
  if (root) {
    const text = files.line(root.s.path, root.at + 1)
    const indent = /^\s*/.exec(text)![0]
    return files.swap(root.s.path, root.at + 1, text, text + '\n' + body(indent + '  '), 0)
  }
  const file = sheets.find(s => s.path === near) ?? sheets[0]
  if (!file) return false
  const lines = file.text.split(/\r?\n/)
  const last = lines.length
  const text = files.line(file.path, last)
  return files.swap(file.path, last, text, text + (text === '' ? '\n' : '\n\n') + ':root {\n' + body('  ') + '\n}' + (text === '' ? '\n' : ''), 0)
}

function finish(files: Files, sources: Source[], defs: [string, string][], near: string, head: { title: string; rationale: string }, tokens: Record<string, Token>): Draft {
  if (!define(files, sources, defs, near)) throw new Error('Declar found no stylesheet to define the new variables in.')
  const edits = files.edits()
  const where = [...edits.keys()]
  return {
    ...head,
    changes: [
      ...Object.entries(tokens).map(([id, value]) => ({ kind: 'token' as const, id, value })),
      ...[...edits].map(([file, list]) => ({ kind: 'code' as const, id: file, value: { edits: list } }))
    ],
    rationale: head.rationale + ' The variables are defined in ' + (where.length === 1 ? where[0] : 'the stylesheets above') + '.'
  }
}
const free = (system: System, make: (n: number) => string, n: number) => { let i = n; while (system.tokens[make(i)]) i++; return make(i) }
const groupBy = <T,>(items: T[], key: (item: T) => string) => { const out = new Map<string, T[]>(); for (const item of items) out.set(key(item), [...(out.get(key(item)) ?? []), item]); return out }

// ---------- Elevation: one token per distinct box-shadow, softest first
const blurOf = (value: unknown) => { const layer = [value].flat()[0] as { blur?: { value: number }; offsetY?: { value: number } } | undefined; return [layer?.blur?.value ?? 0, layer?.offsetY?.value ?? 0] }
export function elevationDraft(system: System, sources: Source[], shadows: CodeShadow[] = codeValues(sources).shadows): Draft | undefined {
  const groups = [...groupBy(shadows, s => s.value.replace(/\s+/g, ' ').toLowerCase())].flatMap(([, places]) => {
    const found = readValue(places[0].value)
    return 'type' in found && found.type === 'shadow' ? [{ places, value: found.value as Token['value'] }] : []
  })
  groups.sort((a, b) => { const x = blurOf(a.value), y = blurOf(b.value); return x[0] - y[0] || x[1] - y[1] || a.places[0].value.localeCompare(b.places[0].value) })
  const files = new Files(sources), tokens: Record<string, Token> = {}, defs: [string, string][] = []
  let swapped = 0, next = 1
  for (const group of groups) {
    const key = free(system, n => 'elevation.' + n, next)
    next = Number(key.slice('elevation.'.length)) + 1
    let used = 0
    for (const place of group.places) if (files.swap(place.file, place.line, place.value, 'var(' + cssName(key) + ')', place.at)) used++
    if (!used) continue
    swapped += used
    tokens[key] = { type: 'shadow', value: group.value, description: '' } as Token
    defs.push([cssName(key), group.places[0].value])
  }
  if (!defs.length) return undefined
  const names = Object.keys(tokens)
  return finish(files, sources, defs, shadows[0].file, {
    title: 'Add ' + plural(names.length, 'elevation token'),
    rationale: 'box-shadow is written out in ' + plural(swapped, 'place') + ', as ' + plural(names.length, 'different value') + '. Each becomes a token (' + names[0] + (names.length > 1 ? ' the softest to ' + names[names.length - 1] + ' the strongest' : '') + ') and each place reads its token. Nothing changes on screen.'
  }, tokens)
}

// ---------- Radius and borders: one width token per distinct border or outline width, thinnest first
export function borderDraft(system: System, sources: Source[], borders: CodeBorder[] = codeValues(sources).borders): Draft | undefined {
  const widths = [...new Set(borders.map(border => border.width))].sort((a, b) => a - b)
  const files = new Files(sources), tokens: Record<string, Token> = {}, defs: [string, string][] = []
  let swapped = 0, next = 1
  const spots = new Map<number, { file: string; line: number; at: number }[]>()
  for (const border of borders) for (const spot of border.spots ?? []) spots.set(border.width, [...(spots.get(border.width) ?? []), spot])
  for (const width of widths) {
    const key = free(system, n => 'border.' + n, next)
    next = Number(key.slice('border.'.length)) + 1
    let used = 0
    const seen = new Set<string>()
    for (const spot of spots.get(width) ?? []) {
      const id = spot.file + ':' + spot.line + ':' + spot.at
      if (seen.has(id)) continue
      seen.add(id)
      // The declaration's own width, as Check's scanner read it
      const m = spot.at < 0 ? undefined : /^\d*\.?\d+px\b/.exec(files.was.get(spot.file)?.[spot.line - 1]?.slice(spot.at) ?? files.line(spot.file, spot.line)?.slice(spot.at) ?? '')
      if (!m || parseFloat(m[0]) !== width) continue
      if (files.swap(spot.file, spot.line, m[0], 'var(' + cssName(key) + ')', spot.at)) used++
    }
    if (!used) continue
    swapped += used
    tokens[key] = { type: 'dimension', value: { value: width, unit: 'px' }, description: '' } as Token
    defs.push([cssName(key), trim(width) + 'px'])
  }
  if (!defs.length) return undefined
  const names = Object.keys(tokens)
  return finish(files, sources, defs, borders[0].first.file, {
    title: 'Add ' + plural(names.length, 'border token'),
    rationale: 'Border and outline widths are written out in ' + plural(swapped, 'place') + ', as ' + plural(names.length, 'different width') + '. Each becomes a token (' + names[0] + (names.length > 1 ? ' the thinnest to ' + names[names.length - 1] + ' the thickest' : '') + ') and each place reads its token. Style and color stay as written. Nothing changes on screen.'
  }, tokens)
}

// ---------- Motion: durations (shortest first) and easings, from the transitions and animations
const timeMs = (text: string) => { const m = /^(\d*\.?\d+)(ms|s)$/.exec(text); return m ? parseFloat(m[1]) * (m[2] === 's' ? 1000 : 1) : undefined }
const keywords: Record<string, number[]> = { linear: [0, 0, 1, 1], ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1] }
const scales: string[][] = [[], ['base'], ['fast', 'slow'], ['fast', 'base', 'slow'], ['fast', 'base', 'slow', 'slower'], ['faster', 'fast', 'base', 'slow', 'slower']]
function splitTop(text: string, sep: RegExp | string) {
  const out: string[] = []; let depth = 0, buf = ''
  for (const c of text) {
    if (c === '(') depth++
    if (c === ')') depth--
    if (!depth && (typeof sep === 'string' ? c === sep : sep.test(c))) { out.push(buf); buf = ''; continue }
    buf += c
  }
  out.push(buf)
  return out
}
/** The parts of one transition or animation value that tokens can hold: its duration, and its easing when it is a keyword or a cubic-bezier. */
function motionParts(value: string) {
  return splitTop(value, ',').map(segment => {
    const words = splitTop(segment.trim(), /\s/).filter(Boolean)
    const time = words.find(word => timeMs(word) !== undefined)
    const easing = words.find(word => word in keywords || /^cubic-bezier\(/.test(word))
    const bezier = easing && (easing in keywords ? keywords[easing] : easing.slice(13, -1).split(',').map(Number))
    const good = bezier && bezier.length === 4 && bezier.every(n => Number.isFinite(n)) && bezier[0] >= 0 && bezier[0] <= 1 && bezier[2] >= 0 && bezier[2] <= 1 ? bezier : undefined
    return { segment, time, easing: good ? easing : undefined, bezier: good }
  })
}
export function motionDraft(system: System, sources: Source[], motion: CodeMotion[] = codeValues(sources).motion): Draft | undefined {
  const items = motion.filter(item => item.kind !== 'reduced')
  const parts = items.map(item => ({ item, parts: motionParts(item.value) }))
  const ms = new Map<number, string>()
  const easings = new Map<string, { bezier: number[]; text: string }>()
  const bezierKey = (bezier: number[]) => bezier.map(n => trim(n)).join(',')
  for (const { parts: list } of parts) for (const part of list) {
    if (part.time) ms.set(timeMs(part.time)!, ms.get(timeMs(part.time)!) ?? part.time)
    if (part.easing && part.bezier) easings.set(bezierKey(part.bezier), easings.get(bezierKey(part.bezier)) ?? { bezier: part.bezier, text: part.easing })
  }
  const order = [...ms.keys()].sort((a, b) => a - b)
  const scale = scales[order.length] ?? order.map((_, i) => String(i + 1))
  const names = new Map<number, string>(), easingNames = new Map<string, string>()
  const tokens: Record<string, Token> = {}, defs: [string, string][] = []
  order.forEach((time, i) => {
    const key = free(system, n => 'duration.' + (n === 1 ? scale[i] : scale[i] + '-' + n), 1)
    const literal = ms.get(time)!, unit = literal.endsWith('ms') ? 'ms' : 's'
    names.set(time, key)
    tokens[key] = { type: 'duration', value: { value: parseFloat(literal), unit }, description: '' } as Token
    defs.push([cssName(key), trim(parseFloat(literal)) + unit])
  })
  const custom = [...easings].filter(([, e]) => !(e.text in keywords)).sort((a, b) => a[0].localeCompare(b[0]))
  const keyed = [...easings].filter(([, e]) => e.text in keywords).sort((a, b) => a[1].text.localeCompare(b[1].text))
  for (const [id, e] of [...keyed, ...custom]) {
    const base = e.text in keywords ? 'easing.' + e.text : 'easing.custom'
    const key = e.text in keywords ? free(system, n => n === 1 ? base : base + '-' + n, 1) : free(system, n => base + '-' + n, custom.findIndex(([x]) => x === id) + 1)
    easingNames.set(id, key)
    tokens[key] = { type: 'cubicBezier', value: e.bezier, description: '' } as Token
    defs.push([cssName(key), e.text])
  }
  if (!defs.length) return undefined
  const files = new Files(sources)
  let swapped = 0
  for (const { item, parts: list } of parts) {
    const next = list.map(part => {
      let segment = part.segment
      if (part.time && names.has(timeMs(part.time)!)) segment = segment.replace(new RegExp('(?<![\\w.-])' + escape(part.time) + '(?![\\w.-])'), 'var(' + cssName(names.get(timeMs(part.time)!)!) + ')')
      if (part.easing && part.bezier) segment = segment.replace(part.easing, 'var(' + cssName(easingNames.get(bezierKey(part.bezier))!) + ')')
      return segment
    }).join(',')
    if (next !== item.value && files.swap(item.file, item.line, item.value, next, item.at)) swapped++
  }
  if (!swapped) return undefined
  const durations = [...names.values()], curves = [...easingNames.values()]
  return finish(files, sources, defs, items[0].file, {
    title: 'Add ' + [durations.length && plural(durations.length, 'duration token'), curves.length && plural(curves.length, 'easing token')].filter(Boolean).join(' and '),
    rationale: 'Transitions and animations write out ' + [durations.length && plural(durations.length, 'duration'), curves.length && plural(curves.length, 'easing')].filter(Boolean).join(' and ') + ' in ' + plural(swapped, 'place') + '. Each becomes a token' + (durations.length > 1 ? ' (' + durations[0] + ' the shortest to ' + durations[durations.length - 1] + ' the longest)' : '') + ' and each place reads its token. Nothing changes on screen.'
  }, tokens)
}

// ---------- Type scale: one size token per distinct font size the code writes out, smallest first (font.size.1 ...)
export function typeScaleDraft(system: System, sources: Source[]): Draft | undefined {
  const held = typeSizesIn(system)
  const uses = fontSizeUses(sources).filter(use => !held.has(use.px))
  const sizes = [...new Set(uses.map(use => use.px))].sort((a, b) => a - b)
  const files = new Files(sources), tokens: Record<string, Token> = {}, defs: [string, string][] = []
  let swapped = 0, next = 1
  for (const px of sizes) {
    const key = free(system, n => 'font.size.' + n, next)
    next = Number(key.slice('font.size.'.length)) + 1
    const places = uses.filter(use => use.px === px)
    let used = 0
    for (const place of places) if (files.swap(place.file, place.line, place.value, 'var(' + cssName(key) + ')', place.at)) used++
    if (!used) continue
    swapped += used
    const first = places[0].value
    const unit = first.endsWith('rem') ? 'rem' : 'px'
    tokens[key] = { type: 'dimension', value: { value: parseFloat(first), unit }, description: '' } as Token
    defs.push([cssName(key), first])
  }
  if (!defs.length) return undefined
  const names = Object.keys(tokens)
  return finish(files, sources, defs, uses[0].file, {
    title: 'Make a type scale of ' + plural(names.length, 'font size'),
    rationale: 'font-size is written out in ' + plural(swapped, 'place') + ', as ' + plural(names.length, 'different size') + '. Each becomes a token (' + names[0] + (names.length > 1 ? ' the smallest to ' + names[names.length - 1] + ' the largest' : '') + ') in Typography, and each place reads its token. Nothing changes on screen.'
  }, tokens)
}

export function codeTokensDraft(area: CodeArea, system: System, sources: Source[]): Draft {
  const draft = area === 'elevation' ? elevationDraft(system, sources) : area === 'radius' ? borderDraft(system, sources) : motionDraft(system, sources)
  if (!draft) throw new Error('Declar found no values in the code it can make tokens from.')
  return draft
}
