// 4.11 Home and projects (design page flows-home; build questions 16 Dec 16:45): New project with Start from GitHub picked
// (sc-new-project-github), Continue opens Clone from GitHub on the stand-in gh (a local stand-in clone, no network), and after
// Clone, Import from code opens on the cloned folder: "studio-design · ~/Projects/studio-design · Git · main", Cancel and
// Import (sc-new-project-cloned). At 1440 and 390. Runs the built app (npm run build:local first).  node scripts/e2e-home.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { conversation, sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-home-')))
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
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
try {
  for (const width of [1440, 390]) {
    const at = width + ': '
    // The stand-in gh lists one repo of yours, studio-design, and clones it as a fresh local repo
    mkdirSync(join(temp, 'gh-' + width), { recursive: true })
    // studio-design on "GitHub" is a local stand-in repo with styles to bring in
    const source = join(temp, 'remote-studio-design')
    if (!existsSync(source)) {
      mkdirSync(join(source, 'src'), { recursive: true }); git(source, 'init', '-q', '-b', 'main'); git(source, 'config', 'user.name', 'Tester'); git(source, 'config', 'user.email', 'tester@example.invalid')
      writeFileSync(join(source, 'src', 'tokens.css'), ':root {\n  --surface-page: #f8f7f4;\n  --ink-primary: #1d211f;\n  --space-4: 16px;\n}\n'); git(source, 'add', '.'); git(source, 'commit', '-q', '-m', 'Initial')
    }
    writeFileSync(join(temp, 'gh-' + width, 'state.json'), JSON.stringify({ next: 1, prs: [], repos: [{ nameWithOwner: 'tester/studio-design', isPrivate: true, source }] }))
    rmSync(join(home, 'Projects', 'studio-design'), { recursive: true, force: true })
    const url = await serve(String(width))
    const page = await browser.newPage({ viewport: width === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
    page.setDefaultTimeout(15000)
    try {
      // sc-home, sc-home-starter-hover, sc-phone-home (build questions 17 Dec 11:55, 12:10, 12:15): the block sits centered in
      // the page with 64px below it, no pending pill; a starter's hover is no fill, ink, and an arrow at its right end; the
      // phone's composer says "Describe your app's look"
      for (const size of width === 390 ? [[390, 844]] : [[1440, 900], [1024, 768]]) {
        await page.setViewportSize({ width: size[0], height: size[1] })
        await page.goto(url + '/#/'); await page.locator('.home h1').waitFor(); await page.waitForTimeout(800)
        const home = await page.evaluate(() => {
          const el = document.querySelector('.home'), box = el.parentElement, r = el.getBoundingClientRect(), b = box.getBoundingClientRect(), cs = getComputedStyle(box)
          const inner = b.top + parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth), innerH = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
          // The page's top bar shares the column, so the block centers in what is left below it (sc-home: off by half the bar)
          const bar = box.querySelector(':scope > .d-top')?.getBoundingClientRect().height ?? 0
          return { off: Math.round((r.top + r.height / 2) - (inner + innerH / 2) - bar / 2), h1: Math.round(el.querySelector('h1').getBoundingClientRect().top), pad: getComputedStyle(el).paddingBottom, pill: document.querySelectorAll('.hpend, [data-pend]').length,
            holder: document.querySelector('.home textarea')?.getAttribute('placeholder') }
        })
        // Measured on the design's frames: the title's top at 204 in sc-home (1440 by 900), at 177 in sc-phone-home (390 by 844)
        const h1 = size[0] === 1440 ? 204 : size[0] === 390 ? 177 : home.h1
        expect((width === 390 || Math.abs(home.off) <= 2) && Math.abs(home.h1 - h1) <= 2 && home.pad === '64px' && home.pill === 0, at + 'Home at ' + size[0] + ' is centered with 64px below and no pending pill: ' + JSON.stringify(home))
        expect(home.holder === (width === 390 ? 'Describe your app’s look' : 'Describe your app’s look, or drop a .fig or tokens file'), at + 'Home composer placeholder ' + JSON.stringify(home.holder))
        if (width !== 390) {
          const starter = page.locator('.hs').first()
          const rest = await starter.evaluate(el => getComputedStyle(el, '::after').opacity)
          await starter.hover(); await page.waitForTimeout(400)
          const hover = await starter.evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, after: getComputedStyle(el, '::after').opacity, ml: getComputedStyle(el, '::after').marginLeft, w: getComputedStyle(el, '::after').width }))
          expect(rest === '0' && hover.after === '1' && hover.bg === 'rgba(0, 0, 0, 0)' && parseFloat(hover.ml) > 0 && hover.w === '14px', at + 'a starter on hover: no fill, a 14px arrow at the row end ' + JSON.stringify([rest, hover]))
          await page.mouse.move(0, 0)
        }
      }
      await page.goto(url + '/#/projects'); await page.waitForTimeout(1200)
      await page.getByRole('button', { name: /^New project/ }).first().click()
      const dialog = page.locator('.d-dialog[aria-label="New project"]')
      await dialog.getByRole('radio', { name: /Start from GitHub/ }).click()
      const picked = await dialog.locator('[role=radio][aria-checked=true]').allInnerTexts()
      expect(picked.length === 1 && /^Start from GitHub/.test(picked[0].trim()), at + 'sc-new-project-github: picked ' + JSON.stringify(picked))
      expect((await dialog.innerText()).includes('Pick how to start. Next, you choose its folder. Nothing changes until you approve.'), at + 'sc-new-project-github: not its line')
      await dialog.getByRole('button', { name: 'Continue' }).click()
      const clone = page.locator('.d-dialog[aria-label="Clone from GitHub"]')
      await clone.getByRole('button', { name: 'Clone', exact: true }).waitFor()
      await page.waitForFunction(() => !document.querySelector('.d-dialog[aria-label="Clone from GitHub"] .acts .primary')?.disabled)
      await clone.getByRole('button', { name: 'Clone', exact: true }).click()
      const code = page.locator('.d-dialog[aria-label="Import from code"]')
      await code.waitFor()
      // The app shortens /Users/<you> to ~; the scratch home here is a temp folder, so its path shows in full
      const row = (await code.locator('.repo').first().innerText()).replace(/\s+/g, ' ').trim()
      expect(/^studio-design (~|\S+\/home)\/Projects\/studio-design · Git · main Change$/.test(row), at + 'sc-new-project-cloned row reads ' + JSON.stringify(row))
      expect((await code.innerText()).includes('Read on this Mac. Nothing is uploaded.'), at + 'sc-new-project-cloned: not its line')
      await page.waitForTimeout(800)
      expect(!await code.locator('.d-banner, .d-err').count() && await code.getByRole('button', { name: 'Import', exact: true }).isEnabled(), at + 'sc-new-project-cloned: Import is off or a notice shows')
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-' + width + '.png' })
      const acts = (await code.locator('.acts button').allInnerTexts()).map(t => t.trim())
      expect(JSON.stringify(acts) === JSON.stringify(['Cancel', 'Import']), at + 'sc-new-project-cloned buttons ' + JSON.stringify(acts))
    } catch (error) { failures.push(at + error.message.split('\n')[0]) }
    finally { await page.close() }
  }
} finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('New project › Start from GitHub › Clone › Import from code on the cloned folder, at 1440 and 390')
