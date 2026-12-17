// 4.16 Settings (build questions 16 Dec 22:10, 22:30 and its 22:20, 22:22 updates). Runs the built app (npm run build:local
// first), with a scratch HOME and the stand-in agents and gh. Needs Google Chrome.  node scripts/e2e-settings.mjs
// - Profile: the GitHub mark at 20px in ink; a photo Declar can't read says so in place of the caption, in --danger
//   (sc-settings-photo-error), and the shared error line below stays empty.
// - Usage: the summary sits in the legend row, Less…More on the right; month labels 6px above the graph; the run table pulled
//   out 14px with rows padded 14px, inset hairlines, and a hovered row filled var(--window) (sc-settings-usage, -usage-runs).
// - Appearance: Theme is three 148x92 preview cards; the picked one has a 2px ink outline (sc-settings-appearance, -dark).
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-settings-')))
const home = join(temp, 'home'), data = join(temp, 'data')
mkdirSync(join(home, 'Projects'), { recursive: true }); mkdirSync(data, { recursive: true })
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
const app = join(home, 'Projects', 'studio')
mkdirSync(join(app, '.declar'), { recursive: true })
execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: app })
writeFileSync(join(app, '.declar/system.json'), JSON.stringify({ version: 2, name: 'studio', description: '', components: {}, guidelines: {}, tokens: { 'space.1': { type: 'dimension', value: { value: 4, unit: 'px' }, description: '' } } }))
// A file that isn't an image, for the photo error (a local file, 4.16)
const notImage = join(temp, 'photo.png'); writeFileSync(notImage, 'not an image')

const port = await freePort()
const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: home, env, stdio: 'ignore' })
const url = 'http://127.0.0.1:' + port
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
const { repo } = await fetch(url + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: app }) }).then(r => r.json())
// Three runs, as the composer keeps them
const at = minutes => new Date(Date.now() - minutes * 60000).toISOString()
mkdirSync(join(data, 'workspaces', repo.id), { recursive: true })
writeFileSync(join(data, 'workspaces', repo.id, 'threads.json'), JSON.stringify([{ id: 't1', title: 'Focus ring in dark', provider: 'claude', created: at(30), messages: [
  { role: 'user', text: 'Focus rings are hard to see' }, { role: 'assistant', text: 'Done', seconds: 7, at: at(29) },
  { role: 'user', text: 'Use spacing.3 for 12px' }, { role: 'assistant', text: 'Done', seconds: 3, at: at(2) },
  { role: 'user', text: 'Import from code' }, { role: 'assistant', text: 'Done', seconds: 22, at: at(1) }] }]))

const failures = []
const expect = (ok, message) => { if (!ok) failures.push(message) }
const browser = sized(await chromium.launch({ channel: 'chrome' }))
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const cssColor = value => page.evaluate(v => { const x = document.createElement('div'); x.style.color = v; document.body.append(x); const c = getComputedStyle(x).color; x.remove(); return c }, value)

  // ---------- Profile
  await page.goto(url + '/#/settings/profile'); await page.waitForTimeout(1500)
  const mark = await page.evaluate(() => { const s = document.querySelector('.sl .mk svg.brand'); const r = s?.getBoundingClientRect(); return s && [Math.round(r.width), Math.round(r.height), getComputedStyle(s).color] })
  expect(mark && mark[0] === 20 && mark[1] === 20 && mark[2] === await cssColor('var(--ink)'), 'Profile: the GitHub mark isn’t 20px in ink, ' + JSON.stringify(mark))
  await page.locator('.who input[type=file]').setInputFiles(notImage); await page.waitForTimeout(800)
  const caption = await page.evaluate(() => { const s = document.querySelector('.who small'); return [s?.textContent, s && getComputedStyle(s).color, document.querySelector('.spane .d-err')?.textContent ?? ''] })
  expect(caption[0] === 'Declar couldn’t read that image. Try a PNG or JPEG.' && caption[1] === await cssColor('var(--danger)') && !caption[2], 'sc-settings-photo-error: ' + JSON.stringify(caption))

  // ---------- Usage
  await page.goto(url + '/#/settings/usage'); await page.waitForTimeout(2000)
  const usage = await page.evaluate(() => {
    const hl = document.querySelector('.heat .hl'), first = hl?.firstElementChild, hm = document.querySelector('.hm'), tab = document.querySelector('.utab'), pane = document.querySelector('.spane')
    const rows = [...document.querySelectorAll('.utab > button.ut')], row = rows[0]
    return { summary: first?.tagName === 'SMALL' ? first.textContent : null, above: !!document.querySelector('.spane > .uh'), hm: hm && getComputedStyle(hm).marginBottom,
      pulled: tab && pane ? Math.round(tab.getBoundingClientRect().left - pane.getBoundingClientRect().left) : null, pad: row && getComputedStyle(row).paddingLeft, top: tab && getComputedStyle(tab).marginTop, rows: rows.length }
  })
  expect(usage.summary === '3 runs in the last 40 weeks · 32s in all' && !usage.above, 'sc-settings-usage: the summary isn’t on the legend’s left, ' + JSON.stringify(usage))
  expect(usage.hm === '6px' && usage.pulled === -14 && usage.pad === '14px' && usage.top === '32px' && usage.rows === 3, 'sc-settings-usage: the table spacing, ' + JSON.stringify(usage))
  await page.locator('.utab > button.ut').nth(1).hover(); await page.waitForTimeout(300)
  const hover = await page.evaluate(() => { const r = document.querySelectorAll('.utab > button.ut')[1]; const s = getComputedStyle(r); return [s.backgroundColor, s.borderTopLeftRadius, getComputedStyle(r.nextElementSibling).backgroundImage] })
  expect(hover[0] === await page.evaluate(() => { const x = document.createElement('div'); x.style.background = 'var(--window)'; document.body.append(x); const c = getComputedStyle(x).backgroundColor; x.remove(); return c }) && hover[1] !== '0px' && hover[2] === 'none',
    'sc-settings-usage-runs: the hovered row isn’t a window fill with its hairlines hidden, ' + JSON.stringify(hover))

  // ---------- Appearance
  await page.goto(url + '/#/settings/appearance'); await page.waitForTimeout(1000)
  await page.locator('.thm button', { hasText: 'Dark' }).click(); await page.waitForTimeout(500)
  const theme = await page.evaluate(() => [...document.querySelectorAll('.thm button')].map(b => { const v = b.querySelector('.thv').getBoundingClientRect(); const s = getComputedStyle(b.querySelector('.thv'))
    return [b.textContent, Math.round(v.width), Math.round(v.height), b.classList.contains('on') ? s.outlineWidth + ' ' + s.outlineOffset : '', b.querySelectorAll('.thp').length] }))
  expect(JSON.stringify(theme) === JSON.stringify([['Light', 148, 92, '', 1], ['Dark', 148, 92, '2px 2px', 1], ['System', 148, 92, '', 2]]) && !await page.locator('.spane .two').count(),
    'sc-settings-appearance-dark: ' + JSON.stringify(theme))
  await page.locator('.thm button', { hasText: 'System' }).click(); await page.waitForTimeout(300)
} catch (error) { failures.push('Stopped: ' + error.message.split('\n')[0]) }
finally { await browser.close(); server.kill(); rmSync(temp, { recursive: true, force: true }) }
if (failures.length) { for (const failure of failures) console.error('✗ ' + failure); process.exit(1) }
console.log('Settings at 1440: the GitHub mark at 20px in ink, the photo error in place of the caption, the Usage table as a .d-row list with its summary in the legend row, and Theme as three preview cards (sc-settings-photo-error, -usage, -usage-runs, -appearance-dark)')
