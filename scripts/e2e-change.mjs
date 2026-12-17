// Make a change (design 4.2, approved 15 Dec 23:01): the conversation's change card through each journey, on the Fix story's system
// (action.focus follows action.primary, too dark in Dark). From a token: the chip goes with the message, the card is Pending
// while its change is open on the right (D113) and reads "Applied · version N" once applied. Revise before applying: the card
// says "Updating below" while the follow-up runs and "Replaced by the update below" after. The run fails: one sentence and Try
// again. Out of date at Apply: the card says Out of date, "Ask Declar to redraft" keeps the change page, and the old card reads
// "Replaced by the redraft below". Runs the built app (npm run build:local first). Needs Google Chrome.  node scripts/e2e-change.mjs
import { assertStandIns } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { conversation as showConversation, sized } from './e2e-size.mjs'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-change-')))
const home = join(temp, 'home')
mkdirSync(home, { recursive: true })
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const color = (light, dark) => ({ type: 'color', value: hex(light), modes: { Dark: hex(dark) }, description: '' })
const repo = name => {
  const path = join(home, 'Projects', name)
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name, description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': color('#F8F7F4', '#1B1E1C'), 'surface.panel': color('#FFFFFF', '#232824'), 'ink.primary': color('#1D211F', '#F2F3EC'),
    'action.primary': color('#304EE2', '#3452E2'), 'action.text': color('#2D47BD', '#AEBDFF'), 'action.focus': { type: 'color', value: '{action.primary}', description: '' } } }))
  return path
}
// E2E_SIZE=WxH runs every journey at another window size (the flow's stress pass)
const size = process.env.E2E_SIZE ? Object.fromEntries(process.env.E2E_SIZE.split('x').map((v, i) => [i ? 'height' : 'width', Number(v)])) : { width: 1440, height: 900 }
const failures = []
const browser = sized(await chromium.launch({ channel: 'chrome' }))
const servers = []
let port = await freePort()
async function serve(extra = {}) {
  const p = await freePort(), data = join(temp, 'data-' + p)
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tester', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
  const env = { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH: assertStandIns(join(root, 'tests/fixtures/bin') + ':' + process.env.PATH), ...extra }
  const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(p)], { cwd: home, env, stdio: 'ignore' })
  servers.push(server)
  const url = 'http://127.0.0.1:' + p
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
  return url
}
const post = (url, path, body) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json())
async function open(url, name, area = 'color/tokens') {
  const opened = await post(url, '/api/workspace/open', { path: repo(name) })
  const page = await browser.newPage({ viewport: size })
  await page.goto(url + '/#/p/' + opened.repo.id + '/' + area); await page.waitForTimeout(1200)
  return { page, id: opened.repo.id }
}
async function send(page, text) {
  await showConversation(page)
  await page.getByLabel('Message Declar').fill(text)
  await page.getByRole('button', { name: 'Send' }).click(); await page.waitForTimeout(400)
  const pick = page.getByRole('menuitemradio', { name: /Claude Code/ }).or(page.getByRole('menuitem', { name: /Claude Code/ }))
  if (await pick.count()) { await pick.first().click(); await page.waitForTimeout(300); const again = page.getByRole('button', { name: 'Send' }); if (await again.isEnabled()) await again.click() }
}
const foot = card => card.locator('.cf').innerText().then(t => t.trim())
const cards = page => page.locator('.d-thread .d-change')
const idle = page => page.getByRole('button', { name: 'Stop' }).waitFor({ state: 'detached', timeout: 30000 })

try {
  // 1. From a token, then Apply: the chip, the card while its change is open (D113), the card once applied
  {
    const url = await serve()
    const { page } = await open(url, 'from-token')
    await page.locator('main').getByText('action.focus', { exact: true }).first().click(); await page.waitForTimeout(300)
    await send(page, 'Make the focus ring easier to see in Dark.')
    await page.getByRole('heading', { name: 'Focus ring in dark' }).waitFor({ timeout: 20000 }); await idle(page)
    const sent = await page.locator('.d-you').first().evaluate(b => b.firstElementChild?.className + '|' + b.firstElementChild?.textContent + '|' + b.textContent)
    if (sent !== 'd-tk|action.focus|action.focus Make the focus ring easier to see in Dark.') failures.push('From a token: the sent message reads ' + JSON.stringify(sent) + ', not the action.focus chip inline before the words (build questions 23:20)')
    const shown = await foot(cards(page).last())
    if (!/Pending$/.test(shown) || /Review/.test(shown)) failures.push('From a token: with its change open, the card reads "' + shown + '", not Pending (D113)')
    // The area page while the change is pending (sc-change-tokens-proposed)
    const changeAt = page.url()
    await page.goto(changeAt.replace(/\/changes.*$/, '/color/tokens')); await page.waitForTimeout(1200)
    const line = await page.locator('.d-ph p').first().innerText()
    if (!/ · 1 pending change$/.test(line)) failures.push('From a token: Color tokens says "' + line + '", not "… · 1 pending change"')
    const bar = await page.locator('.fb .fchg').first().evaluate(b => [...b.childNodes].map(n => n.textContent.trim()).filter(Boolean).join(' ')).catch(() => '')
    if (bar !== 'Focus ring in dark · ready Review') failures.push('From a token: the bottom bar reads "' + bar + '", not "Focus ring in dark · ready Review"')
    await page.getByRole('button', { name: /Show pending/ }).click(); await page.waitForTimeout(500)
    if (!(await page.getByRole('button', { name: 'Showing 1 pending' }).count())) failures.push('From a token: Show pending doesn’t read "Showing 1 pending"')
    const note = await page.locator('.pendnote').innerText().catch(() => '')
    if (note !== 'Showing the group with the pending change. The other 3 tokens are unchanged.') failures.push('From a token: the note reads "' + note + '"')
    await page.goto(changeAt); await page.waitForTimeout(1200)
    await page.getByRole('button', { name: 'Apply change' }).first().click(); await page.waitForTimeout(2000)
    const after = await foot(cards(page).last())
    if (!/Applied · version \d+$/.test(after)) failures.push('From a token: once applied the card reads "' + after + '", not "Applied · version N"')
    await page.close()
  }
  // 3. Revise before applying: "Updating below" while the follow-up runs, then "Replaced by the update below" and a new card
  {
    const url = await serve({ FAKE_CLAUDE_STEP_MS: '700' })
    const { page } = await open(url, 'revise')
    await send(page, 'Focus rings are hard to see in dark mode. Fix it.')
    await page.getByRole('heading', { name: 'Focus ring in dark' }).waitFor({ timeout: 30000 }); await idle(page)
    await page.goto(page.url().replace(/\/changes.*$/, '/color/tokens')); await page.waitForTimeout(1200)
    const before = await foot(cards(page).first())
    if (!/Reject\s*Review$/.test(before)) failures.push('Revise: the drafted card reads "' + before + '", not Reject and Review')
    await send(page, 'Do the same for the focus ring in Light.')
    await page.waitForTimeout(1200)
    const running = await foot(cards(page).first())
    if (!/Updating below$/.test(running)) failures.push('Revise: while the follow-up runs the card reads "' + running + '", not "Updating below"')
    await idle(page); await page.waitForTimeout(800)
    const old = await foot(cards(page).first()), fresh = await foot(cards(page).last())
    if ((await cards(page).count()) < 2) failures.push('Revise: no new card under the follow-up')
    else {
      if (!/Replaced by the update below$/.test(old)) failures.push('Revise: the first card reads "' + old + '", not "Replaced by the update below"')
      if (/Replaced/.test(fresh)) failures.push('Revise: the new card reads "' + fresh + '"')
    }
    await page.close()
  }
  // 4. Declar asks back: the choices as buttons, the recommended one first, and the composer takes a typed answer too
  {
    const url = await serve({ FAKE_CLAUDE_CHOICE: '1' })
    const { page } = await open(url, 'asks-back')
    await send(page, 'Fix the focus ring.')
    await page.getByRole('button', { name: 'Dark only' }).waitFor({ timeout: 20000 }).catch(() => undefined)
    const buttons = await page.locator('.d-turn').last().locator('.d-next button').allInnerTexts()
    if (buttons.map(b => b.trim()).join() !== 'Dark only,Light and Dark') failures.push('Asks back: the buttons are ' + JSON.stringify(buttons))
    const placeholder = await page.getByLabel('Message Declar').getAttribute('placeholder')
    if (placeholder !== 'Or type your answer') failures.push('Asks back: the composer says "' + placeholder + '", not "Or type your answer"')
    await page.getByRole('button', { name: 'Dark only' }).click()
    await page.getByRole('heading', { name: 'Focus ring in dark' }).waitFor({ timeout: 20000 }).catch(() => failures.push('Asks back: answering Dark only drafted no change'))
    await page.close()
  }
  // 5. Only an answer: no card, no Apply, the run folded into "Done in" (sc-change-answer)
  {
    const url = await serve()
    const { page } = await open(url, 'answer')
    await send(page, 'Why does action.text look so different in Dark?')
    await idle(page); await page.waitForTimeout(800)
    const turn = page.locator('.d-turn').last()
    if (await turn.locator('.d-change').count()) failures.push('Only an answer: a change card shows')
    if (!/Done in \d+s/.test(await turn.innerText())) failures.push('Only an answer: no "Done in …" line')
    await page.close()
  }
  // 8 and 10. A second message while Declar works waits with its note (sc-change-busy); Stop ends the run with its steps kept (sc-change-stopped)
  {
    const url = await serve({ FAKE_CLAUDE_STEP_MS: '3000' })
    const { page } = await open(url, 'stopping')
    await send(page, 'Focus rings are hard to see in dark mode. Fix it.')
    await page.locator('.stopb').waitFor({ timeout: 10000 }); await page.getByText('Searched the system').first().waitFor({ timeout: 10000 })
    await page.getByLabel('Message Declar').fill('Also check the hover color')
    const busy = await page.locator('.busy-note').innerText().catch(() => '')
    if (busy !== 'Declar is still working here. Send opens when it ends.') failures.push('A second message: the note reads "' + busy + '"')
    await page.locator('.stopb').click({ timeout: 5000 }); await page.waitForTimeout(1500)
    const turn = (await page.locator('.d-turn').last().innerText()).replace(/\s+/g, ' ')
    if (!/Stopped\.$/.test(turn.trim())) failures.push('Stop: the turn ends "' + turn.slice(-80) + '", not "Stopped."')
    if (!(await page.locator('.d-turn').last().locator('.d-steps li').count())) failures.push('Stop: the steps done before Stop are gone ("' + turn.slice(0, 120) + '")')
    await page.close()
  }
  // 9. The agent isn't signed in: the composer says so, with Open Settings (sc-change-signin)
  {
    const url = await serve({ FAKE_CLAUDE_SIGNED_OUT: '1' })
    const { page } = await open(url, 'signed-out')
    await page.getByLabel('Message Declar').fill('Focus rings are hard to see in dark mode. Fix it.'); await page.waitForTimeout(1500)
    const tray = (await page.getByText(/isn’t signed in\./).first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim()
    if (tray !== 'Claude Code isn’t signed in. Open Settings') failures.push('Not signed in: the composer says "' + tray + '"')
    await page.close()
  }
  // The bottom bar with many groups (Components › Controls): All and six, then +N; Find a group; a pick takes the sixth place
  {
    const url = await serve()
    const path = join(home, 'Projects', 'many-groups')
    mkdirSync(join(path, '.declar'), { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
    const groups = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet', 'kilo', 'lima']
    writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name: 'many-groups', description: '', components: {}, guidelines: {}, tokens: Object.fromEntries(groups.map(g => [g + '.one', { type: 'color', value: hex('#336699'), description: '' }])) }))
    const opened = await post(url, '/api/workspace/open', { path })
    const page = await browser.newPage({ viewport: size })
    await page.goto(url + '/#/p/' + opened.repo.id + '/color/tokens'); await page.waitForTimeout(1500)
    const bar = async () => (await page.locator('.fb .seg button').allInnerTexts()).map(t => t.trim())
    const first = await bar()
    if (first.join() !== 'All,alpha,bravo,charlie,delta,echo,foxtrot,+6') failures.push('Many groups: the bar reads ' + JSON.stringify(first))
    if (await page.evaluate(() => { const s = document.querySelector('.fb .seg'); return !s || s.scrollWidth > s.clientWidth + 1 })) failures.push('Many groups: the bar scrolls')
    await page.locator('.fb .seg .more').click(); await page.waitForTimeout(300)
    await page.getByLabel('Find a group').fill('ki')
    const listed = (await page.locator('.segm .lst .it').allInnerTexts()).map(t => t.trim())
    if (listed.join() !== 'kilo') failures.push('Many groups: Find a group "ki" lists ' + JSON.stringify(listed))
    const menu = await page.locator('.segm').boundingBox(), more = await page.locator('.fb .seg').boundingBox()
    if (!menu || !more || Math.abs(menu.x + menu.width - (more.x + more.width)) > 1.5 || Math.abs(more.y - (menu.y + menu.height) - 6) > 1.5) failures.push('Many groups: the list isn’t 6 px above the bar with right edges aligned (' + JSON.stringify({ menu, more }) + ')')
    await page.locator('.segm .lst .it', { hasText: 'kilo' }).click(); await page.waitForTimeout(500)
    const after = await bar()
    if (after.join() !== 'All,alpha,bravo,charlie,delta,echo,kilo,+6' || !(await page.locator('.fb .seg button.on', { hasText: 'kilo' }).count())) failures.push('Many groups: after picking kilo the bar reads ' + JSON.stringify(after))
    await page.close()
  }
  // 7. The run fails: what failed in one sentence, "Nothing changed.", and Try again
  {
    const url = await serve({ FAKE_CLAUDE_FAIL: '1' })
    const { page } = await open(url, 'failing')
    await send(page, 'Focus rings are hard to see in dark mode. Fix it.')
    await page.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 20000 }).catch(() => undefined)
    const said = (await page.locator('.d-turn').last().innerText()).replace(/\s+/g, ' ')
    if (!/I couldn’t finish: Claude Code stopped with an error \(exit code 1\)\. Nothing changed\./.test(said)) failures.push('Failed run: the turn reads "' + said.slice(0, 160) + '"')
    if (!(await page.getByRole('button', { name: 'Try again' }).count())) failures.push('Failed run: no Try again')
    if (/^Declar\s*\d+s/.test(said)) failures.push('Failed run: the turn shows how long it ran, which sc-change-failed doesn’t')
    await page.close()
  }
  // 11. Out of date at Apply: the card says so; Ask Declar to redraft keeps the change page; the old card is replaced by the redraft
  {
    const url = await serve()
    const { page, id } = await open(url, 'stale')
    await send(page, 'Focus rings are hard to see in dark mode. Fix it.')
    await page.getByRole('heading', { name: 'Focus ring in dark' }).waitFor({ timeout: 20000 }); await idle(page)
    const other = await post(url, '/api/workspace/' + id + '/draft', { title: 'Darker ink', rationale: 'Test', changes: [{ kind: 'token', id: 'ink.primary', value: color('#111111', '#F2F3EC') }] })
    await post(url, '/api/workspace/' + id + '/decision', { id: other.id, decision: 'apply' })
    await page.getByRole('heading', { name: 'Focus ring in dark' }).waitFor({ timeout: 5000 }).catch(() => undefined)
    await page.reload(); await page.waitForTimeout(1500)
    const stale = await foot(cards(page).first())
    if (!/Out of date$/.test(stale)) failures.push('Out of date: the card reads "' + stale + '", not "Out of date"')
    const at = page.url()
    await page.getByRole('button', { name: 'Ask Declar to redraft' }).click(); await page.waitForTimeout(800)
    if (page.url() !== at) failures.push('Ask Declar to redraft: the page moved to ' + page.url().replace(/^.*#/, '#'))
    await idle(page); await page.waitForTimeout(1500)
    const old = await foot(cards(page).first()), fresh = await foot(cards(page).last())
    if (!/Replaced by the redraft below$/.test(old)) failures.push('Redrafted: the first card reads "' + old + '", not "Replaced by the redraft below"')
    if (!/Pending$/.test(fresh)) failures.push('Redrafted: the redraft’s card reads "' + fresh + '", not Pending')
    await page.close()
  }
} finally {
  await browser.close()
  for (const server of servers) server.kill()
}
if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
console.log('Make a change: from a token to Applied with the area page and bottom bar, revise, asks back, only an answer, busy, stop, a failed run, and out of date to redrafted, as the frames draw them')
