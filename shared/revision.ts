// Guards on a references draft's revision (usability b1-redo-return-96dfbe0): Declar checks the agent's revision itself and
// sends it back with the reason before anyone sees it, so a scoped redo can't collapse the system or touch what wasn't asked.
import { color as dtcgColor, isAlias } from './tokens.ts'
import { referenceKey, type Change, type ReferenceSource, type Token } from './system.ts'
import { areaOf, type Area } from './check.ts'

/** What the person asked for, read from their words (build questions, "Revision contrast line and scope"):
 *  - scope: the areas the request names. Redo colors or Redo type, or a message that names one area, changes only that area;
 *    with "keep everything else", "only" or "just" it locks every value outside the areas it names.
 *  - reference: "less Linear" covers exactly the values whose stored source is that reference; the rest stay.
 *  - merge: the person asked to merge tokens. */
export type RevisionAsk = { scope?: Area[]; reference?: { name: string; from: string }; merge: boolean }
const areaWords: [Area, RegExp][] = [
  ['Color', /\b(colou?rs?|palette)\b/], ['Typography', /\b(type|typography|fonts?|type ?scale|text sizes?)\b/],
  ['Radius and borders', /\b(radius|radii|corners?|rounding|roundness|borders?|hairlines?)\b/], ['Spacing', /\b(spacing|space|padding|gaps?|margins?)\b/],
  ['Elevation', /\b(shadows?|elevation)\b/], ['Motion', /\b(motion|animations?|durations?|easing)\b/]
]
export function revisionAsk(text: string, references: string[] = []): RevisionAsk {
  const words = text.toLowerCase()
  const named = areaWords.filter(([, re]) => re.test(words)).map(([area]) => area)
  const keep = /\b(keep everything else|keep the rest|only|just)\b/.test(words)
  // A reference is named by its site's first word, as people say it ("Linear" for linear.app)
  const plain = (text: string) => ' ' + text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' '
  const reference = references.map(from => ({ from, word: plain(from.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[./]/)[0]).trim() }))
    .find(item => item.word.length > 1 && plain(text).includes(' ' + item.word + ' '))
  const nameIn = reference ? text.match(new RegExp(reference.word.split(' ').join('[^a-z0-9]+'), 'i'))?.[0] : undefined
  return {
    ...(named.length && (keep || named.length === 1) ? { scope: named } : {}),
    ...(reference ? { reference: { from: reference.from, name: nameIn ? nameIn.charAt(0).toUpperCase() + nameIn.slice(1) : reference.from } } : {}),
    merge: /\b(merge|combine|collapse|fewer|same as|consolidate)\b/.test(words)
  }
}
/** Where a token's value in a mode came from, as tidyDraft stored it */
function fromIn(token: Token | undefined, mode: string | undefined) {
  const source = (token?.extensions as Record<string, ReferenceSource> | undefined)?.[referenceKey]
  const own = mode ? source?.modes?.[mode] ?? source : source
  return own && 'from' in own ? own.from : null
}
/** Whether any value in the draft came from that reference */
export const fromReference = (changes: Change[], from: string) => [...tokensOf(changes)].some(([, token]) => [undefined, ...Object.keys(token.modes ?? {})].some(mode => fromIn(token, mode) === from))

const valueOf = (token: Token | undefined) => token ? { value: token.value, modes: token.modes ?? {} } : null
const tokensOf = (changes: Change[]) => new Map(changes.flatMap(change => change.kind === 'token' && change.value ? [[change.id, change.value as Token] as const] : []))
const modesOf = (changes: Change[]) => (changes.find(change => change.kind === 'modes')?.value as string[] | undefined) ?? []
/** A color's value in a mode as #rrggbb(aa), following aliases inside the draft */
function shown(tokens: Map<string, Token>, key: string, mode: string | undefined, seen = new Set<string>()): string | undefined {
  const token = tokens.get(key)
  if (!token || seen.has(key)) return undefined
  seen.add(key)
  const value = mode && token.modes?.[mode] !== undefined ? token.modes[mode] : token.value
  if (typeof value === 'string' && isAlias(value)) return shown(tokens, value.slice(1, -1), mode, seen)
  const parsed = dtcgColor.safeParse(value)
  if (!parsed.success || parsed.data.colorSpace !== 'srgb') return undefined
  const [r, g, b] = parsed.data.components as number[]
  const hex = (n: number) => Math.round(n * 255).toString(16).padStart(2, '0')
  return '#' + hex(r) + hex(g) + hex(b) + ((parsed.data.alpha ?? 1) < 1 ? hex(parsed.data.alpha!) : '')
}

/** What is wrong with a revision, in words the agent can act on; empty when it may be shown */
export function revisionIssues(before: Change[], after: Change[], ask: RevisionAsk): string[] {
  const issues: string[] = []
  const was = tokensOf(before), now = tokensOf(after)
  const modes = modesOf(after).length ? modesOf(after) : modesOf(before)
  // 1. A scoped redo changes only what it names: its areas, or the values from the reference it names
  if (ask.scope || ask.reference) {
    const outside: string[] = []
    for (const key of new Set([...was.keys(), ...now.keys()])) {
      const old = was.get(key), next = now.get(key)
      const token = (next ?? old)!
      if (ask.scope && !ask.scope.includes(areaOf(key, token))) { if (JSON.stringify(valueOf(old)) !== JSON.stringify(valueOf(next))) outside.push(key); continue }
      if (!ask.reference) continue
      const free = (mode: string | undefined) => fromIn(old, mode) === ask.reference!.from
      const moved = [undefined, ...new Set([...Object.keys(old?.modes ?? {}), ...Object.keys(next?.modes ?? {})])].some(mode =>
        !free(mode) && JSON.stringify(mode ? old?.modes?.[mode] ?? old?.value : old?.value) !== JSON.stringify(mode ? next?.modes?.[mode] ?? next?.value : next?.value))
      if (moved || (!old && next) || (old && !next && !free(undefined))) outside.push(key)
    }
    const asked = [...(ask.scope ?? []).map(area => area === 'Color' ? 'the colors' : area === 'Typography' ? 'the type' : area === 'Radius and borders' ? 'the corners and borders' : 'the ' + area.toLowerCase()), ...(ask.reference ? ['the values from ' + ask.reference.name] : [])]
    if (outside.length) issues.push('The person asked to change ' + asked.join(' and ') + ' only, but this revision also changes ' + outside.slice(0, 6).join(', ') + (outside.length > 6 ? ' and ' + (outside.length - 6) + ' more' : '') + '. Keep every other value exactly as it was.')
  }
  // 2. Colors that were different stay different, unless the person asked to merge them
  if (!ask.merge) {
    const keys = [...was.keys()].filter(key => was.get(key)!.type === 'color' && now.get(key)?.type === 'color')
    const merged: string[] = []
    for (const mode of modes.length ? modes : [undefined]) {
      const m = mode && mode !== modes[0] ? mode : undefined
      const groups = new Map<string, string[]>()
      for (const key of keys) {
        const a = shown(was, key, m), b = shown(now, key, m)
        if (a && b) groups.set(b, [...(groups.get(b) ?? []), key])
      }
      for (const [value, group] of groups) {
        const distinctBefore = new Set(group.map(key => shown(was, key, m)))
        if (group.length > 1 && distinctBefore.size > 1) merged.push(group.join(', ') + ' are all ' + value + (mode ? ' in ' + mode : '') + ' now; before they were ' + distinctBefore.size + ' different values')
      }
    }
    if (merged.length) issues.push('This revision makes colors that were different the same: ' + merged.slice(0, 4).join('; ') + '. Keep them distinct; the person didn’t ask to merge them.')
  }
  return issues
}
