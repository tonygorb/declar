// Long names everywhere a name shows (coordinator 16 Dec 13:30, after third long-name clip): a project in a long
// folder with a long system name, long token names, long conversation titles and file names, a long person's name. At 1440
// and 390, the main pages, menus and dialogs: no text runs past its box unless it is cut with an ellipsis.
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-names-')))
const home = join(temp, 'home'), data = join(temp, 'data')
const long = 'Supercalifragilisticexpialidocious_Design_System_Workspace_With_An_Unreasonably_Long_Name'
const file = 'Gemini_Generated_Image_k3j2h1g4f5d6s7a8q9w0e1r2t3y4u5i6o7p8a9s0d1f2g3h4j5k6l7.jpeg'
const person = 'Maximiliana Konstantinopoulou-Vanderbilt-Ramaswamy'
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const color = (light, dark) => ({ type: 'color', value: hex(light), modes: { Dark: hex(dark) }, description: '' })

const path = join(home, 'Projects', 'clients', 'a-very-long-client-folder-name-for-the-sweep', long)
mkdirSync(join(path, '.declar'), { recursive: true }); mkdirSync(join(path, 'src'), { recursive: true })
execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
const tokens = {
  'surface.canvas': color('#F8F7F4', '#1B1E1C'), 'surface.panel': color('#FFFFFF', '#232824'), 'ink.primary': color('#1D211F', '#F2F3EC'),
  'action.primary.background.hover.pressed.with.an.extremely.long.token.name.that.never.ends': color('#304EE2', '#8EA2FF'),
  ['color.brand.' + long.toLowerCase()]: color('#7A3EE2', '#B79BFF'),
  'font.size.heading.display.extra.large.for.marketing.landing.pages.only': { type: 'dimension', value: { value: 48, unit: 'px' }, description: '' }
}
writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name: long.replaceAll('_', ' '), description: 'A system with very long names everywhere, to check nothing clips.', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens }))
writeFileSync(join(path, 'src/app.css'), '.page { background: #f8f7f4; color: #1d211f; }\n')
execFileSync('git', ['add', '.'], { cwd: path }); execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'start'], { cwd: path })

mkdirSync(data, { recursive: true })
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: person, initials: 'MK', provider: 'claude' }, recent: [], onboarded: true }))
const port = await freePort(), url = 'http://127.0.0.1:' + port
const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: home, env, stdio: 'ignore' })
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
const post = (p, body) => fetch(url + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
const opened = await post('/api/workspace/open', { path })
const id = opened.repo.id
mkdirSync(join(data, 'workspaces', id), { recursive: true })
const at = i => new Date(Date.UTC(2026, 11, 16, 11, 0, i)).toISOString()
writeFileSync(join(data, 'workspaces', id, 'threads.json'), JSON.stringify([
  { id: '00000000-0000-4000-8000-000000000001', title: 'Start from ' + file, provider: 'claude', created: at(1), messages: [{ role: 'user', text: 'Start from ' + file, attached: [file] }, { role: 'assistant', text: 'Read ' + file + '.' }] },
  { id: '00000000-0000-4000-8000-000000000002', title: 'Make action.primary.background.hover.pressed.with.an.extremely.long.token.name.that.never.ends readable', provider: 'claude', created: at(2), messages: [{ role: 'user', text: 'Make action.primary.background.hover.pressed.with.an.extremely.long.token.name.that.never.ends readable' }, { role: 'assistant', text: 'Done.' }] }
]))

// Needs you rows (16 Dec 15:25): a contrast finding whose fix is a long sentence, and a duplicate whose action names a long
// token. Each row stays one line: the button carries the short action (Ask Declar to fix for contrast), the title ellipsizes.
const longToken = 'action.primary.background.hover.pressed.with.an.extremely.long.token.name.that.never.ends'
execFileSync(process.execPath, ['--input-type=module', '-e', `
  const s = await import(process.argv[1]); const c = await import(process.argv[2]); const r = s.getRepo(process.argv[3]); const t = process.argv[4]
  const run = c.runCheck(r)
  s.writeData(r, 'check.json', { ...run, findings: [
    { id: 'contrast|' + t, kind: 'contrast', area: 'Contrast', token: t, pairs: [], title: t + ' too low on 3 surfaces in Dark', sub: 'Contrast · 2.1 to 2.9, text needs 4.5',
      action: 'Point ' + t + ' at color.moss.700 in Light, and at color.moss.300 in Dark, so it reads 4.5 or more on every surface' },
    { id: 'contrast|ink.primary', kind: 'contrast', area: 'Contrast', token: 'ink.primary', pairs: [], title: 'ink.primary on surface.panel too low', sub: 'Contrast · 1.0 to 1.4, text needs 4.5', action: 'Point ink.primary at color.moss.700' },
    { id: 'duplicate|ink.primary|' + t, kind: 'duplicate', area: 'Color', token: 'ink.primary', tokens: [t], title: t + ' and ink.primary are the same color', sub: 'Color · 2 tokens, 1 value', action: 'Point ' + t + ' at ink.primary' }] })`,
  join(root, 'server/store.ts'), join(root, 'server/check.ts'), path, longToken], { env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data }, encoding: 'utf8' })
const rows = check => (check ? [...document.querySelectorAll('.pfl.ckl .pfw')] : [...document.querySelectorAll('.ovs')].filter(h => h.textContent === 'Needs you').flatMap(h => [...(h.nextElementSibling?.querySelectorAll('.pfw') ?? [])])).map(row => {
  const lines = el => el ? Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight || '20')) : 0
  const b = row.querySelector('.pf b'), small = row.querySelector('.pf small'), button = row.querySelector('.pf .d-btn')
  // sc-overview, sc-check (16 Dec 16:10): two lines, the meta under the title; the last control (the button, or Check's
  // chevron) sits at the row's right edge, inside its padding
  const pf = row.querySelector('.pf'), inner = pf.getBoundingClientRect().right - parseFloat(getComputedStyle(pf).paddingRight)
  const last = [...pf.children].filter(el => getComputedStyle(el).display !== 'none').at(-1)
  // A chevron's hit area reaches 4 px past it (margin: -4px); its visible edge is the box less that margin
  const edge = last ? Math.abs(last.getBoundingClientRect().right + parseFloat(getComputedStyle(last).marginRight) - inner) : 99
  const twoLine = !!b && !!small && small.getBoundingClientRect().top >= b.getBoundingClientRect().bottom - 1
  return { twoLine, edge, right: last ? Math.round(last.getBoundingClientRect().right) : 0, title: b?.textContent ?? '', titleLines: lines(b), metaLines: lines(small), button: button?.textContent ?? '', buttonLines: lines(button), tip: b?.getAttribute('title') ?? '' }
})
const needsYou = async (page, size, check) => {
  const where = check ? 'Check' : 'Needs you'
  if (process.env.NY_SHOT && !check) for (const scheme of ['light', 'dark']) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, scheme); await page.waitForTimeout(300)
    await page.locator('.ovn').first().screenshot({ path: process.env.NY_SHOT + '-' + size + '-' + scheme + '.png' })
  }
  if (process.env.NY_SHOT) await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const list = await page.evaluate(rows, !!check)
  if (list.length !== 3) found.set(size + ' · ' + where + ' · ' + list.length + ' row(s), not 3', true)
  for (const row of list) {
    // D120 (approved 20 Dec): on a phone a title wraps, up to 2 lines, since touch can't open its tooltip
    const titleMax = parseInt(size) < 600 ? 2 : 1
    if (row.titleLines > titleMax || row.metaLines > 1 || row.buttonLines > 1) found.set(size + ' · ' + where + ' · “' + row.title.slice(0, 40) + '…” wraps (title ' + row.titleLines + ', meta ' + row.metaLines + ', button ' + row.buttonLines + ' lines)', true)
    if (row.tip !== row.title) found.set(size + ' · ' + where + ' · the title has no full-text tooltip', true)
  }
  for (const row of list) if (!row.twoLine) found.set(size + ' · ' + where + ' · “' + row.title.slice(0, 40) + '…” isn’t two lines, title over meta', true)
  for (const row of list) if (row.edge > 1) found.set(size + ' · ' + where + ' · “' + row.title.slice(0, 40) + '…” button is ' + Math.round(row.edge) + 'px from the row’s right edge, not at it as sc-overview draws', true)
  if (new Set(list.map(row => row.right)).size > 1) found.set(size + ' · ' + where + ' · the buttons don’t line up: right edges ' + list.map(row => row.right).join(', '), true)
  for (const contrast of list.filter(row => /too low|too faint/.test(row.title))) if (contrast.button !== 'Ask Declar to fix') found.set(size + ' · ' + where + ' · the contrast button reads “' + contrast.button.slice(0, 60) + '…”, not Ask Declar to fix', true)
}

// Every element with text of its own that runs past its box: clipped with no ellipsis, past the window, or past an ancestor
// that clips. Text in a box that scrolls only sideways is fine.
const sweep = () => {
  const hits = []
  const clips = el => { const s = getComputedStyle(el); return s.overflowX !== 'visible' }
  for (const el of document.querySelectorAll('body *')) {
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue
    const r = el.getBoundingClientRect(), s = getComputedStyle(el)
    if (!r.width || !r.height || s.visibility === 'hidden') continue
    let ellipsis = false, scroller = false, clipper
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const as = getComputedStyle(a)
      if (as.textOverflow === 'ellipsis') ellipsis = true
      // A box that scrolls sideways on purpose (its height doesn't scroll); one that scrolls down and clips sideways counts as a clip
      if (a !== el && (as.overflowX === 'auto' || as.overflowX === 'scroll') && as.overflowY !== 'auto' && as.overflowY !== 'scroll') scroller = true
      // A row of tabs that scrolls sideways with a faded edge (useEdgeCut)
      if (a.hasAttribute('data-cut')) scroller = true
      if (a !== el && !clipper && clips(a)) clipper = a
    }
    if (ellipsis || scroller) continue
    const name = (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : el.tagName.toLowerCase()) + ' “' + el.textContent.trim().slice(0, 40) + '”'
    if (clips(el) && s.overflowX !== 'auto' && s.overflowX !== 'scroll' && el.scrollWidth > el.clientWidth + 1) hits.push(name + ' is clipped')
    else if (r.right > innerWidth + 1 || r.left < -1) hits.push(name + ' runs past the window')
    else if (clipper) { const c = clipper.getBoundingClientRect(); if (r.right > c.right + 1 || r.left < c.left - 1) hits.push(name + ' is cut by its box') }
  }
  return hits
}

const browser = await chromium.launch({ channel: 'chrome' })
const found = new Map()
const visit = async (page, where, size) => { await page.waitForTimeout(700); for (const hit of await page.evaluate(sweep)) { const key = size + ' · ' + where + ' · ' + hit; found.set(key, true) } }
const press = async (page, locator) => { const l = page.locator(locator).first(); if (await l.isVisible().catch(() => false)) { await l.click().catch(() => {}); return true } return false }
try {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const size = w + 'x' + h, phone = w < 768
    const page = await browser.newPage({ viewport: { width: w, height: h } })
    const base = url + '/#/p/' + id + '/'
    for (const place of ['overview', 'color/tokens', 'color/overview', 'color/contrast', 'typography/tokens', 'other', 'changes', 'overview/check', 'color/tokens/action.primary.background.hover.pressed.with.an.extremely.long.token.name.that.never.ends']) {
      await page.goto(base + place); await visit(page, place, size)
      // The findings rows left the Overview for the findings pill (sc-overview-repo, card 20 Dec); Check keeps them
      if (place === 'overview/check') await needsYou(page, size, true)
    }
    // The conversation, its history menu, and the project menu
    await page.goto(base + 'overview'); await page.waitForTimeout(800)
    if (phone) await press(page, 'button:has-text("Conversation")')
    if (await press(page, '[aria-label="Conversations"]')) { await visit(page, 'conversation menu', size); await page.keyboard.press('Escape') }
    await page.goto(base + 'overview'); await page.waitForTimeout(800)
    if (phone) await press(page, 'button:has-text("Conversation")')
    await visit(page, 'conversation', size)
    await page.goto(base + 'overview'); await page.waitForTimeout(800)
    if (await press(page, '[aria-label="Project menu"]')) { await visit(page, 'project menu', size); await page.keyboard.press('Escape') }
    // Search, with every kind of name in its results, and the project's dialogs from its menu
    await page.goto(base + 'overview'); await page.waitForTimeout(800)
    if (await press(page, '[aria-label="Search"]')) { await page.keyboard.type('a'); await visit(page, 'search', size); await page.keyboard.press('Escape') }
    for (const item of ['Rename', 'Export', 'Settings']) {
      await page.goto(base + 'overview'); await page.waitForTimeout(800)
      if (await press(page, '[aria-label="Project menu"]') && await press(page, '.d-menu button:has-text("' + item + '")')) { await visit(page, item + ' dialog', size); await page.keyboard.press('Escape') }
    }
    for (const place of ['#/', '#/projects', '#/library', '#/settings/profile', '#/settings/agents', '#/settings/usage', '#/settings/outside-agents', '#/settings/about']) { await page.goto(url + '/' + place); await visit(page, place, size) }
    await page.goto(url + '/#/'); await page.waitForTimeout(600)
    if (await press(page, '[aria-label="Account"], .d-acct, button:has-text("' + person.slice(0, 10) + '")')) { await visit(page, 'account menu', size); await page.keyboard.press('Escape') }
    await page.close()
  }
} finally { await browser.close(); server.kill() }
if (found.size) { console.error([...found.keys()].join('\n')); process.exit(1) }
console.log('Long names: no text runs past its box at 1440 or 390 on the main pages, menus and settings; Needs you rows stay one line')
