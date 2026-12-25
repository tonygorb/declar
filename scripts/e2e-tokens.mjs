// 4.12 Edit and remove a token (build questions 16 Dec 20:15, 20:30): the row menu (sc-color-token-menu), editing a value
// (sc-entry-edit, sc-change-edit-token), removing one (sc-remove-token, sc-change-remove-token) and a removal still blocked by
// tokens that refer to it (sc-remove-token-blocked). Runs the built app (npm run build:local first). Needs Google Chrome.
// node scripts/e2e-tokens.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-tokens-')))
const home = join(temp, 'home')
mkdirSync(home, { recursive: true })
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const color = (light, dark) => ({ type: 'color', value: hex(light), ...(dark ? { modes: { Dark: hex(dark) } } : {}), description: '' })
const ref = key => ({ type: 'color', value: '{' + key + '}', description: '' })
const repo = (name, tokens) => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    ...tokens, 'surface.canvas': color('#F8F7F4', '#1B1E1C'), 'action.primary': color('#304EE2', '#7C93FF'), 'action.soft': color('#EEF0FF', '#2C3555'), 'action.focus': ref('action.primary'),
    'ink.base': color('#1D211F', '#F2F3EC'), 'ink.a': ref('ink.base'), 'ink.b': ref('ink.base'), 'ink.c': ref('ink.base'), 'ink.d': ref('ink.base'),
    'line.base': color('#DDDDDD', '#333333'), 'line.a': ref('line.base'), 'line.b': ref('line.base'),
    // Enough colors that the picker's list is taller than the window (17 Dec 12:36)
    ...Object.fromEntries(Array.from({ length: 24 }, (_, i) => ['palette.c' + String(i + 1).padStart(2, '0'), color('#' + (0x101010 * (i % 15 + 1)).toString(16).toUpperCase().padStart(6, '0'), '#222222')])) } }))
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
  return url
}
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())

try {
  for (const asked of [1440, 390]) {
    const url = await serve()
    const id = (await post(url, '/api/workspace/open', { path: repo('tok-' + asked) })).repo.id
    const page = await browser.newPage({ viewport: asked === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
    // Under E2E_SIZE a phone-sized window runs the phone flow: rows have no … menu there, and the layout is the phone's
    const width = page.viewportSize().width < 600 ? 390 : asked
    page.setDefaultTimeout(15000); shot = page
    const at = what => what + ' at ' + width
    const tokens = async () => { await page.goto(url + '/#/p/' + id + '/color/tokens'); await page.waitForTimeout(1200); if (width === 390) { const tab = page.getByRole('tab', { name: 'Page' }); if (await tab.count()) await tab.click() } }
    const rowText = async () => page.evaluate(() => [...document.querySelectorAll('.pfl .pf small')].map(s => s.textContent).join('|'))
    const swatches = async () => page.evaluate(() => [...document.querySelectorAll('.pfl .pf small .rsw')].map(s => Math.round(s.getBoundingClientRect().width)))
    const removeFrom = async key => {
      await tokens()
      const row = page.locator('.pt .tr:visible', { has: page.locator('[title="' + key + '"]') }).first()
      await row.hover(); await row.getByRole('button', { name: 'More for ' + key }).click()
      await page.locator('.d-menu .it.danger', { hasText: 'Remove token' }).click()
      await page.locator('.d-dialog').waitFor()
    }

    if (width === 1440) {
      step = 'sc-color-token-menu'
      await tokens()
      const row = page.locator('.pt .tr:visible', { has: page.locator('[title="action.soft"]') }).first()
      await row.hover(); await row.getByRole('button', { name: 'More for action.soft' }).click()
      await page.mouse.move(5, 5); await page.waitForTimeout(200)
      const menu = await page.locator('.d-menu').last().evaluate(m => ({ items: [...m.children].map(c => c.classList.contains('sep') ? '—' : c.innerText.replace(/\s+/g, ' ').trim()),
        red: getComputedStyle(m.querySelector('.it.danger')).color }))
      const danger = await page.evaluate(() => { const d = document.createElement('div'); d.style.color = 'var(--danger)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c })
      const hover = await page.evaluate(() => { const d = document.createElement('div'); d.style.background = 'var(--hover)'; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c })
      expect(menu.items.join('|') === 'Edit E|Copy value|—|Remove token' && menu.red === danger, at('sc-color-token-menu: the menu ' + JSON.stringify(menu)))
      expect(await row.evaluate(r => getComputedStyle(r).backgroundColor) === hover, at('sc-color-token-menu: the row keeps its hover fill while the menu is open'))

      // The token panel (QA batch 1, approved 17 Dec; sc-entry-edit, -picker, -picker-custom, sc-entry-saved, sc-entry-publish)
      // The row's … (17 Dec 12:32): no fill at rest on a hovered row; on its own hover var(--hover), stacked over the row's
      step = 'sc-color-token-menu …'
      {
        await page.keyboard.press('Escape'); await page.mouse.move(5, 5)
        const r = page.locator('.pt .tr:visible', { has: page.locator('[title="action.primary"]') }).first(), more = r.getByRole('button', { name: 'More for action.primary' })
        await r.hover({ position: { x: 40, y: 10 } }); await page.waitForTimeout(200)
        const rest = await more.evaluate(b => getComputedStyle(b).backgroundColor)
        await more.hover(); await page.waitForTimeout(200)
        const on = await more.evaluate(b => [getComputedStyle(b).backgroundColor, getComputedStyle(b.closest('.tr')).backgroundColor])
        expect(rest === 'rgba(0, 0, 0, 0)' && on[0] === hover && on[1] === hover, at('sc-color-token-menu: … has no fill at rest and --hover over the hovered row on its own hover, ' + JSON.stringify({ rest, on, hover })))
        await page.mouse.move(5, 5)
        await row.hover(); await row.getByRole('button', { name: 'More for action.soft' }).click()
      }
      step = 'sc-entry-edit'
      const table = () => page.locator('.pt').first().evaluate(t => { const r = t.getBoundingClientRect(); return [r.x, r.width].map(Math.round).join() })
      const before = await table()
      await page.locator('.d-menu .it', { hasText: 'Edit' }).first().click()
      const panel = page.locator('.dock [data-te]')
      await panel.waitFor()
      const box = await panel.evaluate(p => { const r = p.getBoundingClientRect(); return { top: Math.round(r.top), right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom), width: Math.round(r.width),
        head: p.querySelector('.top b').textContent, secs: [...p.querySelectorAll('[data-sec]')].map(s => [...s.querySelectorAll('[data-r] > span:first-child, [data-h]')].map(e => e.textContent).join('/')) } })
      expect(box.top === 8 && box.right === 8 && box.bottom === 8 && box.width === 320 && box.head === 'Edit token', at('sc-entry-edit: the panel is fixed 8px from top, right and bottom, 320 wide, ' + JSON.stringify(box)))
      // Mode values FINAL v2 (17 Dec 14:00): a Mode select above that mode's Value, labels on top (sc-entry-edit)
      expect(box.secs.join('|') === 'Name/Description|Mode/Value|CSS', at('sc-entry-edit: Name and Description, Mode and its Value, CSS, ' + JSON.stringify(box.secs)))
      const modePick = async name => { await panel.getByRole('button', { name: 'Mode', exact: true }).click(); await page.locator('.d-smenu [role=option]', { hasText: name }).click() }
      expect(await panel.getByRole('button', { name: 'Mode', exact: true }).innerText() === 'Light' && await panel.getByLabel('Value', { exact: true }).inputValue() === '#eef0ff', at('sc-entry-edit: it opens on the first mode, its value in the field, ' + JSON.stringify([await panel.getByRole('button', { name: 'Mode', exact: true }).innerText(), await panel.getByLabel('Value', { exact: true }).inputValue()])))
      await modePick('Dark')
      expect(await table() === before, at('sc-entry-edit: the page doesn’t move, ' + before + ' then ' + await table()))
      step = 'sc-entry-edit-picker'
      await panel.getByRole('button', { name: 'Pick a color for Value' }).click()
      const picker = page.locator('[data-cp]')
      await picker.waitFor()
      const placed = await page.evaluate(() => { const c = document.querySelector('[data-cp]').getBoundingClientRect(), p = document.querySelector('.dock [data-te]').getBoundingClientRect()
        const f = document.querySelector('.dock [data-te] button[aria-label="Pick a color for Value"]').parentElement.getBoundingClientRect()
        return { gap: Math.round(p.left - c.right), top: Math.round(c.top - f.top), width: Math.round(c.width), tabs: [...document.querySelectorAll('[data-cp] .d-tabs button')].map(b => b.textContent + (b.classList.contains('on') ? '*' : '')).join() } })
      expect(placed.gap === 8 && placed.top === 0 && placed.width === 248 && placed.tabs === 'Colors*,Custom', at('sc-entry-edit-picker: to the left, 8px apart, level with the value, Colors first, ' + JSON.stringify(placed)))
      expect(await picker.locator('[data-cpr]', { hasText: 'action.primary' }).count() === 1 && await picker.locator('[data-cpr]', { hasText: 'action.soft' }).count() === 0, at('sc-entry-edit-picker: the system’s colors, not the token itself'))
      // The picker never runs past the window (17 Dec 12:36; flip/shift/size): its bottom stays 8px or more inside, and the list,
      // capped at 300px (shadcn CommandList; build questions 17 Dec 13:00), scrolls
      step = 'sc-entry-edit-picker size'
      for (const [w, hgt] of [[1440, 900], [1024, 768]]) {
        await page.setViewportSize({ width: w, height: hgt }); await page.waitForTimeout(250)
        const fit = await page.evaluate(() => { const c = document.querySelector('[data-cp]').getBoundingClientRect(), l = document.querySelector('[data-cp] [data-cpl]')
          return { top: Math.round(c.top), bottom: Math.round(c.bottom), vh: innerHeight, rows: document.querySelectorAll('[data-cp] [data-cpr]').length, list: Math.round(l.getBoundingClientRect().height), scrolls: l.scrollHeight > l.clientHeight + 1 } })
        expect(fit.rows >= 30 && fit.list <= 300 && fit.top >= 8 && fit.bottom <= fit.vh - 8 && fit.scrolls, at('sc-entry-edit-picker: inside the window with the list scrolling at ' + w + 'x' + hgt + ', ' + JSON.stringify(fit)))
      }
      await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(250)
      step = 'sc-entry-edit-picker-custom'
      await picker.getByRole('tab', { name: 'Custom' }).click()
      expect(await picker.locator('[data-sq]').count() === 1 && await picker.locator('[data-bar]').count() === 2 && (await picker.getByLabel('Hex').inputValue()) === '2C3555', at('sc-entry-edit-picker-custom: square, hue, opacity and the hex, ' + await picker.getByLabel('Hex').inputValue()))
      await page.keyboard.press('Escape'); await picker.waitFor({ state: 'detached' })
      expect(await panel.count() === 1, at('sc-entry-edit-picker: Esc closes the picker, not the panel'))
      step = 'sc-entry-saved'
      await panel.getByLabel('Value', { exact: true }).fill('#333E66')
      await panel.getByRole('button', { name: 'Save', exact: true }).click()
      await panel.waitFor({ state: 'detached' })
      const toastLine = page.locator('.d-toast', { hasText: 'Saved' })
      await toastLine.waitFor()
      expect((await toastLine.innerText()).replace(/\s+/g, ' ').trim() === 'Saved action.soft · not published yet Undo', at('sc-entry-saved: the toast reads ' + JSON.stringify(await toastLine.innerText())))
      const valueIn = () => page.locator('.pt .tr', { has: page.locator('[title="action.soft"]') }).first().innerText()
      // The toast can paint a frame before the list reads the saved system: wait for the row, up to 3 s
      for (let i = 0; i < 15 && !/333E66/i.test(await valueIn()); i++) await page.waitForTimeout(200)
      expect(/333E66/i.test(await valueIn()), at('sc-entry-saved: the row shows the new value, ' + JSON.stringify(await valueIn())))
      const listed = await (await fetch(url + '/api/workspace/' + id + '/publish')).json()
      expect(listed.title === 'action.soft in Dark' && listed.proposals.length === 1, at('sc-entry-publish: Publish lists the saved edit, ' + JSON.stringify([listed.title, listed.proposals.length])))
      // D126 C2 (sc-d126-c2-hand-edit): the hand edit is also an applied line in Changes, titled by its token, so it can be seen and reverted
      step = 'sc-d126-c2-hand-edit'
      const changes = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      await changes.goto(url + '/#/p/' + id + '/changes'); await changes.locator('.chl').first().waitFor()
      const line = (await changes.locator('.chl', { hasText: 'action.soft in Dark' }).first().innerText()).replace(/\s+/g, ' ').trim()
      expect(/^action\.soft in Dark action\.soft · Dark Tester · just now Applied · version \d+$/.test(line), at('the hand edit is an applied line in Changes, ' + JSON.stringify(line)))
      await changes.close()
      await toastLine.getByRole('button', { name: 'Undo' }).click()
      await page.waitForTimeout(1200)
      expect(/2C3555/i.test(await valueIn()) && !/333E66/i.test(await valueIn()), at('sc-entry-saved: Undo puts the value back, ' + JSON.stringify(await valueIn())))
      const after = await (await fetch(url + '/api/workspace/' + id + '/publish')).json()
      expect(after.proposals.length === 0, at('sc-entry-saved: after Undo nothing is left to publish, ' + after.proposals.length))

      // Discard changes? (build questions 17 Dec 12:55, sc-entry-edit-discard): edits not saved ask before Esc or X throws them away
      step = 'sc-entry-edit-discard'
      {
        const tokenRow = key => page.locator('.pt .tr', { has: page.locator('[title="' + key + '"]') }).first()
        await tokenRow('action.soft').dblclick(); await panel.waitFor()
        step = 'sc-entry-edit-discard ask'
        await panel.getByLabel('Description', { exact: true }).fill('Soft fills')
        await page.keyboard.press('Escape')
        const ask = page.locator('.d-dialog[data-dc]')
        await ask.waitFor(); await page.waitForTimeout(400)
        const seen = await ask.evaluate(d => ({ h: d.querySelector('h3').textContent, p: d.querySelector('p').textContent, focus: document.activeElement?.textContent, width: Math.round(d.getBoundingClientRect().width) }))
        expect(seen.h === 'Discard changes?' && seen.p === 'Your edits to action.soft won’t be saved.' && seen.focus === 'Keep editing' && seen.width === 400, at('sc-entry-edit-discard: ' + JSON.stringify(seen)))
        await page.keyboard.press('Escape'); await ask.waitFor({ state: 'detached' })
        expect(await panel.count() === 1 && await panel.getByLabel('Description', { exact: true }).inputValue() === 'Soft fills', at('sc-entry-edit-discard: Keep editing keeps the panel and the text'))
        await panel.getByRole('button', { name: 'Close' }).click(); await ask.waitFor()
        await ask.getByRole('button', { name: 'Discard' }).click(); await panel.waitFor({ state: 'detached' }); await ask.waitFor({ state: 'detached' })

        // Info tips (17 Dec 14:15, 14:40): the Mode label's (i) shows the tip fixed above it, never clipped, in the tip tokens
        step = 'info tip'
        await tokenRow('action.soft').dblclick(); await panel.waitFor()
        const info = panel.locator('.d-info').first()
        await info.hover(); const tip = page.locator('[data-info-tip]'); await tip.waitFor()
        const t = await page.evaluate(() => { const e = document.querySelector('[data-info-tip]'), r = e.getBoundingClientRect(), i = document.querySelector('.dock .d-info').getBoundingClientRect(), cs = getComputedStyle(e)
          const probe = document.createElement('div'); probe.style.background = 'var(--tip)'; probe.style.color = 'var(--tip-ink)'; document.querySelector('.d').append(probe); const want = [getComputedStyle(probe).backgroundColor, getComputedStyle(probe).color]; probe.remove()
          return { text: e.textContent, pos: cs.position, gap: Math.round(i.top - r.bottom), left: Math.round(r.left), right: Math.round(innerWidth - r.right), colors: [cs.backgroundColor, cs.color], want } })
        expect(t.text === 'A field left empty uses its Light value.' && t.pos === 'fixed' && t.gap === 6 && t.left >= 8 && t.right >= 8 && t.colors.join() === t.want.join(), at('info tip: ' + JSON.stringify(t)))
        await page.mouse.move(5, 5); await tip.waitFor({ state: 'detached' })

        // Rename from Edit (17 Dec 13:35): Save moves the token to its new name in one change; Undo puts the old name back
        step = 'sc-entry-edit rename'
        await panel.getByLabel('Name', { exact: true }).fill('action.subtle')
        await panel.getByRole('button', { name: 'Save', exact: true }).click(); await panel.waitFor({ state: 'detached' })
        const renamed = page.locator('.d-toast', { hasText: 'Saved action.subtle' })
        await renamed.waitFor()
        expect(await tokenRow('action.subtle').count() === 1 && await page.locator('.pt [title="action.soft"]').count() === 0, at('sc-entry-edit rename: the row moves to action.subtle'))
        const shown = await (await fetch(url + '/api/workspace/' + id + '/publish')).json()
        expect(shown.proposals.length === 1 && shown.title === 'Rename action.soft to action.subtle', at('sc-entry-edit rename: one change, ' + JSON.stringify([shown.title, shown.proposals.length])))
        await renamed.getByRole('button', { name: 'Undo' }).click(); await page.waitForTimeout(1200)
        expect(await tokenRow('action.soft').count() === 1, at('sc-entry-edit rename: Undo brings action.soft back'))
      }

      // Closing the panel (QA 17 Dec 12:29; WAI-ARIA dialog pattern): after a mouse close the edited row looks like any
      // other row; after a keyboard close focus is back on the row and only :focus-visible draws its ring
      step = 'sc-entry-edit close'
      const rowOf = key => page.locator('.pt .tr', { has: page.locator('[title="' + key + '"]') }).first()
      const look = key => rowOf(key).evaluate(r => ({ bg: getComputedStyle(r).backgroundColor, ring: getComputedStyle(r).boxShadow, more: getComputedStyle(r.querySelector('.rowmore')).opacity, sel: r.classList.contains('sel') }))
      const plain = await look('action.primary')
      const closedBy = async how => {
        if (how === 'x') await panel.getByRole('button', { name: 'Close' }).click()
        else await page.mouse.click(600, 120)
        await panel.waitFor({ state: 'detached' }); await page.mouse.move(5, 5); await page.waitForTimeout(250)
      }
      const windowFill = await page.evaluate(() => { const d = document.createElement('div'); d.style.background = 'var(--window)'; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c })
      const marked = async (key, how) => { await page.mouse.move(5, 5); await page.waitForTimeout(150); const l = await look(key); expect(l.sel && l.bg === windowFill, at('sc-entry-edit: while the panel is open (' + how + ') ' + key + ' keeps the selected fill, ' + JSON.stringify(l))) }
      await rowOf('action.soft').dblclick(); await panel.waitFor(); await marked('action.soft', 'double-click')
      // Another token opened while the panel is open takes the fill
      // (its … sits under the panel on a 1440 window, so the row's right-click menu opens it, as a person would)
      await rowOf('action.primary').click({ button: 'right', position: { x: 40, y: 10 } })
      await page.locator('.d-menu .it', { hasText: 'Edit' }).first().click()
      await panel.waitFor(); await marked('action.primary', 'switched')
      expect(!(await look('action.soft')).sel, at('sc-entry-edit: switching moves the fill off action.soft'))
      await closedBy('x')
      expect(!(await look('action.primary')).sel, at('sc-entry-edit close: after X action.primary is plain'))
      await rowOf('action.soft').dblclick(); await panel.waitFor(); await closedBy('x')
      let seen = await look('action.soft')
      expect(seen.bg === plain.bg && seen.more === '0' && !seen.sel, at('sc-entry-edit close: after X the row looks untouched, ' + JSON.stringify([seen, plain])))
      await rowOf('action.soft').hover(); await rowOf('action.soft').getByRole('button', { name: 'More for action.soft' }).click()
      await page.locator('.d-menu .it', { hasText: 'Edit' }).first().click(); await panel.waitFor(); await marked('action.soft', 'the … menu'); await closedBy('outside')
      seen = await look('action.soft')
      expect(seen.bg === plain.bg && seen.more === '0' && !seen.sel, at('sc-entry-edit close: after a click outside the row looks untouched, ' + JSON.stringify([seen, plain])))
      await rowOf('action.soft').focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('e'); await panel.waitFor(); { const l = await look('action.soft'); expect(l.sel, at('sc-entry-edit: while the panel is open (keyboard) the row is selected')) } await page.keyboard.press('Escape'); await panel.waitFor({ state: 'detached' }); await page.waitForTimeout(250)
      const back = await rowOf('action.soft').evaluate(r => ({ focused: document.activeElement === r, visible: r.matches(':focus-visible'), ring: getComputedStyle(r).boxShadow }))
      expect(!(await look('action.soft')).sel && back.focused && back.visible && /inset/.test(back.ring), at('sc-entry-edit close: Esc puts focus back on the row with its ring, ' + JSON.stringify(back)))
    }

    if (width === 390) {
      // A phone has no Remove token yet (the row's more button is hidden, no frame draws one): its change pages still read as drawn
      const open = async draft => { const change = await post(url, '/api/workspace/' + id + '/draft', draft); await page.goto(url + '/#/p/' + id + '/changes/all/' + change.id); await page.reload(); await page.waitForTimeout(1200) }
      step = 'sc-change-edit-token'
      await open({ title: 'Edit action.soft', rationale: 'action.soft Dark: #2c3555 to #333e66', changes: [{ kind: 'token', id: 'action.soft', value: color('#EEF0FF', '#333E66') }] })
      expect(await rowText() === 'Dark: #2C3555 → #333E66 · Light unchanged' && (await swatches()).join() === '12,12', at('sc-change-edit-token: ' + JSON.stringify(await rowText())))
      step = 'sc-change-remove-token'
      await open({ title: 'Remove action.soft', rationale: 'Removes action.soft. It is used in 9 places on 3 screens, and they lose this color once this is applied.', changes: [{ kind: 'token', id: 'action.soft', value: null }] })
      expect(await rowText() === 'Removed · Light #EEF0FF · Dark #2C3555' && (await swatches()).join() === '12,12', at('sc-change-remove-token: ' + JSON.stringify(await rowText())))
      expect(/destroy/.test(await page.getByRole('button', { name: 'Apply change' }).first().getAttribute('class')), at('sc-change-remove-token: Apply change is red'))
      await page.close(); continue
    }
    step = 'sc-remove-token-blocked'
    for (const [key, want] of [['action.primary', 'action.focus still refers to it. Change it first.'], ['line.base', 'line.a and line.b still refer to it. Change those first.'], ['ink.base', 'ink.a, ink.b, ink.c and 1 more still refer to it. Change those first.']]) {
      await removeFrom(key)
      const d = page.locator('.d-dialog')
      const said = (await d.locator('p').first().innerText()).trim()
      const button = await d.getByRole('button', { name: 'Remove', exact: true }).evaluate(b => [b.disabled, b.className, getComputedStyle(b).backgroundColor])
      const inset = await page.evaluate(() => { const x = document.createElement('div'); x.style.background = 'var(--inset)'; document.body.append(x); const c = getComputedStyle(x).backgroundColor; x.remove(); return c })
      expect(said === want, at('sc-remove-token-blocked: ' + key + ' reads ' + JSON.stringify(said)))
      expect(button[0] && /destroy/.test(button[1]) && button[2] === inset, at('sc-remove-token-blocked: Remove is a disabled destroy button, ' + JSON.stringify(button)))
      await d.getByRole('button', { name: 'Cancel' }).click(); await d.waitFor({ state: 'detached' })
    }

    step = 'sc-remove-token'
    // Where the app uses it, as the token panel's /usage call answers once screens are captured
    await page.route('**/usage?token=action.soft', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ screens: [{ screen: 'Home', path: '/', count: 4 }, { screen: 'Settings', path: '/settings', count: 3 }, { screen: 'Inbox', path: '/inbox', count: 2 }] }) }))
    await removeFrom('action.soft')
    const d = page.locator('.d-dialog')
    expect((await d.locator('p').first().innerText()).trim() === 'This makes a change you review. Nothing is removed until you apply it.', at('sc-remove-token: the line'))
    expect(/destroy/.test(await d.getByRole('button', { name: 'Remove', exact: true }).getAttribute('class')), at('sc-remove-token: Remove is red'))
    await page.waitForTimeout(400)
    await d.getByRole('button', { name: 'Remove', exact: true }).click()
    await page.getByRole('heading', { name: 'Remove action.soft' }).waitFor()
    step = 'sc-change-remove-token'
    const why = (await page.locator('.why').innerText()).trim()
    expect(why === 'Removes action.soft. It is used in 9 places on 3 screens, and they lose this color once this is applied.', at('sc-change-remove-token: the why ' + JSON.stringify(why)))
    expect(await rowText() === 'Removed · Light #EEF0FF · Dark #2C3555', at('sc-change-remove-token: the row ' + JSON.stringify(await rowText())))
    const removed = await page.locator('.pfl .pf small .rmv').evaluate(e => getComputedStyle(e).color)
    const danger = await page.evaluate(() => { const x = document.createElement('div'); x.style.color = 'var(--danger)'; document.body.append(x); const c = getComputedStyle(x).color; x.remove(); return c })
    expect(removed === danger && (await swatches()).join() === '12,12', at('sc-change-remove-token: Removed in --danger, swatches ' + (await swatches()).join()))
    expect(!await page.locator('.cmp').count(), at('sc-change-remove-token: no Now/After'))
    const apply = page.getByRole('button', { name: 'Apply change' }).first()
    expect(/destroy/.test(await apply.getAttribute('class')), at('sc-change-remove-token: Apply change is red'))
    await page.unroute('**/usage?token=action.soft')
    await page.close()
  }
  // The picker starts from the color as it is, in any notation, and a change to its opacity alone keeps the color
  {
    const url = await serve(), as = (colorSpace, components) => ({ type: 'color', value: { colorSpace, components }, description: '' })
    const id = (await post(url, '/api/workspace/open', { path: repo('notations', { 'tint.hsl': as('hsl', [240, 5.9, 10]), 'tint.oklch': as('oklch', [0.21, 0.006, 285.885]), 'tint.ref': ref('tint.oklch'),
      'tint.p3': as('display-p3', [1, 0, 0]) }) })).repo.id
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(15000); shot = page
    const panel = page.locator('.dock [data-te]'), picker = page.locator('[data-cp]'), value = panel.getByLabel('Value', { exact: true }), save = panel.getByRole('button', { name: 'Save', exact: true })
    const custom = async () => { await panel.getByRole('button', { name: 'Pick a color for Value' }).click(); await picker.getByRole('tab', { name: 'Custom' }).click() }
    for (const [key, hex, half] of [['tint.hsl', '18181B', '#18181B80'], ['tint.oklch', '18181B', '#18181B80'], ['tint.ref', '18181B', '#18181B80'], ['tint.p3', '', undefined]]) {
      step = 'the picker on ' + key
      await page.goto(url + '/#/p/' + id + '/color/tokens'); await page.reload(); await page.locator('.pt .tr:visible', { has: page.locator('[title="' + key + '"]') }).first().dblclick(); await panel.waitFor()
      const before = await value.inputValue()
      await custom()
      const from = await picker.getByLabel('Hex').inputValue()
      expect(from === hex, key + ': the picker starts from ' + JSON.stringify(from) + ', not ' + JSON.stringify(hex))
      if (process.env.SHOT_DIR) await page.screenshot({ path: join(process.env.SHOT_DIR, key + '.png') })
      await page.keyboard.press('Escape'); await picker.waitFor({ state: 'detached' })
      expect(await value.inputValue() === before && await save.isDisabled(), key + ': opening and closing the picker changes nothing, ' + JSON.stringify([before, await value.inputValue()]))
      await custom(); await picker.getByLabel('Opacity').fill('50%')
      expect(await value.inputValue() === (half ?? before), key + ': the opacity alone gives ' + JSON.stringify(await value.inputValue()))
      const bar = await picker.locator('[data-bar]').first().boundingBox()
      await page.mouse.click(bar.x + bar.width / 3, bar.y + bar.height / 2)
      if (!half) expect(await value.inputValue() === before, key + ': the hue alone gives ' + JSON.stringify(await value.inputValue()))
    }
    // A mode left empty starts from the first mode's color
    step = 'the picker on a mode left empty'
    await page.goto(url + '/#/p/' + id + '/color/tokens'); await page.reload(); await page.locator('.pt .tr:visible', { has: page.locator('[title="tint.hsl"]') }).first().dblclick(); await panel.waitFor()
    await panel.getByRole('button', { name: 'Mode', exact: true }).click(); await page.locator('.d-smenu [role=option]', { hasText: 'Dark' }).click()
    await custom()
    expect(await value.inputValue() === '' && await picker.getByLabel('Hex').inputValue() === '18181B', 'an empty Dark value starts from Light, ' + JSON.stringify(await picker.getByLabel('Hex').inputValue()))
    await page.close()
  }
} catch (error) { failures.push(step + ': ' + error.message.split('\n')[0]); if (process.env.SHOT && shot) await shot.screenshot({ path: process.env.SHOT }).catch(() => {}) }
finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Edit and remove a token at 1440 and 390: the row menu, the edit row with swatches, the old value kept until applied, removal and every blocked case')
