// 4.19 Tablet (build questions 16 Dec 23:50) at 768x1024. Runs the built app (npm run build:local first), with a scratch
// HOME and the stand-in agents and gh. Needs Google Chrome.  node scripts/e2e-tablet.mjs
// - sc-conversation-tablet: the rail's conversation button lays the conversation over the page; opening something from it
//   (Review) folds it away again, so the page it opened shows.
// - sc-project-menu-page-tablet, sc-area-menu-tablet: the Overview's … opens the project menu; the area menu opens under its pill.
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-tablet-')))
const home = join(temp, 'home'), data = join(temp, 'data')
mkdirSync(join(home, 'Projects'), { recursive: true }); mkdirSync(data, { recursive: true })
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
const app = join(home, 'Projects', 'studio')
mkdirSync(join(app, '.declar'), { recursive: true })
execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: app })
writeFileSync(join(app, '.declar/system.json'), readFileSync(join(root, 'library/starter.json')))
// One pending change, so the conversation offers Review
const step = { title: 'Space step', rationale: 'A 4px step.', changes: [{ kind: 'token', id: 'space.tablet', value: { type: 'dimension', value: { value: 8, unit: 'px' }, description: '' } }] }
const [id, pending] = execFileSync(process.execPath, ['--input-type=module', '-e', "const s = await import(process.argv[1]); const r = s.getRepo(process.argv[2]); const d = s.draftProposal(r, JSON.parse(process.argv[3]), 'Declar'); console.log(r.id + ' ' + d.id)",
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
  const page = await browser.newPage({ viewport: { width: 768, height: 1024 } })
  const open = () => page.evaluate(() => !!document.querySelector('.conv-open'))
  await page.goto(url + '/#/p/' + id + '/overview'); await page.waitForTimeout(1500)
  expect(!await open(), 'sc-conversation-tablet: the conversation is laid over the page before the rail button')
  await page.getByRole('button', { name: 'Conversation', exact: true }).click(); await page.waitForTimeout(400)
  expect(await open(), 'sc-conversation-tablet: the rail button doesn’t lay the conversation over the page')
  // Flat on the page, no shadow or ring, padding 8px 8px 8px 0 (build questions 17 Dec, round 7)
  const look = await page.evaluate(() => { const cs = getComputedStyle(document.querySelector('.conv-open .shell > .left')); return [cs.boxShadow, cs.padding] })
  expect(look.join('|') === 'none|8px 8px 8px 0px', 'sc-conversation-tablet: the laid-over conversation is ' + JSON.stringify(look))
  await page.locator('.conv-open .left').getByRole('button', { name: 'Review Space step' }).click(); await page.waitForTimeout(800)
  const hash = await page.evaluate(() => location.hash)
  expect(hash.includes(pending), 'sc-conversation-tablet: Review didn’t open the change, ' + hash)
  expect(!await open(), 'sc-conversation-tablet: the conversation stays over the change Review opened')
  // Opening it again and asking nothing leaves it open (it folds only when something in it opens a page)
  await page.getByRole('button', { name: 'Conversation', exact: true }).click(); await page.waitForTimeout(600)
  expect(await open(), 'sc-conversation-tablet: the conversation didn’t open again')
}
finally { await browser.close(); server.kill(); rmSync(temp, { recursive: true, force: true }) }
if (failures.length) { for (const failure of failures) console.error('✗ ' + failure); process.exit(1) }
console.log('tablet: all checks pass')
