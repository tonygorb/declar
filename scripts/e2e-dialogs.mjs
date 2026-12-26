// Every dialog fits the window (the dialog height rule, design components.css, 13 Dec): its head and its buttons stay in view and
// only its body scrolls. Runs the built app (npm run build:local first) on a scratch Mac (HOME, data, a scripted gh with 200
// repos across three organizations and 60 repos on disk) and checks Clone from GitHub, New project and Start blank at the
// window sizes Declar covers. Needs Google Chrome.  node scripts/e2e-dialogs.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { conversation as showConversation, sized } from './e2e-size.mjs'
import { makePdf } from '../tests/fixtures/make-pdf.mjs'
import * as words from '../shared/platform.ts'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-dialogs-')))
const home = join(temp, 'home'), gh = join(temp, 'gh'), data = join(temp, 'data')
for (const dir of [join(home, 'Projects'), gh, data]) mkdirSync(dir, { recursive: true })
const repos = []
for (const [owner, n] of [['tester', 80], ['acme', 50], ['beta', 40], ['gamma', 30]]) for (let i = 0; i < n; i++) repos.push({ nameWithOwner: owner + '/repo-' + i, isPrivate: i % 2 === 0 })
writeFileSync(join(gh, 'state.json'), JSON.stringify({ next: 1, prs: [], orgs: ['acme', 'beta', 'gamma'], repos, delayMs: 300 }))
for (let i = 0; i < 60; i++) {
  const path = join(home, 'Projects', 'repo-' + i)
  mkdirSync(path)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:tester/repo-' + i + '.git'], { cwd: path })
}
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
// repo-0 gets the starter system, so a project dialog (Add color token) opens too
const seeded = execFileSync(process.execPath, ['--input-type=module', '-e', "const s = await import(process.argv[1]); const r = s.getRepo(process.argv[2]); s.initSystem(r, { mode: 'starter' }); console.log(r.id)", join(root, 'server/store.ts'), join(home, 'Projects', 'repo-0')], { env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data } }).toString().trim()
// repo-1 has a capture, so Screens' Add screen (a dialog opened inside a page) opens too
const screensRepo = execFileSync(process.execPath, ['--input-type=module', '-e', "const s = await import(process.argv[1]); const r = s.getRepo(process.argv[2]); s.initSystem(r, { mode: 'blank', name: 'Screens' }); s.writeData(r, 'import.json', { thread: 't', started: new Date().toISOString(), status: 'done', steps: [], folder: process.argv[2], url: 'http://localhost:4999/', captures: [{ id: 'p0-light', name: 'Overview', path: '/', mode: 'Light', status: 'done', file: 'p0-light.png' }], questions: [], changes: [], source: { file: 'styles.css', kind: 'css', tokens: 0, colors: 0, modes: [] } }); console.log(r.id)", join(root, 'server/store.ts'), join(home, 'Projects', 'repo-1')], { env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data } }).toString().trim()
// repo-2 holds a pending code change and a pending change an outside agent drafted, for their phone bars
const changesRepo = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', "const s = await import(process.argv[1]); const r = s.getRepo(process.argv[2]); s.initSystem(r, { mode: 'starter' }); const sys = s.readSystem(r).system; const id = Object.keys(sys.tokens)[0]; const code = s.draftProposal(r, { title: 'Card edge', rationale: 'The card edge reads the token.', changes: [{ kind: 'code', id: 'src/styles.css', value: { edits: [{ line: 1, before: 'a', after: 'b' }] } }] }, 'agent'); const agent = s.draftProposal(r, { title: 'Agent draft', rationale: 'Described.', changes: [{ kind: 'token', id, value: { ...sys.tokens[id], description: 'Edited' } }] }, 'Claude Code', undefined, { kind: 'agent', agent: 'Claude Code', calls: [] }); console.log(JSON.stringify({ id: r.id, code: code.id, agent: agent.id }))", join(root, 'server/store.ts'), join(home, 'Projects', 'repo-2')], { env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data } }).toString().trim())
const port = await freePort()
const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, FAKE_GH_DIR: gh, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: join(home, 'Projects', 'repo-0'), env, stdio: 'ignore' })
const url = 'http://127.0.0.1:' + port
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }

const sizes = [[1440, 900], [1280, 720], [1280, 595], [1024, 768], [390, 844], [844, 390]]
const dialogs = {
  'Clone from GitHub': async page => { await page.getByText('Start from GitHub').first().click(); await page.locator('.np-o').nth(40).waitFor({ timeout: 8000 }) },
  // A phone's Home has no New project button (sc-phone-home): Projects' New project card opens it there
  'New project': async page => { const button = page.getByRole('button', { name: /^New project/ }).first()
    if (!await button.isVisible()) { await page.goto(url + '/#/projects'); await page.waitForTimeout(800) }
    await button.click() },
  'Start blank': async page => { await page.getByText('Start blank').first().click() },
  'Add color token': async page => { await page.goto(url + '/#/p/' + seeded + '/color/tokens'); await page.waitForTimeout(800)
    // On phones a page has no toolbar (phone frames), so the dialog has no way in there
    const add = page.locator('button', { has: page.locator('.lt', { hasText: 'Add token' }) }).first()
    if (!await add.isVisible()) return 'skip'
    await add.click() },
  // ⌘⇧P opens Publish where the header's Publish button is (the Shortcuts sheet)
  'Publish (⌘⇧P)': async page => { await page.goto(url + '/#/p/' + seeded + '/overview'); await page.waitForTimeout(800); await page.keyboard.press('ControlOrMeta+Shift+P') },
}
const failures = []
const browser = sized(await chromium.launch({ channel: 'chrome' }))
try {
  for (const [width, height] of sizes) for (const [name, open] of Object.entries(dialogs)) {
    const page = await browser.newPage({ viewport: { width, height } })
    await page.goto(url + '/#/'); await page.waitForTimeout(800)
    try { if (await open(page) === 'skip') { await page.close(); continue } } catch (error) { failures.push(`${width}x${height} ${name}: couldn't open (${error.message.split('\n')[0]})`); await page.close(); continue }
    await page.waitForTimeout(400)
    const box = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]'), acts = dialog?.querySelector(':scope > .acts'), body = dialog?.querySelector(':scope > .dbody')
      if (!dialog) return undefined
      const d = dialog.getBoundingClientRect(), a = acts?.getBoundingClientRect()
      // Nothing in the dialog sits over a field, its note or its buttons (recheck-271c2d1, 1: the note covered Group)
      // The buttons stay pinned while a short window scrolls the body under them (sticky, by design), so they don't count
      const parts = [...dialog.querySelectorAll('.fl2, .note, :scope > .acts, .d-err')].filter(el => getComputedStyle(el).position !== 'sticky').map(el => ({ el, r: el.getBoundingClientRect() })).filter(p => p.r.width && p.r.height)
      const over = parts.flatMap((p, i) => parts.slice(i + 1).filter(q => !p.el.contains(q.el) && !q.el.contains(p.el) && p.r.left < q.r.right - 0.5 && q.r.left < p.r.right - 0.5 && p.r.top < q.r.bottom - 0.5 && q.r.top < p.r.bottom - 0.5).map(q => p.el.className + ' over ' + q.el.className))
      return { left: d.left, right: d.right, vw: innerWidth, top: d.top, bottom: d.bottom, acts: a ? a.bottom : undefined, scrolls: body ? body.scrollHeight > body.clientHeight + 1 : false, view: innerHeight, over }
    })
    if (!box) failures.push(`${width}x${height} ${name}: no dialog`)
    else {
      if (box.top < 0 || box.bottom > box.view + 0.5) failures.push(`${width}x${height} ${name}: runs past the window (${Math.round(box.top)}..${Math.round(box.bottom)} of ${box.view})`)
      // Sideways too: on a phone a dialog is a bottom sheet the window's width (phone.css), never wider than the window
      if (box.left < -0.5 || box.right > box.vw + 0.5) failures.push(`${width}x${height} ${name}: runs past the window sideways (${Math.round(box.left)}..${Math.round(box.right)})`)
      if (box.acts === undefined || box.acts > box.view + 0.5) failures.push(`${width}x${height} ${name}: its buttons are out of view`)
      if (box.over.length) failures.push(`${width}x${height} ${name}: overlaps: ${box.over.join('; ')}`)
      if (name === 'Clone from GitHub' && !box.scrolls) failures.push(`${width}x${height} ${name}: the 200 repos don't scroll in the body`)
    }
    await page.close()
  }
  // A toast holds while hovered or focused and runs out the rest after (Radix Toast, Sonner; WCAG 2.2.2): a bare pointerleave
  // ends the hover, and a focusout that leaves the toast ends the focus
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(url + '/#/'); await page.waitForTimeout(800)
  const fire = names => page.evaluate(list => { const el = document.querySelector('.d-toast'); for (const name of list) el?.dispatchEvent(new (name.startsWith('focus') ? FocusEvent : PointerEvent)(name, { bubbles: name.startsWith('focus') })) }, names)
  const showing = () => page.locator('.d-toast').count()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('declar-toast', { detail: { text: 'Hover test', action: { label: 'Open', run: () => {} } } })))
  await page.waitForTimeout(1000); await fire(['pointerenter']); await page.waitForTimeout(5000)
  if (!await showing()) failures.push('Toast: gone while the pointer was on it')
  await fire(['pointerleave']); await page.waitForTimeout(4500)
  if (await showing()) failures.push('Toast: still there 4.5 s after a pointerleave (4 s were left)')
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('declar-toast', { detail: { text: 'Focus test', action: { label: 'Open', run: () => {} } } })))
  await page.waitForTimeout(300); await page.locator('.d-toast button').focus(); await page.waitForTimeout(5500)
  if (!await showing()) failures.push('Toast: gone while focus was in it')
  await page.locator('.d-toast button').blur(); await page.waitForTimeout(5200)
  if (await showing()) failures.push('Toast: still there 5.2 s after focus left it')
  await page.close()
  // Nothing moves between the open sidebar (Home) and the rail (in a project), 11:11: the logo, Search, Home, Projects,
  // Library and the avatar keep their x center and top, to 0.5px. With 12 projects (the most Declar keeps), a 500-high window is shorter than the list:
  // the list scrolls between the top items and Library
  for (let i = 1; i <= 11; i++) { const r = await fetch(url + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json', origin: url }, body: JSON.stringify({ path: join(home, 'Projects', 'repo-' + i) }) }); if (!r.ok) failures.push('Open repo-' + i + ': ' + await r.text()) }
  for (const height of [500, 900, 1200]) {
    const nav = await browser.newPage({ viewport: { width: 1440, height }, fixed: true })
    const spots = async () => nav.evaluate(() => {
      const bar = document.querySelector('nav.d-side, nav.d-rail'), out = {}
      for (const icon of bar.querySelectorAll('svg, .d-av')) {
        if (icon.closest('.d-av') && icon !== icon.closest('.d-av')) continue
        const r = icon.getBoundingClientRect(); if (!r.width || r.left > 60) continue
        const key = icon.classList.contains('d-av') ? 'avatar' : String(icon.getAttribute('class')).split(' ').find(c => c.startsWith('i-') || c === 'logo')
        if (key) out[key] = [r.left + r.width / 2, r.top]
      }
      return out
    })
    await nav.goto(url + '/#/'); if (height === 500) await nav.waitForFunction(() => document.querySelectorAll('.d-side .pj').length >= 12, null, { timeout: 8000 }).catch(() => {}); await nav.waitForTimeout(800); const open = await spots()
    if (height === 500 && await nav.locator('.d-side .pj').count() < 12) failures.push('Rail and sidebar: fewer than 12 projects in the sidebar')
    if (height === 500 && (await nav.locator('.d-side .pj').evaluateAll(rows => rows.map(row => row.getBoundingClientRect().height))).some(h => Math.abs(h - 32) > .5)) failures.push('Rail and sidebar: a project row is not 32 high when the list scrolls')
    await nav.goto(url + '/#/p/' + seeded + '/components'); await nav.waitForTimeout(800); const rail = await spots()
    for (const key of ['logo', 'i-magnifying-glass', 'i-house', 'i-squares-four', 'i-books', 'avatar']) {
      const [a, b] = [open[key], rail[key]]
      if (!a || !b) failures.push(`Rail and sidebar at 1440x${height}: ${key} missing in the ${a ? 'rail' : 'sidebar'}`)
      else if (Math.abs(a[0] - b[0]) > .5 || Math.abs(a[1] - b[1]) > .5) failures.push(`Rail and sidebar at 1440x${height}: ${key} moves from ${a.map(n => n.toFixed(1))} to ${b.map(n => n.toFixed(1))}`)
    }
    await nav.close()
  }
  // Where there's no Publish button (Home), ⌘⇧P opens nothing
  const homePage = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await homePage.goto(url + '/#/'); await homePage.waitForTimeout(800); await homePage.keyboard.press('ControlOrMeta+Shift+P'); await homePage.waitForTimeout(400)
  if (await homePage.locator('[role="dialog"]').count()) failures.push('⌘⇧P opened a dialog on Home, where there is no Publish')
  await homePage.close()
} finally {
  // Settings › Usage, as sc-settings-usage-run and sc-settings-usage-runs draw it: a run's steps are 40px rows with no
  // Guides timeline line, and Refresh keeps Settings' 16px button sides
  {
    const usage = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const run = { id: 't:1', project: { id: 'p', title: 'repo-0' }, title: 'Focus ring in dark', kind: 'Fix', provider: 'claude', seconds: 7, at: new Date().toISOString(), asked: 'Focus rings are hard to see in dark mode. Fix it.',
      steps: [{ label: 'Read .declar/system.json', detail: 'version 2' }, { label: 'Measured the ring on 5 dark surfaces', detail: '2.1 to 2.7' }, { label: 'Drafted 1 change', detail: 'pending' }], made: [] }
    await usage.route('**/api/runs', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify([run]) }))
    await usage.route('**/api/usage/claude', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ provider: 'claude', updated: new Date().toISOString(), meters: [{ label: 'Current session', pct: 12, reset: 'Resets 3:00 AM' }] }) }))
    await usage.goto(url + '/#/settings/usage'); await usage.locator('button.ut').first().click({ timeout: 10000 })
    const steps = await usage.locator('.ut.st3').evaluateAll(rows => rows.map(row => [Math.round(row.getBoundingClientRect().height), getComputedStyle(row, '::after').content]))
    if (steps.length !== 3 || steps.some(([h, after]) => h !== 40 || after !== 'none')) failures.push('Usage run: steps are ' + JSON.stringify(steps) + ', not three 40px rows without a line')
    await usage.getByRole('button', { name: 'Runs' }).click(); await usage.getByRole('tab', { name: 'Claude Code' }).click()
    const refresh = await usage.getByRole('button', { name: 'Refresh' }).evaluate(button => getComputedStyle(button).paddingLeft).catch(() => 'missing')
    if (refresh !== '16px') failures.push('Usage › Claude Code: Refresh has ' + refresh + ' sides, not 16px')
    await usage.close()
  }
  // Guides' list, as sc-guides draws it: 58px rows 6px apart, titles in ink (design frames.css has another .gl)
  {
    const guides = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await guides.goto(url + '/#/guides'); await guides.locator('.gr').first().waitFor({ timeout: 10000 })
    const list = await guides.evaluate(() => { const row = document.querySelector('.gr'); return [getComputedStyle(row.parentElement).rowGap, Math.round(row.getBoundingClientRect().height), getComputedStyle(row.querySelector('b')).color] })
    if (list.join() !== '6px,58,rgb(10, 10, 10)') failures.push('Guides: the list is ' + list.join(' · ') + ', not 6px · 58 · rgb(10, 10, 10)')
    await guides.close()
  }
  // A dialog opened inside a page centers on the window, as sc-review-add draws Add a screen: the same room left and right, and above and below
  {
    const screens = await browser.newPage({ viewport: { width: 1440, height: 900 }, fixed: true })
    await screens.goto(url + '/#/p/' + screensRepo + '/screens'); await screens.getByRole('button', { name: 'Add screen' }).click({ timeout: 10000 }); await screens.waitForTimeout(600)
    const at = await screens.locator('.d-dialog').evaluate(box => { const r = box.getBoundingClientRect(); return [r.left, innerWidth - r.right, r.top, innerHeight - r.bottom].map(Math.round) })
    if (at[0] !== 490 || Math.abs(at[0] - at[1]) > 1 || at[2] < 24 || Math.abs(at[2] - at[3]) > 1) failures.push('Add a screen: the dialog has ' + at.join(', ') + ' px left, right, above and below, so it isn’t centered on the window')
    await screens.close()
  }
  // First run in Dark (sc-first-launch): the app moves focus to a new question's first choice, with no ring; a ring shows
  // once the person moves focus with the keyboard
  {
    // Its own server on a fresh data folder, as a new person meets it
    const freshPort = await freePort(), fresh = 'http://127.0.0.1:' + freshPort
    const firstServer = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(freshPort)], { cwd: home, env: { ...env, DECLAR_DATA_DIR: join(temp, 'data-first') }, stdio: 'ignore' })
    for (let i = 0; i < 50; i++) { try { await fetch(fresh + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' }); const first = await ctx.newPage()
    // A first visit never paints the app before Welcome: no shell or Home in any frame on the way (QA 15 Dec)
    await ctx.addInitScript(() => { const seen = () => document.querySelector('.app, .d-side, .shell, .rail, main.page, .phone'); new MutationObserver(() => { if (seen()) window.__flash = true }).observe(document, { childList: true, subtree: true }) })
    // A slow Boot (as in dev) keeps the window open long enough to see a flash
    await ctx.route('**/api/boot', async route => { await new Promise(done => setTimeout(done, 600)); await route.continue() })
    await first.goto(fresh + '/'); await first.getByText('Welcome to Declar').waitFor({ timeout: 10000 })
    if (await first.evaluate(() => window.__flash)) failures.push('First visit: the app painted before Welcome')
    await first.getByText('Get started').click({ timeout: 10000 }); await first.waitForTimeout(800)
    await first.keyboard.type('Tester'); await first.keyboard.press('Enter'); await first.locator('.obin .pk').first().waitFor({ timeout: 15000 }); await first.waitForTimeout(800)
    const ring = () => first.evaluate(() => { const el = document.activeElement; return el?.classList.contains('pk') ? getComputedStyle(el).outlineStyle : 'focus on ' + el?.tagName })
    const moved = await ring()
    if (moved !== 'none') failures.push('First run: the first agent, focused by the app, shows a ring (' + moved + ')')
    await first.keyboard.press('Tab'); await first.keyboard.press('Shift+Tab')
    const tabbed = await ring()
    if (tabbed !== 'solid') failures.push('First run: a choice reached with Tab shows no ring (' + tabbed + ')')
    // A reload on "How do you want to start?" stays on it, with your app answer still there (16 Dec 08:02)
    {
      const reloadPort = await freePort(), reloadUrl = 'http://127.0.0.1:' + reloadPort
      const reloadServer = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(reloadPort)], { cwd: home, env: { ...env, DECLAR_DATA_DIR: join(temp, 'data-reload') }, stdio: 'ignore' })
      for (let i = 0; i < 50; i++) { try { await fetch(reloadUrl + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
      const page = await ctx.newPage()
      await page.goto(reloadUrl + '/'); await page.getByText('Get started').click({ timeout: 10000 }); await page.waitForTimeout(800)
      await page.locator('.ob textarea').fill('Tester'); await page.keyboard.press('Enter')
      await page.locator('.obin .pk:not(:disabled)').first().waitFor({ timeout: 15000 }); await page.waitForTimeout(1500)
      await page.locator('.obin .pk:not(:disabled)').first().click(); await page.waitForTimeout(2500)
      await page.locator('.obin .pk:not(:disabled)', { hasText: 'repo-' }).first().click()
      await page.locator('.obin .pk', { hasText: 'Start blank' }).waitFor({ timeout: 15000 }); await page.waitForTimeout(1500)
      const at = page.url(), answered = await page.locator('.ob .d-you').allInnerTexts()
      await page.reload(); await page.waitForTimeout(3000)
      if (!(await page.locator('.obin .pk', { hasText: 'Start blank' }).count())) failures.push('First run: a reload on "How do you want to start?" goes back to "' + (await page.locator('.ob .obturn').last().innerText()).slice(0, 60).replace(/\n/g, ' ') + '"')
      if (page.url() !== at) failures.push('First run: a reload on "How do you want to start?" moves the address to ' + page.url().replace(/^.*#/, '#'))
      const kept = await page.locator('.ob .d-you').allInnerTexts()
      if (kept.join('|') !== answered.join('|')) failures.push('First run: after a reload the answers read ' + JSON.stringify(kept) + ', not ' + JSON.stringify(answered))
      await page.close(); reloadServer.kill()
    }
    // An agent drafted the app's first system before Declar was ever opened (sc-first-run-app-draft): no "How do you want to
    // start?", Declar says the draft waits and opens the app with Review ready. The draft still applies: nothing made it out of date
    for (const [width, height, reload, name] of [[1440, 900, false, 'repo-9'], [390, 844, false, 'repo-8'], [1440, 900, true, 'repo-7']]) {
      const where = 'First run, a draft waiting (' + width + (reload ? ', reloaded' : '') + '): '
      const waitPort = await freePort(), waitUrl = 'http://127.0.0.1:' + waitPort, app = join(home, 'Projects', name), waitEnv = { ...env, DECLAR_DATA_DIR: join(temp, 'data-waiting-' + width + reload) }
      execFileSync(process.execPath, ['--input-type=module', '-e', "const s = await import(process.argv[1]); const r = s.getRepo(process.argv[2]); s.draftProposal(r, { title: 'First colors', rationale: 'You asked for a landing page.', changes: [{ kind: 'token', id: 'color.brand', value: { type: 'color', value: { colorSpace: 'srgb', components: [0.9, 0.4, 0.2] } } }] }, 'Claude Code', undefined, { kind: 'agent', agent: 'Claude Code', calls: [] })", join(root, 'server/store.ts'), app], { env: waitEnv })
      const waitServer = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(waitPort)], { cwd: app, env: waitEnv, stdio: 'ignore' })
      for (let i = 0; i < 50; i++) { try { await fetch(waitUrl + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
      const context = await browser.newContext({ viewport: { width, height } }), page = await context.newPage(), errors = []
      page.on('pageerror', error => errors.push(error.message))
      try {
        await page.goto(waitUrl + '/'); await page.getByText('Get started').click({ timeout: 10000 }); await page.waitForTimeout(800)
        await page.locator('.ob textarea').fill('Tester'); await page.keyboard.press('Enter')
        await page.locator('.obin .pk:not(:disabled)', { hasText: 'Claude Code' }).click({ timeout: 15000 })
        await page.locator('.obin .pk:not(:disabled)', { hasText: name }).click({ timeout: 15000 })
        await page.locator('.ob', { hasText: 'Claude Code already drafted a first system for ' + name + ', and it’s waiting for your review.' }).waitFor({ timeout: 10000 })
        if (reload) await page.reload()
        await page.locator('.ob .d-steps', { hasText: 'Saved your settings' }).waitFor({ timeout: 15000 })
        const said = await page.locator('.ob').innerText()
        if (/How do you want to start/i.test(said) || await page.locator('.obin .pk', { hasText: 'Start blank' }).count()) failures.push(where + 'it still asks how to start')
        await page.waitForURL(/#\/p\/.*overview/, { timeout: 15000 }); await page.waitForTimeout(1500)
        await page.locator('button:visible', { hasText: /^Review/ }).first().click({ timeout: 8000 })
        await page.locator('button:visible', { hasText: 'Apply change' }).first().click({ timeout: 8000 })
        await page.getByText(/^Applied/).first().waitFor({ timeout: 8000 })
      } catch (error) { failures.push(where + error.message.split('\n')[0]) }
      if (errors.length) failures.push(where + 'page errors: ' + errors.join(' | '))
      await context.close(); waitServer.kill()
    }
    // The service stops mid first run: no uncaught error, and what's said is a sentence, never "Failed to fetch" (stress scope, 15 Dec 23:23)
    {
      const stopPort = await freePort(), stopUrl = 'http://127.0.0.1:' + stopPort
      const stopServer = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(stopPort)], { cwd: home, env: { ...env, DECLAR_DATA_DIR: join(temp, 'data-stop') }, stdio: 'ignore' })
      for (let i = 0; i < 50; i++) { try { await fetch(stopUrl + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
      const page = await ctx.newPage(), lost = []; page.on('pageerror', e => lost.push(e.message))
      await page.goto(stopUrl + '/'); await page.getByText('Get started').click({ timeout: 10000 }); await page.waitForTimeout(800)
      await new Promise(done => { stopServer.once('exit', done); stopServer.kill() })
      await page.locator('.ob textarea').fill('Tester'); await page.keyboard.press('Enter'); await page.waitForTimeout(2500)
      if (lost.length) failures.push('First run with the service stopped: an uncaught error, "' + lost[0].slice(0, 80) + '"')
      if (/Failed to fetch|NetworkError|TypeError/.test(await page.locator('body').innerText())) failures.push('First run with the service stopped: a raw network error shows')
      await page.close()
    }
    await ctx.close(); firstServer.kill()
  }
  // A server that shares its port with the next one must be gone before that one starts (else /api/boot answers from the old one)
  const stopped = server => new Promise(done => { if (server.exitCode !== null) return done(); server.once('exit', done); server.kill() })
  // The logo tile (D102): the Welcome's mark and the first run's header mark are the sidebar's graphite tile, in both themes
  for (const colorScheme of ['light', 'dark']) {
    const markPort = port + (colorScheme === 'light' ? 66 : 67), markUrl = 'http://127.0.0.1:' + markPort
    const markServer = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(markPort)], { cwd: home, env: { ...env, DECLAR_DATA_DIR: join(temp, 'data-mark-' + colorScheme) }, stdio: 'ignore' })
    for (let i = 0; i < 50; i++) { try { await fetch(markUrl + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme, fixed: true })
    const paint = selector => page.evaluate(s => { const e = document.querySelector(s); if (!e) return 'missing'; const c = getComputedStyle(e); return c.backgroundColor + ' ' + c.color }, selector)
    await page.goto(url + '/#/'); await page.locator('.d-side .brand .mark, .d-rail .mark').first().waitFor({ timeout: 10000 })
    const side = await paint('.d-side .brand .mark, .d-rail .mark')
    await page.goto(markUrl + '/'); await page.getByText('Welcome to Declar').waitFor({ timeout: 20000 })
    const welcome = await paint('.obmark')
    await page.getByText('Get started').click(); await page.locator('.ob .top .mark').waitFor({ timeout: 10000 })
    const header = await paint('.ob .top .mark')
    if (welcome !== side || header !== side) failures.push('Logo tile in ' + colorScheme + ': sidebar ' + side + ', Welcome ' + welcome + ', first-run header ' + header + ' (D102: one graphite tile)')
    await page.close(); await stopped(markServer)
  }
  // Skip the app (sc-first-run-skipped): Declar keeps going with the ways that need no app; Skip for now, open Home shows the
  // real setup steps (sc-first-run-setup), then Home greets by name once (sc-first-run-home)
  {
    const lookPort = await freePort(), look = 'http://127.0.0.1:' + lookPort
    const lookServer = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(lookPort)], { cwd: home, env: { ...env, DECLAR_DATA_DIR: join(temp, 'data-look') }, stdio: 'ignore' })
    for (let i = 0; i < 50; i++) { try { await fetch(look + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
    const run = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await run.goto(look + '/'); await run.getByText('Get started').click({ timeout: 10000 }); await run.waitForTimeout(600)
    await run.keyboard.type('Tester'); await run.keyboard.press('Enter')
    await run.locator('.obin .pk:not(:disabled)').first().click({ timeout: 10000 })
    await run.getByText('I don’t have an app yet').click({ timeout: 10000 }); await run.waitForTimeout(1200)
    const skippedText = await run.locator('.ob').innerText()
    if (!/your app can come later/.test(skippedText) || !['Start blank', 'Start from the Library', 'Import from Figma', 'Start from references'].every(way => skippedText.includes(way)) || /Import from code/.test(skippedText))
      failures.push('Skip the app: not sc-first-run-skipped (' + JSON.stringify(skippedText.slice(-260)) + ')')
    const openHome = run.getByText('Skip for now, open Home')
    if (!await openHome.count()) failures.push('Skip the app: no Skip for now, open Home')
    else {
      // Timing (build questions 15 Dec 16:20): three ticks no faster than one per 600 ms, the finished list held 1.5 s, then Home
      // Timed in the page itself: when each step row appears, and when the address leaves for Home
      await run.evaluate(() => { const w = window; w.__ticks = []; w.__t0 = performance.now()
        new MutationObserver(() => { const n = document.querySelectorAll('.ob .d-steps li').length; if (n > w.__ticks.length) w.__ticks.push(performance.now()) }).observe(document.body, { subtree: true, childList: true })
        addEventListener('hashchange', () => { if (/#\/$/.test(location.hash) && !w.__home) w.__home = performance.now() }) })
      await openHome.click()
      await run.getByText('Saved your settings').waitFor({ timeout: 8000 }).catch(() => failures.push('Skip the app: no setup steps before Home'))
      await run.waitForURL(/#\/$/, { timeout: 8000 }).catch(() => undefined)
      const pace = await run.evaluate(() => { const w = window; return { ticks: w.__ticks.map(t => Math.round(t - w.__t0)), home: Math.round(w.__home - w.__t0) } })
      const gaps = pace.ticks.map((t, i) => t - (i ? pace.ticks[i - 1] : 0))
      if (pace.ticks.length < 2 || gaps.some(gap => gap < 560) || pace.home - pace.ticks.at(-1) < 1450)
        failures.push('Skip the app: setup ticks at ' + JSON.stringify(pace.ticks) + ' ms and Home at ' + pace.home + ' ms, not one per 600 ms then a 1.5 s hold')
      await run.waitForTimeout(600)
      const h1 = await run.locator('main h1').innerText().catch(() => '')
      if (h1 !== 'Welcome, Tester') failures.push('Skip the app: Home reads ' + JSON.stringify(h1) + ', not Welcome, Tester')
      await run.goto(look + '/#/projects'); await run.waitForTimeout(400); await run.goto(look + '/#/'); await run.waitForTimeout(800)
      const again = await run.locator('main h1').innerText().catch(() => '')
      if (again !== 'Start a design system') failures.push('Home after the first arrival reads ' + JSON.stringify(again))
    }
    await run.close(); lookServer.kill()
  }
  // Every start ends like the skip path (sc-first-run-handoff): your pick, Declar's line naming where it goes, the setup steps
  // one per 600 ms, then one cross-fade straight there; a dialog there arrives after the fade, never during it. The thread
  // scrolls as the whole pane (its bar at the window's edge) and never flips between overflowing and not (QA 15 Dec).
  {
    const hPort = await freePort(), hUrl = 'http://127.0.0.1:' + hPort
    const start = async (dir, size, cwd = home, extra = {}) => {
      const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(hPort)], { cwd, env: { ...env, ...extra, DECLAR_DATA_DIR: join(temp, dir) }, stdio: 'ignore' })
      for (let i = 0; i < 50; i++) { try { await fetch(hUrl + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
      const page = await browser.newPage({ viewport: size })
      await page.addInitScript(() => {
        const w = window; w.__log = []; const t0 = performance.now(); let last = ''
        const frame = () => {
          const th = document.querySelector('.ob .th2')
          const now = [th ? (th.scrollHeight > th.clientHeight ? 'over' : 'fits') : '-', document.querySelector('.ob') ? 'first' : '', document.querySelector('.home, main.page') ? 'app' : '', document.querySelector('[role="dialog"]') ? 'dialog' : '',
            document.querySelectorAll('.ob .d-steps li').length].join(' ')
          if (now !== last) { w.__log.push([Math.round(performance.now() - t0), now, location.hash]); last = now }
          requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      })
      await page.goto(hUrl + '/'); await page.getByText('Get started').click({ timeout: 10000 }); await page.waitForTimeout(600)
      await page.keyboard.type('Tester'); await page.keyboard.press('Enter')
      await page.locator('.obin .pk:not(:disabled)').first().click({ timeout: 10000 }); await page.waitForTimeout(900)
      return { page, server }
    }
    // The log from the click: every step row's time, when the app showed, and when a dialog did
    const read = async page => {
      const log = await page.evaluate(() => window.__log)
      const from = log.findIndex(([, state]) => / [1-9]\d*$/.test(state))
      const after = log.slice(Math.max(0, from - 1))
      const rows = []; for (const [t, state] of after) { const n = +state.split(' ').at(-1); if (n > rows.length) rows.push(t) }
      const app = after.find(([, state]) => !/ first/.test(state))?.[0], dialog = after.find(([, state]) => /dialog/.test(state))?.[0]
      const flips = log.filter(([, state], i) => i && state.split(' ')[0] !== log[i - 1][1].split(' ')[0] && state.split(' ')[0] !== '-' && log[i - 1][1].split(' ')[0] !== '-').length
      return { rows, app, dialog, flips, log }
    }
    // Start blank with no app, at 1440: its own folder made as a step, then its empty Overview
    {
      const { page, server } = await start('data-handoff', { width: 1440, height: 900 })
      await page.getByText('I don’t have an app yet').click({ timeout: 10000 }); await page.waitForTimeout(1200)
      const pane = await page.evaluate(() => { const th = document.querySelector('.ob .th2'); const turn = th?.querySelector('.d-turn'); return { right: Math.round(th?.getBoundingClientRect().right ?? 0), left: Math.round(turn?.getBoundingClientRect().left ?? 0), width: innerWidth } })
      if (pane.right !== pane.width || Math.abs(pane.left - (pane.width - 680) / 2) > 20) failures.push('First run: the thread’s scroller ends at ' + pane.right + ' of ' + pane.width + ' with its column at ' + pane.left + ', not the window’s edge with the column centered')
      await page.locator('.obin .pk', { hasText: 'Start blank' }).click()
      // Start blank with no app (build questions 15 Dec 17:50): no folder question and no dialog; Declar makes ~/Projects/my-system as a
      // real step and lands on its empty Overview
      await page.getByText('Setting up my-system. Your app can connect to it later.').waitFor({ timeout: 5000 }).catch(() => failures.push('Start blank: not "Setting up my-system. Your app can connect to it later." (sc-first-run-handoff)'))
      await page.getByText('Made my-system').waitFor({ timeout: 8000 }).catch(() => failures.push('Start blank: no "Made my-system" step'))
      await page.waitForURL(/#\/p\//, { timeout: 10000 }).catch(() => failures.push('Start blank: never landed on its project'))
      await page.getByText('my-system is empty').first().waitFor({ timeout: 8000 }).catch(() => failures.push('Start blank: not the empty Overview (sc-blank-overview)'))
      await page.waitForTimeout(400)
      const { rows, app, dialog, flips, log } = await read(page)
      const gaps = rows.map((t, i) => i ? t - rows[i - 1] : 600)
      if (rows.length < 2 || gaps.some(gap => gap < 560) || !app || app - rows.at(-1) < 1450) failures.push('Handoff: Start blank’s steps at ' + JSON.stringify(rows) + ' and the app at ' + app + ', not one per 600 ms then 1.5 s')
      if (dialog) failures.push('Start blank: a dialog opened (' + (dialog - app) + ' ms after the app); it lands on the empty Overview')
      if (flips > 1) failures.push('First run: the thread flipped between overflowing and not ' + flips + ' times (' + JSON.stringify(log.slice(0, 12)) + ')')
      await page.close(); await stopped(server)
    }
    // An app picked, then the Library, at 390: straight to the Library, never Home on the way
    {
      const { page, server } = await start('data-handoff2', { width: 390, height: 844 })
      const pane = await page.evaluate(() => { const th = document.querySelector('.ob .th2'); return Math.round(th?.getBoundingClientRect().right ?? 0) })
      if (pane !== 390) failures.push('First run at 390: the thread’s scroller ends at ' + pane + ', not the window’s edge')
      await page.locator('.obin .pk:not(:disabled)').first().click(); await page.waitForTimeout(1200)
      await page.locator('.obin .pk', { hasText: 'Start from the Library' }).click()
      await page.getByText(/^Setting up ([a-z0-9-]+), then I’ll open the Library\. What you duplicate goes into \1\.$/).waitFor({ timeout: 5000 }).catch(() => failures.push('Handoff: the Library doesn’t say where it goes (sc-first-run-handoff)'))
      await page.waitForURL(/#\/library/, { timeout: 10000 }).catch(() => failures.push('Handoff: the Library pick never opened the Library'))
      await page.waitForTimeout(400)
      const { rows, app, log } = await read(page)
      const hashes = [...new Set(log.map(([, , hash]) => hash))]
      if (hashes.some(hash => hash === '#/')) failures.push('Handoff: the Library pick went through Home (' + hashes.join(' ') + ')')
      if (rows.length < 2 || rows.some((t, i) => i && t - rows[i - 1] < 560) || !app || app - rows.at(-1) < 1450) failures.push('Handoff: the Library’s steps at ' + JSON.stringify(rows) + ' and the app at ' + app + ', not one per 600 ms then 1.5 s')
      await page.close(); await stopped(server)
    }
    // Import from code (sc-first-run-done): its steps tick one per 600 ms before the result and Open; Open cross-fades straight
    // into the project's Overview, which arrives with the fade-up (build questions 15 Dec 16:30)
    {
      // An app with shadcn's styles, Declar started in it: the first run's Best fit
      const styled = join(home, 'Projects', 'styled-app')
      mkdirSync(join(styled, 'src', 'app'), { recursive: true })
      execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: styled })
      writeFileSync(join(styled, 'src', 'app', 'globals.css'), readFileSync(join(root, 'tests/fixtures/shadcn/globals.css'), 'utf8'))
      const { page, server } = await start('data-handoff3', { width: 1440, height: 900 }, styled)
      // (answers aren't buttons any more, D108: pick the styled app itself)
      await page.locator('.obin .pk:not(:disabled)', { hasText: 'styled-app' }).first().click(); await page.waitForTimeout(1200)
      const found = !!await page.locator('.obin .pk', { hasText: 'Import from code' }).count()
      if (!found) failures.push('Import from code: no app with styles on the first run')
      else {
        const wayText = await page.locator('.ob .obturn', { hasText: 'has no system file yet' }).last().locator('.d-ans').first().innerText().catch(() => '')
        await page.evaluate(() => { window.__log = [] })
        await page.locator('.obin .pk', { hasText: 'Import from code' }).click()
        const open = page.locator('.obacts .d-btn.primary')
        await open.waitFor({ timeout: 30000 }).catch(() => failures.push('Import from code: no Open after the result'))
        const { rows } = await read(page)
        if (rows.length < 2 || rows.some((t, i) => i && t - rows[i - 1] < 560)) failures.push('Import from code: steps at ' + JSON.stringify(rows) + ' ms, not one per 600 ms')
        // The result as drawn (sc-first-run-done, -little): its steps, cards and lines, every count the project then holds
        const shown = await page.evaluate(() => ({ steps: [...document.querySelectorAll('.ob .d-steps li')].map(li => li.innerText.replace(/\s+/g, ' ').trim()),
          cards: Object.fromEntries([...document.querySelectorAll('.ob .frk')].map(card => [card.querySelector('b').innerText, { sub: card.querySelector('small').innerText, none: card.querySelector('.t').classList.contains('none') }])),
          lines: [...document.querySelectorAll('.ob .frs > div')].map(line => line.innerText.trim()),
          placeholder: document.querySelector('.ob textarea, .ob [contenteditable]')?.getAttribute('placeholder') ?? document.querySelector('.ob .ph')?.textContent }))
        const held = await page.evaluate(async () => {
          const repos = await (await fetch('/api/repos')).json().catch(() => [])
          const id = (Array.isArray(repos) ? repos : repos.repos ?? []).find(r => /styled-app$/.test(r.path))?.id
          const ws = await (await fetch('/api/workspace/' + id)).json()
          const tokens = { ...ws.system.tokens }
          for (const change of ws.proposals.find(p => p.status === 'pending')?.changes ?? []) if (change.kind === 'token' && change.value) tokens[change.id] = change.value
          const colors = Object.values(tokens).filter(t => t.type === 'color'), alias = t => typeof t.value === 'string' && /^\{.+\}$/.test(t.value.trim())
          const modes = ws.proposals.find(p => p.status === 'pending')?.changes.find(c => c.kind === 'modes')?.value ?? ws.system.modes ?? []
          const others = modes.slice(1), inOthers = t => Object.keys(t.modes ?? {}).filter(m => others.includes(m)).length
          return { id, all: Object.keys(tokens).length, aliases: colors.filter(alias).length, plain: colors.filter(t => !alias(t)).length, read: colors.reduce((n, t) => n + 1 + inOthers(t), 0), themed: Object.values(tokens).reduce((n, t) => n + inOthers(t), 0), others }
        })
        const n = (count, one, many = one + 's') => count.toLocaleString('en-US') + ' ' + (count === 1 ? one : many)
        const want = [`Read src/app/globals.css ${n(held.read, 'color')}`, held.others.length ? `Found a ${held.others.join(' and ')} theme ${n(held.themed, 'value')}` : 'Found no Dark theme Light only',
          'Grouped and named them ' + n(held.plain, 'color') + (held.aliases ? ', ' + n(held.aliases, 'alias', 'aliases') : '')]
        // The way step counts the same colors (sc-first-run-way: "src/styles.css holds 39 colors and a Dark theme")
        if (!wayText.includes('styled-app has no system file yet, but src/app/globals.css holds ' + n(held.read, 'color') + ' and a Dark theme.')) failures.push('Import from code: the way step reads "' + wayText + '", the project holds ' + held.read + ' color values')
        if (JSON.stringify(shown.steps) !== JSON.stringify(want)) failures.push('Import from code: the steps read ' + JSON.stringify(shown.steps) + ', the project holds ' + JSON.stringify(want))
        if (!shown.cards.Color?.sub.startsWith(n(held.plain, 'token') + (held.aliases ? ' and ' + n(held.aliases, 'alias', 'aliases') : '') + ' · ')) failures.push('Import from code: the Color card reads "' + shown.cards.Color?.sub + '", the project holds ' + held.plain + ' colors and ' + held.aliases + ' aliases')
        if (shown.cards.Components?.sub !== 'None yet' || !shown.cards.Components.none) failures.push('Import from code: no faded "None yet" Components card (' + JSON.stringify(shown.cards.Components) + ')')
        if (shown.lines[0] !== n(held.all, 'token') + ' from src/app/globals.css') failures.push('Import from code: the first line reads "' + shown.lines[0] + '", the project holds ' + held.all + ' tokens')
        if (!shown.lines.some(line => /^(No findings|\d+ findings? to look at in the project|Declar can draft type and components)$/.test(line))) failures.push('Import from code: no findings line (' + JSON.stringify(shown.lines) + ')')
        if (shown.placeholder !== 'Ask about the result') failures.push('Import from code: the composer reads "' + shown.placeholder + '", not "Ask about the result"')
        await page.evaluate(() => { window.__log = [] })
        await open.click(); await page.waitForURL(/#\/p\//, { timeout: 10000 }).catch(() => failures.push('Import from code: Open didn’t open the project'))
        const arrived = await page.locator('.body.arrive').waitFor({ timeout: 5000 }).then(() => true, () => false)
        await page.waitForTimeout(400)
        const hashes = [...new Set((await page.evaluate(() => window.__log)).map(([, , hash]) => hash))]
        if (hashes.includes('#/')) failures.push('Import from code: Open went through Home (' + hashes.join(' ') + ')')
        if (!arrived) failures.push('Import from code: the Overview doesn’t arrive with the fade-up')
      }
      await page.close(); await stopped(server)
    // A typed model name is any model OpenCode can run, from the catalog OpenCode keeps on this computer (15 Dec 21:05;
    // build questions 13 Dec 12:25, 12:35): Gemini gets the one-row reply; a name the catalog doesn't hold gets "I don't know"
    {
      const xdg = join(temp, 'xdg'); mkdirSync(join(xdg, 'opencode'), { recursive: true })
      const { DatabaseSync } = await import('node:sqlite')
      const db = new DatabaseSync(join(xdg, 'opencode', 'opencode.db'))
      db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL)')
      db.prepare('INSERT OR REPLACE INTO kv VALUES (?, ?, 0, 0)').run('models-dev:v4:catalog', JSON.stringify({ body: JSON.stringify({ google: { id: 'google', name: 'Google', models: { 'gemini-3-pro': { id: 'gemini-3-pro', name: 'Gemini 3 Pro' } } }, moonshotai: { id: 'moonshotai', name: 'Moonshot AI', models: { 'kimi-k2': { id: 'kimi-k2', name: 'Kimi K2' } } } }) }))
      db.close()
      const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(hPort)], { cwd: home, env: { ...env, XDG_DATA_HOME: xdg, DECLAR_DATA_DIR: join(temp, 'data-models') }, stdio: 'ignore' })
      for (let i = 0; i < 50; i++) { try { await fetch(hUrl + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      await page.goto(hUrl + '/'); await page.getByText('Get started').click({ timeout: 10000 }); await page.waitForTimeout(600)
      await page.keyboard.type('Tester'); await page.keyboard.press('Enter'); await page.waitForTimeout(900)
      for (const [typed, said] of [['gemini', 'Gemini isn’t on ' + words.here + ', so it runs through OpenCode with your own key from a provider.'], ['zorblax', 'I don’t know zorblax.']]) {
        await page.locator('.ob textarea').fill(typed); await page.keyboard.press('Enter')
        if (!await page.getByText(said, { exact: false }).waitFor({ timeout: 15000 }).then(() => true, () => false)) failures.push('Typed model "' + typed + '": Declar doesn’t say "' + said + '"')
      }
      // Kimi (15 Dec 21:30): the provider-key row names Kimi's own provider, and Declar's two turns play in order, the second
      // starting after the first has finished, its row included
      await page.locator('.ob textarea').fill('kimi'); await page.keyboard.press('Enter')
      await page.getByText('Kimi isn’t on ' + words.here + '', { exact: false }).waitFor({ timeout: 15000 }).catch(() => failures.push('Typed model "kimi": no reply'))
      const kimi = await page.evaluate(() => {
        const turns = [...document.querySelectorAll('.ob .obturn')], first = turns.find(t => /Kimi isn’t on (this Mac|this computer)/.test(t.textContent)), second = turns.find(t => /Any agent with its own app/.test(t.textContent))
        const ms = el => parseFloat(getComputedStyle(el).animationDelay) * (/ms$/.test(getComputedStyle(el).animationDelay) ? 1 : 1000)
        return { line: first?.querySelector('.pk small')?.textContent, firstEnds: first ? Math.max(...[...first.querySelectorAll('.sw, .obin')].map(ms)) + 240 : -1, secondStarts: second ? Math.min(...[...second.querySelectorAll('.sw')].map(ms)) : -1 }
      })
      if (kimi.line !== 'Moonshot AI or any provider OpenCode supports') failures.push('Typed model "kimi": the provider-key row reads "' + kimi.line + '"')
      if (kimi.secondStarts < kimi.firstEnds) failures.push('Typed model "kimi": the second turn starts at ' + kimi.secondStarts + ' ms, before the first ends at ' + kimi.firstEnds + ' ms')
      await page.close(); await stopped(server)
    }
    // Step 5, the first run's edge branches (build questions 15 Dec 18:05, 19:15; sc-first-agent-install, sc-first-app-other,
    // sc-first-app-tools, sc-first-setup-failed, sc-blank-overview-agent-ask)
    {
      const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(hPort)], { cwd: home, env: { ...env, DECLAR_DATA_DIR: join(temp, 'data-edges') }, stdio: 'ignore' })
      for (let i = 0; i < 50; i++) { try { await fetch(hUrl + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      // A2: an agent that isn't here: Install has Terminal run its official install, then its sign-in
      let signedOut = false, signIn, codexIn = false
      await page.route(/\/api\/connections$/, async route => { const real = await (await route.fetch()).json(); route.fulfill({ json: { ...real, codex: codexIn ? { state: 'ready' } : { state: 'unavailable' }, claude: signedOut ? { state: 'signed-out' } : real.claude } }) })
      await page.route(/\/api\/sign-in$/, route => { signIn = route.request().postDataJSON(); route.fulfill({ json: { command: '', opened: false } }) })
      await page.goto(hUrl + '/'); await page.getByText('Get started').click({ timeout: 10000 }); await page.waitForTimeout(600)
      await page.keyboard.type('Tester'); await page.keyboard.press('Enter'); await page.waitForTimeout(1500)
      await page.locator('.obin .pk', { hasText: 'Codex' }).click(); await page.waitForTimeout(600)
      if (!signIn?.install || signIn.tool !== 'codex') failures.push('Install: Terminal isn’t asked to install Codex first (' + JSON.stringify(signIn) + ')')
      if (!await page.locator('.obin .pk', { hasText: 'Installing in ' + words.terminal }).count()) failures.push('Install: the row doesn’t say "Installing in Terminal"')
      // Back from Terminal, installed and signed in (sc-first-agent-installed)
      codexIn = true; await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(800)
      if (!await page.locator('.obin .pk', { hasText: 'Installed · signed in with your ChatGPT plan' }).count()) failures.push('Install: once installed, Codex’s row doesn’t read "Installed · signed in with your ChatGPT plan"')
      await page.locator('.obin .pk', { hasText: 'Claude Code' }).click(); await page.waitForTimeout(1500)
      // B4: no developer tools: one row; Install runs Apple's installer and the row says so
      await page.route(/\/api\/machine$/, route => route.fulfill({ json: { versions: false } }))
      await page.route(/\/api\/install-tools$/, route => route.fulfill({ json: { opened: true } }))
      await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(800)
      const tools = page.locator('.obin .pk', { hasText: words.onMac ? 'Command line tools' : 'Git' })
      if (!await tools.count()) failures.push('Tools: no "Command line tools" row (sc-first-app-tools)')
      else {
        if (!(words.onMac ? /Not installed · Apple’s free installer, a few minutes/ : /Not installed · free, from git-scm.com/).test(await tools.innerText()) || !await tools.locator('.d-btn', { hasText: 'Install' }).count()) failures.push('Tools: before Install the row isn’t sc-first-app-tools-needed')
        // Skipped here, the person's own line doesn't say they have no app: they may well have one
        await page.getByText('Skip for now, look around first').click(); await page.waitForTimeout(800)
        const own = page.locator('.ob', { hasText: 'No problem, your app can come later.' }).getByText('Look around first', { exact: true })
        if (!await own.count() || await page.getByText('I don’t have an app yet').count()) failures.push('Tools: skipped, your line isn’t "Look around first"')
        await page.goBack(); await page.waitForTimeout(800)
        if (words.onMac) { await tools.click(); await page.waitForTimeout(300) }
        if (words.onMac && !/Installing with Apple’s installer · this can take a few minutes/.test(await tools.innerText())) failures.push('Tools: the row doesn’t say "Installing with Apple’s installer · this can take a few minutes"')
      }
      await page.unroute(/\/api\/machine$/); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await page.waitForTimeout(800)
      // Installed (sc-first-app-tools-done): the row says so with Ready, and Declar asks for the app in a turn of its own
      if (words.onMac && !await page.locator('.obin .pk', { hasText: 'Installed by Apple’s installer' }).filter({ hasText: 'Ready' }).count()) failures.push('Tools: once installed, the row doesn’t read "Installed by Apple’s installer · Ready"')
      if (words.onMac && !await page.locator('.ob .obturn', { hasText: 'Thanks. Next, your app: I keep its system in the app’s own folder, next to its code.' }).locator('.pk', { hasText: 'Choose another folder' }).count()) failures.push('Tools: no "Thanks. Next, your app" turn with the apps once installed')
      // B2: Choose another folder asks for the app's folder, and your answer is the path you picked
      const plain = join(home, 'Projects', 'picked-app')
      mkdirSync(plain, { recursive: true }); execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: plain }); writeFileSync(join(plain, 'package.json'), '{"name":"picked-app"}')
      let prompt, picks = 0
      // A folder that isn't an app's says so by its name (sc-first-app-notapp), then the next pick is an app
      const downloads = join(home, 'Downloads'); mkdirSync(downloads, { recursive: true })
      await page.route(/\/api\/choose-folder$/, route => { prompt = route.request().postDataJSON()?.prompt; route.fulfill({ json: { path: picks++ ? plain : downloads } }) })
      await page.locator('.obin .pk', { hasText: 'Choose another folder' }).click(); await page.waitForTimeout(1200)
      if (!await page.getByText('Downloads isn’t an app’s project folder. Choose the folder that holds your app’s code.').count()) failures.push('Not an app: no "Downloads isn’t an app’s project folder. Choose the folder that holds your app’s code." (sc-first-app-notapp)')
      await page.locator('.obin .pk', { hasText: 'Choose another folder' }).click()
      await page.waitForTimeout(1500)
      if (prompt !== 'app') failures.push('Another folder: the folder window asks "' + prompt + '", not for the app’s folder')
      // (the scratch HOME isn't under /Users, so the path shows whole here; on a Mac it reads ~/Projects/picked-app)
      if (!await page.locator('.ob .obyou', { hasText: /\/Projects\/picked-app$/ }).count()) failures.push('Another folder: your answer isn’t the path you picked: ' + JSON.stringify(await page.locator('.ob .obyou').allInnerTexts()) + ' ' + JSON.stringify(await page.locator('.ob .d-note').allInnerTexts()))
      await page.close(); await stopped(server)
    }
    {
      // E2: a setup step that fails says what failed on its row, one plain sentence and Try again, which reruns only what didn't finish
      const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(hPort)], { cwd: home, env: { ...env, DECLAR_DATA_DIR: join(temp, 'data-setup-fail') }, stdio: 'ignore' })
      for (let i = 0; i < 50; i++) { try { await fetch(hUrl + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      let signedOut = false
      await page.route(/\/api\/connections$/, async route => { const real = await (await route.fetch()).json(); route.fulfill({ json: signedOut ? { ...real, claude: { state: 'signed-out' } } : real }) })
      await page.goto(hUrl + '/'); await page.getByText('Get started').click({ timeout: 10000 }); await page.waitForTimeout(600)
      await page.keyboard.type('Tester'); await page.keyboard.press('Enter'); await page.waitForTimeout(1500)
      await page.locator('.obin .pk', { hasText: 'Claude Code' }).click(); await page.waitForTimeout(1200)
      await page.getByText('I don’t have an app yet').click(); await page.waitForTimeout(1200)
      signedOut = true
      await page.getByText('Skip for now, open Home').click()
      const banner = page.locator('.ob .d-banner', { hasText: 'Claude Code isn’t signed in on ' + words.here + ' any more. Sign in to it, then try again.' })
      if (!await banner.waitFor({ timeout: 8000 }).then(() => true, () => false)) failures.push('Setup failed: no banner with what failed (sc-first-setup-failed)')
      else {
        if (!await page.locator('.ob .d-steps li.no', { hasText: 'Checked Claude Code' }).count()) failures.push('Setup failed: the failed step’s row doesn’t say so')
        signedOut = false
        await banner.getByRole('button', { name: 'Try again' }).click()
        await page.waitForURL(/#\/(home)?$|#\/$/, { timeout: 15000 }).catch(() => undefined)
        const names = await page.locator('.ob .d-steps li', { hasText: 'Saved your name' }).count()
        if (names > 1) failures.push('Setup failed: Try again reran a step that had finished')
        if (!await page.locator('.home, main.page').first().waitFor({ timeout: 10000 }).then(() => true, () => false)) failures.push('Setup failed: Try again didn’t go on to Home')
      }
      await page.close(); await stopped(server)
    }
    {
      // The first message with no agent (sc-blank-overview-agent-ask): yours shows, Declar asks which agent with the ones found
      // as buttons, the blank turn's ways are gone, and the one you pick runs it
      const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(hPort)], { cwd: home, env: { ...env, DECLAR_DATA_DIR: join(temp, 'data-agent-ask') }, stdio: 'ignore' })
      for (let i = 0; i < 50; i++) { try { await fetch(hUrl + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      await page.goto(hUrl + '/'); await page.getByText('Get started').click({ timeout: 10000 }); await page.waitForTimeout(600)
      await page.keyboard.type('Tester'); await page.keyboard.press('Enter'); await page.waitForTimeout(1500)
      await page.getByText('Skip for now, pick one when I need it').click(); await page.waitForTimeout(1200)
      await page.getByText('I don’t have an app yet').click(); await page.waitForTimeout(1200)
      await page.locator('.obin .pk', { hasText: 'Start blank' }).click()
      await page.waitForURL(/#\/p\//, { timeout: 15000 }).catch(() => failures.push('Agent ask: never opened the project'))
      await page.waitForTimeout(1500)
      await showConversation(page); await page.locator('.d-comp textarea').fill('Make it calm, with warm grays.'); await page.keyboard.press('Enter')
      const ask = page.locator('.d-thread .d-turn', { hasText: 'Which agent should I use for this? I run the one you pick on your own plan.' })
      if (!await ask.waitFor({ timeout: 5000 }).then(() => true, () => false)) failures.push('Agent ask: Declar doesn’t ask which agent')
      else {
        if (!await page.locator('.d-thread .d-you', { hasText: 'Make it calm, with warm grays.' }).count()) failures.push('Agent ask: your message isn’t in the conversation')
        if (await page.locator('.d-thread .d-turn', { hasText: 'is empty. Tell me the look' }).locator('button').count()) failures.push('Agent ask: the blank turn keeps its buttons (D108)')
        const agents = await ask.locator('.d-next button').allInnerTexts()
        if (!agents.length || !agents.includes('Claude Code')) failures.push('Agent ask: the buttons are ' + JSON.stringify(agents))
        await ask.locator('.d-next button').first().click()
        if (!await page.locator('.d-thread .d-turn', { hasText: 'Which agent should I use' }).waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false) && await page.locator('.d-thread .d-you', { hasText: 'Make it calm' }).count() !== 1) failures.push('Agent ask: picking an agent doesn’t run your message')
      }
      await page.close(); await stopped(server)
    }
    // D108: only Declar's latest turn keeps buttons; your answers are what you said, not buttons; no "Click any answer" footer
    {
      const { page, server } = await start('data-d108', { width: 1440, height: 900 })
      await page.getByText('I don’t have an app yet').click({ timeout: 10000 }); await page.waitForTimeout(1500)
      const d108 = await page.evaluate(() => {
        const turns = [...document.querySelectorAll('.ob .obturn')]
        return { footer: document.querySelector('.ob .obft')?.textContent ?? '', answers: document.querySelectorAll('.ob button.obyou').length,
          older: turns.slice(0, -1).reduce((n, t) => n + t.querySelectorAll('button').length, 0), latest: turns.at(-1)?.querySelectorAll('button').length ?? 0 }
      })
      if (/Click any answer/.test(d108.footer)) failures.push('D108: the first run still says "Click any answer to change it"')
      if (d108.answers) failures.push('D108: your answers are still buttons (' + d108.answers + ')')
      if (d108.older || !d108.latest) failures.push('D108: older turns hold ' + d108.older + ' buttons and the latest ' + d108.latest)
      await page.close(); await stopped(server)
    }
    // A long file name stays inside your bubble, cut with an ellipsis, and the status line naming it stays one line, at 390
    // (15 Dec 22:11)
    {
      const { page, server } = await start('data-longname', { width: 390, height: 844 }, home, { FAKE_CLAUDE_DELAY_MS: '6000' })
      await page.getByText('I don’t have an app yet').click({ timeout: 10000 }); await page.waitForTimeout(1500)
      await page.locator('.obin .pk', { hasText: 'Start from references' }).click(); await page.waitForTimeout(2500)
      const long = join(temp, 'Screen_Shot_2025_12_15_at_22_10_33_reference_board_from_dribbble_final.png')
      writeFileSync(long, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), (async () => { await page.locator('.ob .bar button[aria-label="Add"]').click(); await page.locator('.d-menu.pm .it').first().click() })()])
      await chooser.setFiles(long); await page.waitForTimeout(800)
      await page.locator('.ob .bar .send').click()
      const inside = () => page.evaluate(() => [...document.querySelectorAll('.d-you')].filter(b => b.querySelector('.shown')).map(b => {
        const r = b.getBoundingClientRect(); return Math.max(...[...b.querySelectorAll('.shown > span')].map(c => c.getBoundingClientRect().right - r.right))
      }))
      const first = await inside()
      if (!first.length || first.some(over => over > 0.5)) failures.push('Long name: the first run’s bubble holds the file name ' + JSON.stringify(first) + 'px past its edge at 390')
      await page.waitForURL(/#\/p\//, { timeout: 20000 }).catch(() => undefined)
      const conv = page.getByRole('tab', { name: 'Conversation' }).or(page.getByText('Conversation', { exact: true })).first()
      await conv.click().catch(() => undefined)
      const line = page.locator('.d-status-line').first()
      if (!await line.waitFor({ timeout: 8000 }).then(() => true, () => false)) failures.push('Long name: no status line while the draft runs')
      else {
        const said = await line.evaluate(l => ({ text: l.textContent, height: Math.round(l.getBoundingClientRect().height), right: Math.round(l.querySelector(':scope > :last-child').getBoundingClientRect().right - l.closest('.d-turn').getBoundingClientRect().right) }))
        if (said.height > 24 || said.right > 0) failures.push('Long name: the status line "' + said.text + '" is ' + said.height + 'px tall and runs ' + said.right + 'px past its turn at 390')
        const project = await inside()
        if (!project.length || project.some(over => over > 0.5)) failures.push('Long name: the project’s bubble holds the file name ' + JSON.stringify(project) + 'px past its edge at 390')
      }
      await page.close(); await stopped(server)
    }
    // D109 (first run): + holds Add files alone, is grayed before the way step, and at the way step the file picks the way
    {
      const { page, server } = await start('data-plus', { width: 1440, height: 900 })
      const plus = page.locator('.ob .bar button[aria-label="Add"]')
      const early = await plus.evaluate(b => ({ disabled: b.disabled || b.getAttribute('aria-disabled') === 'true', title: b.title, grayed: b.classList.contains('is-disabled') }))
      if (!early.disabled || !early.grayed || early.title !== 'Nothing to add at this step') failures.push('D109: + at the app step is ' + JSON.stringify(early) + ', not grayed with "Nothing to add at this step"')
      // A grayed + looks it and shows no hover (c-composer: --ink-4), 15 Dec 22:11
      const look = () => plus.evaluate(b => { const c = getComputedStyle(b); return c.backgroundColor + ' ' + c.color + ' ' + c.cursor })
      const resting = await look(); await plus.hover({ force: true }); await page.waitForTimeout(250); const hovered = await look()
      const ink4 = await page.evaluate(() => { const p = document.createElement('i'); p.style.color = 'var(--ink-4)'; document.querySelector('.ob').append(p); const c = getComputedStyle(p).color; p.remove(); return c })
      if (hovered !== resting || !resting.includes(ink4) || !resting.endsWith('default')) failures.push('Grayed +: resting "' + resting + '", hovered "' + hovered + '"; it should look the same, in --ink-4 with the default cursor')
      await page.mouse.move(0, 0)
      // Clicking a grayed + leaves the composer focused, its caret where it was (15 Dec 22:11)
      await page.locator('.ob textarea').focus(); await page.keyboard.type('ab'); await page.keyboard.press('ArrowLeft')
      await plus.click({ force: true }); await page.waitForTimeout(200)
      const kept = await page.evaluate(() => { const a = document.activeElement; return a?.tagName === 'TEXTAREA' ? a.selectionStart : -1 })
      if (kept !== 1) failures.push('Grayed +: a click on it moves focus off the composer (caret ' + kept + ')')
      await page.locator('.ob textarea').fill('')
      await page.getByText('I don’t have an app yet').click({ timeout: 10000 }); await page.waitForTimeout(1200)
      if (await plus.isDisabled() || await plus.getAttribute('aria-disabled') === 'true') failures.push('D109: + is still grayed at the way step')
      else {
        await plus.click()
        const rows = await page.locator('.d-menu.pm .it').allInnerTexts()
        if (rows.length !== 1 || !/Add files/.test(rows[0])) failures.push('D109: the first run’s + menu holds ' + JSON.stringify(rows) + ', not Add files alone')
        await page.keyboard.press('Escape')
        const shot = join(temp, 'linear.png')
        writeFileSync(shot, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))
        await page.locator('.ob input[type=file]').setInputFiles(shot)
        if (!await page.getByText('Show me a few apps or sites whose look you like.', { exact: false }).waitFor({ timeout: 5000 }).then(() => true, () => false)) failures.push('D109: a picture at the way step doesn’t pick Start from references')
        if (!await page.locator('.ob .d-comp', { hasText: 'linear.png' }).waitFor({ timeout: 5000 }).then(() => true, () => false)) failures.push('D109: the picture isn’t held in the composer')
      }
      await page.close(); await stopped(server)
    }
    // A first-run draft that ends without a change (build questions 15 Dec 20:45; sc-first-run-typed-question, -refs-failed): the
    // stage closes, Declar's question has no buttons and the composer is focused on "Answer Declar"; a failure says "Nothing
    // changed." with one Try again
    for (const end of ['question', 'failed']) {
      const { page, server } = await start('data-end-' + end, { width: 1440, height: 900 }, home, { FAKE_CLAUDE_DELAY_MS: '1500', ...(end === 'question' ? { FAKE_CLAUDE_ASK: '1' } : { FAKE_CLAUDE_FAIL: '1' }) })
      await page.getByText('I don’t have an app yet').click({ timeout: 10000 }); await page.waitForTimeout(1200)
      await page.locator('.ob textarea').fill('kdjf sldk fjsl'); await page.keyboard.press('Enter')
      await page.waitForURL(/#\/p\//, { timeout: 15000 }).catch(() => failures.push('Draft ' + end + ': never opened the project'))
      const turn = page.locator('.d-thread .d-turn').last()
      const seen = await (end === 'question' ? turn.getByText('What should it feel like?', { exact: false }) : turn.getByText('Nothing changed.', { exact: false })).waitFor({ timeout: 15000 }).then(() => true, () => false)
      if (!seen) failures.push('Draft ' + end + ': Declar’s turn doesn’t show ' + (end === 'question' ? 'its question' : '“Nothing changed.”'))
      if (await page.locator('.ws').count()) failures.push('Draft ' + end + ': the working stage is still open')
      const state = await page.evaluate(() => ({ placeholder: document.querySelector('.d-comp textarea')?.placeholder, focused: document.activeElement?.tagName === 'TEXTAREA' && !!document.activeElement.closest('.d-comp'), buttons: [...(document.querySelectorAll('.d-thread .d-turn') || [])].at(-1)?.querySelectorAll('button').length ?? -1, retry: [...document.querySelectorAll('.d-thread .d-turn')].at(-1)?.querySelector('.d-btn.primary')?.textContent }))
      if (end === 'question' && (state.placeholder !== 'Answer Declar' || !state.focused || state.buttons !== 0)) failures.push('Draft question: the composer and turn read ' + JSON.stringify(state) + ', not focused on "Answer Declar" with no buttons')
      if (end === 'failed') {
        if (state.retry !== 'Try again' || state.placeholder !== 'Ask a follow-up') failures.push('Draft failed: the turn and composer read ' + JSON.stringify(state) + ', not one primary Try again with "Ask a follow-up"')
        const line = seen ? (await turn.locator('.d-ans').first().innerText()).trim() : ''
        if (!/^I couldn’t draft from your description: Claude Code stopped before it finished\. Nothing changed\.$/.test(line)) failures.push('Draft failed: Declar says "' + line + '"')
      }
      await page.close(); await stopped(server)
    }
    // Words typed at the way step are a brief for Start blank (card 15 Dec 20:02; sc-first-run-typed, -app-typed): your words,
    // one acknowledgment, then the project with the draft running from them
    for (const app of [false, true]) {
      const { page, server } = await start('data-typed-' + app, { width: 1440, height: 900 }, home, { FAKE_CLAUDE_DELAY_MS: '3000' })
      if (app) await page.locator('.obin .pk:not(:disabled)').first().click()
      else await page.getByText('I don’t have an app yet').click({ timeout: 10000 })
      await page.waitForTimeout(1200)
      const brief = 'Calm and warm, with soft grays and one green accent.'
      await page.locator('.ob textarea').fill(brief); await page.keyboard.press('Enter')
      const ack = page.locator('.ob .d-turn', { hasText: 'Got it' })
      const said = await ack.waitFor({ timeout: 10000 }).then(async () => (await ack.locator('.d-ans').innerText()).trim(), () => '')
      const line = app ? /^Got it\. Opening [^ ]+ to draft that look as one change\.$/ : /^Got it\. Opening my-system(-\d+)?, a new folder for this system, to draft that look as one change\.$/
      if (!line.test(said)) failures.push('Typed brief' + (app ? ' (app)' : '') + ': the acknowledgment reads "' + said + '"')
      if (!await page.locator('.ob .obyou', { hasText: brief }).count()) failures.push('Typed brief' + (app ? ' (app)' : '') + ': your words aren’t your message')
      if (await page.locator('.ob .d-steps').count()) failures.push('Typed brief' + (app ? ' (app)' : '') + ': a setup-steps list shows')
      await page.waitForURL(/#\/p\//, { timeout: 15000 }).catch(() => failures.push('Typed brief' + (app ? ' (app)' : '') + ': never opened the project'))
      // The stage is read first: the stand-in's draft lasts about a second
      // The working stage as drawn (sc-first-run-typed-working): centered, a 44 px source tile, the pills in a row
      const stage = await page.locator('.ws').waitFor({ timeout: 5000 }).then(() => page.evaluate(() => {
        const ws = document.querySelector('.ws'), kids = [...ws.children].map(k => k.getBoundingClientRect()).filter(r => r.width), tile = document.querySelector('.ws-src span'), pills = [...document.querySelectorAll('.ws-steps > span')]
        return { flex: getComputedStyle(ws).display, center: getComputedStyle(ws).alignItems, tile: Math.round(tile?.getBoundingClientRect().width ?? 0), rows: new Set(pills.map(p => Math.round(p.getBoundingClientRect().top))).size, meta: document.querySelector('.ws-meta')?.textContent,
          /* The true middle of the window, with nothing to scroll to (14, 17 and 24 Dec) */ off: Math.round((Math.min(...kids.map(r => r.top)) + Math.max(...kids.map(r => r.bottom))) / 2 - innerHeight / 2), scrolls: (e => e ? e.scrollHeight - e.clientHeight : 0)(ws.closest('.body')) }
      }), () => undefined)
      if (!stage || stage.flex !== 'flex' || stage.center !== 'center' || stage.tile !== 44 || stage.rows !== 1 || Math.abs(stage.off) > 2 || stage.scrolls > 0 || !/^From your description/.test(stage.meta || '')) failures.push('Typed brief' + (app ? ' (app)' : '') + ': the working stage isn’t styled as drawn ' + JSON.stringify(stage))
      // Under 1120 the conversation stays folded and the rail's Conversation button carries the new-reply dot (sc-conversation-tablet)
      if ((page.viewportSize()?.width ?? 1440) < 1120 && !await page.waitForFunction(() => !!document.querySelector('.d-rail .conv .cdot'), null, { timeout: 8000 }).then(() => true, () => false)) failures.push('Typed brief' + (app ? ' (app)' : '') + ': under 1120 the rail’s Conversation button has no new-reply dot (sc-conversation-tablet)')
      if (!await page.locator('.d-you', { hasText: brief }).first().waitFor({ timeout: 8000 }).then(() => true, () => false)) failures.push('Typed brief' + (app ? ' (app)' : '') + ': the project conversation doesn’t start with your words')
      // The draft is ready (sc-first-run-typed-draft, -app-typed-draft): Declar's finished turn offers Apply, and the Overview shows the
      // draft as one pending change; report what shows, to compare with the frames
      await page.locator('.d-thread .d-turn', { hasText: 'A draft, shown on the right' }).last().waitFor({ timeout: 15000 }).catch(() => {})
      // The answer shows before the page reads the new draft; Apply and the draft's heading come with that read (gate, 21 Dec)
      await page.waitForFunction(() => [...document.querySelectorAll('.d-thread .d-turn:last-child .d-next button')].some(b => b.textContent.trim() === 'Apply') && document.body.innerText.includes('Draft from your description'), null, { timeout: 8000 }).catch(() => {})
      const ready = await page.evaluate(() => ({ turn: document.querySelector('.d-thread .d-turn:last-child .d-ans')?.textContent?.trim(), next: [...document.querySelectorAll('.d-thread .d-turn:last-child .d-next button')].map(b => b.textContent.trim()), heads: [...document.querySelectorAll('.page h2, .page .ovs, .page h1')].map(h => h.textContent.trim()).slice(0, 6), line: document.querySelector('.d-ph p')?.textContent?.trim() }))
      if (!/^A draft, shown on the right as one change/.test(ready.turn || '') || ready.next.join('|') !== 'Apply|Redo colors|Redo type') failures.push('Typed brief' + (app ? ' (app)' : '') + ': the draft ends as ' + JSON.stringify(ready) + ', not Declar’s turn with Apply, Redo colors and Redo type (sc-first-run-typed-draft)')
      if (!await page.getByText('Draft from your description').first().waitFor({ timeout: 3000 }).then(() => true, () => false) || !ready.heads.includes('The draft')) failures.push('Typed brief' + (app ? ' (app)' : '') + ': the Overview doesn’t show "Draft from your description" ' + JSON.stringify(ready))
      console.log('DRAFT-READY ' + (app ? 'app ' : '') + JSON.stringify(ready))
      await page.close(); await stopped(server)
    }
    // An app picked (D107): the ways hold no "Skip for now", and Start blank lands on the empty Overview named after the app with
    // Start from references, Add tokens and, for a folder with no code in it yet, Use it in <agent> (sc-blank-overview-app-connect)
    {
      const plain = join(home, 'Projects', 'plain-app')
      mkdirSync(plain, { recursive: true }); execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: plain }); writeFileSync(join(plain, 'package.json'), '{"name":"plain-app"}')
      const { page, server } = await start('data-app-blank', { width: 1440, height: 900 }, plain)
      await page.locator('.obin .pk:not(:disabled)', { hasText: 'plain-app' }).first().click(); await page.waitForTimeout(1200)
      if (await page.locator('.ob .d-btn.skip', { hasText: /^Skip for now$/ }).count()) failures.push('App picked: the ways still offer "Skip for now" (D107)')
      await page.locator('.obin .pk', { hasText: 'Start blank' }).click()
      await page.waitForURL(/#\/p\//, { timeout: 15000 }).catch(() => failures.push('App picked, Start blank: never opened the project'))
      const turn = page.locator('.d-thread .d-turn', { hasText: 'plain-app is empty. Tell me the look you want' }).first()
      await turn.waitFor({ timeout: 8000 }).catch(() => failures.push('App picked, Start blank: no empty Overview turn'))
      await page.waitForTimeout(1500)
      const nexts = await turn.locator('button').allInnerTexts()
      if (nexts.map(t => t.trim()).join('|') !== 'Start from references|Add tokens|Use it in Claude Code') failures.push('App picked, Start blank: Declar’s turn offers ' + JSON.stringify(nexts) + ', not Start from references, Add tokens and Use it in Claude Code (sc-blank-overview-app-connect)')
      await page.close(); await stopped(server)
    }
    // Figma and references with no app (build questions 15 Dec 19:15, 19:25): Declar asks in the conversation, your message shows
    // what you brought with its kind's mark, one acknowledgment names the new folder, then the import's or the draft's own work
    for (const way of ['figma', 'references']) {
      const { page, server } = await start('data-ask-' + way, { width: 1440, height: 900 })
      await page.getByText('I don’t have an app yet').click({ timeout: 10000 }); await page.waitForTimeout(1200)
      if (way === 'references' && !await page.locator('.obin .pk', { hasText: (words.onMac ? 'Links, screenshots or PDFs' : 'Links or screenshots') + '; Declar drafts one system to review' }).count()) failures.push('First run: the references way doesn’t read "Links, screenshots or PDFs; Declar drafts one system to review" (sc-first-run-skipped)')
      await page.locator('.obin .pk', { hasText: way === 'figma' ? 'Import from Figma' : 'Start from references' }).click()
      const asked = way === 'figma' ? 'Drop your .fig file here, or choose it with +. I read it on ' + words.here + '; nothing is uploaded.' : 'Show me a few apps or sites whose look you like. Paste links, or drop screenshots' + (words.onMac ? ' or PDFs' : '') + ' here, then send.'
      if (!await page.getByText(asked).waitFor({ timeout: 5000 }).then(() => true, () => false)) failures.push('First run ' + way + ': Declar doesn’t ask in the conversation (sc-first-run-' + (way === 'figma' ? 'figma' : 'refs') + '-ask)')
      else {
        await page.waitForTimeout(800)
        if (way === 'figma') await page.locator('.ob input[type=file]').setInputFiles(join(root, 'tests/fixtures/figma/sds-fig/simple-design-system-community.fig'))
        else {
          // A video isn't a reference, and says what to do instead; a PDF is (build questions 15 Dec 18:45)
          const clip = join(temp, 'moment.mp4'), guide = join(temp, 'brand-guide.pdf')
          writeFileSync(clip, 'not a real video'); writeFileSync(guide, makePdf(24))
          await page.locator('.ob input[type=file]').setInputFiles(clip)
          if (!await page.getByText('I can’t watch videos. Drop a screenshot of the moment you like.').waitFor({ timeout: 3000 }).then(() => true, () => false)) failures.push('First run references: a video doesn’t say "I can’t watch videos…"')
          await page.locator('.ob input[type=file]').setInputFiles(guide)
          if (!words.onMac) { if (!await page.getByText('I can read PDFs only on a Mac for now. Drop screenshots of its pages.').waitFor({ timeout: 3000 }).then(() => true, () => false)) failures.push('First run references: off a Mac, a PDF doesn’t say it needs one') }
          else if (!await page.locator('.ob .d-comp', { hasText: 'brand-guide.pdf' }).waitFor({ timeout: 15000 }).then(() => true, () => false)) failures.push('First run references: a PDF isn’t held in the composer')
          await page.locator('.ob textarea').fill('linear.app are.na/about'); await page.keyboard.press('Enter')
        }
        const line = way === 'figma' ? /^Got it\. Opening [a-z0-9-]+, a new folder for this system, to read the file\.$/ : /^Got it, (two|three) references\. Opening my-system(-\d+)?, a new folder for this system, to draft from them\.$/
        const ack = page.locator('.ob .d-turn', { hasText: 'Got it' })
        const seen = await ack.waitFor({ timeout: 10000 }).then(() => Date.now(), () => 0)
        const said = seen ? (await ack.locator('.d-ans').innerText()).trim() : ''
        if (!line.test(said)) failures.push('First run ' + way + ': the acknowledgment reads "' + said + '"')
        if (seen && !await ack.locator('.d-status-line', { hasText: 'Opening ' }).count()) failures.push('First run ' + way + ': no "Opening …" status line')
        const marks = await page.locator('.ob .obyou .shown > span').count()
        if (marks !== (way === 'figma' ? 1 : words.onMac ? 3 : 2)) failures.push('First run ' + way + ': your message shows ' + marks + ' items with marks')
        await page.waitForURL(/#\/p\//, { timeout: 15000 }).catch(() => failures.push('First run ' + way + ': never opened the project'))
        if (seen && Date.now() - seen < 400) failures.push('First run ' + way + ': the acknowledgment showed under 400 ms')
        // A .fig file reads on this Mac, and the work stage says so (sc-first-run-figma-working)
        if (way === 'figma' && !await page.waitForFunction(() => /\.fig · read on (this Mac|this computer) · nothing changes until you apply/.test(document.querySelector('.f-figma-working')?.textContent ?? ''), null, { timeout: 10000, polling: 50 }).then(() => true, () => false)) failures.push('First run figma: the work stage doesn’t read "<file>.fig · read on this Mac · nothing changes until you apply"')
        if (!await page.locator('.d-you .shown').first().waitFor({ timeout: 8000 }).then(() => true, () => false)) failures.push('First run ' + way + ': the project conversation’s first message doesn’t show what you brought')
      }
      await page.close(); await stopped(server)
    }
    }
    // A Figma file that can't be read in ends as a draft does (build questions 15 Dec 20:45): the project's empty Overview, and in
    // the conversation what failed, "Nothing changed." and one Try again; the import's start is made to fail here
    {
      const { page, server } = await start('data-figma-fail', { width: 1440, height: 900 })
      await page.route(/\/figma$/, route => route.request().method() === 'POST' ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'The file holds no variables or styles.' }) }) : route.continue())
      await page.getByText('I don’t have an app yet').click({ timeout: 10000 }); await page.waitForTimeout(1200)
      await page.locator('.obin .pk', { hasText: 'Import from Figma' }).click(); await page.waitForTimeout(800)
      await page.locator('.ob input[type=file]').setInputFiles(join(root, 'tests/fixtures/figma/sds-fig/simple-design-system-community.fig'))
      await page.waitForURL(/#\/p\//, { timeout: 20000 }).catch(() => failures.push('Figma failed: never opened the project'))
      const turn = page.locator('.d-thread .d-turn').last()
      const line = await turn.getByText('Nothing changed.', { exact: false }).waitFor({ timeout: 8000 }).then(async () => (await turn.locator('.d-ans').first().innerText()).trim(), () => '')
      if (!/^I couldn’t read .+: The file holds no variables or styles\. Nothing changed\.$/.test(line)) failures.push('Figma failed: Declar says "' + line + '", not what failed and "Nothing changed."')
      if (await turn.locator('.d-btn.primary', { hasText: 'Try again' }).count() !== 1) failures.push('Figma failed: no one primary Try again')
      if (!await page.locator('.d-you .shown').count()) failures.push('Figma failed: the conversation doesn’t show the file you brought')
      await page.close(); await stopped(server)
    }
  }
  // Started in a folder that isn't a Git repo, after the first run (its repo step skipped): Home is sc-home, never an error
  {
    const skipPort = await freePort(), skipUrl = 'http://127.0.0.1:' + skipPort, skipData = join(temp, 'data-skip')
    mkdirSync(skipData, { recursive: true }); writeFileSync(join(skipData, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
    const plain = join(temp, 'plain'); mkdirSync(plain, { recursive: true })
    const skipServer = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(skipPort)], { cwd: plain, env: { ...env, DECLAR_DATA_DIR: skipData }, stdio: 'ignore' })
    for (let i = 0; i < 50; i++) { try { await fetch(skipUrl + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
    const homeless = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await homeless.goto(skipUrl + '/#/'); await homeless.waitForTimeout(2500)
    const text = await homeless.evaluate(() => document.querySelector('main')?.innerText ?? '')
    if (/Couldn.t open|isn.t a Git repo/.test(text) || !/Start a design system/.test(text)) failures.push('Home outside a Git repo: ' + JSON.stringify(text.slice(0, 80)) + ', not Start a design system')
    // No Declar Starter for a new person (card 15 Dec 13:26): not on Home, not in the sidebar, not on Projects;
    // with no projects the sidebar has no Projects label, and Projects reads sc-states-2's line with New project
    const side = await homeless.evaluate(() => document.querySelector('.d-side')?.innerText ?? '')
    if (/Declar Starter/.test(side + text)) failures.push('Fresh run: Declar Starter on Home or in the sidebar')
    if (await homeless.locator('.d-side .lbl', { hasText: 'Projects' }).count()) failures.push('Fresh run: the sidebar shows a Projects label with no projects')
    await homeless.goto(skipUrl + '/#/projects'); await homeless.waitForTimeout(1500)
    const empty = await homeless.evaluate(() => document.querySelector('main')?.innerText ?? '')
    // sc-projects-empty (23:10): no Empty line, the same grid holding only the New project card
    const cards = await homeless.locator('main .pgrid .gcard').evaluateAll(cs => cs.map(c => c.classList.contains('new') ? 'new' : 'project'))
    if (/Declar Starter|Example|No projects yet/.test(empty) || cards.join() !== 'new') failures.push('Projects with none: ' + JSON.stringify(empty.slice(0, 80)) + ' with cards ' + JSON.stringify(cards) + ', not the grid with New project alone')
    // sc-couldnt-open (23:10): a system file Declar can't read, its message in the middle of the page both ways, lines balanced
    const broken = join(temp, 'broken'); mkdirSync(join(broken, '.declar'), { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: broken })
    writeFileSync(join(broken, '.declar/system.json'), JSON.stringify({ version: 2, name: 'broken', description: '', components: {}, guidelines: {}, tokens: { 'space.1': { type: 'dimension', value: { value: 4, unit: 'px' }, description: '' } } }))
    const brokenId = await fetch(skipUrl + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: broken }) }).then(r => r.json()).then(r => r.repo?.id).catch(() => undefined)
    // Then it breaks, as an edit outside Declar would
    writeFileSync(join(broken, '.declar/system.json'), '{ not json')
    if (brokenId) {
      await homeless.goto(skipUrl + '/#/p/' + brokenId + '/overview'); await homeless.reload(); await homeless.waitForTimeout(2000)
      const box = await homeless.evaluate(() => { const c = [...document.querySelectorAll('.center')].find(e => /Couldn’t/.test(e.textContent)); const page = c?.closest('.page') ?? document.querySelector('main'); if (!c) return null
        const inner = c.firstElementChild.getBoundingClientRect(), p = page.getBoundingClientRect()
        // The middle of the window, not of what is left under the bar (14, 17 and 24 Dec)
        return { dx: Math.round((inner.left + inner.right) / 2 - (p.left + p.right) / 2), dy: Math.round((inner.top + inner.bottom) / 2 - innerHeight / 2), wrap: getComputedStyle(c.firstElementChild).textWrap || getComputedStyle(c.firstElementChild).textWrapStyle } })
      if (!box || Math.abs(box.dx) > 2 || Math.abs(box.dy) > 2 || !/balance/.test(box.wrap)) failures.push('sc-couldnt-open: the message is not centered both ways with balanced lines, ' + JSON.stringify(box))
    } else failures.push('sc-couldnt-open: the broken repo didn’t open')
    // Outside agents is global (D106, sc-settings-agents): no project needed, no repo row, each agent "for every project". Connect
    // is one click and writes the agent's user settings: here the stand-in claude under the scratch HOME, never a real one
    await homeless.goto(skipUrl + '/#/settings/outside-agents'); await homeless.waitForTimeout(2000)
    const agents = await homeless.evaluate(() => document.querySelector('main')?.innerText ?? document.body.innerText)
    if (/Unknown route|Looking at this repo|Open a project first/.test(agents) || await homeless.locator('main .cdpage .repo').count() || !['Claude Code', 'Codex', 'Grok Build'].every(name => agents.includes('Adds Declar to ' + name + ', for every project')))
      failures.push('Outside agents: not sc-settings-agents (' + JSON.stringify(agents.replace(/\s+/g, ' ').slice(0, 200)) + ')')
    const claudeRow = homeless.locator('.arow', { hasText: 'Claude Code' })
    await claudeRow.getByRole('button', { name: 'Connect', exact: true }).click()
    await claudeRow.getByText('Waiting for its first call').waitFor({ timeout: 8000 }).catch(() => failures.push('Outside agents: Connect isn’t one click to Waiting for its first call'))
    const claudeSettings = (() => { try { return JSON.parse(readFileSync(join(home, '.claude.json'), 'utf8')) } catch { return {} } })()
    if (JSON.stringify(claudeSettings.mcpServers?.declar?.args) !== '["mcp"]') failures.push('Outside agents: Connect didn’t add declar mcp to Claude Code’s user settings')
    // A repo with no system file yet opens on the empty Overview: "<name> is empty" and Declar's turn, never a Declar Starter offer
    // (build questions 15 Dec 13:50); a repo is the app itself, so its ways are Start from references and Add tokens (sc-blank-overview-app)
    const bare = join(temp, 'bare'); mkdirSync(bare, { recursive: true }); execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: bare })
    const opened = await (await fetch(skipUrl + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: bare }) })).json()
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      await homeless.setViewportSize({ width: w, height: h }); await homeless.goto(skipUrl + '/#/p/' + opened.repo.id + '/overview'); await homeless.waitForTimeout(2000)
      const page = await homeless.evaluate(() => document.body.innerText)
      if (/Declar Starter|No system file/.test(page) || !/bare is empty/.test(page)) failures.push('Empty project at ' + w + ': ' + JSON.stringify(page.replace(/\s+/g, ' ').slice(0, 140)) + ', not sc-blank-overview')
      if (w === 1440 && (!['Start from references', 'Add tokens'].every(way => page.includes(way)) || page.includes('Connect to an app'))) failures.push('Empty project: Declar\'s turn doesn\'t offer sc-blank-overview-app\'s two ways')
    }
    await homeless.close(); skipServer.kill()
  }
  // Every button with only an icon is square (c-controls); Outside agents' repo chevron was a pill (QA 15 Dec)
  {
    const icons = await browser.newPage({ viewport: { width: 1440, height: 900 } }), off = []
    for (const at of ['/#/settings/outside-agents', '/#/settings/profile', '/#/settings/agents', '/#/', '/#/projects', '/#/library', '/#/p/' + seeded + '/overview', '/#/p/' + seeded + '/color/tokens', '/#/p/' + seeded + '/changes']) {
      await icons.goto(url + at); await icons.waitForTimeout(1500)
      off.push(...await icons.evaluate(at => [...document.querySelectorAll('button.d-btn, a.d-btn, button.d-ib')].filter(el => !el.innerText.trim() && el.querySelector('svg'))
        .map(el => { const r = el.getBoundingClientRect(); return r.width && Math.abs(r.width - r.height) > 1 ? at + ' ' + (el.getAttribute('aria-label') || el.className) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) : '' }).filter(Boolean), at))
    }
    if (off.length) failures.push('Icon-only buttons not square: ' + off.join('; '))
    await icons.close()
  }
  // On a phone every pending change keeps Reject and Apply change in its bar (sc-phone-change): a code change and an
  // outside agent's draft too, whose heads hide their actions on a phone
  for (const [kind, id] of [['code change', changesRepo.code], ['agent draft', changesRepo.agent]]) {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await phone.goto(url + '/#/p/' + changesRepo.id + '/changes/all/' + id); await phone.waitForTimeout(1500)
    const bar = await phone.locator('.d-cbar button:visible').allInnerTexts()
    if (bar.map(t => t.trim()).join() !== 'Reject,Apply change') failures.push('Phone ' + kind + ': the bar has ' + JSON.stringify(bar) + ', not Reject and Apply change')
    await phone.close()
  }
  await browser.close()
  server.kill()
  rmSync(temp, { recursive: true, force: true })
}
if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
console.log(`Every dialog fits: ${Object.keys(dialogs).length} dialogs at ${sizes.length} window sizes; a toast holds while hovered or focused; nothing moves between the rail and the sidebar`)
