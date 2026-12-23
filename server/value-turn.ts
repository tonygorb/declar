// The kinds of typed values a cleanup names besides its colors (23 Dec: all kinds before launch; sc-clean-change-run,
// sc-clean-change, -later, -colors). They are listed in the cleanup from the start and join its change once a copy of the app was
// built and opened with them, so the change can always be applied as it stands. The words are Declar's, not the agent's.
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { colorsWhy, editedLine, jobsLine, typedKinds, valuesWhy, type ColorRoles, type TypedName, type TypedValues } from '../shared/color-roles.ts'
import { cssValue, type Change, type Proposal, type Token } from '../shared/system.ts'
import { leftLine } from '../shared/left-colors.ts'
import type { Named } from './value-proof.ts'
import { namesWithStays } from './coverage.ts'
import { sources, styles } from './adopt.ts'
import { keepParts, keptParts } from './parts.ts'
import { trusted, type Said } from './part-turn.ts'
import { commandsAt, proveValues, Unproven } from './screen-proof.ts'
import { typedAgain, withSizes } from './size-draft.ts'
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
  return { names, counted, left: draft.leftValues, grows: draft.grows, changes: draft.changes, named: draft.named, blocks: draft.blocks, config: config?.path, files: () => at(draft.changes), colored: () => at(colors), sheet: sheet.path }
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
  return draft && runs ? { names: draft.counted(), left: draft.left, ...(shadows?.length ? { shadows } : {}), ...(draft.grows.length ? { grows: draft.grows } : {}), state: 'ask', runs } : undefined
}

const revise = (repo: Repo, id: string, values: Partial<TypedValues>, rationale?: string) => updateProposal(repo, id, item => {
  const { asked: _, ...was } = cleanup(item)!.values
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
  const n = origin.roles.length + origin.values.names.length, intro = count(n, 'value') + (n === 1 ? ' gets a name.' : ' get names.')
  if (answer === 'review' && !trusted(repo)) { revise(repo, id, { asked: true }); return { text: intro + ' First I’d like to check it in your app.' } }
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
    return { text: (answer === 'review' ? intro + ' ' : '') + (proof.built ? 'I built a copy of your app and' : 'I opened a copy of your app and') + ' compared ' + count(proof.pages.length, 'page') + ' before and after. ' + (proof.pages.length === 1 ? 'It looks' : 'They look') + ' the same.' + unseenLine(unseen.length, n) + '\n\nNothing changes until you apply it.' }
  } catch (error) {
    if (signal.aborted) { revise(repo, id, { state: 'ask' }); return { text: 'Stopped before the check was done. Nothing was changed.', next: again(id, 'Check again') } }
    const e = error as Error & { detail?: string }
    keepParts(repo, kept => ({ ...kept, refused: [...(kept.refused ?? []), 'cleanup: ' + (error instanceof Unproven ? '' : 'error, ') + e.message + ' | ' + String(e.detail ?? '').slice(-1500)].slice(-10) }))
    try { revise(repo, id, { state: none ? 'ask' : 'failed' }, none ? undefined : colorsWhy) } catch { return { text: 'This change was reviewed or removed meanwhile. Nothing was added to it.' } }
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
const unseenLine = (n: number, all: number) => n ? '\n\n' + n + ' of the ' + all + ' names didn’t show on a page I could compare, so I haven’t checked how ' + (n === 1 ? 'it looks.' : 'they look.') : ''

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
    return { text: (proof.built ? 'I built' : 'I opened') + ' a copy of your app with your edit and compared ' + count(proof.pages.length, 'page') + '. Apart from your edit, ' + (proof.pages.length === 1 ? 'it looks' : 'they look') + ' the same.' + unseenLine(unseen.length, all) + '\n\nNothing changes until you apply it.' }
  } catch (error) {
    if (signal.aborted) return { text: 'Stopped before the check was done. Nothing was changed.', next: again(id, 'Check again') }
    const e = error as Error & { detail?: string }
    keepParts(repo, kept => ({ ...kept, refused: [...(kept.refused ?? []), 'cleanup, edited: ' + e.message + ' | ' + String(e.detail ?? '').slice(-1500)].slice(-10) }))
    return { text: 'I couldn’t make sure your edited cleanup is safe, so you can’t apply it yet.', next: again(id, 'Check again') }
  }
}

const words = { text: 'text sizes', leading: 'line heights', space: 'spacing', corner: 'corners', shadow: 'shadows', line: 'borders' }, one = { text: 'a text size', leading: 'a line height', space: 'spacing', corner: 'a corner', shadow: 'a shadow', line: 'a border' }
/** The value it repeats most, as the report says it: 11px text, 10px corners, 3px rings */
const said = (v: TypedName) => v.value + ' ' + (v.kind === 'text' ? 'text' : v.kind === 'space' ? 'spacing' : v.kind === 'leading' ? 'line height' : v.kind === 'shadow' ? 'shadows' : v.kind === 'corner' ? 'corners' : /^ring/.test(v.name) ? 'rings' : /^outline/.test(v.name) ? 'outlines' : 'borders')
/** The report of a cleanup, after an import or when it is asked for in the chat: counted here, said word for word, never by the agent
 *  (sc-clean-report; -tailwind when Tailwind's own colors are all it names). None when it isn't only names: a color the person had
 *  moved changes on screen */
export function reportOf(repo: Repo, item: Proposal) {
  const o = item.origin?.kind === 'color-roles' ? item.origin : undefined
  if (!o?.clean && !o?.values || o.questions.length || o.merged?.length) return undefined
  const { system } = readSystem(repo), colors = Object.values(system.tokens).filter(t => t.type === 'color').length, fresh = o.roles.length, named = o.values?.names ?? [], n = fresh + named.length
  const kinds = [...(fresh ? [fresh === 1 ? 'a color' : 'colors'] : []), ...typedKinds.flatMap(kind => { const k = named.filter(v => v.kind === kind).length; return !k ? [] : [k === 1 ? one[kind] : words[kind]] })]
  const top = [...o.roles.map(r => ({ places: r.classes, say: r.value })), ...named.map(v => ({ places: v.places, say: said(v) }))].sort((a, b) => b.places - a.places)[0]
  if (!top) return undefined
  const by = o.leftBy, left = by ? leftLine(by, 'reply') : o.jobs ? jobsLine(o.jobs) : '', jobs = left && left + '\n\n'
  if (!named.length && o.roles.every(r => !r.typed)) return 'Read ' + repo.name + '. ' + (colors ? 'It has names for ' + count(colors, 'color') + ', but it also' : 'It') + ' uses Tailwind’s own colors, like ' + top.say + ', again and again.\n\n'
    + (n === 1 ? 'I can give 1 of them a name: ' + top.say : 'I can name ' + n + ' of them by what they’re for. Of these, you use ' + top.say + ' most') + ', in ' + count(top.places, 'place') + '.\n\n' + jobs + 'It’s one change, and every color stays the same.'
  return 'Read ' + repo.name + '. ' + (colors ? 'It has names for ' + count(colors, 'color') + ', but many other' : 'Many') + ' values are typed by hand, again and again.\n\n'
    + (n === 1 ? 'I can give 1 of them a name: ' + top.say + ', in ' + count(top.places, 'place') + '.'
      : !named.length ? 'I can give ' + n + ' colors a name. The one you repeat most is ' + top.say + ', in ' + count(top.places, 'place') + '.'
      : 'I can give ' + n + ' of them a name: ' + (kinds.length > 1 ? kinds.slice(0, -1).join(', ') + ' and ' : '') + kinds.at(-1) + '. The one you repeat most is ' + top.say + ', in ' + count(top.places, 'place') + '.') + '\n\n'
    + jobs + 'It’s one change, and every value stays the same.'
}
