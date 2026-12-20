// 4.14 Project (build questions 16 Dec 21:10, 21:25 FINAL): a Projects card with a pending change shows the status dot alone, and
// Rename from the card's menu edits the name in place, the @atlaskit/inline-edit way: the name already sits in its box, so
// starting and ending a rename moves nothing by even 1px (sc-projects-rename); Enter saves to the card and the sidebar
// (sc-projects-renamed), Esc cancels. Runs the built app (npm run build:local first). Needs Google Chrome. node scripts/e2e-projects.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { conversation, sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-projects-')))
const home = join(temp, 'home')
mkdirSync(home, { recursive: true })
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const color = (light, dark) => ({ type: 'color', value: hex(light), ...(dark ? { modes: { Dark: hex(dark) } } : {}), description: '' })
const ref = key => ({ type: 'color', value: '{' + key + '}', description: '' })
const repo = name => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name: 'rename-me', description: 'Kept.', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': color('#F8F7F4', '#1B1E1C'), 'action.primary': color('#304EE2', '#7C93FF'), 'action.soft': color('#EEF0FF', '#2C3555'), 'action.focus': ref('action.primary'),
    'ink.base': color('#1D211F', '#F2F3EC'), 'ink.a': ref('ink.base'), 'ink.b': ref('ink.base'), 'ink.c': ref('ink.base'), 'ink.d': ref('ink.base'),
    'line.base': color('#DDDDDD', '#333333'), 'line.a': ref('line.base'), 'line.b': ref('line.base') } }))
  return path
}
let step = '', shot
const failures = [], expect = (ok, what) => { if (!ok) failures.push(what) }
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const servers = []
let port = await freePort()
async function serve() {
  // A port a server from an earlier run still holds would answer with that run's code: skip it
  const p = await freePort()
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

try {
  for (const asked of [1440, 390]) {
    const { url, data } = await serve()
    const id = (await post(url, '/api/workspace/open', { path: repo('declar-' + asked) })).repo.id
    await post(url, '/api/workspace/' + id + '/draft', { title: 'Soft action', rationale: 'Softer.', changes: [{ kind: 'token', id: 'action.soft', value: color('#EEF0FF', '#333E66') }] })
    const page = await browser.newPage({ viewport: asked === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
    // Under E2E_SIZE a phone-sized window runs the phone flow: rows have no … menu there, and the layout is the phone's
    const width = page.viewportSize().width < 600 ? 390 : asked
    page.setDefaultTimeout(15000); shot = page
    const at = what => what + ' at ' + width
    await page.goto(url + '/#/projects'); await page.waitForTimeout(1500)
    const card = page.locator('.gcard:not(.new)').first()

    step = 'sc-projects'
    const meta = await card.locator('small').evaluate(s => ({ text: s.textContent, dot: s.querySelector('.d-status') && [s.querySelector('.d-status').textContent, s.querySelector('.d-status').title] }))
    expect(meta.dot && meta.dot[0] === '' && meta.dot[1] === '1 pending change' && !/pending/.test(meta.text), at('sc-projects: the dot alone, ' + JSON.stringify(meta)))

    step = 'sc-projects-rename'
    const boxes = () => card.evaluate(c => [c.querySelector('.gt'), c.querySelector(':scope > b, :scope > input'), c.querySelector(':scope > small')].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(n => Math.round(n * 100) / 100) }))
    const textAt = () => card.evaluate(c => { const e = c.querySelector(':scope > b, :scope > input'); const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return [r.x + parseFloat(s.paddingLeft) + parseFloat(s.borderLeftWidth), r.y + parseFloat(s.paddingTop) + parseFloat(s.borderTopWidth), s.fontSize, s.fontWeight, s.lineHeight] })
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
    const before = await boxes(), beforeText = await textAt()
    await card.getByRole('button', { name: 'More for ' + 'rename-me' }).click()
    await page.locator('.d-menu:not([data-state=closed]) .it', { hasText: 'Rename' }).click()
    const field = card.locator('input.gname')
    await field.waitFor()
    const during = await boxes(), duringText = await textAt()
    expect(same(before, during), at('sc-projects-rename: starting a rename moves nothing, ' + JSON.stringify([before, during])))
    expect(same(beforeText, duringText), at('sc-projects-rename: the name keeps its place and type, ' + JSON.stringify([beforeText, duringText])))
    const sel = await field.evaluate(i => [i.selectionStart, i.selectionEnd, i.value.length, document.activeElement === i, getComputedStyle(i).borderTopColor])
    const ink3 = await page.evaluate(() => { const x = document.createElement('div'); x.style.color = 'var(--ink-3)'; document.body.append(x); const c = getComputedStyle(x).color; x.remove(); return c })
    expect(sel[0] === 0 && sel[1] === sel[2] && sel[3] && sel[4] === ink3, at('sc-projects-rename: focused, the name selected, the border ink-3, ' + JSON.stringify(sel)))
    await page.keyboard.press('Escape')
    await field.waitFor({ state: 'detached' })
    expect(same(before, await boxes()) && (await card.locator(':scope > b').innerText()) === 'rename-me', at('sc-projects-rename: Esc cancels and moves nothing'))

    step = 'sc-projects-renamed'
    await card.click({ button: 'right', position: { x: 40, y: 40 } })
    await page.locator('.d-menu:not([data-state=closed]) .it', { hasText: 'Rename' }).click()
    await field.waitFor()
    await page.keyboard.type('Declar UI'); await page.keyboard.press('Enter')
    await card.locator(':scope > b', { hasText: 'Declar UI' }).waitFor()
    expect(same(before.slice(0, 1), (await boxes()).slice(0, 1)), at('sc-projects-renamed: nothing moves once saved'))
    const saved = JSON.parse(readFileSync(join(home, 'Projects', 'declar-' + asked, '.declar/system.json'), 'utf8'))
    expect(saved.name === 'Declar UI' && saved.description === 'Kept.', at('sc-projects-renamed: system.json has the name and keeps the rest, ' + JSON.stringify([saved.name, saved.description])))
    if (width === 1440) expect(await page.locator('nav').getByText('Declar UI', { exact: true }).count() > 0, at('sc-projects-renamed: the sidebar takes the new name'))

    // sc-project-title-rename, -renamed (QA batch 1, 17 Dec): the Overview title is an inline edit; nothing moves, hover fills it,
    // a click makes the same box the field with the name selected; Enter or a click outside saves, Esc cancels, empty reverts
    step = 'sc-project-title-rename'
    await page.goto(url + '/#/p/' + id); await page.waitForTimeout(1500)
    const title = page.locator('.d-ph h1 [data-ie]')
    await title.waitFor({ timeout: 5000 })
    const tbox = () => title.evaluate(e => { const r = e.getBoundingClientRect(), h = e.closest('h1').getBoundingClientRect(); return [r.x, r.y, r.width, r.height, h.height].map(n => Math.round(n)) })
    const tstyle = () => title.evaluate(e => { const s = getComputedStyle(e); return { bg: s.backgroundColor, ring: s.boxShadow, pad: s.paddingLeft, ml: s.marginLeft } })
    const varColor = name => page.evaluate(n => { const x = document.createElement('div'); x.style.color = 'var(' + n + ')'; document.body.append(x); const c = getComputedStyle(x).color; x.remove(); return c }, name)
    const t0 = await tbox(), s0 = await tstyle()
    expect(s0.pad === '6px' && s0.ml === '-7px' && /inset/.test(s0.ring), at('sc-project-title-rename: the read view is padded 6px, pulled -7px, with an inset ring, ' + JSON.stringify(s0)))
    if (width === 1440) { await title.hover(); await page.waitForTimeout(250); expect((await tstyle()).bg === await varColor('--hover'), at('sc-project-title-rename: hover fills it with --hover, ' + (await tstyle()).bg)) }
    await title.click()
    await page.waitForTimeout(200)
    const editing = await title.evaluate(e => ({ editable: e.isContentEditable, focused: document.activeElement === e, selected: String(getSelection()), text: e.textContent }))
    const s1 = await tstyle()
    expect(editing.editable && editing.focused && editing.selected === editing.text && editing.text === 'Declar UI', at('sc-project-title-rename: a click edits the name with it selected, ' + JSON.stringify(editing)))
    expect(s1.bg === await varColor('--page') && s1.ring.includes(await varColor('--ink-3')), at('sc-project-title-rename: editing is the page fill with an ink-3 ring, ' + JSON.stringify(s1)))
    expect(JSON.stringify(await tbox()) === JSON.stringify(t0), at('sc-project-title-rename: starting the edit moves nothing, ' + JSON.stringify([t0, await tbox()])))
    await page.keyboard.press('Escape'); await page.waitForTimeout(200)
    expect(await title.innerText() === 'Declar UI' && !(await title.evaluate(e => e.isContentEditable)), at('sc-project-title-rename: Esc cancels'))
    step = 'sc-project-title-renamed'
    await title.click(); await page.keyboard.type('Title Name'); await page.keyboard.press('Enter')
    await page.locator('.d-ph h1', { hasText: 'Title Name' }).waitFor({ timeout: 5000 })
    await page.waitForTimeout(800)
    expect(JSON.parse(readFileSync(join(home, 'Projects', 'declar-' + asked, '.declar/system.json'), 'utf8')).name === 'Title Name', at('sc-project-title-renamed: Enter saves the name to system.json'))
    if (width === 1440) expect((await page.locator('.d-wh .pjn').innerText()).trim() === 'Title Name', at('sc-project-title-renamed: the conversation header takes the new name'))
    // A click outside saves too; an empty name puts the old one back
    await title.click(); await page.keyboard.type('Outside Name'); await page.mouse.click(5, page.viewportSize().height - 5)
    await page.locator('.d-ph h1', { hasText: 'Outside Name' }).waitFor({ timeout: 5000 })
    await title.click(); await page.keyboard.press('Backspace'); await page.keyboard.press('Enter'); await page.waitForTimeout(800)
    expect(await title.innerText() === 'Outside Name', at('sc-project-title-renamed: an empty name reverts, ' + await title.innerText()))
    // Conversation header (QA batch 1, sc-phone-ask, sc-conversation-tablet): on touch the history and + are 44x44 targets edge to edge,
    // 20px icons in ink-2, the row 52px; a mouse keeps 28px buttons
    step = 'sc-phone-ask'
    {
      const touch = width === 390 ? await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }) : page
      // Where the window folds the conversation (E2E_SIZE under 1120), open it to measure its header
      if (touch === page) await conversation(page)
      if (touch !== page) { await touch.goto(url + '/#/p/' + id); await touch.waitForTimeout(1500); const tab = touch.getByRole('tab', { name: 'Conversation' }); if (await tab.count()) await tab.click(); await touch.waitForTimeout(500) }
      const head = await touch.locator('.d-wh').first().evaluate(h => { const bs = [...h.querySelectorAll(':scope > .d-ib')].map(b => b.getBoundingClientRect()), icons = [...h.querySelectorAll(':scope > .d-ib .i')].map(i => i.getBoundingClientRect())
        const ink2 = (() => { const x = document.createElement('div'); x.style.color = 'var(--ink-2)'; document.body.append(x); const c = getComputedStyle(x).color; x.remove(); return c })()
        return { h: Math.round(h.getBoundingClientRect().height), buttons: bs.map(b => Math.round(b.width) + 'x' + Math.round(b.height)), icon: icons.map(i => Math.round(i.width)), apart: icons.length > 1 ? Math.round(icons[1].left - icons[0].right) : null,
          color: [...h.querySelectorAll(':scope > .d-ib')].every(b => getComputedStyle(b).color === ink2) } })
      if (width === 390) expect(head.h === 52 && head.buttons.join() === '44x44,44x44' && head.icon.join() === '20,20' && head.apart === 24 && head.color, at('sc-phone-ask: 44px targets on touch, ' + JSON.stringify(head)))
      else expect(head.buttons.join() === '28x28,28x28', at('sc-conversation: a mouse keeps 28px buttons, ' + JSON.stringify(head)))
      if (touch !== page) await touch.close()
    }
    // The name is Declar UI again for the steps after
    await title.click(); await page.keyboard.type('Declar UI'); await page.keyboard.press('Enter'); await page.waitForTimeout(800)
    await page.goto(url + '/#/projects'); await page.waitForTimeout(1200)

    if (width === 1440) {
      // sc-sidebar-rename, -renamed (16 Dec 22:30): the sidebar row becomes the field in place; nothing moves, Enter saves, Esc cancels
      step = 'sc-sidebar-rename'
      await page.goto(url + '/#/projects'); await page.waitForTimeout(1000)
      const row = page.locator('nav .pjs > .pj', { hasText: 'Declar UI' })
      const rowBoxes = () => page.evaluate(() => [...document.querySelectorAll('nav .pjs > .pj, nav .lbl, nav .nv')].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(n => Math.round(n * 10) / 10) }))
      const sideBefore = await rowBoxes(), hashBefore = await page.evaluate(() => location.hash)
      await row.click({ button: 'right' }); await page.locator('.d-menu:not([data-state=closed]) .it', { hasText: 'Rename' }).click()
      const sideField = page.locator('nav .pj.is-ren input')
      await sideField.waitFor({ timeout: 5000 })
      const sideSel = await sideField.evaluate(i => [i.selectionStart, i.selectionEnd, i.value, document.activeElement === i])
      expect(JSON.stringify(sideSel) === JSON.stringify([0, 9, 'Declar UI', true]), at('sc-sidebar-rename: the field focused, the name selected, ' + JSON.stringify(sideSel)))
      expect(same(sideBefore, await rowBoxes()), at('sc-sidebar-rename: starting a rename moves something in the sidebar'))
      expect(await page.evaluate(() => location.hash) === hashBefore, at('sc-sidebar-rename: the page changed'))
      await page.keyboard.press('Escape'); await sideField.waitFor({ state: 'detached' })
      expect(same(sideBefore, await rowBoxes()), at('sc-sidebar-rename: Esc moved something'))
      step = 'sc-sidebar-renamed'
      await row.click({ button: 'right' }); await page.locator('.d-menu:not([data-state=closed]) .it', { hasText: 'Rename' }).click()
      await sideField.waitFor(); await page.keyboard.type('Side Name'); await page.keyboard.press('Enter')
      await page.locator('nav .pjs > .pj', { hasText: 'Side Name' }).waitFor({ timeout: 5000 }).catch(() => failures.push(at('sc-sidebar-renamed: the row doesn’t read Side Name')))
      expect(JSON.parse(readFileSync(join(home, 'Projects', 'declar-' + asked, '.declar/system.json'), 'utf8')).name === 'Side Name', at('sc-sidebar-renamed: system.json has no new name'))
      expect(same(sideBefore, await rowBoxes()) && await page.evaluate(() => location.hash) === hashBefore, at('sc-sidebar-renamed: something moved, or the page changed'))
      // sc-sidebar-export (22:30): Export… opens the dialog over the page you're on, no navigation
      step = 'sc-sidebar-export'
      await page.locator('nav .pjs > .pj', { hasText: 'Side Name' }).click({ button: 'right' }); await page.locator('.d-menu:not([data-state=closed]) .it', { hasText: 'Export…' }).click()
      await page.locator('[role="dialog"]').getByText('Export', { exact: false }).first().waitFor({ timeout: 5000 }).catch(() => failures.push(at('sc-sidebar-export: no Export dialog')))
      expect(await page.evaluate(() => location.hash) === hashBefore, at('sc-sidebar-export: Export… left the page, ' + await page.evaluate(() => location.hash)))
      await page.keyboard.press('Escape')
      // sc-sidebar-settings (23:55): Project settings opens sc-properties over Home or Projects, as Export does; Cancel stays put
      step = 'sc-sidebar-settings'
      for (const [where, hash, sel] of [['Home', '#/', '.home'], ['Projects', '#/projects', '.ppage']]) {
        await page.goto(url + '/' + hash); await page.waitForTimeout(1000)
        const from = await page.evaluate(() => location.hash)
        await page.locator('nav .pjs > .pj', { hasText: 'Side Name' }).click({ button: 'right' }); await page.locator('.d-menu:not([data-state=closed]) .it', { hasText: 'Project settings' }).click()
        const sheet = page.locator('[role="dialog"]', { hasText: 'Contrast' })
        await sheet.waitFor({ timeout: 5000 }).catch(() => failures.push(at('sc-sidebar-settings: no Project settings over ' + where)))
        expect(await page.evaluate(() => location.hash) === from && await page.locator(sel).count() === 1, at('sc-sidebar-settings: opening it left ' + where + ', ' + await page.evaluate(() => location.hash)))
        await sheet.getByRole('button', { name: 'Cancel' }).click().catch(() => undefined); await page.waitForTimeout(300)
        expect(await page.evaluate(() => location.hash) === from && await page.locator(sel).count() === 1 && !(await page.locator('[role="dialog"]').count()), at('sc-sidebar-settings: Cancel left ' + where + ', ' + await page.evaluate(() => location.hash)))
      }
      // Discard changes? (17 Dec 12:55): an edited name asks before Cancel throws it away; Keep editing keeps it
      step = 'sc-properties discard'
      await page.locator('nav .pjs > .pj', { hasText: 'Side Name' }).click({ button: 'right' }); await page.locator('.d-menu:not([data-state=closed]) .it', { hasText: 'Project settings' }).click()
      const settings = page.locator('[role="dialog"]', { hasText: 'Contrast' })
      await settings.waitFor()
      await settings.getByLabel('Name', { exact: true }).fill('Side Name 2')
      await settings.getByRole('button', { name: 'Cancel' }).click()
      const ask = page.locator('.d-dialog[data-dc]')
      await ask.waitFor()
      expect((await ask.innerText()).includes('Your edits to the project settings won’t be saved.'), at('sc-properties discard: ' + JSON.stringify(await ask.innerText())))
      await ask.getByRole('button', { name: 'Keep editing' }).click(); await ask.waitFor({ state: 'detached' })
      expect(await settings.getByLabel('Name', { exact: true }).inputValue() === 'Side Name 2', at('sc-properties discard: Keep editing keeps the name'))
      await page.keyboard.press('Escape'); await ask.waitFor()
      await ask.getByRole('button', { name: 'Discard' }).click(); await settings.waitFor({ state: 'detached' })
    }

    step = 'sc-overview-screens'
    // A captured, approved screen: Overview gains the Screens card after Guidelines (desktop), or a Screens row (phone)
    const dir = join(data, 'workspaces', id)
    mkdirSync(join(dir, 'captures'), { recursive: true })
    writeFileSync(join(dir, 'captures', 'p0-light.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64'))
    writeFileSync(join(dir, 'import.json'), JSON.stringify({ thread: 't', started: new Date().toISOString(), status: 'done', steps: [], folder: join(home, 'Projects', 'declar-' + asked), url: 'http://localhost:4999/',
      captures: [{ id: 'p0-light', name: 'Overview', path: '/', mode: 'Light', status: 'done', file: 'p0-light.png', pixels: 'a'.repeat(64), marks: { title: 'Overview', tokens: [], components: [], findings: [] } }], questions: [], changes: [], source: { file: 'styles.css', kind: 'css', tokens: 0, colors: 0, modes: [] } }))
    writeFileSync(join(home, 'Projects', 'declar-' + asked, '.declar/review.json'), JSON.stringify({ version: 1, screens: [{ path: '/', mode: 'Light', approved: { pixels: 'a'.repeat(64), at: new Date().toISOString() } }] }))
    await page.goto(url + '/#/p/' + id + '/overview'); await page.reload(); await page.waitForTimeout(1800)
    if (width === 390) { const tab = page.getByRole('tab', { name: 'Page' }); if (await tab.count()) { await tab.click(); await page.waitForTimeout(400) } }
    const cards = await page.evaluate(() => [...document.querySelectorAll('.ovg2.ovm .ovk')].filter(e => e.offsetParent).map(e => e.querySelector('b').textContent + '|' + e.querySelector('small').textContent))
    const rows = await page.evaluate(() => [...document.querySelectorAll('.ova .pf')].filter(e => e.offsetParent).map(e => e.querySelector('b').textContent + '|' + e.querySelector('small').textContent + '|' + !!e.querySelector('.pi svg')))
    if (width === 1440) expect(cards.at(-1) === 'Screens|1 screen · all approved' && cards.at(-2)?.startsWith('Guidelines|') && !rows.length, at('sc-overview-screens: Screens is the card after Guidelines, ' + JSON.stringify(cards.slice(-2))))
    else expect(!cards.length && rows.at(-1) === 'Screens|1 screen · all approved|true' && rows[0]?.startsWith('Color|'), at('sc-phone-overview: Areas are list rows, ' + JSON.stringify(rows)))
    await page.close()
  }
} catch (error) { failures.push(step + ': ' + error.message.split('\n')[0]); if (process.env.SHOT && shot) await shot.screenshot({ path: process.env.SHOT }).catch(() => {}) }
finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Projects at 1440 and 390: a pending change is the dot alone, and Rename edits the name in place, moving nothing; Enter saves, Esc cancels')
