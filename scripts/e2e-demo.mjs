// The browser demo (D085, D150) end to end: the demo build (npm run build first) served by vite preview, from a wide desktop to a
// small phone. The demo is Home, Projects, the example system and the Library, with two written examples to play. At each size it opens on the example's screens (Preview) with the bar and Declar's
// opening line; every page opens on its own, with no dialog; light and dark works; and every try to change something (Check,
// Publish, a message, Add, Save on a token, Remove, rename, Duplicate) opens the one dialog and
// changes nothing. No /api request leaves the browser. Needs Google Chrome.  node scripts/e2e-demo.mjs [1440x900]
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

const sizes = (process.argv[2] ? [process.argv[2].split('x').map(Number)] : [[1920, 1080], [1440, 900], [1024, 768], [768, 1024], [673, 841], [390, 844], [360, 740]])
const failures = []
const expect = (ok, what) => { if (!ok) failures.push(what) }
const title = 'This runs on ' + yours
const pages = ['overview', 'color', 'color/tokens', 'color/contrast', 'typography', 'spacing', 'radius', 'elevation', 'motion', 'layout', 'z-index', 'opacity', 'components', 'guidelines', 'preview', 'changes/all']
// Every other address of the app leads back to the example's screens: the demo has no Trash, Settings or first run
const left = ['#/projects/trash', '#/guides', '#/settings/profile', '#/settings/agents', '#/welcome', '#/first/1']
const browser = await chromium.launch({ channel: 'chrome' })
const run = async ([width, height]) => {
    const at = width + 'x' + height + ': '
    const page = await browser.newPage({ viewport: { width, height } })
    const out = [], errors = []
    page.on('request', r => { if (new URL(r.url()).pathname.startsWith('/api/')) out.push(r.url()) })
    page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => { errors.push('alert: ' + d.message()); void d.dismiss() })
    const compact = width < 600
    // On a phone the conversation and the page are two tabs; under 1120 the conversation folds into the rail
    const folded = !compact && width < 1120
    let step = 'open'
    const tab = async name => {
      if (compact) await page.getByRole('tab', { name, exact: true }).click()
      else if (folded && (name === 'Conversation') !== !!await page.locator('.conv-open').count()) await page.locator('.d-rail button[aria-label="Conversation"]').click()
    }
    const dialog = page.getByRole('dialog', { name: title })
    // Every try to change something: the one dialog, and Done takes it away
    const mac = async what => {
      await dialog.waitFor({ timeout: 10000 }).catch(() => { throw new Error(what + ' opens "' + title + '"') })
      // A token's panel is a dialog of its own, beside the page
      expect(await page.getByRole('dialog').and(page.locator(':not(.dock, .dock *)')).count() === 1, at + what + ': one dialog')
      expect(!await page.locator('.d-toast').count(), at + what + ': no message beside the dialog')
      await dialog.getByRole('button', { name: 'Done' }).click(); await dialog.waitFor({ state: 'detached', timeout: 10000 })
    }
    const goTo = async hash => { await page.evaluate(h => { location.hash = h }, hash); await page.waitForTimeout(350) }
    try {
      // A visitor of the first demo, whose changes were kept in their browser
      await page.addInitScript(() => { if (!sessionStorage.getItem('e2e')) { sessionStorage.setItem('e2e', '1'); localStorage.setItem('declar-demo-v1', '{"workspace":{}}') } })
      await page.goto(url); await page.waitForURL(/#\/p\/example\/preview/, { timeout: 8000 })
      // A phone has no bar: Get Declar sits in the top row, and light and dark in the sidebar (D150)
      const bar = page.getByRole('region', { name: 'Demo' })
      await (compact ? page.getByRole('button', { name: 'Get Declar' }) : bar).waitFor({ timeout: 5000 })
      expect(!!await bar.count() === !compact, at + 'the bar shows from 600 up')
      expect(await page.evaluate(() => !localStorage.getItem('declar-demo-v1')), at + 'what the first demo kept is gone')
      if (!compact) expect((await bar.boundingBox()).height === 44, at + 'the bar is 44px')
      // The bar's buttons sit in its middle (D150)
      const middle = await page.evaluate(() => { const mid = e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }
        const bar = document.querySelector('.demo, .phone .top'); return [...bar.querySelectorAll('button')].map(b => mid(bar)[1] - mid(b)[1]) })
      expect(middle.every(n => Math.abs(n) <= 0.5), at + 'the bar’s buttons are centered: ' + middle.join(', '))
      if (!compact) expect(await bar.getByRole('button').count() === 2 && await bar.getByText('Reload to start over.', { exact: false }).isVisible() && await bar.getByRole('button', { name: 'Run it on ' + yours }).isVisible(), at + 'the bar has light and dark, and its one button')
      // The person is a picture: nothing to press, so nothing that would lead to an account or Settings (D150)
      if (!compact) expect(await page.locator('.d-rail .d-av').evaluate(e => e.tagName === 'SPAN' && e.tabIndex < 0 && e.textContent === 'L').catch(() => false), at + 'the avatar is a picture in the rail')
      expect(!await page.locator('button.d-av, button.acct').count(), at + 'no account to open')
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
      await tab('Page'); await goTo('#/p/example/overview')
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
      await tab('Page'); await goTo('#/p/example/preview')
      step = 'opening line'
      await tab('Conversation')
      expect(await page.getByText('Try one, and see it before you keep it.', { exact: false }).isVisible(), at + 'opening line')
      // The examples are in the conversation only, on every size, with the message box under them as in the app
      const tries = page.locator('.d-next button')
      expect(await page.getByRole('textbox', { name: 'Message Declar' }).isVisible(), at + 'the message box is under the conversation')
      expect(JSON.stringify(await tries.allTextContents()) === '["Make the buttons blue","Try a serif font"]', at + 'the two examples')
      await tab('Page')
      expect(await page.getByRole('button', { name: 'Make the buttons blue' }).filter({ visible: true }).count() === (compact || folded ? 0 : 1), at + 'the page itself offers no example')
      // Each example, start to end: the change opens by itself with the screen Now and After, Apply shows the whole screen
      // changed, and Declar's own look stays as it is
      const own = () => page.locator(compact ? '.phone .top .get' : '.demo .d-btn.primary').evaluate(e => getComputedStyle(e).backgroundColor + getComputedStyle(e).fontFamily)
      const look = where => page.locator(where + ' [data-x~=full]').evaluate(e => { const c = getComputedStyle(e); return [c.backgroundColor, c.fontFamily.split(',')[0]] })
      const before = await look('[data-st]'), chrome = await own()
      for (const [name, says, want] of [['Make the buttons blue', 'Buttons, switches and the chart are blue now.', ['rgb(37, 99, 235)', before[1]]], ['Try a serif font', 'Every text is in a serif font now, on every card.', ['rgb(37, 99, 235)', 'Georgia']]]) {
        step = name
        const was = await look('[data-st]')
        await tab('Conversation'); await tries.filter({ hasText: name }).click(); await page.waitForURL(/changes\/all\/.+/, { timeout: 15000 })
        await page.locator('.d-cmp [data-st]').first().waitFor({ timeout: 10000 })
        if (compact) {
          expect(JSON.stringify(await look('.d-cmp')) === JSON.stringify(want), at + name + ': a phone opens on After')
          await page.getByRole('tab', { name: 'Now' }).click(); await page.waitForTimeout(400) // the button's color fades
          expect(JSON.stringify(await look('.d-cmp')) === JSON.stringify(was), at + name + ': Now is the screen as it was')
        } else expect(JSON.stringify([await look('.d-cmp > :nth-child(1)'), await look('.d-cmp > :nth-child(2)')]) === JSON.stringify([was, want]), at + name + ': Now and After side by side')
        expect(await page.evaluate(() => { const b = [...document.querySelectorAll('.d-cmp [data-x~=full]')].at(-1).getBoundingClientRect(); return b.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth }) || height < 800, at + name + ': the change shows without scrolling')
        await page.getByRole('button', { name: 'Apply change' }).click(); await page.waitForURL(/example\/preview$/, { timeout: 10000 })
        await page.locator('.d-ph', { hasText: says }).waitFor({ timeout: 10000 })
        expect(JSON.stringify(await look('[data-st]')) === JSON.stringify(want), at + name + ': the whole screen has it')
        expect(await own() === chrome, at + name + ': Declar keeps its own look')
      }
      await tab('Conversation')
      expect(/^Run it on your (Mac|computer)$/.test((await tries.allTextContents()).join()), at + 'then the way to use it on your own app')
      expect(await page.getByText('Done. Every text is in a serif font now', { exact: false }).isVisible(), at + 'Declar says it is done')
      expect(!await dialog.count(), at + 'the examples never open the dialog')
      await tries.click(); await mac('Run it, after both examples')
      step = 'a refresh starts over'
      await page.reload(); await page.waitForURL(/#\/p\/example\/preview$/, { timeout: 10000 }); await page.locator('[data-st]').first().waitFor()
      expect(JSON.stringify(await look('[data-st]')) === JSON.stringify(before), at + 'a refresh starts over')
      await tab('Conversation'); expect(!await page.locator('.d-you').count(), at + 'and the conversation with it')

      // Looking: every page opens, with no dialog of its own and nothing past the window
      await tab('Page')
      for (const place of [...pages.map(p => '#/p/example/' + p), '#/library']) {
        step = 'look at ' + place
        await goTo(place)
        expect(!await page.getByRole('dialog', { name: title }).count(), at + place + ' opens without the dialog')
        expect(await page.locator('h1, h2').first().isVisible().catch(() => false), at + place + ' shows its page')
        expect(!await page.getByText(title + '.', { exact: true }).count(), at + place + ' shows no error line')
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), at + place + ' stays inside the window')
      }
      for (const place of left) {
        step = 'leave out ' + place
        await goTo('#/p/example/color'); await goTo(place)
        expect(await page.evaluate(() => location.hash) === '#/p/example/preview' && !await dialog.count(), at + place + ' leads to the example')
      }
      step = 'the sidebar'
      await goTo('#/library')
      if (compact) await page.getByRole('button', { name: 'Sidebar' }).click()
      const side = await page.locator('.d-side a').evaluateAll(links => links.map(a => a.textContent || a.getAttribute('aria-label')))
      expect(JSON.stringify(side) === '["Declar, Home","Search","Home","Projects","Library","Declar Starter"]', at + 'the sidebar has the app’s own rows: ' + side.join(', '))
      const person = page.locator('.d-side .acct'), here = page.url()
      expect(await person.evaluate(e => e.tagName === 'DIV' && getComputedStyle(e).cursor === 'default' && !e.querySelector('button, a, [tabindex]')) && await person.innerText().then(t => t.replace(/\s+/g, ' ').trim()) === 'L Lena Park', at + 'the person at the sidebar’s foot is a picture and a name')
      await person.click(); await page.waitForTimeout(200)
      expect(page.url() === here && !await page.locator('[role="dialog"], [role="menu"], .acct-pop').count(), at + 'pressing the person opens nothing')
      await page.locator('.d-side .pj').click(); await page.waitForURL(/#\/p\/example\/preview$/, { timeout: 8000 })
      // Home, as in the app: every way in answers, and a message stays typed
      const home = async () => { if (compact) await page.getByRole('button', { name: 'Sidebar' }).click(); await page.locator(compact ? '.d-side .nv' : '.d-rail a').and(page.getByRole('link', { name: 'Home', exact: true })).click(); await page.locator('.home h1', { hasText: 'Start a design system' }).waitFor({ timeout: 8000 }) }
      step = 'Home'
      await home()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), at + 'Home stays inside the window')
      for (const way of ['Start blank', 'Import from code', 'Start from GitHub', 'Import from Figma', 'Start from references']) { step = 'Home, ' + way; await page.getByRole('button', { name: way, exact: true }).click(); await mac(way) }
      step = 'Home, Start from the Library'
      await page.getByRole('button', { name: step.slice(6), exact: true }).click(); await page.locator('h1', { hasText: 'Library' }).waitFor({ timeout: 8000 }); expect(!await dialog.count(), at + 'the Library opens without the dialog')
      step = 'Home, a message'
      await goTo('#/')
      const look2 = page.getByRole('textbox', { name: 'Describe your app’s look' })
      await look2.fill('A calm look for a bank'); await look2.press('Enter'); await mac('a message on Home')
      expect(await look2.inputValue() === 'A calm look for a bank', at + 'Home keeps the message as typed')
      expect(JSON.stringify(await page.locator('.home').evaluate(h => [...h.children].map(e => e.className || e.tagName))) === '["H1","d-tray","hstarts"]', at + 'Home has the app’s own parts and nothing more: ' + await page.locator('.home').evaluate(h => [...h.children].map(e => e.className || e.tagName).join()))
      await page.reload(); await page.locator('.home').waitFor({ timeout: 10000 })
      // Projects, as in the app: the one project opens, and New project, Rename and Remove open the dialog
      step = 'Projects'
      if (compact) await page.getByRole('button', { name: 'Sidebar' }).click()
      await page.locator('.d-side .nv', { hasText: 'Projects' }).click(); await page.locator('h1', { hasText: 'Projects' }).waitFor({ timeout: 8000 })
      expect(await page.locator('.gcard').count() === 2 && !await dialog.count(), at + 'Projects shows New project and the example')
      if (!compact) { await page.locator('.d-top').getByRole('button', { name: 'New project' }).click(); await mac('New project') }
      await page.locator('.gcard.new').click(); await mac('the New project card')
      for (const item of ['Rename', 'Remove']) { step = 'Projects, ' + item; await page.getByRole('button', { name: 'More for Declar Starter' }).click(); await page.locator('.d-menu .it', { hasText: item }).first().click(); await mac(item) }
      await page.getByRole('link', { name: 'Open Declar Starter' }).click(); await page.waitForURL(/#\/p\/example\/preview$/, { timeout: 8000 })
      if (!compact) { await page.locator('.d-rail').getByRole('link', { name: 'Projects' }).click(); await page.waitForURL(/#\/projects$/, { timeout: 8000 }) }
      step = 'search'
      await goTo('#/p/example/overview')
      await page.locator('h1', { hasText: 'Declar Starter' }).waitFor({ timeout: 10000 })
      for (const [typed, address] of [['space.4', '#/p/example/spacing/space.4'], ['amber.400', '#/p/example/color/tokens/amber.400']]) {
        await page.keyboard.press('ControlOrMeta+k')
        const search = page.getByRole('dialog', { name: 'Search' })
        await search.getByRole('textbox').fill(typed); await search.locator('.r', { hasText: typed }).first().click({ timeout: 10000 }); await page.waitForTimeout(400)
        expect(await page.evaluate(() => location.hash) === address && !await dialog.count(), at + 'search opens ' + typed + ' on its page: ' + page.url())
      }
      // The Library: every system the app ships, each opening on its own pages, read-only
      for (const [name, id] of [['Primer', 'primer'], ['Tailwind CSS', 'tailwind']]) {
        step = 'the Library, ' + name
        await goTo('#/library'); await page.getByRole('link', { name: 'Open ' + name }).click()
        await page.locator('h1', { hasText: name }).waitFor({ timeout: 8000 })
        for (const area of ['color', 'color/tokens', 'spacing', 'typography', 'overview']) {
          await goTo('#/p/library-' + id + '/' + area)
          expect(await page.locator('h1, h2').first().isVisible().catch(() => false) && !await dialog.count(), at + name + ', ' + area + ' opens without the dialog')
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), at + name + ', ' + area + ' stays inside the window')
        }
        await tab('Conversation'); if (!compact) expect(await page.getByText(name + ', read-only.', { exact: false }).isVisible(), at + name + ' has its opening line'); await tab('Page')
        await page.getByRole('button', { name: 'Duplicate' }).first().click(); await mac('Duplicate ' + name)
      }
      step = 'light and dark'
      if (compact) await page.getByRole('button', { name: 'Sidebar' }).click()
      const mode = page.getByRole('button', { name: 'Light or dark' })
      await mode.click(); await page.waitForTimeout(200)
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('declar-profile')).theme === 'dark' && document.documentElement.dataset.theme === 'dark') && !await dialog.count(), at + 'Dark works and is kept')
      await mode.click()
      if (compact) await page.keyboard.press('Escape')

      // Changing: the dialog, from every place one starts
      step = 'the bar'
      await goTo('#/p/example/overview')
      await (compact ? page.getByRole('button', { name: 'Get Declar' }) : bar.getByRole('button', { name: /^Run/ })).click(); await page.waitForTimeout(500)
      const macBox = await page.evaluate(() => { const d = document.querySelector('.mac')?.closest('.d-dialog'), sc = d?.closest('.scrim'), bar = document.querySelector('.demo')
        if (!d || !sc || !bar) return undefined; const r = d.getBoundingClientRect(), s = sc.getBoundingClientRect(), b = bar.getBoundingClientRect()
        return { scrim: s.top, bar: b.bottom, mid: r.top + r.height / 2, want: s.top + s.height / 2 } })
      // (on a phone it is a bottom sheet over the whole window, phone.css)
      if (!compact) expect(!!macBox && Math.abs(macBox.scrim - macBox.bar) < 0.5 && Math.abs(macBox.mid - macBox.want) < 1.5, at + 'the dialog opens below the bar: ' + JSON.stringify(macBox))
      expect(await dialog.getByText('The demo plays two examples.', { exact: false }).isVisible(), at + 'the dialog says what the demo is for')
      // The command's Copy says Copied in a bubble drawn whole above the button, never clipped by the block (D105, recheck-bda7f76)
      await page.locator('.mac .snip .cp').click(); await page.waitForTimeout(150)
      expect(await page.locator('.d-tip.cpt').evaluate(tip => { tip.style.pointerEvents = 'auto'; const r = tip.getBoundingClientRect()
        return r.height >= 20 && [[r.left + 6, r.top + 6], [r.right - 6, r.top + 6], [r.left + 6, r.bottom - 6], [r.right - 6, r.bottom - 6]].every(([x, y]) => tip.contains(document.elementFromPoint(x, y))) }).catch(() => false), at + 'Copied shows whole above Copy')
      await mac('the bar')
      step = 'a message'
      await tab('Conversation')
      const box = page.getByRole('textbox', { name: 'Message Declar' })
      await box.fill('Make the buttons green'); await box.press('Enter'); await mac('a message')
      expect((await box.inputValue().catch(() => box.textContent())) === 'Make the buttons green', at + 'the message stays as typed')
      expect(!await page.locator('.d-you').count(), at + 'the message isn’t in the conversation')
      await tab('Page')
      const press = async (where, name, what = name) => {
        step = what; await goTo(where)
        const button = page.locator('main, .page, .ppane').getByRole('button', { name, exact: true }).first()
        if (compact && !await button.isVisible().catch(() => false)) return
        await button.click({ timeout: 10000 }); await mac(what)
      }
      await press('#/p/example/overview', 'Publish')
      await press('#/p/example/overview', 'Check')
      await press('#/p/example/spacing', 'Add token')
      await press('#/p/example/components', 'Add component')
      await press('#/p/example/guidelines', 'Add guideline')
      step = 'project menu'
      for (const item of ['Rename', 'Project settings']) {
        await goTo('#/p/example/overview')
        const menu = page.getByRole('button', { name: 'Project menu' })
        if (!await menu.isVisible().catch(() => false)) continue
        await menu.click(); await page.getByRole('menuitem', { name: item }).or(page.locator('.d-menu .it', { hasText: item })).first().click(); await mac(item)
      }
      if (!compact) {
        // A token's panel opens, as its values are worth a look; Save and Remove open the dialog and change nothing
        step = 'a token'
        await goTo('#/p/example/spacing')
        const menu = async item => { await page.getByRole('button', { name: 'More for space.4', exact: true }).click(); await page.locator('.d-menu .it', { hasText: item }).first().click() }
        await menu('Edit')
        const panel = page.locator('.dock'); await panel.waitFor({ timeout: 10000 })
        await panel.locator('textarea, input').last().fill('17px')
        await panel.getByRole('button', { name: /^Save/ }).click(); await mac('Save on a token')
        expect(!await panel.locator('.d-err').count(), at + 'the panel shows no error')
        await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'Discard' }).click(); await panel.waitFor({ state: 'detached', timeout: 10000 })
        expect(!await page.getByText('17px').count(), at + 'the token keeps its value')
        await menu('Remove token'); await mac('Remove token')
      }
      // A reload shows the same example
      step = 'reload'
      await goTo('#/p/example/changes/all'); await page.reload(); await page.waitForTimeout(800)
      expect(!await page.locator('.d-side .pj .badge').count(), at + 'no change waits')
      expect(JSON.stringify(await page.evaluate(() => Object.keys(localStorage).filter(k => !k.startsWith('declar-seen:')).sort())) === '["declar-profile"]', at + 'this browser keeps the theme only: ' + await page.evaluate(() => Object.keys(localStorage).join(', ')))
    } catch (error) { failures.push(at + step + ': ' + error.message.split('\n')[0]) }
    expect(!out.length, at + 'no request left the browser: ' + out.slice(0, 3).join(', '))
    expect(!errors.length, at + 'no error: ' + errors.slice(0, 3).join(' | '))
    await page.screenshot({ path: join(tmpdir(), 'declar-e2e-demo-' + width + '.png') }).catch(() => undefined)
    await page.close()
}
try { await Promise.all(sizes.map(run)) } finally { await browser.close(); server.kill() }
if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
console.log('The demo plays its two examples: ' + sizes.length + ' window sizes')
