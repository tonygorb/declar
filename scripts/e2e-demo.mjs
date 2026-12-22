// The browser demo (D085) end to end: the demo build (npm run build first) served by vite preview, at the five window
// sizes the design's demo answers name. At each: it opens on Declar Starter's Overview with the bar and Declar's opening line,
// no change and no Check run; Make cards rounder drafts r.object {radius.14} -> {radius.20}, and Apply and Revert work;
// Check finds type.code and its fix drafts a change; free typing gets the one fixed line; "Check the system" typed runs
// Check; Run on your Mac and every Mac action open the one dialog; Start over forgets it all. No /api request leaves the
// browser. Needs Google Chrome.  node scripts/e2e-demo.mjs
import { freePort } from './e2e-port.mjs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { yours } from '../shared/platform.ts'

const root = new URL('..', import.meta.url).pathname
const port = await freePort()
const server = spawn(process.execPath, [root + 'node_modules/vite/bin/vite.js', 'preview', '--outDir', 'dist', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' })
const url = 'http://localhost:' + port + '/'
// Up to 30s, as a busy machine runs several gates at once; a server that never answers is said once, not as 5 refused pages
let up = false
for (let i = 0; i < 150 && !up; i++) { try { await fetch(url); up = true } catch { await new Promise(done => setTimeout(done, 200)) } }
if (!up) { server.kill(); console.error('The demo server never answered on ' + url + '. Run npm run build first: it serves dist/.'); process.exit(1) }

const sizes = (process.argv[2] ? [process.argv[2].split('x').map(Number)] : [[1440, 900], [1024, 768], [768, 1024], [390, 844], [360, 740]])
const failures = []
const expect = (ok, what) => { if (!ok) failures.push(what) }
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const [width, height] of sizes) {
    const at = width + 'x' + height + ': '
    const page = await browser.newPage({ viewport: { width, height } })
    const out = [], errors = []
    page.on('request', r => { if (new URL(r.url()).pathname.startsWith('/api/')) out.push(r.url()) })
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => { errors.push('alert: ' + d.message()); void d.dismiss() })
    const compact = width < 600
    // On a phone the conversation and the page are two tabs
    // On a phone the conversation and the page are two tabs; under 1120 the conversation folds into the rail
    const folded = !compact && width < 1120
    let step = ''
    const tab = async name => {
      if (compact) await page.getByRole('tab', { name }).click()
      else if (folded && name === 'Conversation' && !await page.locator('.conv-open').count()) await page.locator('.d-rail button[aria-label="Conversation"]').click()
      else if (folded && name === 'Page' && await page.locator('.conv-open').count()) await page.locator('.d-rail button[aria-label="Conversation"]').click()
    }
    const mac = async () => { await page.getByRole('dialog', { name: 'This runs on ' + yours }).waitFor({ timeout: 3000 }); await page.getByRole('button', { name: 'Done' }).click(); await page.getByRole('dialog', { name: 'This runs on ' + yours }).waitFor({ state: 'detached', timeout: 3000 }) }
    try {
      await page.goto(url); await page.waitForURL(/#\/p\/example\/overview/, { timeout: 8000 })
      const bar = page.getByRole('region', { name: 'Demo' })
      expect(await bar.isVisible(), at + 'the bar shows')
      expect((await bar.boundingBox()).height === 36, at + 'the bar is 36px')
      expect(await bar.getByText('Your changes stay in this browser.').isVisible() === !compact, at + 'the sentence shows above 600 only')
      expect(await bar.getByRole('button', { name: compact ? 'Run on ' + yours : 'Run it on ' + yours }).isVisible(), at + 'the pill reads as drawn')
      const right = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
      // Every diff (D105): below 600, one 32px number column (the new line's, or the old one for a deleted line), a 16px mark,
      // then the code, as GitHub's mobile diff (sc-phone-change-diff); two 44px columns and a 20px mark above it (sc-change)
      const diff = await page.evaluate(() => {
        const box = document.createElement('div'); box.className = 'dblk'
        box.innerHTML = '<div class="dl add"><span class="no"></span><span class="no">7</span><span class="mk">+</span><code>a { b: c }</code></div><div class="dl del"><span class="no">6</span><span class="no"></span><span class="mk">-</span><code>a { b: d }</code></div>'
        document.querySelector('.d').appendChild(box)
        const cols = [...box.children].map(row => [...row.children].filter(c => getComputedStyle(c).display !== 'none').map(c => Math.round(c.getBoundingClientRect().width) + ':' + c.textContent))
        box.remove(); return JSON.stringify(cols)
      })
      expect(compact ? /^\[\["32:7","16:\+","\d+:a \{ b: c \}"\],\["32:6","16:-",/.test(diff) : /^\[\["44:","44:7","20:\+",/.test(diff), at + 'a diff has its line numbers as drawn (' + diff + ')')
      expect(right, at + 'nothing runs past the window')
      // Every menu sits at the control that opened it (13 Dec 21:07; sc-project-menu-page): 6px under it (or above it,
      // when it opens upward), aligned to one of its edges, inside the window
      step = 'menus at their trigger'
      await tab('Page')
      const menuAt = async (trigger, what) => {
        if (!await trigger.isVisible().catch(() => false)) return
        await trigger.click(); await page.waitForTimeout(400)
        const menu = page.getByRole('menu').first()
        const [m, t] = [await menu.boundingBox(), await trigger.boundingBox()]
        if (!m || !t) { expect(false, at + what + ' opens a menu'); return }
        // D120 (approved 20 Dec): under 600 a page menu is a bottom sheet, the window's width, at its foot
        const sheet = width < 600
        const gap = Math.min(Math.abs(m.y - (t.y + t.height)), Math.abs(t.y - (m.y + m.height)))
        const edge = Math.min(Math.abs(m.x - t.x), Math.abs(m.x + m.width - (t.x + t.width)))
        if (sheet) expect(Math.abs(m.x) <= 1 && Math.abs(m.width - width) <= 1 && m.y + m.height >= height - 1, at + what + ' menu is a bottom sheet (' + JSON.stringify(m) + ')')
        else expect(Math.abs(gap - 6) <= 1, at + what + ' menu is 6px from it (' + Math.round(gap) + ')')
        if (!sheet) expect(edge <= 1 || m.x <= 9 || m.x + m.width >= width - 9, at + what + ' menu lines up with it (' + Math.round(edge) + ')')
        expect(m.x >= 0 && m.y >= 0 && m.x + m.width <= width && m.y + m.height <= height, at + what + ' menu stays in the window')
        // Only the control that opened it shows open (13 Dec 21:21: the header's "..." also pressed the name pill)
        const open = await page.evaluate(() => [...document.querySelectorAll('[aria-expanded="true"], .is-open, .d-ib.on, .is-ctx')].filter(e => e.offsetParent && !e.closest('[role="menu"]')).length)
        expect(open === 1, at + what + ': one control shows open (' + open + ')')
        await page.keyboard.press('Escape'); await page.waitForTimeout(250)
      }
      await menuAt(page.getByRole('button', { name: 'Project menu' }), 'the header "..."')
      await menuAt(page.locator('.d-pbar .d-sub'), 'the area')
      await tab('Conversation')
      await menuAt(page.locator('.pjn'), 'the name pill')
      await tab('Page')
      // Start: Declar's line and the two prompts, no change, no Check run
      await tab('Conversation')
      expect(await page.getByText('This is Declar Starter, an example system.').isVisible(), at + 'opening line')
      step = 'rounder'
      await page.getByRole('button', { name: 'Make cards rounder' }).first().click()
      await page.getByText(/^Drafted it as one change: r\.object points to radius\.20 \(20px\)/).waitFor({ timeout: 8000 })
      await tab('Conversation')
      await page.getByRole('button', { name: 'Review' }).first().click().catch(() => undefined)
      await tab('Page')
      // Apply and Revert at every size: on a phone they sit in the bar pinned to the bottom (sc-phone-change)
      {
        if (compact) {
          const box = await page.getByRole('group', { name: 'Change actions' }).boundingBox()
          const [reject, apply] = await Promise.all(['Reject', 'Apply change'].map(name => page.getByRole('group', { name: 'Change actions' }).getByRole('button', { name }).boundingBox()))
          expect(!!box && Math.abs(box.y + box.height - height) < 1, at + 'the bar sits at the bottom')
          expect(!!reject && !!apply && reject.height === 44 && apply.width > reject.width * 1.8, at + 'Reject a third, Apply change two thirds, 44px')
          // Nothing sits under the bar: no floating bar, pill or toast overlaps it (usability review-2ac90be, 2)
          const under = await page.evaluate(() => { const bar = document.querySelector('.d-cbar').getBoundingClientRect()
            return [...document.querySelectorAll('.fb > *, .tw, .d-toast')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > bar.top && r.top < bar.bottom && r.right > bar.left && r.left < bar.right }).map(el => el.className) })
          expect(!under.length, at + 'nothing under the change bar: ' + under.join(', '))
        } else expect(!(await page.getByRole('group', { name: 'Change actions' }).count()), at + 'no bar from 600 up')
        step = 'apply'
        await page.getByRole('button', { name: /^Apply/ }).first().click()
        await page.getByRole('button', { name: 'Revert' }).first().waitFor({ timeout: 5000 })
        const radius = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--r-object').trim() || [...document.querySelectorAll('style')].map(s => s.textContent).join('').match(/--r-object:\s*([^;]+)/)?.[1])
        expect(radius === '20px', at + 'applied: the app\'s own --r-object is 20px, got ' + radius)
        if (compact) expect(await page.getByRole('group', { name: 'Change actions' }).getByRole('button').count() === 1, at + 'applied: one Revert in the bar')
        step = 'revert'
        await page.getByRole('button', { name: 'Revert' }).first().click()
        await tab('Conversation')
        await page.getByText('Drafted the opposite change', { exact: false }).first().waitFor({ timeout: 5000 }).catch(() => failures.push(at + 'revert drafts the opposite change'))
      }
      // Free typing: the one fixed line and the two prompts
      await tab('Conversation')
      step = 'free typing'
      await page.getByRole('textbox', { name: 'Message Declar' }).fill('Make the buttons blue')
      await page.getByRole('textbox', { name: 'Message Declar' }).press('Enter')
      await page.getByText('In the demo I can run these two. Run Declar on ' + yours + ' for the rest.').waitFor({ timeout: 8000 })
      // "Check the system", typed, runs Check; its finding's fix drafts one change
      step = 'typed check'
      await tab('Conversation')
      await page.getByRole('textbox', { name: 'Message Declar' }).fill('check the system')
      await page.getByRole('textbox', { name: 'Message Declar' }).press('Enter')
      await page.getByText('If ink.4 is only for disabled or decorative text, that’s allowed. Is it?', { exact: false }).first().waitFor({ timeout: 8000 })
      // The contrast finding asks first (build questions, "Demo Check, contrast fix"); both answers draft a change
      step = 'make it readable'
      await page.getByRole('button', { name: 'Make it readable' }).first().click(); await page.waitForTimeout(300)
      await tab('Page')
      await page.getByRole('heading', { name: 'Readable ink.4' }).first().waitFor({ timeout: 5000 })
      await tab('Conversation')
      await page.getByText('ink.4 will then match ink.3.', { exact: false }).first().waitFor({ timeout: 5000 })
      await tab('Page')
      await page.getByRole('button', { name: 'Reject', exact: true }).first().click(); await page.waitForTimeout(400)
      step = 'disabled only'
      await tab('Conversation')
      await page.getByRole('textbox', { name: 'Message Declar' }).fill('check the system')
      await page.getByRole('textbox', { name: 'Message Declar' }).press('Enter')
      await page.getByRole('button', { name: 'Disabled only' }).last().waitFor({ timeout: 8000 })
      await page.getByRole('button', { name: 'Disabled only' }).last().click(); await page.waitForTimeout(300)
      await tab('Page')
      await page.getByRole('heading', { name: 'ink.4 for disabled text only' }).first().waitFor({ timeout: 5000 })
      await page.getByRole('button', { name: 'Apply change' }).first().click(); await page.waitForTimeout(400)
      step = 'duplicate fix'
      await page.evaluate(() => { location.hash = location.hash.replace(/\/changes\/.*$/, '/overview/check') }); await page.waitForTimeout(400)
      await tab('Page')
      await page.getByText('type.label-strong holds the same value as type.code').first().waitFor({ timeout: 8000 })
      await page.getByRole('button', { name: 'Point type.label-strong at type.code' }).first().click()
      await page.getByRole('heading', { name: 'Point type.label-strong at type.code' }).first().waitFor({ timeout: 5000 })
      // A change waiting shows outside the project only as the sidebar row's count; Home has no pending pill or line
      // (build questions 17 Dec 12:15, 11:53: it can't scale to many pending changes)
      step = 'pending sign'
      await page.evaluate(() => { location.hash = '#/' }); await page.waitForTimeout(500)
      await page.locator('.home h1').waitFor({ timeout: 5000 })
      expect((await page.locator('.hpend, [data-pend]').count()) === 0, at + 'Home shows no pending pill')
      if (!compact) expect(await page.locator('.d-side .pj .badge').first().textContent() === '2', at + 'the sidebar row counts 2 pending')
      await page.goBack(); await page.waitForTimeout(400)
      // The Mac: the bar's pill and Publish open the one dialog
      step = 'mac'
      await bar.getByRole('button', { name: compact ? 'Run on ' + yours : 'Run it on ' + yours }).click()
      // The dialog's scrim covers the app below the bar and the dialog centers in it, as sc-demo-mac draws it (scrim from 36)
      await page.waitForTimeout(600)
      const macBox = await page.evaluate(() => { const d = document.querySelector('.mac')?.closest('.d-dialog'), sc = d?.closest('.scrim'), bar = document.querySelector('.demo')
        if (!d || !sc || !bar) return undefined; const r = d.getBoundingClientRect(), s = sc.getBoundingClientRect(), b = bar.getBoundingClientRect()
        return { scrim: s.top, bar: b.bottom, mid: r.top + r.height / 2, want: s.top + s.height / 2 } })
      // (on a phone it is a bottom sheet over the whole window, phone.css)
      if (!compact) expect(!!macBox && Math.abs(macBox.scrim - macBox.bar) < 0.5 && Math.abs(macBox.mid - macBox.want) < 1.5, at + 'the Mac dialog opens below the bar: ' + JSON.stringify(macBox))
      // The command's Copy says Copied in a bubble drawn whole above the button, never clipped by the block (D105, recheck-bda7f76)
      await page.locator('.mac .snip .cp').click(); await page.waitForTimeout(150)
      expect(await page.locator('.d-tip.cpt').evaluate(tip => { tip.style.pointerEvents = 'auto'; const r = tip.getBoundingClientRect()
        return r.height >= 20 && [[r.left + 6, r.top + 6], [r.right - 6, r.top + 6], [r.left + 6, r.bottom - 6], [r.right - 6, r.bottom - 6]].every(([x, y]) => tip.contains(document.elementFromPoint(x, y))) }).catch(() => false), at + 'Copied shows whole above Copy')
      await mac()
      if (!compact) { await page.getByRole('button', { name: 'Publish', exact: true }).first().click(); await mac() }
      // Start over forgets it all
      step = 'start over'
      await (compact ? bar.getByRole('button', { name: 'Start over' }) : bar.getByRole('button', { name: 'Start over' })).click()
      await page.waitForLoadState('load'); await page.waitForTimeout(800)
      await tab('Conversation')
      expect(await page.getByText('This is Declar Starter, an example system.').isVisible(), at + 'Start over: the opening line again')
      expect(await page.evaluate(() => !localStorage.getItem('declar-demo-v1') || JSON.parse(localStorage.getItem('declar-demo-v1')).workspace.proposals.length === 0), at + 'Start over: no change')
    } catch (error) { failures.push(at + step + ': ' + error.message.split('\n')[0]) }
    expect(!out.length, at + 'no request left the browser: ' + out.slice(0, 3).join(', '))
    expect(!errors.length, at + 'no error: ' + errors.slice(0, 3).join(' | '))
    await page.screenshot({ path: join(tmpdir(), 'declar-e2e-demo-' + width + '.png') }).catch(() => undefined)
    await page.close()
  }
} finally { await browser.close(); server.kill() }
if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
console.log('The demo runs: ' + sizes.length + ' window sizes')
