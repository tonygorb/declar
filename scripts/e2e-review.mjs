// 4.13 Review your app (build questions 16 Dec 20:45, 20:50): a single New screen is approved from its own page. Its header has
// Approve as the screen's one action, with no Draft fixes while it is New (sc-review-new); approving stays on the page, which then
// reads Approved (sc-review-new-approved), and Screens counts it (sc-review-added before, all approved after).
// Runs the built app (npm run build:local first). Needs Google Chrome. node scripts/e2e-review.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-review-')))
const home = join(temp, 'home')
mkdirSync(home, { recursive: true })



const repo = name => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light'], components: {}, guidelines: {}, tokens: {} }))
  return path
}
let step = '', shot
const failures = [], expect = (ok, what) => { if (!ok) failures.push(what) }
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const servers = []
let port = 5100 + Math.floor(Math.random() * 180)
async function serve() {
  // A port a server from an earlier run still holds would answer with that run's code: skip it
  let p = port++
  while (await fetch('http://127.0.0.1:' + p + '/api/boot').then(() => true, () => false)) p = port++
  const data = join(temp, 'data-' + p)
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
  const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
  const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(p)], { cwd: home, env, stdio: 'ignore' })
  servers.push(server)
  const url = 'http://127.0.0.1:' + p
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
  return { url, data }
}
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64')
const sha = c => c.repeat(64)

try {
  for (const width of [1440, 390]) {
    const { url, data } = await serve()
    const id = (await post(url, '/api/workspace/open', { path: repo('rev-' + width) })).repo.id
    // One approved screen and one captured since with no baseline: New (D104)
    const dir = join(data, 'workspaces', id)
    mkdirSync(join(dir, 'captures'), { recursive: true })
    for (const f of ['p0-light.png', 'p1-light.png']) writeFileSync(join(dir, 'captures', f), png)
    const capture = (cid, name, path, pixels) => ({ id: cid, name, path, mode: 'Light', status: 'done', file: cid + '.png', pixels, marks: { title: name, tokens: [], components: [], findings: [] } })
    writeFileSync(join(dir, 'import.json'), JSON.stringify({ thread: 't', started: new Date().toISOString(), status: 'done', steps: [], folder: join(home, 'Projects', 'rev-' + width), url: 'http://localhost:4999/',
      captures: [capture('p0-light', 'Overview', '/', sha('a')), capture('p1-light', 'Settings, Connections', '/#/settings/connections', sha('b'))], questions: [], changes: [], source: { file: 'styles.css', kind: 'css', tokens: 0, colors: 0, modes: [] } }))
    writeFileSync(join(home, 'Projects', 'rev-' + width, '.declar/review.json'), JSON.stringify({ version: 1, screens: [{ path: '/', mode: 'Light', approved: { pixels: sha('a'), at: new Date().toISOString() } }] }))
    const page = await browser.newPage({ viewport: width === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
    page.setDefaultTimeout(15000); shot = page
    const at = what => what + ' at ' + width
    const line = async () => (await page.locator('.d-ph p').first().innerText()).replace(/\s+/g, ' ').trim()

    step = 'sc-review-added'
    await page.goto(url + '/#/p/' + id + '/screens'); await page.waitForTimeout(1500)
    expect(await line() === '2 screens · New 1', at('sc-review-added: Screens reads ' + JSON.stringify(await line())))

    step = 'sc-review-new'
    await page.goto(url + '/#/p/' + id + '/screens/p1-light'); await page.reload(); await page.waitForTimeout(1500)
    // At 390 the head has no actions: Approve sits in the change bar (sc-phone-change)
    const approve = page.getByRole('button', { name: 'Approve', exact: true }).locator('visible=true')
    expect(await approve.count() === 1 && /primary/.test(await approve.getAttribute('class')), at('sc-review-new: the page has Approve'))
    expect(!await page.getByRole('button', { name: /^Draft / }).count(), at('sc-review-new: no Draft fixes while New'))
    expect(await line() === 'New · Light · No findings', at('sc-review-new: the line ' + JSON.stringify(await line())))

    step = 'sc-review-new-approved'
    await approve.click()
    // page.waitForFunction, not locator.waitFor: under E2E_SIZE a locator with no match yet would open the conversation
    await page.waitForFunction(() => /^Approved/.test(document.querySelector('.d-ph p')?.textContent.trim() ?? ''), null, { timeout: 15000 })
    expect(/#\/p\/[^/]+\/screens\/p1-light$/.test(page.url()), at('sc-review-new-approved: stays on the page, ' + page.url()))
    expect(await line() === 'Approved · Light · No findings', at('sc-review-new-approved: the line ' + JSON.stringify(await line())))
    expect(!await page.getByRole('button', { name: 'Approve', exact: true }).count(), at('sc-review-new-approved: Approve is gone'))
    await page.goto(url + '/#/p/' + id + '/screens'); await page.reload(); await page.waitForTimeout(1500)
    expect(await line() === '2 screens · all approved', at('sc-review-new-approved: Screens then reads ' + JSON.stringify(await line())))

    if (width === 1440) {
      step = 'sc-review-big-approved'
      // Two New screens and one approved page the capture didn't reach: Approve all keeps both and drops the Not found one
      writeFileSync(join(dir, 'captures', 'p2-light.png'), png)
      writeFileSync(join(dir, 'import.json'), JSON.stringify({ thread: 't', started: new Date().toISOString(), status: 'done', steps: [], folder: join(home, 'Projects', 'rev-' + width), url: 'http://localhost:4999/',
        captures: [capture('p0-light', 'Overview', '/', sha('a')), capture('p1-light', 'Settings, Connections', '/#/settings/connections', sha('c')), capture('p2-light', 'Library', '/#/library', sha('d'))], questions: [], changes: [], source: { file: 'styles.css', kind: 'css', tokens: 0, colors: 0, modes: [] } }))
      writeFileSync(join(home, 'Projects', 'rev-' + width, '.declar/review.json'), JSON.stringify({ version: 1, screens: [{ path: '/', mode: 'Light', approved: { pixels: sha('a'), at: new Date().toISOString() } }, { path: '/#/gone', mode: 'Light', approved: { pixels: sha('e'), at: new Date().toISOString() } }] }))
      await page.goto(url + '/#/p/' + id + '/screens'); await page.reload(); await page.waitForTimeout(1500)
      const all = page.getByRole('button', { name: 'Approve all' })
      expect(await all.count() === 1, at('sc-review-big: Approve all shows, ' + JSON.stringify(await line())))
      await all.click()
      await page.waitForFunction(() => !document.querySelector('.behind.many'))
      await page.waitForTimeout(600)
      expect(await line() === '3 screens · all approved' && !await page.getByText('Not found').count(), at('sc-review-big-approved: ' + JSON.stringify(await line())))
    }
    await page.close()
  }
} catch (error) { failures.push(step + ': ' + error.message.split('\n')[0]); if (process.env.SHOT && shot) await shot.screenshot({ path: process.env.SHOT }).catch(() => {}) }
finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('A single New screen at 1440 and 390: its page has Approve as its one action, approving stays on the page as Approved, and Screens counts it')
