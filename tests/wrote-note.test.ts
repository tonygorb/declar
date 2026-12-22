import { test } from 'node:test'
import assert from 'node:assert/strict'
import { wroteNote } from '../src/app/model.ts'

// D126 C1 (sc-d126-c1-applied): an applied change names the app files it wrote
test('an applied change names the stylesheet first, then counts the rest', () => {
  const changes = [{ kind: 'token', id: 'brand' }]
  const writeBack = ['app/page.tsx', 'app/globals.css', ...Array.from({ length: 12 }, (_, i) => 'app/p' + i + '.tsx')].map(path => ({ path }))
  assert.equal(wroteNote({ status: 'applied', changes, writeBack }), 'Wrote app/globals.css and 13 files. Your app shows it now. Declar didn’t build it or compare its screens, so look at it before you publish.')
  assert.equal(wroteNote({ status: 'applied', changes, writeBack: [{ path: 'app/globals.css' }, { path: 'app/page.tsx' }] }), 'Wrote app/globals.css and app/page.tsx. Your app shows it now. Declar didn’t build it or compare its screens, so look at it before you publish.')
})

test('a change that wrote no app file says so; pending or published changes say nothing', () => {
  assert.equal(wroteNote({ status: 'applied', changes: [{ kind: 'token', id: 'brand' }] }), 'Wrote .declar/system.json. Your app’s code isn’t touched; Publish sends it for review.')
  assert.equal(wroteNote({ status: 'pending', changes: [] }), undefined)
  assert.equal(wroteNote({ status: 'pending', changes: [{ kind: 'code', id: 'a.css' }] }), 'Apply edits 1 file in your app. Declar doesn’t build it or compare its screens, so look at it before you publish.')
  assert.equal(wroteNote({ status: 'applied', published: { number: 3 }, changes: [] }), undefined)
})
