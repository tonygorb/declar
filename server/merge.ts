// Move a system into an app that already has tokens (D077, design answers 13 Dec 13:20 and 14:12): one pending change in the
// app's project, "Move my-system into declar", with a row per matched pair (Keep declar's, the default, or Use my-system's),
// the tokens added under their own names, and the app's other tokens left as they are. Apply, then Publish opens the draft PR;
// the system's own folder leaves Projects when that PR merges (server/home.ts). An app with tokens only in its CSS runs Import
// from code first, inside the same change. Use renames the app's token: Declar edits every CSS variable use itself; a pair
// whose name the code writes another way needs the agent, and never ships without every edit.
import { renameEdits, pairUp, unpair, mergeChanges, type Pick, type PickedPair } from '../shared/merge.ts'
import type { Change, Proposal, System } from '../shared/system.ts'
import type { Repo } from '../shared/workspace.ts'
import { codeSystem, sources } from './adopt.ts'
import { draftProposal, proposalsOf, readSystem, reviseProposal } from './store.ts'

type MoveOrigin = Extract<NonNullable<Proposal['origin']>, { kind: 'move-in' }>
export type MoveSource = { path: string } | { library: string }

/** The app's tokens as the move sees them: its system file, or what Import from code reads from its CSS. */
export function appTokens(app: Repo): { system: System; imported?: { file: string; changes: Change[] } } | undefined {
  const own = readSystem(app)
  if (own.initialized && Object.keys(own.system.tokens).length) return { system: own.system }
  const code = codeSystem(app)
  return code ? { system: code.system, imported: { file: code.file, changes: code.changes as Change[] } } : undefined
}

const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many)

/** The change's contents for the current choices: the import (if any), the move's system changes, and each rename's edits. */
function draftOf(app: Repo, incoming: System, origin: MoveOrigin, appName: string) {
  const base = appTokens(app)!
  const files = sources(app)
  const system = mergeChanges(base.system, incoming, origin.pairs, origin.added)
  const code = origin.pairs.filter(pair => pair.pick === 'use').flatMap(pair => renameEdits(files, pair.app, pair.incoming).changes)
  // Imported tokens first; the move's changes replace an imported token's entry rather than repeat it
  const byKey = new Map<string, Change>()
  for (const change of [...(base.imported?.changes ?? []), ...system as Change[]]) {
    const key = change.kind + ':' + change.id
    if (change.kind === 'token' && change.value === null && base.imported?.changes.some(item => item.kind === 'token' && item.id === change.id)) { byKey.delete(key); continue }
    byKey.set(key, change)
  }
  // Edits to one file from two renames merge into one change, line by line
  const edits = new Map<string, { line: number; before: string; after: string }[]>()
  for (const change of code) {
    const list = edits.get(change.id) ?? []
    for (const edit of change.value.edits) {
      const same = list.find(item => item.line === edit.line)
      if (same) same.after = renameAll(same.after, edit.before, edit.after)
      else list.push({ ...edit })
    }
    edits.set(change.id, list.sort((a, b) => a.line - b.line))
  }
  const changes = [...byKey.values(), ...[...edits].map(([id, list]) => ({ kind: 'code' as const, id, value: { edits: list } }))]
  const kept = origin.pairs.filter(pair => pair.pick === 'keep').length
  return {
    title: 'Move ' + origin.from + ' into ' + appName,
    rationale: [base.imported ? 'Imported ' + base.imported.file + ' first.' : '', plural(origin.pairs.length, 'matched pair') + ': ' + kept + ' keep ' + appName + '’s, ' + (origin.pairs.length - kept) + ' use ' + origin.from + '’s.',
      plural(origin.added.length, 'token') + ' added. Nothing is deleted.'].filter(Boolean).join(' '),
    changes
  }
}
/** A line two renames both touch: the second rename applied to what the first made. */
function renameAll(line: string, before: string, after: string) {
  const [, from] = before.match(/(--[\w-]+)/) ?? [], [, to] = after.match(/(--[\w-]+)/) ?? []
  return from && to ? line.replaceAll(from, to) : line
}

/** Drafts the move-in change in the app's project. Every pair starts on Keep the app's (D077). */
export function draftMoveIn(app: Repo, incoming: System, from: string, source: MoveSource, thread?: string) {
  const base = appTokens(app)
  if (!base) throw new Error(app.name + ' has no tokens yet, so there is nothing to pair: move in as it is.')
  const pairing = pairUp(base.system, incoming)
  const files = sources(app)
  const origin: MoveOrigin = {
    kind: 'move-in', from, source, ...(thread ? { thread } : {}),
    pairs: pairing.pairs.map(pair => ({ ...pair, pick: 'keep' as const, elsewhere: renameEdits(files, pair.app, pair.incoming).elsewhere })),
    added: pairing.added, left: pairing.left, ...(base.imported ? { imported: base.imported.file } : {}), roles: 'skipped'
  }
  const draft = draftOf(app, incoming, origin, app.name)
  if (!draft.changes.length) throw new Error(app.name + ' already has every token in ' + from + '.')
  return draftProposal(app, draft, 'Declar', undefined, origin)
}

/** A choice on the change page: one pair's (Keep or Use, or Not a pair) or every pair's (Set all to). Use on a pair whose name the
 *  code writes another way is refused: that rename needs the agent's edits, and a rename never ships without every edit. */
export function pickMoveIn(app: Repo, incoming: System, proposalId: string, choice: { pair?: string; pick: Pick | 'unpair' }) {
  const proposal = proposalsOf(app).find(item => item.id === proposalId)
  if (!proposal || proposal.status !== 'pending' || proposal.origin?.kind !== 'move-in') throw new Error('This change has already been reviewed.')
  let origin = proposal.origin
  const can = (pair: PickedPair & { elsewhere: string[] }) => !pair.elsewhere.length
  if (choice.pick === 'unpair') {
    const unpaired = unpair({ pairs: origin.pairs, added: origin.added, left: origin.left }, choice.pair ?? '')
    origin = { ...origin, pairs: origin.pairs.filter(pair => unpaired.pairs.some(item => item.app === pair.app)), added: unpaired.added, left: unpaired.left }
  } else {
    if (choice.pair) {
      const pair = origin.pairs.find(item => item.app === choice.pair)
      if (!pair) throw new Error('That pair is gone.')
      if (choice.pick === 'use' && !can(pair)) throw new Error('Renaming needs an agent to edit the code')
    }
    const pick = choice.pick
    origin = { ...origin, pairs: origin.pairs.map(pair => (!choice.pair || pair.app === choice.pair) && (pick === 'keep' || can(pair)) ? { ...pair, pick } : pair) }
  }
  return reviseProposal(app, proposalId, draftOf(app, incoming, origin, app.name), origin)
}
