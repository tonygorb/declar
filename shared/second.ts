// D126 K2 (sc-d126-k2-second-start): a references draft on a project that has a system already doesn't merge into it on its
// own. Declar drafts a choice, shown side by side: keep yours, replace it with the new one, or merge (add what's new, keep
// everything you have). Apply waits for one.
import { areaOf } from './check.ts'
import { applyChanges, modesOf, type Change, type System, type Token } from './system.ts'

export type SecondPick = 'keep' | 'replace' | 'merge'

/** The new system on its own: the draft's tokens, and the ones of yours they point at (a draft points two roles that share a
 *  weight at one token, yours where you have it); its themes where the draft names none */
export function draftedSystem(system: System, draft: Change[]): System {
  const all = applyChanges(system, draft)
  const keep = new Set<string>(), todo = draft.flatMap(change => change.kind === 'token' && change.value !== null ? [change.id] : [])
  while (todo.length) {
    const id = todo.pop()!
    if (keep.has(id) || !all.tokens[id]) continue
    keep.add(id)
    for (const [, ref] of JSON.stringify(all.tokens[id]).matchAll(/\{([^{}"]+)\}/g)) todo.push(ref)
  }
  return { ...all, tokens: Object.fromEntries(Object.entries(all.tokens).filter(([id]) => keep.has(id))), order: undefined }
}

/** The four rows of a side (sc-d126-k2-second-start): Colors, Themes, Text styles, Radius */
export function sideOf(system: System) {
  const tokens = Object.entries(system.tokens)
  const modes = modesOf(system)
  return {
    colors: tokens.filter(([, token]) => token.type === 'color').length,
    themes: Math.max(1, modes.length),
    // "14 · Light, Dark and 12 more", "2 · Light, Dark"
    themeNames: modes.length > 2 ? modes.slice(0, 2).join(', ') + ' and ' + (modes.length - 2) + ' more' : modes.join(', '),
    textStyles: tokens.filter(([, token]) => token.type === 'typography').length,
    radius: tokens.filter(([key, token]) => areaOf(key, token) === 'Radius and borders').length
  }
}

/** The tokens the draft has that the system doesn't: what Merge adds */
export const newTokens = (system: System, draft: Change[]) =>
  draft.filter((change): change is Extract<Change, { kind: 'token' }> => change.kind === 'token' && change.value !== null && !(change.id in system.tokens))

/** The change Apply makes for the pick. Replace: the new system in place of yours, its themes and only its tokens. Merge: the
 *  tokens yours doesn't have, nothing of yours changed. Keep makes none: the draft is rejected. */
export function resolveSecond(system: System, draft: Change[], pick: Exclude<SecondPick, 'keep'>): Change[] {
  if (pick === 'merge') return newTokens(system, draft)
  const next = draftedSystem(system, draft)
  const modes = modesOf(next), had = modesOf(system)
  return [
    ...(modes.join('\n') !== had.join('\n') ? [{ kind: 'modes' as const, id: 'modes' as const, value: modes.length ? modes : null }] : []),
    ...draft.filter(change => change.kind !== 'token' && change.kind !== 'modes' && change.kind !== 'order'),
    ...Object.entries(next.tokens).filter(([id, value]) => JSON.stringify(value) !== JSON.stringify(system.tokens[id])).map(([id, value]) => ({ kind: 'token' as const, id, value: value as Token })),
    ...Object.keys(system.tokens).filter(id => !(id in next.tokens)).map(id => ({ kind: 'token' as const, id, value: null }))
  ]
}
