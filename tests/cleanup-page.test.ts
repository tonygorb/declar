import test from 'node:test'
import assert from 'node:assert/strict'
import type { ColorRoles, TypedName, TypedValues } from '../shared/color-roles.ts'
import { placesNamed } from '../shared/color-roles.ts'
import type { Change } from '../shared/system.ts'
import { calledIn, cardsAndRows, filesRow, namesOf, noteOf, rowsOf, saidOf, staysWords } from '../src/app/cleanup-words.ts'

// The words and counts of a cleanup's page (sc-clean-change and the pages that follow it)
const name = (kind: TypedName['kind'], name: string, value: string, places: number, more: Partial<TypedName> = {}): TypedName => ({ kind, name, value, places, id: name.replace('-', '.'), ...more })
const values = (names: TypedName[], more: Partial<TypedValues> = {}): TypedValues => ({ names, left: 0, runs: 'npm run build and npm run dev', state: 'done', proof: { built: true, pages: 6, same: 6 }, ...more })
const cleanup = (more: Partial<ColorRoles> = {}): ColorRoles => ({ kind: 'color-roles', roles: [], questions: [], stay: [], clean: true, ...more })
const role = (value: string, classes: number, more: object = {}) => ({ name: 'color.' + value.replace('#', 'c'), value, uses: 'Links', classes, css: '#000000', ...more })
const text = [name('text', 'text-2xs', '11px', 60, { stays: [{ why: 'unread', places: ['src/a.tsx:3'] }] }), name('text', 'text-3xs', '10px', 19)]
const code = (id: string): Change => ({ kind: 'code', id, value: { edits: [] } }) as unknown as Change, token = (id: string): Change => ({ kind: 'token', id, value: { type: 'dimension', value: '1px' } }) as unknown as Change
const rows = (o: ColorRoles, changes: Change[] = [], applied = false, undone = false) => rowsOf(o, namesOf(o, changes), changes, applied, undone)

test('the sentence names what the values are, only calls them typed when all are, and is past tense once applied', () => {
  const say = (o: ColorRoles, applied = false) => saidOf(o, namesOf(o), applied), then = ' To change one later, edit it once and every place that uses the name follows.'
  assert.equal(say(cleanup({ values: values([...text, name('corner', 'rounded-2sm', '6px', 5)]) })), '3 values typed by hand get names.' + then)
  assert.equal(say(cleanup({ values: values(text) })), '2 text sizes typed by hand get names.' + then)
  assert.equal(say(cleanup({ values: values(text) }), true), '2 text sizes typed by hand have names now.' + then)
  assert.equal(say(cleanup({ roles: [role('#111', 4, { typed: true }), role('#222', 4, { typed: true })] })), '2 colors typed by hand get names.' + then)
  assert.equal(say(cleanup({ roles: [role('red-500', 4), role('blue-500', 4)] })), '2 of Tailwind’s own colors get names that say what they’re for.' + then)
  assert.equal(say(cleanup({ roles: [role('red-500', 4), role('#222', 4, { typed: true })] })), '2 colors get names.' + then)
  assert.equal(say(cleanup({ values: values([text[1]]) })), '1 text size typed by hand gets a name. To change it later, edit it once and every place that uses the name follows.')
})

test('each name says how many of its places it reaches, the most used first; sizes, corners and shadows are cards', () => {
  const o = cleanup({ roles: [role('#111', 30, { typed: true })], rest: [{ value: '#111', files: [{ path: 'src/m.ts', places: 2 }] }], values: values([...text, name('line', 'ring-3', '3px', 5, { own: 'tailwind' }), name('space', 'p-0.75', '3px', 4, { own: 'tailwind' })]) }), items = namesOf(o)
  assert.deepEqual(items.map(i => i.count), ['60 of 61 places', '30 of 32 places', '19 places', '5 places', '4 places'])
  assert.deepEqual(items.slice(3).map(i => i.sub), ['3px · Tailwind’s own name', '3px spacing · Tailwind’s own name'])
  assert.deepEqual(cardsAndRows(items, 3).cards.map(i => i.name), ['text-2xs', 'text-3xs']); assert.equal(cardsAndRows(items, 1).rows.length, 4)
  assert.equal(placesNamed(o), 118)
})

test('values nobody could check are not in the change, so they are not on its page', () => {
  for (const state of ['later', 'failed'] as const) assert.equal(namesOf(cleanup({ roles: [role('#111', 3)], values: values(text, { state }) })).length, 1)
  assert.equal(noteOf(cleanup({ values: values(text, { state: 'failed' }) })), 'Declar couldn’t check this, so look at your app before you publish.')
  assert.equal(noteOf(cleanup({ values: values(text, { state: 'later' }) })), 'Declar hasn’t checked this, so look at your app before you publish.')
  assert.equal(noteOf(cleanup({ values: values(text) })), undefined)
})

test('a name changed by hand since is shown by the name it has now', () => {
  const o = cleanup({ values: values(text, { state: 'edited' }) })
  assert.deepEqual(namesOf(o, [token('text.tiny'), token('text.3xs')]).map(i => i.name), ['text-tiny', 'text-3xs'])
})

test('the check row says what was compared, and never more', () => {
  const first = (more: Partial<TypedValues>) => { const r = rows(cleanup({ values: values(text, more) }))[0]; return [r.title, r.sub, ...(r.says ?? [])] }
  assert.deepEqual(first({}), ['6 pages look the same', 'Your app builds, and I compared them before and after', 'I built a copy of your app with its own build command, and compared 6 pages before and after.', 'Not checked: hover, and pages I didn’t open.'])
  assert.equal(first({ proof: { built: true, edited: true, pages: 6, same: 6 } })[0], '6 pages look the same, apart from your edit')
  const less = first({ proof: { pages: 2, same: 1 } })
  assert.equal(less[0], '1 page looks the same'); assert.equal(less[3], 'Not checked: its build, hover, 1 page I couldn’t compare, and pages I didn’t open.'); assert.ok(!/builds|build command/.test(less.join(' ')))
  assert.deepEqual(first({ state: 'ask', runs: 'npm run build and npm run dev' }).slice(0, 2), ['Not checked yet', 'I’d like to run a copy of your app first'])
  assert.deepEqual(first({ state: 'ask', tried: true, runs: 'npm run build and npm run dev' }), ['Not checked', 'I couldn’t check your app', 'I tried npm run build and npm run dev in a temporary copy. Your own files didn’t change.'])
})

test('names that didn’t show are counted, and said by the shorter list', () => {
  const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n, i) => name('text', 'text-' + n, i + 1 + 'px', 9 - i))
  const row = (unseen: string[]) => { const r = rows(cleanup({ values: values(many, { proof: { built: true, pages: 6, same: 6, unseen } }) }))[1]; return [r.title, r.sub, r.says![0]] }
  assert.deepEqual(row(many.slice(1).map(n => n.name)), ['6 names didn’t show', 'Only text-a was on the pages I compared', 'The other 6 weren’t on a page I could compare, so I haven’t checked how they look.'])
  assert.deepEqual(row(['text-a', 'text-b']), ['2 names didn’t show', 'text-a and text-b', 'They weren’t on a page I could compare, so I haven’t checked how they look.'])
  assert.deepEqual(row(['text-a']), ['1 name didn’t show', 'text-a', 'It wasn’t on a page I could compare, so I haven’t checked how it looks.'])
})

test('the files are one row: where the names live, then the others; undone, the same files put back', () => {
  const o = cleanup({ values: values(text) }), changes = [token('text.2xs'), token('text.3xs'), code('src/a.tsx'), code('src/app/globals.css'), code('src/b.tsx')]
  const row = (applied: boolean, undone: boolean) => { const r = filesRow(o, changes, applied, undone)!; return [r.title, r.sub, ...r.list!] }
  assert.deepEqual(row(false, false), ['3 files change', 'Classes read the names', 'src/app/globals.css, 2 names added', 'The other files use the names'])
  assert.equal(row(true, false)[0], '3 files changed')
  assert.deepEqual(row(true, true), ['3 files put back', 'Classes have the typed values again', 'src/app/globals.css, 2 names removed', 'The other files have the typed values again'])
  assert.deepEqual(rows(o, changes, true, true).map(r => r.key), ['files'])
  // Before the check the change holds its colors alone, so its files can't be counted yet
  assert.deepEqual(rows(cleanup({ values: values(text, { state: 'ask' }) }), changes).map(r => r.key), ['check', 'places'])
})

test('places a name doesn’t reach are said with their reason, and what to do', () => {
  assert.equal(staysWords(text), 'One 11px text is in plain text that I don’t read as classes.')
  assert.equal(staysWords([name('line', 'ring-3', '3px', 5, { stays: [{ why: 'joined', places: ['src/components/ui/accordion.tsx:2', 'src/components/ui/tabs.tsx:4', 'src/components/ui/tabs.tsx:9'] }] })]), 'Three 3px rings are in the accordion and tabs.')
  const row = rows(cleanup({ values: values(text, { left: 40, other: 30 }) })).at(-1)!
  assert.deepEqual([row.title, row.sub], ['1 place stays typed', 'It won’t follow the name'])
  assert.deepEqual(row.says, ['One 11px text is in plain text that I don’t read as classes. If you change it later, change this place too.', 'Another 40 values stay typed: mostly widths, heights and letter spacing, or values used fewer than 3 times.'])
  // Said only where it is so in this app
  assert.ok(!/mostly/.test(rows(cleanup({ values: values(text, { left: 40, other: 3 }) })).at(-1)!.says!.join(' ')))
  const colors = rows(cleanup({ roles: [role('#111', 9, { typed: true })], rest: [{ value: '#111', files: [{ path: 'src/index.css', places: 3 }, { path: 'src/m.ts', places: 4 }] }] })).at(-1)!
  assert.equal(colors.title, '7 places keep the old color'); assert.deepEqual([...colors.list!].sort(), ['src/index.css, 3 places', 'src/m.ts, 4 places'])
})

test('colors that were left say why, in one row', () => {
  const row = (more: Partial<ColorRoles>) => { const r = rows(cleanup({ roles: [role('red-500', 4)], ...more })).at(-1)!; return [r.title, r.sub] }
  assert.deepEqual(row({ jobs: 5 }), ['5 colors stay as they are', 'They do different jobs in different places'])
  assert.deepEqual(row({ leftBy: { jobs: 17, mode: 7 } }), ['24 colors stay as they are', '17 do different jobs, 7 show only in Light or only in Dark'])
  assert.deepEqual(row({ left: 304 }), ['304 colors stay typed', 'These won’t follow the names'])
})

test('a color renamed after the draft is listed by its new name, also when a Tailwind 3 config holds it', () => {
  const listed = (name: string, id: string | undefined, now: string) => namesOf(cleanup({ roles: [{ ...role('#0a0', 4, { typed: true }), name, ...(id ? { id } : {}) }] }), [token(now)])[0].name
  assert.equal(listed('editor-green', 'color.editor-green', 'color.editor-success'), 'editor-success')
  assert.equal(listed('brand', 'color.brand', 'color.accent'), 'accent')
  assert.equal(listed('editor-green', undefined, 'editor-success'), 'editor-success')
  assert.equal(listed('editor-green', 'color.editor-green', 'color.editor-green'), 'editor-green')
})

test('an edited cleanup’s revised line calls a name what the list below it does', () => {
  const o = cleanup({ roles: [{ ...role('#0a0', 4, { typed: true }), name: 'editor-green', id: 'color.editor-green' }], values: values([text[0], name('corner', 'rounded-2sm', '6px', 5, { id: 'radius.2sm' })], { state: 'edited' }) })
  const drafted = ['color.editor-green', 'text.2xs', 'radius.2sm']
  for (const [from, to, was, is] of [['text.2xs', 'text.tiny', 'text-2xs', 'text-tiny'], ['radius.2sm', 'radius.small', 'rounded-2sm', 'rounded-small'], ['color.editor-green', 'color.editor-success', 'editor-green', 'editor-success']]) {
    const changes = drafted.map(id => token(id === from ? to : id)), called = calledIn({ changes, revised: { previous: { changes: drafted.map(token) } } } as unknown as Parameters<typeof calledIn>[0], o)
    assert.deepEqual([called(from), called(to)], [was, is])
    assert.ok(namesOf(o, changes).some(item => item.name === called(to)), to + ' is in the list by that name')
  }
})
