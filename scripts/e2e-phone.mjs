// 4.18 Phone (build questions 16 Dec 23:25, 23:30, 23:35, 23:40, 23:45) at 390x844 on a touch screen. Runs the built app
// (npm run build:local first), with a scratch HOME and the stand-in agents and gh. Needs Google Chrome.  node scripts/e2e-phone.mjs
// - App pages (Home, Projects, Library, Settings) title the top bar and sit on the page's 20px edges; Home's hint is the short one.
// - The page bar is padded 20px and its section pill starts at that edge (23:35).
// - An applied change has Revert and Publish in the bottom bar, Revert as a word (sc-phone-change-applied).
// - A Library system keeps its area cards, and Duplicate moves to the bottom bar; no Source (sc-phone-library-system).
// - Cards show no hover-only controls on touch (sc-phone-library); a project is a row, name and folder beside its thumbnail (D120).
// - The project menu has no Show in Finder and no ⌘, hint (sc-phone-project-menu).
// - Settings rows: captions wrap pretty (23:50), photo 48px (sc-phone-settings).
// - At 375 and 320 no page scrolls sideways.
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-phone-')))
const home = join(temp, 'home'), data = join(temp, 'data')
mkdirSync(join(home, 'Projects'), { recursive: true }); mkdirSync(data, { recursive: true })
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
// A project with a GitHub remote (a local bare repo) and one applied change, so Publish is offered
const remote = join(temp, 'remote.git'), origin = 'https://github.com/tester/studio.git', app = join(home, 'Projects', 'studio')
mkdirSync(remote, { recursive: true }); git(remote, 'init', '-q', '--bare', '-b', 'main')
git(join(home, 'Projects'), 'clone', '-q', remote, app)
git(app, 'config', 'user.name', 'Test user'); git(app, 'config', 'user.email', 'test@example.invalid')
git(app, 'remote', 'set-url', 'origin', origin); git(app, 'config', 'url.' + remote + '.insteadOf', origin); git(app, 'checkout', '-q', '-b', 'main')
mkdirSync(join(app, '.declar'))
writeFileSync(join(app, '.declar/system.json'), readFileSync(join(root, 'library/starter.json')))
git(app, 'add', '.'); git(app, 'commit', '-q', '-m', 'Initial'); git(app, 'push', '-q', 'origin', 'main')
const step = { title: 'Space step', rationale: 'A 4px step.', changes: [{ kind: 'token', id: 'space.phone', value: { type: 'dimension', value: { value: 8, unit: 'px' }, description: '' } }] }
const [id, applied] = execFileSync(process.execPath, ['--input-type=module', '-e', "const s = await import(process.argv[1]); const r = s.getRepo(process.argv[2]); const d = s.draftProposal(r, JSON.parse(process.argv[3]), 'Declar'); s.decideProposal(r, d.id, 'apply'); console.log(r.id + ' ' + d.id)",
  join(root, 'server/store.ts'), app, JSON.stringify(step)], { env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data }, encoding: 'utf8' }).trim().split(' ')

const port = await freePort()
const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: home, env, stdio: 'ignore' })
const url = 'http://127.0.0.1:' + port
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
await fetch(url + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: app }) })

const failures = []
const expect = (ok, message) => { if (!ok) failures.push(message) }
const browser = sized(await chromium.launch({ channel: 'chrome' }))
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  const title = () => page.evaluate(() => document.querySelector('.phone .top > b')?.textContent ?? '')
  const edge = sel => page.evaluate(s => Math.round(document.querySelector(s)?.getBoundingClientRect().left ?? -1), sel)

  // ---------- App pages: titled, on 20px edges
  for (const [hash, name, sel] of [['#/', 'Home', '.home h1'], ['#/projects', 'Projects', '.ppage h1'], ['#/library', 'Library', '.apage h1'], ['#/settings/profile', 'Settings', '.spane h1']]) {
    await page.goto(url + '/' + hash); await page.waitForTimeout(1500)
    expect(await title() === name, name + ': the top bar reads “' + await title() + '”')
    expect(await edge(sel) === 20, name + ': its title starts at ' + await edge(sel) + ', not 20')
  }
  await page.goto(url + '/#/'); await page.waitForTimeout(1200)
  const hint = await page.evaluate(() => [...document.querySelectorAll('.home *')].find(e => /^Add a \.fig/.test(e.textContent ?? '') && !e.children.length)?.textContent)
  expect(hint === 'Add a .fig, a tokens file or a screenshot.', 'sc-phone-home: the hint reads “' + hint + '”')

  // ---------- Projects: names on the card's edge
  await page.goto(url + '/#/projects'); await page.waitForTimeout(1200)
  const names = await page.evaluate(() => [...document.querySelectorAll('.pgrid.prj .gcard')].map(c => { const b = c.querySelector(':scope > b'), st = getComputedStyle(b); return [c.getBoundingClientRect().left, b.getBoundingClientRect().left + parseFloat(st.paddingLeft) + parseFloat(st.borderLeftWidth), (s => s && s.getBoundingClientRect().left + parseFloat(getComputedStyle(s).paddingLeft))(c.querySelector(':scope > small'))] }))
  // D120 (decided overnight): a project is a row, its name and folder on one edge beside a 56px thumbnail
  expect(names.length && names.every(([card, b, small]) => b === small && b > card), 'D120 projects rows: name and folder don’t share an edge beside the thumbnail, ' + JSON.stringify(names))

  // ---------- Library: no hover-only controls; a system keeps its cards and Duplicate is in the bottom bar
  await page.goto(url + '/#/library'); await page.waitForTimeout(1500)
  const hover = await page.evaluate(() => [...document.querySelectorAll('.gcard .more, .gcard .dup')].filter(e => getComputedStyle(e).display !== 'none').length)
  expect(hover === 0, 'sc-phone-library: ' + hover + ' hover-only controls show on touch')
  await page.getByRole('link', { name: 'Open Primer' }).click(); await page.waitForTimeout(4000)
  const lib = await page.evaluate(() => ({ cards: getComputedStyle(document.querySelector('.ovg2')).display, bar: [...document.querySelectorAll('.d-cbar button')].map(b => b.textContent), floating: document.querySelectorAll('.fb .fr').length, source: [...document.querySelectorAll('.d-ph a')].map(a => a.textContent) }))
  expect(lib.cards === 'grid' && JSON.stringify(lib.bar) === '["Duplicate"]' && !lib.floating && !lib.source.length, 'sc-phone-library-system: ' + JSON.stringify(lib))

  // ---------- The page bar: padded 20px, the pill on that edge
  await page.goto(url + '/#/p/' + id + '/color/overview'); await page.waitForTimeout(1500)
  expect(await edge('.d-pbar .d-sub') === 20, 'Page bar: the section pill starts at ' + await edge('.d-pbar .d-sub'))

  // ---------- An applied change: Revert and Publish in the bottom bar
  await page.goto(url + '/#/p/' + id + '/changes/all/' + applied); await page.waitForTimeout(1500)
  const bar = await page.evaluate(() => [...document.querySelectorAll('.d-cbar button')].map(b => [b.textContent, !!b.querySelector('svg')]))
  expect(JSON.stringify(bar) === '[["Revert",false],["Publish",false]]', 'sc-phone-change-applied: the bottom bar holds ' + JSON.stringify(bar))
  await page.locator('.d-cbar').getByRole('button', { name: 'Publish' }).click(); await page.getByRole('button', { name: 'Create draft PR' }).waitFor({ timeout: 15000 }).catch(() => {})
  expect(await page.getByRole('button', { name: 'Create draft PR' }).count() === 1, 'sc-phone-change-applied: Publish doesn’t open Publish')
  await page.keyboard.press('Escape')

  // ---------- The project menu
  await page.goto(url + '/#/p/' + id + '/overview'); await page.waitForTimeout(1500)
  await page.getByRole('tab', { name: 'Conversation' }).click(); await page.waitForTimeout(500)
  await page.locator('.phone').getByRole('button', { name: JSON.parse(readFileSync(join(app, '.declar/system.json'), 'utf8')).name, exact: true }).first().click(); await page.waitForTimeout(400)
  const menu = await page.evaluate(() => [...document.querySelectorAll('.d-menu .it')].map(b => b.innerText.replace(/\s+/g, ' ').trim()))
  expect(JSON.stringify(menu) === '["Rename","Color","Project settings","Export…","Remove from Declar"]' || JSON.stringify(menu) === '["Rename","Color","Project settings","Connect to an app…","Export…","Remove from Declar"]', 'sc-phone-project-menu: ' + JSON.stringify(menu))
  await page.keyboard.press('Escape')

  // ---------- Settings rows
  await page.goto(url + '/#/settings/profile'); await page.waitForTimeout(1500)
  const set = await page.evaluate(() => ({ photo: Math.round(document.querySelector('.who .av')?.getBoundingClientRect().width ?? 0), wrap: getComputedStyle(document.querySelector('.sl .r .tx small')).textWrap }))
  expect(set.photo === 48 && set.wrap === 'pretty', 'sc-phone-settings, sc-settings-gh-signin: ' + JSON.stringify(set))

  // ---------- No sideways scroll at 375 and 320
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 800 })
    for (const hash of ['#/', '#/projects', '#/library', '#/settings/profile', '#/p/' + id + '/overview', '#/p/' + id + '/color/overview', '#/p/' + id + '/changes/all/' + applied]) {
      await page.goto(url + '/' + hash); await page.waitForTimeout(1000)
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      expect(over <= 0, width + ' ' + hash + ': scrolls sideways by ' + over + 'px')
    }
  }
}
finally { await browser.close(); server.kill(); rmSync(temp, { recursive: true, force: true }) }
if (failures.length) { for (const failure of failures) console.error('✗ ' + failure); process.exit(1) }
console.log('phone: all checks pass')
