// 4.9 Start blank, its journeys (design page flows-blank): the empty system's menu, Keep it separate (an app with no GitHub
// remote: the link file only, sc-connect-app-noremote, -separate, -linked), and Move it into an app with a pull request that
// merges (sc-connect-app, -moving, -merged). The scripted gh and local bare remotes stand in for GitHub. Runs the built app
// (npm run build:local first).  node scripts/e2e-blank.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { deflateRawSync } from 'node:zlib'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { conversation, sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-blank-')))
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
  for (;;) { port = 5100 + Math.floor(Math.random() * 200); if (!await fetch('http://127.0.0.1:' + port + '/').then(() => true, () => false)) break }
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
const thread = async page => { await conversation(page); return page.locator('.d-thread').innerText().catch(() => '') }
const toPage = async page => { const tab = page.getByRole('tab', { name: 'Page' }); if (await tab.isVisible().catch(() => false)) { await tab.click(); await page.waitForTimeout(400) } }
const pageText = async page => { await toPage(page); return page.locator('main:visible, .phone .ppane').first().innerText().catch(() => '') }
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
// An app's repo in ~/Projects, with one commit; on "GitHub" (a local bare remote behind a github.com URL) when asked
const appRepo = (name, github) => {
  const app = join(home, 'Projects', name); mkdirSync(app, { recursive: true })
  git(app, 'init', '-q', '-b', 'main'); git(app, 'config', 'user.name', 'Tester'); git(app, 'config', 'user.email', 'tester@example.invalid')
  writeFileSync(join(app, 'README.md'), '# ' + name + '\n'); git(app, 'add', '.'); git(app, 'commit', '-q', '-m', 'Initial')
  if (github) {
    const bare = join(temp, 'remotes', name + '.git'), origin = 'https://github.com/tester/' + name + '.git'
    mkdirSync(bare, { recursive: true }); git(bare, 'init', '-q', '--bare', '-b', 'main')
    git(app, 'remote', 'add', 'origin', origin); git(app, 'config', 'url.' + bare + '.insteadOf', origin); git(app, 'push', '-q', 'origin', 'main')
  }
  return app
}
// A blank system in its own folder, opened on its page; then the app's repo, picked in Connect to an app from "On this Mac"
const blank = async (url, name) => { const made = await post(url, '/api/blank', { path: join(home, 'Projects', name) }); if (!made.repo) throw new Error(JSON.stringify(made)); return made.repo.id }
// Connect to an app: from the project menu (sc-project-menu-blank) where the conversation's name opens it, else the greeting's
// own Connect to an app (compact widths)
const menu = async page => { if (!(await page.locator('.pjn:visible').count())) await conversation(page); await page.locator('.pjn:visible').first().click() }
const wide = () => (Number((process.env.E2E_SIZE || '1440').split('x')[0])) >= 1024
const connect = async (page, app) => {
  if (wide()) { await menu(page); await page.getByRole('button', { name: 'Connect to an app…' }).click() }
  else {
    const button = page.locator('.d-thread .d-next button:visible', { hasText: 'Connect to an app' })
    if (!(await button.count())) await conversation(page)
    await button.first().click()
  }
  await page.locator('.d-dialog .repo button', { hasText: /^Choose$/ }).click()
  await page.locator('.srcm .it', { hasText: app }).first().click(); await page.waitForTimeout(1200)
}
const greeting = 'my-system is empty. Tell me the look you want and I’ll draft it as one change, or start another way.'
try {
  // ---------- Keep it separate: studio has no GitHub remote (sc-project-menu-blank, sc-connect-app-noremote, -linked)
  {
    const url = await serve('separate')
    const studio = appRepo('studio', false)
    const id = await blank(url, 'my-system')
    const page = await open(url)
    await page.goto(url + '/#/p/' + id); await page.waitForTimeout(2000)
    const said = await thread(page)
    expect(said.includes(greeting) && /Start from references\s+Add tokens\s+Connect to an app/.test(said), 'sc-connect-app: the greeting reads ' + JSON.stringify(said.slice(0, 300)))
    expect((await pageText(page)).includes('my-system is empty'), 'sc-connect-app: the page isn’t "my-system is empty"')
    if (wide()) {
    await menu(page)
    const items = (await page.locator('.d-menu .it').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim())
    expect(JSON.stringify(items) === JSON.stringify(['Rename', 'Project settings ⌘,', 'Connect to an app…', 'Show in Finder', 'Export…', 'Remove from Declar']), 'sc-project-menu-blank: the menu is ' + JSON.stringify(items))
    await page.keyboard.press('Escape'); await page.waitForTimeout(300)
    }
    await connect(page, 'studio')
    const dialog = page.locator('.d-dialog')
    const move = dialog.getByRole('radio', { name: /Move it into studio/ })
    expect(await move.isDisabled(), 'sc-connect-app-noremote: Move it into studio is on')
    expect((await move.innerText()).includes('studio has no GitHub remote. Add one as origin to move it in.'), 'sc-connect-app-noremote: Move reads ' + JSON.stringify(await move.innerText()))
    expect(await dialog.getByRole('radio', { name: /Keep it separate/ }).getAttribute('aria-checked') === 'true', 'sc-connect-app-noremote: Keep it separate isn’t chosen')
    expect((await dialog.innerText()).includes('Prefer a file? Export my-system as CSS variables or DTCG JSON.'), 'sc-connect-app-separate: no Export line')
    expect(!(await dialog.locator('.d-err').count()), 'sc-connect-app-noremote: an error shows')
    await dialog.getByRole('button', { name: 'Connect studio' }).click(); await page.waitForTimeout(1500)
    expect(!(await page.locator('.d-dialog').count()), 'sc-connect-app-linked: the dialog stays open')
    const linked = await thread(page)
    expect(linked.includes('Linked studio to my-system, version 1. I wrote .declar/link.json in studio; commit it so the link travels with the repo.'), 'sc-connect-app-linked: the turn reads ' + JSON.stringify(linked.slice(-300)))
    expect(!(await page.locator('.d-thread .d-next button').count()), 'sc-connect-app-linked: the greeting keeps its buttons')
    expect(JSON.parse(readFileSync(join(studio, '.declar/link.json'), 'utf8')).version === 1 && git(studio, 'status', '--porcelain', '--untracked-files=all') === '?? .declar/link.json', 'sc-connect-app-linked: studio has more than its link file')
    expect((await pageText(page)).includes('my-system is empty'), 'sc-connect-app-linked: the page isn’t empty any more')
    await page.close()
    // The next journey starts from fresh folders of the same names (this run's own scratch folders)
    servers.pop().kill(); for (const name of ['studio', 'my-system']) rmSync(join(home, 'Projects', name), { recursive: true, force: true })
  }
  // ---------- Move it into studio: a pull request, then merged (sc-connect-app, -moving, -merged)
  {
    const url = await serve('move')
    appRepo('studio', true)
    const id = await blank(url, 'my-system')
    const page = await open(url)
    await page.goto(url + '/#/p/' + id); await page.waitForTimeout(2000)
    await conversation(page)
    await connect(page, 'studio')
    const dialog = page.locator('.d-dialog')
    expect((await dialog.innerText()).includes('Declar opens a pull request in studio that adds .declar/system.json. After it merges, this project is studio’s.'), 'sc-connect-app: the Move note is missing')
    await dialog.getByRole('button', { name: 'Move into studio' }).click()
    await dialog.getByText('Moving into studio · pull request open').waitFor({ timeout: 20000 }).catch(() => failures.push('sc-connect-app-moving: the dialog doesn’t read "Moving into studio · pull request open"'))
    expect(await dialog.getByRole('link', { name: 'Open on GitHub' }).count() === 1 && await dialog.locator('.acts button', { hasText: /^Close$/ }).count() === 1, 'sc-connect-app-moving: no Open on GitHub and Close')
    // The turn is in the conversation while the dialog is still open (sc-connect-app-moving)
    const moving = await page.locator('.d-thread').innerText().catch(() => '')
    await dialog.locator('.acts button', { hasText: /^Close$/ }).click(); await page.waitForTimeout(800)
    const pr = /Opened pull request #(\d+) in studio that adds \.declar\/system\.json\. After it merges, this project is studio’s\./.exec(moving)
    expect(!!pr, 'sc-connect-app-moving: the turn reads ' + JSON.stringify(moving.slice(-300)))
    expect(JSON.stringify(await page.locator('.d-thread .d-next button').allInnerTexts()) === '["Open on GitHub"]', 'sc-connect-app-moving: the buttons are ' + JSON.stringify(await page.locator('.d-thread .d-next button').allInnerTexts()))
    await toPage(page)
    expect((await pageText(page)).includes('my-system is empty'), 'sc-connect-app-moving: the page isn’t empty')
    // GitHub merges it
    const ghFile = join(temp, 'gh-move', 'state.json'), gh = JSON.parse(readFileSync(ghFile, 'utf8'))
    gh.prs.forEach(p => { p.state = 'MERGED' }); writeFileSync(ghFile, JSON.stringify(gh))
    await page.reload(); await page.waitForTimeout(4000)
    const merged = await thread(page)
    expect(merged.includes('PR #' + (pr?.[1] ?? '?') + ' was merged. my-system now lives in studio, next to its code.'), 'sc-connect-app-merged: the turn reads ' + JSON.stringify(merged.slice(-300)))
    expect((await pageText(page)).includes('studio is empty'), 'sc-connect-app-merged: the page isn’t "studio is empty" (' + JSON.stringify((await pageText(page)).slice(0, 200)) + ')')
    await page.close()
  }
} finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Start blank: the empty menu, Keep it separate with no remote writes only the link file, Move in opens a pull request and merges')
