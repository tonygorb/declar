import test from 'node:test'
import assert from 'node:assert/strict'
import type { PartOrigin, PartProof } from '../shared/part-change.ts'
import type { Proposal } from '../shared/system.ts'
import { checkedRows, kindTiles, linesLine, partAsks, partFiles, partLine, partStep, partUnchecked, placesLine, shortNames, undoneLine, unseenPlaces } from '../src/app/part-words.ts'

// D146 (sc-clean-group-ask, -change, -applied, -undone): the words and counts of a component cleanup's page
const place = (file: string, line: number, more: Partial<PartOrigin['places'][number]> = {}) => ({ file, line, look: '', says: 'Try again', does: '', ...more })
const proof = (more: Partial<PartProof> = {}): PartProof => ({ places: 6, built: true, pages: ['/', '/a', '/b'], modes: ['Light', 'Dark'], seen: [1, 2, 3, 4, 5, 6], pictures: [], ...more })
const part = (more: Partial<PartOrigin> = {}): PartOrigin => ({ kind: 'part', title: 'Error message', name: 'ErrorMessage', file: 'components/ui/error-message.tsx', ask: { title: 'Error message', name: 'ErrorMessage', looks: [] },
  places: [place('a.tsx', 611), place('a.tsx', 601), place('b.tsx', 4), place('b.tsx', 9), place('c.tsx', 1), place('c.tsx', 2)], ...more })
const said = (p: PartOrigin) => checkedRows(p).map(r => [r.name, r.what, r.result].filter(Boolean).join(' · '))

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

const works = 'Works the same · clicks, links, labels and conditions · 6 of 6', builds = 'Your app builds · with its own build command · Yes'
test('what was checked: how it looks counts the places that showed, never the pages', () => {
  assert.deepEqual(said(part({ proof: proof() })), [works, builds, 'Looks the same · the places that showed on the 3 pages I opened, in Light and Dark · 6 of 6', 'Not checked · hover, and other browsers'])
  assert.deepEqual(unseenPlaces(part({ proof: proof() })), [])
  assert.deepEqual(said(part()), [])
})

test('a place that never showed is counted first and named, and never reads as checked', () => {
  const some = part({ proof: proof({ built: undefined, typed: true, pages: ['/'], modes: ['Light'], seen: [1, 2, 4, 6] }) })
  assert.deepEqual(said(some), [works, 'Your types check · nothing new is wrong · Yes', 'Looks the same · the places that showed on the 1 page I opened, in Light · 4 of 6',
    'Not checked · 2 places that didn’t show on that page, its build, hover, and other browsers'])
  assert.deepEqual(checkedRows(some).at(-1)!.places, ['b.tsx:4', 'c.tsx:1'])
  const none = part({ proof: proof({ seen: [] }) })
  assert.deepEqual(said(none), [works, builds, 'Looks the same · none of them showed on the 3 pages I opened · Not checked', 'Not checked · 6 places that didn’t show on those pages, hover, and other browsers'])
  assert.deepEqual(checkedRows(none).map(r => !!r.missed), [false, false, true, true])
  assert.equal(checkedRows(none).at(-1)!.places!.length, 6)
  assert.equal(said(part({ proof: proof({ pages: [], modes: [], seen: [] }) })).at(-1), 'Not checked · how 6 places look, hover, and other browsers')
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
  assert.deepEqual(kindTiles(part({ question: { kinds }, places: part().places.map(p => ({ ...p, says: '{error}' })) })).map(t => t.says), ['Error message', 'Error message'])
})

test('the question is open only while the change waits for it', () => {
  const change = (status: Proposal['status'], question?: PartOrigin['question']) => partAsks({ status, origin: part({ question }) })
  assert.deepEqual([change('pending', { kinds: [] }), change('pending'), change('rejected', { kinds: [] }), partAsks(undefined), partAsks({ status: 'pending' })], [true, false, false, false, false])
})

test('a file reads by its name, with its folder when the name says nothing or two share it', () => {
  assert.deepEqual([...shortNames(['src/a/Card.tsx', 'src/b/Card.tsx', 'src/b/List.tsx', 'app/orders/page.tsx', 'x.tsx']).values()], ['a/Card.tsx', 'b/Card.tsx', 'List.tsx', 'orders/page.tsx', 'x.tsx'])
})
