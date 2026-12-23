// The kinds of typed values a cleanup names besides its colors (23 Dec: all kinds before launch; sc-clean-change-run,
// sc-clean-change, -later, -colors). They are listed in the cleanup from the start and join its change once a copy of the app was
// built and opened with them, so the change can always be applied as it stands. The words are Declar's, not the agent's.
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { colorsWhy, editedLine, jobsLine, typedKinds, valuesWhy, type ColorRoles, type TypedName, type TypedValues } from '../shared/color-roles.ts'
import { cssValue, type Change, type Proposal, type Token } from '../shared/system.ts'
import type { Named } from './value-proof.ts'
import { sources, styles } from './adopt.ts'
import { keepParts, keptParts } from './parts.ts'
import { trusted, type Said } from './part-turn.ts'
import { commandsAt, proveValues, Unproven } from './screen-proof.ts'
import { typedAgain, withSizes } from './size-draft.ts'
import { namesBlocked, valuesSheet } from './standard.ts'
import { proposalsOf, readSystem, reviseProposal, updateProposal } from './store.ts'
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
  return { names, left: draft.leftValues, grows: draft.grows, changes: draft.changes, named: draft.named, blocks: draft.blocks, config: config?.path, files: () => at(draft.changes), colored: () => at(colors), sheet: sheet.path }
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
  return draft && runs ? { names: draft.names, left: draft.left, ...(shadows?.length ? { shadows } : {}), ...(draft.grows.length ? { grows: draft.grows } : {}), state: 'ask', runs } : undefined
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
    const make = () => { const draft = drafted(repo, colors, origin.values.shadows); if (!draft) throw new Error('The files changed while Declar checked them. Try again.'); const files = draft.files(), colored = draft.colored(); return { draft, files, named: draft.named, ...(colored.length ? { colored } : {}) } }
    const proof = await proveValues(repo, rootOf(repo, make().draft.sheet), make, signal, step)
    const { draft } = make(), item = proposalsOf(repo).find(p => p.id === id && p.status === 'pending'), now = cleanup(item)
    if (!item || !now) return { text: 'This change was reviewed or removed meanwhile. Nothing was added to it.' }
    const { asked: _, ...values } = now.values
    if (JSON.stringify(item.changes) !== JSON.stringify(colors)) { revise(repo, id, { state: 'ask' }); return { text: editedLine('I'), next: again(id, 'Check again') } }
    // Written only onto the colors that were checked, asked again under the lock
    reviseProposal(repo, id, { title: item.title, rationale: item.rationale, changes: draft.changes }, { ...now, blocks: [...new Set([...(now.blocks ?? []), ...draft.blocks])], ...(draft.config && draft.changes.some(c => c.id === draft.config) ? { config: draft.config } : {}),
      values: { ...values, names: draft.names, named: inUse(draft.named, draft.changes), left: draft.left, state: 'done', proof: { ...(proof.built ? { built: true as const } : {}), pages: proof.opened, same: proof.pages.length, ...(proof.unseen.length ? { unseen: proof.unseen } : {}) } } }, colors)
    return { text: (answer === 'review' ? intro + ' ' : '') + (proof.built ? 'I built a copy of your app and' : 'I opened a copy of your app and') + ' compared ' + count(proof.pages.length, 'page') + ' before and after. ' + (proof.pages.length === 1 ? 'It looks' : 'They look') + ' the same.\n\nNothing changes until you apply it.' }
  } catch (error) {
    if (signal.aborted) { revise(repo, id, { state: 'ask' }); return { text: 'Stopped before the check was done. Nothing was changed.', next: again(id, 'Check again') } }
    const e = error as Error & { detail?: string }
    keepParts(repo, kept => ({ ...kept, refused: [...(kept.refused ?? []), 'cleanup: ' + (error instanceof Unproven ? '' : 'error, ') + e.message + ' | ' + String(e.detail ?? '').slice(-1500)].slice(-10) }))
    try { revise(repo, id, { state: none ? 'ask' : 'failed' }, none ? undefined : colorsWhy) } catch { return { text: 'This change was reviewed or removed meanwhile. Nothing was added to it.' } }
    return { text: none ? 'I couldn’t check your app, so nothing is named yet.' : 'I couldn’t check your app, so I named only the colors.', next: again(id, 'Check again') }
  }
}

/** The names a change's classes really use */
const inUse = (named: Named[], changes: Change[]) => { const words = new Set([...editsOf(changes).values()].flatMap(edits => edits.flatMap(e => e.after.split(/[\s"'`]+/).map(w => /^(?:.*:)?!?(.+?)!?$/.exec(w)?.[1] ?? '')))); return named.filter(n => words.has(n.to)) }
/** A checked cleanup that was edited since, checked as it is now: opened once with its values typed out and once with their names. The
 *  person's edit is in both, so it stays, whatever it does to the page */
async function checkEdited(repo: Repo, id: string, signal: AbortSignal, step: (text: string, done?: boolean) => void): Promise<Said> {
  const changes = proposalsOf(repo).find(item => item.id === id)!.changes
  try {
    const make = () => {
      const item = proposalsOf(repo).find(p => p.id === id && p.status === 'pending'), o = cleanup(item), code = sources(repo), config = o?.config ? tailwindConfigs(repo).find(f => f.path === o.config) : undefined
      const tokens = new Map(changes.flatMap(c => c.kind === 'token' && c.value ? [[c.id, cssValue(c.value as Token)] as const] : []))
      const sheet = valuesSheet(repo, code), typed = o?.values.named && sheet && typedAgain(config ? [...code.filter(f => f.path !== config.path), config] : code, editsOf(changes), o.values.named, key => tokens.get(key))
      if (!typed) throw new Unproven('this cleanup was rewritten, so its names couldn’t be told apart')
      return { ...typed, sheet: sheet.path }
    }
    const proof = await proveValues(repo, rootOf(repo, make().sheet), make, signal, step), item = proposalsOf(repo).find(p => p.id === id && p.status === 'pending'), now = cleanup(item)
    if (!item || !now) return { text: 'This change was reviewed or removed meanwhile. Nothing was added to it.' }
    if (JSON.stringify(item.changes) !== JSON.stringify(changes)) return { text: editedLine('I'), next: again(id, 'Check again') }
    const value = new Map(item.changes.flatMap(c => c.kind === 'token' && c.value ? [[c.id, cssValue(c.value as Token)] as const] : []))
    reviseProposal(repo, id, { title: item.title, rationale: item.rationale, changes: item.changes }, { ...now, values: { ...now.values, state: 'done', names: now.values.names.map(n => ({ ...n, value: n.id && value.get(n.id) || n.value })), named: make().named,
      proof: { ...(proof.built ? { built: true as const } : {}), pages: proof.opened, same: proof.pages.length, ...(proof.unseen.length ? { unseen: proof.unseen } : {}) } } }, changes)
    return { text: (proof.built ? 'I built a copy of your app and' : 'I opened a copy of your app and') + ' compared ' + count(proof.pages.length, 'page') + ' before and after. ' + (proof.pages.length === 1 ? 'It looks' : 'They look') + ' the same.\n\nNothing changes until you apply it.' }
  } catch (error) {
    if (signal.aborted) return { text: 'Stopped before the check was done. Nothing was changed.', next: again(id, 'Check again') }
    const e = error as Error & { detail?: string }
    keepParts(repo, kept => ({ ...kept, refused: [...(kept.refused ?? []), 'cleanup, edited: ' + e.message + ' | ' + String(e.detail ?? '').slice(-1500)].slice(-10) }))
    return { text: editedLine('I'), next: again(id, 'Check again') }
  }
}

const words = { text: 'text sizes', leading: 'line heights', space: 'spacing', corner: 'corners', shadow: 'shadows', line: 'borders' }, one = { text: 'a text size', leading: 'a line height', space: 'spacing', corner: 'a corner', shadow: 'a shadow', line: 'a border' }
/** The value it repeats most, as the report says it: 11px text, 10px corners, 3px rings */
const said = (v: TypedName) => v.value + ' ' + (v.kind === 'text' ? 'text' : v.kind === 'space' ? 'spacing' : v.kind === 'leading' ? 'line height' : v.kind === 'shadow' ? 'shadows' : v.kind === 'corner' ? 'corners' : /^ring/.test(v.name) ? 'rings' : /^outline/.test(v.name) ? 'outlines' : 'borders')
/** The report right after an import (sc-clean-report), when the cleanup names more than colors: counted here, said word for word */
export function reportOf(repo: Repo, item: Proposal) {
  const o = cleanup(item)
  if (!o || o.questions.length) return undefined
  const { system } = readSystem(repo), colors = Object.values(system.tokens).filter(t => t.type === 'color').length, fresh = o.roles.length, n = fresh + o.values.names.length
  const kinds = [...(fresh ? [fresh === 1 ? 'a color' : 'colors'] : []), ...typedKinds.flatMap(kind => { const k = o.values.names.filter(v => v.kind === kind).length; return !k ? [] : [k === 1 ? one[kind] : words[kind]] })]
  const top = [...o.roles.map(r => ({ places: r.classes, say: r.value })), ...o.values.names.map(v => ({ places: v.places, say: said(v) }))].sort((a, b) => b.places - a.places)[0]
  return 'Read ' + repo.name + '. ' + (colors ? 'It has names for ' + count(colors, 'color') + ', but many other' : 'Many') + ' values are typed by hand, again and again.\n\n'
    + 'I can give ' + n + ' of them a name: ' + (kinds.length > 1 ? kinds.slice(0, -1).join(', ') + ' and ' : '') + kinds.at(-1) + '. The one you repeat most is ' + top.say + ', in ' + count(top.places, 'place') + '.\n\n'
    + (o.jobs ? jobsLine(o.jobs) + '\n\n' : '') + 'It’s one change, and every value stays the same.'
}
