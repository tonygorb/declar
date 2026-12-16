// Moving into a draft never flashes (QA 16 Dec 14:08, f-motion): from the first run's Start from references, every frame
// from the click to the draft shows the first run, the stage with its page class, or the draft; never the empty Overview, and
// nothing on the stage moves (no layout shift). Needs you never shows without a row (QA 16 Dec 14:10): a Check whose
// findings have nothing to do leaves the Overview without it. Runs the built app (npm run build:local first). Needs Google
// Chrome.  node scripts/e2e-flash.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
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
  const port = 4500 + Math.floor(Math.random() * 300), url = 'http://127.0.0.1:' + port
  const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH), ...extra }
  const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd, env, stdio: 'ignore' })
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(d => setTimeout(d, 200)) } }
  return { url, server }
}
try {
  // ---------- First run, Start from references: the move into the stage and out to the draft
  {
    const { url, server } = await serve(join(temp, 'data-first'), home, { FAKE_CLAUDE_DELAY_MS: '3000' })
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await page.addInitScript(() => {
      const w = window; w.__frames = []; w.__shifts = []
      new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) w.__shifts.push({ at: performance.now(), value: e.value, on: e.sources.map(s => String(s.node?.className ?? s.node?.nodeName ?? '')) }) }).observe({ type: 'layout-shift', buffered: true })
      const frame = () => {
        const body = document.querySelector('main .body'), ws = document.querySelector('.ws')
        w.__frames.push({ at: performance.now(), first: !!document.querySelector('.ob'), page: !!document.querySelector('main.page'), empty: !!body && !body.children.length && !document.querySelector('.ob'),
          stage: !!ws, classed: !!ws && !!document.querySelector('.d.f-references-working'), draft: !!document.querySelector('h1') && !!document.querySelector('.ovs'),
          line: ws?.querySelector('.ws-line > span:not(.out)')?.textContent ?? '', box: (r => r ? [r.left, r.top, r.width, r.height].map(Math.round).join(',') : '')(ws?.querySelector('.ws-line')?.getBoundingClientRect()) })
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
    await page.goto(url + '/'); await page.getByText('Get started').click({ timeout: 10000 }); await page.waitForTimeout(600)
    await page.keyboard.type('Tester'); await page.keyboard.press('Enter')
    await page.locator('.obin .pk:not(:disabled)').first().click({ timeout: 10000 }); await page.waitForTimeout(900)
    await page.getByText('Skip for now, look around first').click({ timeout: 10000 }); await page.waitForTimeout(1500)
    await page.locator('.obin .pk', { hasText: 'Start from references' }).click(); await page.waitForTimeout(2500)
    const picture = join(temp, 'ref.png'); writeFileSync(picture, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))
    await page.locator('.ob input[type=file]').setInputFiles(picture); await page.waitForTimeout(800)
    const sent = await page.evaluate(() => performance.now())
    await page.locator('.ob .bar .send').click()
    await page.locator('.ovs', { hasText: 'Needs you' }).waitFor({ timeout: 30000 })
    await page.waitForTimeout(300)
    const { frames, shifts } = await page.evaluate(() => ({ frames: window.__frames, shifts: window.__shifts }))
    const after = frames.filter(f => f.at >= sent)
    const empty = after.filter(f => f.empty), bare = after.filter(f => f.stage && !f.classed)
    if (!after.some(f => f.stage)) failures.push('References: the stage never showed')
    if (empty.length) failures.push('References: ' + empty.length + ' frame(s) of the empty Overview between the first run, the stage and the draft')
    if (bare.length) failures.push('References: ' + bare.length + ' frame(s) of the stage without its page class (f-references-working)')
    // Nothing moves: the stage, its status line as its words change (Reading, then Drafting: 16 Dec 14:26), and the page
    const moved = shifts.filter(s => s.at >= sent && s.on.some(on => /^ws|(^| )body( |$)/.test(on)))
    const said = after.map(f => f.line).filter((line, i, all) => line && line !== all[i - 1])
    if (!said.includes('Drafting the system')) failures.push('References: the status line never said Drafting the system: ' + JSON.stringify(said))
    const boxes = [...new Set(after.filter(f => f.box).map(f => f.box))]
    if (boxes.length > 1) failures.push('References: the status line’s box changed: ' + JSON.stringify(boxes))
    if (moved.length) failures.push('References: the stage or the page moved: ' + JSON.stringify(moved.map(s => ({ value: +s.value.toFixed(4), on: s.on }))))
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
    await page.close(); server.kill()
  }
} finally { await browser.close() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('No flash: the first run to the references stage to the draft, and no empty Needs you')
