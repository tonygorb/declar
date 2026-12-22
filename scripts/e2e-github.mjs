// Publish setup in one click (D115), in the real browser on stand-ins only: a scratch HOME and data folder, the scripted gh, a
// local release server standing in for GitHub's gh release, and DECLAR_OPEN_LOG instead of a browser. Nothing reaches GitHub,
// nothing is installed outside the scratch data folder, and no real gh or sign-in runs.
// - Signed out: Connect GitHub runs gh's sign-in; the dialog shows "Code WDJB-MJHT is copied…" with Open GitHub again, and goes on
//   by itself to Publish as usual; Create draft PR opens #1 (sc-publish-blocked, -blocked-signin, -connected, -connected-done).
// - No gh: Install gh shows Installing gh, puts GitHub's release in Declar's folder, then the same sign-in (sc-publish-no-gh,
//   -gh-installing).
// - No GitHub remote: the new-repo dialog for the app's repo; Create repo and publish pushes main and opens the pull request
//   (sc-publish-no-remote, -no-remote-done).
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-github-')))
const home = join(temp, 'home'), gh = join(temp, 'gh'), data = join(temp, 'data'), bin = join(temp, 'bin'), opened = join(temp, 'opened.txt')
for (const dir of [join(home, 'Projects'), gh, data, bin]) mkdirSync(dir, { recursive: true })
writeFileSync(join(gh, 'state.json'), JSON.stringify({ next: 1, prs: [] }))
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
// The stand-in agents on PATH, and a gh this test can take away (no gh on this computer)
for (const name of readdirSync(join(root, 'tests/fixtures/bin'))) if (name !== 'gh') symlinkSync(join(root, 'tests/fixtures/bin', name), join(bin, name))
const standIn = '#!/bin/sh\nexec "' + process.execPath + '" "' + join(root, 'tests/fixtures/fake-gh.mjs') + '" "$@"\n'
writeFileSync(join(bin, 'gh'), standIn); chmodSync(join(bin, 'gh'), 0o755)
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const css = Array.from({ length: 60 }, (_, i) => i === 50 ? 'button:focus-visible { outline: 2px solid var(--blue); }' : '.rule-' + (i + 1) + ' { margin: 0; }').join('\n') + '\n'
const focus = { title: 'Focus ring in dark', rationale: 'Keyboard users follow the ring; in Dark it reads below 3.', changes: [
  { kind: 'token', id: 'ring', value: { type: 'color', value: '{black.a8}', description: 'The ring around objects and focus.', modes: { Dark: '{white.a12}' } } },
  { kind: 'code', id: 'src/styles.css', value: { edits: [{ line: 51, before: 'button:focus-visible { outline: 2px solid var(--blue); }', after: 'button:focus-visible { outline: 2px solid var(--ring); }' }] } }] }

// An app with one applied change; with a stand-in GitHub remote unless remote is false
function project(name, remote = true) {
  const app = join(home, 'Projects', name)
  mkdirSync(join(app, '.declar'), { recursive: true }); mkdirSync(join(app, 'src'))
  git(app, 'init', '-q', '-b', 'main'); git(app, 'config', 'user.name', 'Test user'); git(app, 'config', 'user.email', 'test@example.invalid')
  writeFileSync(join(app, '.declar/system.json'), readFileSync(join(root, 'library/starter.json')))
  writeFileSync(join(app, 'src/styles.css'), css)
  git(app, 'add', '.'); git(app, 'commit', '-q', '-m', 'Initial')
  if (remote) {
    const bare = join(temp, 'remotes', name + '.git'), origin = 'https://github.com/tester/' + name + '.git'
    mkdirSync(bare, { recursive: true }); git(bare, 'init', '-q', '--bare', '-b', 'main')
    git(app, 'remote', 'add', 'origin', origin); git(app, 'config', 'url.' + bare + '.insteadOf', origin); git(app, 'push', '-q', 'origin', 'main')
  }
  const id = execFileSync(process.execPath, ['--input-type=module', '-e', "const s = await import(process.argv[1]); const r = s.getRepo(process.argv[2]); const d = s.draftProposal(r, JSON.parse(process.argv[3]), 'Declar'); s.decideProposal(r, d.id, 'apply'); console.log(r.id)",
    join(root, 'server/store.ts'), app, JSON.stringify(focus)], { env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data }, encoding: 'utf8' }).trim()
  return { id, app }
}
const signin = project('signin'), nogh = project('nogh'), noremote = project('noremote', false)

// GitHub's gh release, stood in: an archive named as GitHub names them, holding the scripted gh, and its checksums file
const os = { darwin: 'macOS', linux: 'linux' }[process.platform], cpu = { arm64: 'arm64', x64: 'amd64' }[process.arch]
const top = 'gh_9.9.9_' + os + '_' + cpu, archive = top + (os === 'linux' ? '.tar.gz' : '.zip'), build = join(temp, 'release')
mkdirSync(join(build, top, 'bin'), { recursive: true })
writeFileSync(join(build, top, 'bin', 'gh'), standIn); chmodSync(join(build, top, 'bin', 'gh'), 0o755)
if (archive.endsWith('.zip')) execFileSync('zip', ['-qr', archive, top], { cwd: build }); else execFileSync('tar', ['-czf', archive, top], { cwd: build })
const bytes = readFileSync(join(build, archive))
const release = createServer((req, res) => {
  const base = 'http://127.0.0.1:' + release.address().port
  if (req.url === '/release.json') return res.end(JSON.stringify({ tag_name: 'v9.9.9', assets: [{ name: archive, browser_download_url: base + '/' + archive }, { name: 'gh_9.9.9_checksums.txt', browser_download_url: base + '/sums' }] }))
  // As slow as a real download, so Installing gh is seen
  if (req.url === '/' + archive) return setTimeout(() => res.end(bytes), 1500)
  if (req.url === '/sums') return res.end(createHash('sha256').update(bytes).digest('hex') + '  ' + archive + '\n')
  res.statusCode = 404; res.end()
})
await new Promise(done => release.listen(0, '127.0.0.1', done))

const port = await freePort()
// PATH without any folder that holds a gh, so only the stand-in (or the one Install gh puts in Declar's folder) ever runs
const path = assertStandIns([bin, ...process.env.PATH.split(':').filter(dir => dir && !existsSync(join(dir, 'gh')))].join(':'), [bin])
const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, FAKE_GH_DIR: gh, PATH: path, DECLAR_OPEN_LOG: opened,
  DECLAR_GH_RELEASES: 'http://127.0.0.1:' + release.address().port + '/release.json' }
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: signin.app, env, stdio: process.env.E2E_LOG ? 'inherit' : 'ignore' })
const url = 'http://127.0.0.1:' + port
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }

const failures = []
const expect = (ok, message) => { if (!ok) failures.push(message) }
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const shot = async name => { if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, 'app-' + name + '.png') }) }
const dialog = page.locator('[role="dialog"]')
const open = async project => { await page.goto(url); await page.evaluate(path => fetch('/api/workspace/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) }), project.app); await page.goto(url + '/#/p/' + project.id + '/changes'); await page.reload(); await page.waitForTimeout(800) }
const lines = () => existsSync(opened) ? readFileSync(opened, 'utf8').split('\n').filter(Boolean) : []
const row = () => dialog.locator('.repo').first().innerText().then(text => text.replace(/\s+/g, ' ').trim()).catch(() => '')
const signInThenPublish = async (frame, number) => {
  await dialog.getByText('Finish signing in on GitHub').waitFor({ timeout: 20000 }).catch(() => failures.push(frame + ': no “Finish signing in on GitHub”'))
  expect(await row() === 'Finish signing in on GitHub Code WDJB-MJHT is copied. Paste it on the page that opened; this goes on by itself.', 'sc-publish-blocked-signin: the row reads “' + await row() + '”')
  expect(await dialog.locator('.repo .d-dots').count() === 1, 'sc-publish-blocked-signin: no waiting dots')
  expect(lines().at(-1) === 'https://github.com/login/device', 'sc-publish-blocked-signin: Declar didn’t open GitHub’s sign-in page')
  await shot(frame === 'no-gh' ? 'publish-no-gh-signin' : 'publish-blocked-signin')
  const before = lines().length
  await dialog.getByRole('button', { name: 'Open GitHub again' }).click(); await page.waitForTimeout(300)
  expect(lines().length === before + 1, 'sc-publish-blocked-signin: Open GitHub again didn’t open the page')
  // The person pastes the code on GitHub: gh finishes, and Publish goes on by itself
  writeFileSync(join(gh, 'approve'), '')
  await dialog.getByText('Draft pull request into main · up to date').waitFor({ timeout: 20000 }).catch(() => failures.push('sc-publish-connected: Publish didn’t go on by itself after the sign-in (' + frame + ')'))
  await shot('publish-connected')
  await dialog.getByRole('button', { name: 'Create draft PR' }).click()
  await page.getByText(new RegExp('^Opened draft pull request #' + number + ' with 2 files')).first().waitFor({ timeout: 20000 }).catch(() => failures.push('sc-publish-connected-done: no pull request #' + number + ' (' + frame + ')'))
}
try {
  // ---------- signed out (sc-publish-blocked, -blocked-signin, -connected, -connected-done)
  writeFileSync(join(gh, 'signed-out'), '')
  await open(signin)
  await page.getByRole('button', { name: 'Publish', exact: true }).first().click()
  await dialog.getByText('GitHub isn’t connected').waitFor({ timeout: 20000 })
  expect(await row() === 'GitHub isn’t connected Declar opens pull requests with your own sign-in. Your change stays saved here.', 'sc-publish-blocked: the row reads “' + await row() + '”')
  await dialog.getByRole('button', { name: 'Connect GitHub' }).click()
  await signInThenPublish('signed-out', 1)
  expect(!existsSync(join(data, 'bin', 'gh')), 'Connect GitHub installed gh though gh was there')

  // ---------- no gh (sc-publish-no-gh, -gh-installing)
  rmSync(join(bin, 'gh')); writeFileSync(join(gh, 'signed-out'), '')
  await open(nogh)
  await page.getByRole('button', { name: 'Publish', exact: true }).first().click()
  await dialog.getByText('GitHub isn’t connected').waitFor({ timeout: 20000 })
  expect(await row() === 'GitHub isn’t connected Declar opens pull requests with GitHub’s own tool, gh, which isn’t on this computer. Your change stays saved here.', 'sc-publish-no-gh: the row reads “' + await row() + '”')
  await shot('publish-no-gh')
  await dialog.getByRole('button', { name: 'Install gh' }).click()
  await dialog.getByText('Installing gh').waitFor({ timeout: 10000 }).catch(() => failures.push('sc-publish-gh-installing: no “Installing gh”'))
  expect(await row() === 'Installing gh GitHub’s own release, kept in Declar’s folder. Then you sign in once.', 'sc-publish-gh-installing: the row reads “' + await row() + '”')
  expect(await dialog.locator('.acts button').allInnerTexts().then(t => t.join('|')) === 'Cancel', 'sc-publish-gh-installing: buttons other than Cancel')
  await shot('publish-gh-installing')
  await signInThenPublish('no-gh', 2)
  expect(existsSync(join(data, 'bin', 'gh')) && readFileSync(join(data, 'bin', 'gh'), 'utf8') === standIn, 'sc-publish-gh-installing: gh isn’t in Declar’s folder')

  // ---------- Settings with no gh (sc-settings-no-gh, -gh-installing): Install gh, as Publish does, then the sign-in, then Connected
  rmSync(join(data, 'bin', 'gh')); writeFileSync(join(gh, 'signed-out'), '')
  await page.goto(url + '/#/settings/profile'); await page.reload()
  const ghRow = () => page.locator('.sl .r').filter({ has: page.locator('.mk') }).first().innerText().then(text => text.replace(/\s+/g, ' ').trim()).catch(() => '')
  await page.getByRole('button', { name: 'Install gh' }).waitFor({ timeout: 15000 }).catch(() => failures.push('sc-settings-no-gh: no Install gh'))
  expect(await ghRow() === 'GitHub Publish needs GitHub’s own tool, gh, which isn’t on this computer Not installed Install gh', 'sc-settings-no-gh: the row reads “' + await ghRow() + '”')
  await shot('settings-no-gh')
  await page.getByRole('button', { name: 'Install gh' }).click()
  await page.getByText('Installing gh…').waitFor({ timeout: 10000 }).catch(() => failures.push('sc-settings-gh-installing: no “Installing gh…”'))
  expect(await ghRow() === 'GitHub GitHub’s own release, kept in Declar’s folder. Then you sign in once. Installing gh…', 'sc-settings-gh-installing: the row reads “' + await ghRow() + '”')
  await shot('settings-gh-installing')
  await page.getByText('Finish signing in on GitHub').waitFor({ timeout: 20000 }).catch(() => failures.push('sc-settings-gh-installing: no sign-in after the install'))
  writeFileSync(join(gh, 'approve'), '')
  await page.getByText('Connected', { exact: true }).waitFor({ timeout: 20000 }).catch(() => failures.push('sc-settings-gh-installing: not Connected after the sign-in'))
  expect(/^Signed in as \S+ Publish opens pull requests from this account Connected Disconnect$/.test(await ghRow()), 'sc-settings-gh-installing: after the sign-in the row reads “' + await ghRow() + '”')
  expect(existsSync(join(data, 'bin', 'gh')), 'sc-settings-gh-installing: gh isn’t in Declar’s folder')

  // ---------- no GitHub remote (sc-publish-no-remote, -no-remote-done)
  await open(noremote)
  await page.getByRole('button', { name: 'Publish', exact: true }).first().click()
  await dialog.getByText('noremote has no GitHub remote yet. Declar creates the repo with your GitHub sign-in, pushes main, then opens the pull request.').waitFor({ timeout: 20000 }).catch(() => failures.push('sc-publish-no-remote: no new-repo dialog for the app'))
  await page.waitForTimeout(500)
  expect(/^tester\/noremote From \S*\/Projects\/noremote Change$/.test(await row()), 'sc-publish-no-remote: the repo row reads “' + await row() + '”')
  expect(await dialog.getByText('Later changes open pull requests, as usual.').count() === 0, 'sc-publish-no-remote: “Later changes…” is a blank system’s line')
  await shot('publish-no-remote')
  await dialog.getByRole('button', { name: 'Create repo and publish' }).click()
  await page.getByText(/^Created tester\/noremote on GitHub, private, and pushed main\. Opened draft pull request #3 with 2 files: \.declar\/system\.json and src\/styles\.css, line 51\. Nothing changes on main until you merge it\.$/).first().waitFor({ timeout: 30000 }).catch(() => failures.push('sc-publish-no-remote-done: Declar doesn’t say it created the repo and opened #3'))
  const state = JSON.parse(readFileSync(join(gh, 'state.json'), 'utf8'))
  expect(state.created?.some(item => item.slug === 'tester/noremote' && item.private), 'sc-publish-no-remote-done: the repo wasn’t created private')
  await shot('publish-no-remote-done')
} catch (error) { failures.push('Stopped: ' + (error.message ?? error).split('\n').slice(0, 3).join(' ')); await shot('stopped').catch(() => undefined) }
finally { await browser.close(); server.kill(); release.close(); if (!process.env.E2E_KEEP) rmSync(temp, { recursive: true, force: true }) }
if (failures.length) { for (const failure of failures) console.error('✗ ' + failure); process.exit(1) }
console.log('Publish setup: Connect GitHub, Install gh and a new repo for the app (sc-publish-blocked, -blocked-signin, -connected, -connected-done, -no-gh, -gh-installing, -no-remote, -no-remote-done); Settings Install gh (sc-settings-no-gh, -gh-installing)')
