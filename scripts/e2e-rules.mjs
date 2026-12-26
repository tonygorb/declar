// D132 (frames ah-reject-reason, ah-rule-offer, ah-rule-guideline, ah-rule-phone, ah-rule-tablet, ah-changes-reason): Reject in
// the conversation asks "What was wrong? Optional" in the focused composer; a rule Declar offers saves at once with Save as a
// rule, shows "Saved in Guidelines" with Undo, and Undo takes it out; Not now drops the buttons and saves nothing; the Changes
// row and the change page show the Reject reason. At 1440, 768 and 390. The agent's own turn is seeded (no agent runs here).
// Runs the built app (npm run build:local first). Needs Google Chrome.  node scripts/e2e-rules.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-rules-')))
const home = join(temp, 'home'), data = join(temp, 'data')
mkdirSync(home, { recursive: true }); mkdirSync(data, { recursive: true })
writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
// The test seeds the conversation the way the server writes it: the same store, on the same data folder
process.env.DECLAR_DATA_DIR = data
process.env.HOME = home
const store = await import('../server/store.ts')

const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const dim = n => ({ type: 'dimension', value: { value: n, unit: 'px' }, description: '' })
const repo = name => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', components: {}, guidelines: {}, tokens: {
    'surface.page': { type: 'color', value: hex('#FFFFFF'), description: '' }, 'spacing.4': dim(16) } }))
  execFileSync('git', ['add', '.'], { cwd: path })
  execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '-m', 'system'], { cwd: path })
  return path
}
let step = '', shot
const failures = [], expect = (ok, what) => { if (!ok) failures.push(what) }
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const port = await freePort()
const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH) }
const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: home, env, stdio: 'ignore' })
const url = 'http://127.0.0.1:' + port
for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
const post = (path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
const uuid = n => '7a1c2e44-0b9d-4c51-9e0f-3d2b8a6c1f' + String(n).padStart(2, '0')

try {
  for (const asked of [1440, 768, 390]) {
    const path = repo('rules-' + asked)
    const id = (await post('/api/workspace/open', { path })).repo.id
    const r = store.getRepo(path)
    const change = store.draftProposal(r, { title: 'Focus ring in dark', rationale: 'Readable rings.', changes: [{ kind: 'token', id: 'spacing.4', value: dim(20) }] }, 'Declar')
    store.saveThread(r, { id: uuid(1), title: 'Focus rings', provider: 'claude', created: new Date().toISOString(), messages: [
      { role: 'user', text: 'Focus rings are hard to see in dark mode. Fix it.' },
      { role: 'assistant', text: 'Pointing the focus ring at the action color fixes it.', proposals: [change.id], seconds: 7, log: [] }] })
    const page = await browser.newPage({ viewport: asked === 390 ? { width: 390, height: 844 } : asked === 768 ? { width: 768, height: 1024 } : { width: 1440, height: 900 } })
    const width = page.viewportSize().width < 600 ? 390 : page.viewportSize().width < 1100 ? 768 : 1440
    page.setDefaultTimeout(15000); shot = page
    const at = what => what + ' at ' + width
    const conversation = async () => {
      if (width === 390) { await page.getByRole('tab', { name: 'Conversation' }).click(); await page.waitForTimeout(500) }
      if (width === 768) { await page.getByRole('button', { name: 'Conversation', exact: true }).click(); await page.waitForTimeout(600) }
    }
    step = at('reject')
    await page.goto(url + '/#/p/' + id); await page.waitForTimeout(1200)
    await conversation()
    await page.locator('.d-change').getByRole('button', { name: 'Reject' }).click()
    await page.locator('.d-change.rej').waitFor()
    const composer = page.getByLabel('Message Declar')
    await page.waitForTimeout(300)
    const asks = await composer.evaluate(area => ({ placeholder: area.placeholder, focused: document.activeElement === area }))
    expect(asks.placeholder === 'What was wrong? Optional' && asks.focused, at('ah-reject-reason: the focused composer asks ' + JSON.stringify(asks)))
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '-reject-' + width + '.png' })

    // The reason as the server keeps it after the person's next message, and Declar's offer as its turn writes it
    step = at('offer')
    store.noteReason(r, change.id, 'Don’t point focus rings at text colors.')
    store.saveThread(r, { ...store.threads(r).find(t => t.id === uuid(1)), messages: [...store.threads(r).find(t => t.id === uuid(1)).messages,
      { role: 'user', text: 'Don’t point focus rings at text colors.' },
      { role: 'assistant', text: 'Got it, nothing changed. Save it as a rule, and every agent follows it.', rule: { name: 'Focus ring colors', body: 'Focus rings use action colors, never text colors.' }, seconds: 2 }] })
    await page.reload(); await page.waitForTimeout(1200); await conversation()
    const card = page.locator('.qcard', { hasText: 'Focus rings use action colors, never text colors.' })
    await card.waitFor()
    const buttons = await card.locator('.acts button').evaluateAll(bs => bs.map(b => b.textContent + ':' + b.className))
    expect(buttons.join() === 'Not now:d-btn quiet,Save as a rule:d-btn primary', at('ah-rule-offer: buttons ' + JSON.stringify(buttons)))
    expect(await page.locator('.d-turn', { has: card }).locator('.d-run').count() === 0, at('ah-rule-offer: no run line on the offer'))
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '-offer-' + width + '.png' })

    step = at('save')
    await card.getByRole('button', { name: 'Save as a rule' }).click()
    const saved = page.locator('.d-change.saved')
    await saved.waitFor()
    const savedSays = await saved.evaluate(c => c.querySelector('b').textContent + ' / ' + c.querySelector('small').textContent + ' / ' + [...c.querySelectorAll('button')].map(b => b.textContent).join())
    expect(savedSays === 'Focus ring colors / Saved in Guidelines / Undo', at('ah-rule-guideline: saved card ' + savedSays))
    expect(await card.locator('.acts').count() === 0, at('ah-rule-guideline: the offer keeps its text, its buttons go'))
    const you = await page.locator('.d-you').allInnerTexts()
    expect(you.at(-1) === 'Save as a rule', at('ah-rule-guideline: the tap reads as the person\'s message, ' + JSON.stringify(you.at(-1))))
    const system = (await post('/api/workspace/' + id, {})).system ?? (await fetch(url + '/api/workspace/' + id).then(res => res.json())).system
    expect(system?.guidelines?.['focus-ring-colors']?.body === 'Focus rings use action colors, never text colors.', at('D132: saved as a guideline'))
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '-saved-' + width + '.png' })

    step = at('undo')
    await saved.getByRole('button', { name: 'Undo' }).click()
    await page.getByText('Undone. The rule is out of Guidelines.').waitFor()
    await saved.locator('button').waitFor({ state: 'detached', timeout: 5000 }).catch(() => expect(false, at('Undo: the saved card has no second Undo')))
    const after = await fetch(url + '/api/workspace/' + id).then(res => res.json())
    expect(!after.guidelines && !after.system?.guidelines?.['focus-ring-colors'], at('Undo: the rule is out of Guidelines'))

    step = at('changes')
    await page.goto(url + '/#/p/' + id + '/changes'); await page.waitForTimeout(1200)
    if (width === 390 && await page.getByRole('tab', { name: 'Page' }).count()) { await page.getByRole('tab', { name: 'Page' }).click(); await page.waitForTimeout(500) }
    const row = page.locator('.li.chl', { hasText: 'Focus ring in dark' })
    const rowSays = await row.locator('.nm small').textContent()
    expect(rowSays === 'Don’t point focus rings at text colors.', at('ah-changes-reason: the row shows the reason, ' + rowSays))
    await row.click(); await page.waitForTimeout(1000)
    const line = await page.locator('.d-ph p').first().innerText()
    expect(/^Rejected\s*· Don’t point focus rings at text colors\. · by you, /.test(line), at('ah-changes-reason: the page line, ' + JSON.stringify(line)))
    if (width === 390) expect(await page.locator('.d-cbar').getByRole('button', { name: 'Undo' }).isVisible().catch(() => false), at('sc-phone-change-rejected: no Undo in the bottom bar'))
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '-page-' + width + '.png' })

    // D133 (ah-page-reject, ah-page-reject-phone): Reject on the change's page asks the same, in the composer beside it; a
    // phone opens the Conversation tab on it, a tablet the folded conversation
    step = at('page reject')
    const second = store.draftProposal(r, { title: 'Wider focus ring', rationale: 'Easier to see.', changes: [{ kind: 'token', id: 'spacing.4', value: dim(24) }] }, 'Declar')
    const t0 = store.threads(r).find(t => t.id === uuid(1))
    store.saveThread(r, { ...t0, messages: [...t0.messages, { role: 'user', text: 'Make the focus ring wider.' },
      { role: 'assistant', text: 'A wider ring is easier to see.', proposals: [second.id], seconds: 4, log: [] }] })
    await page.goto(url + '/#/p/' + id + '/changes/all/' + second.id); await page.waitForTimeout(1200)
    if (width === 390 && await page.getByRole('tab', { name: 'Page' }).count()) { await page.getByRole('tab', { name: 'Page' }).click(); await page.waitForTimeout(500) }
    await page.locator(width === 390 ? '.d-cbar' : '.d-ph').getByRole('button', { name: 'Reject' }).click()
    await page.waitForTimeout(800)
    const pageAsks = await page.getByLabel('Message Declar').evaluate(area => ({ placeholder: area.placeholder, focused: document.activeElement === area, shown: area.getBoundingClientRect().width > 0 }))
    expect(pageAsks.placeholder === 'What was wrong? Optional' && pageAsks.focused && pageAsks.shown, at('ah-page-reject: the focused composer asks ' + JSON.stringify(pageAsks)))
    expect(store.workspace(r).proposals.find(p => p.id === second.id)?.status === 'rejected', at('ah-page-reject: the change is rejected'))
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '-page-reject-' + width + '.png' })

    step = at('not now')
    const t1 = store.threads(r).find(t => t.id === uuid(1))
    store.saveThread(r, { ...t1, messages: [...t1.messages, { role: 'user', text: 'Never use pure black.' },
      { role: 'assistant', text: 'Done.', rule: { name: 'No pure black', body: 'Never use pure black for text or surfaces.' }, seconds: 3 }] })
    // A fresh load: the page Reject above left the tablet's conversation open
    await page.goto(url + '/#/p/' + id); await page.reload(); await page.waitForTimeout(1200); await conversation()
    const offer = page.locator('.qcard', { hasText: 'Never use pure black for text or surfaces.' })
    await offer.waitFor()
    const count = store.workspace(r).proposals.length
    await offer.getByRole('button', { name: 'Not now' }).click()
    await offer.locator('.acts').waitFor({ state: 'detached' })
    expect(store.workspace(r).proposals.length === count, at('Not now: nothing saved'))
    await page.close()
  }
} catch (error) { failures.push(step + ': ' + error.message.split('\n')[0]); if (process.env.SHOT && shot) await shot.screenshot({ path: process.env.SHOT }).catch(() => {}) }
finally { await browser.close(); server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Reject reason (in the conversation and on the page) and Save as a rule at 1440, 768 and 390: the reason line, the offer, Save, Undo, Not now, and the reason on Changes')
