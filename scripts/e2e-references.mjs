// 4.7 Start from references, its journeys end to end (design flows.py MICRO_REFS): draft and apply, a link Declar can't read,
// a site's own font then an open font, no font named, undo a revision, the draft fails, and a Figma link. The sites are
// stand-ins served from a folder (DECLAR_SITES, the safe env only) and favicons come from the server's stand-ins (boot's favicons),
// so no step reaches the network. Runs the built app (npm run build:local first).  node scripts/e2e-references.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { conversation, sized } from './e2e-size.mjs'
import * as words from '../shared/platform.ts'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-references-')))
const home = join(temp, 'home'), sites = join(temp, 'sites')
mkdirSync(join(home, 'Projects'), { recursive: true }); mkdirSync(sites, { recursive: true })
// vercel.com: a light gray page and pill buttons, in Geist (an open font); openai.com/codex: black and white, in OpenAI Sans,
// its own font (served from its own folder)
writeFileSync(join(sites, 'vercel.com.html'), '<html><head><title>Vercel</title><style>:root{--ds-background-100:#fafafa;--ds-gray-1000:#171717;--font-sans:"Geist",sans-serif}body{background:var(--ds-background-100);color:var(--ds-gray-1000);font-family:var(--font-sans)}button{border-radius:9999px;background:#171717;color:#fff}</style></head><body><button>Deploy</button></body></html>')
writeFileSync(join(sites, 'openai.com_codex.html'), '<html><head><title>Codex</title><style>@font-face{font-family:"OpenAI Sans";src:url(/fonts/OpenAISans.woff2)}:root{--bg:#000;--fg:#fff}body{background:var(--bg);color:var(--fg);font-family:"OpenAI Sans",sans-serif}h1{font-family:"OpenAI Sans",sans-serif}</style></head><body><h1>Codex</h1></body></html>')
const shot = join(temp, 'settings-dark.png')
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
writeFileSync(join(sites, 'vercel.com.ico'), Buffer.from(png, 'base64'))
writeFileSync(shot, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'))

const failures = []
const expect = (ok, what) => { if (!ok) failures.push(what) }
const servers = []
const serve = async (name, extra = {}) => {
  const data = join(temp, 'data-' + name); mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tom', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
  // 5100–5299: clear of the design (4710), QA and the other e2e scripts; a port already answering is skipped
  let port
  port = await freePort()
  const url = 'http://127.0.0.1:' + port
  const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, DECLAR_SITES: sites, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH), ...extra }
  const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: home, env, stdio: 'ignore' })
  servers.push(server)
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
  return url
}
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const favicons = []  // any request a page sends off the machine
const open = async url => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(30000)
  // Nothing leaves the machine: the app's favicons come from the server's stand-ins (boot's favicons in the safe env). No
  // page.route here: Chrome fails a /favicon.ico request under Playwright's routing, so requests are watched, not routed
  page.on('request', r => { if (!/^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.url())) favicons.push(r.url()) })
  return page
}
const thread = page => page.locator('.d-thread').innerText().catch(() => '')
// The draft's reply is in the conversation at every size (the page's heading is behind the Page tab on a phone)
// The page's text, from the Page tab on a phone (the conversation covers it there; the page is .ppane, not main)
const pageText = async page => {
  const tab = page.getByRole('tab', { name: 'Page' })
  if (await tab.isVisible().catch(() => false)) { await tab.click(); await page.waitForTimeout(400) }
  const text = await page.locator('main:visible, .phone .ppane').first().evaluate(e => e.innerText, null, { timeout: 5000 }).catch(() => '')
  if (!text && process.env.REF_SHOT) await page.screenshot({ path: process.env.REF_SHOT })
  return text
}
const drafted = async page => {
  // A folded conversation (the rail under 1120, the tab on a phone) is opened again until the reply is there
  for (let t = 0; t < 45; t++) {
    await conversation(page)
    if (await page.locator('.d-thread .d-ans', { hasText: /A draft, shown on the right/ }).count()) return
    await page.waitForTimeout(1000)
  }
  if (process.env.REF_SHOT) await page.screenshot({ path: process.env.REF_SHOT })
  throw new Error('No draft reply in the conversation after 45s')
}
const start = async (page, url, folder, links, image = true) => {
  await page.goto(url + '/#/'); await page.waitForTimeout(1200)
  await page.getByRole('button', { name: /New project/ }).first().click(); await page.waitForTimeout(600)
  await page.getByRole('dialog').getByText('Start from references').click()
  const go = page.getByRole('dialog').getByRole('button', { name: 'Continue' }); if (await go.count()) await go.click()
  const field = page.getByRole('dialog').getByPlaceholder('Paste a link, or drop an image' + (words.onMac ? ' or PDF' : ''))
  for (const link of links) { await field.fill(link); await field.press('Enter'); await page.waitForTimeout(300) }
  if (image) { await page.getByRole('dialog').locator('input[type=file]').setInputFiles(shot); await page.waitForTimeout(600) }
  const into = page.getByRole('dialog').locator('.repo input, input[aria-label="Folder name"]').first()
  if (await into.count()) await into.fill(folder).catch(() => {})
}

try {
  // ---------- Draft and apply (sc-references, -working, -draft): the dialog's rows, the steps, the draft
  {
    const url = await serve('main', { FAKE_CLAUDE_DELAY_MS: '2500' })
    const page = await open(url)
    await start(page, url, 'ui', ['vercel.com', 'openai.com/codex'])
    const dialog = await page.getByRole('dialog').innerText()
    expect(/Add links(, screenshots or PDFs| or screenshots) you like\. Declar drafts one system from them, as a change you review\./.test(dialog), 'sc-references: the lede reads ' + JSON.stringify(dialog.slice(0, 160)))
    expect(!/D045|brand-guide/.test(dialog), 'sc-references: the dialog still shows (D045) or brand-guide.pdf')
    const fav = await page.getByRole('dialog').locator('img.fav').count()
    expect(fav === 1, 'Favicons: ' + fav + ' in the dialog rows, not 1 (vercel.com has one, openai.com answers 404 and keeps the link icon)')
    expect(!favicons.length, 'The page asked the network for ' + JSON.stringify(favicons))
    expect(await page.getByRole('dialog').locator('img.fav').evaluate(img => img.getAttribute('src')).catch(() => '') === '/api/test-favicon/vercel.com/favicon.ico', 'Favicons: vercel.com’s isn’t <base><host>/favicon.ico')
    await page.getByRole('button', { name: 'Draft a system' }).click()
    await page.waitForTimeout(1500)
    const working = await thread(page)
    expect(/Start from vercel\.com, openai\.com\/codex and settings-dark\.png\./.test(working), 'sc-references-working: the message reads ' + JSON.stringify(working.slice(0, 120)))
    expect(/Read vercel\.com\s+a link\s+Read openai\.com\/codex\s+a link/.test(working) && /Looked at settings-dark\.png\s+1 × 1/.test(working), 'sc-references-working: the steps aren’t each reference with what Declar found (' + JSON.stringify(working.slice(0, 300)) + ')')
    await pageText(page)
    expect(await page.locator('.ws-src img.fav').count() === 1, 'Favicons: the working stage’s sources show ' + await page.locator('.ws-src img.fav').count() + ' favicon(s), not vercel.com’s')
    await drafted(page)
    await page.waitForTimeout(800)
    const draft = await thread(page)
    expect((await pageText(page)).includes('Draft from 3 references'), 'sc-references-draft: the pending change isn’t "Draft from 3 references"')
    // sc-reply-plan (build questions 16 Dec 21:05): while the draft is pending the page is its Overview, not an empty project
    const plan = await pageText(page)
    expect(['No version yet · 1 pending change', 'Needs you', 'Pending change · by Declar', 'Apply', 'The draft', 'Color'].every(part => plan.includes(part)) && !plan.includes('Nothing yet'), 'sc-reply-plan: the page reads ' + JSON.stringify(plan.slice(0, 300)))
    await page.close()
  }
  // ---------- A fresh type scale (card 17 Dec 09:59): roles that share a weight or size point at one token, so Check
  // finds nothing right after Apply
  {
    const url = await serve('scale', { FAKE_CLAUDE_TYPE_SCALE: '1' })
    const page = await open(url)
    await start(page, url, 'scale', ['vercel.com'])
    await page.getByRole('button', { name: 'Draft a system' }).click()
    await drafted(page)
    await conversation(page)
    await page.locator('.d-thread').getByRole('button', { name: 'Apply' }).first().click()
    let said = ''
    for (let t = 0; t < 30 && !/Checked it/.test(said); t++) { await page.waitForTimeout(1000); await conversation(page); said = await thread(page) }
    expect(/Checked it: nothing to fix in your tokens and stylesheets\./.test(said), 'A fresh type scale: after Apply the conversation reads ' + JSON.stringify((/Checked it[^\n]*/.exec(said) ?? [said.slice(-160)])[0]))
    const file = execFileSync('grep', ['-rl', '--include=system.json', 'font.size.headline', join(home, 'Projects')], { encoding: 'utf8' }).trim().split('\n')[0]
    const flat = file ? readFileSync(file, 'utf8') : ''
    expect(/font\.weight\.bold/.test(flat) && /font\.size\.17/.test(flat), 'A fresh type scale: the shared values are not font.weight.bold and font.size.17')
    const left = execFileSync(process.execPath, ['--input-type=module', '-e', `import { readFileSync } from 'node:fs'; import { check } from '${root}shared/check.ts'; console.log(JSON.stringify(check(JSON.parse(readFileSync(${JSON.stringify(file)}, 'utf8')), []).findings.map(f => f.area + ': ' + f.title)))`], { encoding: 'utf8' })
    expect(!/Typography/.test(left), 'A fresh type scale: Check still finds ' + left.trim())
    await page.close()
    // ---------- D126 K2 (sc-d126-k2-second-start): references again on the project that now has a system: a choice, side by
    // side, Apply off until one is picked; Merge adds only the tokens the system doesn't have
    // The project the first start made: references again on it, as the composer's first turn sends them
    const made = (await (await fetch(url + '/api/projects')).json())[0], id = made?.id, name = made?.path.split('/').pop()
    const sent = await fetch(url + '/api/workspace/' + id + '/compose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'claude', text: 'Start from openai.com/codex.', references: [{ kind: 'link', url: 'openai.com/codex' }] }) })
    const streamed = await sent.text()
    const reply = streamed.split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(event => event.type === 'delta' || event.type === 'done').map(event => event.text ?? event.answer?.text ?? '').join('')
    const again = await open(url)
    await again.goto(url + '/#/p/' + id + '/overview'); await again.waitForTimeout(1200); await conversation(again)
    const shown = await thread(again)
    expect(new RegExp(name + ' already has a system, so').test(shown) && /already has a system, so the new one doesn’t merge into it on its own\. They’re side by side on the right\.\s+Keep yours, replace it with the new one, or merge: add what’s new and keep everything you have\./.test(shown), 'sc-d126-k2-second-start: the reply reads ' + JSON.stringify(shown.slice(-300) || reply.slice(-300)))
    expect(!(await again.locator('.d-thread').getByRole('button', { name: 'Apply' }).count()), 'sc-d126-k2-second-start: the reply offers Apply before a pick')
    const second = (await (await fetch(url + '/api/workspace/' + id)).json()).proposals.find(p => p.status === 'pending')
    await again.goto(url + '/#/p/' + id + '/changes/all/' + second.id); await again.waitForTimeout(1200)
    const k2 = (await pageText(again)).replace(/\s+/g, ' ')
    expect(/A second system/.test(k2) && /Pending · by Declar, [^·]+ · choose one before you can apply/.test(k2), 'sc-d126-k2-second-start: the head reads ' + JSON.stringify(k2.slice(0, 200)))
    expect(k2.includes(name + ' has a system already.') && /has a system already\. The one from openai\.com\/codex would change it, so Declar drafted a choice instead of merging the two on its own\./.test(k2), 'sc-d126-k2-second-start: the lede reads ' + JSON.stringify(k2.slice(0, 400)))
    expect(/Side by side Yours now version \d+ · started from references Colors \d+ Themes \d+/.test(k2) && /From references openai\.com\/codex Colors \d+ Themes \d+/.test(k2), 'sc-d126-k2-second-start: the sides read ' + JSON.stringify(k2))
    expect(/Choose one Keep yours Nothing changes\. The new one is set aside, and stays in Changes as rejected\. Replace with the new one Your \d+ colors? become \d+ and your \d+ themes? become \d+\. Merge Adds the \d+ tokens? yours doesn’t have\. Keeps your \d+ themes? and every value you have\./.test(k2), 'sc-d126-k2-second-start: the options read ' + JSON.stringify(k2))
    const applyBtn = again.locator('main').getByRole('button', { name: 'Apply change' })
    expect(await applyBtn.getAttribute('aria-disabled') === 'true', 'sc-d126-k2-second-start: Apply is on before a pick')
    const before = (await (await fetch(url + '/api/workspace/' + id)).json()).system, had = Object.keys(before.tokens)
    await again.getByRole('radio', { name: /^Merge/ }).click(); await again.waitForTimeout(800)
    expect(await again.getByRole('radio', { name: /^Merge/ }).getAttribute('aria-checked') === 'true' && await applyBtn.getAttribute('aria-disabled') !== 'true', 'sc-d126-k2-second-start: Merge picked doesn’t turn Apply on')
    await applyBtn.click(); await again.waitForTimeout(1500)
    const after = (await (await fetch(url + '/api/workspace/' + id)).json()).system
    expect(had.every(key => JSON.stringify(after.tokens[key]) === JSON.stringify(before.tokens[key])) && (after.modes ?? []).join() === (before.modes ?? []).join() && Object.keys(after.tokens).length >= had.length, 'Merge: a token, value or theme of yours changed')
    await again.close()
  }
  // ---------- A link Declar can't read (sc-references-unread-working, -unread-draft)
  {
    writeFileSync(join(sites, 'openai.com.status'), '403')
    const url = await serve('unread', { FAKE_CLAUDE_DELAY_MS: '2500' })
    const page = await open(url)
    await start(page, url, 'ui', ['vercel.com', 'openai.com/codex'])
    await page.getByRole('button', { name: 'Draft a system' }).click()
    await page.waitForTimeout(1500)
    const working = await thread(page)
    expect(/Couldn’t read openai\.com\/codex\s+answered 403/.test(working), 'sc-references-unread-working: no step "Couldn’t read openai.com/codex · answered 403" (' + JSON.stringify(working.slice(0, 300)) + ')')
    await drafted(page); await page.waitForTimeout(800)
    expect((await pageText(page)).includes('Draft from 2 references'), 'sc-references-unread-draft: the pending change isn’t "Draft from 2 references"')
    await page.close()
    execFileSync('rm', [join(sites, 'openai.com.status')])
  }
  // ---------- No font named (sc-references-no-font): one screenshot
  {
    const url = await serve('nofont')
    const page = await open(url)
    await start(page, url, 'ui', [])
    await page.getByRole('button', { name: 'Draft a system' }).click()
    await drafted(page); await page.waitForTimeout(800)
    const said = await thread(page)
    expect(said.includes('Your screenshot doesn’t name a font, so the type is set in the system font for now. Tell me a font’s name, or ask for an open font.'), 'sc-references-no-font: the reply lacks the no-font line (' + JSON.stringify(said.slice(0, 400)) + ')')
    expect((await pageText(page)).includes('Draft from 1 reference'), 'sc-references-no-font: the pending change isn’t "Draft from 1 reference"')
    await page.close()
  }
  // ---------- A site's own font, then an open font, then undo the revision (sc-references-own-font, -open-font, -undone)
  {
    const url = await serve('ownfont')
    const page = await open(url)
    await start(page, url, 'ui', ['openai.com/codex'], false)
    await page.getByRole('button', { name: 'Draft a system' }).click()
    await drafted(page); await page.waitForTimeout(800)
    let said = await thread(page)
    expect(said.includes('OpenAI Sans is openai.com’s own font, so you can’t use it in your app. Ask me to use an open font instead.'), 'sc-references-own-font: no own-font line (' + JSON.stringify(said.slice(0, 400)) + ')')
    await page.getByLabel(/Ask a follow-up|Message Declar/).first().fill('Use an open font instead.')
    await page.getByRole('button', { name: 'Send' }).click()
    await page.getByRole('button', { name: 'Undo revision' }).waitFor({ timeout: 30000 }).catch(() => {}); await page.waitForTimeout(500)
    said = await thread(page)
    const after = said.slice(said.lastIndexOf('Use an open font instead.'))
    expect(!after.includes('own font'), 'sc-references-open-font: the revision still says the font is the site’s own')
    expect(await page.locator('.d-thread').getByRole('button', { name: 'Apply' }).count() > 0, 'sc-references-open-font: the revision has no Apply')
    await page.getByRole('button', { name: 'Undo revision' }).click({ timeout: 5000 }).catch(async () => failures.push('sc-references-open-font: no Undo revision (' + JSON.stringify((await thread(page)).slice(-500)) + ')'))
    await page.getByText('Undone. The draft is back to before the revision. Still one change, nothing applied.').waitFor({ timeout: 15000 }).catch(() => {})
    said = await thread(page)
    expect(said.includes('Undone. The draft is back to before the revision. Still one change, nothing applied.'), 'sc-references-undone: no Undone line')
    const buttons = await page.locator('.d-thread .d-turn').last().locator('.d-next button').allInnerTexts()
    expect(JSON.stringify(buttons) === '["Apply","Redo colors","Redo type"]', 'sc-references-undone: the buttons read ' + JSON.stringify(buttons) + ', not Apply, Redo colors, Redo type')
    await page.close()
  }
  // ---------- The draft fails (sc-references-failed): nothing changes, Try again
  {
    const url = await serve('failed', { FAKE_CLAUDE_FAIL: '1' })
    const page = await open(url)
    await start(page, url, 'ui', ['vercel.com', 'openai.com/codex'])
    await page.getByRole('button', { name: 'Draft a system' }).click()
    await page.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 30000 }).catch(() => {})
    await page.waitForTimeout(800)
    const said = await thread(page), main = await pageText(page)
    expect(said.includes('I couldn’t draft from vercel.com, openai.com/codex and settings-dark.png: Claude Code stopped before it finished. Nothing changed.'), 'sc-references-failed: the line reads ' + JSON.stringify(said.slice(0, 300)))
    await conversation(page)
    expect(await page.locator('.d-thread').getByRole('button', { name: 'Try again' }).count() === 1, 'sc-references-failed: no Try again')
    expect(/^\S+ is empty$/m.test(main), 'sc-references-failed: the page isn’t “<project> is empty” (' + JSON.stringify(main.slice(0, 120)) + ')')
    await page.close()
  }
  // ---------- A Figma link (sc-references-figma-link): the field's + turns into the Figma mark, Enter says how to bring it in
  {
    const url = await serve('figma')
    const page = await open(url)
    await start(page, url, 'ui', ['vercel.com'], false)
    const field = page.getByRole('dialog').getByPlaceholder('Paste a link, or drop an image' + (words.onMac ? ' or PDF' : ''))
    await field.fill('figma.com/design/Ab12Cd/Brand-kit'); await page.waitForTimeout(200)
    expect(await page.getByRole('dialog').locator('.radd svg').evaluate(svg => !svg.classList.contains('i-plus')), 'sc-references-figma-link: the field keeps its + for a Figma link')
    await field.press('Enter'); await page.waitForTimeout(300)
    expect((await page.getByRole('dialog').innerText()).includes('That’s a Figma link. In Figma, choose File › Save local copy, then bring the .fig in with Import from Figma.'), 'sc-references-figma-link: no Save local copy line')
    await page.close()
  }
} finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Start from references: draft and apply, a link Declar can’t read, no font named, favicons from the site')
