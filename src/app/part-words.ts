// The words and counts of a component cleanup's change (one part, made one component): its page, its card and its row in Changes
// (parts.tsx) all read them from here.
import type { PartOrigin } from '../../shared/part-change.ts'
import type { Proposal } from '../../shared/system.ts'
import { plural } from './model.ts'

export const partOf = (proposal?: Pick<Proposal, 'origin'>) => proposal?.origin?.kind === 'part' ? proposal.origin : undefined
export type PartAnswer = 'same' | 'separate'
export const partQuestion = 'Are these the same thing?'
export const partExplains = 'They look the same, but they don’t do the same thing. If they’re one thing, I’ll make them one component, and each keeps what it does now. If you’re not sure, keep them separate: nothing changes.'
/** The question is still open: the change waits for Same thing or Keep separate */
export const partAsks = (proposal?: Pick<Proposal, 'origin' | 'status'>) => proposal?.status === 'pending' && !!partOf(proposal)?.question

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

/** What was checked: a row for each thing that was, then always one for what wasn't */
export function checkedRows(part: PartOrigin): { name: string; what: string; result?: string }[] {
  const proof = part.proof
  if (!proof) return []
  const pages = proof.pages.length, unseen = proof.places - new Set(proof.seen).size
  return [
    { name: 'Works the same', what: 'clicks, links, labels and conditions', result: proof.places + ' of ' + part.places.length },
    ...(proof.built ? [{ name: 'Your app builds', what: 'with its own build command', result: 'Yes' }]
      : proof.typed ? [{ name: 'Your types check', what: 'nothing new is wrong', result: 'Yes' }] : []),
    ...(pages ? [{ name: 'Looks the same', what: 'the ' + plural(pages, 'page') + (proof.modes.length ? ', in ' + and(proof.modes) : ''), result: pages + ' of ' + pages }] : []),
    { name: 'Not checked', what: [...(pages ? unseen > 0 ? [plural(unseen, 'place') + ' that didn’t show on those pages'] : [] : ['how it looks']), ...(proof.built ? [] : ['its build']), 'hover'].join(', ') + ', and other browsers' }]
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
    return { ...kind, ...(picture ? { picture } : {}), says: said(mine)[0] ?? (words.size === 1 ? [...words][0] : part.title) }
  })
}
