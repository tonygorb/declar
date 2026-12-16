// Publish journeys (design 4.5, build questions 16 Dec 14:15): each on a scratch repo whose GitHub is a local bare repo and the
// scripted gh (tests/fixtures/bin/gh). Never reaches GitHub. Runs the built app (npm run build:local first). Needs Google
// Chrome.  node scripts/e2e-publish.mjs
//   merged: PR #1 merges on GitHub; Changes reads "Version 2 · merged as PR #1" with main's banner; Update from main says
//   "Pulled 2 commits from main, PR #1 among them. This copy now matches main." and Changes adds "up to date with main"
//   (sc-publish-merged, sc-publish-up-to-date).
//   conflict: main changed line 51 too; Publish says so with Ask Declar to redraft, which closes it and sends "Redraft “Focus ring
//   in dark” on the latest main."; Declar reads main's line (D114) and drafts a new pending change on it, open on the right,
//   the applied one still Applied; Apply moves the copy to main and Publish is up to date (sc-publish-conflict, -redraft-running, -redrafted).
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
  writeFileSync(join(seed, '.declar/system.json'), readFileSync(join(root, '.declar/system.json')))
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
const merged = project('merged'), conflict = project('conflict')
// main changes the line the applied change edits, on GitHub
const mainLine = 'button:focus-visible { outline: 3px solid var(--accent); }'
writeFileSync(join(conflict.other, 'src/styles.css'), css.replace('button:focus-visible { outline: 2px solid var(--blue); }', mainLine))
git(conflict.other, 'commit', '-q', '-am', 'Thicker focus ring'); git(conflict.other, 'push', '-q', 'origin', 'main')

const port = 4390 + Math.floor(Math.random() * 50)
const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, FAKE_GH_DIR: gh, PATH: join(root, 'tests/fixtures/bin') + ':' + process.env.PATH }
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: merged.app, env, stdio: process.env.E2E_LOG ? 'inherit' : 'ignore' })
const url = 'http://127.0.0.1:' + port
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }

const failures = []
const expect = (ok, message) => { if (!ok) failures.push(message) }
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const headLine = () => page.locator('.d-ph p').first().innerText().catch(() => '')
const shot = async name => { if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, 'app-' + name + '.png') }) }
try {
  // ---------- merged, up to date (sc-publish-merged, sc-publish-up-to-date)
  await page.goto(url + '/#/p/' + merged.id + '/changes')
  await page.getByRole('button', { name: 'Publish', exact: true }).first().click()
  await page.getByRole('button', { name: 'Create draft PR' }).click()
  await page.getByText(/^Opened draft pull request #1 with 2 files/).first().waitFor({ timeout: 20000 })
  expect(/^Version 2 · published as PR #1$/.test(await headLine()), 'sc-publish-focus-done: Changes reads “' + await headLine() + '”')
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
  const dialog = page.locator('[role="dialog"]')
  await dialog.getByText('main changed src/styles.css on the same lines. Nothing was merged.').waitFor({ timeout: 20000 })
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
  await page.waitForTimeout(2000)
  const line51 = readFileSync(join(conflict.app, 'src/styles.css'), 'utf8').split('\n')[50]
  expect(line51 === 'button:focus-visible { outline: 3px solid var(--ring); }', 'D114 Apply: line 51 reads ' + JSON.stringify(line51))
  expect(git(conflict.app, 'rev-parse', 'HEAD') === git(conflict.other, 'rev-parse', 'HEAD'), 'D114 Apply: the copy didn’t move to main')
  await page.goto(url + '/#/p/' + conflict.id + '/changes'); await page.waitForTimeout(800)
  await page.getByRole('button', { name: 'Publish', exact: true }).first().click()
  await dialog.getByText('Draft pull request into main · up to date').waitFor({ timeout: 20000 }).catch(() => failures.push('D114: Publish after the redraft isn’t up to date'))
  await page.keyboard.press('Escape')
} catch (error) { failures.push('Stopped: ' + (error.message ?? error).split('\n')[0]); await shot('stopped') } finally {
  await browser.close()
  server.kill()
}
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Publish: merged and up to date, and a conflict redrafted on main (sc-publish-merged, -up-to-date, -conflict, -redraft-running, -redrafted)')
