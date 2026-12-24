// Pages behind a sign-in (D029; sc-app-screens-some-signin, sc-app-screens-signin): Declar opens the app in a window, the person
// signs in there, and the pages that waited are captured. The person is played by the app's own sign-in page, which signs its
// made-up user in by itself once the test says so. Nothing of the session may reach a file. Runs the built app (npm run
// build:local first). Needs Google Chrome, and opens a window of it for a moment.  node scripts/e2e-signin.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-signin-')))
const home = join(temp, 'home'), data = join(temp, 'data'), path = join(home, 'Projects', 'members'), says = join(temp, 'person'), log = join(temp, 'app.log')
const session = 'made-up-session-7391', stored = 'made-up-storage-5528'
mkdirSync(join(path, '.declar'), { recursive: true }); mkdirSync(data, { recursive: true }); mkdirSync(join(path, 'node_modules'))
writeFileSync(join(path, '.gitignore'), 'node_modules\n')
writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name: 'Members', description: '', modes: ['Light'], tokens: {}, components: {}, guidelines: {} }))
writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'members', scripts: { dev: 'node dev.mjs' }, dependencies: { next: '15.0.0' } }))
// The code names its pages; the app's server answers a few addresses itself, and opening one of those does something
mkdirSync(join(path, 'node_modules/next'), { recursive: true }); writeFileSync(join(path, 'node_modules/next/package.json'), JSON.stringify({ name: 'next', version: '15.0.0' }))
for (const file of ['page.tsx', 'account/page.tsx', 'billing/page.tsx', 'broken/page.tsx', 'invoices/[id]/page.tsx', 'receipts/[id]/page.tsx', 'receipts/[id]/print/page.tsx', 'notes/[id]/page.tsx', 'team/join/route.ts']) { mkdirSync(join(path, 'app', file, '..'), { recursive: true }); writeFileSync(join(path, 'app', file), file.endsWith('.ts') ? 'export function GET() {}\n' : 'export default function Page() { return <main /> }\n') }
const theirs = 'zelda-quimby-7731'
const appPort = await freePort()
writeFileSync(join(path, 'dev.mjs'), `import { createServer } from 'node:http'
import { appendFileSync, readFileSync } from 'node:fs'
const person = () => { try { return readFileSync(${JSON.stringify(says)}, 'utf8') } catch { return '' } }
const html = (title, body) => '<!doctype html><title>' + title + '</title><style>body{font:16px sans-serif;padding:40px}</style><h1>' + title + '</h1>' + body
const nav = '<nav><a href="/">Home</a> <a href="/account">Account</a> <a href="/billing">Billing</a></nav>'
createServer((req, res) => {
  const signed = /(^|; )session=${session}(;|$)/.test(req.headers.cookie ?? ''), url = new URL(req.url, 'http://x')
  if (url.pathname === '/enter') { appendFileSync(${JSON.stringify(log)}, 'signed in\\n'); res.writeHead(303, { location: '/account', 'set-cookie': 'session=${session}; HttpOnly; Path=/; SameSite=Lax' }); return res.end() }
  if ((['/account', '/billing', '/broken'].includes(url.pathname) || url.pathname.startsWith('/invoices/')) && !signed) { res.writeHead(302, { location: '/sign-in' }); return res.end() }
  res.setHeader('content-type', 'text/html')
  if (url.pathname === '/sign-in') return res.end(html('Sign in', '<form method="post" action="/enter"><input name="email" type="email"><input name="password" type="password"><button>Sign in</button></form>' + (person() === 'in' ? '<script>localStorage.setItem("kept", "${stored}"); document.querySelector("form").submit()</script>' : '')))
  if (url.pathname === '/account') return res.end(html('Account', nav + '<p>Your plan: Studio</p><a href="/team/join">Join</a> <a href="/team/leave">Leave</a> <a href="/plan/bigger">More</a> <a href="/orders/7731/refund">Refund</a> <a href="/invoices/${theirs}">Invoice for Zelda Quimby</a> <a href="/receipts/quimby-5512">Quimby’s receipt</a>'))
  if (/^.(team|plan|orders)/.test(url.pathname)) appendFileSync(${JSON.stringify(log)}, 'acted ' + url.pathname + '\\n')
  if (url.pathname === '/invoices/${theirs}') return res.end(html('Zelda Quimby', nav + '<p>Paid</p>'))
  if (url.pathname.startsWith('/receipts/')) return res.end(html('Paid by Quimby', nav + '<p>Thanks</p><a href="/notes/quimby-note-88">Quimby’s note</a>'))
  if (url.pathname.startsWith('/notes/')) return res.end(html('Note for Quimby', nav + '<p>Call back</p>'))
  if (url.pathname === '/broken') return res.destroy()
  if (url.pathname === '/billing') return res.end(html('Billing', nav + '<p>Paid in May</p>'))
  if (url.pathname === '/') return res.end(html('Home', nav + '<p>Welcome</p><a href="/orders/1/again">Order again</a>'))
  res.writeHead(404); res.end(html('Not found', ''))
}).listen(${appPort}, '127.0.0.1', () => console.log('Local: http://127.0.0.1:${appPort}/'))
`)
execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path }); execFileSync('git', ['add', '-A'], { cwd: path })
execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'App'], { cwd: path })
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))

const failures = [], check = (name, ok, detail = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' ' + detail)); if (!ok) failures.push(name) }
const port = await freePort(), url = 'http://127.0.0.1:' + port
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: home, stdio: 'ignore',
  env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) } })
const browser = sized(await chromium.launch({ channel: 'chrome' }))
try {
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
  const post = (to, body) => fetch(url + to, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
  const id = (await post('/api/workspace/open', { path })).repo.id
  const run = async () => (await fetch(url + '/api/workspace/' + id + '/import').then(r => r.json())).run
  const until = async (test, ms = 60000) => { for (const end = Date.now() + ms; Date.now() < end;) { const now = await run(); if (test(now)) return now; await new Promise(done => setTimeout(done, 250)) } return run() }
  const states = r => r.captures.map(c => c.path + ' ' + (c.status === 'done' ? 'done' : c.why ?? c.status)).sort().join(', ')
  await post('/api/workspace/' + id + '/import-again', {})
  await post('/api/workspace/' + id + '/import-answer', { choice: 'run', remember: true })
  let now = await until(r => r?.status === 'done')
  check('The pages behind the sign-in wait for it', /\/ done/.test(states(now)) && /\/account signin/.test(states(now)) && /\/billing signin/.test(states(now)), states(now))

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(url + '/#/p/' + id + '/screens')
  const row = page.locator('.behind', { hasText: '3 pages need a sign-in. Declar opens your app in its own window, and never sees your password.' })
  await row.waitFor({ timeout: 15000 }).then(() => check('Screens says three pages need a sign-in', true), async () => { check('Screens says three pages need a sign-in', false, page.url() + ' ' + (await page.locator('body').innerText()).slice(0, 400)); throw new Error('no row') })
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'signin-row.png') })

  await page.setViewportSize({ width: 390, height: 844 })
  check('On a phone the row stays inside the page', await row.evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && [...el.children].every(c => c.getBoundingClientRect().right <= r.right + 1) }))
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'signin-row-phone.png') })
  await page.setViewportSize({ width: 1440, height: 900 })

  // Opened and stopped: everything as it was
  await row.getByRole('button', { name: 'Sign in' }).click()
  const banner = page.locator('.d-banner', { hasText: 'These pages need a sign-in. Sign in in the window Declar opened; it never sees your password.' })
  await banner.waitFor({ timeout: 15000 })
  await until(r => r.signin === 'open')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'signin-open.png') })
  await post('/api/workspace/' + id + '/import-stop', {})
  now = await until(r => r.status === 'done')
  check('Stop closes the window and changes nothing', !now.signin && /\/account signin/.test(states(now)) && /\/ done/.test(states(now)), states(now))

  // "I've signed in" without signing in: the pages still wait
  await row.waitFor({ timeout: 15000 }); await row.getByRole('button', { name: 'Sign in' }).click(); await until(r => r.signin === 'open')
  await banner.getByRole('button', { name: 'I’ve signed in' }).click()
  now = await until(r => r.status === 'done' && !r.signin)
  check('Saying so without signing in leaves them waiting', /\/account signin/.test(states(now)) && /\/billing signin/.test(states(now)), states(now))

  // Captured again first, so a conversation says how many pages wait
  await post('/api/workspace/' + id + '/import-again', {}); now = await until(r => r.status === 'done' && !!r.recapture?.line)
  check('Capture again without a sign-in leaves them waiting', /\/account signin/.test(states(now)), states(now))

  // The person signs in
  writeFileSync(says, 'in')
  await row.waitFor({ timeout: 15000 }); await row.getByRole('button', { name: 'Sign in' }).click(); await until(r => r.signin === 'open')
  for (let i = 0; i < 40; i++) { try { if (readFileSync(log, 'utf8')) break } catch { /* not yet */ } await new Promise(done => setTimeout(done, 250)) }
  await new Promise(done => setTimeout(done, 800))
  writeFileSync(says, '')
  await banner.getByRole('button', { name: 'I’ve signed in' }).click()
  now = await until(r => r.status === 'done' && !r.signin)
  check('The pages behind it are captured', /\/account done/.test(states(now)) && /\/billing done/.test(states(now)), states(now))
  check('They are marked as the person’s own, the public one is not', now.captures.filter(c => c.member).map(c => c.path).sort().join() === '/account,/billing,/broken,/invoices/' + theirs + ',/notes/quimby-note-88,/receipts/quimby-5512,/receipts/quimby-5512/print', JSON.stringify(now.captures.map(c => [c.path, c.member])))
  check('The steps say one count', now.steps.filter(s => /^Captured /.test(s.text)).length === 1, JSON.stringify(now.steps))
  await row.waitFor({ state: 'detached', timeout: 15000 }).then(() => check('The row is gone', true), () => check('The row is gone', false))
  if (process.env.SHOTS) { await page.waitForTimeout(800); await page.screenshot({ path: join(process.env.SHOTS, 'signin-done.png') }); await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500); await page.screenshot({ path: join(process.env.SHOTS, 'signin-done-phone.png'), fullPage: true }); await page.getByText('Conversation', { exact: true }).first().click(); await page.waitForTimeout(500); await page.screenshot({ path: join(process.env.SHOTS, 'signin-done-talk.png') }); await page.setViewportSize({ width: 1440, height: 900 }) }

  check('A page of the code found while signed in is captured, without the person’s data in its name', now.captures.some(c => c.path === '/invoices/' + theirs && c.status === 'done' && c.name === '/invoices/[id]'), JSON.stringify(now.captures.map(c => [c.path, c.name, c.status])))
  check('No link without a page in the code was opened', !readFileSync(log, 'utf8').includes('acted'), readFileSync(log, 'utf8'))
  check('The steps say so', now.steps.some(st => st.text === 'Didn’t open 3 links found while signed in') && now.steps.every(st => !(st.text + st.value).includes('7731')), JSON.stringify(now.steps))

  check('The conversation says what came of it', now.recapture?.line === 'You signed in, so I could open more pages. I have 7 of your 8 pages now.', now.recapture?.line)

  check('A signed-in page that fails for no known reason says only that', now.captures.some(c => c.path === '/broken' && c.status === 'failed' && c.error === 'This page didn’t open') && !JSON.stringify(now).includes('ERR_'), JSON.stringify(now.captures.filter(c => c.path === '/broken')))

  // What a person says of a signed-in screen goes in the repo: never its address
  const shot = now.captures.find(c => c.path === '/invoices/' + theirs)
  await post('/api/workspace/' + id + '/screen-approve', { id: shot.id }); await post('/api/workspace/' + id + '/screen-reject', { id: shot.id, note: 'Too tight' })
  const said = readFileSync(join(path, '.declar/review.json'), 'utf8')
  check('The review names the page as the code does', said.includes('/invoices/:id') && !/zelda|7731/i.test(said), said)

  // Capture again keeps the sign-in while Declar is open
  await post('/api/workspace/' + id + '/import-again', {})
  now = await until(r => r.status === 'done' && !!r.recapture?.line)
  check('Pages it had already are not called new', !/new page/.test(now.recapture.line), now.recapture.line)
  check('No link was opened then either', !readFileSync(log, 'utf8').includes('acted'), readFileSync(log, 'utf8'))
  check('Capture again uses the same sign-in', /\/account done/.test(states(now)) && /\/billing done/.test(states(now)), states(now))

  // A page only the signed-in ones link to opens for anyone: its address was still met as the person
  const open = now.captures.find(c => c.path === '/receipts/quimby-5512')
  await post('/api/workspace/' + id + '/screen-approve', { id: open.id })
  const kept2 = readFileSync(join(path, '.declar/review.json'), 'utf8')
  check('A public page first met while signed in keeps the code’s address and name', open.status === 'done' && !open.member && open.name === '/receipts/[id]' && kept2.includes('/receipts/:id') && !/quimby|5512/i.test(kept2), JSON.stringify(open.name) + kept2)

  // The same private value one step on: a page under that address, and a page only that page links to
  const onward = ['/receipts/quimby-5512/print', '/notes/quimby-note-88'].map(at => now.captures.find(c => c.path === at))
  for (const page of onward) if (page) await post('/api/workspace/' + id + '/screen-approve', { id: page.id })
  const kept3 = readFileSync(join(path, '.declar/review.json'), 'utf8')
  check('So do the pages found through it', onward.map(c => c?.name).join() === '/receipts/[id]/print,/notes/[id]' && onward.every(c => c.status === 'done') && kept3.includes('/receipts/:id/print') && kept3.includes('/notes/:id') && !/quimby|5512|note-88/i.test(kept3), JSON.stringify(onward) + kept3)

  const files = dir => readdirSync(dir).flatMap(name => { const at = join(dir, name); return statSync(at).isDirectory() ? files(at) : [at] })
  const kept = [...files(data), ...files(join(path, '.declar'))].filter(file => { const text = readFileSync(file).toString('latin1'); return text.includes(session) || text.includes(stored) })
  check('Nothing of the session is in a file', !kept.length, kept.join(', '))
} catch (error) { check('The run', false, error.message) } finally { await browser.close(); server.kill() }
console.log(failures.length ? failures.length + ' failed' : 'All passed')
process.exit(failures.length ? 1 : 0)
