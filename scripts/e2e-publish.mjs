// Publish journeys (design 4.5, build questions 16 Dec 14:15): each on a scratch repo whose GitHub is a local bare repo and the
// scripted gh (tests/fixtures/bin/gh). Never reaches GitHub. Runs the built app (npm run build:local first). Needs Google
// Chrome.  node scripts/e2e-publish.mjs
//   merged: PR #1 merges on GitHub; Changes reads "Version 2 · merged as PR #1" with main's banner; Update from main says
//   "Pulled 2 commits from main, PR #1 among them. This copy now matches main." and Changes adds "up to date with main"
//   (sc-publish-merged, sc-publish-up-to-date).
//   conflict: main changed line 51 too; Publish says so with Ask Declar to redraft, which closes it and sends "Redraft “Focus ring
//   in dark” on the latest main."; Declar reads main's line (D114) and drafts a new pending change on it, open on the right,
//   the applied one still Applied; Apply moves the copy to main and Publish is up to date (sc-publish-conflict, -redraft-running, -redrafted).
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-publish-')))
const home = join(temp, 'home'), gh = join(temp, 'gh'), data = join(temp, 'data')
for (const dir of [join(home, 'Projects'), gh, data]) mkdirSync(dir, { recursive: true })
writeFileSync(join(gh, 'state.json'), JSON.stringify({ next: 1, prs: [] }))
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const css = Array.from({ length: 60 }, (_, i) => i === 50 ? 'button:focus-visible { outline: 2px solid var(--blue); }' : '.rule-' + (i + 1) + ' { margin: 0; }').join('\n') + '\n'

// A project whose GitHub is remotes/<name>.git: main has the system and a stylesheet; app is the checkout Declar opens, other a teammate's
function project(name) {
  const remote = join(temp, 'remotes', name + '.git'), origin = 'https://github.com/tester/' + name + '.git'
  mkdirSync(remote, { recursive: true })
  git(remote, 'init', '-q', '--bare', '-b', 'main')
  const clone = dir => {
    const path = join(dir, name)
    mkdirSync(dir, { recursive: true })
    git(dir, 'clone', '-q', remote, path)
    git(path, 'config', 'user.name', 'Test user'); git(path, 'config', 'user.email', 'test@example.invalid')
    git(path, 'remote', 'set-url', 'origin', origin); git(path, 'config', 'url.' + remote + '.insteadOf', origin)
    return path
  }
  const seed = clone(join(temp, 'seed'))
  git(seed, 'checkout', '-q', '-b', 'main')
  mkdirSync(join(seed, '.declar')); mkdirSync(join(seed, 'src'))
  writeFileSync(join(seed, '.declar/system.json'), readFileSync(join(root, 'library/starter.json')))
  writeFileSync(join(seed, 'src/styles.css'), css)
  git(seed, 'add', '.'); git(seed, 'commit', '-q', '-m', 'Initial'); git(seed, 'push', '-q', 'origin', 'main')
  const app = clone(join(home, 'Projects')), other = clone(join(temp, 'other'))
  // One applied change: the focus ring in Dark, with the line of code it edits
  const focus = { title: 'Focus ring in dark', rationale: 'Keyboard users follow the ring; in Dark it reads below 3.', changes: [
    { kind: 'token', id: 'ring', value: { type: 'color', value: '{black.a8}', description: 'The ring around objects and focus.', modes: { Dark: '{white.a12}' } } },
    { kind: 'code', id: 'src/styles.css', value: { edits: [{ line: 51, before: 'button:focus-visible { outline: 2px solid var(--blue); }', after: 'button:focus-visible { outline: 2px solid var(--ring); }' }] } }] }
  const id = execFileSync(process.execPath, ['--input-type=module', '-e', "const s = await import(process.argv[1]); const r = s.getRepo(process.argv[2]); const d = s.draftProposal(r, JSON.parse(process.argv[3]), 'Declar'); s.decideProposal(r, d.id, 'apply'); console.log(r.id)",
    join(root, 'server/store.ts'), app, JSON.stringify(focus)], { env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data }, encoding: 'utf8' }).trim()
  return { id, app, other }
}
const merged = project('merged'), conflict = project('conflict'), closed = project('closed'), local = project('local'), flaky = project('flaky')
// Two commits made here that aren't on GitHub yet (sc-publish-local-commits)
for (const name of ['notes.md', 'todo.md']) { writeFileSync(join(local.app, name), name + '\n'); git(local.app, 'add', name); git(local.app, 'commit', '-q', '-m', 'Add ' + name) }
// main changes the line the applied change edits, on GitHub
const mainLine = 'button:focus-visible { outline: 3px solid var(--accent); }'
writeFileSync(join(conflict.other, 'src/styles.css'), css.replace('button:focus-visible { outline: 2px solid var(--blue); }', mainLine))
git(conflict.other, 'commit', '-q', '-am', 'Thicker focus ring'); git(conflict.other, 'push', '-q', 'origin', 'main')

const port = await freePort()
const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, FAKE_GH_DIR: gh, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: merged.app, env, stdio: process.env.E2E_LOG ? 'inherit' : 'ignore' })
const url = 'http://127.0.0.1:' + port
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }

const failures = []
const expect = (ok, message) => { if (!ok) failures.push(message) }
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const headLine = () => page.locator('.d-ph p').first().innerText().catch(() => '')
const shot = async name => { if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, 'app-' + name + '.png') }) }
const dialog = page.locator('[role="dialog"]')
// The error line's icon sits 6px from its words in a dialog (build questions 14:45, approved 14:54)
const bannerGap = async frame => { const gap = await dialog.locator('.d-banner').first().evaluate(e => getComputedStyle(e).columnGap).catch(() => '(none)'); expect(gap === '6px', frame + ': the error line’s gap is ' + gap) }
const open = async project => { await page.goto(url); await page.evaluate(path => fetch('/api/workspace/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) }), project.app); await page.goto(url + '/#/p/' + project.id + '/changes'); await page.reload(); await page.waitForTimeout(800) }
try {
  // ---------- merged, up to date (sc-publish-merged, sc-publish-up-to-date)
  await open(merged)
  await page.getByRole('button', { name: 'Publish', exact: true }).first().click()
  await page.getByRole('button', { name: 'Create draft PR' }).click()
  await page.getByText(/^Opened draft pull request #1 with 2 files/).first().waitFor({ timeout: 20000 })
  expect(/^Version 2 · published as PR #1$/.test(await headLine()), 'sc-publish-focus-done: Changes reads “' + await headLine() + '”')
  // D129 (sc-change-published-draft, -ready): the change page names the draft and has Ready for review beside Copy link and Open on GitHub
  await page.locator('a.li.chl').first().click(); await page.waitForTimeout(800); await shot('d129')
  await page.locator('.d-ph').last().getByRole('button', { name: 'Ready for review' }).waitFor({ timeout: 10000 }).catch(() => failures.push('sc-change-published-draft: no Ready for review on the change page'))
  const changeLine = () => page.locator('.d-ph p').last().innerText().catch(() => '')
  expect(/^Published\s·\sdraft PR #1 · /.test(await changeLine()), 'sc-change-published-draft: the change reads “' + await changeLine() + '”')
  expect(await page.locator('.d-ph').last().getByRole('button', { name: 'Copy link' }).count() === 1 && await page.locator('.d-ph').last().getByRole('link', { name: 'Open on GitHub' }).count() === 1, 'sc-change-published-draft: no Copy link or Open on GitHub')
  // On a phone (sc-phone-change-published-draft): More, Open on GitHub, Ready for review in the bar; More holds Revert and Copy link
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400)
  const phoneBar = page.locator('.d-cbar')
  expect(JSON.stringify(await phoneBar.locator('button, a').evaluateAll(els => els.map(e => e.getAttribute('aria-label') || e.textContent.trim()))) === '["More","Open on GitHub","Ready for review"]', 'sc-phone-change-published-draft: the bar holds ' + JSON.stringify(await phoneBar.locator('button, a').allInnerTexts()))
  await phoneBar.getByRole('button', { name: 'More' }).click()
  expect(JSON.stringify(await page.locator('.d-menu .it').allInnerTexts()) === '["Copy link","Revert"]', 'sc-phone-change-published-draft: More holds ' + JSON.stringify(await page.locator('.d-menu .it').allInnerTexts()))
  await page.waitForTimeout(600); await shot('d129-phone')
  await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(400)
  await page.locator('.d-ph').last().getByRole('button', { name: 'Ready for review' }).click()
  await page.waitForFunction(() => /PR #1, ready for review/.test([...document.querySelectorAll('.d-ph p')].at(-1)?.textContent ?? ''), null, { timeout: 10000 }).catch(async () => failures.push('sc-change-published-ready: the change reads “' + await changeLine() + '”'))
  expect(await page.locator('.d-ph').last().getByRole('button', { name: 'Ready for review' }).count() === 0, 'sc-change-published-ready: Ready for review is still there')
  await page.locator('.d-ph a', { hasText: 'Changes' }).first().click()
  await page.waitForFunction(() => /^Version 2 · published as PR #1$/.test(document.querySelector('.d-ph p')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => undefined)
  // GitHub merges it: the branch and a merge commit land on main, two commits
  const state = JSON.parse(readFileSync(join(gh, 'state.json'), 'utf8'))
  const branch = state.prs[0].headRefName
  git(merged.other, 'fetch', '-q', 'origin', branch); git(merged.other, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #1', 'FETCH_HEAD'); git(merged.other, 'push', '-q', 'origin', 'main')
  state.prs[0].state = 'MERGED'; writeFileSync(join(gh, 'state.json'), JSON.stringify(state))
  await page.reload()
  await page.getByText('PR #1 was merged. main has 2 new commits, and they touch .declar/system.json and src/styles.css. Bring them in before you publish again?').first().waitFor({ timeout: 20000 })
  await page.waitForTimeout(500)
  expect(await headLine() === 'Version 2 · merged as PR #1', 'sc-publish-merged: Changes reads “' + await headLine() + '”')
  expect(await page.getByText('main already has version 2. Apply a change to publish again.').count() === 1, 'sc-publish-merged: no “main already has version 2” banner')
  expect(await page.getByRole('button', { name: 'Publish', exact: true }).first().isDisabled(), 'sc-publish-merged: Publish is on')
  await shot('publish-merged')
  await page.locator('.d-next').getByRole('button', { name: 'Update from main' }).click()
  await page.getByText('Pulled 2 commits from main, PR #1 among them. This copy now matches main.').first().waitFor({ timeout: 20000 }).catch(() => undefined)
  const said = await page.getByText(/^Pulled 2 commits from main/).last().innerText().catch(() => '(none)')
  expect(said === 'Pulled 2 commits from main, PR #1 among them. This copy now matches main.', 'sc-publish-up-to-date: Declar says “' + said + '”')
  const next = await page.locator('.d-next').last().getByRole('button').allInnerTexts()
  expect(next.join('|') === 'See the 2 commits', 'sc-publish-up-to-date: its buttons are ' + JSON.stringify(next))
  await page.waitForTimeout(500)
  expect(await headLine() === 'Version 2 · merged as PR #1 · up to date with main', 'sc-publish-up-to-date: Changes reads “' + await headLine() + '”')
  expect(git(merged.app, 'status', '--porcelain') === '', 'sc-publish-up-to-date: the checkout isn’t clean: ' + git(merged.app, 'status', '--porcelain'))
  await shot('publish-up-to-date')
  // ---------- conflict, redraft on main (sc-publish-conflict, -redraft-running, -redrafted; D114)
  // Opened as a project, as Open folder does
  await page.evaluate(path => fetch('/api/workspace/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) }), conflict.app)
  await page.goto(url + '/#/p/' + conflict.id + '/changes'); await page.reload(); await page.waitForTimeout(800)
  await page.getByRole('button', { name: 'Publish', exact: true }).first().click()
    await dialog.getByText('main changed src/styles.css on the same lines. Nothing was merged.').waitFor({ timeout: 20000 })
    await bannerGap('sc-publish-conflict')
  expect(await dialog.getByText('1 commit behind').count() === 1, 'sc-publish-conflict: no “1 commit behind”')
  await shot('publish-conflict')
  await dialog.getByRole('button', { name: 'Ask Declar to redraft' }).click()
  await page.getByText('Redraft “Focus ring in dark” on the latest main.').first().waitFor({ timeout: 10000 })
  await dialog.waitFor({ state: 'detached', timeout: 3000 }).catch(() => undefined)
  expect(await dialog.count() === 0, 'sc-publish-redraft-running: Publish stays open')
  const reply = page.getByText(/^main now draws the ring on line 51 of src\/styles\.css with var\(--accent\)\./).first()
  await reply.waitFor({ timeout: 30000 }).catch(() => undefined)
  const replied = await reply.innerText().catch(() => '(none)')
  expect(/this redraft edits main’s line\.$/.test(replied), 'sc-publish-redrafted: Declar says “' + replied + '”')
  await page.waitForTimeout(800)
  const all = JSON.parse(await page.evaluate(id => fetch('/api/workspace/' + id).then(r => r.text()), conflict.id)).proposals
  const redraft = all.find(item => item.status === 'pending'), first = all.find(item => item.status === 'applied')
  expect(!!redraft && !!redraft.main && redraft.changes.some(c => c.kind === 'code' && c.value.edits[0].before === mainLine), 'D114: the redraft isn’t on main’s line: ' + JSON.stringify(redraft?.changes))
  expect(!!first, 'sc-publish-redrafted: the applied change is no longer applied')
  expect(!!redraft && page.url().includes(redraft.id), 'sc-publish-redrafted: the redraft isn’t open on the right (' + page.url().replace(/^.*#/, '#') + ')')
  expect(await page.locator('main').getByText('var(--accent)').count() > 0, 'sc-publish-redrafted: the change page doesn’t show main’s line')
  const status = await page.locator('main .d-status').first().evaluate(e => e.parentElement.innerText.replace(/\s+/g, ' ').trim()).catch(() => '')
  expect(status === 'Pending · 1 line of code · by Declar, just now', 'Status line rule: the redraft reads “' + status + '”')
  await shot('publish-redrafted')
  await page.locator('main').getByRole('button', { name: 'Apply change' }).first().click()
  // Applied when the file says so, not after a fixed wait: on a busy machine Apply takes longer than 2s
  const readLine51 = () => readFileSync(join(conflict.app, 'src/styles.css'), 'utf8').split('\n')[50]
  for (let i = 0; i < 60 && readLine51() !== 'button:focus-visible { outline: 3px solid var(--ring); }'; i++) await page.waitForTimeout(250)
  await page.waitForTimeout(500)
  const line51 = readLine51()
  expect(line51 === 'button:focus-visible { outline: 3px solid var(--ring); }', 'D114 Apply: line 51 reads ' + JSON.stringify(line51))
  expect(git(conflict.app, 'rev-parse', 'HEAD') === git(conflict.other, 'rev-parse', 'HEAD'), 'D114 Apply: the copy didn’t move to main')
  await page.goto(url + '/#/p/' + conflict.id + '/changes'); await page.waitForTimeout(800)
  await page.getByRole('button', { name: 'Publish', exact: true }).first().click()
  await dialog.getByText('Draft pull request into main · up to date').waitFor({ timeout: 20000 }).catch(() => failures.push('D114: Publish after the redraft isn’t up to date'))
  // Published, the redraft's card in the conversation still says what it did here (sc-after-pr)
  await dialog.getByRole('button', { name: 'Create draft PR' }).click()
  await page.getByText(/^Opened draft pull request #\d+ with /).first().waitFor({ timeout: 20000 }).catch(() => failures.push('sc-after-pr: the redraft didn’t publish'))
  await page.waitForTimeout(500)
  const card = (await page.locator('.d-change .cf .d-status').allInnerTexts()).join('|')
  expect(card === 'Applied · version 3', 'sc-after-pr: the change’s card reads “' + card + '” once published, not Applied · version 3')
  // ---------- closed without merging (sc-publish-closed)
  const publishNow = async () => { await page.getByRole('button', { name: 'Publish', exact: true }).first().click(); await dialog.getByRole('button', { name: 'Create draft PR' }).click() }
  await open(closed)
  await publishNow()
  await page.getByText(/^Opened draft pull request #3 with 2 files/).first().waitFor({ timeout: 20000 })
  const ghState = JSON.parse(readFileSync(join(gh, 'state.json'), 'utf8'))
  ghState.prs.find(pr => pr.number === 3).state = 'CLOSED'; writeFileSync(join(gh, 'state.json'), JSON.stringify(ghState))
  await page.reload()
  await page.getByText('PR #3 was closed without merging. Your change is still applied here, so you can publish it again.').first().waitFor({ timeout: 20000 }).catch(() => failures.push('sc-publish-closed: Declar doesn’t say the pull request was closed'))
  await page.waitForTimeout(500)
  const closedNext = await page.locator('.d-next').last().getByRole('button').allInnerTexts()
  expect(closedNext.join('|') === 'Publish|Open PR #3', 'sc-publish-closed: its buttons are ' + JSON.stringify(closedNext))
  // Changes reads the pull request's state on its own fetch, which can land after the conversation's notice on a busy machine
  await page.locator('.d-ph p', { hasText: 'closed, not merged' }).first().waitFor({ timeout: 10000 }).catch(() => {})
  expect(await headLine() === 'Version 2 · PR #3 closed, not merged', 'sc-publish-closed: Changes reads “' + await headLine() + '”')
  const closedRow = await page.locator('.chl .cst2').first().innerText().catch(() => '')
  expect(closedRow === 'Closed · PR #3', 'sc-publish-closed: the row reads “' + closedRow + '”')
  expect(await page.getByRole('button', { name: 'Publish', exact: true }).first().isEnabled(), 'sc-publish-closed: Publish is off')
  await shot('publish-closed')
  await page.locator('.d-next').last().getByRole('button', { name: 'Publish' }).click()
  await dialog.getByRole('button', { name: 'Create draft PR' }).waitFor({ timeout: 20000 }).catch(() => failures.push('sc-publish-closed: Publish from the conversation doesn’t offer Create draft PR'))
  await page.keyboard.press('Escape'); await page.waitForTimeout(300)
  // ---------- commits here that aren't on GitHub yet (sc-publish-local-commits, -done)
  await open(local)
  await page.getByRole('button', { name: 'Publish', exact: true }).first().click()
  await dialog.getByText('main here has 2 commits that aren’t on GitHub yet. The pull request takes them along with the change.').waitFor({ timeout: 20000 }).catch(() => failures.push('sc-publish-local-commits: no note about the 2 commits'))
  expect(await dialog.getByText('2 commits not on GitHub').count() === 1, 'sc-publish-local-commits: no “2 commits not on GitHub”')
  await shot('publish-local-commits')
  await dialog.getByRole('button', { name: 'Create draft PR' }).click()
  await page.getByText(/^Opened draft pull request #4 with your 2 commits and 2 files: \.declar\/system\.json and src\/styles\.css, line 51\./).first().waitFor({ timeout: 20000 }).catch(() => failures.push('sc-publish-local-commits-done: Declar doesn’t say it took the 2 commits'))
  const prBranch = JSON.parse(readFileSync(join(gh, 'state.json'), 'utf8')).prs.find(pr => pr.number === 4)?.headRefName
  if (prBranch) { git(local.other, 'fetch', '-q', 'origin', prBranch); const files = git(local.other, 'ls-tree', '-r', '--name-only', 'FETCH_HEAD'); expect(files.includes('notes.md') && files.includes('todo.md'), 'sc-publish-local-commits-done: the branch lacks the local commits') }
  // ---------- a line for the open pull request's description (sc-publish-update, -updated)
  await page.getByLabel('Message Declar').fill('Say in the pull request: Font sizes: left for later, no tokens yet.')
  await page.getByRole('button', { name: 'Send' }).click()
  await page.getByText('Done. Publish adds that to pull request #4’s description; the code doesn’t change.').first().waitFor({ timeout: 30000 }).catch(() => failures.push('sc-publish-update: Declar doesn’t say the line goes in #4’s description'))
  await page.getByRole('button', { name: 'Publish', exact: true }).first().click()
  await dialog.getByText('This updates the open pull request. Its description gains one line; the code doesn’t change.').waitFor({ timeout: 20000 }).catch(() => failures.push('sc-publish-update: Publish doesn’t offer the description line'))
  await dialog.getByRole('button', { name: 'Update #4' }).click()
  await page.getByText('Updated pull request #4’s description: Font sizes: left for later, no tokens yet. The code doesn’t change.').first().waitFor({ timeout: 20000 }).catch(() => failures.push('sc-publish-updated: no “Updated pull request #4’s description” line'))
  const body = JSON.parse(readFileSync(join(gh, 'state.json'), 'utf8')).prs.find(pr => pr.number === 4)?.body ?? ''
  expect(body.includes('- Font sizes: left for later, no tokens yet'), 'sc-publish-updated: #4’s description lacks the line')
  await shot('publish-updated')
  // ---------- offline, then half done (sc-publish-offline, -half)
  await open(flaky)
  await page.getByRole('button', { name: 'Publish', exact: true }).first().click()
  await dialog.getByRole('button', { name: 'Create draft PR' }).waitFor({ timeout: 20000 })
  const good = git(flaky.app, 'config', '--get-regexp', '^url\\..*insteadof$').split(' ')[0]
  git(flaky.app, 'config', '--unset', good); git(flaky.app, 'config', 'url.http://127.0.0.1:9/flaky.git.insteadOf', 'https://github.com/tester/flaky.git')
  await dialog.getByRole('button', { name: 'Create draft PR' }).click()
  await dialog.getByText('Couldn’t reach GitHub. Your change is saved here.').waitFor({ timeout: 30000 }).catch(() => failures.push('sc-publish-offline: no “Couldn’t reach GitHub” banner'))
  await bannerGap('sc-publish-offline'); await shot('publish-offline')
  git(flaky.app, 'config', '--unset', 'url.http://127.0.0.1:9/flaky.git.insteadof'); git(flaky.app, 'config', good, 'https://github.com/tester/flaky.git')
  const half = JSON.parse(readFileSync(join(gh, 'state.json'), 'utf8')); half.failCreate = true; writeFileSync(join(gh, 'state.json'), JSON.stringify(half))
  await dialog.getByRole('button', { name: 'Try again' }).click()
  await dialog.getByText('The branch is on GitHub, but the pull request wasn’t created.').waitFor({ timeout: 30000 }).catch(() => failures.push('sc-publish-half: no half-done banner'))
  await bannerGap('sc-publish-half'); await shot('publish-half')
  const whole = JSON.parse(readFileSync(join(gh, 'state.json'), 'utf8')); delete whole.failCreate; writeFileSync(join(gh, 'state.json'), JSON.stringify(whole))
  await dialog.getByRole('button', { name: 'Create the pull request' }).click()
  await page.getByText(/^Opened draft pull request #5 with 2 files/).first().waitFor({ timeout: 20000 }).catch(() => failures.push('sc-publish-half: Create the pull request didn’t open it'))
} catch (error) { failures.push('Stopped: ' + (error.message ?? error).split('\n').slice(0, 3).join(' ') + ' at ' + page.url().replace(/^.*#/, '#') + ' ' + (error.stack ?? '').split('\n').find(l => l.includes('e2e-publish'))); await shot('stopped') } finally {
  await browser.close()
  server.kill()
}
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Publish: merged and up to date, and a conflict redrafted on main (sc-publish-merged, -up-to-date, -conflict, -redraft-running, -redrafted, -closed, -local-commits, -local-commits-done, -update, -updated, -offline, -half; sc-after-pr)')
