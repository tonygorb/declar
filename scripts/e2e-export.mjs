// 4.15 Export (build questions 16 Dec 21:45, 21:35, 21:52, 21:58): Modes is a select once a system has 2 or more modes, with no
// Includes row; a multi-file export makes one toast; Export from a Projects card stays on Projects and from an area page stays on
// it; many modes are counted and slugged into file names. Files land in the scratch HOME's Downloads only.
// Runs the built app (npm run build:local first). Needs Google Chrome. node scripts/e2e-export.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'
import * as words from '../shared/platform.ts'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-export-')))
const home = join(temp, 'home')
mkdirSync(home, { recursive: true })
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const color = (light, dark) => ({ type: 'color', value: hex(light), ...(dark ? { modes: { Dark: hex(dark) } } : {}), description: '' })
const ref = key => ({ type: 'color', value: '{' + key + '}', description: '' })
const repo = (name, modes) => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  const tokens = { 'action.primary': { type: 'color', value: hex('#304EE2'), modes: Object.fromEntries(modes.slice(1).map(m => [m, hex('#7C93FF')])), description: '' }, 'spacing.1': { type: 'dimension', value: { value: 4, unit: 'px' }, description: '' } }
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name: 'declar', description: '', modes, components: {}, guidelines: {}, tokens }))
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

const downloads = join(home, 'Downloads')
const files = () => existsSync(downloads) ? readdirSync(downloads).sort() : []
const clear = () => rmSync(downloads, { recursive: true, force: true })

try {
  const url = await serve()
  const two = (await post(url, '/api/workspace/open', { path: repo('two', ['Light', 'Dark']) })).repo.id
  const many = ['Light', 'Light high contrast', 'Light colorblind', 'Light tritanopia', 'Dark', 'Dark high contrast', 'Dark colorblind', 'Dark tritanopia', 'Dark dimmed']
  const nine = (await post(url, '/api/workspace/open', { path: repo('nine', many) })).repo.id
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(15000); shot = page
  const dialog = page.locator('.d-dialog')
  // The toast that names this export (an earlier one may still be fading)
  const toast = async name => { const t = page.locator('.d-toast', { hasText: name }).last(); await t.waitFor({ timeout: 8000 }).catch(() => {}); return (await t.innerText().catch(() => '')).replace(/\s+/g, ' ').trim() }
  const fromCard = async title => {
    await page.goto(url + '/#/projects'); await page.waitForTimeout(1000)
    const card = page.locator('.gcard:not(.new)', { has: page.locator('small', { hasText: '/' + title }) })
    await card.hover(); await card.getByRole('button', { name: /^More for / }).click()
    await page.locator('.d-menu .it', { hasText: 'Export…' }).click(); await dialog.waitFor()
  }
  const format = name => dialog.getByRole('radio', { name: new RegExp('^' + name) }).click()
  const pickMode = async name => { await dialog.getByRole('button', { name: 'Modes' }).click(); await page.locator('.d-menu .it', { hasText: new RegExp('^' + name + '$') }).click() }

  step = 'sc-projects-export'
  clear(); await fromCard('two')
  const rows = await dialog.locator('.np-o small').allInnerTexts()
  expect(JSON.stringify(rows) === JSON.stringify(['One file, Light and Dark as sets (DTCG 2025.10)', ':root for Light, [data-theme="dark"] for Dark', 'One file per mode, ready for Figma’s Import']), 'sc-export: the format lines ' + JSON.stringify(rows))
  const labels = await dialog.locator('.psr > span:first-child').allInnerTexts()
  expect(JSON.stringify(labels) === '["Modes"]' && (await dialog.getByRole('button', { name: 'Modes' }).innerText()).trim() === 'All modes', 'sc-export: Modes alone, a select reading All modes, ' + JSON.stringify(labels))
  step = 'sc-export-css'
  await format('CSS variables'); await dialog.getByRole('button', { name: 'Export…' }).click()
  const css = await toast('declar.css')
  expect(css === 'Exported declar.css to Downloads ' + words.showInFiles && /#\/projects$/.test(page.url()), 'sc-projects-export-done: ' + JSON.stringify([css, page.url()]))
  expect(JSON.stringify(files()) === '["declar.css"]', 'sc-export-css-done: Downloads holds ' + JSON.stringify(files()))

  step = 'sc-export-figma'
  clear(); await fromCard('two'); await format('Figma variables'); await dialog.getByRole('button', { name: 'Export…' }).click()
  await page.waitForTimeout(800)
  const toasts = await page.locator('.d-toast').allInnerTexts()
  expect(toasts.length === 1 && toasts[0].replace(/\s+/g, ' ').trim() === 'Exported 2 files to Downloads ' + words.showInFiles, 'sc-export-figma-done: one toast, ' + JSON.stringify(toasts))
  expect(JSON.stringify(files()) === '["declar.dark.tokens.json","declar.light.tokens.json"]', 'sc-export-figma-done: ' + JSON.stringify(files()))

  step = 'sc-export-light'
  clear(); await fromCard('two'); await pickMode('Light')
  expect((await dialog.getByRole('button', { name: 'Modes' }).innerText()).trim() === 'Light', 'sc-export-light: the select reads Light')
  await dialog.getByRole('button', { name: 'Export…' }).click()
  expect(await toast('declar.light.tokens.json') === 'Exported declar.light.tokens.json to Downloads ' + words.showInFiles && JSON.stringify(files()) === '["declar.light.tokens.json"]', 'sc-export-light-done: ' + JSON.stringify(files()))

  step = 'sc-export-many-modes'
  clear(); await page.reload(); await fromCard('nine')
  const lines = await dialog.locator('.np-o small').allInnerTexts()
  expect(lines[0] === 'One file, 9 modes as sets (DTCG 2025.10)' && lines[1] === ':root for Light, [data-theme] for the other 8', 'sc-export-many-modes: ' + JSON.stringify(lines))
  await dialog.getByRole('button', { name: 'Modes' }).click()
  const menu = await page.locator('.d-menu').last().evaluate(m => ({ items: [...m.children].map(c => c.classList.contains('sep') ? '—' : c.innerText.trim()), scrolls: m.scrollHeight > m.clientHeight, h: Math.round(m.getBoundingClientRect().height) }))
  expect(menu.items.join('|') === ['All modes', '—', ...many].join('|') && menu.scrolls && menu.h <= 236, 'sc-export-many-modes: the menu ' + JSON.stringify(menu))
  await page.locator('.d-menu .it', { hasText: /^Dark dimmed$/ }).click()
  await dialog.getByRole('button', { name: 'Export…' }).click()
  expect(await toast('dark-dimmed') === 'Exported declar.dark-dimmed.tokens.json to Downloads ' + words.showInFiles, 'sc-export-many-modes-done: ' + JSON.stringify(files()))

  step = 'sc-spacing-export'
  clear(); await page.goto(url + '/#/p/' + two + '/spacing'); await page.waitForTimeout(1200)
  await page.getByRole('button', { name: 'More', exact: true }).first().click()
  const more = await page.locator('.d-menu').last().innerText()
  expect(more.trim() === 'Export…', 'sc-spacing-more: one item, ' + JSON.stringify(more))
  await page.locator('.d-menu .it', { hasText: 'Export…' }).click(); await dialog.waitFor()
  await dialog.getByRole('button', { name: 'Export…' }).click()
  expect(await toast('declar.resolver.json') === 'Exported declar.resolver.json to Downloads ' + words.showInFiles && /\/spacing$/.test(page.url()), 'sc-spacing-export-done: ' + JSON.stringify([files(), page.url()]))
  await page.close()
} catch (error) { failures.push(step + ': ' + error.message.split('\n')[0]); if (process.env.SHOT && shot) await shot.screenshot({ path: process.env.SHOT }).catch(() => {}) }
finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Export: Modes as a select with no Includes, one toast for several files, from Projects and from an area page it stays, nine modes counted and slugged')
