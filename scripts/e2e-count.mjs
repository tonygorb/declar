// The findings count is a button (build questions 16 Dec 17:05; Components › Controls, 4.4 "From the findings count"): on
// Overview it opens Check on All; on an area page (Color) it opens Check filtered to that area. Runs the built app
// (npm run build:local first). Needs Google Chrome.  node scripts/e2e-count.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { conversation as showConversation, sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-count-')))
const home = join(temp, 'home')
mkdirSync(home, { recursive: true })
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const color = (light, dark) => ({ type: 'color', value: hex(light), modes: { Dark: hex(dark) }, description: '' })
const css = `.page { background: #f8f7f4; color: #1d211f; font-size: 11px; }
.panel { background: #ffffff; color: #1d211f; font-size: 13px; }
.title { color: #1d211f; font-size: 15px; }
.lead { color: #1d211f; font-size: 18px; }
.hero { color: #1d211f; font-size: 24px; }
.big { color: #1d211f; font-size: 32px; }
.link { color: #304ee2; }
`
// A system whose subtle ink reads too low in Light, with no step on a scale to move to (sc-check-readable-running, -change)
const readableRepo = name => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': color('#F8F7F4', '#1B1E1C'), 'surface.panel': color('#FFFFFF', '#232824'), 'ink.primary': color('#1D211F', '#F2F3EC'),
    'ink.subtle': color('#898F98', '#B8BDC4') } }))
  return path
}
const repo = name => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true }); mkdirSync(join(path, 'src'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, 'src/app.css'), css)
  // The tokens as the code defines them: a value written out where one fits is a finding (shared/check.ts available)
  writeFileSync(join(path, 'src/tokens.css'), ':root {\n  --surface-canvas: #f8f7f4;\n  --surface-panel: #ffffff;\n  --ink-primary: #1d211f;\n  --action-primary: #304ee2;\n}\n')
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': color('#F8F7F4', '#1B1E1C'), 'surface.panel': color('#FFFFFF', '#232824'), 'ink.primary': color('#1D211F', '#F2F3EC'),
    'action.primary': color('#304EE2', '#7C93FF') } }))
  return path
}
const failures = []
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const servers = []
let port = await freePort()
async function serve() {
  const p = await freePort(), data = join(temp, 'data-' + p)
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
  const env = { ...process.env, FAKE_CLAUDE_READABLE_MS: '2500', HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
  const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(p)], { cwd: home, env, stdio: 'ignore' })
  servers.push(server)
  const url = 'http://127.0.0.1:' + p
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
  dataOf.set(url, data)
  return url
}
const dataOf = new Map()
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
const url = await serve()
const opened = await post(url, '/api/workspace/open', { path: repo('count') })
const id = opened.repo.id
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(15000)
const rows = () => page.locator('.ckl .pfw:visible').count()
const tab = () => page.locator('.ckf [role=tab][aria-selected=true]').first().evaluate(e => e.firstChild?.textContent ?? '').catch(() => '')
try {
  await page.goto(url + '/#/p/' + id + '/overview/check')
  await page.waitForTimeout(1200); await page.getByRole('button', { name: 'Check', exact: true }).click()
  await page.getByRole('button', { name: 'Check again' }).waitFor({ timeout: 30000 }); await page.waitForTimeout(400)
  // Check's own counts per tab, to say what each page's count should read (build questions 16 Dec 22:40)
  const perTab = Object.fromEntries((await page.locator('.ckf [role=tab]').allInnerTexts()).map(t => { const [, name, n] = /^(.*?)\s*(\d+)?$/.exec(t.replace(/\s+/g, ' ').trim()); return [name, Number(n ?? 0)] }))
  const words = n => n ? (n === 1 ? '1 finding' : n + ' findings') : 'No findings'
  const label = { overview: words(perTab.All), color: words((perTab.Color ?? 0) + (perTab.Contrast ?? 0)), motion: words(perTab.Motion ?? 0), other: words(perTab.Other ?? 0) }
  if (!perTab.Color || perTab.Motion || perTab.All === perTab.Color) failures.push('the fixture needs Color findings, findings elsewhere and a clean Motion: ' + JSON.stringify(perTab))
  for (const [where, want, width] of [['overview', 'All', 1440], ['color', 'Color', 1440], ['motion', 'All', 1440], ['other', 'All', 1440], ['overview', 'All', 390], ['color', 'Color', 390], ['motion', 'All', 390]]) {
    if (width !== (page.viewportSize()?.width)) await page.setViewportSize(width === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 })
    await page.goto(url + '/#/p/' + id + '/' + where); await page.waitForTimeout(1200)
    const count = page.locator('.fb .ck:visible').last()
    if (width === 390) { await page.getByRole('tab', { name: 'Page' }).click(); await page.waitForTimeout(600) }
    if (!await count.count()) { failures.push(where + ' at ' + width + ': no findings count'); continue }
    const reads = (await count.innerText()).trim()
    if (reads !== label[where]) failures.push(where + ' at ' + width + ': the count reads ' + JSON.stringify(reads) + ', not ' + JSON.stringify(label[where]))
    const tag = await count.evaluate(e => e.tagName)
    if (tag !== 'BUTTON') failures.push(where + ' at ' + width + ': the findings count is a ' + tag.toLowerCase() + ', not a button')
    await count.hover(); await page.waitForTimeout(250)
    const fill = await count.evaluate(e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).cursor])
    const hover = await page.evaluate(() => { const d = document.createElement('div'); d.style.background = 'var(--hover)'; document.querySelector('.fb').append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c })
    if (fill[0] !== hover || fill[1] !== 'pointer') failures.push(where + ' at ' + width + ': hover fill ' + fill[0] + ' (want ' + hover + '), cursor ' + fill[1])
    if (process.env.SHOT && width === 1440 && where === 'color') await page.screenshot({ path: process.env.SHOT, clip: { x: 900, y: 780, width: 540, height: 120 } })
    await count.click(); await page.waitForTimeout(1200)
    if (!/\/overview\/check$/.test(page.url())) failures.push(where + ' at ' + width + ': clicking the count stays on ' + page.url().split('#')[1])
    else if ((await tab()).trim() !== want) failures.push(where + ' at ' + width + ': Check opens on ' + (await tab()).trim() + ', not ' + want)
    else if (!await rows()) failures.push(where + ' at ' + width + ': Check opens on ' + want + ' with no rows')
  }
  // Only a contrast finding: it counts with Color, and the Color page's count opens Check on Contrast with its row
  // (QA 16 Dec 22:23: it opened with no tab picked and an empty list)
  const solo = (await post(url, '/api/workspace/open', { path: readableRepo('solo') })).repo.id
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(url + '/#/p/' + solo + '/overview/check'); await page.reload(); await page.waitForTimeout(1200)
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await page.getByRole('button', { name: 'Check again' }).waitFor({ timeout: 30000 })
  await page.goto(url + '/#/p/' + solo + '/color'); await page.waitForTimeout(1200)
  const soloCount = (await page.locator('.fb .ck:visible').last().innerText()).trim()
  if (soloCount !== '1 finding') failures.push('contrast only: the Color page reads ' + JSON.stringify(soloCount) + ', contrast counting with Color')
  await page.locator('.fb .ck:visible').last().click(); await page.waitForTimeout(1200)
  const tabs = await page.locator('.ckf [role=tab]').allInnerTexts()
  if ((await tab()).trim() !== 'Contrast' || !await rows()) failures.push('contrast only, from Color: Check opens on ' + JSON.stringify((await tab()).trim()) + ' of ' + JSON.stringify(tabs.map(t => t.replace(/\s+/g, ' '))) + ' with ' + await rows() + ' rows')
  // sc-components-empty (States audit, 16 Dec 23:00): with no components, "0 components" and no mode picker
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(url + '/#/p/' + id + '/components'); await page.reload(); await page.waitForTimeout(1500)
  const comp = await page.evaluate(() => ({ line: document.querySelector('.d-ph p')?.textContent, acts: document.querySelector('.d-ph .acts')?.children.length ?? 0, empty: document.querySelector('.d-empty')?.textContent }))
  if (comp.line !== '0 components' || comp.acts || comp.empty !== 'No components yet.Add component') failures.push('sc-components-empty: ' + JSON.stringify(comp))
  // sc-overview-agent (23:00 update): an outside agent at work shows on the Overview, above Needs you, and nowhere else
  const now = new Date().toISOString()
  writeFileSync(join(dataOf.get(url), 'agents.json'), JSON.stringify({ [join(home, 'Projects', 'count')]: { 'claude-code': { since: now, last: now, tool: 'read_system', count: 2, recent: [now, now] } } }))
  await page.goto(url + '/#/p/' + id + '/overview'); await page.reload(); await page.waitForTimeout(4000)
  const agentLine = await page.evaluate(() => { const b = [...document.querySelectorAll(".d-banner")].find(e => /so far/.test(e.textContent)); const needs = document.querySelector('.ovtop') ?? document.querySelector('.ovg2') // sc-overview-repo: above what waits, then the tiles
    return b ? { text: b.innerText.replace(/\s+/g, ' ').trim(), inBody: !!b.closest('.body'), aboveNeeds: needs ? !!(b.compareDocumentPosition(needs) & Node.DOCUMENT_POSITION_FOLLOWING) : 'no Needs you' } : null })
  if (!agentLine || agentLine.text !== 'Claude Code is reading the system: 2 calls so far Disconnect' || !agentLine.inBody || agentLine.aboveNeeds !== true) failures.push('sc-overview-agent: ' + JSON.stringify(agentLine))
  for (const where of ['changes', 'color']) {
    await page.goto(url + '/#/p/' + id + '/' + where); await page.waitForTimeout(3500)
    if (await page.getByText(/calls? so far/).count()) failures.push('sc-overview-agent: the agent line also shows on ' + where)
  }
} catch (error) { failures.push(error.message.split('\n')[0]) }
finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('The findings count follows the page at 1440 and 390: the whole system on Overview, the area’s own on Color, No findings on a clean area; it opens Check on All, Color, or All, each with its rows; with only contrast failing, Color opens it with its row')
