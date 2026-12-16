// 4.12 Edit and remove a token (build questions 16 Dec 20:15, 20:30): the row menu (sc-color-token-menu), editing a value
// (sc-entry-edit, sc-change-edit-token), removing one (sc-remove-token, sc-change-remove-token) and a removal still blocked by
// tokens that refer to it (sc-remove-token-blocked). Runs the built app (npm run build:local first). Needs Google Chrome.
// node scripts/e2e-tokens.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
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
const repo = name => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': color('#F8F7F4', '#1B1E1C'), 'action.primary': color('#304EE2', '#7C93FF'), 'action.soft': color('#EEF0FF', '#2C3555'), 'action.focus': ref('action.primary'),
    'ink.base': color('#1D211F', '#F2F3EC'), 'ink.a': ref('ink.base'), 'ink.b': ref('ink.base'), 'ink.c': ref('ink.base'), 'ink.d': ref('ink.base'),
    'line.base': color('#DDDDDD', '#333333'), 'line.a': ref('line.base'), 'line.b': ref('line.base') } }))
  return path
}
let step = '', shot
const failures = [], expect = (ok, what) => { if (!ok) failures.push(what) }
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const servers = []
let port = 5100 + Math.floor(Math.random() * 180)
async function serve() {
  // A port a server from an earlier run still holds would answer with that run's code: skip it
  let p = port++
  while (await fetch('http://127.0.0.1:' + p + '/api/boot').then(() => true, () => false)) p = port++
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

      step = 'sc-entry-edit'
      await page.locator('.d-menu .it', { hasText: 'Edit' }).first().click()
      const dark = page.getByLabel('Dark', { exact: true }).last()
      await dark.fill('#333E66')
      await page.getByRole('button', { name: 'Save as change' }).click()
      await page.getByRole('heading', { name: 'Edit action.soft' }).waitFor()
      step = 'sc-change-edit-token'
      expect(await rowText() === 'Dark: #2C3555 → #333E66 · Light unchanged', at('sc-change-edit-token: the row reads ' + JSON.stringify(await rowText())))
      expect((await swatches()).join() === '12,12', at('sc-change-edit-token: a 12px swatch before each color, ' + (await swatches()).join()))
      await tokens()
      const kept = await page.locator('.pt .tr', { has: page.locator('[title="action.soft"]') }).first().innerText()
      // Under 900px the table shows a pending edit inline, old struck through then new (33b95e8); wider, only the old value
      const inline = page.viewportSize().width < 900
      const struck = await page.locator('.pt .tr', { has: page.locator('[title="action.soft"]') }).first().locator('s, del, .rm, [style*="line-through"]').count()
      expect(/2C3555/i.test(kept) && (inline ? /333E66/i.test(kept) : !/333E66/i.test(kept)), at('sc-entry-edit: the table keeps the old value until applied, ' + JSON.stringify(kept) + (inline ? ' (inline pending under 900px, ' + struck + ' struck)' : '')))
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
} catch (error) { failures.push(step + ': ' + error.message.split('\n')[0]); if (process.env.SHOT && shot) await shot.screenshot({ path: process.env.SHOT }).catch(() => {}) }
finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Edit and remove a token at 1440 and 390: the row menu, the edit row with swatches, the old value kept until applied, removal and every blocked case')
