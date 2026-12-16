// 4.6 Import from Figma, its journeys end to end (design): both questions answered then applied, the
// other answers, a .fig with no variables, an export with nothing Declar reads, and the same Figma file again (D089, D091).
// Real files from tests/fixtures/figma; nothing reaches the network. Runs the built app (npm run build:local first).
//   node scripts/e2e-figma.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { deflateRawSync } from 'node:zlib'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { conversation, sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-figma-')))
const home = join(temp, 'home'), sites = join(temp, 'sites')
mkdirSync(join(home, 'Projects'), { recursive: true }); mkdirSync(sites, { recursive: true })
const fx = join(root, 'tests/fixtures/figma')
// Primer's shape on a real export (dosu-decant: 29 variables hidden from publishing) with a third mode, so both questions are asked
const three = join(temp, 'three'); mkdirSync(three)
for (const [name, from] of [['Light', 'Light'], ['Dark', 'Dark'], ['Dark dimmed', 'Dark']]) writeFileSync(join(three, name + '.tokens.json'), readFileSync(join(fx, 'dosu-decant', from + '.tokens.json'), 'utf8').replace('"com.figma.modeName": "' + from + '"', '"com.figma.modeName": "' + name + '"'))
// A Content collection of text and true/false variables only (sc-figma-import-empty), zipped as Figma's Export modes zips one
const zip = (name, data) => {
  const raw = deflateRawSync(data), n = Buffer.from(name)
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(raw.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(n.length, 26)
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(raw.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(n.length, 28)
  const head = Buffer.concat([local, n, raw]), entry = Buffer.concat([central, n])
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(entry.length, 12); end.writeUInt32LE(head.length, 16)
  return Buffer.concat([head, entry, end])
}
const content = join(temp, 'Content.zip')
writeFileSync(content, zip('Mode 1.tokens.json', Buffer.from(JSON.stringify({ cta: { label: { $type: 'string', $value: 'Sign up', $extensions: { 'com.figma.variableId': 'VariableID:1:1', 'com.figma.type': 'string' } }, show: { $type: 'boolean', $value: true, $extensions: { 'com.figma.variableId': 'VariableID:1:2', 'com.figma.type': 'boolean' } } }, $extensions: { 'com.figma.modeName': 'Mode 1' } }))))
// A .fig with no variables (sc-figma-import-fig): the server's answer for one (readUpload, covered by tests/figma.test.ts) stands
// in, as no fixture .fig is without variables
const board = join(temp, 'Marketing site.fig'); writeFileSync(board, 'fig-kiwi')
const failures = []
const expect = (ok, what) => { if (!ok) failures.push(what) }
const servers = []
const serve = async (name, extra = {}) => {
  const data = join(temp, 'data-' + name); mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tom', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
  // 5100–5299: clear of the design (4710), QA and the other e2e scripts; a port already answering is skipped
  let port
  for (;;) { port = 5100 + Math.floor(Math.random() * 200); if (!await fetch('http://127.0.0.1:' + port + '/').then(() => true, () => false)) break }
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
const thread = async page => { await conversation(page); return page.locator('.d-thread').innerText().catch(() => '') }
const main = page => page.locator('main').innerText().catch(() => '')
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'ignore' })
const repoAt = name => { const p = join(home, 'Projects', name); mkdirSync(p, { recursive: true }); git(p, 'init', '-q', '-b', 'main'); writeFileSync(join(p, 'README.md'), name); git(p, 'add', '.'); git(p, '-c', 'user.name=T', '-c', 'user.email=t@x', 'commit', '-qm', 'init'); return p }
for (const name of ['ui', 'two', 'sds']) repoAt(name)
// New project › Import from Figma, into a folder, with the files picked
const dialog = async (page, url, folder, files) => {
  await page.goto(url + '/#/'); await page.waitForTimeout(1200)
  await page.getByRole('button', { name: /New project/ }).first().click(); await page.waitForTimeout(600)
  await page.getByRole('dialog').getByText('Import from Figma').click()
  const go = page.getByRole('dialog').getByRole('button', { name: 'Continue' }); if (await go.count()) await go.click()
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles(files); await page.waitForTimeout(1000)
  if ((await page.locator('[role="dialog"] .repo b').innerText()) !== folder) {
    await page.locator('[role="dialog"] .repo button').click(); await page.waitForTimeout(400)
    await page.getByRole('button', { name: new RegExp('^' + folder) }).first().click(); await page.waitForTimeout(800)
  }
}
const answer = async (page, label) => { await page.locator('.d-thread .qcard .opt', { hasText: label }).first().click(); await page.waitForTimeout(1500) }
const review = async page => { await page.getByRole('dialog').getByRole('button', { name: 'Review tokens' }).click(); await page.locator('.d-thread .qcard').first().waitFor({ timeout: 15000 }).catch(() => {}); await page.waitForTimeout(800) }
const applyButton = page => page.locator('button:visible', { hasText: /^Apply change$/ }).first()
const apply = async page => { await toPage(page); await applyButton(page).click(); await page.getByText(/^Checked it: /).first().waitFor({ timeout: 20000 }).catch(() => {}); await page.waitForTimeout(800) }
// The change page, from the Page tab on a phone (where the conversation covers it)
const toPage = async page => { const tab = page.getByRole('tab', { name: 'Page' }); if (await tab.isVisible().catch(() => false)) { await tab.click(); await page.waitForTimeout(400) } }
const dump = (what, text) => process.env.FIGMA_DEBUG && console.log('---- ' + what + '\n' + text)

const url = await serve('figma')
try {
  // ---------- Both questions, then Apply (sc-figma-proposal-ready, sc-figma-tokens)
  {
    const page = await open(url)
    await dialog(page, url, 'ui', ['Light', 'Dark', 'Dark dimmed'].map(n => join(three, n + '.tokens.json')))
    await review(page)
    await answer(page, 'All 3 modes'); await answer(page, 'Leave them out')
    let said = await thread(page); dump('ready', said); dump('page', await main(page))
    expect(!(await page.locator('.d-thread .qcard').count()), 'sc-figma-proposal-ready: a question card is still in the conversation')
    expect(/Done in \d+s/.test(said) && !said.includes('Read the variables'), 'sc-figma-proposal-ready: the first turn’s steps aren’t folded into Done in · see what I did')
    expect(said.includes('All 3 modes. Leave them out.\nDeclar\n1s\n\nBoth answered. Applying makes this version 1: 40 tokens in 3 modes, aliases kept. The 29 hidden ones stay in Figma.'), 'sc-figma-proposal-ready: no Both answered line (' + JSON.stringify(said.slice(-300)) + ')')
    await toPage(page)
    const head = await page.locator('.d-ph p').first().innerText()
    expect(head === 'Pending · 40 variables · 3 modes', 'sc-figma-proposal-ready: the page line reads ' + JSON.stringify(head))
    expect(!(await applyButton(page).getAttribute('class')).includes('is-disabled'), 'sc-figma-proposal-ready: Apply change is still off')
    await apply(page)
    said = await thread(page); dump('applied', said)
    expect(said.includes('Applied. Light.tokens.json and 2 more is now in this repo as version 1: 40 tokens in 3 modes, aliases kept, the 29 hidden ones left out. Nothing in Figma changed.\n\nChecked it: '), 'sc-figma-tokens: the Applied line reads ' + JSON.stringify(said.slice(-400)))
    expect(await page.locator('.d-thread .d-next').last().getByRole('button', { name: 'Publish version 1' }).count() === 1, 'sc-figma-tokens: no Publish version 1')
    await page.close()
  }
  // ---------- The other answers (sc-figma-proposal-ready-two, sc-figma-tokens-two): Light and Dark only, bring them too
  {
    const page = await open(url)
    await dialog(page, url, 'two', ['Light', 'Dark', 'Dark dimmed'].map(n => join(three, n + '.tokens.json')))
    await review(page)
    await answer(page, 'Light and Dark only'); await answer(page, 'Bring them too')
    let said = await thread(page); dump('ready-two', said)
    expect(said.includes('Light and Dark only. Bring them too.\nDeclar\n1s\n\nBoth answered. Applying makes this version 1: 69 tokens in Light and Dark, aliases kept. The other mode stays in Figma.'), 'sc-figma-proposal-ready-two: the line reads ' + JSON.stringify(said.slice(-300)))
    await toPage(page)
    const head = await page.locator('.d-ph p').first().innerText()
    expect(head === 'Pending · 69 variables · 2 modes', 'sc-figma-proposal-ready-two: the page line reads ' + JSON.stringify(head))
    await apply(page)
    said = await thread(page); dump('applied-two', said)
    expect(said.includes('Applied. Light.tokens.json and 2 more is now in this repo as version 1: 69 tokens in Light and Dark, aliases kept. Nothing in Figma changed.\n\nChecked it: '), 'sc-figma-tokens-two: the Applied line reads ' + JSON.stringify(said.slice(-400)))
    await page.close()
  }
  // ---------- A .fig with no variables, and an export with nothing Declar reads (sc-figma-import-fig, -import-empty)
  for (const [file, line, frame] of [[board, 'This file has no variables. Export them from Figma and drop the export instead.', 'sc-figma-import-fig'], [content, 'Declar found no colors, sizes or fonts in Content.zip.', 'sc-figma-import-empty']]) {
    const page = await open(url)
    if (file === board) await page.route('**/api/tokens-read', route => route.fulfill({ json: { kind: 'fig', name: 'Marketing site.fig', format: 'Figma file', summary: '', tokens: 0, modes: [], issues: [] } }))
    await dialog(page, url, 'ui', [file])
    const banner = await page.locator('[role="dialog"] .d-banner').innerText().catch(() => '')
    dump(frame, await page.getByRole('dialog').innerText())
    expect(banner.trim() === line, frame + ': the banner reads ' + JSON.stringify(banner))
    expect(!(await page.locator('[role="dialog"] .d-banner button').count()), frame + ': the banner has a button (Replace is the way out)')
    expect(await page.getByRole('dialog').getByRole('button', { name: 'Review tokens' }).isDisabled(), frame + ': Review tokens is on')
    await page.close()
  }
  // ---------- The same Figma file again (D089, D091): the SDS .fig applied, then Figma's REST export of it (sc-figma-reimport-*)
  {
    const page = await open(url)
    await dialog(page, url, 'sds', [join(fx, 'sds-fig/simple-design-system-community.fig')])
    await review(page)
    for (const label of ['All 3 modes', 'All 2 modes', 'Bring them too']) { await conversation(page); if (await page.locator('.d-thread .qcard .opt', { hasText: label }).count()) await answer(page, label) }
    await apply(page)
    await dialog(page, url, 'sds', [join(fx, 'sds/tokens.json')])
    const box = await page.getByRole('dialog').innerText(); dump('reimport-import', box)
    expect(/Import a tokens file/.test(box) && box.includes('Figma variables (REST export) · 6 collections'), 'sc-figma-reimport-import: the dialog reads ' + JSON.stringify(box.slice(0, 300)))
    await review(page)
    await answer(page, 'All 3 modes')
    let said = await thread(page); dump('reimport-ready', said)
    expect(said.includes('All 3 modes.\nDeclar\n1s\n\nAnswered. Applying makes this version 2: brand_b_light comes in as a third mode and 6 tokens get new values. Every name stays as sds has it.'), 'sc-figma-reimport-ready: the line reads ' + JSON.stringify(said.slice(-300)))
    await apply(page)
    said = await thread(page); dump('reimport-applied', said); dump('page', await main(page))
    expect(said.includes('Applied. tokens.json is now in sds: 326 tokens in 3 modes, aliases kept, written to .declar/system.json.'), 'sc-figma-reimport-applied: the Applied line reads ' + JSON.stringify(said.slice(-300)))
    await page.goto(page.url().replace(/#.*/, '') + '#/'); await page.waitForTimeout(300); await page.goBack(); await page.waitForTimeout(1200)
    await toPage(page)
    await toPage(page)
    const head = await page.locator('.d-ph p').first().innerText().catch(() => '')
    dump('applied head', head)
    expect(/^Applied · version 2 · by you, [^·]+ · not published yet$/.test(head.replace(/\s+/g, ' ').trim()), 'sc-figma-reimport-applied: the page line reads ' + JSON.stringify(head))
    expect(await page.locator('button:visible', { hasText: /^Revert$/ }).count() >= 1 && !(await page.getByText('Set all to').count()), 'sc-figma-reimport-applied: no Revert, or Set all to is still there')
    await page.close()
  }
} finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Import from Figma: both questions then Apply, the other answers, nothing to bring in, the same Figma file again')
