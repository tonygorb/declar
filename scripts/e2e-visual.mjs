// How every page looks, not only that it is there (visual QA, 20 Dec: Overview tiles drawn as text lists, "Other" running out
// of its tile, Primer's 14 mode tabs over Preview's title, a phone's Changes rows past the window). Opens every page of four
// projects (the Starter, Primer with 14 modes and 1,447 tokens, an empty one, one with long names) at 1440, 1024, 768, 390 and
// 360, in Light and Dark, and runs scripts/visual-probe.mjs on each: text past the window or cut off without an ellipsis,
// text over text, a page wider than the window, an empty preview tile. Every screenshot is kept for a look by eye; the run
// prints where. Runs the built app (npm run build:local first). Needs Google Chrome.  node scripts/e2e-visual.mjs
//   E2E_VISUAL_SIZES=1440,390   only these widths
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { probe } from './visual-probe.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { chromium } from 'playwright-core'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-visual-')))
const home = join(temp, 'home'), shots = join(temp, 'shots')
mkdirSync(home, { recursive: true })
const repo = (name, system) => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, description: '', components: {}, guidelines: {}, ...system, name }))
  return path
}
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const dim = n => ({ type: 'dimension', value: { value: n, unit: 'px' }, description: '' })
const long = 'interactive.primary.emphasis.hover.pressed'
const longNames = { modes: ['Light', 'Dark'], tokens: Object.fromEntries([
  ...['background', 'foreground', 'border', 'focus.ring.outline'].map((g, i) => ['color.' + g + '.' + long, { type: 'color', value: hex(['#F8F7F4', '#1D211F', '#E7E6DF', '#304EE2'][i]), modes: { Dark: hex(['#1B1E1C', '#F2F3EC', '#414141', '#7C93FF'][i]) }, description: 'A description long enough to need more than one line wherever it is shown in a row or a card' }]),
  ['spacing.' + long, dim(24)], ['radius.' + long, dim(12)], ['zIndex.' + long, { type: 'number', value: 1000, description: '' }],
  ['font.family.' + long, { type: 'fontFamily', value: 'Helvetica Neue', description: '' }]]) }
const primer = JSON.parse(gunzipSync(readFileSync(join(root, 'library/primer.json.gz')))).system
const projects = {
  starter: repo('starter', JSON.parse(readFileSync(join(root, 'library/starter.json'), 'utf8'))),
  primer: repo('primer', primer),
  empty: repo('empty', { modes: ['Light'], tokens: {} }),
  long: repo('a-project-name-long-enough-to-run-out-of-every-place-it-is-shown', longNames)
}
const areas = ['overview', 'preview', 'screens', 'changes', 'color', 'color/tokens', 'color/contrast', 'typography', 'typography/tokens', 'spacing', 'radius', 'elevation', 'motion', 'layout', 'z-index', 'opacity', 'other', 'components', 'guidelines']
const sizes = [[1440, 900], [1024, 768], [768, 1024], [390, 844], [360, 780]].filter(([w]) => !process.env.E2E_VISUAL_SIZES || process.env.E2E_VISUAL_SIZES.split(',').includes(String(w)))

const data = join(temp, 'data')
mkdirSync(data, { recursive: true })
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude', theme: 'system' }, recent: [], onboarded: true }))
const port = await freePort()
const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: home, env, stdio: 'ignore' })
const url = 'http://127.0.0.1:' + port
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
const post = (path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
const ids = {}
for (const [key, path] of Object.entries(projects)) ids[key] = (await post('/api/workspace/open', { path })).repo.id
const pages = [['home', '#/'], ['projects', '#/projects'], ['library', '#/library'], ['guides', '#/guides'], ['guide', '#/guides/start-declar'],
  ...['profile', 'agents', 'usage', 'outside-agents', 'appearance', 'about'].map(tab => ['settings-' + tab, '#/settings/' + tab]),
  ...Object.keys(ids).flatMap(key => (key === 'starter' || key === 'primer' ? areas : ['overview', 'color', 'color/tokens', 'typography', 'spacing', 'radius', 'z-index', 'other', 'components'])
    .map(area => [key + '-' + area.replace('/', '-'), '#/p/' + ids[key] + '/' + area]))]

// A page is ready when nothing animates (a view transition, a fade), no skeleton is left and its words stop changing
async function settle(page) {
  let last = '', same = 0
  for (let i = 0; i < 40 && same < 2; i++) {
    await page.waitForTimeout(150)
    const now = await page.evaluate(() => (document.getAnimations().some(a => a.playState === 'running' && a.effect?.getComputedTiming?.().iterations !== Infinity) ? 'moving' : '')
      + (document.querySelector('.skel, .d-skel, [class*=skeleton]') ? 'loading' : '') + document.body.innerText.length)
    if (now === last && !/moving|loading/.test(now)) same++; else same = 0
    last = now
  }
}
const failures = []
const browser = await chromium.launch({ channel: 'chrome' })
try {
  // Four windows at once: with all ten, their requests keep the one server so busy that a font waits past the screenshot's 15 seconds
  const looks = sizes.flatMap(size => ['light', 'dark'].map(scheme => ({ size, scheme })))
  await Promise.all(Array.from({ length: 4 }, async () => { for (let look; (look = looks.shift());) {
    const { size: [width, height], scheme } = look
    const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, hasTouch: width < 768 })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const dir = join(shots, width + '-' + scheme)
    mkdirSync(dir, { recursive: true })
    await page.goto(url + '/#/'); await settle(page)
    for (const [name, hash] of pages) {
      await page.evaluate(to => { location.hash = to }, hash)
      await page.mouse.move(1, height - 1); await settle(page)
      await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
      const file = join(dir, name + '.png')
      await page.screenshot({ path: file })
      for (const found of await page.evaluate(probe)) failures.push(width + ' ' + scheme + ' ' + name + ': ' + found.kind + ': ' + found.what + '  [' + found.where + ']  ' + file)
    }
    await context.close()
  } }))
} finally {
  await browser.close(); server.kill()
}
console.log('Screenshots: ' + shots)
if (failures.length) { console.log(failures.length + ' visual problems:\n' + [...new Set(failures)].join('\n')); process.exit(1) }
console.log('e2e-visual: every page clean at ' + sizes.map(([w]) => w).join(', ') + ', Light and Dark')
