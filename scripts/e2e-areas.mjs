// 4.12 Areas (build questions 16 Dec 17:25–20:50): Add token in Typography (sc-typography-add-types, -style, -family,
// -family-filled, -family-mac, -family-mac-filled, -size; sc-change-new-style, -family, -family-mac, -size), at 1440 and 390.
// The font picker reads a stand-in catalog (DECLAR_FONT_CATALOG): no network, not this Mac's fonts. Runs the built app
// (npm run build:local first). Needs Google Chrome.  node scripts/e2e-areas.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'
import * as words from '../shared/platform.ts'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-areas-')))
const home = join(temp, 'home')
mkdirSync(home, { recursive: true })
const catalog = join(temp, 'fonts.json')
writeFileSync(catalog, JSON.stringify({ google: ['Geist', 'Inter', 'Instrument Sans', ...Array.from({ length: 30 }, (_, i) => 'Sample Sans ' + (i + 1))], fontshare: ['General Sans', 'Satoshi'], mac: ['Avenir Next', 'Söhne', 'Söhne Mono'] }))
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const dim = n => ({ type: 'dimension', value: { value: n, unit: 'px' }, description: '' })
const hexa = h => ({ ...hex(h), alpha: Number((parseInt(h.slice(7, 9), 16) / 255).toFixed(4)) })
const repo = name => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': { type: 'color', value: hex('#F8F7F4'), modes: { Dark: hex('#1B1E1C') }, description: '' },
    'font.ui': { type: 'fontFamily', value: 'Geist', description: '' }, 'font.code': { type: 'fontFamily', value: 'Geist Mono', description: '' },
    'spacing.4': dim(16), 'spacing.6': dim(24), 'radius.control': dim(8), 'radius.panel': dim(12), 'border.2': dim(2),
    'elevation.9': { type: 'shadow', value: { color: hexa('#1b221e32'), offsetX: dim(0).value, offsetY: dim(18).value, blur: dim(60).value, spread: dim(0).value }, description: '' },
    'duration.base': { type: 'duration', value: { value: 0.9, unit: 's' }, description: '' }, 'easing.linear': { type: 'cubicBezier', value: [0, 0, 1, 1], description: '' } } }))
  return path
}
// A test's own rewrite of a system file, committed as a pull would bring it: an uncommitted rewrite of a file Declar has looked
// at is an edit made outside Declar, which waits in Changes while Declar keeps serving the approved file (fa14cb5)
const commitSystem = path => { execFileSync('git', ['add', '.declar/system.json'], { cwd: path }); execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '--no-verify', '-m', 'System'], { cwd: path }) }
let step = '', shot
const failures = [], expect = (ok, what) => { if (!ok) failures.push(what) }
// E2E_TRACE=1 prints the running step every 15 s, to find a step that hangs
if (process.env.E2E_TRACE) setInterval(() => console.error(new Date().toISOString().slice(11, 19), step), 15000).unref()
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const servers = []
let port = await freePort()
async function serve() {
  // A port a server from an earlier run still holds would answer with that run's code: skip it
  const p = await freePort()
  const data = join(temp, 'data-' + p)
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude', theme: 'system' }, recent: [], onboarded: true }))
  const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, DECLAR_FONT_CATALOG: catalog, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
  const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(p)], { cwd: home, env, stdio: 'ignore' })
  servers.push(server)
  const url = 'http://127.0.0.1:' + p
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
  return url
}
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())

try {
  for (const asked of [1440, 390]) {
    const url = await serve()
    const id = (await post(url, '/api/workspace/open', { path: repo('type-' + asked) })).repo.id
    const page = await browser.newPage({ viewport: asked === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
    // Under E2E_SIZE a phone-sized window runs the phone flow: rows have no … menu there, and the layout is the phone's
    const width = page.viewportSize().width < 600 ? 390 : asked
    page.setDefaultTimeout(15000); shot = page
    const at = what => what + ' at ' + width
    // Color opens in the mode Declar is shown in and follows it, as Preview does; the picker shows the other one until then.
    // A phone has no picker here
    step = 'color mode'
    const shows = async (name, what) => { const pick = page.locator('.d-btn', { hasText: new RegExp('^' + name + '$') }).first(); if (width === 390) await page.waitForTimeout(300); else await pick.waitFor({ timeout: 5000 }).catch(() => {})
      const said = [await pick.count(), await page.locator('.csw .t1').first().evaluate(e => getComputedStyle(e).backgroundColor)]
      expect(said[0] === (width === 390 ? 0 : 1) && said[1] === (name === 'Dark' ? 'rgb(27, 30, 28)' : 'rgb(248, 247, 244)'), at('Color ' + what + ': ' + name + ', ' + JSON.stringify(said))) }
    await page.emulateMedia({ colorScheme: 'dark' }); await page.goto(url + '/#/p/' + id + '/color'); await page.locator('.csw').first().waitFor()
    await shows('Dark', 'in a dark Declar')
    if (width !== 390) {
      await page.locator('.d-btn', { hasText: /^Dark$/ }).first().click(); await page.locator('.it', { hasText: /^Light$/ }).first().click(); await shows('Light', 'picked by hand')
      await page.locator('.d-btn', { hasText: /^Light$/ }).first().click(); await page.locator('.it', { hasText: /^Dark$/ }).first().click(); await shows('Dark', 'picked back')
    }
    await page.emulateMedia({ colorScheme: 'light' }); await shows('Light', 'when Declar turns light')
    const dialog = page.locator('.d-dialog:not([data-dc])')
    // Discard changes? (build questions 17 Dec 12:55, sc-add-token-discard): Esc on an Add dialog with typed edits asks first;
    // Keep editing has the focus and Esc means it; Discard closes both
    const discard = async what => {
      await page.keyboard.press('Escape')
      const ask = page.locator('.d-dialog[data-dc]')
      await ask.waitFor()
      const seen = await ask.evaluate(d => ({ h: d.querySelector('h3').textContent, p: d.querySelector('p').textContent, focus: document.activeElement?.textContent, acts: [...d.querySelectorAll('.acts button')].map(b => b.textContent + ':' + b.className) }))
      expect(seen.h === 'Discard changes?' && seen.p === 'Your edits to ' + what + ' won’t be saved.' && seen.focus === 'Keep editing' && seen.acts.join() === 'Keep editing:d-btn quiet,Discard:d-btn destroy', at('sc-add-token-discard: ' + JSON.stringify(seen)))
      await page.keyboard.press('Escape'); await ask.waitFor({ state: 'detached' })
      expect(await dialog.count() === 1, at('sc-add-token-discard: Esc keeps editing'))
      await page.keyboard.press('Escape'); await ask.waitFor()
      await ask.getByRole('button', { name: 'Discard' }).click(); await dialog.waitFor({ state: 'detached' })
    }
    const open = async (where = 'typography/tokens') => {
      await page.goto(url + '/#/p/' + id + '/' + where); await page.waitForTimeout(1000)
      await page.locator('button', { has: page.locator('.lt', { hasText: 'Add token' }) }).first().click()
      await dialog.waitFor()
      // A phone's sheet slides in: measure once it has settled
      // Only animations that end: a looping one (Motion's previews) never finishes, and waiting on it hung the run (17 Dec)
      await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => undefined))))
    }
    const type = async label => { await dialog.getByRole('button', { name: 'Type', exact: true }).click(); await page.locator('.d-smenu').getByRole('option', { name: label, exact: true }).click() }
    const named = async name => dialog.getByLabel('Name', { exact: true }).fill(name)
    const save = async () => { await dialog.getByRole('button', { name: 'Save as change' }).click(); await dialog.waitFor({ state: 'detached' }); await page.waitForTimeout(1000) }
    const changeSays = async (want, frame) => { await page.locator('.pf small').first().waitFor(); const text = (await page.locator('.pf small').evaluateAll(es => es.map(e => e.title || e.textContent))).join('\n'); expect(text.includes(want), at(frame + ': the change row should read ' + JSON.stringify(want))) }

    // Typing in an Add token dialog's value keeps focus there (QA 17 Dec 12:59: each keystroke sent focus back to Name)
    if (width === 1440) for (const [where, kind] of [['color/tokens'], ['typography/tokens', 'Font size'], ['typography/tokens', 'Text style'], ['spacing/tokens'], ['radius/tokens'], ['elevation/tokens'], ['motion/tokens'], ['motion/tokens', 'Easing']]) {
      step = 'add-token focus ' + where + ' ' + (kind ?? '')
      await open(where)
      if (kind) await type(kind)
      const field = dialog.locator('input:not([aria-label="Name"]):not([aria-label="New group"])').first()
      await field.click(); await page.keyboard.type('16')
      const kept = await field.evaluate(input => [document.activeElement === input, input.value, input.getAttribute('aria-label')])
      expect(kept[0] && kept[1] === '16', at('add-token focus: typing in ' + where + ' ' + (kind ?? '') + ' stays in ' + kept[2] + ', ' + JSON.stringify(kept)))
      await discard('this token')
    }
    // The same on an area with no tokens yet, opened from its empty state
    if (width === 1440) {
      const path = repo('bare-' + asked), file = join(path, '.declar/system.json'), system = JSON.parse(readFileSync(file, 'utf8'))
      system.tokens = {}; writeFileSync(file, JSON.stringify(system)); commitSystem(path)
      const bid = (await post(url, '/api/workspace/open', { path })).repo.id
      for (const [where, kind] of [['typography', 'Font size'], ['color'], ['spacing'], ['radius']]) {
        step = 'add-token focus empty ' + where
        await page.goto(url + '/#/p/' + bid + '/' + where); await page.waitForTimeout(1000)
        await page.getByRole('button', { name: /^Add (token|style)$/ }).first().click(); await dialog.waitFor()
        if (kind) await type(kind)
        const field = dialog.locator('input:not([aria-label="Name"]):not([aria-label="New group"])').first()
        // a person types with pauses: a page that redraws meanwhile must not take the focus
        await field.click(); await page.keyboard.type('1'); await page.waitForTimeout(3000); await page.keyboard.type('6')
        const kept = await field.evaluate(input => [document.activeElement === input, input.value, input.getAttribute('aria-label'), document.activeElement?.getAttribute('aria-label')])
        expect(kept[0] && kept[1] === '16', at('add-token focus: on an empty ' + where + ' typing stays in ' + kept[2] + ', ' + JSON.stringify(kept)))
        await discard('this token')
      }
    }

    // sc-layout, sc-z-index, sc-opacity, their -empty, -add and phone frames, the area menu and Overview cards (QA batch 1, approved 17 Dec)
    step = 'sc-layout'
    {
      const path = repo('flat-' + asked), file = join(path, '.declar/system.json'), system = JSON.parse(readFileSync(file, 'utf8'))
      const px = value => ({ type: 'dimension', value: { value, unit: 'px' }, description: '' }), num = value => ({ type: 'number', value, description: '' })
      Object.assign(system.tokens, { 'layout.breakpoint.sm': px(320), 'layout.breakpoint.md': px(672), 'layout.columns.sm': num(4), 'layout.gutter': px(32),
        'z-index.base': num(0), 'z-index.tooltip': num(800), 'z-index.toast-notification': num(900), 'opacity.low': num(0.3), 'opacity.base': num(1) })
      writeFileSync(file, JSON.stringify(system)); commitSystem(path)
      const fid = (await post(url, '/api/workspace/open', { path })).repo.id
      const bare = repo('flat-bare-' + asked), bf = join(bare, '.declar/system.json'), bs = JSON.parse(readFileSync(bf, 'utf8'))
      writeFileSync(bf, JSON.stringify(bs))
      const eid = (await post(url, '/api/workspace/open', { path: bare })).repo.id
      // A project with every tile filled, and Other's long names (sc-overview-tiles)
      const tp = repo('tiles-' + asked), tf = join(tp, '.declar/system.json'), ts = JSON.parse(readFileSync(tf, 'utf8'))
      Object.assign(ts.tokens, { 'layout.breakpoint.sm': px(640), 'layout.breakpoint.md': px(768), 'layout.breakpoint.lg': px(1024), 'layout.breakpoint.xl': px(1280), 'layout.columns': num(12),
        'z-index.dropdown': num(10), 'z-index.modal': num(40), 'z-index.toast': num(50), 'opacity.faint': num(0.1), 'opacity.half': num(0.5), 'opacity.full': num(1),
        'duration.base': { type: 'duration', value: { value: 300, unit: 'ms' }, description: '' }, 'easing.out': { type: 'cubicBezier', value: [0, 0, 0.2, 1], description: '' },
        'Typography-Primitives.Line-height-primitives-for-headings-and-display.01': num(1.1), 'Typography-Primitives.Line-height-primitives-for-headings-and-display.02': num(1.2), 'Brand-Legacy.Scale-01': num(12) })
      writeFileSync(tf, JSON.stringify(ts)); commitSystem(tp)
      const tid = (await post(url, '/api/workspace/open', { path: tp })).repo.id
      const tileReport = () => page.locator('.ovg2 .ovk').evaluateAll(ks => ks.map(k => {
        const t = k.querySelector('.t'), r = t.getBoundingClientRect(), all = [...t.querySelectorAll('*')]
        const out = all.filter(e => { const q = e.getBoundingClientRect(); return q.width > 0 && (q.left < r.left - 1 || q.right > r.right + 1 || q.top < r.top - 1 || q.bottom > r.bottom + 1) }).length
        const wraps = all.filter(e => ['EM', 'B', 'SMALL'].includes(e.tagName) && e.getClientRects().length > 1).length
        return { name: k.querySelector(':scope > b').firstChild.textContent, w: Math.round(r.width), kind: t.querySelector('[data-tile]')?.dataset.tile ?? (t.querySelector('.ove') ? 'empty' : 'drawn'), out, wraps }
      }))
      const read = () => page.evaluate(() => ({ head: document.querySelector('.d-ph p')?.textContent,
        tables: [...document.querySelectorAll('.flat .pt')].map(t => [...t.querySelectorAll('.gh > span')].map(s => s.textContent).join('/') + ': ' + [...t.querySelectorAll('.tr')].map(r => [...r.children].filter(c => !c.classList.contains('rowmore') && c.tagName !== 'DIV').map(c => c.textContent).join('=')).join(', ')),
        end: (v => v && getComputedStyle(v).justifySelf)(document.querySelector('.flat .pt .tr > .m')),
        phone: [...document.querySelectorAll('[data-lh], [data-lr]')].map(r => r.innerText.replace(/\n/g, ' ')),
        swatch: (s => s && getComputedStyle(s.firstElementChild).opacity)(document.querySelector('.opsw')), empty: document.querySelector('.d-empty')?.innerText }))
      const show = async (id, where, want) => { await page.goto(url + '/#/p/' + id + '/' + where); await page.getByText(want).first().waitFor({ timeout: 15000 }).catch(() => {}); return read() }
      let got = await show(fid, 'layout', 'layout.gutter')
      if (width === 390) { await page.locator('[data-lh]').first().waitFor(); got = await read() }
      if (width === 390) expect(got.phone.join('|') === 'Breakpoints 2|layout.breakpoint.sm 320px|layout.breakpoint.md 672px|Grid 2|layout.columns.sm 4|layout.gutter 32px', at('sc-phone-layout: rows ' + JSON.stringify(got.phone)))
      else expect(got.head === '4 tokens' && got.tables.join(' ; ') === 'Breakpoints2/Min width: layout.breakpoint.sm=320px, layout.breakpoint.md=672px ; Grid2/Value: layout.columns.sm=4, layout.gutter=32px' && got.end === 'end', at('sc-layout: two tables, values at the end, ' + JSON.stringify(got)))
      // Measured against sc-layout at 1440: 40px rows, the value's right edge on the page's, 40px between the two tables; the same at 1024
      if (width === 1440) for (const [w, h] of [[1440, 900], [1024, 768]]) {
        await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(300)
        const geo = await page.evaluate(() => { const R = e => e.getBoundingClientRect(), t = [...document.querySelectorAll('.flat .pt')], row = document.querySelector('.flat .pt .tr'), v = row.querySelector('.m')
          return { row: Math.round(R(row).height), right: Math.round(R(v).right), page: Math.round(R(document.querySelector('.d-ph p')).right), gap: Math.round(R(t[1]).top - R(t[0]).bottom) } })
        expect(geo.row === 40 && Math.abs(geo.right - geo.page) <= 1 && geo.gap === 40, at('sc-layout geometry at ' + w + ': ' + JSON.stringify(geo)))
      }
      // Back to the run's own size (the 390 run went on at 1440 before, 17 Dec)
      if (width === 1440) await page.setViewportSize({ width: 1440, height: 900 })
      step = 'sc-z-index'
      got = await show(fid, 'z-index', 'z-index.tooltip')
      if (width !== 390) expect(got.tables.join() === 'Z-index3/Value: z-index.base=0, z-index.tooltip=800, z-index.toast-notification=900' && got.end === 'end', at('sc-z-index: ' + JSON.stringify(got)))
      step = 'sc-opacity'
      got = await show(fid, 'opacity', 'opacity.low')
      if (width === 390) { await page.locator('[data-lh]', { hasText: 'Opacity' }).waitFor(); got = await read() }
      if (width === 390) expect(got.phone.join('|') === 'Opacity 2|opacity.low 0.3|opacity.base 1', at('sc-phone-opacity: ' + JSON.stringify(got.phone)))
      else expect(got.tables.join() === 'Opacity2/Value/: opacity.low=0.3=, opacity.base=1=' && got.swatch === '0.3' && got.end !== 'end', at('sc-opacity: a value column and the swatch, ' + JSON.stringify(got)))
      for (const [where, text] of [['layout', 'No layout tokens yet. Add your breakpoints, then grid values such as columns, gutter and margin.'], ['z-index', 'No z-index tokens yet. Add one per layer, from the page to the top.'], ['opacity', 'No opacity tokens yet. Add the steps your app uses, from 0 to 1.']]) {
        step = 'sc-' + where + '-empty'
        got = await show(eid, where, text)
        expect(got.empty?.includes(text) && got.empty.includes('Add token') && got.head === 'No tokens yet', at(step + ': ' + JSON.stringify(got)))
      }
      if (width === 1440) {
        step = 'sc-area-menu'
        // A hash change keeps the last project on screen until this one loads: read the menu once its counts are this project's
        await page.goto(url + '/#/p/' + fid + '/color')
        let menu = []
        for (let tries = 0; tries < 20 && !menu.includes('Layout'); tries++) {
          if (tries) { await page.keyboard.press('Escape'); await page.waitForTimeout(250) }
          await page.locator('.d-sub').first().click()
          menu = await page.locator('.d-menu').first().evaluate(m => [...m.querySelectorAll('.it')].map(i => i.innerText.replace(/\s+/g, ' ').trim()))
        }
        const m = menu.findIndex(row => row.startsWith('Motion'))
        // sc-page-menu-calm (card 20 Dec): one count only, the changes waiting; areas with tokens are listed as they come
        expect(menu.slice(m + 1, m + 4).join('|') === 'Layout|Z-index|Opacity', at('sc-page-menu-calm: Layout, Z-index, Opacity after Motion, ' + JSON.stringify(menu)))
        await page.keyboard.press('Escape')
        step = 'sc-overview'
        await page.goto(url + '/#/p/' + eid + '/overview'); await page.locator('.ovk').first().waitFor()
        // The tiles say Checking… until the app's code is read; that has to end
        const read = Date.now()
        if (!await page.waitForFunction(() => !/Checking…/.test(document.querySelector('.ovg2')?.textContent ?? 'Checking…'), null, { timeout: 60000 }).then(() => true, () => false)) failures.push(at('sc-overview: tiles still say Checking… after a minute'))
        else if (Date.now() - read > 5000) console.log('sc-overview: the code took ' + (Date.now() - read) + ' ms to read')
        // Code that can't be read ends the wait too
        await page.route(/\/standard$/, route => route.fulfill({ status: 500, json: { error: 'x' } })); await page.reload(); await page.locator('.ovk').first().waitFor()
        if (!await page.waitForFunction(() => !/Checking…/.test(document.querySelector('.ovg2')?.textContent ?? 'Checking…'), null, { timeout: 5000 }).then(() => true, () => false)) failures.push(at('sc-overview: the code can’t be read and the tiles still say Checking…'))
        await page.unroute(/\/standard$/); await page.reload(); await page.locator('.ovk').first().waitFor()
        await page.waitForFunction(() => !/Checking…/.test(document.querySelector('.ovg2')?.textContent ?? 'Checking…'), null, { timeout: 60000 }).catch(() => {})
        const cards = await page.locator('.ovg2 .ovk').evaluateAll(ks => ks.map(k => k.querySelector('b').textContent + ':' + k.querySelector('small').textContent + ':' + (k.querySelector('.ove em')?.textContent ?? '')))
        const at3 = cards.findIndex(c => c.startsWith('Motion'))
        // Every area a tile, an empty one with its empty tile (sc-overview-repo, card 20 Dec 12:50Z)
        // Z-index and Opacity show only when the system or the code has some (D118 pick 1a); this fixture's code has neither
        expect(cards.slice(at3 + 1, at3 + 3).join('|') === 'Layout:No tokens:No tokens yet|Components:No components:No components yet', at('sc-overview: Layout empty after Motion, no Z-index or Opacity, ' + JSON.stringify(cards)))
        step = 'sc-overview-tiles'
        // Every tile draws its area's values (sc-overview-tiles, 20 Dec: "some preview cards look good and correct while some
        // others are empty or completely broken"): nothing leaves its tile, no label wraps, and a filled area never falls back to its icon
        await page.goto(url + '/#/p/' + tid + '/overview'); await page.locator('.ovk [data-tile="other"]').waitFor()
        const tiles = await tileReport()
        const kinds = Object.fromEntries(tiles.map(t => [t.name, t.kind]))
        expect(kinds.Layout === 'layout' && kinds['Z-index'] === 'z-index' && kinds.Opacity === 'opacity' && kinds.Motion === 'motion' && kinds.Other === 'other', at('sc-overview-tiles: every filled area draws its values, ' + JSON.stringify(kinds)))
        expect(new Set(tiles.map(t => t.w)).size === 1, at('sc-overview-tiles: every tile fills its column, ' + JSON.stringify(tiles.map(t => t.name + ' ' + t.w))))
        expect(tiles.every(t => !t.out && !t.wraps), at('sc-overview-tiles: a tile keeps its drawing inside and its labels on one line, ' + JSON.stringify(tiles.filter(t => t.out || t.wraps))))
        // Version 7 (Geist's grammar, card 20 Dec): each specimen labeled with its real value; Motion's curve is the system's first easing (here easing.linear)
        const labels = await page.locator('[data-tile]').evaluateAll(ts => ts.filter(t => ['motion', 'layout', 'z-index', 'opacity'].includes(t.dataset.tile)).map(t => t.dataset.tile + ':' + [...t.querySelectorAll('em, i')].map(e => e.textContent).filter(Boolean).join(',')))
        const curve = await page.locator('[data-tile="motion"] svg > path').getAttribute('d')
        expect(labels.join('|') === 'motion:300ms|layout:640,768,1024,1280|z-index:10,40,50|opacity:0.1,0.5,1' && curve === 'M1 71C1 71 175 1 175 1', at('sc-overview-tiles: every specimen says its value, ' + JSON.stringify({ labels, curve })))
        const other = await page.locator('[data-tile="other"] small').evaluateAll(bs => bs.map(b => ({ cut: b.scrollWidth > b.clientWidth, ellipsis: getComputedStyle(b).textOverflow })).find(o => o.cut) ?? {})
        expect(other.cut && other.ellipsis === 'ellipsis', at('sc-overview-tiles: Other cuts a long group name with an ellipsis, ' + JSON.stringify(other)))
        await page.locator('.ovg2').screenshot({ path: join(temp, 'tiles-' + width + '.png') })
        step = 'sc-opacity-add'
        await page.goto(url + '/#/p/' + fid + '/opacity'); await page.getByText('opacity.low').first().waitFor()
        await page.getByRole('button', { name: 'Add token' }).first().click(); await dialog.waitFor()
        await dialog.getByLabel('Name', { exact: true }).fill('medium'); await dialog.getByLabel('Value', { exact: true }).fill('0.65')
        const add = await dialog.evaluate(d => ({ title: d.querySelector('h3').textContent, group: d.querySelector('[aria-label="Group"]')?.innerText.trim(), type: d.querySelector('[aria-label="Type"]')?.innerText.trim(),
          tiles: [...d.querySelectorAll('.ovk')].map(k => k.querySelector('b').textContent + ' ' + k.querySelector('small').textContent + ' ' + getComputedStyle(k.querySelector('.opc')).opacity) }))
        expect(add.title === 'Add opacity token' && add.group === 'Opacity' && add.type === 'Number' && add.tiles.join('|') === 'opacity.low 0.3 0.3|opacity.medium · new 0.65 0.65', at('sc-opacity-add: ' + JSON.stringify(add)))
        await discard('opacity.medium')
        step = 'sc-layout-add'
        await page.goto(url + '/#/p/' + fid + '/layout'); await page.getByText('layout.gutter').first().waitFor()
        await page.getByRole('button', { name: 'Add token' }).first().click(); await dialog.waitFor()
        await dialog.getByRole('button', { name: 'Group', exact: true }).click()
        const options = await page.locator('.d-smenu').getByRole('option').allInnerTexts()
        expect(options.map(o => o.trim()).join('|') === 'No group|Breakpoints|Grid', at('sc-layout-add: groups ' + JSON.stringify(options)))
        await page.locator('.d-smenu').getByRole('option', { name: 'Breakpoints' }).click()
        const lay = await dialog.evaluate(d => ({ title: d.querySelector('h3').textContent, pre: d.querySelector('.pre')?.textContent, type: d.querySelector('[aria-label="Type"]')?.innerText.trim() }))
        expect(lay.title === 'Add layout token' && lay.pre === 'layout.breakpoint.' && lay.type === 'Dimension', at('sc-layout-add: ' + JSON.stringify(lay)))
        await discard('this token')
      }
    }

    // sc-preview, -few, -empty, sc-phone-preview and the area menu's Preview (QA batch 1, approved 17 Dec; role rule 13:10)
    step = 'sc-preview'
    {
      const make = (name, tokens, modes = ['Light', 'Dark']) => { const path = repo(name + '-' + asked), file = join(path, '.declar/system.json'), sys = JSON.parse(readFileSync(file, 'utf8'))
        sys.tokens = tokens; sys.modes = modes; writeFileSync(file, JSON.stringify(sys)); commitSystem(path); return post(url, '/api/workspace/open', { path }).then(r => r.repo.id) }
      const c = (l, d) => ({ type: 'color', value: hex(l), ...(d ? { modes: { Dark: hex(d) } } : {}), description: '' })
      const full = await make('pv', { 'surface.canvas': c('#F8F7F4', '#1D1D1D'), 'surface.panel': c('#FFFFFF', '#272727'), 'surface.quiet': c('#F0EFE9', '#2E2E2E'), 'surface.hover': c('#F2F2ED', '#303030'),
        'ink.primary': c('#1D211F', '#F2F2F2'), 'ink.muted': c('#626961', '#B2B2B2'), 'line.subtle': c('#E7E6DF', '#414141'), 'action.primary': c('#304EE2', '#3452E2'), 'action.soft': c('#EEF0FF', '#2C3555'),
        'action.text': c('#2D47BD', '#AEBDFF'), 'feedback.success': c('#26714B', '#7FD3A0'), 'feedback.danger': c('#A12F3C', '#F4A3B0'), 'font.ui': { type: 'fontFamily', value: 'Geist', description: '' },
        'radius.control': dim(8), 'radius.panel': dim(12), 'spacing.1': dim(4), 'spacing.2': dim(8), 'spacing.3': dim(12), 'spacing.4': dim(16), 'spacing.6': dim(24) })
      const few = await make('pv-few', { 'brand.primary': c('#E8693F') }), none = await make('pv-empty', {}, [])
      // sc-preview-flat (14:50): Light's card fill is the page's, so Light's cards take Lines as a 1px outline; Dark's stay borderless
      const flat = await make('pv-flat', { 'surface.page': c('#FFFFFF', '#111111'), 'surface.raised': c('#FFFFFF', '#222222'), 'ink.primary': c('#111111', '#F2F2F2'), 'line.default': c('#E5E5E5', '#333333') })
      const read = () => page.evaluate(() => { const st = document.querySelector('[data-st]'), cs = st && getComputedStyle(st), R = e => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] }
        return { line: document.querySelector('.d-ph p')?.textContent, theme: document.documentElement.dataset.theme, tabs: [...document.querySelectorAll('.d-ph [role=tab]')].map(t => t.textContent + (t.classList.contains('on') ? '*' : '')),
          vars: cs && ['canvas', 'primary', 'on', 'r2', 's5'].map(v => cs.getPropertyValue('--p-' + v).trim()), note: document.querySelector('[data-note]')?.innerText.replace(/\n/g, ' '),
          cap: document.querySelector('[data-cap]')?.innerText.replace(/\n/g, ' '), uses: [...document.querySelectorAll('[data-uses] > div')].map(r => r.innerText.replace(/\s+/g, ' ').trim()),
          st: st && R(st), cols: st && [...st.querySelectorAll('[data-x~=c],[data-x~=al]')].map(R), mtw: (m => m && R(m))(document.querySelector('[data-mtw]')) } })
      // Wait for this project's page: a hash change keeps the last project's Preview on screen until the new system loads
      const show = async (id, want) => { await page.goto(url + '/#/p/' + id + '/preview'); await page.waitForTimeout(500); await page.waitForFunction(() => !/Reading/.test(document.querySelector('.d-ph p')?.textContent ?? '')); await page.locator('[data-st]').waitFor(); await page.getByText(want).first().waitFor({ timeout: 15000 }).catch(() => {}); await page.waitForTimeout(300); return read() }
      let got = await show(full, 'What it uses')
      const on = got.theme === 'dark' ? 'Dark' : 'Light'
      expect(got.cap === 'What it uses 20 of your tokens' && got.uses.join('|') === 'Page surface.canvas|Cards and fields surface.panel|Quiet fill surface.quiet|Hover surface.hover|Text ink.primary|Quiet text ink.muted|Lines line.subtle|Primary action.primary|On primary Picked for contrast|Selected action.soft · action.text|Success · Danger feedback.success · feedback.danger|Font font.ui|Corners radius.control · radius.panel|Gaps spacing.1 · 2 · 3 · 4 · 6',
        at('sc-preview: What it uses ' + JSON.stringify([got.cap, got.uses])))
      expect(got.tabs.join() === ['Light', 'Dark'].map(m => m + (m === on ? '*' : '')).join() && got.vars.join() === (on === 'Light' ? '#F8F7F4,#304EE2,#FFFFFF,12px,24px' : '#1D1D1D,#3452E2,#FFFFFF,12px,24px'), at('sc-preview: opens in Declar’s mode ' + JSON.stringify(got)))
      if (width === 390) {
        // sc-phone-preview: tabs under the title, one column of six cards, 24px from the tabs to the canvas
        await page.locator('[data-mtw]').waitFor()
        const geo = await page.evaluate(() => { const R = e => e.getBoundingClientRect(), st = document.querySelector('[data-st]'), m = document.querySelector('[data-mtw]')
          return { st: [Math.round(R(st).x), Math.round(R(st).width)], cards: [...st.children].map(c => Math.round(R(c).x) + '/' + Math.round(R(c).width)), gap: Math.round(R(st).top - R(m).bottom) } })
        expect(got.line === 'Sample screens drawn only with your tokens' && geo.st.join() === '20,350' && geo.cards.join() === Array(6).fill('32/326').join() && geo.gap === 24, at('sc-phone-preview: ' + JSON.stringify([got.line, geo])))
      } else {
        expect(got.line === 'Sample screens drawn only with your tokens · Light and Dark', at('sc-preview: line ' + got.line))
        // Measured against sc-preview-wide, sc-preview, sc-preview-tablet and sc-preview-tablet-portrait (build questions 17 Dec 14:40,
        // 14:55): capped at 1400 and centered, 3 columns from 56rem of page, 2 from 42rem (the alert across, then Email me about |
        // Delete workspace), 1 below; the invoices always across
        const three = (x, w) => [x, x, x + w + 16, x + w + 16, x + 2 * (w + 16), x + 2 * (w + 16), x + 2 * (w + 16)].map(l => l + '/' + w).join() + ',' + x + '/' + (3 * w + 32)
        for (const [w, h, st, cols] of [[2560, 1440, '828,1320', '852/413,852/413,1281/413,1281/413,1711/413,1711/413,1711/413,852/1272'], [1440, 900, '456,944', three(480, 288)], [1024, 768, '96,888', '120/412,120/412,548/412,548/412,120/840,120/412,548/412,120/840'], [768, 1024, '96,632', Array(8).fill('120/584').join()]]) {
          await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(300)
          const geo = await read()
          expect([geo.st[0], geo.st[2]].join() === st && geo.cols.map(c => c[0] + '/' + c[2]).join() === cols, at('sc-preview geometry at ' + w + ': ' + JSON.stringify([geo.st, geo.cols])))
          // The canvas starts at the header's left edge; the tabs are 26px pills ending at the canvas's right edge; cards have no outline
          const edge = await page.evaluate(() => { const R = e => e?.getBoundingClientRect(), st = R(document.querySelector('[data-st]')), mt = R(document.querySelector('[data-mt]')), h1 = R(document.querySelector('.d-ph h1'))
            if (!st || !mt || !h1) return { missing: [!st && 'canvas', !mt && 'tabs', !h1 && 'title'].filter(Boolean) }
            return { h1: Math.round(h1.left - st.left), tabs: [Math.round(mt.height), Math.round(mt.right - st.right)], card: getComputedStyle(document.querySelector('[data-st] [data-x~=c]')).boxShadow } })
          expect(edge.h1 === 0 && edge.tabs.join() === '26,0' && edge.card === 'none', at('sc-preview edges at ' + w + ': ' + JSON.stringify(edge)))
        }
        await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(300)
        // The samples are live (14:40, sc-preview-states): the checkbox, a switch, the row checkboxes and Select all, the disabled
        // Previous, and focus on a field draws the 3px Selected ring with a Primary border
        step = 'sc-preview live'
        const stage = page.locator('[data-st]')
        const remember = stage.getByRole('checkbox', { name: /Remember me/ })
        const was = await remember.isChecked(); await stage.locator('label', { hasText: 'Remember me' }).click()
        const updates = stage.getByRole('switch').nth(2), updatesWas = await updates.isChecked(); await updates.click({ force: true })
        const footer = () => stage.locator('[data-x~=tf] > span').first().innerText()
        const before = await footer()
        await stage.getByRole('checkbox', { name: 'Select all' }).click({ force: true }); const allOn = await footer()
        await stage.getByRole('checkbox', { name: 'Select all' }).click({ force: true }); const allOff = await footer()
        await stage.getByLabel('Email', { exact: true }).focus(); await page.waitForTimeout(300)
        const ring = await stage.getByLabel('Email', { exact: true }).evaluate(e => { const cs = getComputedStyle(e); return [cs.boxShadow, cs.borderColor] })
        const live = { remember: [was, await remember.isChecked()], updates: [updatesWas, await updates.isChecked()], footer: [before, allOn, allOff], previous: await stage.getByRole('button', { name: 'Previous' }).isDisabled(), ring }
        expect(live.remember[0] !== live.remember[1] && live.updates[0] !== live.updates[1] && live.footer.join('|') === '1 of 4 selected|4 of 4 selected|0 of 4 selected' && live.previous && /3px/.test(ring[0]) && ['rgb(48, 78, 226)', 'rgb(52, 82, 226)'].includes(ring[1]), at('sc-preview live: ' + JSON.stringify(live)))
        // Arrow keys move between the mode tabs (role=tab)
        await page.getByRole('tab', { name: on }).focus(); await page.keyboard.press('ArrowRight')
        expect((await read()).tabs.includes((on === 'Light' ? 'Dark' : 'Light') + '*'), at('sc-preview: ArrowRight moves to the next mode'))
        await page.keyboard.press('ArrowLeft')
        const other = on === 'Light' ? 'Dark' : 'Light'
        await page.getByRole('tab', { name: other }).click(); got = await read()
        expect(got.tabs.includes(other + '*') && got.vars[0] === (other === 'Dark' ? '#1D1D1D' : '#F8F7F4'), at('sc-preview: a tab switches the samples ' + JSON.stringify(got)))
        await page.locator('.d-sub').first().click()
        const menu = await page.locator('.d-menu').first().evaluate(m => [...m.querySelectorAll('.it')].map(i => i.innerText.trim()).slice(0, 4))
        expect(menu.join('|') === 'Overview|Changes|Preview|Color', at('sc-page-menu-noapp: Preview in the place of Screens (D122) ' + JSON.stringify(menu)))
        await page.keyboard.press('Escape')
      }
      step = 'sc-preview-flat'
      {
        await show(flat, 'What it uses')
        const outline = mode => page.evaluate(() => getComputedStyle(document.querySelector('[data-st] [data-x~=c]')).boxShadow)
        const tab = async mode => { if (await page.getByRole('tab', { name: mode }).count()) { await page.getByRole('tab', { name: mode }).click(); await page.waitForTimeout(200) } }
        await tab('Light'); const light = await outline(); await tab('Dark'); const dark = await outline()
        expect(/rgb\(229, 229, 229\) 0px 0px 0px 1px inset/.test(light) && dark === 'none', at('sc-preview-flat: ' + JSON.stringify({ light, dark })))
      }
      step = 'sc-preview-few'
      got = await show(few, 'What it uses')
      expect(got.note === 'Only Color has tokens, so text, lines, corners and gaps use Declar’s own until you add them.' && got.cap === 'What it uses 1 of your tokens' && got.vars[1] === '#E8693F' && got.vars[2] === '#000000'
        && got.uses.slice(0, 1).join() === 'Page Declar’s default' && got.uses[7] === 'Primary brand.primary' && got.uses[8] === 'On primary Picked for contrast' && got.uses[13] === 'Gaps Declar’s default', at('sc-preview-few: ' + JSON.stringify(got)))
      step = 'sc-preview-empty'
      got = await show(none, 'No tokens yet')
      expect(got.line === 'Sample screens drawn with Declar’s own tokens' && got.note === 'No tokens yet, so the samples use Declar’s own colors, type and spacing. Add yours and they take over. Go to Color' && !got.tabs.length && !got.uses.length && !got.cap,
        at('sc-preview-empty: ' + JSON.stringify(got)))
    }

    // sc-color-ramps-partial (QA batch 1, 17 Dec): a ramp row draws an empty hairline square at a step its group uses and it
    // has no token at; a color off the scale stays one swatch
    step = 'sc-color-ramps-partial'
    {
      const path = repo('ramps-' + asked), file = join(path, '.declar/system.json'), system = JSON.parse(readFileSync(file, 'utf8'))
      Object.assign(system.tokens, { 'color.blue.100': { type: 'color', value: hex('#DBEAFE'), description: '' }, 'color.blue.500': { type: 'color', value: hex('#3B82F6'), description: '' },
        'color.blue.900': { type: 'color', value: hex('#1E3A8A'), description: '' }, 'color.red.500': { type: 'color', value: hex('#EF4444'), description: '' } })
      // Ramps draw for a system that keeps its source's order (an import, D072)
      system.order = Object.keys(system.tokens)
      writeFileSync(file, JSON.stringify(system)); commitSystem(path)
      const rid = (await post(url, '/api/workspace/open', { path })).repo.id
      await page.goto(url + '/#/p/' + rid + '/color'); await page.locator('.rp').first().waitFor()
      const grid = await page.locator('.rp', { has: page.locator('.nm', { hasText: 'red' }) }).evaluate(g => {
        const cells = [...g.children], at = cells.findIndex(c => c.textContent === 'red')
        return { heads: cells.filter(c => c.classList.contains('hd')).map(c => c.textContent), red: cells.slice(at + 1, at + 4).map(c => c.tagName + (c.hasAttribute('data-empty') ? ':empty:' + c.title + ':' + Math.round(c.getBoundingClientRect().width) + ':' + getComputedStyle(c).boxShadow.includes('inset') + ':' + getComputedStyle(c).backgroundColor : '')) }
      })
      const blank = 'I:empty:No token at this step:40:true:rgba(0, 0, 0, 0)'
      expect(grid.heads.join() === '100,500,900' && grid.red[0] === blank && grid.red[1] === 'I' && grid.red[2] === blank, at('sc-color-ramps-partial: red draws empty squares at 100 and 900, ' + JSON.stringify(grid)))
    }

    // sc-typography-scale: headings, text, then caption and code, each style's own name set in its real family, size, line height and
    // weight, no 32px cap, then each font once with the weights the styles use
    step = 'sc-typography-scale'
    {
      const path = repo('type-' + asked), file = join(path, '.declar/system.json'), system = JSON.parse(readFileSync(file, 'utf8'))
      const dim = value => ({ value, unit: 'px' })
      for (const key of Object.keys(system.tokens)) if (['fontFamily', 'typography'].includes(system.tokens[key].type)) delete system.tokens[key]
      Object.assign(system.tokens, { 'font.ui': { type: 'fontFamily', value: ['Geist', 'system-ui'], description: 'Everything you read' },
        'text.display': { type: 'typography', value: { fontFamily: '{font.ui}', fontSize: dim(40), fontWeight: 500, lineHeight: 1.375, letterSpacing: dim(0) } },
        'text.body.small': { type: 'typography', value: { fontFamily: '{font.ui}', fontSize: dim(12), fontWeight: 400, lineHeight: 1.625, letterSpacing: dim(0) } } })
      writeFileSync(file, JSON.stringify(system))
      commitSystem(path)
      const tid = (await post(url, '/api/workspace/open', { path })).repo.id
      await page.goto(url + '/#/p/' + tid + '/typography'); await page.locator('[data-ty] [data-n]', { hasText: 'text.display' }).waitFor({ timeout: 15000 }).catch(async () => console.log('ty page:', (await page.locator('main').innerText().catch(() => '')).slice(0, 300)))
      const ty = await page.evaluate(() => ({ heads: [...document.querySelectorAll('[data-ty] h3')].map(h => h.innerText.replace(/\s+/g, ' ')),
        rows: [...document.querySelectorAll('[data-ty] [data-tr]')].map(r => [...r.children].map(c => c.innerText.replace(/\s*\n\s*/g, ' ')).join(' | ')),
        big: (s => s && [getComputedStyle(s).fontSize, getComputedStyle(s).lineHeight, getComputedStyle(s).fontWeight])(document.querySelector('[data-ty] [data-tr]:not([data-f]) [data-s]')),
        cols: (r => r && getComputedStyle(r).gridTemplateColumns)(document.querySelector('[data-ty] [data-tr]')) }))
      const rows = ['Geist Regular Medium | font.ui', 'Display | text.display 40 / 55 · Medium · Geist', 'Body small | text.body.small 12 / 19.5 · Regular · Geist']
      expect(ty.heads.join() === 'Families 1,Headings 1,Text 1' && ty.rows.join('\n') === rows.join('\n') && ty.big?.join() === '40px,55px,500', at('sc-typography-scale: families, headings, then text as drawn, ' + JSON.stringify(ty)))
      if (width === 1440) {
        expect(ty.cols?.split(' ').slice(1).join() === '280px', at('sc-typography-scale: columns ' + ty.cols))
        // sc-typography-tablet: the same two columns, and under 900 the name and values go under the sample
        for (const [size, want] of [[1024, 2], [768, 1]]) {
          await page.setViewportSize({ width: size, height: 768 }); await page.waitForTimeout(300)
          const cols = await page.evaluate(() => getComputedStyle(document.querySelector('[data-ty] [data-tr]')).gridTemplateColumns)
          expect(cols.split(' ').length === want, at('sc-typography-tablet at ' + size + ': columns ' + cols))
        }
        await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(300)
      }
    }

    // sc-elevation-edit (QA batch 1, approved 17 Dec): a shadow is edited by its Add dialog's fields, X, Y, Blur, Spread, Color
    if (width === 1440) {
      step = 'sc-elevation-edit'
      await page.goto(url + '/#/p/' + id + '/elevation'); await page.waitForTimeout(1000)
      await page.locator('.ovg2 button.ovk', { hasText: 'elevation.9' }).click()
      const panel = page.locator('.dock [data-te]'); await panel.waitFor()
      const labels = await panel.locator('[data-sec]').nth(1).locator('[data-h], [data-r] > span:first-child').allInnerTexts()
      expect(labels.join('/') === 'Mode/X/Y/Blur/Spread/Color' && (await panel.getByLabel('Blur', { exact: true }).inputValue()) === '60px', at('sc-elevation-edit: the Add dialog’s fields, ' + JSON.stringify(labels)))
      await panel.getByLabel('Blur', { exact: true }).fill('24px')
      await panel.getByRole('button', { name: 'Save', exact: true }).click(); await panel.waitFor({ state: 'detached' }); await page.waitForTimeout(800)
      const saved = JSON.parse(readFileSync(join(home, 'Projects', 'type-' + asked, '.declar/system.json'), 'utf8')).tokens['elevation.9'].value
      expect(saved.blur.value === 24 && saved.offsetY.value === 18, at('sc-elevation-edit: Save writes the new blur and keeps the rest, ' + JSON.stringify(saved)))
      // Undo puts it back, so the steps after see the system as it was
      await page.locator('.d-toast', { hasText: 'Saved' }).getByRole('button', { name: 'Undo' }).click(); await page.waitForTimeout(1000)
      expect(JSON.parse(readFileSync(join(home, 'Projects', 'type-' + asked, '.declar/system.json'), 'utf8')).tokens['elevation.9'].value.blur.value === 60, at('sc-elevation-edit: Undo puts the blur back'))
    }

    step = 'sc-typography-add-types'
    // sc-typography-add-types: six types, a text style first
    await open()
    expect(await dialog.locator('h3').innerText() === 'Add typography token', at('the dialog title'))
    expect((await dialog.getByRole('button', { name: 'Type', exact: true }).innerText()).trim() === 'Text style', at('sc-typography-add-types: the type starts as Text style'))
    await dialog.getByRole('button', { name: 'Type', exact: true }).click()
    const kinds = (await page.locator('.d-smenu').getByRole('option').allInnerTexts()).map(t => t.trim())
    expect(kinds.join('|') === 'Text style|Font family|Font weight|Font size|Line height|Letter spacing', at('sc-typography-add-types: the types are ' + JSON.stringify(kinds)))
    // A select's menu in a dialog is as wide as its field (at least 200), never the window (QA 17 Dec 11:33, the Group menu)
    const fit = await page.evaluate(async () => { const el = document.querySelector('.d-smenu'); await Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => undefined))); const m = el.getBoundingClientRect(), t = document.querySelector('.d-dialog [aria-expanded="true"]').getBoundingClientRect(); return { m: el.offsetWidth, t: Math.round(t.width), left: Math.round(m.left - t.left) } })
    expect(Math.abs(fit.m - Math.max(fit.t, 200)) <= 1 && Math.abs(fit.left) <= 1, at('the Type menu is ' + fit.m + 'px wide at ' + fit.left + 'px from its ' + fit.t + 'px field'))
    // Scrolling in the menu leaves it as it is: no reopening motion, same place (QA 17 Dec 12:01, the Group menu flickered)
    const still = await page.evaluate(async () => {
      const el = document.querySelector('.d-smenu')
      await Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => undefined)))
      const before = el.getBoundingClientRect()
      let starts = 0; el.addEventListener('animationstart', () => starts++)
      const frame = () => new Promise(r => requestAnimationFrame(() => r()))
      const moved = []
      for (let i = 0; i < 4; i++) { el.scrollTop += 20; el.dispatchEvent(new Event('scroll')); await frame(); await frame(); const r = el.getBoundingClientRect(); if (Math.abs(r.top - before.top) > 0.5 || Math.abs(r.left - before.left) > 0.5) moved.push([r.left, r.top]) }
      return { starts, moved, mounted: el.isConnected && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).opacity === '1' }
    })
    expect(still.starts === 0 && !still.moved.length && still.mounted, at('scrolling the Type menu replays its motion ' + still.starts + ' times, moves it ' + JSON.stringify(still.moved) + ', mounted ' + still.mounted))
    await dialog.getByRole('button', { name: 'Type', exact: true }).click()

    step = 'sc-typography-add-style'
    // sc-typography-add-style: five parts, the family from a token, one value for every mode
    await named('text.body')
    await dialog.getByRole('button', { name: 'Font family' }).click()
    const picker = page.locator('.d-picker.fpk')
    await picker.waitFor()
    expect((await picker.locator('[role=group]').first().getAttribute('aria-label')) === 'Tokens', at('sc-typography-add-style: the picker lists the font tokens first'))
    await picker.getByRole('option', { name: 'font.ui' }).click()
    for (const [label, value] of [['Font size', '15px'], ['Font weight', '400'], ['Line height', '1.5'], ['Letter spacing', '0']]) await dialog.getByLabel(label, { exact: true }).fill(value)
    // Info tips (17 Dec 14:15): no note under the fields; the first value's label carries the (i)
    expect(!(await dialog.innerText()).includes('Each part takes') && await dialog.locator('.fl2', { hasText: 'Font family' }).locator('.d-info[aria-label="Every mode starts with this value. Give a mode its own in Edit."]').count() === 1, at('sc-typography-add-style: the tip on Font family, no note'))
    const style = await dialog.locator('.tsamp').evaluate(e => [getComputedStyle(e).fontFamily, getComputedStyle(e).fontSize, getComputedStyle(e).lineHeight])
    expect(/Geist/.test(style[0]) && style[1] === '15px' && style[2] === '22.5px', at('sc-typography-add-style: the sample is drawn in the style, ' + style.join(' ')))
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '-style-' + width + '.png' })
    await save(); await changeSays('New · font.ui, 15px, 400, line height 1.5, letter spacing 0', 'sc-change-new-style')

    step = 'sc-typography-add-family'
    // sc-typography-add-family: the picker over the dialog, its source tabs and groups, names in their own font
    await open(); await type('Font family'); await named('font.display')
    // Mode values FINAL v2 (17 Dec 14:00): one Value that every mode starts with
    expect(await dialog.getByRole('button', { name: 'Dark' }).count() === 0 && await dialog.locator('.d-info[aria-label="Every mode starts with this value. Give a mode its own in Edit."]').count() === 1, at('sc-typography-add-family: one Value with the tip, no Dark field'))
    await dialog.getByRole('button', { name: 'Value', exact: true }).click(); await picker.waitFor()
    const shape = await picker.evaluate(p => {
      const list = p.querySelector('.list'), r = p.getBoundingClientRect(), d = document.querySelector('.d-dialog').getBoundingClientRect()
      return { width: Math.round(r.width), inside: !!p.closest('.d-dialog'), max: getComputedStyle(list).maxHeight, scrolls: list.scrollHeight > list.clientHeight,
        groups: [...p.querySelectorAll('[role=group]')].map(g => g.getAttribute('aria-label')), tabs: [...p.querySelectorAll('[role=tab]')].map(t => t.textContent),
        own: [...p.querySelectorAll('[role=option] .nm')].slice(0, 6).every(n => n.style.fontFamily.includes(n.textContent === 'System font' ? 'system-ui' : n.textContent)), over: r.bottom > d.bottom || r.right > d.right || r.top >= d.top }
    })
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '-picker-' + width + '.png' })
    expect(shape.width === Math.min(340, width - 16) && !shape.inside, at('sc-typography-add-family: the picker is 340px and floats over the dialog, ' + JSON.stringify(shape)))
    expect(shape.max === '264px' && shape.scrolls, at('sc-typography-add-family: the list is 264px high and scrolls, ' + shape.max))
    expect(shape.groups.join('|') === 'System|Google Fonts|Fontshare|On ' + words.here + '', at('sc-typography-add-family: groups ' + JSON.stringify(shape.groups)))
    expect(shape.tabs.join('|') === 'All|Google|Fontshare|On ' + words.here + '', at('sc-typography-add-family: tabs ' + JSON.stringify(shape.tabs)))
    expect(shape.own, at('sc-typography-add-family: each name is drawn in its own font'))
    await picker.getByRole('textbox', { name: 'Search fonts' }).fill('Inter')
    await picker.getByRole('option', { name: 'Inter', exact: true }).click()
    const field = await dialog.getByRole('button', { name: 'Value', exact: true }).evaluate(b => [b.innerText.trim(), b.querySelector('span').style.fontFamily, !!b.querySelector('.d-alias')])
    expect(field[0] === 'Inter' && /Inter/.test(field[1]) && !field[2], at('sc-typography-add-family-filled: the field shows only the name in its own font, ' + JSON.stringify(field)))
    expect((await dialog.innerText()).includes('From Google Fonts. Declar keeps the source, so the exported CSS loads it.'), at('sc-typography-add-family-filled: the note'))
    await save(); await changeSays('New · Inter, from Google Fonts · the exported CSS loads it', 'sc-change-new-family')

    step = 'sc-typography-add-family-mac'
    // sc-typography-add-family-mac: one source's tab, a font on this Mac and what that means
    await open(); await type('Font family'); await named('font.brand')
    await dialog.getByRole('button', { name: 'Value', exact: true }).click(); await picker.waitFor()
    await picker.getByRole('tab', { name: 'On ' + words.here }).click()
    const only = await picker.locator('[role=group]').evaluateAll(gs => gs.map(g => g.getAttribute('aria-label')))
    expect(only.join('|') === 'On ' + words.here, at('sc-typography-add-family-mac: the tab shows only that source, ' + JSON.stringify(only)))
    await picker.getByRole('textbox', { name: 'Search fonts' }).fill('Söh')
    expect((await picker.getByRole('option').allInnerTexts()).map(t => t.trim()).join('|') === 'Söhne|Söhne Mono', at('sc-typography-add-family-mac: search finds Söhne and Söhne Mono'))
    await picker.getByRole('option', { name: 'Söhne', exact: true }).click()
    expect((await dialog.innerText()).includes('Söhne is installed on ' + words.here + ', not served from the web. Your app shows it only where it ships the font files; elsewhere it falls back to system-ui.'), at('sc-typography-add-family-mac-filled: the note'))
    await save(); await changeSays('New · Söhne, installed on ' + words.here + ' · falls back to system-ui', 'sc-change-new-family-mac')

    step = 'sc-typography-add-size'
    // sc-typography-add-size: drawn at its real size on one line, fading at the edge
    await open(); await type('Font size'); await named('size.display')
    await dialog.getByLabel('Value', { exact: true }).fill('72px')
    const size = await dialog.locator('.tsamp').evaluate(e => [e.textContent, getComputedStyle(e).fontSize, getComputedStyle(e).whiteSpace, getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage])
    expect(size[0] === 'The quick brown fox' && size[1] === '72px' && size[2] === 'nowrap' && /linear-gradient/.test(size[3]), at('sc-typography-add-size: the sample, ' + JSON.stringify(size)))
    await save(); await changeSays('New · 72px in Light and Dark', 'sc-change-new-size')

    step = 'sc-spacing-add'
    // sc-spacing-add: one value, the new token among its nearest neighbors, bars scaled to the largest shown
    await open('spacing')
    expect(await dialog.locator('h3').innerText() === 'Add spacing token' && !await dialog.getByRole('button', { name: 'Type', exact: true }).count(), at('sc-spacing-add: the title, and no type'))
    expect((await dialog.locator('.fl2 > small').allInnerTexts()).join('|') === 'Group|Name|Value', at('sc-spacing-add: one Value field'))
    await named('spacing.5'); await dialog.getByLabel('Value', { exact: true }).fill('20px')
    const bars = await dialog.locator('.nb').evaluateAll(rows => rows.map(r => [r.children[0].textContent, r.children[1].textContent, r.classList.contains('on'), Math.round(r.children[2].getBoundingClientRect().width / r.children[2].parentElement.children[2].parentElement.getBoundingClientRect().width * 1000)]))
    expect(bars.map(b => b[0] + ' ' + b[1]).join('|') === 'spacing.4 16px|spacing.5 20px|spacing.6 24px' && bars.map(b => b[2]).join() === 'false,true,false', at('sc-spacing-add: neighbors ' + JSON.stringify(bars)))
    const widths = await dialog.locator('.nb .bar').evaluateAll(bs => bs.map(b => b.style.width))
    expect(widths.map(parseFloat).join('|') === '66.7|83.3|100', at('sc-spacing-add: bars scale to the largest shown, ' + widths.join(' ')))
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '-spacing-' + width + '.png' })
    await save(); await changeSays('New · 20px', 'sc-change-new-spacing')

    step = 'sc-radius-add'
    // sc-radius-add, -add-border: Radius or Border width; nearest neighbors by value (one below, one above, fewer at the ends)
    await open('radius')
    expect(await dialog.locator('h3').innerText() === 'Add radius or border token', at('sc-radius-add: the title'))
    expect((await dialog.getByRole('button', { name: 'Type', exact: true }).innerText()).trim() === 'Radius', at('sc-radius-add: the type starts as Radius'))
    await named('radius.pill'); await dialog.getByLabel('Value', { exact: true }).fill('999px')
    const tiles = await dialog.locator('.nr').evaluateAll(ts => ts.map(t => t.querySelector('.n').textContent + ' ' + t.querySelector('small').textContent + (t.classList.contains('on') ? ' on' : '') + ' ' + t.querySelector('.box').style.borderRadius))
    expect(tiles.join('|') === 'radius.panel 12px 12px|radius.pill 999px on 999px', at('sc-radius-add: tiles ' + JSON.stringify(tiles)))
    await save(); await changeSays('New · 999px', 'sc-change-new-radius')
    await open('radius'); await type('Border width'); await named('border.3'); await dialog.getByLabel('Value', { exact: true }).fill('3px')
    const lines = await dialog.locator('.nb').evaluateAll(rows => rows.map(r => r.children[0].textContent + ' ' + r.children[1].textContent + ' ' + r.children[2].style.borderTopWidth))
    expect(lines.join('|') === 'border.2 2px 2px|border.3 3px 3px', at('sc-radius-add-border: lines ' + JSON.stringify(lines)))
    await save(); await changeSays('New · 3px', 'sc-change-new-border')

    step = 'sc-elevation-tokens'
    // sc-elevation-tokens, -add: tiles with the white card; X, Y, Blur, Spread, Color; the new card beside its nearest neighbor
    await page.goto(url + '/#/p/' + id + '/elevation'); await page.waitForTimeout(1000)
    const card = await page.locator('.ovg2 .ovk').evaluateAll(ks => ks.map(k => [k.querySelector('b').textContent, k.querySelector('small').textContent, k.querySelector('.shc')?.getBoundingClientRect().width, getComputedStyle(k.querySelector('.t')).height]))
    expect(card.length === 1 && card[0][0] === 'elevation.9' && card[0][1] === '0 18px 60px #1b221e32' && (width === 390 || (card[0][2] === 96 && card[0][3] === '148px')), at('sc-elevation-tokens: tiles ' + JSON.stringify(card)))
    await open('elevation')
    expect(await dialog.locator('h3').innerText() === 'Add elevation token', at('sc-elevation-add: the title'))
    await named('elevation.10')
    for (const [label, value] of [['X', '0'], ['Y', '24px'], ['Blur', '64px'], ['Spread', '0'], ['Color', '#1b221e40']]) await dialog.getByLabel(label, { exact: true }).fill(value)
    const pair = await dialog.locator('.ovk').evaluateAll(ks => ks.map(k => k.querySelector('b').textContent + ' / ' + k.querySelector('small').textContent + ' / ' + getComputedStyle(k.querySelector('.t')).height))
    expect(pair.join('|') === 'elevation.9 / 0 18px 60px #1b221e32 / 104px|elevation.10 · new / 0 24px 64px #1b221e40 / 104px', at('sc-elevation-add: tiles ' + JSON.stringify(pair)))
    if (process.env.SHOTS) { await page.waitForTimeout(800); await page.screenshot({ path: process.env.SHOTS + '-elevation-' + width + '.png' }) }
    await save(); await changeSays('New · 0 24px 64px #1b221e40', 'sc-change-new-elevation')

    step = 'sc-motion-tokens'
    // sc-motion-tokens, -add: the card moves with the token; an easing at the system's duration; the curve editor
    await page.goto(url + '/#/p/' + id + '/motion'); await page.waitForTimeout(1000)
    const runs = await page.locator('.ovg2 .ovk').evaluateAll(ks => ks.map(k => [k.querySelector('b').textContent, k.querySelector('small').textContent, k.querySelector('.mvt').style.getPropertyValue('--t'), getComputedStyle(k.querySelector('.mvt i')).animationName]))
    expect(runs.map(r => r.join(' ')).join('|') === 'duration.base 0.9s 1.29s mvx|easing.linear linear 1.29s mvx', at('sc-motion-tokens: tiles ' + JSON.stringify(runs)))
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '-tiles-' + width + '.png' })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expect(await page.locator('.mvt i').first().evaluate(i => getComputedStyle(i).animationName) === 'none', at('sc-motion-tokens: the card stays still under reduced motion'))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await open('motion'); await type('Easing'); await named('easing.out')
    const curve = async () => (await dialog.getByRole('button', { name: 'Curve', exact: true }).innerText()).trim()
    await dialog.getByRole('button', { name: 'Curve', exact: true }).click(); await page.locator('.d-smenu').getByRole('option', { name: 'Ease out', exact: true }).click()
    expect(await dialog.getByLabel('Values', { exact: true }).inputValue() === '0, 0, 0.58, 1', at('sc-motion-add: a preset fills the values'))
    const handle = await dialog.locator('.bzh[data-handle="1"]').boundingBox()
    await page.mouse.move(handle.x + 6, handle.y + 6); await page.mouse.down(); await page.mouse.move(handle.x + 6 + 19.2, handle.y + 6, { steps: 4 }); await page.mouse.up()
    expect(await curve() === 'Custom bezier' && Number((await dialog.getByLabel('Values', { exact: true }).inputValue()).split(',')[0]) > 0.1, at('sc-motion-add: dragging a handle makes it Custom bezier, ' + await dialog.getByLabel('Values', { exact: true }).inputValue()))
    await dialog.getByLabel('Values', { exact: true }).fill('0.2, 0, 0, 1')
    const cards = await dialog.locator('.ovk').evaluateAll(ks => ks.map(k => k.querySelector('b').textContent + ' / ' + k.querySelector('small').textContent + ' / ' + k.querySelector('.mvt').style.getPropertyValue('--e')))
    expect(cards.join('|') === 'easing.linear / linear / linear|easing.out · new / cubic-bezier(0.2, 0, 0, 1) / cubic-bezier(0.2, 0, 0, 1)', at('sc-motion-add: tiles ' + JSON.stringify(cards)))
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '-motion-' + width + '.png' })
    const said = await dialog.innerText()
    // Info tips (17 Dec 14:15): no notes; the Curve label carries the tip
    expect(!said.includes('Drag the handles') && !said.includes('Both run') && await dialog.locator('.d-info[aria-label="Every mode starts with this value. Give a mode its own in Edit."]').count() === 1, at('sc-motion-add: no notes, the tip on Curve'))
    await save(); await changeSays('New · cubic-bezier(0.2, 0, 0, 1)', 'sc-change-new-easing')
    await page.close()
  }
} catch (error) { failures.push(step + ': ' + error.message.split('\n')[0]); if (process.env.SHOT && shot) await shot.screenshot({ path: process.env.SHOT }).catch(() => {}) }
finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Add token at 1440 and 390: Typography (text style, Google Fonts and Mac fonts, font size), Spacing, Radius and borders, Elevation and Motion, with their previews, tiles and change rows')
