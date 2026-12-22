// D124 Clean up an app (sc-clean-report, sc-clean-change, sc-clean-change-copies, sc-phone-clean-change): an app whose code
// writes its styles by hand is imported; once the import is applied, Declar's agent drafts one cleanup change and its health
// report becomes the import's reply, with Review the cleanup. The change page names what is typed out and the pixel text size,
// lists the copies merged onto Button, says what was left alone and what changes, at 1440 and 390. Uses the stand-in agent.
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
// A small shadcn-style app: its lime typed out in 3 places, text-[11px] in 3 classes, and one button look built twice
const app = name => {
  const path = join(home, 'Projects', name)
  for (const dir of ['src/app/share', 'src/components/ui']) mkdirSync(join(path, dir), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, 'components.json'), JSON.stringify({ tailwind: { css: 'src/app/globals.css' } }))
  writeFileSync(join(path, 'src/app/globals.css'), ':root {\n  --background: #ffffff;\n  --foreground: #0a0a0a;\n}\n.dark {\n  --background: #0a0a0a;\n  --foreground: #fafafa;\n}\n@theme inline {\n  --color-background: var(--background);\n  --color-foreground: var(--foreground);\n}\n')
  writeFileSync(join(path, 'src/components/ui/button.tsx'), 'export function Button(props: { variant?: string; children?: unknown }) {\n  return <button {...props} />\n}\n')
  writeFileSync(join(path, 'src/app/share/page.tsx'), [
    'import { Button } from "@/components/ui/button"',
    'export default function Share() {',
    '  return <div>',
    '    <button className="rounded-full px-3 text-[11px] bg-[#9BDF26]">Made with</button>',
    '    <p className="text-[11px]">Shared</p>',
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
    await page.getByText('I drafted one change to clean it up.').first().waitFor({ timeout: 30000 }).catch(() => {})
    const thread = (await get(url, '/api/workspace/' + id + '/threads')).find(t => t.id === run.thread)
    const replies = thread?.messages.filter(m => m.role === 'assistant') ?? []
    const report = replies.at(-1)
    expect(/I drafted one change to clean it up\. Nothing on your screens moves\./.test(report?.text ?? ''), at('sc-clean-report: the report ends the import’s conversation: ' + JSON.stringify(report?.text?.slice(0, 160))))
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
    expect(JSON.stringify(heads.map(h => h.replace(/\s+/g, ' '))) === JSON.stringify(['Colors 1', 'Text sizes 1', 'Copies merged 2 places', 'What changes 3 files']), at('sc-clean-change: the sections, in order: ' + JSON.stringify(heads)))
    const rows = (await page.locator('.std .sl > div').allInnerTexts()).map(r => r.replace(/\s+/g, ' ').trim())
    expect(rows.includes('brand #9BDF26 · logo and pill 3 places'), at('the typed-out color is a role, counted in places: ' + JSON.stringify(rows.slice(0, 3))))
    expect(rows.includes('caption text-[11px] · 11px 3 classes'), at('the pixel size is named: ' + JSON.stringify(rows.slice(0, 3))))
    expect(rows.some(r => /^Made with pill 2 copies → Button, new variant pill 2 places$/.test(r)), at('sc-clean-change-copies: the copies merged: ' + JSON.stringify(rows)))
    // D134 (sc-clean-change-row-open): What changes is a list of file rows that open to their lines; a phone shows each row's count only
    const files = (await page.locator('.std .pfl .pf').allInnerTexts()).map(r => r.replace(/\s+/g, ' ').trim())
    const sysRow = width === 390 ? '.declar/system.json +2 tokens' : '.declar/system.json version 2 · 1 color and 1 text size added · +2 tokens'
    expect(files[0] === sysRow, at('What changes: the system file: ' + JSON.stringify(files)))
    const sheetRow = page.locator('.std .pfl .pfw', { hasText: 'globals.css' })
    await sheetRow.locator('.pf').click(); await page.waitForTimeout(300)
    const opened = (await sheetRow.locator('.pfx').innerText().catch(() => '')).replace(/\s+/g, ' ')
    expect(/--brand: #9BDF26;/.test(opened) && /--color-brand: var\(--brand\);/.test(opened), at('sc-clean-change-row-open: the stylesheet row opens to its lines: ' + opened.slice(0, 200)))
    expect(await page.locator('.std .pfl .pf.tap').count() === files.length - 1, at('every row but the system file opens'))
    expect((await page.locator('.std .cnote').innerText()) === 'Content colors stay as they are.', at('the note on what was left alone'))
    // One copy's diff: the hand-made button becomes Button, its classes read the tokens
    const diff = (await page.locator('.std .cdiff').innerText().catch(() => '')).replace(/\s+/g, ' ')
    expect(/src\/app\/share\/page\.tsx/.test(diff) && /<Button variant="pill">Made with<\/Button>/.test(diff) && /text-caption/.test(diff), at('one copy’s diff: ' + diff.slice(0, 300)))
    expect(/2 questions|before you can apply/.test(await page.locator('body').innerText()) === false, at('no questions asked, so nothing blocks Apply'))
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
    expect(!overflow, at('the page fits its width'))
    await page.screenshot({ path: join(temp, 'clean-' + width + '.png'), fullPage: false })
    // Apply writes the code: the copies read Button, the classes the tokens, the email-free lime var(--brand)
    await page.getByRole('button', { name: 'Apply change' }).first().click(); await page.waitForTimeout(2500)
    const share = readFileSync(join(path, 'src/app/share/page.tsx'), 'utf8')
    expect(/<Button variant="pill">Made with<\/Button>/.test(share) && /<Logo color="var\(--brand\)" \/>/.test(share) && /className="text-caption"/.test(share) && !/9BDF26/i.test(share), at('applied, the code reads the tokens and Button: ' + share))
    const css = readFileSync(join(path, 'src/app/globals.css'), 'utf8')
    expect(/--brand: #9BDF26;/.test(css) && /--color-brand: var\(--brand\);/.test(css) && /--text-caption: var\(--caption\);/.test(css), at('applied, the stylesheet has the new lines: ' + css))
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
console.log('Clean up: the report is the import’s reply, Review the cleanup opens one change with Colors, Text sizes, Copies merged, the note and one copy’s diff; Apply writes it (sc-clean-report, sc-clean-change, sc-clean-change-copies, sc-phone-clean-change)')
