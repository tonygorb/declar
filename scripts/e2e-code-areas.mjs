// 4.12 Areas (build questions 16 Dec 20:00): an area with no tokens whose code writes out borders, shadows or motion makes
// tokens from them as one change (sc-change-borders, sc-change-elevation, sc-change-motion); applying it stays on the change
// page (sc-change-borders-applied, -elevation-applied, -motion-applied) and the area then lists the tokens (sc-radius-borders,
// sc-elevation-tokens, sc-motion-tokens). At 1440 and 390. Runs the built app (npm run build:local first). Needs Google Chrome.
// node scripts/e2e-code-areas.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-code-areas-')))
const home = join(temp, 'home')
mkdirSync(home, { recursive: true })
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const repo = name => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true }); mkdirSync(join(path, 'src'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  // Borders in 61 places as 2 widths, 9 shadows, one transition (the frames' counts)
  writeFileSync(join(path, 'src/styles.css'), ':root {\n  --surface: #ffffff;\n}\n' + '.s1 { box-shadow: 0 1px 1px #272b2310; }\n.s2 { box-shadow: 0 2px 4px #25388832; }\n.s3 { box-shadow: 0 7px 20px #1c295920; }\n.s4 { box-shadow: 8px 0 22px #2222; }\n.s5 { box-shadow: 0 7px 24px #2223; }\n.s6 { box-shadow: 0 7px 24px #2225; }\n.s7 { box-shadow: 0 10px 32px #12171319; }\n.s8 { box-shadow: -10px 0 35px #151e171c; }\n.s9 { box-shadow: 0 18px 60px #1b221e32; }\n' + Array.from({ length: 61 }, (_, i) => '.b' + i + ' { border: ' + (i % 2 ? 2 : 1) + 'px solid #dddddd; }\n').join('') + '.fade { transition: opacity 0.9s linear; }\n')
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': { type: 'color', value: hex('#F8F7F4'), modes: { Dark: hex('#1B1E1C') }, description: '' }, 'radius.control': { type: 'dimension', value: { value: 8, unit: 'px' }, description: '' } } }))
  execFileSync('git', ['add', '-A'], { cwd: path }); execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'init'], { cwd: path })
  return path
}
let step = '', shot
const failures = [], expect = (ok, what) => { if (!ok) failures.push(what) }
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const servers = []
let port = await freePort()
async function serve() {
  // A port a server from an earlier run still holds would answer with that run's code: skip it
  const p = await freePort()
  const data = join(temp, 'data-' + p)
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
  const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
  const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(p)], { cwd: home, env, stdio: 'ignore' })
  servers.push(server)
  const url = 'http://127.0.0.1:' + p
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
  return url
}
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())

try {
  for (const width of [1440, 390]) {
    const url = await serve()
    const id = (await post(url, '/api/workspace/open', { path: repo('code-' + width) })).repo.id
    const page = await browser.newPage({ viewport: width === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
    page.setDefaultTimeout(20000); shot = page
    const at = what => what + ' at ' + width
    const cases = [
      ['radius', 'Make tokens from them', 'sc-change-borders', 'Add 2 border tokens', 'Border and outline widths are written out in 61 places, as 2 different widths. Each becomes a token (border.1 the thinnest to border.2 the thickest) and each place reads its token. Style and color stay as written. Nothing changes on screen. The variables are defined in src/styles.css.', '2 tokens, 61 places', ['border.1 New · 1px', 'border.2 New · 2px']],
      ['elevation', 'Make tokens from them', 'sc-change-elevation', 'Add 9 elevation tokens', 'The 9 shadows in your code get names, from the softest to the strongest. Nothing changes on screen.', '9', ['9 places change Each reads its name from src/styles.css'],
        { names: ['elevation.1 0 1px 1px #272b2310', 'elevation.2 0 2px 4px #25388832', 'elevation.3 0 7px 20px #1c295920', 'elevation.4 8px 0 22px #2222', 'elevation.5 0 7px 24px #2223', 'elevation.6 0 7px 24px #2225', 'elevation.7 0 10px 32px #12171319', 'elevation.8 -10px 0 35px #151e171c', 'elevation.9 0 18px 60px #1b221e32'], why: 'The 9 shadows in your code have names now, from the softest to the strongest. Nothing changed on screen.', rows: ['9 places changed Each reads its name from src/styles.css'] }],
      ['motion', 'Make tokens from them', 'sc-change-motion', 'Add 1 duration token and 1 easing token', 'Transitions and animations write out 1 duration and 1 easing in 1 place. Each becomes a token and each place reads its token. Nothing changes on screen. The variables are defined in src/styles.css.', '2 tokens, 1 place', ['duration.base New · 0.9s', 'easing.linear New · linear']]]
    for (const [area, button, frame, title, why, count, rows, applied] of cases) {
      step = frame
      await page.goto(url + '/#/p/' + id + '/' + area); await page.waitForTimeout(1200)
      if (width === 390) { const tab = page.getByRole('tab', { name: 'Page' }); if (await tab.count()) await tab.click() }
      await page.getByRole('button', { name: button }).click()
      // page.waitForFunction, not locator.waitFor: under E2E_SIZE a locator with no match yet would open the conversation
      await page.waitForFunction(t => [...document.querySelectorAll('h1, h2, h3')].some(h => h.textContent.trim() === t), title, { timeout: 20000 })
      const read = async () => page.evaluate(() => ({
        why: document.querySelector('.why')?.innerText.trim(), count: document.querySelector('h2.s small')?.textContent,
        rows: [...document.querySelectorAll('.pfl .pf')].map(r => r.querySelector('b').textContent + ' ' + (r.querySelector('small').title || r.querySelector('small').textContent)),
        names: [...document.querySelectorAll('.cp .ovg2 .ovk')].map(k => k.innerText.trim().replace(/\s*\n\s*/g, ' ')), stage: !!document.querySelector('.cmp, .stage'), files: document.querySelectorAll('.pfl').length }))
      const seen = await read()
      expect(seen.why === why, at(frame + ': the why reads ' + JSON.stringify(seen.why)))
      expect(seen.count === count, at(frame + ': What changes counts ' + JSON.stringify(seen.count)))
      expect(JSON.stringify(seen.rows) === JSON.stringify(rows), at(frame + ': rows ' + JSON.stringify(seen.rows)))
      // Shadows have a page of their own (sc-change-elevation, 23 Dec): each name as a card, and what changes in one row
      if (applied) expect(JSON.stringify(seen.names) === JSON.stringify(applied.names), at(frame + ': names ' + JSON.stringify(seen.names)))
      step = frame + '-applied'
      await page.getByRole('button', { name: 'Apply change' }).first().click()
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Revert'), null, { timeout: 20000 })
      const done = await read(), line = await page.locator('.d-ph').innerText()
      expect(/Applied/.test(line) && /version \d+/.test(line) && (applied ? /not published yet/.test(line) : !/not published yet/.test(line) && /Wrote .+\. Your app shows it now\. Declar didn’t build it or compare its screens, so look at it before you publish\./.test(line)), at(frame + '-applied: stays on the change page, Applied, ' + JSON.stringify(line)))
      expect(done.why === (applied?.why ?? why) && JSON.stringify(done.rows) === JSON.stringify(applied?.rows ?? rows) && (!applied || JSON.stringify(done.names) === JSON.stringify(applied.names)), at(frame + '-applied: the page still reads as before, ' + JSON.stringify(done.rows)))
    }
    step = 'sc-elevation-tokens'
    await page.goto(url + '/#/p/' + id + '/elevation'); await page.waitForTimeout(1000)
    expect(await page.locator('.ovg2 .ovk .shc').count() === 9, at('sc-elevation-tokens: nine tiles'))
    await page.goto(url + '/#/p/' + id + '/motion'); await page.waitForTimeout(1000)
    expect(await page.locator('.ovg2 .ovk .mvt').count() === 2, at('sc-motion-tokens: two tiles'))
    await page.close()
  }
} catch (error) { failures.push(step + ': ' + error.message.split('\n')[0]); if (process.env.SHOT && shot) await shot.screenshot({ path: process.env.SHOT }).catch(() => {}) }
finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Borders, elevation and motion become tokens from the code at 1440 and 390: each change page reads as drawn, stays put once applied, and the area lists the tokens')
