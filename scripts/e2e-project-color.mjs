// Project color, round 2 (sc-project-color, sc-project-color-menu, sc-phone-project-color-menu, sc-phone-project-color):
// - the sidebar's right-click menu has Color after Rename, a submenu of Default and six hues with a check on the current one,
//   and a pick saves at once; at 768 a tap on Color opens the same submenu
// - Project settings shows one rail, Default first, no Gray; Save on a project without a system saves the color, a refused
//   save keeps the dialog open with its error and writes no color, and Cancel leaves nothing behind
// - on a phone the project menu's sheet shows Color with the current color, and tapping it shows the colors under a back row
// Runs the built app (npm run build:local first). Needs Google Chrome.  node scripts/e2e-project-color.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-color-')))
const home = join(temp, 'home'), data = join(temp, 'data')
mkdirSync(data, { recursive: true })
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const repo = (name, system) => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name }))
  if (system) writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', components: {}, guidelines: {}, tokens: { 'action.primary': { type: 'color', value: hex('#304EE2'), description: '' } } }))
  return path
}
const failures = [], expect = (ok, what) => { if (!ok) failures.push(what) }
const p = await freePort(), url = 'http://127.0.0.1:' + p
const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
mkdirSync(home, { recursive: true })
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(p)], { cwd: home, env, stdio: 'ignore' })
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
const post = (path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
const withSystem = (await post('/api/workspace/open', { path: repo('tinted', true) })).repo.id
const bare = (await post('/api/workspace/open', { path: repo('bare', false) })).repo.id
const markOf = async id => (await fetch(url + '/api/projects').then(r => r.json())).find(x => x.id === id)?.mark
const names = ['Default', 'Blue', 'Teal', 'Green', 'Orange', 'Purple', 'Red']
const browser = sized(await chromium.launch({ channel: 'chrome' }))
let page
try {
  // Desktop: the sidebar's right-click menu
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(8000)
  await page.goto(url + '/#/'); await page.waitForTimeout(1200)
  const row = page.locator('nav .pj', { hasText: 'tinted' }).first()
  await row.click({ button: 'right', position: { x: 20, y: 14 } }); await page.waitForTimeout(350)
  const items = (await page.locator('.d-menu .it').allInnerTexts()).map(t => t.trim())
  expect(items.indexOf('Color') === items.indexOf('Rename') + 1, 'Color comes right after Rename: ' + JSON.stringify(items))
  await page.locator('.d-menu .it', { hasText: /^Color$/ }).hover(); await page.waitForTimeout(400)
  const sub = page.locator('.d-menu.pcm')
  expect(JSON.stringify((await sub.locator('.it').allInnerTexts()).map(t => t.trim())) === JSON.stringify(names), 'the submenu lists Default and the six hues')
  expect((await sub.locator('[aria-checked="true"]').innerText()).trim() === 'Default', 'Default is checked when no color is picked')
  const [menu, box] = [await page.locator('.d-menu').first().boundingBox(), await sub.boundingBox()]
  expect(Math.abs(box.x - (menu.x + menu.width + 4)) <= 1, 'the submenu opens 4px to the right of the menu')
  await sub.locator('.it', { hasText: 'Teal' }).click(); await page.waitForTimeout(600)
  expect(await markOf(withSystem) === 'Teal', 'a pick saves at once')
  expect(!(await page.locator('.d-menu').count()), 'picking closes the menu')
  const dot = await row.locator('.dot').evaluate(el => getComputedStyle(el).backgroundColor)
  expect(dot === 'rgb(8, 145, 178)', 'the sidebar square takes Teal: ' + dot)
  // Project settings: one rail, Default first, no Gray
  await row.click({ button: 'right', position: { x: 20, y: 14 } }); await page.waitForTimeout(350)
  await page.locator('.d-menu .it', { hasText: 'Project settings' }).click(); await page.waitForTimeout(600)
  const rail = await page.locator('.pcs button').evaluateAll(els => els.map(el => el.getAttribute('aria-label')))
  expect(JSON.stringify(rail) === JSON.stringify(names), 'the rail is Default and six hues: ' + JSON.stringify(rail))
  await page.keyboard.press('Escape'); await page.waitForTimeout(300)
  // A project without a system: Save writes the color
  const bareRow = page.locator('nav .pj', { hasText: 'bare' }).first()
  await bareRow.click({ button: 'right', position: { x: 20, y: 14 } }); await page.waitForTimeout(350)
  await page.locator('.d-menu .it', { hasText: 'Project settings' }).click(); await page.waitForTimeout(600)
  await page.locator('.pcs button[aria-label="Blue"]').click()
  await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(600)
  expect(!(await page.locator('[role="dialog"]').count()), 'Save on a project without a system closes the dialog')
  expect(await markOf(bare) === 'Blue', 'Save on a project without a system saves the color')
  // Cancel leaves nothing behind
  await bareRow.click({ button: 'right', position: { x: 20, y: 14 } }); await page.waitForTimeout(350)
  await page.locator('.d-menu .it', { hasText: 'Project settings' }).click(); await page.waitForTimeout(600)
  await page.locator('.pcs button[aria-label="Red"]').click()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click(); await page.waitForTimeout(400)
  const discard = page.getByRole('button', { name: 'Discard', exact: true })
  if (await discard.count()) { await discard.click(); await page.waitForTimeout(300) }
  expect(await markOf(bare) === 'Blue', 'Cancel leaves the color as it was')
  // A refused save: the name of a project without a system can't be saved, so nothing is, the color included
  await bareRow.click({ button: 'right', position: { x: 20, y: 14 } }); await page.waitForTimeout(350)
  await page.locator('.d-menu .it', { hasText: 'Project settings' }).click(); await page.waitForTimeout(600)
  await page.getByLabel('Name').fill('renamed')
  await page.locator('.pcs button[aria-label="Purple"]').click()
  await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(600)
  expect(await page.locator('[role="dialog"] .d-err').count() === 1, 'a refused save shows its error')
  expect(await page.locator('[role="dialog"]').count() === 1, 'a refused save keeps the dialog open')
  expect(await markOf(bare) === 'Blue', 'a refused save writes no color')
  await page.close()

  // 768: a tap on Color opens the same submenu
  page = await browser.newPage({ viewport: { width: 768, height: 1024 } })
  await page.goto(url + '/#/p/' + withSystem + '/overview'); await page.waitForTimeout(1200)
  await page.goto(url + '/#/'); await page.waitForTimeout(1200)
  const tabRow = page.locator('nav .pj', { hasText: 'tinted' }).first()
  if (await tabRow.count() && await tabRow.isVisible()) {
    await tabRow.click({ button: 'right', position: { x: 20, y: 14 } }); await page.waitForTimeout(350)
    await page.locator('.d-menu .it', { hasText: /^Color$/ }).click(); await page.waitForTimeout(400)
    expect(await page.locator('.d-menu.pcm').count() === 1, 'at 768 a tap on Color opens the submenu')
    expect((await page.locator('.d-menu.pcm [aria-checked="true"]').innerText()).trim() === 'Teal', 'the submenu checks the current color')
  } else failures.push('at 768 the sidebar shows no project row')
  await page.close()

  // Phone: the sheet's Color row, then the colors under a back row
  page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.goto(url + '/#/p/' + withSystem + '/overview'); await page.waitForTimeout(1200)
  await page.getByRole('tab', { name: 'Conversation' }).click().catch(() => page.getByRole('button', { name: 'Conversation', exact: true }).click())
  await page.waitForTimeout(400)
  await page.locator('.d-wh').getByRole('button', { name: /tinted/ }).first().click(); await page.waitForTimeout(500)
  const sheet = page.locator('.d-menu.msheet')
  expect(await sheet.count() === 1, 'on a phone the project menu is a sheet')
  const colorRow = sheet.locator('.it', { hasText: /^Color$/ })
  expect(await colorRow.locator('.sw').count() === 1, 'the Color row shows the current color')
  await colorRow.click(); await page.waitForTimeout(400)
  const texts = (await sheet.locator('.it').allInnerTexts()).map(t => t.trim())
  expect(JSON.stringify(texts) === JSON.stringify(['Color', ...names]), 'the sheet shows a back row and the colors: ' + JSON.stringify(texts))
  const rowH = await sheet.locator('.it').nth(1).evaluate(el => el.getBoundingClientRect().height)
  expect(rowH >= 48, 'sheet rows are 48px: ' + rowH)
  await sheet.locator('.it', { hasText: 'Green' }).click(); await page.waitForTimeout(600)
  expect(await markOf(withSystem) === 'Green', 'a tap saves at once')
  expect(!(await page.locator('.d-menu.msheet').count()), 'a tap closes the sheet')
} catch (error) {
  failures.push('Threw: ' + error.message)
  if (page) await page.screenshot({ path: join(temp, 'failure.png') }).catch(() => {})
} finally {
  await browser.close(); server.kill()
}
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n') + '\n' + temp); process.exit(1) }
console.log('Project color: Color after Rename with a submenu that saves at once (1440, a tap at 768), one rail with Default first, Save on a project without a system, Cancel and a refused save leave no color, and the phone sheet (sc-project-color, -menu, sc-phone-project-color-menu, sc-phone-project-color)')
