// D124 Clean up an app (sc-clean-report, sc-clean-change, sc-phone-clean-change), colors only: an app whose classes write a color by
// hand is imported; once the import is applied, Declar's agent drafts one change that names it, and its report becomes the import's
// reply, with Review the cleanup. The page lists the color, says how many others were left alone, what changes and that Declar
// doesn't build the app; Apply writes the classes and nothing else, at 1440 and 390. Uses the stand-in agent.
// Runs the built app (npm run build:local first). Needs Google Chrome.  node scripts/e2e-cleanup.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-cleanup-')))
const home = join(temp, 'home')
mkdirSync(home, { recursive: true })
// A small shadcn-style app: its lime typed out in 3 classes and once as a prop, and a white that is a line, a fill and text
const app = (name, packages = true) => {
  const path = join(home, 'Projects', name)
  for (const dir of ['src/app/share', 'src/components/ui', ...(packages ? ['node_modules/tailwindcss'] : [])]) mkdirSync(join(path, dir), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.gitignore'), 'node_modules\n')
  if (packages) writeFileSync(join(path, 'node_modules/tailwindcss/theme.css'), '@theme default {\n  --color-white: #fff;\n}\n')
  writeFileSync(join(path, 'components.json'), JSON.stringify({ tailwind: { css: 'src/app/globals.css' } }))
  writeFileSync(join(path, 'src/app/globals.css'), '@import "tailwindcss";\n:root {\n  --background: #ffffff;\n  --foreground: #0a0a0a;\n}\n.dark {\n  --background: #0a0a0a;\n  --foreground: #fafafa;\n}\n@theme inline {\n  --color-background: var(--background);\n  --color-foreground: var(--foreground);\n}\n')
  writeFileSync(join(path, 'src/components/ui/button.tsx'), 'export function Button(props: { variant?: string; children?: unknown }) {\n  return <button className="border-white hover:bg-white focus:text-white" {...props} />\n}\n')
  writeFileSync(join(path, 'src/app/share/page.tsx'), [
    'import { Button } from "@/components/ui/button"',
    'export default function Share() {',
    '  return <div>',
    '    <button className="rounded-full px-3 text-[11px] bg-[#9BDF26]">Made with</button>',
    '    <p className="text-[11px] text-[#9BDF26]">Shared</p>',
    '    <button className="rounded-full px-3 text-[11px] bg-[#9BDF26]">Made with</button>',
    '    <Logo color="#9BDF26" />',
    '    <Button>Share</Button>',
    '  </div>',
    '}', ''].join('\n'))
  execFileSync('git', ['add', '-A'], { cwd: path }); execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'init'], { cwd: path })
  return path
}
const failures = [], expect = (ok, what) => { if (!ok) failures.push(what) }
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const servers = []
async function serve() {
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
const get = (url, path) => fetch(url + path).then(r => r.json())

let shot
try {
  for (const width of [1440, 390]) {
    const at = what => what + ' at ' + width
    const url = await serve()
    const path = app('shop-' + width)
    const id = (await post(url, '/api/workspace/open', { path })).repo.id
    const run = await post(url, '/api/workspace/' + id + '/import-start', {})
    for (let i = 0; i < 50 && !(await get(url, '/api/workspace/' + id + '/import')).run?.proposal; i++) await new Promise(done => setTimeout(done, 200))
    const imported = (await get(url, '/api/workspace/' + id + '/import')).run
    if (!imported?.proposal) { failures.push(at('the import drafted no change: ' + JSON.stringify(imported?.status))); continue }
    const page = await browser.newPage({ viewport: width === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
    page.setDefaultTimeout(20000); shot = page
    await page.goto(url + '/#/p/' + id + '/changes/all/' + imported.proposal); await page.waitForTimeout(1500)
    await page.getByRole('button', { name: 'Apply change' }).first().click()
    // sc-clean-report: the report is the import's reply, with Review the cleanup
    await page.getByText('I drafted one change to clean it up:').first().waitFor({ timeout: 30000 }).catch(() => {})
    const thread = (await get(url, '/api/workspace/' + id + '/threads')).find(t => t.id === run.thread)
    const replies = thread?.messages.filter(m => m.role === 'assistant') ?? []
    const report = replies.at(-1)
    expect(/I drafted one change to clean it up: the same colors, now with names\. I didn’t build your app or compare its screens\./.test(report?.text ?? ''), at('sc-clean-report: the report ends the import’s conversation: ' + JSON.stringify(report?.text?.slice(0, 160))))
    expect(/\n\n1 color does different jobs in different places, so it was left as it is\.\n\nI drafted/.test(report?.text ?? ''), at('the report counts the color that does different jobs, in Declar’s own words: ' + report?.text))
    expect(!replies.some(m => /Applied, as version 1\./.test(m.text)), at('sc-clean-report: the report takes the Applied reply’s place'))
    expect(JSON.stringify(report?.next?.map(n => n.label)) === JSON.stringify(['Review the cleanup', 'See findings', 'Use it in Claude Code']) || JSON.stringify(report?.next?.map(n => n.label)) === JSON.stringify(['Review the cleanup', 'Use it in Claude Code']), at('sc-clean-report: Review the cleanup is the reply’s button: ' + JSON.stringify(report?.next?.map(n => n.label))))
    const ws = await get(url, '/api/workspace/' + id)
    const clean = ws.proposals.find(p => p.status === 'pending' && p.origin?.kind === 'color-roles')
    expect(clean?.title === 'Clean up shop-' + width, at('the cleanup is one pending change titled Clean up <app>: ' + JSON.stringify(clean?.title)))
    if (!clean) continue
    // The page, from the reply's button
    if (width === 390) { const conv = page.getByRole('tab', { name: 'Conversation' }); if (await conv.count()) await conv.first().click() }
    await page.getByRole('button', { name: 'Review the cleanup' }).first().click(); await page.waitForTimeout(1500)
    expect(page.url().endsWith('/changes/all/' + clean.id), at('Review the cleanup opens the change: ' + page.url()))
    const heads = await page.locator('.std .ovs').allInnerTexts()
    expect(JSON.stringify(heads.map(h => h.replace(/\s+/g, ' '))) === JSON.stringify(['Colors 1', 'What changes 3 files']), at('sc-clean-change: the sections, in order: ' + JSON.stringify(heads)))
    const rows = (await page.locator('.std .sl > div').allInnerTexts()).map(r => r.replace(/\s+/g, ' ').trim())
    expect(rows.includes('brand #9BDF26 · logo and pill 3 classes'), at('the typed-out color is a role, counted in classes: ' + JSON.stringify(rows.slice(0, 3))))
    expect(/Apply edits 2 files in your app\. Declar doesn’t build it or compare its screens/.test(await page.locator('body').innerText()), at('the page says what Declar doesn’t check'))
    // D134 (sc-clean-change-row-open): What changes is a list of file rows that open to their lines; a phone shows each row's count only
    const files = (await page.locator('.std .pfl .pf').allInnerTexts()).map(r => r.replace(/\s+/g, ' ').trim())
    const sysRow = width === 390 ? '.declar/system.json +1 token' : '.declar/system.json version 2 · 1 color added · +1 token'
    expect(files[0] === sysRow, at('What changes: the system file: ' + JSON.stringify(files)))
    const tall = await page.locator('.std .pfl .pf').evaluateAll(all => all.map(row => row.getBoundingClientRect().height))
    expect(tall.every(h => h === 40), at('sc-phone-clean-change-row-open: every file row is one 40px line: ' + tall))
    const carets = await page.locator('.std .pfl .pf .cvb').evaluateAll(all => all.map(caret => Math.round(caret.getBoundingClientRect().right)))
    expect(new Set(carets).size === 1, at('every row’s arrow sits at the same edge: ' + carets))
    const sheetRow = page.locator('.std .pfl .pfw', { hasText: 'globals.css' })
    await sheetRow.locator('.pf').click(); await page.waitForTimeout(300)
    const room = await sheetRow.evaluate(row => row.querySelector('.pfx .dblk').getBoundingClientRect().width / row.getBoundingClientRect().width)
    expect(room > 0.9, at('sc-clean-change-row-open: the lines open under the row, at its width: ' + room))
    const opened = (await sheetRow.locator('.pfx').innerText().catch(() => '')).replace(/\s+/g, ' ')
    expect(/--brand: #9BDF26;/.test(opened) && /--color-brand: var\(--brand\);/.test(opened), at('sc-clean-change-row-open: the stylesheet row opens to its lines: ' + opened.slice(0, 200)))
    expect(await page.locator('.std .pfl .pf.tap').count() === files.length - 1, at('every row but the system file opens'))
    expect((await page.locator('.std .cnote').innerText()) === '1 other color typed in your code was left as it is.', at('the note on what was left alone'))
    const diff = (await page.locator('.std .cdiff').innerText().catch(() => '')).replace(/\s+/g, ' ')
    expect(/src\/app\/share\/page\.tsx/.test(diff) && /bg-brand/.test(diff), at('the page file’s diff: ' + diff.slice(0, 300)))
    expect(/2 questions|before you can apply/.test(await page.locator('body').innerText()) === false, at('no questions asked, so nothing blocks Apply'))
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    expect(!overflow, at('the page fits its width'))
    await page.screenshot({ path: join(temp, 'clean-' + width + '.png'), fullPage: false })
    // Apply writes the classes, and leaves the buttons, the text size and the logo's color as they were
    const before = readFileSync(join(path, 'src/app/share/page.tsx'), 'utf8')
    await page.getByRole('button', { name: 'Apply change' }).first().click(); await page.waitForTimeout(2500)
    const share = readFileSync(join(path, 'src/app/share/page.tsx'), 'utf8')
    expect(share === before.replaceAll('[#9BDF26]', 'brand') && /<Logo color="#9BDF26" \/>/.test(share), at('applied, only the color classes changed: ' + share))
    const css = readFileSync(join(path, 'src/app/globals.css'), 'utf8')
    expect(/--brand: #9BDF26;/.test(css) && /--color-brand: var\(--brand\);/.test(css), at('applied, the stylesheet has the new lines: ' + css))
    // Decided, the reply stops offering its review
    if (width === 390) await page.getByRole('tab', { name: 'Conversation' }).first().click()
    await page.waitForTimeout(500)
    expect(await page.getByRole('button', { name: 'Review the cleanup' }).count() === 0, at('applied, the reply no longer offers Review the cleanup'))
    expect(await page.getByRole('button', { name: 'Use it in Claude Code' }).count() > 0, at('applied, the reply keeps its other step'))
    // The import's page keeps its own version's numbers after the cleanup added a color
    const other = await browser.newPage({ viewport: { width, height: 844 } })
    await other.goto(url + '/#/p/' + id + '/changes/all/' + imported.proposal)
    const totals = (await other.locator('.sum').innerText()).replace(/\s+/g, ' '), flow = (await other.locator('.flow39').innerText()).replace(/\s+/g, ' ')
    expect(/^2 .*color tokens/.test(totals) && /2 become new tokens/.test(flow) && !/already tokens/.test(flow), at('the applied import still counts its own 2 colors: ' + totals + ' / ' + flow))
    await other.close()
    await page.close()
  }
  // The same app on Tailwind 3, with no :root: the name goes in its tailwind.config, and Revert puts every file back
  for (const width of [1440, 390]) {
    const at = what => what + ' on Tailwind 3 at ' + width
    const url = await serve(), path = app('three-' + width, false), read = file => readFileSync(join(path, file), 'utf8')
    const config = "/** @type {import('tailwindcss').Config} */\nexport default {\n  content: ['./src/**/*.tsx'],\n  theme: {\n    extend: {},\n  },\n  plugins: [],\n}\n"
    writeFileSync(join(path, 'tailwind.config.js'), config)
    writeFileSync(join(path, 'src/app/globals.css'), '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n')
    writeFileSync(join(path, 'src/app/layout.tsx'), 'import "./globals.css"\nexport default function Layout({ children }) {\n  return <body className="bg-white text-gray-900">{children}</body>\n}\n')
    execFileSync('git', ['add', '-A'], { cwd: path }); execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'three'], { cwd: path })
    const kept = ['tailwind.config.js', 'src/app/globals.css', 'src/app/share/page.tsx'], before = kept.map(read)
    const id = (await post(url, '/api/workspace/open', { path })).repo.id
    await post(url, '/api/workspace/' + id + '/import-start', {})
    for (let i = 0; i < 50 && !(await get(url, '/api/workspace/' + id + '/import')).run?.proposal; i++) await new Promise(done => setTimeout(done, 200))
    const imported = (await get(url, '/api/workspace/' + id + '/import')).run
    if (!imported?.proposal) { failures.push(at('the import drafted no change: ' + JSON.stringify(imported?.status))); continue }
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } })
    page.setDefaultTimeout(20000); shot = page
    await page.goto(url + '/#/p/' + id + '/changes/all/' + imported.proposal); await page.waitForTimeout(1500)
    await page.getByRole('button', { name: 'Apply change' }).first().click()
    const find = async () => (await get(url, '/api/workspace/' + id)).proposals.find(p => p.status === 'pending' && p.origin?.kind === 'color-roles')
    for (let i = 0; i < 100 && !await find(); i++) await new Promise(done => setTimeout(done, 300))
    const clean = await find()
    if (!clean) { failures.push(at('no cleanup was drafted')); continue }
    await page.goto(url + '/#/p/' + id + '/changes/all/' + clean.id); await page.waitForTimeout(1500)
    const row = page.locator('.std .pfl .pfw', { hasText: 'tailwind.config.js' }), said = (await row.locator('.pf').innerText()).replace(/\s+/g, ' ').trim()
    expect(said === (width === 390 ? 'tailwind.config.js +2 lines' : 'tailwind.config.js theme.extend.colors · +2 lines'), at('What changes names the config: ' + JSON.stringify(said)))
    expect(await page.locator('.std .pfl .pfw', { hasText: 'globals.css' }).count() === 0, at('no stylesheet row'))
    await row.locator('.pf').click(); await page.waitForTimeout(300)
    expect(/colors: \{ brand: '#9BDF26' \}/.test((await row.locator('.pfx').innerText()).replace(/\s+/g, ' ')), at('the config row opens to its lines'))
    expect(!await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), at('the page fits its width'))
    await page.screenshot({ path: join(temp, 'three-' + width + '.png') })
    await page.getByRole('button', { name: 'Apply change' }).first().click(); await page.waitForTimeout(2500)
    expect(read(kept[0]) === config.replace('extend: {},', "extend: {\n      colors: { brand: '#9BDF26' }\n    },"), at('applied, the config has the name: ' + read(kept[0])))
    expect(read(kept[1]) === before[1] && read(kept[2]) === before[2].replaceAll('[#9BDF26]', 'brand'), at('applied, only the color classes changed besides'))
    const undo = page.getByRole('button', { name: /^(Undo|Revert)/ }).first()
    if (await undo.count()) { await undo.click(); await page.waitForTimeout(2000) }
    const back = (await get(url, '/api/workspace/' + id)).proposals.find(p => p.status === 'pending' && p.revertOf === clean.id)
    if (back) { await page.goto(url + '/#/p/' + id + '/changes/all/' + back.id); await page.waitForTimeout(1500); await page.getByRole('button', { name: 'Apply change' }).first().click(); await page.waitForTimeout(2000) }
    kept.forEach((file, i) => expect(read(file) === before[i], at('reverted, ' + file + ' is as it was')))
    // sc-clean-fix: a config code puts together. The reply is the reason and a request to copy for the person's own agent; once it's
    // plain, Check again drafts the change
    writeFileSync(join(path, 'tailwind.config.js'), config.replace('extend: {}', 'extend: { colors: ({ theme }) => ({ ink: theme(\'ink\') }) }'))
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto(url + '/#/p/' + id); await page.waitForTimeout(1500)
    if (width === 390) await page.getByRole('tab', { name: 'Conversation' }).first().click()
    await page.locator('textarea').first().fill('Clean up my colors.'); await page.keyboard.press('Enter')
    const request = page.getByRole('button', { name: 'Copy request' })
    await request.waitFor()
    const turn = page.locator('.d-turn').last(), reply = (await turn.locator('.d-ans').innerText()).replace(/\s+/g, ' ').trim()
    expect(reply === 'Declar can’t add color names to tailwind.config.js, because code that Declar doesn’t run puts the file together. Nothing was changed. Claude Code may be able to fix this in your code. Copy the request, paste it there, then check again.', at('the reply is the reason and the way on: ' + reply))
    expect((await turn.locator('.d-next button').allInnerTexts()).join('|') === 'Copy request|Check again', at('its two buttons'))
    await request.click()
    const taken = await page.evaluate(() => navigator.clipboard.readText())
    expect(/^In tailwind\.config\.js, code works out some of the settings\. .* Change nothing else\.$/.test(taken), at('Copy request copies the request: ' + taken))
    await page.screenshot({ path: join(temp, 'fix-' + width + '.png') })
    expect(!await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), at('the reply fits its width'))
    writeFileSync(join(path, 'tailwind.config.js'), config)
    await page.getByRole('button', { name: 'Check again' }).click()
    for (let i = 0; i < 60 && !await find(); i++) await new Promise(done => setTimeout(done, 300))
    expect(!!await find(), at('Check again drafts the cleanup once the config is plain'))
    await page.close()
  }
  // sc-clean-packages: Tailwind 4, only cloned, and nothing says which release it is. The reply says to install the packages; Try again asks again
  for (const width of [1440, 390]) {
    const at = what => what + ' with no packages at ' + width
    const url = await serve(), path = app('cloned-' + width, false)
    writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'cloned', dependencies: { tailwindcss: '^4.2.1' } }))
    writeFileSync(join(path, 'src/app/share/page.tsx'), 'export default function Share() {\n  return <p className="bg-blue-600">Shared</p>\n}\n')
    execFileSync('git', ['add', '-A'], { cwd: path }); execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'cloned'], { cwd: path })
    const id = (await post(url, '/api/workspace/open', { path })).repo.id
    await post(url, '/api/workspace/' + id + '/import-start', {})
    for (let i = 0; i < 50 && !(await get(url, '/api/workspace/' + id + '/import')).run?.proposal; i++) await new Promise(done => setTimeout(done, 200))
    const run = (await get(url, '/api/workspace/' + id + '/import')).run
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } })
    page.setDefaultTimeout(20000); shot = page
    await page.goto(url + '/#/p/' + id + '/changes/all/' + run.proposal); await page.waitForTimeout(1500)
    await page.getByRole('button', { name: 'Apply change' }).first().click(); await page.waitForTimeout(2500)
    await page.goto(url + '/#/p/' + id); await page.waitForTimeout(1500)
    if (width === 390) await page.getByRole('tab', { name: 'Conversation' }).first().click()
    await page.locator('textarea').first().fill('Clean up my colors.'); await page.keyboard.press('Enter')
    const again = page.getByRole('button', { name: 'Try again' })
    await again.waitFor()
    const turn = page.locator('.d-turn').last(), reply = (await turn.locator('.d-ans').innerText()).replace(/\s+/g, ' ').trim()
    expect(reply === 'I couldn’t read Tailwind’s own colors, because your app’s packages aren’t installed yet. Nothing was changed. Run npm install in its folder, then try again.', at('the reply says why and what to run: ' + reply))
    expect((await turn.locator('.d-next button').allInnerTexts()).join('|') === 'Try again', at('its one button'))
    await page.screenshot({ path: join(temp, 'packages-' + width + '.png') })
    expect(!await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), at('the reply fits its width'))
    const asked = await page.locator('.d-you').count()
    await again.click()
    for (let i = 0; i < 40 && await page.locator('.d-you').count() === asked; i++) await page.waitForTimeout(250)
    expect(await page.locator('.d-you').count() === asked + 1 && (await page.locator('.d-you').last().innerText()).trim() === 'Clean up my colors.', at('Try again sends the same ask'))
    await page.close()
  }
} catch (error) {
  failures.push('Threw: ' + error.message)
  if (shot) await shot.screenshot({ path: join(temp, 'failure.png') }).catch(() => {})
} finally {
  await browser.close()
  for (const server of servers) server.kill()
}
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n') + '\n' + temp); process.exit(1) }
if (process.env.KEEP) console.log(temp)
console.log('Clean up: the report is the import’s reply, Review the cleanup opens one change with Colors, how many others were left alone and what Declar doesn’t check; Apply writes only the color classes (sc-clean-report, sc-clean-change, sc-phone-clean-change)')
