// The import's conversation shows Apply's reply and its Check line in every order (D100; usability walk on ba04fdd, design
// research/usability/import-check-ba04fdd.md): apply while "Before I capture your screens" is still open, then Skip screens;
// and Skip screens first, then apply. Each after a reload too. Runs the built app (npm run build:local first) on a scratch
// Mac with two repos that have CSS tokens and no dev script. Needs Google Chrome.  node scripts/e2e-import.mjs
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-import-')))
const home = join(temp, 'home'), data = join(temp, 'data')
mkdirSync(data, { recursive: true })
for (const name of ['apply-first', 'skip-first']) {
  const path = join(home, 'Projects', name)
  mkdirSync(path, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name }))
  writeFileSync(join(path, 'app.css'), ':root { --page: #ffffff; --ink: #111111; --ink-faint: #cccccc; }\n.a { color: var(--ink); background: var(--page); }\n.b { color: var(--ink-faint); background: var(--page); }\n')
}
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
const port = 4440 + Math.floor(Math.random() * 50)
const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: join(root, 'tests/fixtures/bin') + ':' + process.env.PATH }
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: join(home, 'Projects', 'apply-first'), env, stdio: 'ignore' })
const url = 'http://127.0.0.1:' + port
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }

const failures = []
const browser = await chromium.launch({ channel: 'chrome' })
const conversation = async page => (await page.locator('.d-turn').allInnerTexts()).join('\n')
const expectReply = async (page, label) => {
  for (const reload of [false, true]) {
    if (reload) { await page.reload(); await page.waitForTimeout(1500) }
    const text = await conversation(page)
    const where = label + (reload ? ', after a reload' : '')
    if (!/Applied, as version 1\./.test(text)) failures.push(where + ': no "Applied, as version 1." in the conversation')
    if (!/Checked it: /.test(text)) failures.push(where + ': no "Checked it:" line')
    if (!(await page.getByRole('button', { name: 'Publish version 1' }).count())) failures.push(where + ': no Publish version 1')
  }
}
const importRepo = async (page, name) => {
  await page.goto(url + '/#/'); await page.waitForTimeout(800)
  await page.getByText('Import from code').first().click(); await page.waitForTimeout(600)
  if ((await page.locator('[role="dialog"] .repo b').innerText()) !== name) { await page.locator('[role="dialog"] .repo button').click(); await page.waitForTimeout(300); await page.getByRole('button', { name: new RegExp('^' + name) }).first().click() }
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByRole('button', { name: 'Skip screens' }).waitFor({ timeout: 8000 })
}
// The change page's Apply change, reached from Changes as the walk did, whatever the conversation shows
const apply = async page => {
  const id = /#\/p\/([^/]+)/.exec(page.url())[1]
  const proposals = await (await fetch(url + '/api/workspace/' + id)).json().then(ws => ws.proposals)
  await page.goto(url + '/#/p/' + id + '/changes/all/' + proposals[0].id); await page.waitForTimeout(1200)
  await page.getByRole('button', { name: 'Apply change' }).first().click()
  await page.waitForTimeout(2500)
}
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  // Apply while the screens question is open, then Skip screens
  await importRepo(page, 'apply-first')
  await apply(page)
  await expectReply(page, 'Applied with the question open')
  // Apply closed the question (design answer 13 Dec 23:17): nothing open above the Applied reply, and Capture screens is offered
  if (await page.getByRole('button', { name: 'Skip screens' }).count()) failures.push('Applied with the question open: "Before I capture your screens" is still open')
  if (!(await page.getByRole('button', { name: 'Capture screens' }).count())) failures.push('Applied with the question open: no Capture screens next step')
  if (!/I’d bring them in as/.test(await conversation(page))) failures.push('Applied with the question open: the import’s summary is missing')
  const said = await conversation(page)
  if (said.indexOf('I’d bring them in as') > said.indexOf('Applied, as version 1.')) failures.push('Applied with the question open: the summary comes after the Applied reply')
  // Skip screens first, then apply
  await importRepo(page, 'skip-first')
  await page.getByRole('button', { name: 'Skip screens' }).click(); await page.waitForTimeout(1500)
  await apply(page)
  await expectReply(page, 'Skip screens, then applied')
  if (await page.getByRole('button', { name: 'Capture screens' }).count()) failures.push('Skip screens, then applied: Capture screens is offered though nothing was left open')
  await page.close()
} finally {
  await browser.close()
  server.kill()
  rmSync(temp, { recursive: true, force: true })
}
if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
console.log('The import’s conversation shows Apply’s reply and its Check line: Apply closes an open screens question and offers Capture screens; Skip screens, then apply; each after a reload')
