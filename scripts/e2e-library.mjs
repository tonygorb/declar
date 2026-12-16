// 4.8 Start from the Library, its journeys (design): Duplicate Primer, the themes answered either way,
// applied with Light and Dark, and asking a Library system to change. The update's reply (sc-library-applied-update) is
// tests/library.test.ts's. Runs the built app (npm run build:local first).  node scripts/e2e-library.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { deflateRawSync } from 'node:zlib'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { conversation, sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-library-')))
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
  const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, DECLAR_SITES: sites, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH), ...extra }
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
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
const repoAt = async (url, name) => { const p = join(home, 'Projects', name); mkdirSync(p, { recursive: true }); execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: p }); return (await post(url, '/api/workspace/open', { path: p })).repo.id }
const url = await serve('library')
try {
  for (const [name, label, said, line] of [['ui', 'All 14 themes', 'All 14 themes', 'Pending · 1,488 tokens · 14 themes', '1,205 colors · 14 themes'], ['two', 'Light and Dark only', 'Light and Dark only', 'Pending · 1,488 tokens · 2 themes', '1,205 colors · 2 themes']]) {
    const frame = name === 'ui' ? 'sc-library-proposal-ready' : 'sc-library-proposal-ready-two'
    const repo = await repoAt(url, name)
    const made = await post(url, '/api/workspace/' + repo + '/library', { id: 'primer' })
    const page = await open(url)
    await page.goto(url + '/#/p/' + repo + '/changes/all/' + made.proposal.id); await page.waitForTimeout(2000)
    await conversation(page)
    await page.locator('.d-thread .qcard .opt', { hasText: label }).first().click(); await page.waitForTimeout(1500)
    const text = await thread(page)
    expect(text.trimEnd().endsWith('\n' + said) && !(await page.locator('.d-thread .qcard').count()), frame + ': the answer isn’t the latest message, or the question is still there (' + JSON.stringify(text.slice(-200)) + ')')
    await toPage(page)
    const head = await page.locator('.d-ph p').first().innerText().catch(() => '')
    expect(head.replace(/\s+/g, ' ').trim() === line, frame + ': the page line reads ' + JSON.stringify(head))
    const apply = page.locator('button:visible', { hasText: /^Apply change$/ }).first()
    expect(!(await apply.isDisabled()) && !(await apply.getAttribute('class')).includes('is-disabled'), frame + ': Apply change is off')
    if (name === 'two') {
      await apply.click(); await page.waitForTimeout(4000)
      const done = await thread(page)
      expect(done.includes('Applied, with Light and Dark. two has its first version: 1,488 tokens from Primer, written to .declar/system.json. Change anything now; Publish opens a pull request.'), 'sc-library-applied-two: the reply reads ' + JSON.stringify(done.slice(-400)))
    }
    await page.close()
  }
  // ---------- Asked to change a Library system (sc-library-readonly): the turn ends with Duplicate
  {
    const lib = (await (await fetch(url + '/api/library')).json()).find(entry => entry.id === 'primer')
    const page = await open(url)
    await page.goto(url + '/#/library'); await page.getByLabel('Open Primer').click(); await page.waitForTimeout(1500)
    await conversation(page)
    await page.locator('.d-comp textarea').first().fill('Make the accent green.'); await page.keyboard.press('Enter')
    await page.locator('.d-thread .d-turn').filter({ hasText: 'Make the accent green' }).first().waitFor({ timeout: 5000 }).catch(() => {})
    for (let t = 0; t < 30 && !(await page.locator('.d-thread .d-next button').count()); t++) await page.waitForTimeout(1000)
    const buttons = await page.locator('.d-thread .d-next button').allInnerTexts()
    expect(JSON.stringify(buttons) === '["Duplicate"]', 'sc-library-readonly: the turn’s buttons are ' + JSON.stringify(buttons) + ' (' + JSON.stringify((await thread(page)).slice(-300)) + ')')
    void lib
    await page.close()
  }
} finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Start from the Library: Duplicate Primer, both theme answers, applied with Light and Dark, read-only asks offer Duplicate')
