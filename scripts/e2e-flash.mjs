// Moving into a draft never flashes (QA 16 Dec 14:08, f-motion): from the first run's Start from references, every frame
// from the click to the draft shows the first run, the stage with its page class, or the draft; never the empty Overview, and
// nothing on the stage moves (no layout shift). Needs you never shows without a row (QA 16 Dec 14:10): a Check whose
// findings have nothing to do leaves the Overview without it. The page always ends on the address, also when it changes twice
// at once. Runs the built app (npm run build:local first). Needs Google Chrome.  node scripts/e2e-flash.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-flash-')))
const home = join(temp, 'home'); mkdirSync(join(home, 'Projects'), { recursive: true })
const failures = []
const browser = await chromium.launch({ channel: 'chrome' })
async function serve(data, cwd, extra = {}) {
  const port = await freePort(), url = 'http://127.0.0.1:' + port
  const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH), ...extra }
  const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd, env, stdio: 'ignore' })
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(d => setTimeout(d, 200)) } }
  return { url, server }
}
try {
  // ---------- First run, Start from references: the move into the stage and out to the draft
  // At 1440 and 390, and the typed ending, which hands off the same way (16 Dec 15:14)
  for (const [width, height, how] of (process.env.FLASH_ONLY ? [process.env.FLASH_ONLY.split(',').map((v, i) => i < 2 ? Number(v) : v)] : [[1440, 900, 'references'], [390, 844, 'references'], [1440, 900, 'typed']])) {
    const label = (how === 'typed' ? 'Typed' : 'References') + (width < 768 ? ' at ' + width : '')
    const { url, server } = await serve(join(temp, 'data-first-' + width + how), home, { FAKE_CLAUDE_DELAY_MS: '3000' })
    const page = await browser.newPage({ viewport: { width, height } })
    await page.addInitScript(() => {
      const w = window; w.__frames = []; w.__shifts = []
      new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) w.__shifts.push({ at: performance.now(), value: e.value, on: e.sources.map(s => String(s.node?.className ?? s.node?.nodeName ?? '')) }) }).observe({ type: 'layout-shift', buffered: true })
      const frame = () => {
        const body = document.querySelector('main .body'), ws = document.querySelector('.ws')
        w.__frames.push({ at: performance.now(), first: !!document.querySelector('.ob'), page: !!document.querySelector('main.page'), empty: !!body && !body.children.length && !document.querySelector('.ob'),
          stage: !!ws, classed: !!ws && !!document.querySelector('.d.f-references-working'), draft: !!document.querySelector('h1') && !!document.querySelector('.ovs'),
          boxes: Object.fromEntries(Object.entries({ rail: '.d-rail', bar: '.d-pbar', column: '.d-win', composer: '.d-comp', thread: '.d-thread', turn: '.d-thread > *:first-child', head: '.d-wh', stage: '.ws', page: 'main.page', first: '.ob' })
            .map(([key, sel]) => [key, (r => r ? [r.left, r.top, r.width, r.height].map(Math.round).join(',') : '')(document.querySelector(sel)?.getBoundingClientRect())])),
          morph: [...new Set(document.getAnimations().map(a => a.effect?.pseudoElement ?? '').filter(p => /view-transition-group/.test(p) && !/\(root\)/.test(p)))],
          vt: document.getAnimations().some(a => /view-transition/.test(a.effect?.pseudoElement ?? '')),
          t1: (document.querySelector('.d-thread')?.innerText ?? '').slice(0, 600).replace(/\s+/g, ' '),
          side: !!document.querySelector('.d-side'), railOn: !!document.querySelector('.d-rail'),
          line: ws?.querySelector('.ws-line > span:not(.out)')?.textContent ?? '', box: (r => r ? [r.left, r.top, r.width, r.height].map(Math.round).join(',') : '')(ws?.querySelector('.ws-line')?.getBoundingClientRect()) })
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
    await page.goto(url + '/'); await page.getByText('Get started').click({ timeout: 10000 }); await page.waitForTimeout(600)
    await page.keyboard.type('Tester'); await page.keyboard.press('Enter')
    await page.locator('.obin .pk:not(:disabled)').first().click({ timeout: 10000 }); await page.waitForTimeout(900)
    await page.getByText('I don’t have an app yet').click({ timeout: 10000 }); await page.waitForTimeout(1500)
    let sent
    if (how === 'typed') {
      await page.locator('.ob textarea, .ob [contenteditable]').first().fill('Calm and warm, with a soft green accent')
      sent = await page.evaluate(() => performance.now())
      await page.locator('.ob .bar .send').click()
      // A described look ends with the draft, as references do (sc-first-run-typed-draft)
      await page.locator('.ovs', { hasText: 'Needs you' }).waitFor({ timeout: 30000 })
      await page.waitForTimeout(300)
    } else {
      await page.locator('.obin .pk', { hasText: 'Start from references' }).click(); await page.waitForTimeout(2500)
      const picture = join(temp, 'ref.png'); writeFileSync(picture, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))
      await page.locator('.ob input[type=file]').setInputFiles(picture); await page.waitForTimeout(800)
      sent = await page.evaluate(() => performance.now())
      await page.locator('.ob .bar .send').click()
      await page.locator('.ovs', { hasText: 'Needs you' }).waitFor({ timeout: 30000 })
      await page.waitForTimeout(300)
    }
    const { frames, shifts } = await page.evaluate(() => ({ frames: window.__frames, shifts: window.__shifts }))
    const after = frames.filter(f => f.at >= sent)
    if (process.env.FLASH_DUMP) for (const f of after) console.log(Math.round(f.at - sent), f.first ? 'first' : '', f.page ? 'page' : '', f.stage ? 'stage' : '', f.side ? 'side' : '', f.railOn ? 'rail' : '', f.vt ? 'VT' : '', f.morph.join(' '), JSON.stringify(f.boxes), f.t1)
    const empty = after.filter(f => f.empty), bare = after.filter(f => f.stage && !f.classed)
    if (how === 'references' && !after.some(f => f.stage)) failures.push(label + ': the stage never showed')
    if (how === 'references' && empty.length) failures.push(label + ': ' + empty.length + ' frame(s) of the empty Overview between the first run, the stage and the draft')
    if (bare.length) failures.push(label + ': ' + bare.length + ' frame(s) of the stage without its page class (f-references-working)')
    // Nothing moves: the stage, its status line as its words change (Reading, then Drafting: 16 Dec 14:26), and the page
    const moved = shifts.filter(s => s.at >= sent && s.on.some(on => /^ws|(^| )body( |$)/.test(on)))
    const said = after.map(f => f.line).filter((line, i, all) => line && line !== all[i - 1])
    if (how === 'references' && !said.includes('Drafting the system')) failures.push(label + ': the status line never said Drafting the system: ' + JSON.stringify(said))
    const boxes = [...new Set(after.filter(f => f.box).map(f => f.box))]
    if (boxes.length > 1) failures.push(label + ': the status line’s box changed: ' + JSON.stringify(boxes))
    // No box grows, shrinks or moves once it's on screen: the rail, the page bar, the conversation, the composer, the stage
    // (16 Dec 15:14). A box that appears or goes is the cross-fade; a box that changes in place is a jump.
    // From the cross-fade into the project shell (its first frame) to the draft; the first turn holds still while Declar works (its status line, no answer yet)
    const shell = after.filter(f => f.page), jumps = []
    for (let i = 1; i < shell.length; i++) for (const [key, box] of Object.entries(shell[i].boxes)) {
      const was = shell[i - 1].boxes[key]
      if (key === 'first' || (key === 'turn' && !/ Declar \d+s (Working|Looked at [^.]*|Reading [^.]*|Drafting [^.]*)$/.test(shell[i].t1.trim()))) continue
      if (box && was && box !== was) jumps.push(key + ' ' + was + ' → ' + box + ' at ' + Math.round(shell[i].at - sent) + 'ms')
    }
    // The shell paints whole in its first frame: the rail, the page bar, the conversation and the composer together
    const partial = shell.filter(f => ['rail', 'bar', 'column', 'composer'].some(key => !f.boxes[key]))
    if (partial.length) failures.push(label + ': ' + partial.length + ' frame(s) of the project shell without all of the rail, page bar, conversation and composer')
    if (jumps.length) failures.push(label + ': ' + jumps.length + ' box change(s) in view: ' + jumps.slice(0, 12).join('; '))
    if (moved.length) failures.push(label + ': the stage or the page moved: ' + JSON.stringify(moved.map(s => ({ value: +s.value.toFixed(4), on: s.on, at: Math.round(s.at - sent) }))))
    await page.close(); server.kill()
  }
  // ---------- Needs you with nothing in it: a Check whose only finding has no action
  {
    const path = join(home, 'Projects', 'quiet'); mkdirSync(path); execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
    const data = join(temp, 'data-quiet')
    const id = execFileSync(process.execPath, ['--input-type=module', '-e', `
      const s = await import(process.argv[1]); const c = await import(process.argv[2]); const r = s.getRepo(process.argv[3]); s.initSystem(r, { mode: 'starter' })
      const run = c.runCheck(r); const { action, ...quiet } = run.findings[0] ?? { id: 'contrast|x', kind: 'contrast', area: 'Contrast', title: 'ink.subtle reads 2.9 on surface.panel in Dark', sub: 'Contrast · 1 pair', token: 'ink.subtle', pairs: [] }
      s.writeData(r, 'check.json', { ...run, findings: [{ ...quiet, kind: 'contrast', area: 'Contrast' }] }); console.log(r.id)`,
      join(root, 'server/store.ts'), join(root, 'server/check.ts'), path], { env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data }, encoding: 'utf8' }).trim().split('\n').pop()
    writeFileSync(join(data, 'settings.json'), JSON.stringify({ recent: [], profile: { name: 'Tester', initials: 'T', provider: 'claude' }, onboarded: true }))
    const { url, server } = await serve(data, path)
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(url + '/#/p/' + id + '/overview'); await page.locator('.ovk').first().waitFor({ timeout: 10000 }); await page.waitForTimeout(1200)
    const needs = await page.evaluate(() => [...document.querySelectorAll('.ovs')].filter(h => h.textContent === 'Needs you').map(h => h.nextElementSibling?.querySelectorAll('.pfw').length ?? 0))
    if (needs.length) failures.push('Needs you: shown over ' + needs.join(', ') + ' row(s) when no finding has an action')
    // ---------- The address changed again before the move to the first page was drawn: the page is the address's, not the first one's
    await page.goto(url + '/#/'); await page.locator('.nv.on').first().waitFor({ timeout: 10000 }); await page.waitForTimeout(400)
    let stuck = 0
    for (let i = 0; i < 10; i++) {
      await page.evaluate(async () => { for (const to of ['#/library', '#/']) { const moved = new Promise(done => addEventListener('hashchange', done, { once: true })); location.hash = to; await moved } })
      await page.waitForTimeout(350)
      if (await page.locator('.nv.on').first().innerText() !== 'Home') stuck++
    }
    if (stuck) failures.push('Library and straight back Home: ' + stuck + ' of 10 times the address said Home and the page stayed Library')
    await page.close(); server.kill()
  }
} finally { await browser.close() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('No flash: the first run to the references stage to the draft, no empty Needs you, and the page follows the address')
