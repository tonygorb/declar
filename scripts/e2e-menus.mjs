// Menus opened from a dialog float over it (build questions 16 Dec 19:30, QA 16 Dec 19:35): the "On this Mac" folder
// menu in every dialog with a repo row (Start from references, Import from code, Import from Figma, Duplicate, Connect to an
// app) shows whole inside the window, nothing of it under the dialog's edge, and each row's name and path on one line.
// At 1440 and 390. Runs the built app (npm run build:local first).  node scripts/e2e-menus.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { deflateRawSync } from 'node:zlib'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { conversation, sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-menus-')))
const home = join(temp, 'home'), sites = join(temp, 'sites')
mkdirSync(join(home, 'Projects'), { recursive: true }); mkdirSync(sites, { recursive: true })
const failures = []
const expect = (ok, what) => { if (!ok) failures.push(what) }
const servers = []
const serve = async (name, extra = {}) => {
  const data = join(temp, 'data-' + name); mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tom', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
  // 5100–5299: clear of the design (4710), QA and the other e2e scripts; a port already answering is skipped
  let port
  port = await freePort()
  const url = 'http://127.0.0.1:' + port
  const env = { ...process.env, HOME: home, FAKE_GH_DIR: join(temp, 'gh-' + name), DECLAR_DATA_DIR: data, DECLAR_SITES: sites, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH), ...extra }
  const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: home, env, stdio: 'ignore' })
  servers.push(server)
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
  return url
}
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const favicons = []  // any request a page sends off the machine
const open = async url => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(30000)
  // Nothing leaves the machine: the app's favicons come from the server's stand-ins (boot's favicons in the safe env). No
  // page.route here: Chrome fails a /favicon.ico request under Playwright's routing, so requests are watched, not routed
  page.on('request', r => { if (!/^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.url())) favicons.push(r.url()) })
  return page
}
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
for (const name of ['ui', 'studio', 'shop', 'alpha', 'beta', 'my-design-system-for-the-marketing-website-and-the-docs']) {
  const app = join(home, 'Projects', name); mkdirSync(app, { recursive: true })
  git(app, 'init', '-q', '-b', 'main'); git(app, 'config', 'user.name', 'Tester'); git(app, 'config', 'user.email', 'tester@example.invalid')
  writeFileSync(join(app, 'README.md'), '# ' + name + '\n'); git(app, 'add', '.'); git(app, 'commit', '-q', '-m', 'Initial')
}
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
// The open folder menu, measured: inside the window, every row reachable at its center (nothing covers or clips it), one line each
const measure = page => page.evaluate(() => {
  const menu = document.querySelector('.srcm')
  if (!menu) return { missing: true }
  const r = menu.getBoundingClientRect()
  const rows = [...menu.querySelectorAll('.it')]
  const hidden = rows.filter(row => { const b = row.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !hit || !row.contains(hit) }).map(row => row.textContent.trim())
  // A phone's menu is a sheet with 48px rows (D120): taller than one line by design, still one line of text
  const tall = menu.classList.contains('msheet') ? 52 : 34
  const wrapped = rows.filter(row => row.getBoundingClientRect().height > tall || [...row.querySelectorAll('span, small')].some(e => e.scrollHeight > e.clientHeight + 1 && getComputedStyle(e).whiteSpace !== 'nowrap')).map(row => row.textContent.trim())
  const tip = [...menu.querySelectorAll('.it[title]')].map(row => row.getAttribute('title'))
  return { inside: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth, hidden, wrapped, inDialog: !!menu.closest('.d-dialog'), tips: tip.length, rows: rows.length }
})
const dialogs = {
  'Start from references': async (page, url, blank) => { await page.goto(url + '/#/p/' + blank); await page.waitForTimeout(1500); await conversation(page); await page.locator('.d-thread .d-next button:visible', { hasText: 'Start from references' }).first().click() },
  'Connect to an app': async (page, url, blank) => { await page.goto(url + '/#/p/' + blank); await page.waitForTimeout(1500); await conversation(page); await page.locator('.d-thread .d-next button:visible', { hasText: 'Connect to an app' }).first().click() },
  'Import from code': async (page, url) => { await page.goto(url + '/#/'); await page.locator('.hs:visible', { hasText: 'Import from code' }).first().click() },
  'Import from Figma': async (page, url) => { await page.goto(url + '/#/'); await page.locator('.hs:visible', { hasText: 'Import from Figma' }).first().click() },
  'Duplicate': async (page, url) => { await page.goto(url + '/#/library'); await page.getByLabel('Open Primer').click(); await page.waitForTimeout(1500); await page.getByRole('button', { name: 'Duplicate' }).last().click() },
}
const url = await serve('menus')
try {
  const blank = (await post(url, '/api/blank', { path: join(home, 'Projects', 'my-system') })).repo.id
  for (const width of [1440, 390]) {
    for (const [name, openIt] of Object.entries(dialogs)) {
      const page = await browser.newPage({ viewport: width === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
      page.setDefaultTimeout(15000)
      try {
        await openIt(page, url, blank)
        await page.locator('.d-dialog .repo button:visible', { hasText: /^(Choose|Change)$/ }).first().click(); await page.waitForTimeout(600)
        const got = await measure(page)
        const at = name + ' at ' + width + ': '
        if (got.missing) { failures.push(at + 'no folder menu opened'); continue }
        expect(got.rows >= 6, at + 'the menu lists ' + got.rows + ' rows')
        expect(got.inside, at + 'the menu leaves the window')
        expect(!got.inDialog, at + 'the menu sits inside the dialog, under its clip')
        expect(!got.hidden.length, at + 'rows covered or clipped: ' + JSON.stringify(got.hidden))
        expect(!got.wrapped.length, at + 'rows on two lines: ' + JSON.stringify(got.wrapped))
        expect(got.tips >= 6, at + 'rows without the full path as a tooltip')
        // A click outside the dialog closes only the menu, in place: every frame until it's gone (its closing copy included)
        // draws it where it was (QA 16 Dec 19:51: it flashed over the sidebar)
        await page.evaluate(() => {
          const start = document.querySelector('.srcm').getBoundingClientRect()
          window.__menuMoves = []; window.__menuDone = false
          const look = () => {
            const boxes = [...document.querySelectorAll('.srcm')].map(e => e.getBoundingClientRect()).filter(r => r.width)
            for (const r of boxes) if (Math.abs(r.left - start.left) > 1 || Math.abs(r.top - start.top) > 1) window.__menuMoves.push([Math.round(r.left), Math.round(r.top)])
            if (boxes.length) requestAnimationFrame(look); else window.__menuDone = true
          }
          requestAnimationFrame(look)
        })
        await page.mouse.click(width === 390 ? 195 : 28, width === 390 ? 20 : 450); await page.waitForTimeout(700)
        const after = await page.evaluate(() => ({ moves: window.__menuMoves, done: window.__menuDone }))
        expect(after.done, at + 'the menu is still there after a click outside')
        expect(!after.moves.length, at + 'the menu moved while closing, to ' + JSON.stringify(after.moves.slice(0, 3)))
        expect(await page.locator('.d-dialog').count() === 1, at + 'a click outside the menu closed the dialog too')
      } catch (error) { failures.push(name + ' at ' + width + ': ' + error.message.split('\n')[0]) }
      finally { await page.close() }
    }
  }
} finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Folder menus in 5 dialogs at 1440 and 390: whole in the window, over the dialog, one line per row')
