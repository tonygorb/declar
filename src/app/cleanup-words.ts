// What the page of a cleanup says (sc-clean-change and every page that follows it, desktop and phone): its sentence, its names as
// cards and rows, and the rows that open. Every count comes from the change itself; cleanup.tsx only draws them.
import { typedPlaces, valueSaid, type ColorRoles, type TypedKind, type TypedName } from '../../shared/color-roles.ts'
import { leftReasons, restLines, restOf } from '../../shared/left-colors.ts'
import type { Change, Proposal } from '../../shared/system.ts'
import { plural } from './model.ts'
import { runsLine, shortNames } from './part-words.ts'

const and = (items: string[]) => items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1] : items[0] ?? ''
const sum = (items: number[]) => items.reduce((a, b) => a + b, 0)
const n = (count: number) => count.toLocaleString('en-US')

/** The cleanup a change is, when its page can list the names as they stand: one whose colors were changed by hand since shows its rows */
export const cleanupOf = (proposal?: Pick<Proposal, 'origin'>) => proposal?.origin?.kind === 'color-roles' && proposal.origin.clean ? proposal.origin : undefined

export type NameItem = { kind: TypedKind | 'color'; /** Its token in the change, when it has one */ id?: string; name: string; /** What it draws: #0D99FF, 11px */ value: string; /** Under the name: "3px · Tailwind’s own name" */ sub: string; /** "60 of 61 places" */ count: string; places: number; css?: string }
const cardKinds = new Set<NameItem['kind']>(['text', 'shadow', 'corner'])
/** The names in the change, or the ones it would add while it waits for the check, the most used first */
export function namesOf(o: ColorRoles, changes: Change[] = []): NameItem[] {
  const counted = (named: number, all: number | undefined) => all === undefined ? 'used ' + n(named) + '×' : all > named ? n(named) + ' of ' + n(all) + ' places' : plural(named, 'place')
  // An edit after the draft can rename a color or a value: the token it holds now is the one that isn't in the draft's own list
  const ids = changes.flatMap(c => c.kind === 'token' && c.value ? [c.id] : []), drafted = new Set([...o.roles.map(r => r.id ?? r.name), ...(o.values?.names ?? []).flatMap(v => v.id ? [v.id] : [])])
  const added = ids.filter(id => !drafted.has(id)), gone = [...drafted].filter(id => !ids.includes(id))
  const now = (name: string, id: string) => { const at = gone.indexOf(id); return added.length && added.length === gone.length && at >= 0 ? id === name ? added[at] : name.slice(0, name.indexOf('-') + 1) + added[at].split(/[.-]/).slice(1).join('-') : name }
  const held = (id: string) => { const at = gone.indexOf(id); return added.length === gone.length && at >= 0 ? added[at] : id }
  // A color's class is called what its token is, without the "color." a Tailwind 3 config holds it under: no part of the old name stays
  const renamed = (name: string, id?: string) => { const next = now(name, id ?? name); return id && next !== name ? added[gone.indexOf(id)].replace(/^color[.-]/, '') : next }
  const colors = o.roles.map((r): NameItem => { const named = r.classes + sum((o.merged ?? []).filter(m => m.into === r.name).map(m => m.classes))
    return { kind: 'color', id: held(r.id ?? r.name), name: renamed(r.name, r.id), value: r.value, sub: [r.value, r.uses].filter(Boolean).join(' · '), count: counted(named, named + restOf(o.rest, r.value)), places: named, css: r.css } })
  const values = !o.values || o.values.state === 'later' || o.values.state === 'failed' ? [] : o.values.names
  return [...colors, ...values.map((v): NameItem => ({ kind: v.kind, ...(v.id ? { id: held(v.id) } : {}), name: v.id ? now(v.name, v.id) : v.name, value: v.value, sub: v.value + (v.kind === 'space' ? ' spacing' : '') + (v.own === 'tailwind' ? ' · Tailwind’s own name' : ''), count: counted(v.places, typedPlaces(v.places, v.stays)), places: v.places }))]
    .sort((a, b) => b.places - a.places)
}
/** What its revised line calls a token: the name the list right below shows for it, or showed before the edit */
export function calledIn(proposal: Pick<Proposal, 'changes' | 'revised'>, o: ColorRoles) {
  const names = new Map([...namesOf(o, proposal.revised?.previous.changes), ...namesOf(o, proposal.changes)].flatMap(item => item.id ? [[item.id, item.name] as const] : []))
  return (id: string) => names.get(id) ?? id.replaceAll('.', '-')
}
/** Text sizes, shadows and corners are cards, as many as fit in one line; every other name is a row */
export function cardsAndRows(items: NameItem[], across: number) {
  const cards = items.filter(item => cardKinds.has(item.kind)).slice(0, across)
  return { cards, rows: items.filter(item => !cards.includes(item)) }
}
const kindWords: Record<TypedKind, [string, string]> = { text: ['text size', 'text sizes'], leading: ['line height', 'line heights'], space: ['value', 'values'], corner: ['corner', 'corners'], shadow: ['shadow', 'shadows'], line: ['border', 'borders'] }
/** "7 values typed by hand get names. To change one later, edit it once and every place that uses the name follows." */
export function saidOf(o: ColorRoles, items: NameItem[], applied: boolean) {
  const all = items.length, one = all === 1, kinds = [...new Set(items.map(item => item.kind))], typed = o.roles.filter(r => r.typed).length, tailwind = o.roles.length - typed
  const gets = applied ? (one ? ' has a name now' : ' have names now') : one ? ' gets a name' : ' get names'
  const then = ' To change ' + (one ? 'it' : 'one') + ' later, edit it once and every place that uses the name follows.'
  if (all && tailwind === all) return n(all) + ' of Tailwind’s own colors' + gets + ' that say' + (one ? 's what it’s for.' : ' what they’re for.') + then
  const [single, more] = kinds.length > 1 ? ['value', 'values'] : kinds[0] === 'color' ? ['color', 'colors'] : kindWords[kinds[0] as TypedKind] ?? ['value', 'values']
  return n(all) + ' ' + (one ? single : more) + (tailwind ? '' : ' typed by hand') + gets + '.' + then
}
/** Under the title, for a cleanup nobody checked in the app. One that waits for the check, and a checked one, say nothing there */
export function noteOf(o: ColorRoles) {
  const state = o.values?.state
  return state === 'ask' || state === 'done' || state === 'edited' ? undefined : 'Declar ' + (state === 'failed' ? 'couldn’t check' : 'hasn’t checked') + ' this, so look at your app before you publish.'
}

/** A row that opens: what it says closed, and its words and list inside */
export type SaidRow = { key: string; icon: 'check' | 'eye-slash' | 'file-code'; title: string; sub: string; says?: string[]; list?: string[]; /** Its files' lines come after */ code?: true; /** Open from the start */ open?: true; lead?: true }
const them = (count: number) => count === 1 ? 'It won’t follow the name' : 'These won’t follow the names'

function checkRows(o: ColorRoles, items: NameItem[]): SaidRow[] {
  const v = o.values
  if (v?.state === 'ask') return v.tried ? [{ key: 'check', icon: 'eye-slash', title: 'Not checked', sub: 'I couldn’t check your app', says: [v.runs ? 'I tried ' + v.runs + ' in a temporary copy. Your own files didn’t change.' : 'Your own files didn’t change.'], open: true }]
    : [{ key: 'check', icon: 'eye-slash', title: 'Not checked yet', sub: 'I’d like to run a copy of your app first', says: v.runs ? [runsLine(v.runs, true)] : [], open: true }]
  if (v?.state !== 'done' || !v.proof) return []
  const { built, edited, pages, same, unseen = [] } = v.proof, missed = pages - same
  const rows: SaidRow[] = [{ key: 'check', icon: 'check', title: plural(same, 'page') + (same === 1 ? ' looks' : ' look') + ' the same' + (edited ? ', apart from your edit' : ''),
    sub: (built ? 'Your app builds, and I compared ' : 'I compared ') + (same === 1 ? 'it' : 'them') + ' before and after',
    says: [(built ? 'I built a copy of your app with its own build command, and' : 'I opened a copy of your app, and') + ' compared ' + plural(same, 'page') + ' before and after.',
      'Not checked: ' + (built ? '' : 'its build, ') + 'hover, ' + (missed > 0 ? plural(missed, 'page') + ' I couldn’t compare, ' : '') + 'and pages I didn’t open.'] }]
  if (unseen.length) {
    const seen = items.map(item => item.name).filter(name => !unseen.includes(name)), one = unseen.length === 1
    const few = seen.length > 0 && seen.length <= 2 && unseen.length > 2
    rows.push({ key: 'unseen', icon: 'eye-slash', title: plural(unseen.length, 'name') + ' didn’t show', ...(few || unseen.length <= 2 ? { lead: true } : {}),
      sub: unseen.length <= 2 ? and(unseen) : !seen.length ? 'None were on the pages I compared' : seen.length <= 2 ? 'Only ' + and(seen) + (seen.length === 1 ? ' was' : ' were') + ' on the pages I compared' : and([...unseen.slice(0, 2), n(unseen.length - 2) + ' more']),
      says: [(few ? 'The other ' + n(unseen.length) : one ? 'It' : 'They') + (one ? ' wasn’t' : ' weren’t') + ' on a page I could compare, so I haven’t checked how ' + (one ? 'it looks.' : 'they look.')],
      ...(unseen.length > 2 && seen.length > 2 ? { list: unseen } : {}) })
  }
  return rows
}

/** The stylesheet or the config that holds the names, then every other file; undone, the same files put back */
export function filesRow(o: ColorRoles, changes: Change[], applied: boolean, undone: boolean): SaidRow | undefined {
  const code = changes.flatMap(c => c.kind === 'code' && c.value ? [c] : []), homes = code.filter(c => c.id === o.config || /\.(css|scss|sass|less|pcss)$/.test(c.id)), count = code.length
  if (!count) return undefined
  const names = changes.filter(c => c.kind === 'token' && c.value).length, others = count - homes.length
  // Where the names live is one file; a second one only passes them on
  const home = homes.find(c => c.id === o.config) ?? homes[0]
  return { key: 'files', icon: 'file-code', title: plural(count, 'file') + (undone ? ' put back' : applied ? ' changed' : count === 1 ? ' changes' : ' change'), sub: undone ? 'Classes have the typed values again' : 'Classes read the names', code: true,
    list: [...homes.map(c => c.id + (c === home && names ? ', ' + plural(names, 'name') + (undone ? ' removed' : ' added') : '')),
      ...(others && homes.length ? [(others === 1 ? 'The other file ' : 'The other files ') + (undone ? (others === 1 ? 'has' : 'have') + ' the typed values again' : others === 1 ? 'uses the names' : 'use the names')] : [])] }
}

const numbers = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
/** "11px text", "3px rings", "shadow-popover shadows" */
function valueWords(v: TypedName, many: boolean) {
  const s = many ? 's' : '', noun = v.kind === 'text' ? 'text' + s : v.kind === 'space' ? 'space' + s : v.kind === 'leading' ? 'line height' + s : v.kind === 'shadow' ? 'shadow' + s : v.kind === 'corner' ? 'corner' + s : /^ring/.test(v.name) ? 'ring' + s : /^outline/.test(v.name) ? 'outline' + s : 'border' + s
  return (v.kind === 'shadow' ? v.name : v.value) + ' ' + noun
}
const fileOf = (place: string) => place.replace(/:\d+$/, '')
/** "in the accordion, checkbox and tabs" when they are all components, else the files by name, or how many */
function whereWords(files: string[]) {
  if (files.length > 5) return 'in ' + n(files.length) + ' files'
  const part = files.map(f => /(?:^|\/)components\/(?:.*\/)?([a-z][a-z0-9-]*)\.\w+$/.exec(f)?.[1].replaceAll('-', ' '))
  return part.every(Boolean) ? 'in the ' + and(part as string[]) : 'in ' + and([...shortNames(files).values()])
}
/** "One 11px text is in plain text that I don’t read as classes." One sentence for each value and reason, the most places first */
export function staysWords(names: TypedName[]) {
  const said = names.flatMap(v => { const plain = (v.stays ?? []).filter(s => s.why === 'unread').flatMap(s => s.places), rest = (v.stays ?? []).filter(s => s.why !== 'unread').flatMap(s => s.places)
    const say = (places: string[], where: string) => (numbers[places.length] ?? n(places.length)) + ' ' + valueWords(v, places.length > 1) + (places.length === 1 ? ' is ' : ' are ') + where + '.'
    return [...(plain.length ? [{ places: plain, text: say(plain, 'in plain text that I don’t read as classes') }] : []), ...(rest.length ? [{ places: rest, text: say(rest, whereWords([...new Set(rest.map(fileOf))])) }] : [])] })
  const shown = said.length > 4 ? [...said].sort((a, b) => b.places.length - a.places.length).slice(0, 3) : said, hidden = said.filter(s => !shown.includes(s)).flatMap(s => s.places)
  return [...shown.map(s => s.text), ...(hidden.length ? [plural(hidden.length, 'more place') + (hidden.length === 1 ? ' is ' : ' are ') + whereWords([...new Set(hidden.map(fileOf))]) + '.'] : [])].join(' ')
}
const grown: Record<TypedKind, string> = { text: 'text sizes', leading: 'line heights', space: 'spacing', corner: 'corners', shadow: 'shadows', line: 'borders' }
/** "Corners and spacing are among them, because …": the kinds that stay typed in an app whose sizes grow with the screen */
function growsLine(kinds: TypedKind[]) {
  const all = and(kinds.filter(kind => kind !== 'leading').sort((a, b) => Number(a === 'space') - Number(b === 'space')).map(kind => grown[kind]))
  return all && all[0].toUpperCase() + all.slice(1) + (all === 'spacing' ? ' is' : ' are') + ' among them, because your app’s sizes grow on wide screens and these don’t.'
}

/** What the names don't reach, and what got none */
export function stayRows(o: ColorRoles): SaidRow[] {
  const values = o.values && o.values.state !== 'later' && o.values.state !== 'failed' ? o.values : undefined, names = values?.names ?? []
  const sizes = sum(names.flatMap(v => (v.stays ?? []).map(s => s.places.length))), colors = sum((o.rest ?? []).flatMap(r => r.files.map(f => f.places))), places = sizes + colors
  const left = (o.left ?? 0) + (values?.left ?? 0), rows: SaidRow[] = []
  const why = [...((values?.other ?? 0) * 2 > left ? ['mostly widths, heights and letter spacing, or values used fewer than 3 times'] : [])], grows = growsLine([...(values?.grows ?? [])])
  if (places) rows.push({ key: 'places', icon: 'eye-slash', title: plural(places, 'place') + (sizes ? places === 1 ? ' stays typed' : ' stay typed' : places === 1 ? ' keeps the old color' : ' keep the old color'), sub: them(places),
    says: [[staysWords(names), 'If you change ' + (places === 1 ? 'it' : 'one of these ' + (!sizes ? 'colors' : colors || names.some(v => v.kind === 'shadow' && v.stays) ? 'values' : 'sizes')) + ' later, change ' + (places === 1 ? 'this place' : 'those places') + ' too.'].filter(Boolean).join(' '),
      ...(sizes && left ? ['Another ' + plural(left, 'value') + (left === 1 ? ' stays typed' : ' stay typed') + (why.length ? ': ' + why[0] : '') + '.' + (grows ? ' ' + grows : '')] : [])],
    ...(colors ? { list: restLines(o.rest)!.files } : {}) })
  if (left && !sizes) rows.push({ key: 'left', icon: 'eye-slash', title: plural(left, values ? 'value' : 'color') + (left === 1 ? ' stays typed' : ' stay typed'), sub: them(left), says: [...(why.length ? ['They’re ' + why[0] + '.'] : []), ...(grows ? [grows] : [])] })
  // Found, and not checkable here: they would have names if a copy of the app could run
  if (o.held) { const all = o.held.names.length, most = [...o.held.names].sort((a, b) => b.places - a.places)[0]
    rows.push({ key: 'held', icon: 'eye-slash', title: plural(all, 'more value') + (all === 1 ? ' could get a name' : ' could get names'), sub: 'I couldn’t check ' + (all === 1 ? 'it' : 'them') + ' here', open: true, says: [(all === 1 ? 'It’s ' : 'They’re ') + 'typed by hand too' + (all === 1 ? ': ' : ', like ') + valueSaid(most) + ' in ' + plural(most.places, 'place') + '. ' + (all === 1 ? 'It stays as it is' : 'They stay as they are') + ', because ' + o.held.why + '.'] }) }
  const reasons = o.leftBy ? leftReasons(o.leftBy) : o.jobs ? leftReasons({ jobs: o.jobs }) : [], kept = sum(reasons.map(r => r.count))
  if (kept) rows.push({ key: 'kept', icon: 'eye-slash', title: plural(kept, 'color') + (kept === 1 ? ' stays as it is' : ' stay as they are'),
    sub: reasons.length > 1 ? reasons.map(r => n(r.count) + ' ' + r.text).join(', ') : (kept === 1 ? 'It ' : 'They ') + reasons[0].text + (reasons[0].jobs ? ' in different places' : '') })
  return rows
}

/** Every row of the page, in its order. While it waits for the check the files aren't known yet: the values join the change after it */
export function rowsOf(o: ColorRoles, items: NameItem[], changes: Change[], applied: boolean, undone: boolean): SaidRow[] {
  const files = o.values?.state === 'ask' ? undefined : filesRow(o, changes, applied, undone)
  return undone ? files ? [files] : [] : [...checkRows(o, items), ...(files ? [files] : []), ...stayRows(o)]
}
