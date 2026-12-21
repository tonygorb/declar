// Guards on a references draft's revision (usability b1-redo-return-96dfbe0): Declar checks the agent's revision itself and
// sends it back with the reason before anyone sees it, so a scoped redo can't collapse the system or touch what wasn't asked.
import { color as dtcgColor, isAlias } from './tokens.ts'
import { referenceKey, type Change, type ReferenceSource, type Token } from './system.ts'
import { areaOf, type Area } from './check.ts'

/** What the person asked for, read from their words (build questions, "Revision contrast line and scope"):
 *  - scope: the areas the request names. Redo colors or Redo type, or a message that names one area, changes only that area;
 *    with "keep everything else", "only" or "just" it locks every value outside the areas it names.
 *  - references: "less Linear" covers exactly the values whose stored source is that reference, and "less Linear, the warm Are.na
 *    feel" the values from either; the rest stay. A reference counts only as "less X", "more X", "like X", "X's" (X its name
 *    or its address) or its full address ("are.na", "linear.app"); the bare name never does (build questions, "Check asks first,
 *    build calls" 4)
 *  - merge: the person asked to merge tokens. */
export type RevisionAsk = { scope?: Area[]; references?: { name: string; from: string }[]; merge: boolean }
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
  // One thing asked ("less Linear", "Linear's blue is too strong") holds the rest; a message that asks for several names a site as
  // the look it wants, never as the only values that may change (test round 9, Jo: "one accent, Linear's indigo. The light grays
  // calmer. Fix the contrast." was refused twice)
  const asks = text.split(/[.!?](?:\s|$)|\n/).filter(part => part.trim().split(/\s+/).length > 2).length
  const found = references.flatMap(from => {
    const address = from.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')
    const name = address.split('.')[0]
    const esc = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // The address as a whole token, dots included; the name only in "less X", "more X", "like X" or "X's"
    const whole = new RegExp('(?<![\\w.-])' + esc(address) + '(?![\\w-]|\\.\\w)', 'i')
    const phrased = new RegExp('\\b(?:less|more|like)\\s+(' + esc(name) + ')(?![\\w.-]|\\.\\w)|(?<![\\w.-])(' + esc(name) + ')[’\']s\\b', 'i')
    // "less X", "more X", "like X" and its address always hold the rest; "X's" only when that is the one thing asked
    const by = text.match(phrased), hit = text.match(whole) ?? (asks > 1 && !by?.[1] ? null : by)
    if (!hit || name.length < 2) return []
    const said = hit[2] ?? hit[1] ?? hit[0]
    return [{ from, name: said.charAt(0).toUpperCase() + said.slice(1) }]
  })
  return {
    // One area named holds the rest only when it is all that was asked (test round 9, Leo: "one purple, readable buttons, and tighter
    // corners" was held to the corners)
    ...(named.length && (keep || named.length === 1 && asks <= 1) ? { scope: named } : {}),
    ...(found.length ? { references: found } : {}),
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

type Found = { asked: string[]; outside: string[]; merged: { keys: string[]; value: string; mode?: string; before: number }[] }
function inspect(before: Change[], after: Change[], ask: RevisionAsk): Found {
  const was = tokensOf(before), now = tokensOf(after)
  const modes = modesOf(after).length ? modesOf(after) : modesOf(before)
  const outside: string[] = [], merged: Found['merged'] = []
  const froms = new Set((ask.references ?? []).map(item => item.from))
  // 1. A scoped redo changes only what it names: its areas, or the values from the references it names
  if (ask.scope || froms.size) {
    for (const key of new Set([...was.keys(), ...now.keys()])) {
      const old = was.get(key), next = now.get(key)
      const token = (next ?? old)!
      if (ask.scope && !ask.scope.includes(areaOf(key, token))) { if (JSON.stringify(valueOf(old)) !== JSON.stringify(valueOf(next))) outside.push(key); continue }
      if (!froms.size) continue
      const free = (mode: string | undefined) => froms.has(fromIn(old, mode) ?? '')
      const moved = [undefined, ...new Set([...Object.keys(old?.modes ?? {}), ...Object.keys(next?.modes ?? {})])].some(mode =>
        !free(mode) && JSON.stringify(mode ? old?.modes?.[mode] ?? old?.value : old?.value) !== JSON.stringify(mode ? next?.modes?.[mode] ?? next?.value : next?.value))
      if (moved || (!old && next) || (old && !next && !free(undefined))) outside.push(key)
    }
  }
  // 2. Colors that were different stay different, unless the person asked to merge them
  if (!ask.merge) {
    const keys = [...was.keys()].filter(key => was.get(key)!.type === 'color' && now.get(key)?.type === 'color')
    for (const mode of modes.length ? modes : [undefined]) {
      const m = mode && mode !== modes[0] ? mode : undefined
      const groups = new Map<string, string[]>()
      for (const key of keys) {
        const a = shown(was, key, m), b = shown(now, key, m)
        if (a && b) groups.set(b, [...(groups.get(b) ?? []), key])
      }
      for (const [value, group] of groups) {
        const distinctBefore = new Set(group.map(key => shown(was, key, m)))
        if (group.length > 1 && distinctBefore.size > 1) merged.push({ keys: group, value, ...(mode ? { mode } : {}), before: distinctBefore.size })
      }
    }
  }
  const asked = [...(ask.scope ?? []).map(area => area === 'Color' ? 'the colors' : area === 'Typography' ? 'the type' : area === 'Radius and borders' ? 'the corners and borders' : 'the ' + area.toLowerCase()),
    ...(ask.references?.length ? ['the values from ' + ask.references.map(item => item.name).join(' or ')] : [])]
  return { asked, outside, merged }
}
const listed = (keys: string[]) => keys.slice(0, 6).join(', ') + (keys.length > 6 ? ' and ' + (keys.length - 6) + ' more' : '')

/** What is wrong with a revision, in words the agent can act on; empty when it may be shown. These go to the agent only:
 *  the person never sees a refusal (usability redo-guard-ca6d3cb) */
export function revisionIssues(before: Change[], after: Change[], ask: RevisionAsk): string[] {
  const { asked, outside, merged } = inspect(before, after, ask)
  return [
    ...(outside.length ? ['The person asked to change ' + asked.join(' and ') + ' only, but this revision also changes ' + listed(outside) + '. Keep every other value exactly as it was.'] : []),
    ...(merged.length ? ['This revision makes colors that were different the same: ' + merged.slice(0, 4).map(item => item.keys.join(', ') + ' are all ' + item.value + (item.mode ? ' in ' + item.mode : '') + ' now; before they were ' + item.before + ' different values').join('; ') + '. Keep them distinct; the person didn’t ask to merge them.'] : [])
  ]
}
/** When every try was refused, Declar's own line to the person (build questions, "Guard refusal line"): "The draft is unchanged.
 *  I couldn't do that without also changing ink.muted, which you asked to keep." Up to 2 tokens, then "and N more". */
export function refusedLine(before: Change[], after: Change[], ask: RevisionAsk) {
  const { outside, merged } = inspect(before, after, ask)
  const two = (keys: string[]) => keys.length <= 2 ? keys.join(' and ') : keys.slice(0, 2).join(', ') + ' and ' + (keys.length - 2) + ' more'
  if (outside.length) return 'The draft is unchanged. I couldn’t do that without also changing ' + two(outside) + ', which you asked to keep.'
  if (merged.length) return 'The draft is unchanged. I couldn’t do that without making ' + two(merged[0].keys) + ' the same color.'
  return ''
}

/** The agent never tells the person about Declar's checks, even when a later try passed (97ef4a8 recheck: "Declar wouldn't let
 *  me change the plain white page…"). Sentences that speak of a refusal are left out of the reply, as retry notes are. */
const refusal = /\b(declar|the guard|the check|propose_change)\b[^.!?\n]*\b(wouldn['’]t|would not|won['’]t|will not|didn['’]t|did not|doesn['’]t|does not)\s+(let|allow|accept|take)\b|\b(declar|the guard|the check|propose_change)\b[^.!?\n]*\b(refused|rejected|blocked|turned down)\b|\b(was|were|got|been|kept being)\s+(refused|rejected|blocked)\b/i
// Nor about what it was shown before (pending-0d6c3e9: "I made the same 'less Linear' revision again, because the draft I was
// shown was still the original"): agent bookkeeping, left out the same way
const bookkeeping = /\b(i was shown|i was given|i('|’)d been shown|was still the original|(made|did|ran|applied) the same [^.!?\n]*\b(revision|change|edit)s? again|the draft (i saw|i had) )/i
export function withoutRefusals(text: string) {
  return text.split(/\n/).map(line => (line.match(/.+?(?:[.!?]+["”’)]*(?=\s|$)|$)\s*/g) ?? [line]).filter(sentence => !refusal.test(sentence) && !bookkeeping.test(sentence)).join('').trimEnd())
    .join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** A sentence that names a token the system doesn't have, as if it had it, is left out of the reply (agent eval lookup, final4
 *  and r7: "The nearest approved steps are `black.a40` and `white.a40`", with no white.a40, even after read_entry listed the
 *  steps). Only names in backticks whose first part is a group the system has (white.*) count, and a sentence that offers the
 *  name as new (draft, new, doesn't exist yet...) stays. */
const offersNew = /\b(draft|propos|new|suggest|add|could|would|create|doesn['’]t exist|does not exist|isn['’]t in|not in the system|no such|yet)\b/i
export function withoutUnknownTokens(text: string, known: (id: string) => boolean, groups: Set<string>) {
  const unknown = (sentence: string) => !offersNew.test(sentence) && [...sentence.matchAll(/`([a-z][\w-]*(?:\.[\w-]+)+)`/gi)]
    .some(match => groups.has(match[1].split('.')[0]) && !known(match[1]))
  return text.split(/\n/).map(line => (line.match(/.+?(?:[.!?]+["”’)]*(?=\s|$)|$)\s*/g) ?? [line]).filter(sentence => !unknown(sentence)).join('').trimEnd())
    .join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
