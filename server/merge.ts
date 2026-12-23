// Move a system into an app that already has tokens (D077, design answers 13 Dec 13:20 and 14:12): one pending change in the
// app's project, "Move my-system into declar", with a row per matched pair (Keep declar's, the default, or Use my-system's),
// the tokens added under their own names, and the app's other tokens left as they are. Apply, then Publish opens the draft PR;
// the system's own folder leaves Projects when that PR merges (server/home.ts). An app with tokens only in its CSS runs Import
// from code first, inside the same change. Use renames the app's token: Declar edits every CSS variable use itself; a pair
// whose name the code writes another way needs the agent, and never ships without every edit.
import { classEnd, cssName, modesOf } from '../shared/system.ts'
import { mergeLineEdits, syncAddedLines, withoutEdit, writeBack } from '../shared/css-writeback.ts'
import { addTokens } from '../shared/css-add.ts'
import { keepsName, lookOf, renameEdits, pairUp, unpair, mergeChanges, type Pick, type PickedPair } from '../shared/merge.ts'
import type { Change, Proposal, System } from '../shared/system.ts'
import type { Repo, Thread } from '../shared/workspace.ts'
import { codeSystem, sources, written } from './adopt.ts'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { librarySystem } from './library.ts'
import { stylesheetOf } from './standard.ts'
import { connections, compose } from './composer.ts'
import { addToDraft, draftProposal, updateProposal, threads, getRepo, getSettings, proposalsOf, readSystem, resolver, reviseProposal, saveThread } from './store.ts'

type MoveOrigin = Extract<NonNullable<Proposal['origin']>, { kind: 'move-in' }>
export type MoveSource = { path: string } | { library: string }

/** The app's tokens as the move sees them: its system file, or what Import from code reads from its CSS. */
export function appTokens(app: Repo): { system: System; imported?: { file: string; changes: Change[] } } | undefined {
  const own = readSystem(app)
  if (own.initialized && Object.keys(own.system.tokens).length) return { system: own.system }
  const code = codeSystem(app)
  return code ? { system: code.system, imported: { file: code.file, changes: code.changes as Change[] } } : undefined
}

const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)

/** The change's contents for the current choices: the import (if any), the move's system changes, and each rename's edits. */
function draftOf(app: Repo, incoming: System, origin: MoveOrigin, appName: string) {
  const base = appTokens(app)!
  const files = written(app)
  const system = mergeChanges(base.system, incoming, origin.pairs, origin.added)
  const using = origin.pairs.filter(pair => pair.pick === 'use')
  const code = [...using.flatMap(pair => renameEdits(files, pair.app, pair.incoming).changes),
    ...using.flatMap(pair => (pair.agentEdits ?? []).map(file => ({ kind: 'code' as const, id: file.path, value: { edits: file.edits } })))]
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
      if (!same) list.push({ ...edit })
    }
    edits.set(change.id, list.sort((a, b) => a.line - b.line))
  }
  // Every rename a line holds, all at once and by its own name: one after the other, only the line's first variable was looked at, and
  // the second kept a name nothing sets any more (22 Dec: a page lost its background)
  const names = new Map(using.map(pair => [cssName(pair.app), cssName(pair.incoming)]))
  // Each of the agent's edits holds its own pair's rename only (proposeRenameEdits), so two on one line are merged: the later one alone
  // dropped the earlier's class
  const byAgent = new Map<string, { line: number; before: string; after: string }>()
  for (const pair of using) for (const file of pair.agentEdits ?? []) for (const edit of file.edits) { const at = file.path + ':' + edit.line, was = byAgent.get(at); byAgent.set(at, was ? mergeLineEdits(was, edit) : edit) }
  for (const [id, list] of edits) for (const edit of list) edit.after = (byAgent.get(id + ':' + edit.line)?.after ?? edit.before).replace(/--[\w-]+/g, name => names.get(name) ?? name)
  const drafted = [...byKey.values(), ...[...edits].map(([id, list]) => ({ kind: 'code' as const, id, value: { edits: list } }))] as Change[]
  // Use the incoming one's brings its value with its name (D077), into the stylesheet too: the renamed line kept the app's old value,
  // so the record said Primer's green and the app stayed black (test round 9, Kai and Ines)
  const modes = (drafted.find(change => change.kind === 'modes')?.value as string[] | undefined) ?? modesOf(base.system)
  const changes = syncAddedLines(files, drafted, modes, new Set(using.map(pair => pair.incoming)), resolver(base.system, drafted))
  // The same name on both sides renames nothing, so its lines are written here
  const same = using.filter(pair => cssName(pair.app) === cssName(pair.incoming))
  if (same.length) {
    const tokens = same.flatMap(pair => drafted.filter(change => change.kind === 'token' && change.id === pair.incoming))
    const { code: lines } = writeBack(files.filter(file => /\.css$/.test(file.path)), tokens, tokens.map(change => base.system.tokens[change.id] ?? base.system.tokens[same.find(pair => pair.incoming === change.id)!.app] ?? null), modes, resolver(base.system, drafted))
    for (const change of lines) {
      if (change.kind !== 'code' || !change.value) continue
      const at = changes.findIndex(item => item.kind === 'code' && item.id === change.id), own = at >= 0 ? changes[at] : undefined
      const has = own?.kind === 'code' && own.value ? own.value.edits : []
      const next: Change = { kind: 'code', id: change.id, value: { edits: [...has, ...change.value.edits.filter(edit => !has.some(item => item.line === edit.line))].sort((a, b) => a.line - b.line) } }
      if (at >= 0) changes[at] = next; else changes.push(next)
    }
  }
  // The person's own system comes in whole: what the app didn't have gets its lines in the stylesheet too, Dark included. Only in the
  // system file, 48 of 50 new tokens were names the app and its agent couldn't use (23 Dec). A Library system can hold hundreds, so it stays there
  if ('path' in origin.source && origin.added.length) {
    const code = sources(app), sheet = stylesheetOf(app, code), at = changes.findIndex(item => item.kind === 'code' && item.id === sheet?.path), has = changes[at]
    const tokens = { ...base.system.tokens }
    for (const change of drafted) if (change.kind === 'token') { if (change.value) tokens[change.id] = change.value; else delete tokens[change.id] }
    const next = sheet && addTokens(sheet, has?.kind === 'code' && has.value ? has.value.edits : [], { ...base.system, modes, tokens }, origin.added, code)
    if (sheet && next?.length) { const change: Change = { kind: 'code', id: sheet.path, value: { edits: next } }; if (at >= 0) changes[at] = change; else changes.push(change) }
  }
  const kept = origin.pairs.filter(pair => pair.pick === 'keep').length
  return {
    title: ('library' in origin.source ? 'Duplicate ' : 'Move ') + origin.from + ' into ' + appName,
    rationale: [base.imported ? 'Imported ' + base.imported.file + ' first.' : '', plural(origin.pairs.length, 'matched pair') + ': ' + kept + ' keep ' + appName + '’s, ' + (origin.pairs.length - kept) + ' use ' + origin.from + '’s.',
      plural(origin.added.length, 'token') + ' added. Nothing is deleted.'].filter(Boolean).join(' '),
    changes
  }
}
/** Drafts the move-in change in the app's project. Every pair starts on Keep the app's (D077). */
export function draftMoveIn(app: Repo, incoming: System, from: string, source: MoveSource) {
  const base = appTokens(app)
  if (!base) throw new Error(app.name + ' has no tokens yet, so there is nothing to pair: move in as it is.')
  const pairing = pairUp(base.system, incoming)
  const files = written(app)
  const origin: MoveOrigin = {
    kind: 'move-in', from, source,
    pairs: pairing.pairs.map(pair => ({ ...pair, pick: 'keep' as const, elsewhere: classEnd(base.system.tokens[pair.app]) ? [] : renameEdits(files, pair.app, pair.incoming).elsewhere, look: { app: lookOf(base.system, pair.app), incoming: lookOf(incoming, pair.incoming) } })),
    added: pairing.added, left: pairing.left, ...(base.imported ? { imported: base.imported.file } : {}), roles: 'skipped'
  }
  const draft = draftOf(app, incoming, origin, app.name)
  if (!draft.changes.length) throw new Error(app.name + ' already has every token in ' + from + '.')
  // Declar says it in the app's conversation, as the frame draws it, with the change attached
  const thread: Thread = { id: randomUUID(), title: draft.title, provider: getSettings().profile.provider, created: new Date().toISOString(), messages: [], kind: 'move-in' }
  const proposal = draftProposal(app, draft, 'Declar', undefined, { ...origin, thread: thread.id })
  const count = Object.keys(base.system.tokens).length
  thread.messages = [{ role: 'assistant', proposals: [proposal.id], text: app.name + ' already has ' + plural(count, 'token') + '. '
    // As the frame's reply words it (sc-move-in-change, rev 1046)
    + (origin.pairs.length ? origin.pairs.length + (origin.pairs.length === 1 ? ' does' : ' do') + ' the same job as ' + from + '’s; each keeps ' + app.name + '’s name and value until you pick. ' : '')
    + (origin.added.length ? origin.added.length + ' of ' + from + '’s ' + (origin.added.length === 1 ? 'is' : 'are') + ' new to ' + app.name + ' and ' + (origin.added.length === 1 ? 'gets' : 'get') + ' added.' : 'Nothing of ' + from + '’s is new to ' + app.name + '.') }]
  saveThread(app, thread)
  return proposal
}

/** The draft for other picks, with what a conversation added to this one still in it (D131). Built from the pairs alone, a green asked
 *  for in chat left the draft at "Set all to" without a word (test round 9, Vic). A name the picks take away takes its edit with it. */
function redraft(app: Repo, incoming: System, proposal: Proposal, next: MoveOrigin) {
  const was = draftOf(app, incoming, proposal.origin as MoveOrigin, app.name), draft = draftOf(app, incoming, next, app.name)
  const key = (change: Change) => change.kind + ':' + change.id, had = new Map(was.changes.map(change => [key(change), change]))
  const gone = new Set(draft.changes.flatMap(change => change.kind === 'token' && change.value === null ? [change.id] : []))
  const own = proposal.changes.flatMap((change): Change[] => {
    const from = had.get(key(change))
    if (from && isDeepStrictEqual(from.value, change.value)) return []
    if (change.kind === 'token' && change.value && gone.has(change.id)) return []
    if (change.kind !== 'code' || !change.value || from?.kind !== 'code' || !from.value) return [change]
    const lines = new Map(from.value.edits.map(edit => [edit.line, edit]))
    const edits = change.value.edits.filter(edit => lines.get(edit.line)?.after !== edit.after).map(edit => { const base = lines.get(edit.line); return base ? withoutEdit(edit, base) : edit })
    return edits.length ? [{ ...change, value: { ...change.value, edits } }] : []
  })
  if (!own.length) return draft
  const blank = (changes: Change[]) => changes.map(() => undefined) as unknown as Proposal['before']
  const { changes } = addToDraft({ ...proposal, changes: draft.changes, before: blank(draft.changes) }, { ...proposal, changes: own, before: blank(own) }, true)
  const { system } = readSystem(app), modes = (changes.find(change => change.kind === 'modes')?.value as string[] | undefined) ?? modesOf(system)
  return { ...draft, title: proposal.title, rationale: proposal.rationale, changes: syncAddedLines(written(app), changes, modes, new Set(own.flatMap(change => change.kind === 'token' && change.value ? [change.id] : [])), resolver(system, changes)) }
}

/** A choice on the change page: one pair's (Keep or Use, or Not a pair) or every pair's (Set all to). Use on a pair whose name the
 *  code writes another way is refused: that rename needs the agent's edits, and a rename never ships without every edit. */
export function pickMoveIn(app: Repo, incoming: System, proposalId: string, choice: { pair?: string; pick: Pick | 'unpair' }) {
  const proposal = proposalsOf(app).find(item => item.id === proposalId)
  if (!proposal || proposal.status !== 'pending' || proposal.origin?.kind !== 'move-in') throw new Error('This change has already been reviewed.')
  let origin = proposal.origin
  const tokens = appTokens(app)?.system.tokens ?? {}
  // The same name on both sides renames nothing: Use only takes the other value
  const held = (pair: MoveOrigin['pairs'][number]) => pair.app !== pair.incoming && classEnd(tokens[pair.app])
  const can = (pair: MoveOrigin['pairs'][number]) => !held(pair) && (!pair.elsewhere.length || !!pair.agentEdits)
  if (choice.pick === 'unpair') {
    const unpaired = unpair({ pairs: origin.pairs, added: origin.added, left: origin.left }, choice.pair ?? '')
    origin = { ...origin, pairs: origin.pairs.filter(pair => unpaired.pairs.some(item => item.app === pair.app)), added: unpaired.added, left: unpaired.left }
  } else {
    if (choice.pair) {
      const pair = origin.pairs.find(item => item.app === choice.pair)
      if (!pair) throw new Error('That pair is gone.')
      if (choice.pick === 'use' && held(pair)) throw new Error(keepsName(pair.app, tokens[pair.app]))
      if (choice.pick === 'use' && !can(pair)) throw new Error('Renaming needs an agent to edit the code')
    }
    const pick = choice.pick
    origin = { ...origin, pairs: origin.pairs.map(pair => (!choice.pair || pair.app === choice.pair) && (pick === 'keep' || can(pair)) ? { ...pair, pick } : pair) }
  }
  return reviseProposal(app, proposalId, redraft(app, incoming, proposal, origin), origin)
}

/** The system a move-in change brings in: the system's own folder, or the Library system duplicated */
export function incomingOf(source: MoveSource): System {
  if ('library' in source) return librarySystem(source.library).system
  return readSystem(getRepo(source.path)).system
}

// ---------- Declar's agent on a move-in change (design answers, 13 Dec 14:12)
const pendingMove = (app: Repo) => {
  const proposal = proposalsOf(app).find(item => item.status === 'pending' && item.origin?.kind === 'move-in')
  if (!proposal) throw new Error('No move-in change is waiting in this project.')
  return { proposal, origin: proposal.origin as MoveOrigin }
}

/** Pass 3: the role pairs the agent is sure of, each with its reason. Only tokens still unpaired on both sides can pair. */
export function addRolePairs(app: Repo, pairs: { app: string; incoming: string; reason: string }[]) {
  const { proposal, origin } = pendingMove(app)
  const base = appTokens(app)!, incoming = incomingOf(origin.source), files = written(app)
  const added: MoveOrigin['pairs'] = []
  for (const pair of pairs) {
    if (!origin.left.includes(pair.app) || !origin.added.includes(pair.incoming) || added.some(item => item.app === pair.app || item.incoming === pair.incoming)) continue
    if (base.system.tokens[pair.app]?.type !== incoming.tokens[pair.incoming]?.type) continue
    added.push({ app: pair.app, incoming: pair.incoming, by: 'role', reason: pair.reason.trim().slice(0, 120), pick: 'keep', elsewhere: classEnd(base.system.tokens[pair.app]) ? [] : renameEdits(files, pair.app, pair.incoming).elsewhere,
      look: { app: lookOf(base.system, pair.app), incoming: lookOf(incoming, pair.incoming) } })
  }
  const next: MoveOrigin = { ...origin, roles: 'done', pairs: [...origin.pairs, ...added],
    left: origin.left.filter(id => !added.some(pair => pair.app === id)), added: origin.added.filter(id => !added.some(pair => pair.incoming === id)) }
  reviseProposal(app, proposal.id, redraft(app, incoming, proposal, next), next)
  return { paired: added.map(pair => ({ app: pair.app, incoming: pair.incoming, reason: pair.reason })), skipped: pairs.length - added.length }
}

/** The uses of a pair's old name that only the agent can rename: each line, in each file the CSS rename doesn't cover. */
export function renameUses(app: Repo, pairId: string) {
  const { origin } = pendingMove(app)
  const pair = origin.pairs.find(item => item.app === pairId)
  if (!pair) throw new Error('No pair ' + pairId + ' in the move-in change.')
  const files = written(app).filter(file => pair.elsewhere.includes(file.path))
  const dotted = pair.app, dashed = cssName(pair.app).slice(2)
  return {
    from: pair.app, to: pair.incoming, cssVariable: { from: cssName(pair.app), to: cssName(pair.incoming) },
    files: files.map(file => ({ path: file.path, lines: file.text.split(/\r?\n/).flatMap((text, i) => text.includes(dotted) || text.includes(dashed) ? [{ line: i + 1, text }] : []) }))
  }
}

/** The agent's edits for those uses. Refused unless every edit's line reads as it does now and, with the edits made, the old
 *  name is gone from every one of those files: a rename never ships without every edit, so a partial one keeps the row on Keep. */
export function proposeRenameEdits(app: Repo, pairId: string, edits: { path: string; line: number; before: string; after: string }[]) {
  const { proposal, origin } = pendingMove(app)
  const pair = origin.pairs.find(item => item.app === pairId)
  if (!pair) throw new Error('No pair ' + pairId + ' in the move-in change.')
  const files = written(app)
  const byFile = new Map<string, { line: number; before: string; after: string }[]>()
  // An edit may only swap the old name for the new one: the line, with every form of either name masked, must read the same
  // before and after. So an agent's edit can't carry anything else into the change (security review, 13 Dec).
  const forms = [pair.app, cssName(pair.app).slice(2), pair.incoming, cssName(pair.incoming).slice(2)].sort((a, b) => b.length - a.length)
  const mask = (text: string) => forms.reduce((out, form) => out.replaceAll(form, '\u0000'), text)
  for (const edit of edits) {
    if (!pair.elsewhere.includes(edit.path)) throw new Error(edit.path + ' isn’t one of the files that name ' + pair.app + ' another way: ' + pair.elsewhere.join(', ') + '.')
    byFile.set(edit.path, [...(byFile.get(edit.path) ?? []), { line: edit.line, before: edit.before, after: edit.after }])
  }
  const edited = files.filter(file => pair.elsewhere.includes(file.path)).map(file => {
    const lines = file.text.split(/\r?\n/)
    for (const edit of byFile.get(file.path) ?? []) {
      if (lines[edit.line - 1] !== edit.before) throw new Error(file.path + ' line ' + edit.line + ' doesn’t read “' + edit.before + '”. Read the uses again.')
      if (mask(edit.before) !== mask(edit.after)) throw new Error(file.path + ' line ' + edit.line + ' changes more than the name. An edit may only rename ' + pair.app + ' to ' + pair.incoming + '.')
      lines[edit.line - 1] = edit.after
    }
    return { path: file.path, text: lines.join('\n') }
  })
  // Declar renames the CSS variable on every other line; a line the agent edits must carry that rename itself
  const left = renameEdits(edited, pair.app, pair.incoming)
  const varLeft = edits.some(edit => new RegExp(cssName(pair.app).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w-])').test(edit.after))
  if (left.elsewhere.length || varLeft) throw new Error('Not every use is renamed: ' + [...new Set([...left.elsewhere, ...(varLeft ? ['a line you edited'] : [])])].join(', ') + ' still name' + (left.elsewhere.length + Number(varLeft) === 1 ? 's ' : ' ') + pair.app + '. The pair stays on Keep.')
  const next: MoveOrigin = { ...origin, pairs: origin.pairs.map(item => item.app === pairId ? { ...item, agentEdits: [...byFile].map(([path, list]) => ({ path, edits: list.sort((a, b) => a.line - b.line) })), pick: 'use' as const, renaming: undefined } : item) }
  reviseProposal(app, proposal.id, redraft(app, incomingOf(origin.source), proposal, next), next)
  return { renamed: pair.app + ' to ' + pair.incoming, files: [...byFile.keys()] }
}

/** Pass 3, once, when the change is drafted: Declar's agent reads both sides' unpaired tokens and pairs the ones it is sure of
 *  (propose_pairs). With no agent ready the pass is skipped and the page says "Pairs by use need an agent". */
export async function runRolePass(app: Repo, proposalId: string) {
  const { proposal, origin } = pendingMove(app)
  if (proposal.id !== proposalId || !origin.thread || !origin.left.length || !origin.added.length) return
  const provider = getSettings().profile.provider
  const ready = (await connections())[provider as keyof Awaited<ReturnType<typeof connections>>]
  if (!ready || ready.state !== 'ready') return
  const set = (roles: MoveOrigin['roles']) => { try { updateProposal(app, proposalId, item => ({ ...item, origin: { ...(item.origin as MoveOrigin), roles } })) } catch { /* reviewed meanwhile */ } }
  set('running')
  const base = appTokens(app)!, incoming = incomingOf(origin.source)
  const side = (system: System, ids: string[]) => Object.fromEntries(ids.map(id => [id, { type: system.tokens[id].type, value: lookOf(system, id).text, description: system.tokens[id].description || undefined }]))
  const brief = JSON.stringify({ app: app.name, moving: origin.from, appUnpaired: side(base.system, origin.left), movingUnpaired: side(incoming, origin.added) })
  try {
    await compose(app, { thread: origin.thread, provider, text: 'Pair ' + app.name + '’s and ' + origin.from + '’s tokens by use. Call propose_pairs with only the pairs you are sure of.', context: [] }, () => undefined, AbortSignal.timeout(5 * 60_000), brief)
    // The agent answered and paired nothing it was sure of: the pass is done. An agent that failed leaves it skipped.
    const answer = threads(app).find(item => item.id === origin.thread)?.messages.at(-1)
    if (answer?.role === 'assistant' && !answer.error && (proposalsOf(app).find(item => item.id === proposalId)?.origin as MoveOrigin | undefined)?.roles === 'running') set('done')
  } finally {
    const now = proposalsOf(app).find(item => item.id === proposalId)
    if ((now?.origin as MoveOrigin | undefined)?.roles === 'running') set('skipped')
  }
}

/** Use on pairs whose old name the code writes another way: Declar's agent renames those uses, one pair per turn, through
 *  read_rename_uses and propose_rename_edits. A pair it leaves short keeps the app's name, with the reason on its row. */
export async function runRenames(app: Repo, proposalId: string, pairIds: string[]) {
  const mark = (ids: string[], renaming: MoveOrigin['pairs'][number]['renaming']) => updateProposal(app, proposalId, item => ({ ...item,
    origin: { ...(item.origin as MoveOrigin), pairs: (item.origin as MoveOrigin).pairs.map(pair => ids.includes(pair.app) ? { ...pair, renaming } : pair) } }))
  mark(pairIds, 'running')
  const provider = getSettings().profile.provider
  for (const id of pairIds) {
    let said = ''
    try {
      const { origin } = pendingMove(app)
      const pair = origin.pairs.find(item => item.app === id)
      if (!pair || pair.agentEdits || !origin.thread) continue
      const brief = JSON.stringify({ rename: { pair: pair.app, to: pair.incoming, files: pair.elsewhere } })
      await compose(app, { thread: origin.thread, provider, text: 'Rename ' + pair.app + ' to ' + pair.incoming + ' in the code.', context: [] }, event => {
        if (event.type === 'thread') said = event.thread.messages.at(-1)?.role === 'assistant' ? event.thread.messages.at(-1)!.text : said
      }, AbortSignal.timeout(5 * 60_000), brief)
    } catch (error) { said = (error as Error).message }
    const now = proposalsOf(app).find(item => item.id === proposalId)
    const pair = (now?.origin as MoveOrigin | undefined)?.pairs.find(item => item.app === id)
    if (now?.status === 'pending' && pair && !pair.agentEdits) {
      const thread = (now.origin as MoveOrigin).thread
      const last = thread ? threads(app).find(item => item.id === thread)?.messages.at(-1) : undefined
      mark([id], { failed: (last?.role === 'assistant' && last.text) || said || 'The agent didn’t rename every use.' })
    }
  }
}
