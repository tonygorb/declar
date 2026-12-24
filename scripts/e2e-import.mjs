// The import's conversation shows Apply's reply and its Check line in every order (D100; usability walk on ba04fdd, design
// research/usability/import-check-ba04fdd.md): apply while "Before I capture your screens" is still open, then Skip screens;
// and Skip screens first, then apply. Each after a reload too. Runs the built app (npm run build:local first) on a scratch
// Mac with two repos that have CSS tokens and no dev script. Needs Google Chrome.  node scripts/e2e-import.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { conversation as showConversation, sized } from './e2e-size.mjs'
import * as words from '../shared/platform.ts'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-import-')))
const home = join(temp, 'home'), data = join(temp, 'data')
mkdirSync(data, { recursive: true })
for (const name of ['apply-first', 'skip-first', 'deep-files', 'url-first']) {
  const path = join(home, 'Projects', name)
  mkdirSync(path, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name }))
  writeFileSync(join(path, 'app.css'), ':root { --page: #ffffff; --ink: #111111; --ink-faint: #cccccc; }\n.a { color: var(--ink); background: var(--page); }\n.b { color: var(--ink-faint); background: var(--page); }\n')
}
// The Fix story's system (tests/fix.test.ts): action.focus follows action.primary, too dark on the Dark surfaces
{
  const path = join(home, 'Projects', 'fix-pending')
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
  const color = (light, dark) => ({ type: 'color', value: hex(light), modes: { Dark: hex(dark) }, description: '' })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name: 'fix-pending', description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': color('#F8F7F4', '#1B1E1C'), 'surface.panel': color('#FFFFFF', '#232824'), 'ink.primary': color('#1D211F', '#F2F3EC'),
    'action.primary': color('#304EE2', '#3452E2'), 'action.text': color('#2D47BD', '#AEBDFF'), 'action.focus': { type: 'color', value: '{action.primary}', description: '' } } }))
}
// An imported system with flat names (no groups; it keeps the source's order): one "Other" table on the Color Overview
{
  const path = join(home, 'Projects', 'flat-import')
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  const color = h => ({ type: 'color', value: { colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) }, description: '' })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name: 'flat-import', description: '', components: {}, guidelines: {}, order: ['accent', 'bg', 'ink'],
    tokens: { accent: color('#304EE2'), bg: color('#FFFFFF'), ink: color('#0A0A0A') } }))
}
// A Primer duplicate: the Library's Primer system in a repo of its own (founder recheck of b0e9245 ran on one)
{
  const path = join(home, 'Projects', 'primer-dup')
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify(JSON.parse(gunzipSync(readFileSync(join(root, 'library/primer.json.gz'))).toString()).system))
}
// Token files as deep as Carbon's (packages/themes/tokens/themes/g10/…): long step rows in a 360px conversation
for (const theme of ['white', 'g10', 'g90', 'g100']) for (const part of ['theme', 'button', 'notification', 'content-switcher']) {
  const dir = join(home, 'Projects', 'deep-files', 'packages', 'themes', 'tokens', 'themes', theme)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, part + '.tokens.json'), JSON.stringify({ [part + '-' + theme + '-background']: { $type: 'color', $value: '#' + (theme.length * 111111).toString(16).slice(0, 6).padEnd(6, '0') } }))
}
// sc-adopt-js-*: an app with @fluentui/tokens installed and no dev script (tools/js_journeys.py's fluent-app)
{
  const path = join(home, 'Projects', 'fluent-app')
  mkdirSync(path, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'fluent-app', dependencies: { '@fluentui/tokens': '1.0.0-alpha.25' } }))
  writeFileSync(join(path, 'package-lock.json'), '{}')
  cpSync(join(root, 'tests/fixtures/packages/fluentui-tokens'), join(path, 'node_modules/@fluentui/tokens'), { recursive: true })
}
// D110 and sc-code-import-nothing: a repo with only a Tailwind 3 config, and one with nothing Declar reads
for (const [name, files] of [['shop', { 'tailwind.config.js': "const palette = require('./palette')\nmodule.exports = { theme: { colors: palette } }\n" }], ['landing', { 'index.html': '<h1>Hi</h1>\n' }]]) {
  const path = join(home, 'Projects', name)
  mkdirSync(path, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name }))
  for (const [file, text] of Object.entries(files)) writeFileSync(join(path, file), text)
}
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
const port = await freePort()
const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: join(home, 'Projects', 'apply-first'), env, stdio: 'ignore' })
const url = 'http://127.0.0.1:' + port
// Declar Starter's tokens in a project of its own, made once when a check needs it (the local app opens no built-in example)
let starter
const starterProject = async () => {
  const into = join(home, 'Projects', 'starter-tokens'); mkdirSync(into, { recursive: true }); execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: into })
  const repo = (await (await fetch(url + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: into }) })).json()).repo.id
  await fetch(url + '/api/workspace/' + repo + '/init', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'starter' }) })
  return repo
}
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }

// E2E_SHOTS=<folder> keeps a picture of each new surface for the frame pass
const shot = (page, name) => process.env.E2E_SHOTS ? page.screenshot({ path: join(process.env.E2E_SHOTS, name + '.png') }) : undefined
const failures = []
const browser = sized(await chromium.launch({ channel: 'chrome' }))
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
const codeDialog = async (page, name) => {
  // The folder list shows the six touched last (.git's time): bring this one to the top
  const now = new Date(); utimesSync(join(home, 'Projects', name, '.git'), now, now)
  // A fresh load reads the folder list again (the app keeps the last read for the next dialog)
  await page.goto('about:blank'); await page.goto(url + '/#/'); await page.waitForTimeout(1200)
  await page.getByText('Import from code').first().click(); await page.waitForTimeout(600)
  if ((await page.locator('[role="dialog"] .repo b').innerText()) !== name) { await page.locator('[role="dialog"] .repo button').click(); await page.waitForTimeout(300); await page.getByRole('button', { name: new RegExp('^' + name) }).first().click() }
  await page.waitForTimeout(1200)
  // No summary line and no helper note (build questions 23:35, 23:50): only a line that needs you
  if (await page.locator('[role="dialog"] .pnote').count()) failures.push(name + ': the Import from code dialog has a helper note')
}
const importRepo = async (page, name) => {
  await codeDialog(page, name)
  if (await page.locator('[role="dialog"] .isum').count()) failures.push(name + ': the Import from code dialog has a summary line')
  // The dialog names the repo only; the files Declar read show in the import's result (sc-code-import, sc-new-project-existing)
  if (await page.locator('[role="dialog"] .pfiles').count()) failures.push(name + ': the Import from code dialog lists files')
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.waitForTimeout(500); await showConversation(page)
  await page.getByRole('button', { name: 'Skip screens' }).waitFor({ timeout: 8000 })
  if (!(await page.getByText(/^Read \S+\.\w+$/).count())) failures.push(name + ': the import\u2019s result names no file it read')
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
  // Show pending on Color tokens shows the pending group with its note and hides the group bar (sc-color-proposed)
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const opened = await (await fetch(url + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: join(home, 'Projects', 'fix-pending') }) })).json()
    await page.goto(url + '/#/p/' + opened.repo.id + '/color/tokens'); await page.waitForTimeout(1200)
    await page.getByLabel('Message Declar').fill('Focus rings are hard to see in dark mode. Fix it.')
    await page.getByRole('button', { name: 'Send' }).click(); await page.waitForTimeout(500)
    // A first message may open the agent picker; choosing Claude Code sends it
    const pick = page.getByRole('menuitemradio', { name: /Claude Code/ }).or(page.getByRole('menuitem', { name: /Claude Code/ }))
    if (await pick.count()) { await pick.first().click(); await page.waitForTimeout(400); const send = page.getByRole('button', { name: 'Send' }); if (await send.isEnabled()) await send.click() }
    // The fix opens its change; the pending change is then on Color tokens
    await page.getByRole('heading', { name: 'Focus ring in dark' }).waitFor({ timeout: 20000 })
    await page.goto(url + '/#/p/' + opened.repo.id + '/color/tokens'); await page.waitForTimeout(1200)
    if (!(await page.locator('.seg').count())) failures.push('Color tokens: no group bar before Show pending')
    await page.getByRole('button', { name: /Show pending/ }).click(); await page.waitForTimeout(500)
    if (!(await page.locator('.pendnote').count())) failures.push('Show pending: no note saying which group is shown')
    if (await page.locator('.seg').count()) failures.push('Show pending: the group bar still shows under the pending group')
    await page.getByRole('button', { name: /Showing/ }).click(); await page.waitForTimeout(500)
    if (!(await page.locator('.seg').count())) failures.push('Show pending off: the group bar did not come back')
    // Apply it, then Revert: the drafted revert's card names Now and Reverted with no line under them, and warns (sc-revert-drafted)
    await page.goto(url + '/#/p/' + opened.repo.id + '/changes/all'); await page.waitForTimeout(1200)
    await page.locator('main').getByText('Focus ring in dark').first().click(); await page.waitForTimeout(1200)
    await page.getByRole('button', { name: 'Apply change' }).first().click(); await page.waitForTimeout(2000)
    await page.getByRole('button', { name: 'Revert' }).click(); await page.waitForTimeout(2000)
    const card = page.locator('.d-thread .d-change').last()
    if (!(await card.getByText('Reverted').count())) failures.push('Revert: no Reverted card in the conversation')
    if (await card.locator('.vline').count()) failures.push('Revert card: a value line under Now and Reverted')
    if (!(await card.locator('.cf svg.i-warning').count())) failures.push('Revert card: "Below 3 again" without its warning icon')
    await page.close()
  }
  // Apply closed the question (design answer 13 Dec 23:17): nothing open above the Applied reply, and Capture screens is offered
  if (await page.getByRole('button', { name: 'Skip screens' }).count()) failures.push('Applied with the question open: "Before I capture your screens" is still open')
  if (!(await page.getByRole('button', { name: 'Capture screens' }).count())) failures.push('Applied with the question open: no Capture screens next step')
  if (!/I’d bring them in as/.test(await conversation(page))) failures.push('Applied with the question open: the import’s summary is missing')
  const said = await conversation(page)
  if (said.indexOf('I’d bring them in as') > said.indexOf('Applied, as version 1.')) failures.push('Applied with the question open: the summary comes after the Applied reply')
  // sc-code-import-uptodate: Import into a system that already has every token is the dialog's red line
  {
    await codeDialog(page, 'apply-first')
    await page.getByRole('button', { name: 'Import', exact: true }).click(); await page.waitForTimeout(1500)
    const red = await page.locator('[role="dialog"] .isum.jerr').innerText().catch(() => '')
    if (red.trim() !== 'The system already has every token in app.css.') failures.push('Up to date: the dialog reads ' + JSON.stringify(red) + ', not the red line sc-code-import-uptodate draws')
    if (await page.locator('[role="dialog"] .d-err').count()) failures.push('Up to date: the dialog also shows a d-err line')
    await page.getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(300)
  }
  // sc-code-import-tailwind (D110) and sc-code-import-nothing: the banner names the file or says nothing was found; Import stays off
  for (const [name, text] of [['shop', 'Declar can’t read this app’s colors yet: tailwind.config.js works them out or brings them in from other files, which only running it would show.'], ['landing', 'Declar found no colors, sizes or fonts to bring in from this repo.']]) {
    await codeDialog(page, name)
    const banner = await page.locator('[role="dialog"] .d-banner').innerText().catch(() => '')
    if (!banner.includes(text) || !banner.includes('Choose another way')) failures.push(name + ': the banner reads ' + JSON.stringify(banner))
    if (!(await page.getByRole('button', { name: 'Import', exact: true }).isDisabled())) failures.push(name + ': Import is on')
    // The error line's icon sits 6px from its words in a dialog (build questions 14:45, approved 14:54)
    const gap = await page.locator('[role="dialog"] .d-banner').first().evaluate(e => getComputedStyle(e).columnGap).catch(() => '(none)')
    if (gap !== '6px') failures.push(name + ': the banner’s gap is ' + gap)
    await shot(page, 'sc-code-import-' + name)
    await page.getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(300)
  }
  // Waiting, then a running URL (rejections 23:55; sc-adopt-permission, sc-adopt-url, sc-adopt-found, sc-adopt)
  {
    const app = createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>App</title><h1>App</h1><a href="/b">B</a>') })
    await new Promise(done => app.listen(0, '127.0.0.1', done))
    const where = 'http://127.0.0.1:' + app.address().port
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.addInitScript(() => { window.__now = false; addEventListener('DOMContentLoaded', () => new MutationObserver(() => {
      for (const tile of document.querySelectorAll('.tile.wait.now')) { const ph = tile.querySelector('.ph')
        if (ph?.textContent === 'Capturing' && getComputedStyle(ph).animationName === 'd-shine' && getComputedStyle(tile, '::after').animationName === 'd-sheen') window.__now = true }
    }).observe(document, { subtree: true, childList: true, attributes: true })) })
    await codeDialog(page, 'url-first')
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await page.getByRole('button', { name: 'Skip screens' }).waitFor({ timeout: 8000 })
    await page.goto(page.url().replace(/#.*/, '') + '#/p/' + (await (await fetch(url + '/api/repos')).json()).find(r => r.name === 'url-first').id + '/screens'); await page.waitForTimeout(1500)
    const stage = await page.evaluate(() => ({ line: document.querySelector('.ws-line.still')?.textContent, meta: document.querySelector('.ws-meta')?.textContent, grid: !!document.querySelector('.sgrid'), head: !!document.querySelector('.d-ph h1'), dot: !!document.querySelector('.ws-wire i'), drawn: document.querySelector('.ws-dm') && getComputedStyle(document.querySelector('.ws-dm')).width }))
    if (stage.line !== 'Waiting for your answer' || stage.meta !== 'Then Declar opens each page of your app and captures it' || stage.grid || stage.head || stage.dot || stage.drawn !== '56px') failures.push('Screens while it waits: ' + JSON.stringify(stage) + ', not sc-adopt-permission’s quiet stage')
    await shot(page, 'sc-adopt-permission')
    const opt = page.getByRole('button', { name: /^Use a running URL/ })
    if (await opt.count()) await opt.first().click()
    const field = page.getByLabel('The app’s address'), go = page.locator('.qcard .opt-url .d-btn')
    await field.fill(where)
    const heights = [await field.evaluate(e => e.getBoundingClientRect().height), await go.evaluate(e => e.getBoundingClientRect().height)]
    if (heights.join() !== '36,36') failures.push('Use a running URL: the field and Capture are ' + heights.join(' and ') + ' px, not 36 (sc-adopt-url)')
    await shot(page, 'sc-adopt-url')
    await go.click()
    await page.waitForTimeout(1500); await shot(page, 'sc-adopt-found')
    await page.getByText('Using ' + where + ', as you asked').first().waitFor({ timeout: 10000 }).catch(() => failures.push('Use a running URL: no "Using ' + where + ', as you asked" step (sc-adopt-found)'))
    if (!(await page.locator('.d-steps li', { hasText: 'as you asked' }).filter({ hasText: ':' + app.address().port }).count())) failures.push('Use a running URL: the step has no :port')
    await page.waitForTimeout(4000)
    if (!(await page.evaluate(() => window.__now))) failures.push('Capturing: the page being captured has no sheen and shimmering "Capturing" label (sc-adopt)')
    await page.close(); app.close()
  }
  // Into a system it already has (sc-adopt-reimport, sc-adopt-reimport-applied): no questions, so Apply is on; the status line
  // names the tokens and the file, changed rows read "· changes"; Apply stays on the change page with Revert
  {
    const css = join(home, 'Projects', 'apply-first', 'app.css')
    writeFileSync(css, readFileSync(css, 'utf8').replace('--ink: #111111;', '--ink: #222222; --accent: #3355ee;'))
    await codeDialog(page, 'apply-first')
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await page.getByRole('button', { name: 'Skip screens' }).click({ timeout: 8000 }).catch(() => {})
    await page.getByRole('button', { name: 'Review', exact: true }).last().click({ timeout: 8000 }).catch(() => {})
    await page.getByRole('button', { name: 'Apply change' }).waitFor({ timeout: 15000 }).catch(() => {})
    await page.waitForTimeout(1500)
    const seen = await page.evaluate(() => ({ status: document.querySelector('.d-ph p')?.textContent?.replace(/\s+/g, ' ').trim(), on: !document.querySelector('.d-ph button.primary')?.disabled,
      changes: [...document.querySelectorAll('.body .tr')].filter(r => /· changes/.test(r.textContent)).length, url: location.hash }))
    if (seen.status !== 'Pending · 2 tokens from app.css · by Declar, just now' || !seen.on || seen.changes !== 1) failures.push('Re-import: ' + JSON.stringify(seen) + ', not sc-adopt-reimport')
    if (!(await page.getByRole('button', { name: 'Apply change' }).count())) { failures.push('Re-import: no change page with Apply change'); throw new Error('re-import') }
    await page.getByRole('button', { name: 'Apply change' }).click(); await page.waitForTimeout(2000)
    const after = await page.evaluate(() => ({ status: document.querySelector('.d-ph p')?.textContent?.replace(/\s+/g, ' ').trim(), revert: [...document.querySelectorAll('.d-ph button')].some(b => b.textContent.trim() === 'Revert'), url: location.hash }))
    if (!/^Applied · version 2 · by you, just now$/.test(after.status ?? '') || !after.revert || after.url !== seen.url) failures.push('Re-import applied: ' + JSON.stringify(after) + ', not sc-adopt-reimport-applied')
  }
  // The JavaScript package's journey to the end (sc-adopt-js-ask, -proposal, -applied): its two steps, the no-dev-script card,
  // Skip screens, the change page with Declar's line, then Applied · version 1 with Revert
  {
    await codeDialog(page, 'fluent-app')
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await page.getByRole('button', { name: 'Skip screens' }).waitFor({ timeout: 15000 }).catch(() => {})
    const said = await conversation(page)
    for (const text of ['JavaScript · @fluentui/tokens 1.0.0-alpha.25 · 7 themes', 'Found 7 themes in @fluentui/tokens, each one a mode', 'This repo has no dev script in package.json. Is the app running somewhere?'])
      if (!said.includes(text)) failures.push('JavaScript package: the conversation has no "' + text + '"')
    await page.getByRole('button', { name: 'Skip screens' }).click().catch(() => {})
    // A finished import opens its change on the right by itself (D113; design, 16 Dec 10:15): no Review click
    if (!await page.getByRole('button', { name: 'Apply change' }).waitFor({ timeout: 10000 }).then(() => true, () => false))
      failures.push('JavaScript package: the finished import didn’t open its change page (D113)')
    const line = await page.evaluate(() => document.querySelector('.d-ph p')?.textContent?.replace(/\s+/g, ' ').trim())
    if (!/^Pending · \d+ tokens from @fluentui\/tokens · by Declar, just now$/.test(line ?? '')) failures.push('JavaScript package: the change page reads ' + JSON.stringify(line) + ' (sc-adopt-js-proposal)')
    // The page as redrawn (approved 16 Dec 10:16): four totals, then each token in its first two themes
    const js = await page.evaluate(() => ({ sum: [...document.querySelectorAll('.body .sum > div')].map(d => d.textContent.replace(/\s+/g, ' ').trim()),
      head: [...(document.querySelector('.body .pt .gh')?.children ?? [])].map(c => c.textContent.trim()), cells: document.querySelector('.body .pt .tr')?.children.length }))
    if (!/^[\d,]+ ?tokens$/.test(js.sum[0] ?? '') || !/colors$/.test(js.sum[1] ?? '') || js.sum[2] !== '7modes' || !/other tokens$/.test(js.sum[3] ?? '') || js.sum.length !== 4)
      failures.push('JavaScript package: the totals read ' + JSON.stringify(js.sum) + ' (sc-adopt-js-proposal)')
    if (!/^Color\d+$/.test(js.head[0] ?? '') || js.head[1] !== 'webLightTheme' || js.head[2] !== 'webDarkTheme' || js.head.length !== 3 || js.cells !== 3) failures.push('JavaScript package: the table reads ' + JSON.stringify(js) + ', not a name and two themes (sc-adopt-js-proposal)')
    await page.getByRole('button', { name: 'Apply change' }).click().catch(() => {})
    await page.locator('.d-ph').getByRole('button', { name: 'Revert' }).waitFor({ timeout: 60000 }).catch(() => {})
    const done = await page.evaluate(() => ({ line: document.querySelector('.d-ph p')?.textContent?.replace(/\s+/g, ' ').trim(), revert: [...document.querySelectorAll('.d-ph button')].some(b => b.textContent.trim() === 'Revert') }))
    await shot(page, 'sc-adopt-js-applied')
    if (done.line !== 'Applied · version 1 · by you, just now' || !done.revert) failures.push('JavaScript package applied: ' + JSON.stringify(done) + ' (sc-adopt-js-applied)')
  }
  // Skip screens first, then apply
  await importRepo(page, 'skip-first')
  await page.getByRole('button', { name: 'Skip screens' }).click(); await page.waitForTimeout(1500)
  await apply(page)
  await expectReply(page, 'Skip screens, then applied')
  if (await page.getByRole('button', { name: 'Capture screens' }).count()) failures.push('Skip screens, then applied: Capture screens is offered though nothing was left open')
  await page.close()
  // Nothing in the conversation passes its content edge (13 Dec 23:20): every turn, step row and question card, at the
  // five sizes, with the screens question open and after Apply
  const sizes = [[1440, 900], [1024, 768], [768, 1024], [390, 844], [360, 740]]
  const outside = async (view, label) => {
    const width = view.viewportSize().width
    if (width < 600) await view.getByRole('tab', { name: 'Conversation' }).click().catch(() => undefined)
    else if (width < 1120 && !(await view.locator('.conv-open').count())) await view.locator('.d-rail button[aria-label="Conversation"]').click().catch(() => undefined)
    await view.waitForTimeout(600)
    const over = await view.evaluate(() => {
      const thread = document.querySelector('.d-thread')
      if (!thread || !thread.getClientRects().length) return ['no conversation on screen']
      const box = thread.getBoundingClientRect(), style = getComputedStyle(thread)
      const left = box.left + parseFloat(style.paddingLeft) - 0.5, right = box.right - parseFloat(style.paddingRight) + 0.5
      // A step whose value is long (npm run dev's error, sc-adopt-wont-start) keeps its label whole and its value inside the edge
      const probe = document.createElement('ul'); probe.className = 'd-steps'
      probe.innerHTML = '<li><svg width="12" height="12"></svg><span>npm run dev</span><span class="v">Error: Cannot find module ' + '/private/tmp/folder'.repeat(8) + '</span></li>'
      thread.appendChild(probe)
      const label = probe.querySelector('span').getBoundingClientRect(), value = probe.querySelector('.v').getBoundingClientRect()
      probe.remove()
      if (label.height > 24 || value.right > right) return ['a step with a long value: its label is ' + Math.round(label.width) + 'x' + Math.round(label.height) + 'px, its value ends at ' + Math.round(value.right) + ' of ' + Math.round(right)]
      return [...thread.querySelectorAll('*')].filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden').flatMap(el => {
        const r = el.getBoundingClientRect()
        return r.width && (r.right > right || r.left < left) ? [el.tagName.toLowerCase() + '.' + [...el.classList].join('.') + ' "' + (el.textContent || '').trim().slice(0, 40) + '" ' + Math.round(r.left) + '..' + Math.round(r.right) + ' of ' + Math.round(left) + '..' + Math.round(right)] : []
      }).slice(0, 3)
    })
    for (const line of over) failures.push(label + ' at ' + width + 'px: ' + line)
  }
  const deep = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await importRepo(deep, 'deep-files')
  const project = deep.url()
  await deep.close()
  for (const [width, height] of sizes) {
    const view = await browser.newPage({ viewport: { width, height } })
    await view.goto(project); await view.waitForTimeout(1500)
    await outside(view, 'The screens question open')
    await view.close()
  }
  const id = /#\/p\/([^/]+)/.exec(project)[1]
  const applier = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await applier.goto(project); await applier.waitForTimeout(800)
  // An empty conversation on the left when Apply is pressed: the pane comes back to the import's conversation and its reply
  await applier.getByRole('button', { name: 'New conversation' }).click(); await applier.waitForTimeout(400)
  await apply(applier)
  // On a busy computer the reply lands a moment after the fixed wait above
  await applier.locator('.d-thread', { hasText: 'Applied, as version 1.' }).waitFor({ timeout: 10000 }).catch(() => undefined)
  if (!(await applier.locator('.d-thread').innerText()).includes('Applied, as version 1.')) failures.push('After Apply from an empty conversation: the left pane does not show the import conversation and its Applied reply')
  await applier.close()
  for (const [width, height] of sizes) {
    const view = await browser.newPage({ viewport: { width, height } })
    await view.goto(url + '/#/p/' + id + '/overview'); await view.waitForTimeout(1500)
    if (!(await view.locator('.body').first().innerText().catch(() => '')).trim()) failures.push('After Apply at ' + width + 'px: the Overview is blank')
    await outside(view, 'After Apply')
    await view.close()
  }
  // A draft from references: a token picked from the draft's Color page shows its swatch in the composer, though the draft
  // isn't applied (sc-references-draft-pick)
  {
    const shot = join(temp, 'settings-dark.png')
    writeFileSync(shot, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'))
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(url + '/#/'); await page.waitForTimeout(1200)
    await page.getByRole('button', { name: /New project/ }).first().click(); await page.waitForTimeout(600)
    await page.getByRole('dialog').getByText('Start from references').click()
    const go = page.getByRole('dialog').getByRole('button', { name: 'Continue' }); if (await go.count()) await go.click()
    // The field row ends in one quiet Add files, for pictures and PDFs (sc-references, card 15 Dec 20:59)
    const addFiles = await page.getByRole('dialog').locator('.radd').evaluate(row => { const b = [...row.querySelectorAll('button')]; const r = row.getBoundingClientRect(), l = b.at(-1)?.getBoundingClientRect(); return { labels: b.map(x => x.textContent), quiet: !!b.at(-1)?.classList.contains('quiet'), gap: l ? Math.round(r.right - l.right) : -1, accept: row.querySelector('input[type=file]')?.getAttribute('accept') } })
    if (JSON.stringify(addFiles.labels) !== '["Add files"]' || !addFiles.quiet || addFiles.gap > 10 || !/image/.test(addFiles.accept || '') || /pdf/.test(addFiles.accept || '') !== words.onMac) failures.push('References dialog: the field row’s button reads ' + JSON.stringify(addFiles) + ', not one quiet Add files at its right end')
    // Into a new folder, the row reads "New folder · <where>" (sc-references)
    const into = await page.getByRole('dialog').locator('.repo small').first().innerText().catch(() => '')
    if (!/^New folder · \S/.test(into) && !/· Git ·|Has a system/.test(into)) failures.push('References dialog: the Into row reads "' + into + '", not "New folder · <where>"')
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles(shot); await page.waitForTimeout(600)
    // The working stage's areas, as they show (sc-references-working: the area is "Radius and borders" everywhere)
    await page.evaluate(() => { window.__pills = new Set(); new MutationObserver(() => document.querySelectorAll('.ws-steps > *').forEach(p => window.__pills.add(p.textContent.trim()))).observe(document.body, { subtree: true, childList: true, characterData: true }) })
    await page.getByRole('button', { name: 'Draft a system' }).click()
    await page.getByText('The draft', { exact: true }).waitFor({ timeout: 20000 })
    // The draft opens on the project's Overview, the page bar reading Overview, the change under Needs you (D045, design 15 Dec 23:45)
    await page.waitForTimeout(800)
    if (!/\/overview$/.test(page.url()) || (await page.locator('.d-sub').first().innerText()).trim() !== 'Overview') failures.push('A draft from references opens on ' + page.url().replace(/^.*#/, '#') + ', not the project’s Overview')
    if (!await page.locator('main').getByText('Needs you', { exact: true }).count()) failures.push('A draft from references: the Overview has no Needs you with the change')
    const pills = await page.evaluate(() => [...window.__pills])
    if (pills.includes('Radius') || !pills.includes('Radius and borders')) failures.push('References working stage: the areas read ' + JSON.stringify(pills) + ', not "Radius and borders"')
    await page.locator('main').getByText('Color', { exact: true }).locator('visible=true').first().click()
    await page.getByText('Draft', { exact: true }).first().waitFor()
    const row = page.locator('main [data-entry], main .tok').first()
    await (await row.count() ? row : page.locator('main').getByText(/^color\./).first()).click(); await page.waitForTimeout(500)
    if (!await page.locator('.th.sw').count()) failures.push('A token picked from a draft from references: its chip in the composer shows no swatch')
    // Sent, the message keeps the chip and its swatch (sc-references-draft-revised)
    await page.getByLabel(/Ask a follow-up|Message Declar/).first().fill('Make it stand out more')
    await page.getByRole('button', { name: 'Send' }).click()
    await page.locator('.d-you .d-tk').first().waitFor({ timeout: 10000 }).catch(() => {})
    if (!await page.locator('.d-you .d-tk .d-sw').count()) failures.push('A message sent with a draft token: its chip shows no swatch')
    // D111: Declar fixes contrast inside its own draft before it shows. The stand-in drafts ink.muted at 3.9 on the page in
    // Dark; applied, Check finds no contrast pair, and the reply names none
    await page.waitForFunction(() => !document.querySelector('.d-status-line'), null, { timeout: 20000 }).catch(() => {})
    await page.waitForTimeout(800)
    const said = await page.locator('.d-thread').innerText()
    if (/fails? contrast/.test(said)) failures.push('D111: the draft’s reply still names a failing contrast pair')
    const fixedIn = /#\/p\/([^/]+)/.exec(page.url())[1]
    const draftWs = await (await fetch(url + '/api/workspace/' + fixedIn)).json()
    const draft = draftWs.proposals.find(p => p.status === 'pending')
    await fetch(url + '/api/workspace/' + fixedIn + '/decision', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: draft.id, decision: 'apply' }) })
    const ran = await (await fetch(url + '/api/workspace/' + fixedIn + '/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ thread: false }) })).text()
    const run = ran.trim().split('\n').map(line => { try { return JSON.parse(line) } catch { return {} } }).find(event => event.type === 'done')?.run
    if (!run) failures.push('D111: Check didn’t run on the applied draft (' + ran.slice(0, 120) + ')')
    else if (run.findings.some(f => f.kind === 'contrast')) failures.push('D111: a fresh draft from references, applied, has contrast findings: ' + run.findings.filter(f => f.kind === 'contrast').map(f => f.title).join('; '))
    await page.close()
  }
  // The Library draws no New project button and no ··· on its cards (sc-library); Projects has New project (sc-projects)
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(url + '/#/library'); await page.getByRole('heading', { name: 'Library' }).waitFor()
    if (await page.getByRole('button', { name: /New project/ }).count()) failures.push('The Library shows a New project button; sc-library draws none')
    if (await page.getByRole('button', { name: /^More for / }).count()) failures.push('A Library card has a ··· button; sc-library draws only Duplicate')
    await page.goto(url + '/#/projects'); await page.getByRole('heading', { name: 'Projects' }).waitFor()
    if (!await page.getByRole('button', { name: /New project/ }).count()) failures.push('Projects has no New project button')
    await page.close()
  }
  // Color Overview by layout (build questions 14 Dec 17:00): Primer and Tailwind as sc-library-color and
  // sc-library-color-tailwind draw them (sections, ramps under step numbers, semantic tables, one line per other group);
  // Declar Starter as sc-color's cards
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const colorOf = async name => {
      await page.goto(url + '/#/library'); await page.getByLabel('Open ' + name).click()
      await page.locator('main').getByText('Color', { exact: true }).locator('visible=true').first().click(); await page.locator('.nz, .cgr').first().waitFor({ timeout: 10000 }).catch(() => {})
      await page.waitForTimeout(500)
    }
    await colorOf('Primer')
    const heads = await page.locator('.nz-h').allInnerTexts(), subs = await page.locator('.nz-h2').allInnerTexts()
    if (heads.map(text => text.replace(/\s+/g, ' ')).join('|') !== 'base 290|semantic 83') failures.push('Primer Color: sections are ' + heads.join(', ') + ', not base 290 and semantic 83')
    if (subs.map(text => text.replace(/\s+/g, ' ')).join('|') !== 'base-color 98|base-display-color 192|bgColor 33|borderColor 30|fgColor 20') failures.push('Primer Color: groups are ' + subs.join(', '))
    if (await page.locator('.rp').first().locator('.hd').count() !== 14) failures.push('Primer Color: base-color has no 14 step columns')
    if (await page.locator('.ctb').count() !== 3) failures.push('Primer Color: semantic has no 3 Sample | Name | Value tables')
    const lines = (await page.locator('.oln b').allInnerTexts()).join('|')
    if (lines !== 'syntax|component (internal)|button|component') failures.push('Primer Color: the other groups are ' + lines)
    if (!(await page.locator('.ol .dl').innerText({ timeout: 2000 }).catch(() => '')).startsWith('60 deprecated, not shown')) failures.push('Primer Color: no "60 deprecated, not shown" line')
    if (!/^#[0-9A-F]{6}$/.test(await page.locator('.ctb .hx span').first().innerText({ timeout: 2000 }).catch(() => ''))) failures.push('Primer Color: a table value is not hex')
    await colorOf('Tailwind CSS')
    if ((await page.locator('.nz-h').allInnerTexts()).map(text => text.replace(/\s+/g, ' ')).join('|') !== 'color 288') failures.push('Tailwind Color: not one section "color 288"')
    if ((await page.locator('.rp .hd').allInnerTexts()).join(' ') !== '50 100 200 300 400 500 600 700 800 900 950') failures.push('Tailwind Color: steps are not 50 to 950')
    if ((await page.locator('.rp .nm').allInnerTexts()).slice(-2).join(' ') !== 'black white') failures.push('Tailwind Color: black and white are not the last rows')
    // Declar Starter's tokens in a project of its own (the local app no longer opens a built-in example; 15 Dec 13:26)
    // At 390 (founder recheck of 6103161): no sideways scroll, a readable Name column with whole hex values, the first
    // section 32px under the count line as at 1440; Tailwind's line says "no modes" (sc-library-color-tailwind)
    for (const [name, size] of [['Primer', 390], ['Primer', 360], ['Tailwind CSS', 390], ['Primer', 768], ['Primer', 1440]]) {
      const narrow = await browser.newPage({ viewport: { width: size, height: 844 } })
      await narrow.goto(url + '/#/library'); await narrow.getByLabel('Open ' + name).click(); await narrow.waitForTimeout(1500)
      await narrow.getByText('Color', { exact: true }).locator('visible=true').first().click({ timeout: 10000 }).catch(() => {}); await narrow.locator('.nz, .cgr').first().waitFor({ timeout: 10000 }).catch(() => {})
      await narrow.waitForTimeout(500)
      const got = await narrow.evaluate(() => { const line = document.querySelector('.d-ph p'), head = document.querySelector('.nz-h'), cell = document.querySelector('.ctb .ctr > :nth-child(2)'), value = document.querySelector('.ctb .hx span')
        const pane = document.querySelector('.body')
        return { body: Math.max(document.documentElement.scrollWidth, pane ? pane.scrollWidth - pane.clientWidth + innerWidth : 0), line: line?.textContent ?? '', gap: line && head ? Math.round(head.getBoundingClientRect().top - line.getBoundingClientRect().bottom) : -1,
          name: cell ? Math.round(cell.getBoundingClientRect().width) : null, cut: value ? value.scrollWidth > value.clientWidth : null,
          // every row and what's in it stays inside the table's column
          spill: [...document.querySelectorAll('.ctb')].some(table => { const edge = table.getBoundingClientRect().right + 0.5
            return [...table.querySelectorAll('.ctr, .ctr > *')].some(e => e.getBoundingClientRect().right > edge) }) } })
      if (got.body > size) failures.push(name + ' Color at ' + size + ': the page scrolls sideways (' + got.body + 'px wide)')
      // 28 on a phone as sc-phone-library-color draws it, 32 wider as sc-library-color does
      const gap = size < 600 ? 28 : 32
      if (got.gap !== gap) failures.push(name + ' Color at ' + size + ': the first section is ' + got.gap + 'px under the count line, not ' + gap)
      if (name === 'Primer' && (got.name === null || got.name < 120 || got.cut !== false)) failures.push(name + ' Color at ' + size + ': the Name column is ' + got.name + 'px or a value is cut')
      // in a wide pane the value's copy button hangs 8px past the row, as sc-library-color draws it (margin-right -8px)
      if (size < 600 && got.spill) failures.push(name + ' Color at ' + size + ': a table row runs past its column')
      // sc-phone-library-color (Approved 14 Dec): names whole, each table and ramp scrolls in its own region, rows line up,
      // ramps keep 40px squares with the name sticky, the Light / Dark picker in the head, two-line group lines, no Duplicate
      if (name === 'Primer' && size < 600) {
        // Fail with words, not a crash, when the Color page didn't open
        if (!await narrow.locator('.ctb').count()) { failures.push(name + ' Color at ' + size + ': no color table'); await narrow.close(); continue }
        const ph = await narrow.evaluate(() => { const vis = e => !!e && e.getBoundingClientRect().width > 0
          const names = [...document.querySelectorAll('.ctb .ctr > :nth-child(2) span')], table = document.querySelector('.ctb'), xs = new Set([...table.querySelectorAll('.ctr > .hx')].map(e => Math.round(e.getBoundingClientRect().right)))
          const ramp = document.querySelector('.rp i'), nm = document.querySelector('.rp .nm'), line = document.querySelector('.oln'), pick = document.querySelector('.d-ph .acts button')
          return { cut: names.filter(e => e.scrollWidth > e.clientWidth + 1).length, own: table.parentElement.classList.contains('xscr') && table.parentElement.scrollWidth > table.parentElement.clientWidth,
            aligned: xs.size === 1, square: ramp ? Math.round(ramp.getBoundingClientRect().width) : 0, sticky: nm ? getComputedStyle(nm).position : '',
            pick: vis(pick) ? pick.textContent : '', two: line ? line.querySelector('.cx') && getComputedStyle(line.querySelector('.cx')).display !== 'none' && line.querySelector('.cx').getBoundingClientRect().top > line.querySelector('em').getBoundingClientRect().bottom : false,
            dup: [...document.querySelectorAll('button')].some(e => /Duplicate/.test(e.textContent) && vis(e)) } })
        if (ph.cut) failures.push('Primer Color at ' + size + ': ' + ph.cut + ' table names are cut')
        if (!ph.own) failures.push('Primer Color at ' + size + ': a table does not scroll sideways in its own region')
        if (!ph.aligned) failures.push('Primer Color at ' + size + ': values do not line up across a table')
        if (ph.square !== 40 || ph.sticky !== 'sticky') failures.push('Primer Color at ' + size + ': ramp squares are ' + ph.square + 'px and the name is ' + ph.sticky)
        if (ph.pick !== 'Light') failures.push('Primer Color at ' + size + ': the Light / Dark picker is not in the head')
        if (!ph.two) failures.push('Primer Color at ' + size + ': a group line is not two lines')
        if (ph.dup) failures.push('Primer Color at ' + size + ': Duplicate is in the phone page bar')
      }
      if (name === 'Tailwind CSS' && got.line !== '288 tokens · no modes') failures.push('Tailwind Color: the line is "' + got.line + '", not "288 tokens · no modes"')
      await narrow.close()
    }
    // A Primer duplicate on a phone (founder recheck of b0e9245): the Light / Dark picker in the head, every ramp in a section
    // on the widest one's 14 columns (792px, as sc-phone-library-color), and no desktop layout while a page loads
    {
      const opened = await (await fetch(url + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: join(home, 'Projects', 'primer-dup') }) })).json()
      const id = opened.repo?.id ?? opened.workspace?.repo?.id ?? opened.id
      for (const size of [390, 360]) {
        const pd = await browser.newPage({ viewport: { width: size, height: 844 } })
        await pd.addInitScript(() => { window.__frames = []; addEventListener('DOMContentLoaded', () => new MutationObserver(() => { if (document.querySelector('.d-pbar') && !document.querySelector('.phone')) window.__frames.push('desktop') }).observe(document.documentElement, { subtree: true, childList: true, attributes: true })) })
        await pd.goto(url + '/#/p/' + id + '/color/contrast'); await pd.locator('.phone .gh').first().waitFor({ timeout: 15000 }).catch(() => {})
        if ((await pd.evaluate(() => window.__frames.length))) failures.push('Primer duplicate Contrast at ' + size + ': the desktop layout shows while the page loads')
        await pd.goto(url + '/#/p/' + id + '/color'); await pd.reload(); await pd.locator('.rpw').first().waitFor({ timeout: 15000 }).catch(() => {})
        const got = await pd.evaluate(() => { const pick = document.querySelector('.d-ph .acts button')
          return { pick: pick && pick.getBoundingClientRect().width > 0 ? pick.textContent : '', ramps: [...document.querySelectorAll('.rpw')].map(e => e.scrollWidth) } })
        if (got.pick !== 'Light') failures.push('Primer duplicate Color at ' + size + ': the Light / Dark picker is not in the head')
        if (got.ramps.join(',') !== '792,792') failures.push('Primer duplicate Color at ' + size + ': the ramp scrollers are ' + got.ramps.join(', ') + 'px, not 792 each')
        await pd.close()
      }
    }
    // Export saves into Downloads (the test's own HOME) and the toast says so with Show in Finder, as sc-export-done draws it
    {
      const opened = await (await fetch(url + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: join(home, 'Projects', 'primer-dup') }) })).json()
      const id = opened.repo?.id ?? opened.workspace?.repo?.id ?? opened.id
      const ex = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      await ex.goto(url + '/#/p/' + id + '/overview'); await ex.waitForTimeout(1500)
      await ex.getByRole('button', { name: /project menu|More/i }).first().click().catch(() => {}); await ex.getByText('Export', { exact: false }).first().click().catch(() => {})
      await ex.locator('.d-dialog .d-btn.primary').click({ timeout: 10000 }).catch(() => {}); await ex.locator('.d-toast').waitFor({ timeout: 10000 }).catch(() => {})
      const said = await ex.locator('.d-toast').innerText().catch(() => '')
      if (!/^Exported primer\.resolver\.json to Downloads\s*Show in (Finder|folder|File Explorer)$/.test(said.trim())) failures.push('Export: the toast reads "' + said.replace(/\s+/g, ' ') + '", not "Exported primer.resolver.json to Downloads · ' + words.showInFiles + '"')
      if (!existsSync(join(home, 'Downloads', 'primer.resolver.json'))) failures.push('Export: primer.resolver.json is not in Downloads')
      const mid = await ex.evaluate(() => { const t = document.querySelector('.d-toast')?.getBoundingClientRect(), page = document.querySelector('main.page')?.getBoundingClientRect(); return t && page ? Math.round(t.x + t.width / 2 - (page.x + page.width / 2)) : null })
      if (mid === null || Math.abs(mid) > 1) failures.push('Export: the toast sits ' + mid + 'px off the page’s center; sc-export-done centers it on the page')
      await ex.close()
    }
    // The Duplicate dialog takes sc-library-duplicate's own styles (hub/frames.css, f-library-duplicate): "Into" is label-strong
    {
      const dup = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      await dup.goto(url + '/#/library'); await dup.getByLabel('Open Primer').click(); await dup.waitForTimeout(1500)
      await dup.getByRole('button', { name: 'Duplicate' }).last().click(); await dup.locator('.d-dialog .dlab').first().waitFor({ timeout: 10000 }).catch(() => {})
      const weight = await dup.locator('.d-dialog .dlab').first().evaluate(e => getComputedStyle(e).fontWeight).catch(() => '')
      if (weight !== '500') failures.push('Duplicate dialog: "Into" is weight ' + weight + ', not 500 as sc-library-duplicate draws it')
      if (await dup.locator('.d-dialog .dupsum, .d-dialog .dupnote').count()) failures.push('Duplicate dialog: a summary or helper note shows; sc-library-duplicate draws none')
      await dup.close()
    }
    // D108 (build questions 15 Dec 22:10): an open question Apply waits on keeps its text where it was asked, loses its buttons
    // once a newer Declar turn arrives, and the latest turn asks it again under "Still open: <the question>"; answering there
    // answers it, and only the latest turn has buttons
    {
      // (made here, not with the other repos, so the import dialogs above list what they did)
      const made = join(home, 'Projects', 'still-open')
      mkdirSync(made, { recursive: true }); execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: made }); writeFileSync(join(made, 'package.json'), '{"name":"still-open"}')
      const post = (path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
      const repo = (await post('/api/workspace/open', { path: made })).repo
      if (!repo) failures.push('Still open: no still-open repo')
      else {
        await post('/api/workspace/' + repo.id + '/library', { id: 'primer' })
        const sp = await browser.newPage({ viewport: { width: 1440, height: 900 } })
        await sp.goto(url + '/#/p/' + repo.id); await sp.locator('.qcard .opt').first().waitFor({ timeout: 10000 }).catch(() => failures.push('Still open: the duplicate asks no question'))
        const asked = await sp.locator('.qcard .q').first().innerText().catch(() => '')
        // A newer Declar turn while the question is open (Declar won't answer in a repo with no system yet, so the thread
        // gets a follow-up written straight into it, as a reply would be saved)
        const file = join(data, 'workspaces', repo.id, 'threads.json'), saved = JSON.parse(readFileSync(file, 'utf8'))
        saved[0].messages.push({ role: 'user', text: 'Which themes does Primer have?' }, { role: 'assistant', text: 'Fourteen, Light and Dark among them.' })
        writeFileSync(file, JSON.stringify(saved))
        await sp.reload(); await sp.locator('.d-turn', { hasText: 'Fourteen, Light and Dark among them.' }).waitFor({ timeout: 10000 }).catch(() => failures.push('Still open: no newer Declar turn'))
        const shown = await sp.evaluate(() => {
          const all = [...document.querySelectorAll('.d-turn')], latest = all.at(-1)
          if (!latest) return { older: 0, olderText: false, still: '', buttons: 0 }
          return { older: all.slice(0, -1).reduce((n, t) => n + t.querySelectorAll('.qcard .opt').length, 0), olderText: all.slice(0, -1).some(t => t.querySelector('.qcard .q')),
            still: latest.querySelector('.qcard .cnt')?.textContent ?? '', buttons: latest.querySelectorAll('.qcard .opt').length }
        })
        if (shown.older) failures.push('Still open: the turn that asked keeps ' + shown.older + ' answer buttons after a newer turn')
        if (!shown.olderText) failures.push('Still open: the question’s text is gone from where it was asked')
        if (shown.still !== 'Still open: ' + asked || !shown.buttons) failures.push('Still open: the latest turn reads "' + shown.still + '" with ' + shown.buttons + ' buttons, not "Still open: ' + asked + '" with the answers')
        else {
          await sp.locator('.d-turn').last().locator('.qcard .opt').first().click(); await sp.waitForTimeout(1500)
          const thread = (await (await fetch(url + '/api/workspace/' + repo.id + '/threads')).json()).flatMap(t => t.messages)
          if (!thread.some(m => m.question?.answer)) failures.push('Still open: answering under the latest turn doesn’t answer the question')
        }
        await sp.close()
      }
    }
    // Library Primer's Contrast page as sc-library-contrast draws it (Failing): whose pairs and where they fail, no banner,
    // Text pairs and Borders under Light, Dark and Dark dimmed on a 1.3fr grid, a translucent fill on the mode's own page,
    // table labels with no stray legend style, and the unconfirmed pairs as one line that opens the same rows
    {
      const cp = await browser.newPage({ viewport: { width: 1440, height: 900 }, fixed: true })  // measured against the 1440 frame
      await cp.goto(url + '/#/library'); await cp.getByLabel('Open Primer').click(); await cp.waitForTimeout(1500)
      await cp.locator('main').getByText('Color', { exact: true }).locator('visible=true').first().click(); await cp.waitForTimeout(1000)
      await cp.getByText('Contrast', { exact: true }).first().click(); await cp.locator('.gh').first().waitFor({ timeout: 15000 }).catch(() => {})
      await cp.getByText('Failing', { exact: true }).first().click(); await cp.waitForTimeout(800)
      const got = await cp.evaluate(() => {
        const heads = [...document.querySelectorAll('.gh')], first = heads[0], row = [...document.querySelectorAll('.tr')].find(r => /sponsors\.muted/.test(r.innerText))
        return { line: document.querySelector('.d-ph p')?.textContent ?? '', banner: !!document.querySelector('.d-banner'),
          groups: heads.map(h => h.firstElementChild?.firstChild?.textContent ?? ''), labels: first ? [...first.querySelectorAll('.hl')].map(e => e.textContent) : [],
          name: first ? Math.round(first.firstElementChild.getBoundingClientRect().width) : 0, lift: first ? Math.round(first.firstElementChild.getBoundingClientRect().top - first.getBoundingClientRect().top) : -1,
          dark: row ? getComputedStyle(row.querySelectorAll('.aa')[1]).backgroundColor : '', quiet: document.querySelector('.qline')?.textContent ?? '' } })
      if (got.line !== '192 pairs from Primer’s own list · 14 themes · 29 fail, all in Dark dimmed') failures.push('Library Primer Contrast: the line is "' + got.line + '"')
      if (got.banner) failures.push('Library Primer Contrast: a banner sits above the pairs; sc-library-contrast draws none')
      if (got.groups.join('|') !== 'Text pairs|Borders') failures.push('Library Primer Contrast: groups are ' + got.groups.join(', '))
      if (got.labels.join('|') !== 'Light|Dark|Dark dimmed') failures.push('Library Primer Contrast: the modes shown are ' + got.labels.join(', '))
      if (Math.abs(got.name - 227) > 1) failures.push('Library Primer Contrast: the name column is ' + got.name + 'px, not 227')
      if (got.lift !== 4) failures.push('Library Primer Contrast: the group heading sits ' + got.lift + 'px under its row top, not 4')
      if (got.dark !== 'rgb(13, 17, 23)') failures.push('Library Primer Contrast: a translucent fill in Dark sits on ' + got.dark + ', not the Dark page')
      if (!/^\d+ more pairs Declar couldn’t confirm are used together·Show$/.test(got.quiet)) failures.push('Library Primer Contrast: the quiet line is "' + got.quiet + '"')
      await cp.locator('.qline button').click().catch(() => {})
      if (!await cp.locator('.qrows .tr').count()) failures.push('Library Primer Contrast: Show opens no rows')
      await cp.close()
      // sc-phone-library-contrast (Approved 14 Dec): one mode on a phone, Dark dimmed first, picked with "Show modes · 1 of 14";
      // one ratio cell per row, names that ellipsize, the body clear of the bottom bar, the quiet line closed
      for (const size of [390, 360]) {
        const ph = await browser.newPage({ viewport: { width: size, height: size === 360 ? 740 : 844 } })
        await ph.goto(url + '/#/library'); await ph.getByLabel('Open Primer').click(); await ph.waitForTimeout(1500)
        await ph.getByText('Color', { exact: true }).locator('visible=true').first().click(); await ph.waitForTimeout(1000)
        await ph.getByText('Contrast', { exact: true }).first().click(); await ph.locator('.gh').first().waitFor({ timeout: 15000 }).catch(() => {})
        await ph.getByText('Failing', { exact: true }).first().click(); await ph.waitForTimeout(800)
        const got = await ph.evaluate(() => { const btn = [...document.querySelectorAll('.d-tbar .d-btn')].find(b => /Show modes/.test(b.textContent)), body = document.querySelector('.phone .body'), pane = body
          return { btn: btn && btn.getBoundingClientRect().width > 100 ? btn.textContent.trim() : '', heads: [...document.querySelectorAll('.pt .gh .hl')].map(e => e.textContent),
            cells: [...document.querySelectorAll('.pt:not(.qrows) .tr')].map(r => r.querySelectorAll('.cr').length), stacked: document.querySelectorAll('.pt .tr .blk + .blk').length,
            pad: body ? getComputedStyle(body).paddingBottom : '', pan: pane ? pane.scrollWidth - pane.clientWidth : -1, quiet: document.querySelector('.qline')?.textContent ?? '' } })
        if (got.btn !== 'Show modes · 1 of 14') failures.push('Library Primer Contrast at ' + size + ': the toolbar shows "' + got.btn + '", not "Show modes · 1 of 14"')
        if (!got.heads.length || got.heads.some(h => h !== 'Dark dimmed')) failures.push('Library Primer Contrast at ' + size + ': the mode shown is ' + got.heads.join(', ') + ', not Dark dimmed alone')
        if (got.cells.length !== 29 || got.cells.some(n => n !== 1) || got.stacked) failures.push('Library Primer Contrast at ' + size + ': rows show ' + [...new Set(got.cells)].join('/') + ' ratio cells (' + got.cells.length + ' rows), ' + got.stacked + ' stacked mode lists')
        if (got.pad !== '88px') failures.push('Library Primer Contrast at ' + size + ': the body clears the bar by ' + got.pad + ', not 88px')
        if (got.pan > 0) failures.push('Library Primer Contrast at ' + size + ': the page scrolls sideways')
        if (!/^108 more pairs Declar couldn’t confirm are used together·Show$/.test(got.quiet)) failures.push('Library Primer Contrast at ' + size + ': the quiet line is "' + got.quiet + '"')
        await ph.close()
      }
      const own = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      await own.goto(url + '/#/p/' + (starter ??= await starterProject()) + '/color/contrast'); await own.locator('.gh').first().waitFor({ timeout: 10000 }).catch(() => {})
      if (!/^Text needs 4\.5, focus rings 3/.test(await own.locator('.d-ph p').innerText().catch(() => ''))) failures.push('Declar Starter Contrast: not sc-color-contrast\'s line')
      await own.close()
    }
    const flat = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const opened = await (await fetch(url + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: join(home, 'Projects', 'flat-import') }) })).json()
    await flat.goto(url + '/#/p/' + opened.repo.id + '/color'); await flat.locator('.nz, .cgr').first().waitFor({ timeout: 10000 }).catch(() => {})
    if ((await flat.locator('.nz-h').allInnerTexts()).map(text => text.replace(/\s+/g, ' ')).join('|') !== 'Other 3' || await flat.locator('.nz-h2').count() || await flat.locator('.ctb .ctr').count() !== 3)
      failures.push('An imported system with flat names: its Color Overview is not one "Other 3" table')
    await flat.close()
    // Duplicate's change: "What comes in" opens the page with no rule above it (sc-library-proposal)
    {
      const into = join(home, 'Projects', 'dup-into'); mkdirSync(into, { recursive: true }); execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: into })
      const repo = (await (await fetch(url + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: into }) })).json()).repo.id
      const made = await (await fetch(url + '/api/workspace/' + repo + '/library', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'primer' }) })).json()
      const change = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      await change.goto(url + '/#/p/' + repo + '/changes/all/' + made.proposal.id); await change.getByRole('heading', { name: 'What comes in' }).waitFor({ timeout: 15000 }).catch(() => {})
      const rule = await change.locator('.sec').first().evaluate(e => getComputedStyle(e).borderTopWidth).catch(() => '')
      if (rule !== '0px') failures.push('Duplicate Primer: a rule (' + rule + ') sits above "What comes in"; sc-library-proposal draws none')
      await change.close()
    }
    const example = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await example.goto(url + '/#/p/' + (starter ??= await starterProject()) + '/color'); await example.locator('.cgr .csw, .nz').first().waitFor({ timeout: 10000 }).catch(() => {})
    if (!await example.locator('.cgr .csw').count() || await example.locator('.nz').count()) failures.push('Declar Starter Color: not sc-color\'s cards')
    await example.close()
    await page.close()
  }
} finally {
  await browser.close()
  server.kill()
  // The server can still be writing as it stops: retry instead of failing the run on ENOTEMPTY
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
console.log('The import’s conversation shows Apply’s reply and its Check line: Apply closes an open screens question and offers Capture screens; Skip screens, then apply; each after a reload. Nothing in the conversation passes its edge at 5 sizes; after Apply the left pane shows the conversation the change came from')
