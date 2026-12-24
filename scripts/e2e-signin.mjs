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
writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'members', scripts: { dev: 'node dev.mjs' } }))
const appPort = await freePort()
writeFileSync(join(path, 'dev.mjs'), `import { createServer } from 'node:http'
import { appendFileSync, readFileSync } from 'node:fs'
const person = () => { try { return readFileSync(${JSON.stringify(says)}, 'utf8') } catch { return '' } }
const html = (title, body) => '<!doctype html><title>' + title + '</title><style>body{font:16px sans-serif;padding:40px}</style><h1>' + title + '</h1>' + body
const nav = '<nav><a href="/">Home</a> <a href="/account">Account</a> <a href="/billing">Billing</a></nav>'
createServer((req, res) => {
  const signed = /(^|; )session=${session}(;|$)/.test(req.headers.cookie ?? ''), url = new URL(req.url, 'http://x')
  if (url.pathname === '/enter') { appendFileSync(${JSON.stringify(log)}, 'signed in\\n'); res.writeHead(303, { location: '/account', 'set-cookie': 'session=${session}; HttpOnly; Path=/; SameSite=Lax' }); return res.end() }
  if (['/account', '/billing'].includes(url.pathname) && !signed) { res.writeHead(302, { location: '/sign-in' }); return res.end() }
  res.setHeader('content-type', 'text/html')
  if (url.pathname === '/sign-in') return res.end(html('Sign in', '<form method="post" action="/enter"><input name="email" type="email"><input name="password" type="password"><button>Sign in</button></form>' + (person() === 'in' ? '<script>localStorage.setItem("kept", "${stored}"); document.querySelector("form").submit()</script>' : '')))
  if (url.pathname === '/account') return res.end(html('Account', nav + '<p>Your plan: Studio</p><a href="/team/accept">Join the team</a>'))
  if (url.pathname === '/team/accept') appendFileSync(${JSON.stringify(log)}, 'joined\\n')
  if (url.pathname === '/billing') return res.end(html('Billing', nav + '<p>Paid in May</p>'))
  if (url.pathname === '/') return res.end(html('Home', nav + '<p>Welcome</p>'))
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
  check('The two pages behind the sign-in wait for it', /\/ done/.test(states(now)) && /\/account signin/.test(states(now)) && /\/billing signin/.test(states(now)), states(now))

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(url + '/#/p/' + id + '/screens')
  const row = page.locator('.behind', { hasText: '2 pages need a sign-in. Declar opens your app in its own window, and never sees your password.' })
  await row.waitFor({ timeout: 15000 }).then(() => check('Screens says two pages need a sign-in', true), async () => { check('Screens says two pages need a sign-in', false, page.url() + ' ' + (await page.locator('body').innerText()).slice(0, 400)); throw new Error('no row') })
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

  // The person signs in
  writeFileSync(says, 'in')
  await row.waitFor({ timeout: 15000 }); await row.getByRole('button', { name: 'Sign in' }).click(); await until(r => r.signin === 'open')
  for (let i = 0; i < 40; i++) { try { if (readFileSync(log, 'utf8')) break } catch { /* not yet */ } await new Promise(done => setTimeout(done, 250)) }
  await new Promise(done => setTimeout(done, 800))
  writeFileSync(says, '')
  await banner.getByRole('button', { name: 'I’ve signed in' }).click()
  now = await until(r => r.status === 'done' && !r.signin)
  check('The pages behind it are captured', /\/account done/.test(states(now)) && /\/billing done/.test(states(now)), states(now))
  check('They are marked as the person’s own, the public one is not', now.captures.filter(c => c.member).map(c => c.path).sort().join() === '/account,/billing', JSON.stringify(now.captures.map(c => [c.path, c.member])))
  check('The steps say one count', now.steps.filter(s => /^Captured /.test(s.text)).length === 1, JSON.stringify(now.steps))
  await row.waitFor({ state: 'detached', timeout: 15000 }).then(() => check('The row is gone', true), () => check('The row is gone', false))
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'signin-done.png') })

  check('A link found while signed in is said, never opened', !readFileSync(log, 'utf8').includes('joined') && now.steps.some(st => /^Didn’t open 1 page that may/.test(st.text) && st.value === '/team/accept'), JSON.stringify(now.steps))

  // Capture again keeps the sign-in while Declar is open
  await post('/api/workspace/' + id + '/import-again', {})
  now = await until(r => r.status === 'done' && !!r.recapture?.line)
  check('Capture again uses the same sign-in', /\/account done/.test(states(now)) && /\/billing done/.test(states(now)), states(now))

  const files = dir => readdirSync(dir).flatMap(name => { const at = join(dir, name); return statSync(at).isDirectory() ? files(at) : [at] })
  const kept = [...files(data), ...files(join(path, '.declar'))].filter(file => { const text = readFileSync(file).toString('latin1'); return text.includes(session) || text.includes(stored) })
  check('Nothing of the session is in a file', !kept.length, kept.join(', '))
} catch (error) { check('The run', false, error.message) } finally { await browser.close(); server.kill() }
console.log(failures.length ? failures.length + ' failed' : 'All passed')
process.exit(failures.length ? 1 : 0)
