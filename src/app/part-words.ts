// The words and counts of a component cleanup's change (one part, made one component): its page, its card and its row in Changes
// (parts.tsx) all read them from here.
import type { PartOrigin } from '../../shared/part-change.ts'
import type { Proposal } from '../../shared/system.ts'
import { plural } from './model.ts'
import type { TypedValues } from '../../shared/color-roles.ts'

export const partOf = (proposal?: Pick<Proposal, 'origin'>) => proposal?.origin?.kind === 'part' ? proposal.origin : undefined
/** The person's answer to its question, or their OK to check it in a copy of the app; sent as a message of theirs */
/** A cleanup's typed values wait for the same OK as a component does (value-turn.ts) */
export const valuesOf = (proposal?: Pick<Proposal, 'origin'>): TypedValues | undefined => proposal?.origin?.kind === 'color-roles' ? proposal.origin.values : undefined
export const valuesAsk = (proposal?: Pick<Proposal, 'origin' | 'status'>) => proposal?.status === 'pending' && valuesOf(proposal)?.state === 'ask' && proposal.origin?.kind === 'color-roles' && !proposal.origin.questions.length
/** Checked, then edited: it can't be applied before it is checked again (sc-clean-change-edited) */
export const valuesEdited = (proposal?: Pick<Proposal, 'origin' | 'status'>) => proposal?.status === 'pending' && valuesOf(proposal)?.state === 'edited'
/** Nothing but Reject is left (sc-clean-change-edited-stuck) */
export const valuesStuck = (proposal?: Pick<Proposal, 'origin' | 'status'>) => valuesEdited(proposal) && !!valuesOf(proposal)?.stuck
export type PartAnswer = 'same' | 'separate' | 'check' | /** and don't ask again for this project */ 'always' | 'later' | /** Opens a cleanup whose values need the check first */ 'review'
export const partAnswers: Record<PartAnswer, string> = { same: 'Same thing', separate: 'Keep separate', check: 'Run them', always: 'Run them', later: 'Not now', review: 'Review the cleanup' }
/** A next step that answers a component cleanup's change: part-same:<id>, part-separate:<id>, part-check:<id> */
export const partStep = (action: string) => { const found = /^part-(same|separate|check):(.+)$/.exec(action); return found ? { answer: found[1] as PartAnswer, id: found[2] } : undefined }
export const partQuestion = 'Are these the same thing?'
export const partExplains = 'They look the same, but they don’t do the same thing. If they’re one thing, I’ll make them one component, and each keeps what it does now. If you’re not sure, keep them separate: nothing changes.'
/** The question is still open: the change waits for Same thing or Keep separate */
export const partAsks = (proposal?: Pick<Proposal, 'origin' | 'status'>) => proposal?.status === 'pending' && !!partOf(proposal)?.question

/** Declar asks before it runs the app (D031): the card that names the commands is open */
export const partRuns = (proposal?: Pick<Proposal, 'origin' | 'status'>) => proposal?.status !== 'pending' ? undefined : valuesAsk(proposal) ? valuesOf(proposal)!.asked && valuesOf(proposal)!.runs || undefined : partOf(proposal)?.runs

/** What it says it will run, on the card and on the change's own page */
export const runsLine = (runs: string, values = false) => 'To check that ' + (values ? 'your pages still look the same' : 'nothing breaks') + ', I’ll run ' + runs + ' in a temporary copy. Your own files don’t change, and ' + (runs.includes(' and ') ? 'both stop' : 'it stops') + ' when I’m done.'

/** Nothing left to ask, and not checked in the app yet: it can't be applied until it is */
export const partUnchecked = (proposal?: Pick<Proposal, 'origin' | 'status'>) => proposal?.status === 'pending' && !!partOf(proposal) && !partOf(proposal)!.question && !partOf(proposal)!.proof

const and = (items: (string | number)[]) => items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1] : String(items[0] ?? '')
/** The files its places are in, in the order they come, with each one's lines */
export function partFiles(places: PartOrigin['places']) {
  const files = new Map<string, number[]>()
  for (const place of places) files.set(place.file, [...(files.get(place.file) ?? []), place.line])
  return [...files].map(([file, lines]) => ({ file, lines: lines.sort((a, b) => a - b) }))
}
/** "line 12", "lines 601 and 611" */
export const linesLine = (lines: number[]) => (lines.length === 1 ? 'line ' : 'lines ') + and(lines)
/** "6 places in 3 files" */
export const placesLine = (part: PartOrigin) => plural(part.places.length, 'place') + ' in ' + plural(partFiles(part.places).length, 'file')
/** Its looks by name, when it has more than one */
export const looksOf = (part: PartOrigin) => { const looks = [...new Set(part.places.map(p => p.look))].filter(Boolean); return looks.length > 1 ? looks : [] }

/** "All 10 become one component called ErrorMessage. Each keeps its own text, clicks and links." */
export function partLine(part: PartOrigin, applied: boolean) {
  const looks = looksOf(part)
  return 'All ' + part.places.length + (applied ? ' are now' : ' become') + ' one component called ' + part.name + (looks.length ? ', with ' + looks.length + ' looks: ' + and(looks) : '') + '. Each keeps its own text, clicks and links.'
}
export const undoneLine = (files: number, published: boolean) => (files === 1 ? 'Your file is back as it was.' : 'Your ' + files + ' files are back as they were.') + (published ? '' : ' Nothing was published.')

/** The places that showed on no page Declar opened, so how they look wasn't compared: "components/SignIn.tsx:12" */
export const unseenPlaces = (part: PartOrigin) => part.proof ? part.places.filter((_, i) => !part.proof!.seen.includes(i + 1)).map(p => p.file + ':' + p.line) : []

/** What was checked: a row for each thing that was, then always one for what wasn't, naming the places that never showed */
export function checkedRows(part: PartOrigin): { name: string; what: string; result?: string; /** Not a check that passed */ missed?: true; places?: string[] }[] {
  const proof = part.proof
  if (!proof) return []
  const pages = proof.pages.length, seen = new Set(proof.seen).size, places = unseenPlaces(part), opened = 'the ' + plural(pages, 'page') + ' I compared'
  return [
    { name: 'Works the same', what: 'clicks, links, labels and conditions', result: proof.places + ' of ' + part.places.length },
    ...(proof.built ? [{ name: 'Your app builds', what: 'with its own build command', result: 'Yes' }]
      : proof.typed ? [{ name: 'Your types check', what: 'nothing new is wrong', result: 'Yes' }] : []),
    ...(!pages ? [] : seen ? [{ name: 'Looks the same', what: 'the places that showed on ' + opened + (proof.modes.length ? ', in ' + and(proof.modes) : ''), result: seen + ' of ' + proof.places }]
      : [{ name: 'Looks the same', what: 'none of them showed on ' + opened, result: 'Not checked', missed: true as const }]),
    { name: 'Not checked', missed: true, places, what: [...(!places.length ? [] : pages ? [plural(places.length, 'place') + ' that didn’t show on ' + (pages === 1 ? 'that page' : 'those pages')] : ['how ' + plural(places.length, 'place') + (places.length === 1 ? ' looks' : ' look')]), ...(proof.built ? [] : ['its build']), 'hover'].join(', ') + ', and other browsers' }]
}

/** A file by its name, with as much of its folder as tells it from the others. A page.tsx or an index.tsx says nothing alone */
export function shortNames(paths: string[]) {
  const tail = (path: string, n: number) => path.split('/').slice(-n).join('/')
  return new Map(paths.map(path => {
    let n = /(^|\/)(page|layout|template|index|route)\.\w+$/.test(path) ? 2 : 1
    while (n < path.split('/').length && paths.some(other => other !== path && tail(other, n) === tail(path, n))) n++
    return [path, tail(path, n)]
  }))
}

type Picture = NonNullable<PartOrigin['proof']>['pictures'][number]
/** One tile per kind: its look's picture when there is one, else the words one of its copies shows */
export function kindTiles(part: PartOrigin): { what: string; places: number; does: string; picture?: Picture; says: string }[] {
  const kinds = part.question?.kinds ?? [], pictures = part.proof?.pictures ?? []
  // Words the code works out as it runs ({error}) aren't the ones on the screen
  const said = (places: PartOrigin['places']) => places.map(p => p.says.trim()).filter(s => s && !s.includes('{'))
  const looks = [...new Set(part.places.map(p => p.look))], words = new Set(said(part.places))
  // A kind is a look when there is one look for each, with as many places
  const byLook = looks.length === kinds.length && kinds.every((kind, i) => part.places.filter(p => p.look === looks[i]).length === kind.places)
  return kinds.map((kind, i) => {
    const mine = byLook ? part.places.filter(p => p.look === looks[i]) : part.places.filter(p => p.does === kind.does)
    const picture = pictures.find(p => p.look === (byLook ? looks[i] : kind.what)) ?? (pictures.length === 1 && looks.length === 1 ? pictures[0] : undefined)
    return { ...kind, ...(picture ? { picture } : {}), says: said(mine)[0] ?? (words.size === 1 ? [...words][0] : kind.what) }
  })
}
