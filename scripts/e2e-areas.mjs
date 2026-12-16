// 4.12 Areas (build questions 16 Dec 17:25–20:50): Add token in Typography (sc-typography-add-types, -style, -family,
// -family-filled, -family-mac, -family-mac-filled, -size; sc-change-new-style, -family, -family-mac, -size), at 1440 and 390.
// The font picker reads a stand-in catalog (DECLAR_FONT_CATALOG): no network, not this Mac's fonts. Runs the built app
// (npm run build:local first). Needs Google Chrome.  node scripts/e2e-areas.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-areas-')))
const home = join(temp, 'home')
mkdirSync(home, { recursive: true })
const catalog = join(temp, 'fonts.json')
writeFileSync(catalog, JSON.stringify({ google: ['Geist', 'Inter', 'Instrument Sans', ...Array.from({ length: 30 }, (_, i) => 'Sample Sans ' + (i + 1))], fontshare: ['General Sans', 'Satoshi'], mac: ['Avenir Next', 'Söhne', 'Söhne Mono'] }))
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const repo = name => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': { type: 'color', value: hex('#F8F7F4'), modes: { Dark: hex('#1B1E1C') }, description: '' },
    'font.ui': { type: 'fontFamily', value: 'Geist', description: '' }, 'font.code': { type: 'fontFamily', value: 'Geist Mono', description: '' } } }))
  return path
}
let step = '', shot
const failures = [], expect = (ok, what) => { if (!ok) failures.push(what) }
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const servers = []
let port = 5100 + Math.floor(Math.random() * 180)
async function serve() {
  const p = port++, data = join(temp, 'data-' + p)
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
  const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, DECLAR_FONT_CATALOG: catalog, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
  const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(p)], { cwd: home, env, stdio: 'ignore' })
  servers.push(server)
  const url = 'http://127.0.0.1:' + p
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
  return url
}
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())

try {
  for (const width of [1440, 390]) {
    const url = await serve()
    const id = (await post(url, '/api/workspace/open', { path: repo('type-' + width) })).repo.id
    const page = await browser.newPage({ viewport: width === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
    page.setDefaultTimeout(15000); shot = page
    const at = what => what + ' at ' + width
    const dialog = page.locator('.d-dialog')
    const open = async () => {
      await page.goto(url + '/#/p/' + id + '/typography/tokens'); await page.waitForTimeout(1000)
      await page.locator('button', { has: page.locator('.lt', { hasText: 'Add token' }) }).first().click()
      await dialog.waitFor()
    }
    const type = async label => { await dialog.getByRole('button', { name: 'Type', exact: true }).click(); await page.locator('.d-smenu').getByRole('option', { name: label, exact: true }).click() }
    const named = async name => dialog.getByLabel('Name', { exact: true }).fill(name)
    const save = async () => { await dialog.getByRole('button', { name: 'Save as change' }).click(); await dialog.waitFor({ state: 'detached' }); await page.waitForTimeout(1000) }
    const changeSays = async (want, frame) => { await page.locator('.pf small').first().waitFor(); const text = (await page.locator('.pf small').evaluateAll(es => es.map(e => e.title || e.textContent))).join('\n'); expect(text.includes(want), at(frame + ': the change row should read ' + JSON.stringify(want))) }

    step = 'sc-typography-add-types'
    // sc-typography-add-types: six types, a text style first
    await open()
    expect(await dialog.locator('h3').innerText() === 'Add typography token', at('the dialog title'))
    expect((await dialog.getByRole('button', { name: 'Type', exact: true }).innerText()).trim() === 'Text style', at('sc-typography-add-types: the type starts as Text style'))
    await dialog.getByRole('button', { name: 'Type', exact: true }).click()
    const kinds = (await page.locator('.d-smenu').getByRole('option').allInnerTexts()).map(t => t.trim())
    expect(kinds.join('|') === 'Text style|Font family|Font weight|Font size|Line height|Letter spacing', at('sc-typography-add-types: the types are ' + JSON.stringify(kinds)))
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
    expect((await dialog.innerText()).includes('Each part takes a value or a token. A text style is the same in Light and Dark.'), at('sc-typography-add-style: the note'))
    const style = await dialog.locator('.tsamp').evaluate(e => [getComputedStyle(e).fontFamily, getComputedStyle(e).fontSize, getComputedStyle(e).lineHeight])
    expect(/Geist/.test(style[0]) && style[1] === '15px' && style[2] === '22.5px', at('sc-typography-add-style: the sample is drawn in the style, ' + style.join(' ')))
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '-style-' + width + '.png' })
    await save(); await changeSays('New · font.ui, 15px, 400, line height 1.5, letter spacing 0', 'sc-change-new-style')

    step = 'sc-typography-add-family'
    // sc-typography-add-family: the picker over the dialog, its source tabs and groups, names in their own font
    await open(); await type('Font family'); await named('font.display')
    expect(await dialog.locator('.fl2', { hasText: 'Dark' }).innerText().then(t => t.includes('Same as Light')), at('sc-typography-add-family: Dark reads Same as Light'))
    await dialog.getByRole('button', { name: 'Light' }).click(); await picker.waitFor()
    const shape = await picker.evaluate(p => {
      const list = p.querySelector('.list'), r = p.getBoundingClientRect(), d = document.querySelector('.d-dialog').getBoundingClientRect()
      return { width: Math.round(r.width), inside: !!p.closest('.d-dialog'), max: getComputedStyle(list).maxHeight, scrolls: list.scrollHeight > list.clientHeight,
        groups: [...p.querySelectorAll('[role=group]')].map(g => g.getAttribute('aria-label')), tabs: [...p.querySelectorAll('[role=tab]')].map(t => t.textContent),
        own: [...p.querySelectorAll('[role=option] .nm')].slice(0, 6).every(n => n.style.fontFamily.includes(n.textContent === 'System font' ? 'system-ui' : n.textContent)), over: r.bottom > d.bottom || r.right > d.right || r.top >= d.top }
    })
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '-picker-' + width + '.png' })
    expect(shape.width === Math.min(340, width - 16) && !shape.inside, at('sc-typography-add-family: the picker is 340px and floats over the dialog, ' + JSON.stringify(shape)))
    expect(shape.max === '264px' && shape.scrolls, at('sc-typography-add-family: the list is 264px high and scrolls, ' + shape.max))
    expect(shape.groups.join('|') === 'System|Google Fonts|Fontshare|On this Mac', at('sc-typography-add-family: groups ' + JSON.stringify(shape.groups)))
    expect(shape.tabs.join('|') === 'All|Google|Fontshare|On this Mac', at('sc-typography-add-family: tabs ' + JSON.stringify(shape.tabs)))
    expect(shape.own, at('sc-typography-add-family: each name is drawn in its own font'))
    await picker.getByRole('textbox', { name: 'Search fonts' }).fill('Inter')
    await picker.getByRole('option', { name: 'Inter', exact: true }).click()
    const field = await dialog.getByRole('button', { name: 'Light' }).evaluate(b => [b.innerText.trim(), b.querySelector('span').style.fontFamily, !!b.querySelector('.d-alias')])
    expect(field[0] === 'Inter' && /Inter/.test(field[1]) && !field[2], at('sc-typography-add-family-filled: the field shows only the name in its own font, ' + JSON.stringify(field)))
    expect((await dialog.innerText()).includes('From Google Fonts. Declar keeps the source, so the exported CSS loads it.'), at('sc-typography-add-family-filled: the note'))
    await save(); await changeSays('New · Inter, from Google Fonts · the exported CSS loads it', 'sc-change-new-family')

    step = 'sc-typography-add-family-mac'
    // sc-typography-add-family-mac: one source's tab, a font on this Mac and what that means
    await open(); await type('Font family'); await named('font.brand')
    await dialog.getByRole('button', { name: 'Light' }).click(); await picker.waitFor()
    await picker.getByRole('tab', { name: 'On this Mac' }).click()
    const only = await picker.locator('[role=group]').evaluateAll(gs => gs.map(g => g.getAttribute('aria-label')))
    expect(only.join('|') === 'On this Mac', at('sc-typography-add-family-mac: the tab shows only that source, ' + JSON.stringify(only)))
    await picker.getByRole('textbox', { name: 'Search fonts' }).fill('Söh')
    expect((await picker.getByRole('option').allInnerTexts()).map(t => t.trim()).join('|') === 'Söhne|Söhne Mono', at('sc-typography-add-family-mac: search finds Söhne and Söhne Mono'))
    await picker.getByRole('option', { name: 'Söhne', exact: true }).click()
    expect((await dialog.innerText()).includes('Söhne is installed on this Mac, not served from the web. Your app shows it only where it ships the font files; elsewhere it falls back to system-ui.'), at('sc-typography-add-family-mac-filled: the note'))
    await save(); await changeSays('New · Söhne, installed on this Mac · falls back to system-ui', 'sc-change-new-family-mac')

    step = 'sc-typography-add-size'
    // sc-typography-add-size: drawn at its real size on one line, fading at the edge
    await open(); await type('Font size'); await named('size.display')
    await dialog.getByLabel('Light', { exact: true }).fill('72px')
    const size = await dialog.locator('.tsamp').evaluate(e => [e.textContent, getComputedStyle(e).fontSize, getComputedStyle(e).whiteSpace, getComputedStyle(e).maskImage || getComputedStyle(e).webkitMaskImage])
    expect(size[0] === 'The quick brown fox' && size[1] === '72px' && size[2] === 'nowrap' && /linear-gradient/.test(size[3]), at('sc-typography-add-size: the sample, ' + JSON.stringify(size)))
    await save(); await changeSays('New · 72px in Light and Dark', 'sc-change-new-size')
    await page.close()
  }
} catch (error) { failures.push(step + ': ' + error.message.split('\n')[0]); if (process.env.SHOT && shot) await shot.screenshot({ path: process.env.SHOT }).catch(() => {}) }
finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Typography Add token at 1440 and 390: text style, font family from Google Fonts and from this Mac, font size, and their change rows')
