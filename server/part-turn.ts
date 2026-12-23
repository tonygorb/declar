// The component cleanup in a conversation (D146): the agent only says which places are the same thing and what they are called.
// Declar writes the code, checks it in a copy of the app and says how that went, in its own words, so nothing is claimed that
// wasn't checked. One group is one change, and the next one starts only when the person asks.
import { isDeepStrictEqual } from 'node:util'
import type { ChatMessage, Repo } from '../shared/workspace.ts'
import type { PartAsk, PartOrigin } from '../shared/part-change.ts'
import type { Proposal } from '../shared/system.ts'
import { destructive, keepParts, keptParts, makePart, readParts } from './parts.ts'
import { proveInApp, Unproven } from './screen-proof.ts'
import { draftProposal, dropProposal, proposalsOf, setPartGate, updateProposal } from './store.ts'

type Next = NonNullable<ChatMessage['next']>
const count = (n: number, one: string) => n + ' ' + one + (n === 1 ? '' : one.endsWith('y') ? '' : 's')
const partOf = (item?: Proposal) => item?.origin?.kind === 'part' ? item.origin : undefined
const waiting = (repo: Repo) => proposalsOf(repo).filter(item => item.status === 'pending' && partOf(item))
const nextPart: Next[number] = { icon: 'arrow-right', label: 'Next part', action: 'ask:Next part.' }

/** The groups the agent may choose from: not the ones a change already waits on, nor the ones the person or a check turned down */
export function openParts(repo: Repo) {
  const read = readParts(repo), taken = new Set(waiting(repo).flatMap(item => partOf(item)!.ask.looks.map(l => l.id)))
  return { ...read, groups: read.groups.filter(g => !taken.has(g.id)) }
}
export function partsForAgent(repo: Repo) {
  const read = openParts(repo)
  if (read.unsupported) return { groups: [], say: read.unsupported + '. Nothing was changed.' }
  if (!read.groups.length) return { groups: [], say: keptParts(repo).separate.length || keptParts(repo).left.length ? 'There is nothing more I can safely make a component here.' : 'I looked for parts written out more than once and found none.' }
  const shown = read.groups.slice(0, 25)
  return {
    groups: shown.map(g => ({ id: g.id, tag: g.tag, classes: g.className, places: g.places.length, files: g.files, ...(g.alike.length ? { alike: g.alike.filter(id => shown.some(o => o.id === id)) } : {}),
      where: g.places.slice(0, 30).map(p => ({ n: p.n, file: p.file, line: p.line, says: p.says.slice(0, 80), does: p.does.slice(0, 80) })) })),
    more: read.groups.length - shown.length, names: read.names.slice(0, 300)
  }
}

export type PartInput = PartAsk & { sure: boolean; kinds?: { what: string; does: string; places: number[] }[] }
/** The agent's grouping, as a change that waits: for the answer when it isn't sure, then for the check */
export function draftPart(repo: Repo, input: PartInput, author: string): Proposal {
  const { sure, kinds, ...ask } = input
  const open = new Set(openParts(repo).groups.map(g => g.id))
  if (ask.looks.some(l => !open.has(l.id))) throw new Error('A group is gone, waits for review already, or was left as it is. Call read_repeated_parts again.')
  const made = makePart(repo, ask)
  // Purpose decides, never the look: an action that can't be taken back is never one thing with others, whatever the agent thinks
  const acts = made.places.filter(p => p.does || /^(button|a)$|Button|Link/.test(made.plan.tag)), gone = acts.filter(destructive)
  if (gone.length && gone.length < made.places.length) throw new Error('Some of these delete or end something (' + gone.slice(0, 3).map(p => p.file + ':' + p.line).join(', ') + ') and the others don’t, so they stay separate. Give the places of one kind only, or choose another group.')
  if (!sure) {
    if (!kinds || kinds.length < 2) throw new Error('When you aren’t sure, give kinds: each thing these may be, what it does, and its places.')
    const all = kinds.flatMap(k => k.places)
    if (ask.looks.length > 1 || all.length !== made.places.length || new Set(all).size !== all.length) throw new Error('kinds must name every place of the group once, by its number, and the question is about one group.')
  }
  const files = new Set(made.places.map(p => p.file)).size, n = made.places.length
  const looks = made.plan.variants.map(v => v.name).filter(Boolean)
  const origin: PartOrigin = { kind: 'part', title: ask.title, name: ask.name, file: made.file, ask, places: made.places.map(({ file, line, look, says, does }) => ({ file, line, look, says, does })),
    ...(sure ? {} : { question: { kinds: kinds!.map(k => ({ what: k.what, does: k.does, places: k.places.length })) } }) }
  return draftProposal(repo, { title: ask.title, rationale: 'All ' + n + ' become one component called ' + ask.name + (looks.length ? ', with ' + looks.length + ' looks: ' + looks.join(', ') : '') + '. Each keeps its own text, clicks and links. They are written out in ' + count(files, 'file') + ' now.', changes: made.changes }, author, undefined, origin)
}

/** Before the first run: the person knows Declar opens their app, and where (D031) */
const tell = 'To check this, I’ll build and open your app in a temporary copy. Your own files don’t change.'
const check = (id: string, label: string): Next => [{ icon: 'play', label, action: 'part-check:' + id }]
const about = (o: PartOrigin) => 'your ' + o.title.charAt(0).toLowerCase() + o.title.slice(1) + ': ' + count(o.places.length, 'copy').replace(/copy$/, 'copies') + ' in ' + count(new Set(o.places.map(p => p.file)).size, 'file') + '.'
type Said = { text: string; next?: Next }

/** After the agent's turn: Declar's own words for the change it drafted, and the check when nothing is left to ask */
export async function followPart(repo: Repo, id: string, signal: AbortSignal, step: (text: string) => void, first = true): Promise<Said> {
  const origin = partOf(proposalsOf(repo).find(item => item.id === id && item.status === 'pending'))
  if (!origin) return { text: 'This change is gone. Ask for the next part to go on.', next: [nextPart] }
  const groups = openParts(repo).groups.length + 1
  const intro = !first ? '' : (groups > 1 ? count(groups, 'group') + ' of parts are written out more than once in your code. We’ll take them one at a time.\n\nFirst, ' : 'One group is written out more than once in your code: ') + about(origin) + ' '
  if (origin.question) {
    const kinds = origin.question.kinds
    return { text: intro + kinds.map(k => count(k.places, 'place') + ': ' + k.what + ', ' + k.does.charAt(0).toLowerCase() + k.does.slice(1).replace(/\.$/, '')).join('. ') + '.\n\nAre these the same thing?',
      next: [{ icon: 'copy', label: 'Keep separate', action: 'part-separate:' + id }, { icon: 'check', label: 'Same thing', action: 'part-same:' + id }] }
  }
  if (origin.proof) return { text: 'It’s checked and waits for your review.', next: [{ icon: 'eye', label: 'Review change', action: 'review:' + id }] }
  if (!keptParts(repo).told) return { text: intro + '\n\n' + tell, next: check(id, 'Check it in a copy') }
  try {
    const { made, proof } = await proveInApp(repo, origin.ask, signal, step)
    updateProposal(repo, id, item => {
      const o = partOf(item)
      if (!o || o.question) throw new Error('This change was answered meanwhile.')
      return { ...item, changes: made.changes, origin: { ...o, proof } }
    })
    return { text: intro.trim() + (intro ? '\n\n' : '') + 'Drafted it: one component, in a change for you to review. ' + (proof.seen.length < proof.places ? (proof.seen.length ? count(proof.places - proof.seen.length, 'place') + ' of the ' + proof.places : 'The ' + proof.places + ' places') + ' didn’t show on a page I could open, so I haven’t compared how ' + (proof.places - proof.seen.length === 1 ? 'it looks' : 'they look') + '; the change names them. '.replace('them', proof.places - proof.seen.length === 1 ? 'it' : 'them') : '') + 'Nothing changes until you apply it.', next: [{ icon: 'eye', label: 'Review change', action: 'review:' + id }] }
  } catch (error) {
    if (signal.aborted) return { text: 'Stopped before the check was done. Nothing was changed.', next: check(id, 'Check it again') }
    dropProposal(repo, id)
    const why = (error as Error).message, app = /couldn’t run your app/.test(why)
    // When the app doesn't open, no part of it can be checked; any other reason is about this part, which isn't offered again
    if (!app && error instanceof Unproven) keepParts(repo, kept => ({ ...kept, left: [...new Set([...kept.left, ...origin.ask.looks.map(l => l.id)])] }))
    const reason = error instanceof Unproven ? why : 'the check didn’t finish: ' + why.replace(/\.$/, '')
    return { text: intro.trim() + (intro ? '\n\n' : '') + 'I left these as they are, because ' + reason + '. Nothing was changed.' + (app ? ' The copy has none of your keys or sign-ins, and some apps don’t open without them.' : ''), ...(app || !openParts(repo).groups.length ? {} : { next: [nextPart] }) }
  }
}
/** The person's answer, or their OK to open the app */
export async function answerPart(repo: Repo, id: string, answer: 'same' | 'separate' | 'check', signal: AbortSignal, step: (text: string) => void): Promise<Said> {
  const origin = partOf(proposalsOf(repo).find(item => item.id === id && item.status === 'pending'))
  if (!origin) throw new Error('This change was already reviewed or removed.')
  if (answer === 'separate') return separate(repo, id, origin)
  if (answer === 'same' && origin.question) {
    // Drafted under other rules, or changed since: what it does is looked at again
    if (origin.places.some(destructive) && !origin.places.every(destructive)) return { ...separate(repo, id, origin), text: 'I kept them separate: some of these delete or end something, and the others don’t. Nothing changed.' }
    updateProposal(repo, id, item => { const { question: _, ...o } = partOf(item)!; return { ...item, origin: o } })
  }
  // Pressing Check it is the OK; answering the question isn't
  if (answer === 'check') keepParts(repo, kept => ({ ...kept, told: true }))
  return followPart(repo, id, signal, step, false)
}
function separate(repo: Repo, id: string, origin: PartOrigin): Said {
  keepParts(repo, kept => ({ ...kept, separate: [...new Set([...kept.separate, ...origin.ask.looks.map(l => l.id)])] }))
  dropProposal(repo, id)
  return { text: 'Kept separate. Nothing changed, and I won’t ask about these again.', ...(openParts(repo).groups.length ? { next: [nextPart] } : {}) }
}

/** After Apply or Reject, in the conversation: what happened, and the way to the next one */
export function decidedPart(repo: Repo, item: Proposal, decision: 'apply' | 'reject'): Said {
  const origin = partOf(item)!
  if (decision === 'reject') keepParts(repo, kept => ({ ...kept, separate: [...new Set([...kept.separate, ...origin.ask.looks.map(l => l.id)])] }))
  const read = openParts(repo), more = read.groups.length
  const last = more ? '' : ' That was the last one.' + (read.few ? ' ' + count(read.few, 'other') + (read.few === 1 ? ' is' : ' are') + ' written out only twice, so I left ' + (read.few === 1 ? 'it' : 'them') + '.' : '')
  return { text: (decision === 'reject' ? 'Rejected. Nothing changed.' : 'Applied in ' + count(origin.places.length, 'place') + ', in your app’s own files. Publishing opens a pull request.') + last, ...(more ? { next: [nextPart] } : {}) }
}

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
