import test from 'node:test'
import assert from 'node:assert/strict'
import type { PartOrigin, PartProof } from '../shared/part-change.ts'
import type { Proposal } from '../shared/system.ts'
import { cardPicture, kindTiles, linesLine, partAsks, partExplains, partFiles, partFilesRow, partIntro, partLine, partRows, partStep, partUnchecked, partWhereRow, placesLine, shortNames, undoneLine, unseenPlaces } from '../src/app/part-words.ts'

// D146 (sc-clean-group-ask, -change, -applied, -undone): the words and counts of a component cleanup's page
const place = (file: string, line: number, more: Partial<PartOrigin['places'][number]> = {}) => ({ file, line, look: '', says: 'Try again', does: '', ...more })
const proof = (more: Partial<PartProof> = {}): PartProof => ({ places: 6, built: true, pages: ['/', '/a', '/b'], modes: ['Light', 'Dark'], seen: [1, 2, 3, 4, 5, 6], pictures: [], ...more })
const part = (more: Partial<PartOrigin> = {}): PartOrigin => ({ kind: 'part', title: 'Error message', name: 'ErrorMessage', file: 'components/ui/error-message.tsx', ask: { title: 'Error message', name: 'ErrorMessage', looks: [] },
  places: [place('a.tsx', 611), place('a.tsx', 601), place('b.tsx', 4), place('b.tsx', 9), place('c.tsx', 1), place('c.tsx', 2)], ...more })
const said = (p: PartOrigin) => partRows(p).map(r => [r.title, r.sub, ...(r.says ?? []), ...(r.list ?? [])].join(' | '))

test('places and files are counted, and a file names its lines in order', () => {
  assert.equal(placesLine(part()), '6 places in 3 files')
  assert.equal(placesLine(part({ places: [place('a.tsx', 1)] })), '1 place in 1 file')
  assert.deepEqual(partFiles(part().places).map(f => f.file + ' ' + linesLine(f.lines)), ['a.tsx lines 601 and 611', 'b.tsx lines 4 and 9', 'c.tsx lines 1 and 2'])
  assert.equal(linesLine([7]), 'line 7')
  assert.equal(linesLine([1, 2, 3]), 'lines 1, 2 and 3')
})

test('the sentence: one component, its looks when it has more than one, and past tense once applied', () => {
  assert.equal(partLine(part(), false), 'All 6 become one component called ErrorMessage. Each keeps its own text, clicks and links.')
  assert.equal(partLine(part(), true), 'All 6 are now one component called ErrorMessage. Each keeps its own text, clicks and links.')
  const looks = part({ places: part().places.map((p, i) => ({ ...p, look: i < 4 ? 'muted' : 'strong' })) })
  assert.equal(partLine(looks, false), 'All 6 become one component called ErrorMessage, with 2 looks: muted and strong. Each keeps its own text, clicks and links.')
  assert.equal(undoneLine(4, false), 'Your 4 files are back as they were. Nothing was published.')
  assert.equal(undoneLine(1, true), 'Your file is back as it was.')
})

const same = 'Your app works the same | It builds, and clicks, links, labels and conditions are the same | I built a copy of your app with its own build command. Clicks, links, labels and conditions are the same in all 6 places. | '
test('what was checked: how it looks counts the places that showed, never the pages', () => {
  assert.deepEqual(said(part({ proof: proof() })), [same + 'All 6 places showed on the 3 pages I compared, in Light and Dark. They look the same. | Not checked: hover, and other browsers.'])
  assert.deepEqual(unseenPlaces(part({ proof: proof() })), [])
  assert.deepEqual(said(part({ proof: proof({ seen: [1], pages: ['/'], modes: ['Light'] }) }))[0], same + '1 of the 6 places showed on the 1 page I compared, in Light. It looks the same. | Not checked: hover, and other browsers.')
  // sc-clean-group-run: it waits for the person's OK, and says what it would run
  assert.deepEqual(partRows(part(), 'npm run build and npm run dev').map(r => [r.title, r.sub, r.says, r.open]), [['Not checked yet', 'I’d like to run a copy of your app first', ['To check that nothing breaks, I’ll run npm run build and npm run dev in a temporary copy. Your own files don’t change, and both stop when I’m done.'], true]])
})

test('a place that never showed is counted and named, and never reads as checked', () => {
  const some = said(part({ proof: proof({ built: undefined, typed: true, seen: [1, 2, 4, 6] }) }))
  assert.equal(some[0], 'Your app works the same | Your types check, and clicks, links, labels and conditions are the same | I checked the types in a copy of your app: nothing new is wrong. Clicks, links, labels and conditions are the same in all 6 places. | 4 of the 6 places showed on the 3 pages I compared, in Light and Dark. They look the same. | Not checked: its build, hover, and other browsers.')
  assert.equal(some[1], '2 places not compared | They didn’t show on the pages I opened | b.tsx:4 | c.tsx:1')
  const none = said(part({ proof: proof({ seen: [] }) }))
  assert.match(none[0], / \| None of the 6 places showed on the 3 pages I compared, in Light and Dark\. \| Not checked/)
  assert.match(none[1], /^6 places not compared/)
  const unopened = said(part({ proof: proof({ pages: [], modes: [], seen: [] }) }))
  assert.match(unopened[0], /I haven’t compared how it looks on a page\./); assert.match(unopened[1], /They didn’t show on a page I could compare/)
})

test('the files are one row in every state, the new one first', () => {
  const files = [{ id: 'components/ui/error-message.tsx', made: true }, ...['a.tsx', 'b.tsx', 'c.tsx'].map(id => ({ id, made: false }))], row = (state?: 'applied' | 'undone') => { const r = partFilesRow(part(), files, state); return [r.title, r.sub, r.list[0], r.list[1]] }
  assert.deepEqual(row(), ['4 files change', 'One new, 3 use it', 'components/ui/error-message.tsx, new', 'a.tsx, 2 places'])
  assert.deepEqual(row('applied').slice(0, 2), ['4 files changed', 'One new, 3 use it'])
  assert.deepEqual(row('undone'), ['4 files put back', 'Each place has its own copy again', 'components/ui/error-message.tsx, removed', 'a.tsx, 2 places'])
})

test('the question says what the places share, and what each answer does', () => {
  assert.equal(partIntro(part({ question: { kinds: [] } })), 'They look the same, but they don’t do the same thing.')
  assert.equal(partIntro(part({ question: { kinds: [], about: 'In 6 places, your app cuts off a long name.' } })), 'In 6 places, your app cuts off a long name.')
  assert.equal(partExplains(part()), 'If they are, I’ll make one component for all 6. If you’re not sure, keep them separate: nothing changes.')
  const where = partWhereRow(part()); assert.deepEqual([where.title, where.list[0]], ['6 places in 3 files', 'a.tsx, lines 601 and 611'])
})

test('a next step answers a change, and a change with no question and no check is still waiting', () => {
  assert.deepEqual(['part-same:x', 'part-separate:x', 'part-check:x', 'review:x'].map(partStep), [{ answer: 'same', id: 'x' }, { answer: 'separate', id: 'x' }, { answer: 'check', id: 'x' }, undefined])
  assert.deepEqual([part(), part({ question: { kinds: [] } }), part({ proof: proof() })].map(origin => partUnchecked({ status: 'pending', origin })), [true, false, false])
  assert.equal(partUnchecked({ status: 'rejected', origin: part() }), false)
})

test('a question’s tiles show the look’s picture, else the words of one copy, never code', () => {
  const kinds = [{ what: 'Button', places: 3, does: 'Opens sign-in' }, { what: 'Link', places: 3, does: 'Opens your home page' }]
  const shot = { look: '', before: 'part-1-0-before.png', after: 'part-1-0-after.png' }
  assert.deepEqual(kindTiles(part({ question: { kinds }, proof: proof({ pictures: [shot] }) })).map(t => t.picture), [shot, shot])
  assert.deepEqual(kindTiles(part({ question: { kinds } })).map(t => t.says), ['Try again', 'Try again'])
  const looks = part({ question: { kinds }, places: part().places.map((p, i) => ({ ...p, look: i < 3 ? 'solid' : 'plain', says: i < 3 ? 'Sign in' : 'Home' })) })
  assert.deepEqual(kindTiles(looks).map(t => t.says), ['Sign in', 'Home'])
  assert.deepEqual(kindTiles({ ...looks, proof: proof({ pictures: [{ ...shot, look: 'plain' }] }) }).map(t => t.picture?.look), [undefined, 'plain'])
  assert.deepEqual(kindTiles(part({ question: { kinds }, places: part().places.map(p => ({ ...p, says: '{error}' })) })).map(t => t.says), ['Button', 'Link'])
})

test('the question is open only while the change waits for it', () => {
  const change = (status: Proposal['status'], question?: PartOrigin['question']) => partAsks({ status, origin: part({ question }) })
  assert.deepEqual([change('pending', { kinds: [] }), change('pending'), change('rejected', { kinds: [] }), partAsks(undefined), partAsks({ status: 'pending' })], [true, false, false, false, false])
})

test('a file reads by its name, with its folder when the name says nothing or two share it', () => {
  assert.deepEqual([...shortNames(['src/a/Card.tsx', 'src/b/Card.tsx', 'src/b/List.tsx', 'app/orders/page.tsx', 'x.tsx']).values()], ['a/Card.tsx', 'b/Card.tsx', 'List.tsx', 'orders/page.tsx', 'x.tsx'])
})

test('the new component’s card shows the app’s own Dark in Dark, or the one picture there is', () => {
  const one = { look: '', before: 'b.png', after: 'a.png' }, both = { ...one, dark: 'a-dark.png' }
  assert.deepEqual([cardPicture(both, false), cardPicture(both, true)], ['a.png', 'a-dark.png'])
  assert.deepEqual([cardPicture(one, false), cardPicture(one, true)], ['a.png', 'a.png'], 'checked before, or its Dark couldn’t be taken')
  assert.equal(cardPicture({ ...one, after: '' }, true), 'b.png')
})
