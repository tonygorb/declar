// Text sizes typed in classes (text-[11px]) and the names they can take (23 Dec: all kinds before launch). A name stands for
// exactly what was typed, in the unit it was typed in: an app that grows its root size would show a rem step differently (seen in an app we tested on).
// A normal step isn't used for a typed size, since text-sm sets a line height too.
// Where a class may be renamed is worked out as for colors (server/class-colors.ts), with one rule more: an element that can get two
// sizes at once is left alone. Which of the two shows depends on the order Tailwind writes them in, and that differs between its
// versions (23 Dec, built with 3.3.6, 3.4.17, 4.0.3, 4.2.2 and 4.3.3).
import type { Source } from '../shared/color-roles.ts'
import { appOf, groupsOf, type Group } from './class-colors.ts'

export type Step = { name: string; value: string }
/** Tailwind's own text sizes, the same in 3 and 4 */
export const tailwindText: Step[] = Object.entries({ xs: 0.75, sm: 0.875, base: 1, lg: 1.125, xl: 1.25, '2xl': 1.5, '3xl': 1.875, '4xl': 2.25, '5xl': 3, '6xl': 3.75, '7xl': 4.5, '8xl': 6, '9xl': 8 }).map(([name, rem]) => ({ name, value: rem + 'rem' }))

/** How big a size is when the page's root size is this; undefined when that depends on where it is */
const pixels = (value: string, root = 16) => { const m = /^(\d*\.?\d+)(px|rem)$/.exec(value); return m ? Number(m[1]) * (m[2] === 'rem' ? root : 1) : undefined }
const shaped = /^(?:\d*\.?\d*(?:xs|sm|md|lg|xl)|base)$/
/** The name for a size between two steps, or undefined when none says it plainly: 13px, between xs and sm, stays typed. Each is shaped
 *  as a size, the only kind of name tailwind-merge takes for one: text-caption beside text-red-500 is dropped as a second color */
function between(below: Step | undefined, above: Step | undefined) {
  if (!above) return undefined
  if (!below) { const m = /^(\d*)xs$/.exec(above.name); return m ? (Number(m[1] || 1) + 1) + 'xs' : undefined }
  if (below.name === 'sm' && above.name === 'base') return 'md'
  const small = /^(\d*)xl$/.exec(below.name), large = /^(\d+)xl$/.exec(above.name)
  return small && large && Number(large[1]) === Number(small[1] || 1) + 1 ? (Number(large[1]) - 0.5) + 'xl' : undefined
}
/** A name for each size that can have one. The sizes come most used first: when two want one name, the first gets it. roots are the
 *  smallest and largest root size the app sets: a name has to stand in its order at both, or the size stays typed */
export function nameSizes(values: string[], steps: Step[], roots: number[] = [16]): Map<string, string> {
  const at = (value: string) => roots.map(root => pixels(value, root)!)
  const known = steps.filter(s => shaped.test(s.name) && pixels(s.value) !== undefined)
  const same = (a: string, b: string) => pixels(a) === pixels(b)
  const wanted = values.filter(v => pixels(v) !== undefined && !steps.some(s => same(s.value, v)))
  const sizes = wanted.filter((v, i) => wanted.findIndex(o => same(o, v)) === i)
  const names = new Map<string, string>(), taken = new Set(steps.map(s => s.name)), smallest = Math.min(...known.map(s => pixels(s.value)!))
  const under = (v: string) => pixels(v)! < smallest
  // The ones under the smallest step go down from it one by one, so 11 is 2xs and 10 is 3xs whichever is used more
  for (const size of [...sizes.filter(v => !under(v)), ...sizes.filter(under).sort((a, b) => pixels(b)! - pixels(a)!)]) {
    const inOrder = [...known].sort((a, b) => pixels(a.value)! - pixels(b.value)!), above = inOrder.find(s => pixels(s.value)! > pixels(size)!), below = inOrder.findLast(s => pixels(s.value)! < pixels(size)!)
    const name = between(below, above), px = at(size)
    if (!name || taken.has(name) || px.some((n, i) => (below && at(below.value)[i] >= n) || (above && at(above.value)[i] <= n))) continue
    names.set(size, name); taken.add(name); known.push({ name, value: size })
  }
  return names
}

/** Whether an app's text sizes are named by their pixels, text-13, and not by words. One style in an app, never both (30 Dec): an app
 *  that uses a word already, one of Tailwind's or its own, keeps to words, and one that types every size gets numbers for all of them, as
 *  Tailwind has no word for 13 or 17. tailwind-merge takes text-13 for a color and would drop it beside one, so there it's words too */
export function countsSizes(sources: Source[], own: Step[]): boolean {
  if (own.length) return own.every(step => /^\d+(?:\.\d+)?$/.test(step.name))
  return !sources.some(source => /["']tailwind-merge["']/.test(source.text) || /(?<![\w-])text-(?:\d*xs|sm|base|lg|\d*xl)(?![\w-])/.test(source.text))
}
/** A number for each size, the most used first. One in rem says its pixels only where the page's root size is 16 */
export function countSizes(values: string[], steps: Step[], roots: number[] = [16]): Map<string, string> {
  const names = new Map<string, string>(), taken = new Set(steps.map(s => s.name)), fixed = roots.every(root => root === 16)
  for (const value of values) {
    const name = value.endsWith('px') || fixed ? String(Number(pixels(value)?.toFixed(3))) : ''
    if (!name || name === '0' || taken.has(name)) continue
    names.set(value, name); taken.add(name)
  }
  return names
}

const typed = /^\[(?:length:)?(\d*\.?\d+(?:px|rem))\]$/
/** A class that sets the text size: what it stands against, and the size it types, when it is only that */
function sizeOf(text: string, own: Set<string>) {
  const property = /^((?:.*:)?!?)\[font-size:.+\](!?)$/.exec(text)
  if (property) return { group: property[1] + property[2], start: 0, end: 0 }
  const m = /^((?:.*:)?!?)text-(.+?)(!?)$/.exec(text)
  if (!m) return undefined
  const name = m[2].replace(/\/(?:[\w.-]+|\[[^\]]+\]|\([^)]+\))$/, ''), start = m[1].length + 5
  if (!own.has(name) && !/^(?:\d*\.?\d*(?:xs|sm|md|lg|xl)|base|\[(?:length:|-?[\d.]|calc\(|clamp\(|min\(|max\()\S*\]|\(length:\S+\))$/.test(name)) return undefined
  return { group: m[1] + m[3], start, end: start + m[2].length, value: typed.exec(m[2])?.[1] }
}
/** How one kind of value is read in a class. groups: what it stands against, since two that set the same thing on one element can't be
 *  told apart by their order alone; start and end: the part a name replaces; value: what it types, when it is only that */
export type Reader = { /** tailwind-merge doesn't know the names: shadow-popover beside shadow-lg stays, where the typed one was dropped */ unknown?: true; /** Text a file has to hold for it to be worth reading */ quick: string; read: (text: string, own: Set<string>) => { groups: string[]; start: number; end: number; value?: string } | undefined }
export const sizeReader: Reader = { quick: 'text-[', read: (text, own) => { const size = sizeOf(text, own); return size && { ...size, groups: [size.group] } } }
type Word = { groups: string[]; from: number; to: number; value?: string; sides: string[] }
function wordsOf(source: Source, group: Group, own: Set<string>, reader: Reader): Word[] {
  return group.spans.flatMap(span => [...source.text.slice(span.start, span.end).matchAll(/\S+/g)].flatMap(m => {
    const size = reader.read(m[0], own), at = span.start + m.index
    if (!size) return []
    // Half a class: the rest of it is worked out when the page runs
    const half = (span.openStart && m.index === 0) || (span.openEnd && m.index + m[0].length === span.end - span.start)
    return [{ groups: size.groups, from: at + size.start, to: at + size.end, value: half ? undefined : size.value, sides: span.sides }]
  }))
}
const meet = (a: Word, b: Word) => a.groups.some(group => b.groups.includes(group)) && !a.sides.some(x => b.sides.some(y => x !== y && x.split(':')[0] === y.split(':')[0]))

/** Every value of a kind typed in a class, as it is written, with how many classes type it; the most used first */
export function typedSizes(sources: Source[], reader = sizeReader): Map<string, number> {
  const app = appOf(sources), counts = new Map<string, number>()
  for (const source of sources) if (source.text.includes(reader.quick)) {
    // The same class is in two groups when a helper call sits in an attribute: counted once
    const seen = new Set<number>()
    for (const group of groupsOf(source, app)) for (const word of wordsOf(source, group, new Set(), reader)) if (word.value && !seen.has(word.from)) { seen.add(word.from); counts.set(word.value, (counts.get(word.value) ?? 0) + 1) }
  }
  return new Map([...counts].sort((a, b) => b[1] - a[1]))
}
/** Typed values of the kinds no name is given to: letter spacing, fonts and weights, widths, heights and positions. Only counted, for
 *  "left as they were"; a value that only the page works out (calc, a share of it, a variable) isn't one a name could stand for */
export const otherReader: Reader = { quick: '-[', read: text => {
  const m = /^(?:.*:)?!?(-?(?:tracking|font|w|h|size|min-w|min-h|max-w|max-h|basis|top|right|bottom|left|start|end|inset(?:-[xy])?|translate-[xy]))-\[([^\]]+)\]!?$/.exec(text)
  const kind = m && (/^(?:tracking|font)$/.test(m[1]) ? m[1] : 'size'), value = m?.[2].replace(/^(?:length|number|family-name|weight):/, '')
  return m && (kind === 'font' ? !/^(?:var\(|--)/.test(value!) : /^-?[\d.]+(?:px|rem|em)$/.test(value!)) ? { groups: [], start: 0, end: 0, value: kind + ' ' + value } : undefined
} }
/** Points each typed value at its name, where that is safe in this app; swapped counts the classes by value */
export function sizeSwapper(sources: Source[], steps: Step[], reader = sizeReader) {
  const app = appOf(sources)
  // A class list that takes more classes from where it is used (className) can meet any the app has: it is safe where the whole app
  // sets this thing to that one value and nothing else, as focus-visible:ring-[3px] in shadcn's components
  let all: Map<string, Set<string>> | undefined
  const alone = (word: Word, own: Set<string>) => {
    if (!all) { all = new Map(); for (const source of sources) for (const group of groupsOf(source, app)) for (const w of wordsOf(source, group, own, reader)) for (const g of w.groups) (all.get(g) ?? all.set(g, new Set()).get(g)!).add(w.value ?? '?') }
    return !!word.value && word.groups.every(g => all!.get(g)?.size === 1)
  }
  return (source: Source, names: Map<string, string>): { text: string; swapped: Map<string, number> } => {
    const own = new Set([...steps.map(s => s.name), ...names.values()]), swapped = new Map<string, number>(), edits = new Map<number, Word>(), stays = new Set<number>()
    if (source.text.includes(reader.quick)) for (const group of groupsOf(source, app)) {
      const words = wordsOf(source, group, own, reader)
      for (const word of words) if (word.value && names.has(word.value)) {
        // tailwind-merge can miss a new name; one typed value for another it reads the same way
        if ((group.open || reader.unknown && group.mixes && !names.get(word.value)!.startsWith('-[')) && !alone(word, own) || words.some(other => other !== word && meet(word, other))) stays.add(word.from); else edits.set(word.from, word)
      }
    }
    let text = source.text
    for (const word of [...edits.values()].filter(w => !stays.has(w.from)).sort((a, b) => b.from - a.from)) {
      text = text.slice(0, word.from) + names.get(word.value!)! + text.slice(word.to)
      swapped.set(word.value!, (swapped.get(word.value!) ?? 0) + 1)
    }
    return { text, swapped }
  }
}
