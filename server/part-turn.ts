// The component cleanup in a conversation (D146): the agent only says which places are the same thing and what they are called.
// Declar writes the code, checks it in a copy of the app and says how that went, in its own words, so nothing is claimed that
// wasn't checked. One group is one change, and the next one starts only when the person asks.
import { isDeepStrictEqual } from 'node:util'
import type { ChatMessage, Repo } from '../shared/workspace.ts'
import type { PartAsk, PartOrigin } from '../shared/part-change.ts'
import type { Proposal } from '../shared/system.ts'
import { destructive, keepParts, keptParts, makePart, readParts } from './parts.ts'
import { commandsFor, macOnly, notProven, proveInApp, Unproven } from './screen-proof.ts'
import { installFirst, notInstalled } from './capture.ts'
import { importRun } from './adopt.ts'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { draftProposal, dropProposal, gitSync, proposalsOf, setPartGate, updateProposal } from './store.ts'

type Next = NonNullable<ChatMessage['next']>
const count = (n: number, one: string) => n + ' ' + one + (n === 1 ? '' : one.endsWith('y') ? '' : 's')
const partOf = (item?: Proposal) => item?.origin?.kind === 'part' ? item.origin : undefined
const waiting = (repo: Repo) => proposalsOf(repo).filter(item => item.status === 'pending' && partOf(item))
const nextPart: Next[number] = { icon: 'arrow-right', label: 'Next part', action: 'ask:Next part.' }

/** The groups the agent may choose from: not the ones a change already waits on, nor the ones the person or a check turned down, nor
 *  the ones in a kind of app the check isn't proven on, which `off` says */
export function openParts(repo: Repo) {
  const read = readParts(repo), taken = new Set(waiting(repo).flatMap(item => partOf(item)!.ask.looks.map(l => l.id)))
  const kinds = new Map([...new Set(read.groups.map(g => g.root))].map(root => [root, notProven(repo, root)]))
  return { ...read, groups: read.groups.filter(g => !taken.has(g.id) && !kinds.get(g.root)), off: [...kinds.values()].find(Boolean) }
}
/** How many are left: "3 more parts are written out more than once." Once a check has opened the app's pages and some parts showed on
 *  none, the count is smaller, so it says what it counts: "I can still check 3 more parts." */
function leftLine(repo: Repo, n: number, hidden: number) {
  const checked = hidden > 0 && !!keptParts(repo).unseen
  if (!n) return checked ? ' That was the last one I can check.' : ' That was the last one.'
  return checked ? ' I can still check ' + count(n, 'more part') + '.' : ' ' + count(n, 'more part') + (n === 1 ? ' is' : ' are') + ' written out more than once.'
}
/** Repeated parts a check saw on none of the pages it opened: how many aren't offered, and why. Said when the agent drafts none, so
 *  a reply never reads as if the few it could choose from were all of them (a Next.js app we tested on, 24 Dec: 32 of 37 went without a word) */
export function leftOut(repo: Repo) {
  const n = openParts(repo).unseen
  return n ? count(n, 'more part') + (n === 1 ? ' is written out more than once, but I left it as it is, because it didn’t show on a page I could compare.' : ' are written out more than once, but I left them as they are, because none of them showed on a page I could compare.') : undefined
}
/** A kind of app Declar can't check is the whole answer; anything else is about these parts */
const leftAlone = (why: string) => (why.startsWith('I can only clean up') ? '' : 'I left these as they are, because ') + why + '. Nothing was changed.'
/** An app whose copy doesn't build even without a change: no part of it can pass, so it is said at once instead of building it again
 *  for each (TailAdmin on Tailwind 3, 23 Dec: a minute or more each). Any edit to the app, or packages installed again, asks afresh */
const unbuilt = new Map<string, { at: string; say: string }>()
function appNow(repo: Repo) {
  const files = gitSync(repo.path, '-c', 'core.quotePath=false', 'ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter(file => file && !file.startsWith('.declar/'))
  return [...files, 'node_modules', 'node_modules/.package-lock.json', 'node_modules/.modules.yaml', 'node_modules/.yarn-integrity'].map(file => { const s = statSync(join(repo.path, file), { throwIfNoEntry: false }); return file + (s ? ' ' + s.mtimeMs + ' ' + s.size : '') }).join('\n')
}
const wontBuild = (repo: Repo) => { const held = unbuilt.get(repo.path); return held && held.at === appNow(repo) ? held.say : undefined }
export function partsForAgent(repo: Repo, /** A copy of an app can be run on this computer (server/box.ts) */ canCheck = true) {
  const stuck = wontBuild(repo)
  if (stuck) return { groups: [], say: stuck }
  const read = openParts(repo)
  if (read.unsupported) return { groups: [], say: read.unsupported + '. Nothing was changed.' }
  if (!read.groups.length && read.off) return { groups: [], say: leftAlone(read.off) }
  if (!read.groups.length) return { groups: [], say: (keptParts(repo).separate.length || keptParts(repo).left.length || read.hidden ? 'There is nothing more I can safely make a component here.' : 'I looked for parts written out more than once and found none.') }
  // Where no copy can be run at all, that is said before anything is chosen or asked
  if (!canCheck) return { groups: [], say: leftAlone(macOnly) }
  const shown = read.groups.slice(0, 25)
  return {
    groups: shown.map(g => ({ id: g.id, tag: g.tag, classes: g.className, places: g.places.length, files: g.files, pages: g.pages.length, ...(g.alike.length ? { alike: g.alike.filter(id => shown.some(o => o.id === id)) } : {}),
      where: g.places.slice(0, 30).map(p => ({ n: p.n, file: p.file, line: p.line, says: p.says.slice(0, 80), does: p.does.slice(0, 80) })) })),
    more: read.groups.length - shown.length, ...(read.unseen ? { leftOut: leftOut(repo) } : {}), names: read.names.slice(0, 300)
  }
}

export type PartInput = PartAsk & { sure: boolean; kinds?: { what: string; does: string; places: number[]; example?: string }[]; about?: string }
/** The agent's sentence on what the places share, for the question's page, when every number in it is one Declar counted: else the page says its own */
export function aboutLine(about: string | undefined, kinds: { places: number }[]) {
  const line = about?.replace(/\s+/g, ' ').trim(), counted = new Set([kinds.reduce((sum, k) => sum + k.places, 0), ...kinds.map(k => k.places)])
  return line && line.length <= 240 && (line.match(/\d[\d,.]*/g) ?? []).every(m => counted.has(Number(m.replace(/[,.]/g, '')))) ? line : undefined
}
/** The agent's grouping, as a change that waits: for the answer when it isn't sure, then for the check */
export function draftPart(repo: Repo, input: PartInput, author: string): Proposal {
  const { sure, kinds, about, ...ask } = input
  const stuck = wontBuild(repo)
  if (stuck) throw new Error(stuck)
  const read = openParts(repo), open = new Set(read.groups.map(g => g.id))
  if (!open.size && read.off) throw new Error(leftAlone(read.off))
  if (ask.looks.some(l => !open.has(l.id))) throw new Error('A group is gone, waits for review already, or was left as it is. Call read_repeated_parts again.')
  const made = makePart(repo, ask)
  if (!sure) {
    if (!kinds || kinds.length < 2) throw new Error('When you aren’t sure, give kinds: each thing these may be, what it does, and its places.')
    const all = kinds.flatMap(k => k.places)
    if (new Set(kinds.map(k => k.what.trim().toLowerCase())).size !== kinds.length) throw new Error('Two kinds have the same name, so nobody could answer. Name each one by how it differs: what it is for, or where it leads.')
    if (ask.looks.length > 1 || all.length !== made.places.length || new Set(all).size !== all.length) throw new Error('kinds must name every place of the group once, by its number, and the question is about one group.')
  }
  const files = new Set(made.places.map(p => p.file)).size, n = made.places.length
  const looks = made.plan.variants.map(v => v.name).filter(Boolean)
  const asked = kinds?.map(k => { const example = k.example?.replace(/\s+/g, ' ').trim(); return { what: k.what, does: k.does, places: k.places.length, ...(example && example.length <= 60 ? { example } : {}) } }) ?? [], said = aboutLine(about, asked)
  const origin: PartOrigin = { kind: 'part', title: ask.title, name: ask.name, file: made.file, ask, places: made.places.map(({ file, line, look, says, does }) => ({ file, line, look, says, does })),
    ...(sure ? {} : { question: { kinds: asked, ...(said ? { about: said } : {}) } }) }
  return draftProposal(repo, { title: ask.title, rationale: 'All ' + n + ' become one component called ' + ask.name + (looks.length ? ', with ' + looks.length + ' looks: ' + looks.join(', ') : '') + '. Each keeps its own text, clicks and links. They are written out in ' + count(files, 'file') + ' now.', changes: made.changes }, author, undefined, origin)
}

/** The person said Declar may run this app without asking again: here, or on import (D031) */
export const trusted = (repo: Repo) => !!keptParts(repo).told || !!importRun(repo)?.trusted
/** Its own settings are in a file the copy never gets */
const settings = (repo: Repo) => ['.env', '.env.local', '.env.development', '.env.development.local', '.dev.vars'].some(file => existsSync(join(repo.path, file)))
const check = (id: string, label: string): Next => [{ icon: 'check', label, action: 'part-check:' + id }]
const about = (o: PartOrigin) => 'your ' + o.title.charAt(0).toLowerCase() + o.title.slice(1) + ': ' + count(o.places.length, 'copy').replace(/copy$/, 'copies') + ' in ' + count(new Set(o.places.map(p => p.file)).size, 'file') + '.'
export type Said = { text: string; next?: Next }

/** No packages in the app's folder, nor in the repo's when the app is inside it */
function packagesMissing(repo: Repo, ask: PartAsk) {
  try { const { root } = makePart(repo, ask); return notInstalled(repo) && (!root || !existsSync(join(repo.path, root, 'node_modules'))) } catch { return false }
}
/** After the agent's turn: Declar's own words for the change it drafted, and the check when nothing is left to ask */
export async function followPart(repo: Repo, id: string, signal: AbortSignal, step: (text: string, done?: boolean) => void, turn: 'first' | 'next' | 'answer' = 'first', ok = false): Promise<Said> {
  const origin = partOf(proposalsOf(repo).find(item => item.id === id && item.status === 'pending'))
  if (!origin) return { text: 'This change is gone. Ask for the next part to go on.', next: [nextPart] }
  // In a new conversation after a check, the count is of what can still be checked, as after Apply
  const { groups: rest, unseen } = openParts(repo), groups = rest.length + 1, still = unseen ? 'I can still check ' + count(groups, 'more part') : undefined
  const intro = turn === 'answer' ? '' : turn === 'next' ? 'Next, ' + about(origin) : (groups > 1 ? (still ?? count(groups, 'group') + ' of parts are written out more than once in your code') + '. We’ll take them one at a time.\n\nFirst, ' : (still ?? 'One group is written out more than once in your code') + ': ') + about(origin)
  if (origin.question) {
    const kinds = origin.question.kinds
    const named = kinds.map(k => k.what + ' (' + count(k.places, 'place') + ')'), many = ['two', 'three', 'four', 'five'][kinds.length - 2] ?? kinds.length
    return { text: (intro ? intro + ' ' : '') + 'They look the same, but they may be ' + many + ' things: ' + named.slice(0, -1).join(', ') + ' and ' + named.at(-1) + '.\n\nAre these the same thing?',
      next: [{ icon: 'copy', label: 'Keep separate', action: 'part-separate:' + id }, { icon: 'check', label: 'Same thing', action: 'part-same:' + id }] }
  }
  if (origin.proof) return { text: 'It’s checked and waits for your review.', next: [{ icon: 'eye', label: 'Review change', action: 'review:' + id }] }
  // Nothing can be opened yet, so there is nothing to ask either
  if (packagesMissing(repo, origin.ask)) {
    dropProposal(repo, id)
    const said = installFirst(repo, 'I left these as they are', 'Next part.')
    return { ...said, text: intro + (intro ? '\n\n' : '') + said.text }
  }
  const runs = ok || trusted(repo) ? undefined : commandsFor(repo, origin.ask)
  // The conversation asks, with the card that names what runs
  if (runs) { updateProposal(repo, id, item => ({ ...item, origin: { ...partOf(item)!, runs } })); return { text: intro || 'I’ll make them one component.' } }
  // Allowed on import, not here: the first step names what runs
  if (!ok && !keptParts(repo).told) { const what = commandsFor(repo, origin.ask); if (what) step('Runs ' + what + ' in a temporary copy', true) }
  try {
    const { made, proof } = await proveInApp(repo, origin.ask, signal, step)
    updateProposal(repo, id, item => {
      const o = partOf(item)
      if (!o || o.question) throw new Error('This change was answered meanwhile.')
      return { ...item, changes: made.changes, origin: { ...o, proof } }
    })
    const unseen = proof.places - proof.seen.length
    return { text: intro + (intro ? '\n\n' : '') + 'Drafted it: one component, in a change for you to review. ' + (unseen ? unseen + ' of the ' + proof.places + ' places didn’t show on a page I could compare, so I haven’t checked how ' + (unseen === 1 ? 'it looks' : 'they look') + '. ' : '') + 'Nothing changes until you apply it.' }
  } catch (error) {
    if (signal.aborted) return { text: 'Stopped before the check was done. Nothing was changed.', next: check(id, 'Check it again') }
    dropProposal(repo, id)
    const why = (error as Error).message, app = /couldn’t run your app|with or without this change|I can only /.test(why)
    // When the app doesn't open, no part of it can be checked; any other reason is about this part, which isn't offered again
    if (!app && error instanceof Unproven) keepParts(repo, kept => ({ ...kept, left: [...new Set([...kept.left, ...origin.ask.looks.map(l => l.id)])] }))
    keepParts(repo, kept => ({ ...kept, refused: [...(kept.refused ?? []), origin.name + ': ' + why + ' | ' + String((error as { detail?: string }).detail ?? '').slice(-1500)].slice(-10) }))
    if (error instanceof Unproven && /with or without this change/.test(why)) unbuilt.set(repo.path, { at: appNow(repo), say: leftAlone(why) })
    const left = openParts(repo), reason = error instanceof Unproven ? why : 'the check didn’t finish: ' + why.replace(/\.$/, '')
    return { text: intro + (intro ? '\n\n' : '') + leftAlone(reason + (/couldn’t run/.test(why) && settings(repo) ? ' without its own settings, and I don’t use those' : '')) + (!app && left.unseen ? leftLine(repo, left.groups.length, left.hidden) : ''), ...(app || !left.groups.length ? {} : { next: [nextPart] }) }
  }
}
/** The person's answer, or their OK to open the app */
export async function answerPart(repo: Repo, id: string, answer: 'same' | 'separate' | 'check' | 'always' | 'later' | 'review', signal: AbortSignal, step: (text: string, done?: boolean) => void): Promise<Said> {
  const origin = partOf(proposalsOf(repo).find(item => item.id === id && item.status === 'pending'))
  if (!origin) throw new Error('This change was already reviewed or removed.')
  if (answer === 'separate') return separate(repo, id, origin)
  if (answer === 'same' && origin.question) {
    // Drafted under other rules, or changed since: what it does is looked at again
    if (origin.places.some(destructive) && !origin.places.every(destructive)) return { ...separate(repo, id, origin), text: 'I kept them separate: some of these delete, end or reset something, and the others don’t. Nothing changed.' }
    updateProposal(repo, id, item => { const { question: _, ...o } = partOf(item)!; return { ...item, origin: o } })
  }
  if (answer === 'later') { dropProposal(repo, id); return { text: 'Nothing was changed. I can’t clean up a part without checking it first.' } }
  // Run them is the OK; answering the question isn't
  const ok = answer === 'check' || answer === 'always'
  if (answer === 'always') keepParts(repo, kept => ({ ...kept, told: true }))
  if (origin.runs && ok) updateProposal(repo, id, item => { const { runs: _, ...o } = partOf(item)!; return { ...item, origin: o } })
  return followPart(repo, id, signal, step, 'answer', ok)
}
function separate(repo: Repo, id: string, origin: PartOrigin): Said {
  keepParts(repo, kept => ({ ...kept, separate: [...new Set([...kept.separate, ...origin.ask.looks.map(l => l.id)])] }))
  dropProposal(repo, id)
  const read = openParts(repo), more = read.groups.length
  return { text: 'Kept separate. Nothing changed, and I won’t ask about these again.' + leftLine(repo, more, read.hidden), ...(more ? { next: [nextPart] } : {}) }
}

/** After Apply or Reject, in the conversation: what happened, and the way to the next one */
export function decidedPart(repo: Repo, item: Proposal, decision: 'apply' | 'reject'): Said {
  const origin = partOf(item)!
  if (decision === 'reject') keepParts(repo, kept => ({ ...kept, separate: [...new Set([...kept.separate, ...origin.ask.looks.map(l => l.id)])] }))
  const read = openParts(repo), more = read.groups.length
  const last = leftLine(repo, more, read.hidden) + (!more && read.few ? ' ' + count(read.few, 'other') + (read.few === 1 ? ' is' : ' are') + ' written out only twice, so I left ' + (read.few === 1 ? 'it' : 'them') + '.' : '')
  return { text: (decision === 'reject' ? 'Rejected. Nothing changed.' : 'Applied in ' + count(origin.places.length, 'place') + ', in your app’s own files. Publishing opens a pull request.') + last, ...(more ? { next: [nextPart] } : {}) }
}

/** Undo says nothing in the conversation (the change reads Reverted), and what was taken back isn't offered again */
export const undonePart = (repo: Repo, item: Proposal) => keepParts(repo, kept => ({ ...kept, separate: [...new Set([...kept.separate, ...partOf(item)!.ask.looks.map(l => l.id)])] }))

/** At Apply: what is written is what was checked, and the code is still what it was checked on */
function assertProven(repo: Repo, item: Proposal) {
  const origin = partOf(item)!
  if (origin.question) throw new Error('Answer the question first.')
  if (!origin.proof) throw new Error('This hasn’t been checked in your app yet, so it can’t be applied.')
  const stale = 'Your code changed since this was checked. Reject it, then ask for it again.'
  let now: Proposal['changes']
  try { now = makePart(repo, origin.ask).changes } catch { throw new Error(stale) }
  if (!isDeepStrictEqual(now, item.changes)) throw new Error(stale)
}
setPartGate(assertProven)
