// D146 Clean up components (sc-clean-group, -ask, -change, -applied, -undone and their phone frames): "Clean up my components."
// finds what is written out more than once in a small app, Declar says it will run a copy of it first, checks it there, and drafts
// one change; Apply makes the component, Undo gives every byte back; when the parts may differ it asks, and Keep separate changes
// nothing. The app really is built and opened, and its copy can't reach a service on this computer. At 1440 and 390.
// Uses the stand-in agent. Runs the built app (npm run build:local first). Needs Google Chrome and a Mac.  node scripts/e2e-parts.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { constants, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright-core'
import { look } from '../server/screen-proof.ts'
import { sized } from './e2e-size.mjs'

if (process.platform !== 'darwin') { console.log('Skipped: an app is only run on a Mac'); process.exit(0) }
const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-parts-'))), home = join(temp, 'home')
mkdirSync(home, { recursive: true })
// Where the packages are, also from a worktree that uses the main folder's
const packages = dirname(dirname(createRequire(import.meta.url).resolve('react/package.json')))
// Stands for the person's own database: the app's copy asks it for data as it starts, and must not get through
let reached = 0
const service = createServer((_, res) => { reached++; res.end('{}') })
await new Promise(done => service.listen(0, '127.0.0.1', done))
const err = text => '<p role="alert" className="rounded bg-red-100 p-2 text-red-700">' + text + '</p>', link = (to, text) => '<a href="' + to + '" className="rounded-full border px-3 py-1">' + text + '</a>'
const page = (name, ...body) => 'export function ' + name + '() {\n  return (\n    <section>\n' + body.map(line => '      ' + line + '\n').join('') + '    </section>\n  )\n}\n'
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' }).trim()
// Every app here is developed with a plugin that writes each element's source line into the page, as Lovable's does. odd: it also
// draws a new component file in another color, so a join of these is wrong however it is written
const tagger = odd => `const tagger = { name: 'tagger', enforce: 'pre', transform(code, id) {
  if (!id.endsWith('.tsx')) return
  const file = id.slice(process.cwd().length + 1), tagged = code.split('\\n').map((line, i) => line.replace(/<(p|a|section)(?=[ >])/g, (all, tag) => all + ' data-lov-id="' + file + ':' + (i + 1) + '" data-lov-name="' + tag + '" data-component-line="' + (i + 1) + '"')).join('\\n')
  return ${odd} && !/\\/(login|join|top|main)\\.tsx$/.test(id) ? tagged.replace('text-red-700', 'text-red-600') : tagged
} }
`
function app(name, odd = false) {
  const path = join(home, 'Projects', name)
  const files = {
    'package.json': JSON.stringify({ name, private: true, type: 'module', scripts: { dev: 'vite', build: 'vite build' }, dependencies: { react: '19', 'react-dom': '19' } }),
    '.gitignore': 'node_modules\ndist\n', 'index.html': '<!doctype html><title>App</title><div id="root"></div><script type="module" src="/src/main.tsx"></script>\n',
    'vite.config.js': 'await fetch("http://127.0.0.1:' + service.address().port + '").catch(() => undefined)\n' + tagger(odd) + 'export default { plugins: [tagger], esbuild: { jsx: "automatic" } }\n',
    'src/app.css': 'body { background: #fff }\n.dark body { background: #111 }\n',
    'src/main.tsx': 'import "./app.css"\nimport { createRoot } from "react-dom/client"\nimport { Login } from "./login"\nimport { Join } from "./join"\nimport { Top } from "./top"\ncreateRoot(document.getElementById("root")!).render(<><Top /><Login /><Join /></>)\n',
    'src/login.tsx': page('Login', err('Wrong name'), err('Wrong password')), 'src/join.tsx': page('Join', err('Email is taken'), link('/login', 'Sign in')),
    'src/top.tsx': page('Top', link('/login', 'Sign in'), link('/', 'Home'), link('/', 'Home'))
  }
  for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
  cpSync(packages, join(path, 'node_modules'), { recursive: true, mode: constants.COPYFILE_FICLONE, verbatimSymlinks: true, filter: from => !/node_modules\/(\.cache|\.vite[^/]*)$/.test(from) })
  git(path, 'init', '-q', '-b', 'main'); git(path, 'add', '-A'); git(path, 'commit', '-qm', 'init')
  return path
}
const failures = [], expect = (ok, what) => { if (!ok) failures.push(what) }
const browser = sized(await chromium.launch({ channel: 'chrome' })), servers = []
async function serve() {
  const p = await freePort(), data = join(temp, 'data-' + p)
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
  const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
  servers.push(spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(p)], { cwd: home, env, stdio: 'ignore' }))
  const url = 'http://127.0.0.1:' + p
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
  return url
}
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
const get = (url, path) => fetch(url + path).then(r => r.json())

let shot
/** How the check reads a style: its spelling doesn't count, everything in it does */
async function styles() {
  const pages = ['color:transparent;width:auto;--x:1', 'color: transparent; width: auto; --x: 1;', 'color:transparent;width:10px;--x:1', 'color:transparent;--x:1', 'color:transparent;width:auto;--x:2']
  const site = createServer((req, res) => { const [, tag, i] = req.url.split('/'), style = pages[i]; res.setHeader('content-type', 'text/html'); res.end(style ? '<!doctype html><title>t</title><body>' + (tag === 'svg' ? '<svg width="20" height="20" style="' + style + '"></svg>' : '<p style="' + style + '">Hi</p>') : '') })
  await new Promise(done => site.listen(0, '127.0.0.1', done))
  const context = await browser.newContext(), base = 'http://127.0.0.1:' + site.address().port
  for (const tag of ['p', 'svg']) {
    const doms = []
    for (const i of pages.keys()) doms.push((await look(context, base, '/' + tag + '/' + i, 'Light', { width: 390, height: 844 }, join(temp, 'style.png'), 'data-n'))?.dom)
    expect(doms.every(Boolean), 'the check opened every ' + tag + ' style page')
    expect(doms[0] === doms[1], 'one ' + tag + ' style spelled two ways reads the same')
    for (const [i, what] of [[2, 'a changed value'], [3, 'a missing declaration'], [4, 'a changed custom property']]) expect(doms[0] !== doms[i], what + ' in a ' + tag + ' style still counts')
  }
  await context.close(); site.close(); site.closeAllConnections()
}
/** What isn't the app's look is left out, and nothing beside it: Lovable's source lines, a chart's 14th decimal, a color on its way to Dark */
async function same() {
  const mia = (line, more = '', text = 'Hi') => '<p class="a" data-lov-id="src/pages/About.tsx:' + line + ':4" data-lov-name="p" data-component-path="src/pages/About.tsx" data-component-line="' + line + '" data-component-file="About.tsx" data-component-name="p" data-component-content="%7B%22l%22%3A' + line + '%7D"' + more + '>' + text + '</p>'
  const line = (d, more = 'stroke-width="2"') => '<svg width="200" height="200"><path d="' + d + '" stroke="#ff0000" ' + more + '/><circle cx="10.000000000000002" cy="9" r="3"/></svg>'
  const pages = {
    lov1: mia(6), lov2: mia(7), lovData: mia(7, ' data-component="x"'), lovState: mia(7, ' data-component-lines="7"'), lovText: mia(7, '', 'Ho'), lovClass: mia(7).replace('class="a"', 'class="b"'),
    chart1: line('M0,127.11000000000001L50,3.061616997868383e-17'), chart2: line('M0,127.11L50,0'), chartMoved: line('M0,127.12L50,0'), chartNear: line('M0,127.1101L50,0'),
    chartWide: line('M0,127.11L50,0', 'stroke-width="2.0000001"'), chartColor: line('M0,127.11L50,0').replace('#ff0000', '#ff0001'), dark: '<style>:root{--side:#fff}.dark{--side:#1f2937}aside{width:256px;height:700px;background:var(--side);transition:all .3s}a{display:block;transition:all .3s}</style><aside>' + '<a>Link</a>'.repeat(20) + '</aside>'
  }
  const site = createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>t</title><body>' + (pages[req.url.slice(1)] ?? '')) })
  await new Promise(done => site.listen(0, '127.0.0.1', done))
  const context = await browser.newContext(), base = 'http://127.0.0.1:' + site.address().port, file = join(temp, 'same.png'), dom = {}
  for (const name of Object.keys(pages)) dom[name] = (await look(context, base, '/' + name, 'Light', { width: 390, height: 844 }, file, 'data-n'))?.dom
  expect(Object.values(dom).every(Boolean), 'the check opened every page')
  expect(dom.lov1 === dom.lov2, 'Lovable’s source lines don’t count')
  for (const name of ['lovData', 'lovState', 'lovText', 'lovClass']) expect(dom[name] !== dom.lov1, name + ' beside Lovable’s source lines still counts')
  expect(dom.chart1 === dom.chart2, 'a chart’s 14th decimal doesn’t count')
  for (const name of ['chartMoved', 'chartNear', 'chartWide', 'chartColor']) expect(dom[name] !== dom.chart2, name + ' still counts')
  // The theme is switched with nothing on its way: at once after the switch, the color is the one it ends at
  const looks = []
  for (let i = 0; i < 4; i++) { await look(context, base, '/dark', 'Dark', { width: 1440, height: 900 }, file, 'data-n'); looks.push(readFileSync(file).toString('base64')) }
  expect(new Set(looks).size === 1, 'a sidebar that fades to Dark looks the same each time')
  await context.close(); site.close(); site.closeAllConnections()
}

try {
  await styles()
  await same()
  for (const width of [1440, 390]) {
    const at = what => what + ' at ' + width, url = await serve(), path = app('shop-' + width)
    const id = (await post(url, '/api/workspace/open', { path })).repo.id
    await post(url, '/api/workspace/' + id + '/init', { mode: 'blank', name: 'shop-' + width })
    git(path, 'add', '-A'); git(path, 'commit', '-qm', 'system')
    const parts = async () => (await get(url, '/api/workspace/' + id)).proposals.filter(p => p.origin?.kind === 'part')
    const view = await browser.newPage({ viewport: width === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
    view.setDefaultTimeout(20000); shot = view
    const errors = []; view.on('pageerror', error => errors.push(error.message))
    const talk = async () => { if (width === 390) await view.getByRole('tab', { name: 'Conversation' }).first().click() }
    const button = name => view.getByRole('button', { name, exact: true }).last()
    await view.goto(url + '/#/p/' + id); await view.waitForTimeout(800); await talk()
    await view.locator('textarea').first().fill('Clean up my components.'); await view.keyboard.press('Enter')
    // Its first run is said first, and nothing runs until the person taps
    const run = view.locator('.qcard'); await run.waitFor()
    expect((await run.innerText()).includes('I’ll run npm run build and npm run dev in a temporary copy. Your own files don’t change, and both stop when I’m done.'), at('the card names what it runs: ' + JSON.stringify(await run.innerText())))
    let [draft] = await parts()
    expect(draft?.title === 'Error message' && draft.origin.places.length === 3 && !draft.origin.proof, at('the first part is drafted, not checked: ' + JSON.stringify(draft?.title)))
    const refused = await post(url, '/api/workspace/' + id + '/decision', { id: draft.id, decision: 'apply' })
    expect(/hasn’t been checked/.test(refused.error ?? ''), at('an unchecked change can’t be applied: ' + JSON.stringify(refused.error)))
    if (process.env.SHOTS) await view.screenshot({ path: join(process.env.SHOTS, 'parts-run-' + width + '.png') })
    await run.getByRole('button', { name: /^Run them/ }).click()
    for (let i = 0; i < 120 && !(await parts())[0]?.origin.proof; i++) await new Promise(done => setTimeout(done, 1000))
    draft = (await parts())[0]
    expect(draft?.origin.proof?.built && draft.origin.proof.seen.length === 3, at('the copy was built and all 3 places were seen: ' + JSON.stringify(draft?.origin.proof)))
    expect(reached === 0, at('the app’s copy reached a service on this computer ' + reached + ' times'))
    expect(git(path, 'status', '--porcelain') === '', at('nothing changed before Apply'))
    await button('Review').click(); await view.locator('.cp').first().waitFor(); await view.locator('.cp .cpr .cvb[aria-expanded="false"]').first().click()
    expect(/all 3 places/i.test(await view.locator('.cp').first().innerText()), at('the page says what was checked: ' + await view.locator('.cp').first().innerText()))
    // Its picture arrives: the component, as the app draws it
    const asked = Date.now(), pictured = await view.waitForFunction(() => { const all = [...document.querySelectorAll('.cp .cpshot img')]; return all.length === 1 && all.every(img => img.complete && img.naturalWidth > 0) }, undefined, { timeout: 15000 }).then(() => true, () => false)
    expect(pictured, at('the picture shows'));
    // The app has a Dark mode, so its Dark picture was taken too, and the card shows it once Declar is dark
    const [shotOf] = draft.origin.proof.pictures, shown = () => view.locator('.cp .cpshot img').first().getAttribute('src')
    expect(!!shotOf.dark && shotOf.dark !== shotOf.after, at('a Dark picture beside the Light one: ' + JSON.stringify(shotOf)))
    expect((await shown()).endsWith(shotOf.after), at('Light shows the Light one: ' + await shown()))
    await view.evaluate(() => { document.documentElement.dataset.theme = 'dark' }); await view.waitForTimeout(500)
    expect((await shown()).endsWith(shotOf.dark), at('Dark shows the Dark one: ' + await shown()))
    if (process.env.SHOTS) await view.screenshot({ path: join(process.env.SHOTS, 'parts-dark-' + width + '.png') })
    await view.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    if (process.env.SHOTS) console.log('pictures after', Date.now() - asked, 'ms')
    if (process.env.SHOTS) await view.waitForTimeout(500)
    if (process.env.SHOTS) await view.screenshot({ path: join(process.env.SHOTS, 'parts-change-' + width + '.png'), fullPage: true })
    // Every check row is whole: no name cut, nothing past the edge
    expect(await view.locator('.cp .pf').evaluateAll(rows => rows.every(row => { const edge = row.getBoundingClientRect().right + 1; return [...row.children].every(el => el.getBoundingClientRect().right <= edge && el.scrollWidth <= el.clientWidth + 1) })), at('the rows fit'))
    await button('Apply change').click()
    for (let i = 0; i < 50 && (await parts())[0].status !== 'applied'; i++) await new Promise(done => setTimeout(done, 200))
    if (process.env.SHOTS) await view.waitForTimeout(400).then(() => view.screenshot({ path: join(process.env.SHOTS, 'parts-applied-' + width + '.png') }))
    expect(/<ErrorMessage>Wrong name<\/ErrorMessage>/.test(readFileSync(join(path, 'src/login.tsx'), 'utf8')), at('Apply uses the component'))
    await button('Undo').click()
    for (let i = 0; i < 50 && git(path, 'status', '--porcelain', 'src'); i++) await new Promise(done => setTimeout(done, 200))
    expect(git(path, 'status', '--porcelain', 'src') === '', at('Undo gives every file back: ' + git(path, 'status', '--porcelain', 'src')))
    // The next one may be two things: it asks, and Keep separate changes nothing
    await talk(); await button('Next part').click(); await button('Keep separate').waitFor()
    expect(await button('Same thing').isVisible(), at('both answers show'))
    await button('Keep separate').click()
    for (let i = 0; i < 50 && (await parts()).some(p => p.status === 'pending'); i++) await new Promise(done => setTimeout(done, 200))
    expect(!(await parts()).some(p => p.status === 'pending') && git(path, 'status', '--porcelain', 'src') === '', at('Keep separate leaves them as they are'))
    expect(!errors.length, at('page errors: ' + errors.join(' | ')))
    await view.close()
  }
  // A join that comes out in another color is turned down, for that color and not for the lines that moved
  const url = await serve(), path = app('odd', true), id = (await post(url, '/api/workspace/open', { path })).repo.id
  await post(url, '/api/workspace/' + id + '/init', { mode: 'blank', name: 'odd' })
  git(path, 'add', '-A'); git(path, 'commit', '-qm', 'system')
  const view = await browser.newPage({ viewport: { width: 1440, height: 900 } }); view.setDefaultTimeout(20000); shot = view
  await view.goto(url + '/#/p/' + id); await view.waitForTimeout(800)
  await view.locator('textarea').first().fill('Clean up my components.'); await view.keyboard.press('Enter')
  await view.locator('.qcard').getByRole('button', { name: /^Run them/ }).click()
  const why = () => { try { return JSON.parse(execFileSync('sh', ['-c', 'cat "$0"/data-*/workspaces/*/parts.json | tail -c 20000', temp], { encoding: 'utf8' }).replace(/^[\s\S]*\}\s*(?=\{\s*")/, '')).refused ?? [] } catch { return [] } }
  for (let i = 0; i < 180 && !why().length; i++) await new Promise(done => setTimeout(done, 1000))
  expect(/look the same after/.test(why()[0] ?? '') && /text-red-600/.test(why()[0]) && !/data-lov-id/.test(why()[0]), 'a join in another color is refused for that color: ' + JSON.stringify(why()))
  expect(git(path, 'status', '--porcelain', 'src') === '', 'a refused join changes nothing')
} catch (error) { failures.push('stopped: ' + error.message.split('\n').slice(0, 3).join(' ')); await shot?.screenshot({ path: join(tmpdir(), 'declar-e2e-parts.png') }).catch(() => {}) }
finally {
  await browser.close(); service.close(); service.closeAllConnections()
  for (const server of servers) server.kill()
  await new Promise(done => setTimeout(done, 500))
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
if (failures.length) { console.log('FAILED\n- ' + failures.join('\n- ')); process.exit(1) }
console.log('Component cleanup: found, checked in a shut-in copy, applied, undone, asked about; at 1440 and 390')
process.exit(0)
