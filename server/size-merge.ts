// Merges near-identical sizes in the app's code (30 Dec): text-[13.5px] becomes text-[13px], or the name 13px has already. With no way
// to do it, an agent wrote .text-\[13\.5px\] { font-size: ... !important } in the stylesheet, so the code said one size and the screen
// showed another. A merge changes what shows, on purpose, so it is never part of a cleanup, which keeps every value.
import { themeValues } from '../shared/css-tokens.ts'
import type { Change } from '../shared/system.ts'
import type { Repo } from '../shared/workspace.ts'
import { sources, styles } from './adopt.ts'
import { sizeReader, sizeSwapper, typedSizes, type Reader } from './class-sizes.ts'
import { nameCorners, nameShadows, nameSpaces } from './class-steps.ts'
import { readerOf, rootSizes } from './size-draft.ts'
import { draftProposal, proposalsOf, readSystem, reviseProposal } from './store.ts'
import { configSizes } from './tailwind-colors.ts'
import { tailwind3, tailwindConfigs } from './tailwind.ts'
import { mergeKinds, type MergeKind, type Source } from '../shared/color-roles.ts'

const kinds = { 'text size': 'text', 'line height': 'leading', spacing: 'space', corner: 'corner', shadow: 'shadow' } as const
const words: Record<MergeKind, string> = { 'text size': 'text sizes', 'line height': 'line heights', spacing: 'spacing', corner: 'corners', shadow: 'shadows' }
export type SizeMerge = { kind: MergeKind; value: string; into: string }
export type Merged = { kind: MergeKind; value: string; into: string; /** What the classes say now: [13px], or the name it has already */ now: string; classes: number; /** Classes that keep the old value */ left: number }

const length = /^\d*\.?\d+(?:px|rem)$/
/** A shadow as its class writes it: 0_2px_6px_rgb(0_0_0/0.05). Only what a shadow holds, since it is written into the code: no quote, backtick or $ */
const shadow = /^(?:inset_)?-?[\d.][\w.,%()#\/+-]*_[\w.,%()#\/+-]*$/
/** What stands in a class for a value: the name the app or Tailwind has for exactly it, or nothing */
function nameOf(kind: MergeKind, value: string, files: Source[], config: Source | undefined): string | undefined {
  if (kind === 'text size') {
    // One of Tailwind's own sets a line height too, and so does a name with one beside it
    const theme = config ? undefined : themeValues(files.filter(f => f.path.endsWith('.css')).map(f => f.text).join('\n'))
    if (config) return configSizes(config.text).find(step => step.value === value)?.name
    return [...theme!].find(([name, own]) => own === value && /^--text-(?!shadow)[a-z\d_]+$/.test(name) && !theme!.has(name + '--line-height'))?.[0].slice(7).replace('_', '.')
  }
  if (kind === 'shadow') return nameShadows([value], [], files, config)[0]?.put
  const roots = rootSizes(files)
  if (!roots) return undefined
  const found = kind === 'corner' ? nameCorners([value], files, config, roots) : nameSpaces(kind === 'spacing' ? 'space' : 'leading', [value], files, config, roots)
  return found?.find(name => name.own)?.put
}
/** The reader of a kind that takes a class with the value's name for the value too, so a size a cleanup named can still be merged */
const reading = (kind: MergeKind, names: Map<string, string>): Reader => {
  const reader = readerOf(kinds[kind]) ?? sizeReader
  return names.size ? { ...reader, quick: '', read: (text, own) => {
    // text-13 is a size only to those who know the app's names
    const word = reader.read(text, new Set([...own, ...names.keys()]))
    // A name isn't turned negative: -mt-4 stays where it is
    return word && !word.value && !/^(?:.*:)?!?-/.test(text) && names.has(text.slice(word.start, word.end)) ? { ...word, value: names.get(text.slice(word.start, word.end)) } : word
  } } : reader
}
/** The files with the sizes merged. Throws, in words for the agent, when one can't be */
export function mergeSizes(files: Source[], config: Source | undefined, merge: SizeMerge[]): { files: Source[]; merged: Merged[] } {
  let now = files
  const steps = config ? configSizes(config.text) : [...themeValues(files.filter(f => f.path.endsWith('.css')).map(f => f.text).join('\n'))].flatMap(([name, value]) => /^--text-(?!shadow)[a-z\d_]+$/.test(name) ? [{ name: name.slice(7).replace('_', '.'), value }] : [])
  const merged: Merged[] = []
  for (const kind of mergeKinds) {
    const own = merge.filter(m => m.kind === kind).map(m => kind === 'shadow' ? { ...m, value: m.value.trim().replace(/\s+/g, '_'), into: m.into.trim().replace(/\s+/g, '_') } : m)
    if (!own.length) continue
    const wrong = own.flatMap(m => [m.value, m.into]).find(value => !(kind === 'shadow' ? shadow : length).test(value))
    if (wrong) throw new Error(wrong + (kind === 'shadow' ? ' isn’t a shadow: write it as the classes do, such as 0_2px_6px_rgb(0_0_0/0.05).' : ' isn’t a size: write it as the classes do, such as 13.5px.'))
    const chain = own.find(m => own.some(o => o.value === m.into) || own.some(o => o !== m && o.value === m.value) || m.value === m.into)
    if (chain) throw new Error('Give ' + chain.value + ' one size to become, and one that stays: ' + chain.into + ' can’t be merged itself.')
    const names = new Map(own.flatMap(m => { const name = nameOf(kind, m.value, now, config); return name ? [[name, m.value] as const] : [] }))
    const reader = reading(kind, names), goes = new Map(own.map(m => [m.value, nameOf(kind, m.into, now, config) ?? (kind === 'text size' ? '' : '-') + '[' + m.into + ']']))
    const swap = sizeSwapper(now, steps, reader), counts = new Map<string, number>(), before = typedSizes(now, reader)
    const next = now.map(file => { const { text, swapped } = swap(file, goes); for (const [value, n] of swapped) counts.set(value, (counts.get(value) ?? 0) + n); return text === file.text ? file : { ...file, text } })
    const missing = own.find(m => !before.has(m.value))
    if (missing) throw new Error('No class here types ' + missing.value + ' as a ' + kind + '. The ' + words[kind] + ' typed in classes: ' + ([...typedSizes(now, readerOf(kinds[kind]))].slice(0, 60).map(([value, n]) => value + ' ×' + n).join(', ') || 'none') + '.')
    now = next
    merged.push(...own.map(m => ({ ...m, now: goes.get(m.value)!.replace(/^-/, ''), classes: counts.get(m.value) ?? 0, left: before.get(m.value)! - (counts.get(m.value) ?? 0) })))
  }
  if (!merged.some(m => m.classes)) throw new Error('None of these classes can be changed safely: each sits beside another class that sets the same thing, or takes more classes where it is used. Nothing was changed.')
  return { files: now, merged }
}
const editsOf = (was: string, now: string) => { const a = was.split(/\r?\n/), b = now.split(/\r?\n/); return a.flatMap((before, i) => before === b[i] ? [] : [{ line: i + 1, before, after: b[i] }]) }
/** Drafts the merge as one change to review: the class edits, and nothing in the stylesheet */
export function draftSizeMerge(repo: Repo, input: { merge: SizeMerge[]; title: string; why: string; id?: string }, author: string) {
  const files = sources(repo), three = !!tailwind3(repo, styles(repo)), config = three ? tailwindConfigs(repo)[0] : undefined
  const { files: now, merged } = mergeSizes(files.filter(f => f.path !== config?.path), config, input.merge)
  const text = new Map(now.map(file => [file.path, file.text]))
  const changes: Change[] = files.flatMap((file): Change[] => { const edits = editsOf(file.text, text.get(file.path) ?? file.text); return edits.length ? [{ kind: 'code', id: file.path, value: { edits } }] : [] })
  const draft = { title: input.title, rationale: input.why, changes }
  if (!input.id) return { proposal: draftProposal(repo, draft, author, readSystem(repo).revision), merged }
  const was = proposalsOf(repo).find(p => p.id === input.id)
  if (!was || was.origin || was.status !== 'pending' || was.author !== author || !was.changes.every(change => change.kind === 'code')) throw new Error('That isn’t a merge of sizes waiting for review.')
  return { proposal: reviseProposal(repo, input.id, draft), merged }
}
