// The Components page and a component's own page draw once, right for their state (24 Dec): while Declar hasn't said yet whether
// the components run, only what is there either way shows, the title and the search. The tiles of a system with no app never show for
// one with an app, and nothing drawn moves after. With the answer 300 ms and 3 s late, before the yes, while the copy starts, and with
// it running. At 1440 and 390. Runs the built app (npm run build:local first). Needs Google Chrome.  node scripts/e2e-live-first.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-live-first-')))
const home = join(temp, 'home'), app = join(home, 'Projects', 'shop'), data = join(temp, 'data')
const put = (file, text) => { mkdirSync(join(app, file, '..'), { recursive: true }); writeFileSync(join(app, file), text) }
put('package.json', JSON.stringify({ name: 'shop', scripts: { dev: 'vite' }, dependencies: { react: '*', vite: '*' } }))
put('src/ui/button.tsx', 'export function Button() { return <button>Save</button> }'); put('src/ui/card.tsx', 'export function Card() { return <div /> }')
put('src/page.tsx', "import { Button } from './ui/button'\nimport { Card } from './ui/card'\nexport const Page = () => <Card><Button /></Card>")
put('.declar/system.json', JSON.stringify({ version: 2, name: 'shop', description: '', modes: ['Light', 'Dark'], guidelines: {}, tokens: {},
  components: Object.fromEntries(['button', 'card'].map(id => [id, { name: id === 'card' ? 'Card' : 'Button', description: '', source: 'src/ui/' + id + '.tsx', specimen: id, example: '' }])) }))
const git = (...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: app })
git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'init')
mkdirSync(data, { recursive: true }); writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))

const failures = [], port = await freePort(), url = 'http://127.0.0.1:' + port
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: home, stdio: 'ignore',
  env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) } })
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const { repo: { id } } = await (await fetch(url + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: app }) })).json()
  for (const [width, height] of [[1440, 900], [390, 844]]) for (const late of [300, 3000]) for (const state of ['off', 'starting', 'ready']) for (const view of ['', '/button']) {
    const page = await browser.newPage({ viewport: { width, height } }), what = `${view ? 'Button’s page' : 'The list'}, ${state}, ${late} ms late, at ${width}`
    await page.addInitScript(() => {
      window.__seen = []
      const frame = () => {
        const all = s => document.querySelectorAll(s).length, box = s => (e => e ? (r => [r.x, r.y].map(Math.round).join())(e.getBoundingClientRect()) : '')(document.querySelector(s))
        const now = { old: all('.body .stage:not(.ltile), .body img.real, .body .canvas'), row: all('.behind'), rows: all('.crows > a'), tiles: all('.ltile'), live: all('.lpage .sec'), input: box('input[placeholder="Search components"]'), first: box('.crows > a, .ctiles > a, .clist > a, .lpage .sec') }, said = JSON.stringify(now)
        if (said !== JSON.stringify(window.__seen.at(-1))) window.__seen.push(now)
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
    // The answer itself, with the state it is asked for: the copy never runs here
    await page.route(/\/live$/, async route => {
      const got = await route.fetch(), json = await got.json()
      if (state !== 'off') Object.assign(json, { state, agreed: true, waiting: [], ...(state === 'ready' ? { tiles: url + '/none', components: { button: { v: '1', takes: false, frame: url + '/none' }, card: { v: '1', takes: false, frame: url + '/none' } } } : {}) })
      await new Promise(done => setTimeout(done, late)); await route.fulfill({ response: got, json }).catch(() => {})
    })
    await page.goto(url + '/#/p/' + id + '/components' + view)
    await page.locator(view ? '.lpage .sec' : '.crows > a, .ctiles > a, .clist > a').first().waitFor({ timeout: 15000 }).catch(() => failures.push(what + ': nothing was drawn'))
    await page.waitForTimeout(700)
    const seen = await page.evaluate(() => window.__seen), end = seen.at(-1), drawn = seen.filter(f => f.first)
    if (seen.some(f => f.old)) failures.push(what + ': the tiles of a system with no app showed')
    if (seen.some(f => (f.row || f.rows || f.tiles || f.live) && !f.first)) failures.push(what + ': a part showed before the rest')
    if (new Set(drawn.map(f => f.first)).size > 1 || new Set(seen.map(f => f.input).filter(Boolean)).size > 1) failures.push(what + ': it moved after it was drawn: ' + JSON.stringify(seen))
    if (!view && (state === 'ready' ? end.rows || end.tiles !== 2 : end.rows !== 2 || end.row !== 1)) failures.push(what + ': the list isn’t the one for its state: ' + JSON.stringify(end))
    if (new Set(drawn.map(f => f.rows + ' ' + f.row)).size > 1) failures.push(what + ': one list showed and then another: ' + JSON.stringify(seen))
    await page.unrouteAll({ behavior: 'ignoreErrors' }); await page.close()
  }
} finally { await browser.close(); server.kill() }
if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
console.log('Components and a component’s page draw once, right for their state, with the answer 300 ms and 3 s late, at 1440 and 390')
