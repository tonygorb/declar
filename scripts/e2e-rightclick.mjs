// Right-click on rows (build questions 16 Dec 21:50, Components › Overlays "Right-click on a row"): every row or card with a …
// menu opens the same menu on right-click, at the pointer, with the same items in the same order and no shortcut hints, and the
// row keeps its hover fill while it is open. Token rows, Projects cards, sidebar projects, Trash cards and move-in pairs here;
// outside-agent rows in e2e-agents. Runs the built app (npm run build:local first). Needs Google Chrome. node scripts/e2e-rightclick.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-rightclick-')))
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
  const id = (await post(url, '/api/workspace/open', { path: repo('tokens') })).repo.id
  await post(url, '/api/workspace/open', { path: repo('old') })
  // A move-in waiting with a pair: shop's --page meets the system's page (D081, move-in.tsx)
  const shop = join(home, 'Projects', 'shop'); mkdirSync(join(shop, 'src'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main', shop])
  writeFileSync(join(shop, 'src/app.css'), ':root {\n  --surface-canvas: #FAFAFA;\n  --ink-base: #222222;\n}\n')
  const moved = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', "const s = await import(process.argv[1]); const m = await import(process.argv[2]); const app = s.getRepo(process.argv[3]); const p = m.draftMoveIn(app, m.incomingOf({ path: process.argv[4] }), 'tokens', { path: process.argv[4] }); console.log(JSON.stringify({ id: app.id, proposal: p.id, pairs: p.origin.pairs.length }))",
    join(root, 'server/store.ts'), join(root, 'server/merge.ts'), shop, join(home, 'Projects', 'tokens')], { env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data } }).toString().trim().split('\n').at(-1))
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(15000); shot = page
  const hover = await page.goto(url + '/#/projects').then(() => page.evaluate(() => { const d = document.createElement('div'); d.style.background = 'var(--hover)'; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c }))
  const items = () => page.locator('.d-menu').last().evaluate(m => [...m.children].map(c => c.classList.contains('sep') ? '—' : [...c.childNodes].filter(n => !(n.tagName === 'SMALL' || n.classList?.contains('sp'))).map(n => n.textContent).join('').trim()))
  const hints = () => page.locator('.d-menu').last().evaluate(m => [...m.querySelectorAll('.it > small')].filter(s => s.offsetParent).length)
  // Open the … menu, then right-click the row at a point, and compare
  const compare = async (kind, row, more, point = { x: 60, y: 0.5 }) => {
    step = kind
    await row.hover(); await more.click(); await page.waitForTimeout(300)
    const viaMore = await items(); await page.keyboard.press('Escape'); await page.waitForTimeout(200)
    const box = await row.boundingBox()
    const x = Math.round(box.x + point.x), y = Math.round(box.y + box.height * point.y)
    await page.mouse.click(x, y, { button: 'right' }); await page.waitForTimeout(350)
    const viaRight = await items(), where = await page.locator('.d-menu').last().boundingBox()
    expect(viaMore.length > 0 && JSON.stringify(viaMore) === JSON.stringify(viaRight), kind + ': the same items, ' + JSON.stringify([viaMore, viaRight]))
    // A corner sits at the pointer: below and to the right, or flipped above or to the left where the window has no room
    const near = (a, b) => Math.abs(a - b) <= 1
    expect((near(where.x, x) || near(where.x + where.width, x)) && (near(where.y, y) || near(where.y + where.height, y)), kind + ': at the pointer, ' + JSON.stringify([where.x, where.y, where.width, where.height, x, y]))
    expect(await hints() === 0, kind + ': no shortcut hints')
    return async check => { await check?.(); await page.keyboard.press('Escape'); await page.waitForTimeout(200) }
  }

  // Token rows have no … menu on a phone (the Table hides .rowmore there), so nothing to right-click under a phone-sized E2E_SIZE
  const phone = page.viewportSize().width < 600
  if (!phone) {
    await page.goto(url + '/#/p/' + id + '/color/tokens'); await page.waitForTimeout(1200)
    const token = page.locator('.pt .tr:visible', { has: page.locator('[title="action.soft"]') }).first()
    await (await compare('token row', token, token.getByRole('button', { name: 'More for action.soft' })))(async () => {
      expect(await token.evaluate(r => getComputedStyle(r).backgroundColor) === hover, 'token row: keeps its hover fill while the menu is open')
    })
  }

  await page.goto(url + '/#/projects'); await page.waitForTimeout(1200)
  const card = page.locator('.gcard:not(.new)', { has: page.locator('b', { hasText: /^tokens$/ }) })
  await (await compare('Projects card', card, card.getByRole('button', { name: /^More for / }), { x: 60, y: 0.3 }))()
  // A phone has no sidebar on screen: it is a drawer, opened from the head
  if (!phone) {
    const side = page.locator('nav .pj', { hasText: 'tokens' }).first()
    step = 'sidebar project'
    const sb = await side.boundingBox()
    await side.click({ button: 'right', position: { x: 20, y: sb.height / 2 } }); await page.waitForTimeout(350)
    const sideItems = await items(), sideAt = await page.locator('.d-menu').last().boundingBox()
    expect(sideItems.includes('Rename') && Math.abs(sideAt.x - (sb.x + 20)) <= 1, 'sidebar project: its menu at the pointer, ' + JSON.stringify([sideItems, sideAt.x, sb.x + 20]))
    await page.keyboard.press('Escape')
  }

  // Trash: move "old" there, then its card
  const oldId = (await post(url, '/api/workspace/open', { path: join(home, 'Projects', 'old') })).repo.id
  await post(url, '/api/trash', { id: oldId })
  await page.goto(url + '/#/projects/trash'); await page.reload(); await page.waitForTimeout(1200)
  // A phone's Trash card opens its sheet on a tap and has no … (Trash in pages.tsx, compact)
  if (!phone) {
    const trashed = page.locator('.gcard').first()
    await (await compare('Trash card', trashed, trashed.getByRole('button', { name: /^More for / }), { x: 60, y: 0.3 }))()
  }

  step = 'move-in pair'
  expect(moved.pairs > 0, 'move-in pair: the fixture drafts a pair, ' + JSON.stringify(moved))
  await post(url, '/api/workspace/open', { path: shop })
  await page.goto(url + '/#/p/' + moved.id + '/changes/all/' + moved.proposal); await page.reload(); await page.waitForTimeout(1500)
  const pair = page.locator('.mvr').first()
  await (await compare('move-in pair', pair, pair.getByRole('button', { name: 'More' }), { x: 20, y: 0.3 }))()
  await page.close()
} catch (error) { failures.push(step + ': ' + error.message.split('\n')[0]); if (process.env.SHOT && shot) await shot.screenshot({ path: process.env.SHOT }).catch(() => {}) }
finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Right-click on a token row, a Projects card, a sidebar project, a Trash card and a move-in pair opens its … menu at the pointer, same items, no hints')
