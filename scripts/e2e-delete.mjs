// Delete a connected project (build questions 16 Dec 21:30, sc-remove-project-connected): Delete now forgets Declar's data for the
// project, apps.json with it, so the dialog names the apps connected to its system and says their agents stop reading it. A project
// with none keeps the plain line (sc-remove-project). Stand-in app folders and a scratch HOME only.
// Runs the built app (npm run build:local first). Needs Google Chrome. node scripts/e2e-delete.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-delete-')))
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
  return { url, data }
}
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())

try {
  const { url, data } = await serve()
  const ids = {}
  for (const name of ['declar', 'pair', 'many', 'plain']) ids[name] = (await post(url, '/api/workspace/open', { path: repo(name) })).repo.id
  // Stand-in apps connected to the systems: only their folders' names matter here
  const link = (name, apps) => { mkdirSync(join(data, 'workspaces', ids[name]), { recursive: true }); writeFileSync(join(data, 'workspaces', ids[name], 'apps.json'), JSON.stringify(apps.flatMap(app => ['claude', 'codex'].map(agent => ({ path: join(home, 'Apps', app), agent, since: new Date().toISOString() }))))) }
  link('declar', ['studio']); link('pair', ['studio', 'shop']); link('many', ['studio', 'shop', 'kiosk'])
  for (const name of Object.keys(ids)) await post(url, '/api/trash', { id: ids[name] })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(15000); shot = page
  await page.goto(url + '/#/projects/trash'); await page.waitForTimeout(1200)
  const plainLine = name => 'Its conversations, pending changes and Check results are deleted. You can’t undo this. Your folder ' + join(home, 'Projects', name) + ' isn’t touched.'
  const want = {
    declar: plainLine('declar') + ' studio is connected to this system, so its agents stop reading it.',
    pair: plainLine('pair') + ' studio and shop are connected to this system, so their agents stop reading it.',
    many: plainLine('many') + ' 3 apps are connected to this system, so their agents stop reading it.',
    plain: plainLine('plain')
  }
  for (const name of Object.keys(want)) {
    step = name === 'plain' ? 'sc-remove-project' : 'sc-remove-project-connected'
    const card = page.locator('.gcard', { has: page.locator('b', { hasText: new RegExp('^' + name + '$') }) })
    await card.hover(); await card.getByRole('button', { name: /^More for / }).click()
    await page.locator('.d-menu .it', { hasText: 'Delete now…' }).click()
    const dialog = page.locator('.d-dialog'); await dialog.waitFor()
    const title = (await dialog.locator('h3, h2').first().innerText()).trim(), lede = (await dialog.locator('p').first().innerText()).trim()
    expect(title === 'Delete ' + name + ' permanently?' && lede === want[name], step + ' (' + name + '): ' + JSON.stringify([title, lede]))
    await dialog.getByRole('button', { name: 'Cancel' }).click(); await dialog.waitFor({ state: 'detached' })
  }
  await page.close()
} catch (error) { failures.push(step + ': ' + error.message.split('\n')[0]); if (process.env.SHOT && shot) await shot.screenshot({ path: process.env.SHOT }).catch(() => {}) }
finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Delete a project from Trash: one, two and three connected apps say their agents stop reading it, and a project with none keeps the plain line')
