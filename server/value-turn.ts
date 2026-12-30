// The kinds of typed values a cleanup names besides its colors (23 Dec: all kinds before launch; sc-clean-change-run,
// sc-clean-change, -later, -colors). They are listed in the cleanup from the start and join its change once a copy of the app was
// built and opened with them, so the change can always be applied as it stands. The words are Declar's, not the agent's.
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { colorsWhy, editedLine, typedPlaces, valueSaid, valuesWhy, type ColorRoles, type HeldValues, type TypedKind, type TypedName, type TypedValues } from '../shared/color-roles.ts'
import type { TypedSizes } from '../shared/check-run.ts'
import { cssValue, type Change, type Proposal, type Token } from '../shared/system.ts'
import { leftReasons, restOf } from '../shared/left-colors.ts'
import { installFirst } from './capture.ts'
import { otherReader, typedSizes } from './class-sizes.ts'
import type { Named } from './value-proof.ts'
import { namesWithStays } from './coverage.ts'
import { sources, styles } from './adopt.ts'
import { keepParts, keptParts } from './parts.ts'
import { trusted, type Said } from './part-turn.ts'
import { commandsAt, proveValues, Unproven, whyNoCopy } from './screen-proof.ts'
import { readerOf, rootGrows, rootSizes, typedAgain, withSizes } from './size-draft.ts'
import { namesBlocked, valuesSheet } from './standard.ts'
import { digestOf, proposalsOf, readSystem, reviseProposal, saveThread, threads, undoRevision, updateProposal, workspace } from './store.ts'
import type { Repo } from '../shared/workspace.ts'
import { tailwind3, tailwindConfigs } from './tailwind.ts'
import { withEdits } from './tailwind-colors.ts'

const cleanup = (item?: Proposal) => item?.origin?.kind === 'color-roles' && item.origin.values ? item.origin as ColorRoles & { values: TypedValues } : undefined
const editsOf = (changes: Change[]) => new Map(changes.flatMap(c => c.kind === 'code' && c.value ? [[c.id, c.value.edits] as const] : []))

/** Every kind but colors, on top of the change's colors: the whole change with them, and what each new name stands for */
function drafted(repo: Repo, colors: Change[], shadows?: TypedValues['shadows']) {
  if (namesBlocked(repo)) return undefined
  const three = !!tailwind3(repo, styles(repo)), config = three ? tailwindConfigs(repo)[0] : undefined, code = sources(repo)
  const files = config ? [...code.filter(f => f.path !== config.path), config] : code, sheet = valuesSheet(repo, code)
  if (!sheet || three && !config) return undefined
  const { system } = readSystem(repo)
  const draft = withSizes(files, colors, { sheet: sheet.path, config: config?.path }, id => !!system.tokens[id], shadows)
  if (!draft) return undefined
  const names: TypedName[] = draft.names.map(({ classes, ...name }) => ({ ...name, places: classes }))
  const at = (changes: Change[]) => [...editsOf(changes)].map(([path, edits]) => { const before = files.find(f => f.path === path)!.text; return { path, before, after: withEdits(before, edits)! } })
  const counted = () => { const edits = editsOf(draft.changes), after = files.map(f => ({ ...f, text: withEdits(f.text, edits.get(f.path) ?? []) ?? f.text })); return namesWithStays(names, after, after.find(f => f.path === config?.path)) }
  return { names, counted, left: draft.leftValues, other: typedSizes(code, otherReader).size, grows: draft.grows, changes: draft.changes, named: draft.named, blocks: draft.blocks, config: config?.path, files: () => at(draft.changes), colored: () => at(colors), sheet: sheet.path }
}
const areaOf: Partial<Record<TypedKind, TypedSizes['area']>> = { text: 'Typography', leading: 'Typography', space: 'Spacing', corner: 'Radius and borders', line: 'Radius and borders' }
/** What Check says about the sizes typed in classes 3 times or more, by its area: how many a cleanup can name, and the most typed one.
 *  0 where they can only stay typed: Check doesn't call that area clean, and offers no cleanup that would name nothing */
export function sizesNoName(repo: Repo): TypedSizes[] | undefined {
  const code = sources(repo), often = new Set((Object.keys(areaOf) as TypedKind[]).filter(kind => [...typedSizes(code, readerOf(kind)).values()].some(n => n >= 3)).map(kind => areaOf[kind]!))
  if (!often.size) return undefined
  let names: TypedName[] = []
  // A stylesheet or a config that can't take names
  try { names = drafted(repo, [])?.names ?? [] } catch { /* They stay typed */ }
  return [...often].map(area => { const own = names.filter(name => areaOf[name.kind] === area).sort((a, b) => b.places - a.places); return { area, count: own.length, ...(own.length ? { top: own[0].value, places: own[0].places } : {}) } })
}
/** The folder of the app the stylesheet is in, from the repo's own */
function rootOf(repo: Repo, sheet: string) {
  let dir = posix.dirname(sheet)
  while (dir !== '.' && !existsSync(join(repo.path, dir, 'package.json'))) dir = posix.dirname(dir)
  return dir === '.' ? '' : dir
}
/** What a new cleanup lists beside its colors, waiting for the check. None in an app Declar can't run a copy of */
export function valuesFor(repo: Repo, colors: Change[], shadows?: TypedValues['shadows']): TypedValues | undefined {
  let draft: ReturnType<typeof drafted>
  // A stylesheet or a config that can't take the names: the colors are named as before
  try { draft = drafted(repo, colors, shadows) } catch { return undefined }
  const runs = draft && commandsAt(repo, rootOf(repo, draft.sheet))
  return draft && runs ? { names: draft.counted(), left: draft.left, ...(draft.other ? { other: draft.other } : {}), ...(shadows?.length ? { shadows } : {}), ...(draft.grows.length ? { grows: draft.grows } : {}), state: 'ask', runs } : undefined
}
/** The ones it would list, in an app no copy of can be run here, and why */
export function heldFor(repo: Repo, colors: Change[], shadows?: TypedValues['shadows']): HeldValues | undefined {
  try { const draft = drafted(repo, colors, shadows), here = draft && whyNoCopy(repo, rootOf(repo, draft.sheet)); return draft && here && { names: draft.names, ...here } } catch { return undefined }
}

const revise = (repo: Repo, id: string, values: Partial<TypedValues>, rationale?: string) => updateProposal(repo, id, item => {
  const { asked: _, tried: __, ...was } = cleanup(item)!.values
  return { ...item, ...(rationale && (item.rationale === colorsWhy || item.rationale === valuesWhy) ? { rationale } : {}), origin: { ...cleanup(item)!, values: { ...was, ...values } } }
})
const again = (id: string, label: string): Said['next'] => [{ icon: 'check', label, action: 'part-check:' + id }]
const count = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's')
/** The person's answer to "Before I run your app", from the card, the page or a next step */
export async function answerValues(repo: Repo, id: string, answer: 'same' | 'separate' | 'check' | 'always' | 'later' | 'review', signal: AbortSignal, step: (text: string, done?: boolean) => void): Promise<Said> {
  const origin = cleanup(proposalsOf(repo).find(item => item.id === id && item.status === 'pending'))
  if (!origin) throw new Error('This change was already reviewed or removed.')
  if (origin.questions.length) throw new Error('Answer the questions first.')
  if (origin.values.state === 'edited') return answer === 'check' || answer === 'always' ? checkEdited(repo, id, signal, step) : { text: editedLine('I'), next: again(id, 'Check again') }
  if (origin.values.state === 'done') return { text: 'It’s checked and waits for your review.', next: [{ icon: 'eye', label: 'Review change', action: 'review:' + id }] }
  const none = !origin.roles.length
  // With no colors to name there is nothing to apply without the check: the change waits for it (sc-clean-change-none)
  if (answer === 'later') { revise(repo, id, { state: none ? 'ask' : 'later' }, none ? undefined : colorsWhy); return { text: none ? 'Nothing is named yet. That needs a check in your app first.' : 'Only the colors are named. The rest needs a check in your app first.', next: again(id, 'Check my app') } }
  const n = origin.roles.length + origin.values.names.length
  if (answer === 'review' && !trusted(repo)) { revise(repo, id, { asked: true }); return { text: 'First I’d like to check it in a copy of your app.' } }
  if (answer === 'always') keepParts(repo, kept => ({ ...kept, told: true }))
  // Allowed on import, not here: the first step names what runs
  if (answer === 'review' && !keptParts(repo).told) step('Runs ' + origin.values.runs + ' in a temporary copy', true)
  revise(repo, id, { state: 'ask' }, valuesWhy)
  try {
    const colors = proposalsOf(repo).find(item => item.id === id)!.changes
    const make = () => { const draft = drafted(repo, colors, origin.values.shadows); if (!draft) throw new Error('The files changed while Declar checked them. Try again.'); const files = draft.files(), colored = draft.colored(); return { draft, files, named: draft.named, colors: colorNames(origin), ...(colored.length ? { colored } : {}) } }
    const proof = await proveValues(repo, rootOf(repo, make().draft.sheet), make, signal, step)
    const { draft } = make(), unseen = unseenNames(origin, draft.names, proof.shown), item = proposalsOf(repo).find(p => p.id === id && p.status === 'pending'), now = cleanup(item)
    if (!item || !now) return { text: 'This change was reviewed or removed meanwhile. Nothing was added to it.' }
    const { asked: _, ...values } = now.values
    if (JSON.stringify(item.changes) !== JSON.stringify(colors)) { revise(repo, id, { state: 'ask' }); return { text: editedLine('I'), next: again(id, 'Check again') } }
    // Written only onto the colors that were checked, asked again under the lock
    reviseProposal(repo, id, { title: item.title, rationale: item.rationale, changes: draft.changes }, { ...now, blocks: [...new Set([...(now.blocks ?? []), ...draft.blocks])], ...(draft.config && draft.changes.some(c => c.id === draft.config) ? { config: draft.config } : {}),
      values: { ...values, names: draft.counted(), named: inUse(draft.named, draft.changes), left: draft.left, state: 'done', proof: { ...(proof.built ? { built: true as const } : {}), pages: proof.opened, same: proof.pages.length, ...(unseen.length ? { unseen } : {}) } } }, colors)
    return { text: 'It’s ready to review.' + (unseen.length ? ' ' + unseenLine(unseen.length, n) + '\n\n' : ' ') + 'Nothing changes until you apply it.' }
  } catch (error) {
    if (signal.aborted) { revise(repo, id, { state: 'ask' }); return { text: 'Stopped before the check was done. Nothing was changed.', next: again(id, 'Check again') } }
    const e = error as Error & { detail?: string }
    keepParts(repo, kept => ({ ...kept, refused: [...(kept.refused ?? []), 'cleanup: ' + (error instanceof Unproven ? '' : 'error, ') + e.message + ' | ' + String(e.detail ?? '').slice(-1500)].slice(-10) }))
    try { revise(repo, id, none ? { state: 'ask', tried: true } : { state: 'failed' }, none ? undefined : colorsWhy) } catch { return { text: 'This change was reviewed or removed meanwhile. Nothing was added to it.' } }
    return { text: none ? 'I couldn’t check your app, so nothing is named yet.' : 'I couldn’t check your app, so I named only the colors.', next: again(id, 'Check again') }
  }
}

/** The names its colors get, as a class ends with them */
const colorNames = (o: ColorRoles) => o.roles.map(r => r.name.replaceAll('.', '-'))
const side = '(?:-(?:[trblsexy]|t[lr]|b[lr]|s[se]|e[se]))?'
/** The names, as the page lists them, that showed on none of the pages compared: rounded-1.25lg shows as rounded-t-1.25lg too, and
 *  the spacing 1.75 as p-1.75 */
export function unseenNames(o: ColorRoles, names: TypedName[], shown: string[]) {
  const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  const seen = (v: TypedName) => { const [, head, tail] = /^([a-z]+)(.*)$/.exec(v.name) ?? [], is = new RegExp(v.kind === 'space' ? '^(?!(?:text|leading|rounded|border|ring|outline|shadow)-).*-' + literal(v.name) + '$' : '^' + head + side + literal(tail ?? '') + '$'); return shown.some(cls => is.test(cls)) }
  const colors = colorNames(o)
  return [...o.roles.flatMap((r, i) => shown.includes(colors[i]) ? [] : [r.name]), ...names.filter(v => !seen(v)).map(v => v.name)]
}
/** sc-clean-change-unseen */
const unseenLine = (n: number, all: number) => n + ' of the ' + all + ' names didn’t show on a page I could compare, so I haven’t checked how ' + (n === 1 ? 'it looks.' : 'they look.')

/** The names a change's classes really use */
const inUse = (named: Named[], changes: Change[]) => { const words = new Set([...editsOf(changes).values()].flatMap(edits => edits.flatMap(e => e.after.split(/[\s"'`]+/).map(w => /^(?:.*:)?!?(.+?)!?$/.exec(w)?.[1] ?? '')))); return named.filter(n => words.has(n.to)) }
/** An edited cleanup's files with its values typed out again, and with their names */
function typedOut(repo: Repo, item: Pick<Proposal, 'origin' | 'changes'>) {
  const o = cleanup(item as Proposal), code = sources(repo), config = o?.config ? tailwindConfigs(repo).find(f => f.path === o.config) : undefined, sheet = valuesSheet(repo, code)
  const tokens = new Map(item.changes.flatMap(c => c.kind === 'token' && c.value ? [[c.id, cssValue(c.value as Token)] as const] : []))
  const typed = o?.values.named && sheet && typedAgain(config ? [...code.filter(f => f.path !== config.path), config] : code, editsOf(item.changes), o.values.named, key => tokens.get(key))
  return typed && typed !== 'more' ? { ...typed, sheet: sheet!.path } : typed || undefined
}
const reject = 'Reject it, then ask me for a new one.'
/** An edit that changes more than names and values can't be checked. Undo revision goes back one step: when that brings back a change
 *  that was checked or can be, it is the way on (sc-clean-change-edited-more); otherwise only a new cleanup is (…-edited-stuck) */
function moreThanNames(repo: Repo, item: Proposal): Said {
  const back = item.revised?.previous, helps = back && (cleanup(back as Proposal)?.values.state === 'done' || typeof typedOut(repo, back) === 'object')
  if (helps) return { text: 'I can’t check this edit, because it changes more than names and values.\n\nUndo it, and you can go on with the cleanup.', next: [{ icon: 'arrow-counter-clockwise', label: 'Undo revision', action: 'undo-revision' }] }
  revise(repo, item.id, { stuck: digestOf(item.changes) })
  return { text: 'I can’t check this cleanup, because an edit changes more than names and values.\n\n' + reject }
}
/** Undo revision on any draft. A cleanup that still can't be checked after it says so, and only Reject is left */
export function undoEdit(repo: Repo, id: string) {
  const done = undoRevision(repo, id), item = proposalsOf(repo).find(p => p.id === id)
  if (cleanup(item)?.values.state !== 'edited' || typedOut(repo, item!) !== 'more') return done
  moreThanNames(repo, item!)
  for (const thread of threads(repo)) {
    const last = thread.messages.at(-1)
    if (!last?.proposals?.includes(id) || !last.next?.some(step => step.action === 'part-check:' + id)) continue
    last.text = 'Undone. I still can’t check this cleanup, because an earlier edit also changes more than names and values.\n\n' + reject
    last.next = undefined
    saveThread(repo, thread)
  }
  return workspace(repo)
}
/** A checked cleanup that was edited since, checked as it is now: opened once with its values typed out and once with their names. The
 *  person's edit is in both, so it stays, whatever it does to the page */
async function checkEdited(repo: Repo, id: string, signal: AbortSignal, step: (text: string, done?: boolean) => void): Promise<Said> {
  const start = proposalsOf(repo).find(item => item.id === id)!, { changes } = start
  try {
    if (typedOut(repo, start) === 'more') return moreThanNames(repo, start)
    const make = () => {
      const typed = typedOut(repo, start)
      if (typeof typed !== 'object') throw new Unproven('the app’s files changed, so its values couldn’t be typed out again')
      return { ...typed, colors: colorNames(cleanup(start)!) }
    }
    const proof = await proveValues(repo, rootOf(repo, make().sheet), make, signal, step), item = proposalsOf(repo).find(p => p.id === id && p.status === 'pending'), now = cleanup(item)
    if (!item || !now) return { text: 'This change was reviewed or removed meanwhile. Nothing was added to it.' }
    if (JSON.stringify(item.changes) !== JSON.stringify(changes)) return { text: editedLine('I'), next: again(id, 'Check again') }
    const unseen = unseenNames(now, now.values.names, proof.shown), all = now.roles.length + now.values.names.length
    const value = new Map(item.changes.flatMap(c => c.kind === 'token' && c.value ? [[c.id, cssValue(c.value as Token)] as const] : []))
    reviseProposal(repo, id, { title: item.title, rationale: item.rationale, changes: item.changes }, { ...now, values: { ...now.values, state: 'done', names: now.values.names.map(n => ({ ...n, value: n.id && value.get(n.id) || n.value })), named: make().named,
      proof: { ...(proof.built ? { built: true as const } : {}), edited: true, pages: proof.opened, same: proof.pages.length, ...(unseen.length ? { unseen } : {}) } } }, changes)
    return { text: (proof.built ? 'I built' : 'I opened') + ' a copy of your app with your edit and compared ' + count(proof.pages.length, 'page') + '. Apart from your edit, ' + (proof.pages.length === 1 ? 'it looks' : 'they look') + ' the same.' + (unseen.length ? '\n\n' + unseenLine(unseen.length, all) : '') + '\n\nNothing changes until you apply it.' }
  } catch (error) {
    if (signal.aborted) return { text: 'Stopped before the check was done. Nothing was changed.', next: again(id, 'Check again') }
    const e = error as Error & { detail?: string }
    keepParts(repo, kept => ({ ...kept, refused: [...(kept.refused ?? []), 'cleanup, edited: ' + e.message + ' | ' + String(e.detail ?? '').slice(-1500)].slice(-10) }))
    return { text: 'I couldn’t make sure your edited cleanup is safe, so you can’t apply it yet.', next: again(id, 'Check again') }
  }
}

/** The kinds a person can ask to have cleaned up by name, besides colors */
const kindsAsked: [TypedKind, RegExp, string][] = [['text', /\b(?:text|font|type) ?sizes?\b|\btypography\b|\bsizes\b|\btext\b/i, 'text sizes'], ['leading', /\bline[ -]?heights?\b|\bleading\b|\btypography\b/i, 'line heights'],
  ['space', /\bspac(?:ing|es)\b|\bpaddings?\b|\bmargins?\b|\bgaps?\b/i, 'spacing'], ['corner', /\bcorners?\b|\bradi(?:us|i|uses)\b|\brounded\b|\brounding\b/i, 'corners'],
  ['shadow', /\bshadows?\b|\belevations?\b/i, 'shadows'], ['line', /\bborders?\b(?![ -]radi)|\brings?\b|\boutlines?\b/i, 'borders']]
export const askedKinds = (text: string) => kindsAsked.filter(([, is]) => is.test(text)).map(([kind]) => kind)
/** Why nothing of a kind the person asked about gets a name, from the code as it stands */
function nothingOf(repo: Repo, kind: TypedKind) {
  const code = sources(repo), typed = typedSizes(code, readerOf(kind)), words = kindsAsked.find(([k]) => k === kind)![2]
  if (!typed.size) return 'I looked for ' + words + ' typed by hand in your classes and found none.'
  const roots = ['corner', 'space', 'leading'].includes(kind) ? rootSizes(code) : [16, 16]
  return 'I looked at the ' + words + ' typed by hand in your classes. ' + (Math.max(...typed.values()) < 3 ? 'Each value is used only once or twice, so they stay as they are.'
    : (!roots || roots[1] > 16) && rootGrows(code) ? 'They stay as they are, because your app’s sizes grow on wide screens and these don’t.' : 'I can’t name them safely, so they stay as they are.')
}
/** The values that can't be checked here: found, left, and why */
function heldLine(held: HeldValues, kinds: TypedKind[], also: boolean) {
  const names = held.names.filter(v => !kinds.length || kinds.includes(v.kind)), one = names.length === 1, most = [...names].sort((a, b) => b.places - a.places)[0]
  return most && { found: 'I ' + (also ? 'also ' : '') + 'found ' + (one ? 'a value' : names.length + ' values') + ' typed by hand' + (also ? '' : ' again and again') + (one ? ': ' : ', like ') + valueSaid(most) + ' in ' + count(most.places, 'place') + '.', stays: one ? 'It stays as it is' : 'They stay as they are' }
}
/** The reply when a cleanup named nothing: about the kinds the person asked for, else about what was found and can't be checked here.
 *  Undefined when it is about colors alone */
export function nothingSaid(repo: Repo, asked: string, held?: HeldValues): Said | undefined {
  const kinds = askedKinds(asked), line = held && (kinds.length || !/\bcolou?rs?\b/i.test(asked)) ? heldLine(held, kinds, false) : undefined
  if (!kinds.length && !line) return undefined
  const none = kinds.filter(kind => !line || !held!.names.some(v => v.kind === kind)).map(kind => nothingOf(repo, kind))
  if (!line) return { text: none.join('\n\n') + ' Nothing was changed.\n\nThere’s nothing you need to do.' }
  const install = held!.install ? installFirst(repo, line.stays, asked) : undefined
  return { text: [...none, line.found + ' ' + (install?.text ?? line.stays + ', because ' + held!.why + '. Nothing was changed.')].join('\n\n'), ...(install ? { next: install.next as Said['next'] } : {}) }
}
/** The report of a cleanup, after an import or when it is asked for in the chat: counted here, said word for word, never by the agent
 *  (sc-clean-report; -tailwind when Tailwind's own colors are all it names). None when it isn't only names: a color the person had
 *  moved changes on screen */
export function reportOf(repo: Repo, item: Proposal, /** What the person wrote, when they asked for it */ asked = '') {
  const o = item.origin?.kind === 'color-roles' ? item.origin : undefined
  if (!o?.clean && !o?.values || o.questions.length || o.merged?.length) return undefined
  const names = o.values?.names ?? [], n = o.roles.length + names.length, typed = o.roles.filter(r => r.typed)
  const color = (r: ColorRoles['roles'][number]) => ({ places: r.classes + restOf(o.rest, r.value), say: r.value })
  const top = (items: { places: number; say: string }[]) => items.sort((a, b) => b.places - a.places)[0]
  const by = leftReasons(o.leftBy ?? { jobs: o.jobs }).reduce((sum, r) => sum + r.count, 0), left = by ? ' I’ll leave ' + by + (by === 1 ? ' other as it is.' : ' others as they are.') : '', read = 'Read ' + repo.name + '. '
  if (!n) return undefined
  // A kind that was asked for by name is what the answer is about: its own value as the example, or why it has none
  const kinds = askedKinds(asked), mine = names.filter(v => kinds.includes(v.kind)), none = kinds.filter(kind => ![...names, ...(o.held?.names ?? [])].some(v => v.kind === kind)).map(kind => nothingOf(repo, kind) + '\n\n').join('')
  const line = o.held && heldLine(o.held, kinds, true), also = line ? '\n\n' + line.found + ' ' + line.stays + ', because ' + o.held!.why + '.' : ''
  if (!names.length && !typed.length) { const most = top(o.roles.map(color))
    return none + read + 'It uses some of Tailwind’s own colors again and again, like ' + most.say + ' in ' + count(most.places, 'place') + '.\n\nI can name ' + n + ' of them by what ' + (n === 1 ? 'it’s' : 'they’re') + ' for, in one change. Every color stays the same.' + left + also }
  // Two of one kind are said as what they are (sc-clean-change-none)
  const both = n === 2 && names.length === 2 && names.every(v => v.kind === 'text'), most = top([...(mine.length ? [] : typed.map(color)), ...(mine.length ? mine : names).map(v => ({ places: typedPlaces(v.places, v.stays), say: both ? v.value : valueSaid(v) }))])
  return none + read + (both ? 'Two text sizes' : 'Some values') + ' are typed by hand again and again, like ' + most.say + ' in ' + count(most.places, 'place') + '.\n\nI can give ' + (both ? 'both' : typed.length === o.roles.length ? n + ' of them' : count(n, 'value')) + ' a name, in one change. Every value stays the same.' + left + also
}
