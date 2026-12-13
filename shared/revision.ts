// Guards on a references draft's revision (usability b1-redo-return-96dfbe0): Declar checks the agent's revision itself and
// sends it back with the reason before anyone sees it, so a scoped redo can't collapse the system or touch what wasn't asked.
import { color as dtcgColor, isAlias } from './tokens.ts'
import type { Change, Token } from './system.ts'

/** What the person asked for, read from their words: a scope (the Redo colors and Redo type next steps, or a message that
 *  names colors or type only) and whether they asked to merge tokens */
export type RevisionAsk = { scope?: 'color' | 'typography'; merge: boolean }
export function revisionAsk(text: string): RevisionAsk {
  const words = text.toLowerCase()
  const colors = /\b(colou?rs?|palette)\b/.test(words), type = /\b(type|typography|fonts?|type ?scale)\b/.test(words)
  return { ...(colors && !type ? { scope: 'color' as const } : type && !colors ? { scope: 'typography' as const } : {}), merge: /\b(merge|combine|collapse|fewer|same as|consolidate)\b/.test(words) }
}

const kindOf = (token: Token) => token.type === 'color' ? 'color' : token.type === 'typography' || token.type === 'fontFamily' || token.type === 'fontWeight' ? 'typography' : 'other'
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
  // 1. A scoped redo changes only that scope: everything else comes back exactly as it was
  if (ask.scope) {
    const outside = [...new Set([...was.keys(), ...now.keys()])].filter(key => {
      const token = now.get(key) ?? was.get(key)!
      return kindOf(token) !== ask.scope && JSON.stringify(was.get(key) ?? null) !== JSON.stringify(now.get(key) ?? null)
    })
    if (outside.length) issues.push('The person asked to redo ' + (ask.scope === 'color' ? 'the colors' : 'the type') + ' only, but this revision also changes ' + outside.slice(0, 6).join(', ') + (outside.length > 6 ? ' and ' + (outside.length - 6) + ' more' : '') + '. Keep every other token exactly as it was.')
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
