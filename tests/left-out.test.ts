// The pages a capture left out: counted once, each reason in one sentence, and a request that is safe to hand to an agent (24 Dec)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pageName } from '../server/adopt.ts'
import { pagePath } from '../server/capture.ts'
import { unreadOf } from '../server/standard.ts'
import { addressName, afterSignIn, leftOut, noPicture, skippedIn, withoutSecrets, type LeftOutCapture } from '../shared/left-out.ts'

let n = 0
const page = (name: string, status: 'done' | 'failed', more: Partial<LeftOutCapture> = {}): LeftOutCapture => ({ id: 'p' + n++, name, path: '/' + name.toLowerCase(), status, ...more })

test('nothing left out says nothing, and a page is counted once whatever its modes', () => {
  const home = page('Home', 'done')
  assert.equal(leftOut([home, { ...home, id: 'dark' }], 'Claude Code'), undefined)
  // Captured in Light, not in Dark: the page is captured
  assert.equal(leftOut([home, { ...home, id: 'dark', status: 'failed', error: 'x' }], 'Claude Code'), undefined)
})

test('the approved words: sign-ins first, then the page with an error and its request', () => {
  const signin = ['Dashboard', 'Security', 'Activity', 'Team'].map(name => page(name, 'failed', { why: 'signin', error: 'Needs a sign-in' }))
  const left = leftOut([page('Home', 'done'), page('Sign in', 'done'), page('Sign up', 'done'), ...signin,
    page('Pricing', 'failed', { why: 'error', error: 'This page shows an error', detail: 'Error: Invalid API Key', from: 'app/pricing/page.tsx' })], 'Claude Code')!
  assert.equal(left.first, 'I captured 3 of your 8 pages. 4 of the others need a sign-in.')
  assert.equal(left.then, 'Pricing shows an error, so I left it out. Claude Code may be able to fix this in your code. Copy the request, paste it there, then check again.')
  assert.match(left.request!, /\/pricing \(app\/pricing\/page\.tsx\): Error: Invalid API Key/)
  assert.match(left.request!, /don’t turn off or weaken the sign-in/)
  // A page that waits for a sign-in is never in a request
  assert.doesNotMatch(left.request!, /dashboard|security|team/)
  assert.equal(left.retry.length, 1)
})

test('a page that needs a real address or a sign-in has no request and nothing to try again', () => {
  const left = leftOut([page('Home', 'done'), page('Blog', 'failed', { path: '/blog/:slug', why: 'address', error: 'Needs a real address' })], 'Codex')!
  assert.equal(left.then, '/blog/[slug] needs a real address. Use Add screen to add one.')
  assert.equal(left.request, undefined)
  assert.deepEqual(left.retry, [])
  assert.equal(addressName('/docs/*'), '/docs/[...]')
})

test('a slow page can be tried again, without a request', () => {
  const left = leftOut([page('Home', 'done'), page('Library', 'failed', { error: 'Still loading after 30s' })], 'Codex')!
  assert.equal(left.then, 'Library was still loading after 30 seconds, so I left it out.')
  assert.equal(left.request, undefined)
  assert.equal(left.retry.length, 1)
})

test('a path never names another site', () => {
  for (const address of ['http://localhost:3000//other.site/x', 'http://localhost:3000/\\\\other.site/x']) assert.equal(new URL(pagePath(new URL(address)), 'http://localhost:3000').origin, 'http://localhost:3000')
})

test('component files Declar cannot read yet are counted, pages and layouts are not', () => {
  assert.deepEqual(unreadOf([{ path: 'src/components/ui/button.tsx' }]), {})
  assert.deepEqual(unreadOf(['src/components/Hero.astro', 'src/components/Nav.astro', 'src/pages/index.astro', 'src/layouts/Base.astro', 'src/components/Menu.tsx'].map(path => ({ path }))), { unread: { files: 2, kinds: ['Astro'], all: 3 } })
})

test('a page is named by what it is, not by the words of a link that happens to lead there', () => {
  assert.equal(pageName('Login', '/app', { title: 'Studio — Acme', heading: 'Good morning, Anaya.' }, ['Home', 'Login']), 'Studio')
  assert.equal(pageName('Only in this browser', '/settings/data', { title: 'App', heading: 'Data and backups' }, []), 'Data and backups')
  assert.equal(pageName('Book Demo', '/signup', { title: 'Start your studio — Acme', heading: 'Your studio, fully operational.' }, []), 'Signup')
  // A menu's own words stay when the page or its address says them too
  assert.equal(pageName('AI Analytics', '/app/analytics', { title: 'Studio — Acme', heading: 'Analytics & Insights' }, []), 'AI Analytics')
  assert.equal(pageName('Dashboard', '/app', { title: 'Dashboard', heading: 'Good morning, Anaya.' }, []), 'Dashboard')
  assert.equal(pageName('A/B Testing', '/#/ab-testing', { title: 'x', heading: undefined }, []), 'A/B Testing')
})

test('an error that repeats a key or a password is copied without it', () => {
  assert.equal(withoutSecrets('Invalid API Key provided: sk_test_51H8abcDEF'), 'Invalid API Key provided: …')
  assert.equal(withoutSecrets('connect postgres://admin:hunter2@db.local:5432/app'), 'connect postgres://…@db.local:5432/app')
  assert.equal(withoutSecrets('connect postgres://admin:hun/ter@2@db.local/app'), 'connect postgres://…@db.local/app')
  assert.equal(withoutSecrets('open redis://default:hunter2'), 'open redis://…')
  assert.equal(withoutSecrets('Login failed: password=hunter2, user=app'), 'Login failed: password=… user=app')
  assert.equal(withoutSecrets('{"api_key":"short1"}'), '{"api_key":…}')
  assert.equal(withoutSecrets('Authorization: Bearer abc123def'), 'Authorization: …')
  assert.equal(withoutSecrets('Cookie: session=abc; theme=dark'), 'Cookie: …')
  assert.equal(withoutSecrets('Authorization: Basic YWRtaW4='), 'Authorization: …')
  assert.equal(withoutSecrets('sent Bearer abc123def to it'), 'sent Bearer … to it')
  assert.equal(withoutSecrets('AWS_SECRET_ACCESS_KEY=abc123'), 'AWS_SECRET_ACCESS_KEY=…')
  assert.equal(withoutSecrets('STRIPE_SECRET_KEY=short1 is wrong'), 'STRIPE_SECRET_KEY=… is wrong')
  assert.equal(withoutSecrets('{"password":"a\\"b","x":1}'), '{"password":…,"x":1}')
  assert.equal(withoutSecrets('{\\"token\\":\\"abc\\",\\"x\\":1}'), '{\\"token\\":…,\\"x\\":1}')
  assert.equal(withoutSecrets('password=a,b&c;d no'), 'password=… no')
  assert.equal(withoutSecrets('fetch http://localhost:3000/api failed'), 'fetch http://localhost:3000/api failed')
  assert.equal(withoutSecrets('Bad token a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8'), 'Bad token …')
  assert.equal(withoutSecrets('Cannot read properties of undefined (reading map)'), 'Cannot read properties of undefined (reading map)')
})

test('a component without a picture says only what Declar knows', () => {
  assert.equal(noPicture('Dialog', { count: 0, closed: true }), 'Only shows when it’s opened')
  assert.equal(noPicture('Form', { count: 0, closed: true }), 'No picture yet')
  assert.equal(noPicture('Form', { count: 0, unsure: true }, { importedIn: 14 }), 'No picture yet')
  assert.equal(noPicture('Accordion', { count: 0, unsure: true }, { importedIn: 0 }), 'No page uses this yet')
  assert.equal(noPicture('Card', { count: 0 }, { importedIn: 3 }), true)
  assert.equal(noPicture('Card', { count: 2 }), 'No picture yet')
})

test('a request for a page behind the sign-in keeps the person’s data out', () => {
  const out = leftOut([{ id: 'a', name: '/invoices/[id]', path: '/invoices/zelda-7731', known: '/invoices/:id', member: true, status: 'failed', why: 'error', error: 'Shows an error', detail: 'No invoice for Zelda Quimby', from: 'app/invoices/[id]/page.tsx' }], 'Claude')
  assert.match(out!.request!, /- \/invoices\/\[id\] \(app/)
  assert.doesNotMatch(out!.request!, /zelda|7731/i)
})

test('the sentence about the agent comes right after the pages it is about', () => {
  const page = (path: string, why: 'error' | 'blank' | 'address') => ({ id: path, name: path, path, status: 'failed', why, error: why })
  assert.equal(leftOut([page('/a', 'error'), page('/b', 'error'), page('/blog/:slug', 'address')], 'Claude Code')!.then,
    '2 show an error, so I left them out. Claude Code may be able to fix these in your code. Copy the request, paste it there, then check again. /blog/[slug] needs a real address. Use Add screen to add one.')
})

test('a value after the word alone or in an address goes, and a word that explains the error stays', () => {
  assert.equal(withoutSecrets('Invalid token abc123def456 given'), 'Invalid token … given')
  assert.equal(withoutSecrets('GET http://localhost:3000/x?key=abc123def&page=2 failed'), 'GET http://localhost:3000/x?key=…&page=2 failed')
  assert.equal(withoutSecrets('secret: undefined'), 'secret: undefined')
  assert.equal(withoutSecrets('key password=Horse7!Battery'), 'key password=…')
  assert.equal(withoutSecrets('secret key=abc123$rest'), 'secret key=…')
  assert.equal(withoutSecrets('Bad token abc123$rest!x'), 'Bad token …')
  assert.equal(withoutSecrets('Invalid credentials: token abc123def456'), 'Invalid credentials: …')
  assert.equal(withoutSecrets('Invalid token sid=abc123def456'), 'Invalid token …')
  assert.equal(withoutSecrets('Bad token abcdef1=restOfSecret'), 'Bad token …')
  assert.equal(withoutSecrets('{ password: null, token: "hunter22" }'), '{ password: null, token: … }')
  assert.equal(withoutSecrets('Unexpected token < in JSON at position 0'), 'Unexpected token < in JSON at position 0')
  assert.equal(withoutSecrets('secret: undefined-7731'), 'secret: …')
  assert.equal(withoutSecrets('password="null!Horse7"'), 'password=…')
  assert.equal(withoutSecrets('password=empty,Horse7'), 'password=…')
  assert.equal(withoutSecrets("secret: 'undefined'"), "secret: 'undefined'")
})

test('after a sign-in, all is said only when nothing was left out', () => {
  const done = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, path: '/' + i, status: 'done', ...(i ? { member: true } : {}) }))
  const step = (text: string) => ({ text })
  assert.equal(afterSignIn(done(9), [step('Captured 9 pages'), step('3 links have no page in your code')]), 'You signed in, so I could open more pages. I have all 9 pages now.')
  for (const text of ['Stopped at 40 linked pages', 'Didn’t open 1 page that may change something', 'Didn’t open 3 links found while signed in']) assert.equal(afterSignIn(done(9), [step(text)]), 'You signed in, so I could open more pages. I have 9 pages now.', text)
  assert.equal(afterSignIn([...done(7), { id: 'x', name: 'X', path: '/x', status: 'failed', why: 'signin' as const, error: 'Needs a sign-in' }], []), 'You signed in, so I could open more pages. I have 7 of your 8 pages now. 1 page still needs a sign-in.')
})

test('a capture that stopped at the limit says so', () => {
  const steps = [{ text: 'Stopped at 40 linked pages' }], page = { id: 'a', name: 'Home', path: '/', status: 'done' }
  assert.equal(skippedIn(steps).limit, 40)
  const left = leftOut([page], 'Claude', skippedIn(steps).limit)!
  assert.equal(left.first, 'I captured 1 page.')
  assert.equal(left.then, 'I stopped at 40 linked pages. Use Add screen for any other.')
  assert.equal(leftOut([page], 'Claude', skippedIn([]).limit), undefined)
})
