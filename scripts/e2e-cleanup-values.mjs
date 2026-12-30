// D124, every kind (23 Dec; sc-clean-report, sc-clean-change-run, sc-clean-change, -later, -colors and their phone frames): a
// cleanup that names text sizes besides colors. Review the cleanup asks to run the app first; the copy is built and opened with the
// change; then Apply writes both and Revert puts every byte back. Not now, and an app that can't be checked, name the colors alone.
// The app really is built and opened, with a stand-in for Tailwind: a Vite plugin that writes the few classes it uses. Uses the
// stand-in agent. Runs the built app (npm run build:local first). Needs Google Chrome and a Mac.  node scripts/e2e-cleanup-values.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { constants, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

if (process.platform !== 'darwin') { console.log('Skipped: an app is only run on a Mac'); process.exit(0) }
const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-values-'))), home = join(temp, 'home')
mkdirSync(home, { recursive: true })
// Where the packages are, also from a worktree that uses the main folder's
const packages = dirname(dirname(createRequire(import.meta.url).resolve('react/package.json')))
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' }).trim()
// Tailwind's own output for the classes below: names from @theme, and values typed in brackets
const plugin = wrong => `import { readFileSync } from 'node:fs'
const own = { name: 'small-tailwind', enforce: 'pre', transform(css, id) {
  if (!id.endsWith('globals.css')) return
  const used = [...new Set(readFileSync('src/main.tsx', 'utf8').match(/(?:text|bg)-(?:\\[[^\\]]+\\]|[a-z0-9]+)/g))].sort()
  const names = Object.fromEntries([...css.matchAll(/--(text|color)-([\\w]+):\\s*([^;]+);/g)].map(m => [m[1] + m[2], m[3]]))
  const rule = cls => { const [, kind, typed, name] = /^(text|bg)-(?:\\[(.+)\\]|(.+))$/.exec(cls), color = typed ? typed.startsWith('#') : names['color' + name], value = typed ?? (color || names['text' + name])
    return value ? '.' + cls.replace(/[^\\w-]/g, '\\\\$&') + ' { ' + (kind === 'bg' ? 'background-color' : color ? 'color' : 'font-size') + ': ' + (${wrong} && !typed && !color ? '12px' : value) + '; }' : '' }
  return css.replace(/@import[^;]+;/, '').replace(/@theme inline \\{[^}]*\\}/, '') + '\\n' + used.map(rule).join('\\n')
} }
export default { plugins: [own], esbuild: { jsx: 'automatic' } }
`
/** shows: 'blank' draws nothing, 'loader' covers the screen: a page that looks the same because nobody sees the change isn't compared */
function app(name, wrong = false, shows = '') {
  const path = join(home, 'Projects', name)
  const line = (cls, text) => '  <p className="' + cls + '">' + text + '</p>\n'
  const files = {
    'package.json': JSON.stringify({ name, private: true, type: 'module', scripts: { dev: 'vite', build: 'vite build' }, dependencies: { react: '19', 'react-dom': '19' } }),
    '.gitignore': 'node_modules\ndist\n', 'components.json': JSON.stringify({ tailwind: { css: 'src/globals.css' } }),
    'index.html': '<!doctype html><title>App</title><div id="root"></div><script type="module" src="/src/main.tsx"></script>\n', 'vite.config.js': plugin(wrong),
    'src/globals.css': '@import "tailwindcss";\n:root {\n  --background: #ffffff;\n  --foreground: #0a0a0a;\n}\n@theme inline {\n  --color-background: var(--background);\n  --color-foreground: var(--foreground);\n}\nbody { background: var(--background); color: var(--foreground); }\n',
    'src/main.tsx': 'import { createRoot } from "react-dom/client"\nimport "./globals.css"\ncreateRoot(document.getElementById("root")!).render(' + (shows === 'blank' ? 'location.hash !== "#never" ? null : ' : '') + '<main>\n'
      + (shows === 'loader' ? '  <div style={{ position: "fixed", inset: 0, background: "white" }}>Loading</div>\n' : '')
      + ['Made with', 'Shared', 'Saved'].map(t => line('text-[11px] bg-[#9BDF26]', t)).join('') + line('text-[11px]', 'Draft') + ['One', 'Two', 'Three'].map(t => line('text-[10px]', t)).join('') + line('text-[13px]', 'Once') + line('text-sm', 'More') + '  <svg width="20" height="20"><circle cx="10" cy="10" r="8" fill="#9BDF26" /></svg>\n</main>)\n'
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
// Asked over and over, a kept connection can be closed just as it is used again
const get = async (url, path) => { for (let i = 0; ; i++) try { return await fetch(url + path).then(r => r.json()) } catch (error) { if (i === 3) throw error; await new Promise(done => setTimeout(done, 500)) } }
const flat = text => text.replace(/\s+/g, ' ').trim()

let shot
try {
  for (const [name, width, wrong, shows] of [['wide', 1440, false], ['phone', 390, false], ['wrong', 1440, true], ['blank', 1440, false, 'blank'], ['loader', 1440, false, 'loader'], ['blankwrong', 1440, true, 'blank']]) {
    const at = what => what + ' (' + name + ')'
    const url = await serve(), path = app(name, wrong, shows), read = file => readFileSync(join(path, file), 'utf8'), kept = ['src/globals.css', 'src/main.tsx'], before = kept.map(read)
    const id = (await post(url, '/api/workspace/open', { path })).repo.id, run = await post(url, '/api/workspace/' + id + '/import-start', {})
    for (let i = 0; i < 100 && !(await get(url, '/api/workspace/' + id + '/import')).run?.proposal; i++) await new Promise(done => setTimeout(done, 200))
    const imported = (await get(url, '/api/workspace/' + id + '/import')).run
    if (!imported?.proposal) { failures.push(at('the import drafted no change: ' + JSON.stringify(imported?.status))); continue }
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } })
    page.setDefaultTimeout(20000); shot = page
    const conv = async () => { if (width === 390) await page.getByRole('tab', { name: 'Conversation' }).first().click() }, paged = async () => { if (width === 390) await page.getByRole('tab', { name: 'Page' }).first().click() }
    const picture = what => page.screenshot({ path: join(temp, name + '-' + what + '.png') })
    const change = async () => (await get(url, '/api/workspace/' + id)).proposals.find(p => p.origin?.kind === 'color-roles')
    const last = async () => (await get(url, '/api/workspace/' + id + '/threads')).find(t => t.id === run.thread)?.messages.filter(m => m.role === 'assistant').at(-1)
    await page.goto(url + '/#/p/' + id + '/changes/all/' + imported.proposal); await page.waitForTimeout(1500)
    await page.getByRole('button', { name: 'Apply change' }).first().click()
    for (let i = 0; i < 100 && !await change(); i++) await new Promise(done => setTimeout(done, 300))
    await page.waitForTimeout(1500)
    // sc-clean-report: the counts are Declar's own
    expect((await last())?.text === 'Read ' + name + '. Some values are typed by hand again and again, like 11px text in 4 places.\n\nI can give 3 of them a name, in one change. Every value stays the same.', at('sc-clean-report: ' + JSON.stringify((await last())?.text)))
    await conv(); await page.getByRole('button', { name: 'Review the cleanup' }).first().click()
    // sc-clean-change-run: the question in the conversation, and the page with Run them in place of Apply
    await page.getByText('First I’d like to check it in a copy of your app.').first().waitFor().catch(() => failures.push(at('sc-clean-change-run: Declar asks first')))
    await page.waitForTimeout(800); await picture('ask')
    const card = flat(await page.locator('.qcard').last().innerText().catch(() => ''))
    expect(card.includes('Before I run your app To check that your pages still look the same, I’ll run npm run build and npm run dev in a temporary copy. Your own files don’t change, and both stop when I’m done. Run them Recommended Not now'), at('sc-clean-change-run: the card: ' + card))
    await paged(); await page.waitForTimeout(400); await picture('ask-page')
    let body = flat(await page.locator('body').innerText())
    expect(body.includes('3 values typed by hand get names.') && body.includes('Not checked yet') && !/files? change/.test(body), at('sc-clean-change-run: the page: ' + body.slice(0, 500)))
    expect(await page.getByRole('button', { name: 'Apply change' }).count() === 0, at('no Apply before the check'))
    expect((await change()).changes.every(c => !JSON.stringify(c).includes('text-2xs')), at('before the check the change holds its colors alone'))
    if (name === 'phone') {
      // sc-clean-change-later: the colors alone, and the way back to the check
      await conv(); await page.getByRole('button', { name: 'Not now' }).first().click()
      await page.getByText('Only the colors are named. The rest needs a check in your app first.').first().waitFor()
      await page.waitForTimeout(800); await paged(); await page.waitForTimeout(400); await picture('later')
      body = flat(await page.locator('body').innerText())
      expect(body.includes('Declar hasn’t checked this, so look at your app before you publish.') && !(await page.locator('.cp').innerText()).includes('text-2xs') && body.includes('1 color typed by hand gets a name.') && await page.getByRole('button', { name: 'Apply change' }).count() > 0, at('sc-clean-change-later: ' + body.slice(0, 500)))
      await conv(); await page.getByRole('button', { name: 'Check my app' }).first().click()
    } else await page.getByRole('button', { name: 'Run them' }).last().click()
    for (let i = 0; i < 600 && !['done', 'failed'].includes((await change()).origin.values.state); i++) await new Promise(done => setTimeout(done, 500))
    await page.waitForTimeout(2500)
    const why = () => execFileSync('sh', ['-c', 'cat "$0"/data-*/workspaces/*/parts.json 2>/dev/null || true', temp], { encoding: 'utf8' }).slice(-900)
    // The page looks the same because none of the names can be seen on it: opened, never compared
    if (shows && !wrong) expect(why().includes('none of them showed on a page I could compare'), at('refused for another reason: ' + why()))
    if (wrong || shows) {
      // The names come out as another size, or nobody can see them: refused, and the colors stay (sc-clean-change-colors)
      expect((await last())?.text === 'I couldn’t check your app, so I named only the colors.' && (await last()).next?.[0]?.label === 'Check again', at('sc-clean-change-colors: ' + JSON.stringify(await last())))
      await picture('failed')
      body = flat(await page.locator('body').innerText())
      expect(body.includes('Declar couldn’t check this, so look at your app before you publish.') && !(await page.locator('.cp').innerText()).includes('text-2xs') && !JSON.stringify((await change()).changes).includes('text-2xs'), at('sc-clean-change-colors: the page: ' + body.slice(0, 500)))
      await page.close(); continue
    }
    expect((await last())?.text === 'It’s ready to review. Nothing changes until you apply it.', at('sc-clean-change: ' + JSON.stringify(await last()) + why()))
    await picture('done'); await paged(); await page.waitForTimeout(500); await picture('done-page')
    expect(flat(await page.locator('.cp .why').innerText()) === '3 values typed by hand get names. To change one later, edit it once and every place that uses the name follows.', at('sc-clean-change: the one sentence: ' + await page.locator('.cp .why').innerText()))
    const cards = (await page.locator('.cp .ovk').allInnerTexts()).map(flat), rows = (await page.locator('.cp .sl > div').allInnerTexts()).map(flat)
    expect(JSON.stringify(cards) === JSON.stringify(['Aa text-2xs 11px · 4 places', 'Aa text-3xs 10px · 3 places']), at('sc-clean-change: the text sizes are cards, the most used first: ' + JSON.stringify(cards)))
    expect(JSON.stringify(rows) === JSON.stringify(['brand #9BDF26 · logo and pill 3 places']), at('sc-clean-change: the color is a row: ' + JSON.stringify(rows)))
    const titles = (await page.locator('.cp .cpr .pf b').allInnerTexts()).map(flat)
    expect(titles[0] === '1 page looks the same' && titles.includes('2 files change') && titles.includes('1 value stays typed'), at('the rows that open: ' + JSON.stringify(titles)))
    await page.evaluate(() => document.querySelectorAll('.cp .cpr .cvb[aria-expanded="false"]').forEach(b => b.click())); await page.waitForTimeout(400)
    body = flat(await page.locator('body').innerText())
    for (const say of ['I built a copy of your app with its own build command, and compared 1 page before and after.', 'Not checked: hover, and pages I didn’t open.', '2 names added']) expect(body.includes(say) || say === '2 names added' && /\d names added/.test(body), at('sc-clean-change says: ' + say))
    expect(!body.includes('Declar doesn’t build it'), at('a checked change doesn’t say it wasn’t'))
    expect(!await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), at('the page fits its width'))
    kept.forEach((file, i) => expect(read(file) === before[i], at('nothing is written before Apply: ' + file)))
    await page.getByRole('button', { name: 'Apply change' }).first().click(); await page.waitForTimeout(2500)
    expect(read(kept[1]) === before[1].replaceAll('[#9BDF26]', 'brand').replace('fill="#9BDF26"', 'fill="var(--brand)"').replaceAll('[11px]', '2xs').replaceAll('[10px]', '3xs'), at('applied, only the classes and the drawing changed: ' + read(kept[1])))
    expect(/--text-2xs: 11px;/.test(read(kept[0])) && /--text-3xs: 10px;/.test(read(kept[0])) && /--color-brand: var\(--brand\);/.test(read(kept[0])), at('applied, the stylesheet has the names: ' + read(kept[0])))
    await picture('applied')
    const clean = await change(), system = JSON.parse(read('.declar/system.json'))
    expect(JSON.stringify(system).includes('"2xs"') || Object.keys(system.tokens).some(k => /2xs/.test(k)), at('the system holds the sizes'))
    const undo = page.getByRole('button', { name: /^(Undo|Revert)/ }).first()
    await undo.click(); await page.waitForTimeout(2000)
    const back = (await get(url, '/api/workspace/' + id)).proposals.find(p => p.status === 'pending' && p.revertOf === clean.id)
    if (back) { await page.goto(url + '/#/p/' + id + '/changes/all/' + back.id); await page.waitForTimeout(1500); await picture('revert'); await page.getByRole('button', { name: 'Apply change' }).first().click(); await page.waitForTimeout(2000) }
    kept.forEach((file, i) => expect(read(file) === before[i], at('reverted, ' + file + ' is as it was')))
    await page.close()
  }
} catch (error) {
  failures.push('Threw: ' + error.stack)
  if (shot) await shot.screenshot({ path: join(temp, 'failure.png') }).catch(() => {})
} finally {
  await browser.close()
  for (const server of servers) server.kill()
}
console.log('Pictures in ' + temp)
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Clean up, every kind: Review the cleanup asks first, the copy is built and opened, Apply writes colors and text sizes, Revert puts every byte back; Not now and a failed check name the colors alone (sc-clean-change-run, sc-clean-change, -later, -colors)')
