// Check, Fix all (design 4.4, D112): on a system whose code writes out colors where tokens fit and has font sizes with no type
// scale. Check's header has Check again and Fix all; Fix all sends "Fix all N findings." and drafts one change, open on the
// right, with a row per area and "Left for you" for the type scale; its card has a line per area and reads Pending; Check's
// rows in it read Review fix and Fix all is off while it waits. Applied, Check finds only the type scale. With an area picked,
// Fix all covers that area only, and Declar offers "Fix the other N findings". Runs the built app (npm run build:local
// first). Needs Google Chrome.  node scripts/e2e-check.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { conversation as showConversation, size, sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-check-')))
const home = join(temp, 'home')
mkdirSync(home, { recursive: true })
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const color = (light, dark) => ({ type: 'color', value: hex(light), modes: { Dark: hex(dark) }, description: '' })
const css = `.page { background: #f8f7f4; color: #1d211f; font-size: 11px; }
.panel { background: #ffffff; color: #1d211f; font-size: 13px; }
.title { color: #1d211f; font-size: 15px; }
.lead { color: #1d211f; font-size: 18px; }
.hero { color: #1d211f; font-size: 24px; }
.big { color: #1d211f; font-size: 32px; }
.link { color: #304ee2; }
`
// A system whose subtle ink reads too low in Light, with no step on a scale to move to (sc-check-readable-running, -change)
const readableRepo = name => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': color('#F8F7F4', '#1B1E1C'), 'surface.panel': color('#FFFFFF', '#232824'), 'ink.primary': color('#1D211F', '#F2F3EC'),
    'ink.subtle': color('#898F98', '#B8BDC4') } }))
  return path
}
const repo = name => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true }); mkdirSync(join(path, 'src'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, 'src/app.css'), css)
  // The tokens as the code defines them: a value written out where one fits is a finding (shared/check.ts available)
  writeFileSync(join(path, 'src/tokens.css'), ':root {\n  --surface-canvas: #f8f7f4;\n  --surface-panel: #ffffff;\n  --ink-primary: #1d211f;\n  --action-primary: #304ee2;\n}\n')
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': color('#F8F7F4', '#1B1E1C'), 'surface.panel': color('#FFFFFF', '#232824'), 'ink.primary': color('#1D211F', '#F2F3EC'),
    'action.primary': color('#304EE2', '#7C93FF') } }))
  return path
}
const failures = []
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const servers = []
let port = await freePort()
async function serve() {
  const p = await freePort(), data = join(temp, 'data-' + p)
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
  const env = { ...process.env, FAKE_CLAUDE_READABLE_MS: '2500', HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
  const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(p)], { cwd: home, env, stdio: 'ignore' })
  servers.push(server)
  const url = 'http://127.0.0.1:' + p
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
  dataOf.set(url, data)
  return url
}
const dataOf = new Map()
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
// These steps read the conversation and the page side by side ("listed on the right"). A phone draws only the tab that is open, so
// under a phone-sized E2E_SIZE they keep their wide window, and sc-phone-check below runs the phone's own flow at 390
const wide = { viewport: { width: 1440, height: 900 }, fixed: !!size && size.width < 600 }
async function openCheck(url, name) {
  const opened = await post(url, '/api/workspace/open', { path: repo(name) })
  const page = await browser.newPage(wide)
  await page.goto(url + '/#/p/' + opened.repo.id + '/overview/check'); await page.waitForTimeout(1200)
  // Each step shows at least 600 ms, and the finished list holds before the results (16 Dec 11:32)
  await page.evaluate(() => {
    const seen = window.__steps = {}
    const look = () => document.querySelectorAll('.ws-steps > span').forEach((pill, i) => {
      const at = seen[i] ??= {}
      if (pill.className === 'n' && at.n === undefined) at.n = performance.now()
      if (pill.className === 'd' && at.d === undefined) at.d = performance.now()
    })
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
  })
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await page.getByRole('button', { name: 'Check again' }).waitFor({ timeout: 30000 })
  const shown = await page.evaluate(() => ({ steps: Object.values(window.__steps), end: performance.now() }))
  const short = shown.steps.filter(step => step.n === undefined || step.d === undefined || step.d - step.n < 580)
  if (!shown.steps.length || short.length) failures.push(name + ': a Check step showed under 600 ms (' + JSON.stringify(shown.steps.map(step => step.n !== undefined && step.d !== undefined ? Math.round(step.d - step.n) : null)) + ')')
  const last = Math.max(...shown.steps.map(step => step.d ?? 0))
  if (shown.end - last < 1400) failures.push(name + ': the results came ' + Math.round(shown.end - last) + ' ms after the last step, not after the hold')
  await page.waitForTimeout(400)
  return page
}
const headLine = page => page.locator('.d-ph p').first().innerText().then(t => t.replace(/\u00a0/g, ' ').trim())
const expect = (ok, what) => { if (!ok) failures.push(what) }

try {
  const url = await serve()
  // sc-check-many: Check again and Fix all in the header, the count of findings and places
  const page = await openCheck(url, 'many')
  const fixAll = page.getByRole('button', { name: 'Fix all', exact: true })
  expect(await fixAll.isVisible() && await fixAll.isEnabled(), 'sc-check-many: no Fix all in Check’s header')
  const line = await headLine(page)
  const total = Number(/^(\d+) findings?/.exec(line)?.[1] ?? 0)
  expect(total >= 3, 'sc-check-many: expected several findings, got “' + line + '”')
  expect(/ · [\d,]+ places? · checked /.test(line), 'sc-check-many: the line counts places (' + line + ')')
  const areas = await page.locator('.ckf [role="tab"]').allInnerTexts()
  await showConversation(page)
  const said = (await page.locator('.d-turn .d-ans').last().innerText()).trim()
  expect(said === total + ' findings, listed on the right, covering ' + /([\d,]+) places?/.exec(line)[1] + ' places in the code. Fix all drafts one change for every finding shown; pick an area first to fix only that one.', 'sc-check-many: Declar says “' + said + '”')

  // sc-check-many-fixed: the change opens on the right, Pending, a row per area and the type scale left for you
  await fixAll.click()
  await page.locator('.d-ph h1', { hasText: /^Fix \d+ findings?$/ }).waitFor({ timeout: 15000 })
  const fixed = Number(/^Fix (\d+)/.exec(await page.locator('.d-ph h1').innerText())[1])
  expect(fixed > 0 && fixed < total, 'sc-check-many-fixed: the change fixes all but the type scale (' + fixed + ' of ' + total + ')')
  const status = await headLine(page)
  expect(/^Pending · .*lines? of code · by Declar, just now$/.test(status), 'sc-check-many-fixed: status line reads “' + status + '”')
  const rows = await page.locator('.blk .pfl .pf b').allInnerTexts()
  expect(rows.some(r => /^Color · \d+ findings?$/.test(r)), 'sc-check-many-fixed: no Color row (' + rows.join(' | ') + ')')
  const left = page.locator('.blk', { has: page.getByRole('heading', { name: /^Left for you/ }) })
  expect(/font sizes?/.test(await left.innerText().catch(() => '')) && await left.getByRole('button', { name: 'Choose in Check' }).count() > 0, 'sc-fix-all: no “Left for you” row for the type scale (' + rows.join(' | ') + ')')
  await showConversation(page)
  const ask = page.locator('.d-you').last()
  expect((await ask.innerText()).trim() === 'Fix all ' + total + ' findings.', 'sc-check-many-fixed: the sent message reads “' + (await ask.innerText()).trim() + '”')
  const card = page.locator('.d-thread .d-change').last()
  expect((await card.locator('.vline').allInnerTexts()).some(t => /^Color · \d+ values?, \d+ lines?$/.test(t)), 'sc-check-many-fixed: the card has no Color line')
  expect((await card.locator('.cf').innerText()).trim() === 'Pending', 'sc-check-many-fixed: the card reads “' + (await card.locator('.cf').innerText()).trim() + '”')
  const next = await page.locator('.d-next button').allInnerTexts()
  expect(next.join('|') === 'Make a type scale|Keep them for now', 'sc-check-many-fixed: the question’s buttons are “' + next.join('|') + '”')

  // Back on Check: the fixed rows read Review fix, the line counts them, and Fix all is off while the change waits
  await page.goBack(); await page.waitForTimeout(800)
  expect(await page.getByRole('button', { name: 'Review fix' }).count() >= fixed, 'Check: the fixed rows don’t read Review fix')
  expect(new RegExp('· ' + fixed + ' in a pending fix').test(await headLine(page)), 'Check: the line doesn’t count the pending fix (' + await headLine(page) + ')')
  expect(await fixAll.isDisabled(), 'Check: Fix all is on while its change is pending')

  // sc-check-many-change, -applied: Applied · version 2, then Check finds only the type scale
  await page.getByRole('button', { name: 'Review fix' }).first().click(); await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Apply change' }).click()
  await page.getByRole('button', { name: 'Revert' }).waitFor({ timeout: 15000 })
  expect(/^Applied · version 2 · by you, just now$/.test(await headLine(page)), 'sc-check-many-change: the line reads “' + await headLine(page) + '”')
  await page.goBack(); await page.waitForTimeout(800)
  // Stop during a Check sent as a message (coordinator 16 Dec 12:45): the pacing ends, the turn reads Stopped., the page keeps
  // its last results
  {
    const before = await headLine(page)
    await page.getByRole('button', { name: 'Check again' }).click()
    await page.locator('.d-thread .d-status-line').waitFor({ timeout: 3000 })
    await page.waitForTimeout(300)
    const clicked = Date.now()
    await page.locator('.d-comp').getByRole('button', { name: 'Stop' }).click()
    await page.locator('.d-thread .d-status-line').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {})
    const took = Date.now() - clicked
    await page.waitForTimeout(500)
    const stopped = { took, turn: (await page.locator('.d-thread .d-turn').last().innerText()).trim(), line: await headLine(page), stop: await page.locator('.d-comp').getByRole('button', { name: 'Stop' }).count() }
    expect(took < 1500 && /Stopped\.$/.test(stopped.turn) && stopped.line === before && stopped.stop === 0, 'Stop during Check: ' + JSON.stringify({ ...stopped, before }))
  }
  // Check again is sent as a typed message is (16 Dec 12:34): his bubble first, then Declar's turn with the paced steps
  // in its status line and Stop in the composer, then the answer in the same Check conversation
  {
    const youBefore = await page.locator('.d-thread .d-you').count()
    await page.getByRole('button', { name: 'Check again' }).click()
    const line = page.locator('.d-thread .d-status-line')
    const seen = await line.waitFor({ timeout: 3000 }).then(() => true, () => false)
    const during = seen ? { you: (await page.locator('.d-thread .d-you').last().innerText()).trim(), more: await page.locator('.d-thread .d-you').count() > youBefore,
      stop: await page.locator('.d-comp').getByRole('button', { name: 'Stop' }).isVisible(), status: await page.waitForTimeout(500).then(() => line.innerText()).then(t => t.trim(), () => '') } : null
    expect(!!during && during.you === 'Check the system.' && during.more && during.stop && during.status !== 'Working',
      'Check again as a sent message: while it runs ' + JSON.stringify(during))
    await line.waitFor({ state: 'detached', timeout: 30000 })
    const answer = (await page.locator('.d-thread .d-turn .d-ans').last().innerText()).trim()
    expect(answer.length > 0 && (await page.locator('.d-thread .d-you').last().innerText()).trim() === 'Check the system.', 'Check again: no answer after the sent message')
  }
  await page.getByRole('button', { name: 'Check again' }).waitFor({ timeout: 30000 }); await page.waitForTimeout(600)
  const after = await headLine(page)
  expect(/^1 finding · checked .* on version 2$/.test(after), 'sc-check-many-applied: the line reads “' + after + '”')
  // One "Check the system" conversation for the project: Check again adds its ask and answer to it (design 16 Dec 12:30)
  {
    const checks = await page.evaluate(async () => { const id = /\/p\/([^/]+)/.exec(location.hash)[1]; const r = await fetch('/api/workspace/' + id + '/threads'); return r.json() }).catch(() => null)
    const list = Array.isArray(checks) ? checks : checks?.threads || []
    const mine = list.filter(t => t.title === 'Check the system')
    const asks = mine[0]?.messages?.filter(m => m.role === 'user' && m.text === 'Check the system.').length
    expect(mine.length === 1 && asks >= 2, 'Check again: ' + mine.length + ' Check conversations, ' + asks + ' asks in the first')
  }

  // sc-check-type-scale, -applied: Make a type scale from the question, its change, then Applied · version 3
  await showConversation(page)
  await page.locator('.d-next button', { hasText: 'Make a type scale' }).last().click()
  await page.locator('.d-ph h1', { hasText: /^Make a type scale of \d+ font sizes?$/ }).waitFor({ timeout: 15000 })
  const sizes = Number(/of (\d+)/.exec(await page.locator('.d-ph h1').innerText())[1])
  await showConversation(page)
  const asked = (await page.locator('.d-you').last().innerText()).trim()
  expect(asked === 'Make a type scale.', 'sc-check-type-scale: the sent message reads “' + asked + '”')
  const drafted = (await page.locator('.d-turn .d-ans').last().innerText()).trim()
  expect(drafted === 'Drafted the type scale: ' + sizes + ' font sizes become tokens in Typography, and each place in the code reads its token. It’s one change on the right.', 'sc-check-type-scale: Declar says “' + drafted + '”')
  const scaleCard = page.locator('.d-thread .d-change').last()
  const scaleHead = (await scaleCard.locator('.ch').innerText()).replace(/\s+/g, ' ').trim()
  expect(new RegExp('^Make a type scale of ' + sizes + ' font sizes ' + sizes + ' tokens, \\d+ lines?$').test(scaleHead), 'sc-check-type-scale: the card head reads “' + scaleHead + '”')
  const scaleLines = await scaleCard.locator('.vline').allInnerTexts()
  expect(scaleLines.length === 1 && new RegExp('^Typography · ' + sizes + ' tokens, \\d+ lines? in \\d+ files?$').test(scaleLines[0]), 'sc-check-type-scale: the card lines read ' + JSON.stringify(scaleLines))
  const scaleStatus = await headLine(page)
  expect(new RegExp('^Pending · ' + sizes + ' tokens, \\d+ lines? of code · by Declar, just now$').test(scaleStatus), 'sc-check-type-scale: the status reads “' + scaleStatus + '”')
  const scaleRows = await page.locator('.blk .pfl .pf b').allInnerTexts()
  expect(scaleRows.length === 2 && scaleRows[0] === sizes + ' new tokens in Typography' && /^\d+ lines? in \d+ files?$/.test(scaleRows[1]), 'sc-check-type-scale: the rows read ' + JSON.stringify(scaleRows))
  expect(!(await page.locator('main .cmp').count()), 'sc-check-type-scale: the page draws a Now/After stage')
  await page.getByRole('button', { name: 'Apply change' }).click()
  await page.getByRole('button', { name: 'Revert' }).waitFor({ timeout: 15000 })
  expect(await headLine(page) === 'Applied · version 3 · by you, just now', 'sc-check-type-scale-applied: the line reads “' + await headLine(page) + '”')

  // sc-check-clean: no findings, the empty state, and no Fix all
  await page.goBack(); await page.waitForTimeout(800)
  await page.getByRole('button', { name: 'Check again' }).click(); await page.waitForTimeout(400)
  await page.getByRole('button', { name: 'Check again' }).waitFor({ timeout: 30000 }); await page.waitForTimeout(600)
  const clean = await headLine(page)
  expect(clean === 'No findings · checked just now on version 3', 'sc-check-clean: the line reads “' + clean + '”')
  expect(!(await page.getByRole('button', { name: 'Fix all', exact: true }).count()), 'sc-check-clean: Fix all shows with nothing to fix')
  expect(/^Nothing found in /.test((await page.locator('.body').first().innerText()).trim()), 'sc-check-clean: no “Nothing found in …” line')
  await page.close()

  // sc-check-many-color, -color-fixed: an area picked, Fix all covers it alone, and Declar offers the rest
  if (areas.some(a => a.startsWith('Color'))) {
    const color = await openCheck(url, 'color')
    await color.getByRole('tab', { name: /^Color/ }).click()
    await color.getByRole('button', { name: 'Fix all', exact: true }).click()
    await color.locator('.d-ph h1', { hasText: /^Fix \d+ Color findings?$/ }).waitFor({ timeout: 15000 })
    const n = Number(/^Fix (\d+)/.exec(await color.locator('.d-ph h1').innerText())[1])
    const sub = await color.locator('.blk h2 small').innerText()
    expect(new RegExp('^' + n + ' findings? · \\d+ lines? in \\d+ files?$').test(sub.trim()), 'sc-check-many-color-fixed: What changes reads “' + sub + '”')
    await showConversation(color)
    const other = await color.locator('.d-next button').allInnerTexts()
    expect(other.length === 1 && new RegExp('^Fix the other ' + (total - n) + ' findings?$').test(other[0]), 'sc-check-many-color-fixed: the next step is “' + other.join('|') + '”')
    // Keep them for now is an answer (D108; design 16 Dec 12:30): it is sent, Declar says one line, no buttons, the change stays Pending
    await color.locator('.d-next button').first().click(); await color.waitForTimeout(1500)
    await showConversation(color)
    await color.locator('.d-next button', { hasText: 'Keep them for now' }).last().click(); await color.waitForTimeout(1200)
    const kept = { you: (await color.locator('.d-you').last().innerText()).trim(), said: (await color.locator('.d-turn .d-ans').last().innerText()).trim(), next: await color.locator('.d-next button').count() }
    expect(kept.you === 'Keep them for now.' && kept.said === 'The font sizes stay as they are. Check still lists them, so you can make a type scale later.' && kept.next === 0,
      'sc-check-many-fixed, Keep them for now: ' + JSON.stringify(kept))
    expect((await color.locator('.d-thread .d-change .cf').last().innerText()).trim().endsWith('Pending'), 'Keep them for now: the change no longer reads Pending')
    await color.close()
  } else failures.push('sc-check-many: no Color filter (' + areas.join(' | ') + ')')

  // sc-check-readable-running, -readable-change: Make it readable asks Declar, whose one-token change opens as a plain change page
  {
    const opened = await post(url, '/api/workspace/open', { path: readableRepo('readable') })
    const read = await browser.newPage(wide)
    await read.goto(url + '/#/p/' + opened.repo.id + '/overview/check'); await read.waitForTimeout(1200)
    await read.getByRole('button', { name: 'Check', exact: true }).click()
    await read.getByRole('button', { name: 'Check again' }).waitFor({ timeout: 30000 }); await read.waitForTimeout(400)
    // The row says it in plain words, the token by its name in the sub (20 Dec)
    const row = read.locator('.ckl .pf', { hasText: 'ink-subtle' }).first()
    await row.getByRole('button', { name: 'Ask Declar to fix' }).click()
    await showConversation(read)
    // The message's words; tokens it carries show as chips before them (build questions 15 Dec 23:20)
    const ask = (await read.locator('.d-you').last().evaluate(e => { const c = e.cloneNode(true); c.querySelectorAll('.d-tk').forEach(t => t.remove()); return c.textContent })).trim()
    expect(/^Make ink\.subtle readable: ink\.subtle too low (on \d+ surfaces )?in Light, [\d. to]+, text needs 4\.5\. No step on its scale passes on every surface\.$/.test(ask), 'sc-check-readable-running: the sent message reads “' + ask + '”')
    // While Declar's agent works, Check waits as Send does, with the composer's busy line (coordinator 16 Dec 12:45)
    const again = read.getByRole('button', { name: 'Check again' })
    const waits = { disabled: await again.isDisabled().catch(() => null), title: await again.getAttribute('title').catch(() => null) }
    expect(waits.disabled === true && waits.title === 'Declar is still working here. Send opens when it ends.', 'Check while Declar works: ' + JSON.stringify(waits))
    await read.getByRole('button', { name: 'Stop' }).waitFor({ state: 'detached', timeout: 30000 })
    await read.locator('.d-ph h1', { hasText: 'ink.subtle readable in Light' }).waitFor({ timeout: 15000 }).catch(() => {})
    const title = await read.locator('.d-ph h1').innerText().catch(() => '')
    expect(title === 'ink.subtle readable in Light', 'sc-check-readable-change: the change page is “' + title + '”')
    const status = await headLine(read)
    expect(status === 'Pending · 1 token · by Declar, just now', 'sc-check-readable-change: the status reads “' + status + '”')
    expect(await read.getByRole('button', { name: 'Apply change' }).isVisible(), 'sc-check-readable-change: no Apply change on the page')
    const card = read.locator('.d-thread .d-change').last()
    expect((await card.locator('.cf').innerText().catch(() => '')).trim().endsWith('Pending'), 'sc-check-readable-change: the card doesn’t read Pending')
    await read.close()
  }

  // sc-phone-check (approved 16 Dec 13:45): at 390 the head has no actions; Check again (a third) and Fix all (primary, two
  // thirds) sit in the bottom bar; the clean line drops under the filter; findings are the phone rows with no caret; Check
  // again goes through the composer's send, and the Conversation tab opens on his message
  {
    const opened = await post(url, '/api/workspace/open', { path: repo('phone') })
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, fixed: true })
    await phone.goto(url + '/#/p/' + opened.repo.id + '/overview/check'); await phone.waitForTimeout(1200)
    const first = phone.locator('.d-cbar').getByRole('button', { name: 'Check', exact: true })
    const firstOk = await first.isVisible().catch(() => false)
    expect(firstOk, 'sc-phone-check: no Check in the bottom bar before the first run')
    if (firstOk) {
      await first.click()
      await phone.locator('.d-cbar').getByRole('button', { name: 'Check again' }).waitFor({ timeout: 30000 }).catch(() => {})
      await phone.getByRole('tab', { name: 'Page' }).click().catch(() => {}); await phone.waitForTimeout(600)
    }
    const look = await phone.evaluate(() => {
      const bar = document.querySelector('.d-cbar'), btns = bar ? [...bar.querySelectorAll('button')] : []
      const seg = document.querySelector('.ckf .d-seg2')?.getBoundingClientRect(), clean = document.querySelector('.ckf .ckc')?.getBoundingClientRect()
      const row = document.querySelector('.ckl .pf'), small = row?.querySelector('small'), cv = row?.querySelector('.cv')
      return { head: [...document.querySelectorAll('.d-ph .acts button')].filter(b => b.getBoundingClientRect().width > 0).length,
        bar: btns.map(b => b.textContent.trim() + (b.classList.contains('primary') ? ' (primary)' : '')), wide: btns.map(b => Math.round(b.getBoundingClientRect().width)),
        under: !!seg && !!clean && clean.top >= seg.bottom, rows: !!document.querySelector('.ckl.ovn'), small: !!small && getComputedStyle(small).display !== 'none',
        caret: !!cv && getComputedStyle(cv).display !== 'none', fits: !!bar && bar.getBoundingClientRect().bottom <= innerHeight }
    })
    expect(look.head === 0 && JSON.stringify(look.bar) === JSON.stringify(['Check again', 'Fix all (primary)']) && look.wide.length === 2 && Math.abs(look.wide[1] / look.wide[0] - 2) < 0.25
      && look.under && look.rows && look.small && !look.caret && look.fits, 'sc-phone-check: ' + JSON.stringify(look))
    if (process.env.E2E_SHOTS) await phone.screenshot({ path: process.env.E2E_SHOTS + '/app-phone-check.png' })
    await phone.locator('.d-cbar').getByRole('button', { name: 'Check again' }).click().catch(() => {})
    const sent = await phone.locator('.d-thread .d-you', { hasText: 'Check the system.' }).last().isVisible({ timeout: 3000 }).catch(() => false)
    expect(sent, 'sc-phone-check: Check again doesn’t open the conversation on his message')
    // The first reply says where the results are on a phone; from there Fix all opens its change, and Apply change applies it
    await phone.locator('.d-thread .d-status-line').waitFor({ state: 'detached', timeout: 30000 }).catch(() => {}); await phone.waitForTimeout(600)
    const told = (await phone.locator('.d-turn .d-ans').first().innerText().catch(() => '')).trim(), toPage = async () => { await phone.getByRole('tab', { name: 'Page' }).click(); await phone.waitForTimeout(600) }
    expect(/^\d+ findings, listed under Page, /.test(told), 'sc-phone-check: Declar says “' + told + '”')
    await toPage(); await phone.locator('.d-cbar').getByRole('button', { name: 'Fix all' }).click(); await phone.waitForTimeout(2500)
    await toPage()
    const fix = (await phone.locator('.d-ph h1').innerText().catch(() => '')).trim(), apply = phone.locator('.d-cbar').getByRole('button', { name: 'Apply change' })
    expect(/^Fix \d+ findings?$/.test(fix) && await apply.isVisible(), 'sc-phone-check: Fix all opens “' + fix + '”, Apply change ' + (await apply.isVisible() ? 'shows' : 'is missing'))
    await apply.click({ timeout: 5000 }).catch(() => {}); await phone.waitForTimeout(1500); await toPage()
    expect(/^Applied · version 2 · /.test(await headLine(phone)), 'sc-phone-check: after Apply change the line reads “' + await headLine(phone) + '”')
    await phone.close()
  }

  // sc-check-typed-colors, -only, sc-check-clean-tailwind: colors typed in classes again and again, and Tailwind's own, are said after the
  // findings and never counted; with no findings left the page's line and the corner say them. Clean up names what it can, and the
  // colors it leaves stop counting once it is applied
  for (const kind of ['findings', 'only', 'tailwind']) {
    const path = repo('names-' + kind), lime = '  <p className="bg-[#9BDF26]">a</p>\n'.repeat(3), dark = '  <p className="text-[#191919]">b</p>\n'.repeat(5)
    mkdirSync(join(path, 'node_modules/tailwindcss'), { recursive: true })
    writeFileSync(join(path, 'node_modules/tailwindcss/theme.css'), '@theme default {\n  --color-green-500: #00c950;\n}\n'); writeFileSync(join(path, '.gitignore'), 'node_modules\n')
    writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'names', devDependencies: { tailwindcss: '^4.1.0' } }))
    writeFileSync(join(path, 'src/tokens.css'), '@import "tailwindcss";\n:root {\n  --surface-canvas: #f8f7f4;\n  --surface-panel: #ffffff;\n  --ink-primary: #1d211f;\n  --action-primary: #304ee2;\n}\n.used { background: var(--surface-canvas); border-color: var(--surface-panel); color: var(--ink-primary); fill: var(--action-primary); }\n')
    if (kind !== 'findings') writeFileSync(join(path, 'src/app.css'), '')
    writeFileSync(join(path, 'src/page.tsx'), 'import "./tokens.css"\nimport "./app.css"\nexport default () => <main>\n' + (kind === 'tailwind' ? '' : lime + dark) + '  <p className="bg-green-500">c</p>\n</main>\n')
    execFileSync('git', ['add', '-A'], { cwd: path }); execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'app'], { cwd: path })
    const id = (await post(url, '/api/workspace/open', { path })).repo.id, page = await browser.newPage({ viewport: { width: 1440, height: 900 }, fixed: true })
    await page.goto(url + '/#/p/' + id + '/overview/check'); await page.waitForTimeout(1200)
    await page.getByRole('button', { name: 'Check', exact: true }).click(); await page.getByRole('button', { name: 'Check again' }).waitFor({ timeout: 30000 }); await page.waitForTimeout(600)
    const flat = t => t.replace(/\s+/g, ' ').trim(), rows = async () => (await page.locator('.ckl .pf').allInnerTexts()).map(flat), corner = async () => flat(await page.locator('.fb .fr').innerText())
    const typed = '2 colors have no name Typed by hand again and again, like #191919 in 5 places Clean up', own = '1 Tailwind color isn’t in your system green-500 Open Color'
    const got = await rows(), head = await headLine(page), reply = flat(await page.locator('.d-turn .d-ans').last().innerText()), nexts = await page.locator('.d-turn').last().locator('.d-next button').allInnerTexts()
    expect(JSON.stringify(got.slice(kind === 'tailwind' ? -1 : -2)) === JSON.stringify(kind === 'tailwind' ? [own] : [typed, own]), kind + ': the rows after the findings are ' + JSON.stringify(got))
    expect((kind === 'tailwind') === !reply.includes('2 colors in your app have no name yet. They’re typed by hand again and again, like #191919 in 5 places.') && reply.endsWith('Your app also uses 1 of Tailwind’s own colors, green-500, that isn’t in your system.'), kind + ': the reply reads ' + reply)
    expect(nexts.at(-1)?.trim() === (kind === 'tailwind' ? 'Open Color' : 'Clean up colors'), kind + ': the next steps are ' + nexts.join('|'))
    const count = kind === 'only' ? '2 colors with no name' : kind === 'tailwind' ? 'No findings' : head.split(' · ')[0]
    expect(head.startsWith(count + ' · ') && await corner() === count && (kind !== 'findings' || /^\d+ findings?$/.test(count)), kind + ': the line reads “' + head + '”, the corner “' + await corner() + '”')
    expect(!await page.locator('.ck use, .ckl ~ .em, .body .d-empty').count() && (kind !== 'findings' || !(await page.locator('.ckc').innerText().catch(() => '')).includes('Color')), kind + ': an empty state, or Color called clean')
    for (const width of [1440, 768, 390, 360]) {
      await page.setViewportSize({ width, height: width < 500 ? 844 : 1000 }); await page.waitForTimeout(500)
      if (width < 500) await page.getByRole('tab', { name: 'Page' }).click().catch(() => {})
      await page.waitForTimeout(300)
      const cut = await page.evaluate(() => [...document.querySelectorAll('.ckl .pf b, .ckl .pf small, .ckl .pf .d-btn, .d-ph p, .fb .ck')].filter(el => el.getBoundingClientRect().width > 0 && (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline' || el.getBoundingClientRect().right > innerWidth || el.matches('.pf b') && (/Tailwind|no name/.test(el.textContent) && el.scrollHeight > el.clientHeight + 1 || el.offsetHeight > 2.2 * parseFloat(getComputedStyle(el).lineHeight) || el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflow !== 'hidden' || el.getBoundingClientRect().bottom > el.nextElementSibling.getBoundingClientRect().top + 2))).map(el => el.textContent))
      expect(!cut.length && !await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), kind + ' at ' + width + ': cut ' + JSON.stringify(cut))
      if (process.env.E2E_SHOTS) await page.screenshot({ path: process.env.E2E_SHOTS + '/app-check-names-' + kind + '-' + width + '.png' })
      if (kind === 'only') {
        await page.goto(url + '/#/p/' + id + '/color'); await page.waitForTimeout(700); expect(await corner() === '2 colors with no name' || width < 500 && await corner() === '2', 'Color’s corner at ' + width + ' reads ' + await corner())
        if (process.env.E2E_SHOTS) await page.screenshot({ path: process.env.E2E_SHOTS + '/app-check-names-color-' + width + '.png' })
        await page.goto(url + '/#/p/' + id + '/overview/check'); await page.waitForTimeout(700)
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(400)
    if (kind === 'only') {
      await page.locator('.ckl').getByRole('button', { name: 'Clean up' }).click()
      const review = page.locator('.d-thread').getByRole('button', { name: /^Review/ }).last(); await review.waitFor({ timeout: 30000 })
      expect((await page.locator('.d-you').last().innerText()).trim() === 'Clean up my colors.', 'Clean up sends ' + await page.locator('.d-you').last().innerText())
      expect((await rows()).includes(typed) || !(await rows()).length, 'a cleanup that waits for review changed the count')
      await review.click(); await page.waitForTimeout(800); await page.getByRole('button', { name: 'Apply change' }).first().click(); await page.waitForTimeout(2500)
      await page.goto(url + '/#/p/' + id + '/overview/check'); await page.waitForTimeout(1500)
      expect(await corner() === 'No findings' && (await headLine(page)).startsWith('No findings · '), 'after the cleanup the corner reads “' + await corner() + '”, the line “' + await headLine(page) + '”')
      if (process.env.E2E_SHOTS) await page.screenshot({ path: process.env.E2E_SHOTS + '/app-check-names-after.png' })
    }
    await page.close()
  }

  // A project from an older build (16 Dec 13:01): a one-ask "Check the system" conversation for every Check folds into
  // one on load; the conversation menu fits the window and scrolls; a short message is never cut off
  {
    const opened = await post(url, '/api/workspace/open', { path: readableRepo('older') })
    const at = i => new Date(Date.UTC(2026, 11, 16, 11, 0, i)).toISOString()
    const one = i => ({ id: '00000000-0000-4000-8000-' + String(i).padStart(12, '0'), title: 'Check the system', provider: 'claude', created: at(i), messages: [{ role: 'user', text: 'Check the system.' }, { role: 'assistant', text: 'Pass ' + i + '.' }] })
    const others = Array.from({ length: 30 }, (_, i) => ({ id: '10000000-0000-4000-8000-' + String(i).padStart(12, '0'), title: 'Colors ' + i, provider: 'claude', created: at(100 + i), messages: [{ role: 'user', text: 'Hi.' }] }))
    mkdirSync(join(dataOf.get(url), 'workspaces', opened.repo.id), { recursive: true })
    writeFileSync(join(dataOf.get(url), 'workspaces', opened.repo.id, 'threads.json'), JSON.stringify([...Array.from({ length: 23 }, (_, i) => one(i)), ...others]))
    const old = await browser.newPage(wide)
    await old.goto(url + '/#/p/' + opened.repo.id + '/overview'); await old.waitForTimeout(1500)
    await old.getByRole('button', { name: 'Conversations' }).click(); await old.waitForTimeout(400)
    const menu = old.locator('.d-menu.hist')
    const rows = await menu.locator('.r b').allInnerTexts()
    expect(rows.filter(t => t === 'Check the system').length === 1, 'older project: ' + rows.filter(t => t === 'Check the system').length + ' Check conversations in the menu')
    const box = await menu.boundingBox()
    const fits = await menu.evaluate(el => ({ scrolls: el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === 'auto', bottom: el.getBoundingClientRect().bottom, height: innerHeight }))
    expect(box && fits.bottom <= fits.height && fits.scrolls, 'the conversation menu runs past the window: ' + JSON.stringify(fits))
    await menu.locator('.r', { hasText: 'Check the system' }).first().click(); await old.waitForTimeout(500)
    const bubble = old.locator('.d-thread .d-you').first()
    const cut = await bubble.evaluate(el => ({ text: el.innerText, cut: el.scrollWidth > el.clientWidth + 1 || getComputedStyle(el).textOverflow === 'ellipsis' }))
    expect(cut.text.trim() === 'Check the system.' && !cut.cut && (await old.locator('.d-thread .d-turn .d-ans').count()) === 23, 'the folded Check conversation: ' + JSON.stringify(cut))
    await old.close()
  }
} finally {
  await browser.close()
  for (const server of servers) server.kill()
}
if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
console.log('Check, Fix all: one change for every finding shown, a row per area and the type scale left for you; Review fix and Fix all off while it waits; applied, one finding; the type scale, then clean; one area, then the other findings')
