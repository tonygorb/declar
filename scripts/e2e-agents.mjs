// 4.10 Outside agents (design page flows-agents; build questions 16 Dec 16:30, 16:35, 16:40), at 1440 and 390, each on its own
// scratch home with the stand-in agent CLIs (never a real one, never a real settings file):
// - sc-settings-agents: Claude Code, Claude Desktop, Codex, Grok Build, OpenCode, each with its line; Codex not on this Mac
//   reads sc-connect-agent-missing with Install.
// - sc-connect-claude-desktop: Connect merges Declar into Claude Desktop's config by the declar script's absolute path, keeps the
//   other servers and settings, and waits with "Quit and reopen…"; -done: after its first call (as claude-ai), "Last call …:
//   read_entry" and Connected. Set up by hand shows the JSON.
// - OpenCode: Connect writes its settings through `opencode mcp add --global`; sc-connect-agent-manage: the opened row with the
//   command and Disconnect; sc-connect-agent-disconnect: the ask in the row, then the entry is gone and the rest kept.
// - sc-connect-agent-failed: a read-only ~/.claude.json gives the afail line and keeps Connect; -byhand: the row opened shows
//   the command.
// Runs the built app (npm run build:local first). Needs Google Chrome.  node scripts/e2e-agents.mjs
import { assertStandIns, standInBin } from '../tests/fixtures/safe-env.mjs'
import { freePort } from './e2e-port.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { sized } from './e2e-size.mjs'
import * as words from '../shared/platform.ts'

const root = new URL('..', import.meta.url).pathname
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar-e2e-agents-')))
const failures = []
const expect = (ok, what) => { if (!ok) failures.push(what) }
const servers = []
// Where Claude Desktop keeps its settings on this system (desktopConfig in server/agents.ts)
const configPlace = process.platform === 'darwin' ? ['Library', 'Application Support', 'Claude'] : ['.config', 'Claude']
// Every stand-in but codex, so Codex is "not on this Mac" (sc-connect-agent-missing)
const bin = join(temp, 'bin'); mkdirSync(bin)
for (const tool of ['claude', 'grok', 'opencode', 'gh']) { writeFileSync(join(bin, tool), '#!/bin/sh\nexec "' + join(standInBin, tool) + '" "$@"\n'); chmodSync(join(bin, tool), 0o755) }
const PATH = assertStandIns(bin + ':' + process.env.PATH, [bin])
const serve = async (home, data) => {
  mkdirSync(data, { recursive: true })
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ profile: { name: 'Tom', initials: 'T', provider: 'claude' }, recent: [], onboarded: true }))
  let port
  port = await freePort()
  const url = 'http://127.0.0.1:' + port
  const env = { ...process.env, XDG_CONFIG_HOME: '', HOME: home, DECLAR_DATA_DIR: data, PATH }
  const server = spawn(process.execPath, [join(root, 'server/cli.ts'), 'open', '--no-browser', '--port', String(port)], { cwd: home, env, stdio: 'ignore' })
  servers.push(server)
  for (let i = 0; i < 50; i++) { try { await fetch(url + '/api/boot'); break } catch { await new Promise(done => setTimeout(done, 200)) } }
  return url
}
const hex = h => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
const browser = sized(await chromium.launch({ channel: 'chrome' }))
try {
  for (const width of [1440, 390]) {
    const at = width + ': ', home = join(temp, 'home-' + width), data = join(temp, 'data-' + width)
    mkdirSync(home, { recursive: true })
    // Claude Desktop is on this Mac, with a server and a setting of its own
    const desktop = join(home, ...configPlace, 'claude_desktop_config.json')
    mkdirSync(join(desktop, '..'), { recursive: true })
    writeFileSync(desktop, JSON.stringify({ globalShortcut: 'Alt+Space', mcpServers: { notes: { command: '/usr/local/bin/notes', args: [] } } }, null, 2) + '\n')
    // A system for the agent's first call to read
    const system = join(home, 'Projects', 'studio'); mkdirSync(join(system, '.declar'), { recursive: true })
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: system })
    writeFileSync(join(system, '.declar/system.json'), JSON.stringify({ version: 2, name: 'studio', description: '', modes: ['Light'], components: {}, guidelines: {}, tokens: { 'surface.page': { type: 'color', value: hex('#FFFFFF'), description: '' }, 'ink.primary': { type: 'color', value: hex('#1D211F'), description: '' }, 'action.primary': { type: 'color', value: hex('#304EE2'), description: '' } } }))
    const url = await serve(home, data)
    const page = await browser.newPage({ viewport: width === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
    page.setDefaultTimeout(10000)
    const row = name => page.locator('.arow', { has: page.locator('b', { hasText: new RegExp('^' + name + '$') }) })
    const line = async name => (await row(name).locator('.tx small').first().innerText()).trim()
    try {
      await page.goto(url + '/#/settings/outside-agents'); await page.waitForTimeout(1500)
      const names = await page.locator('.alist .arow .tx b').allInnerTexts()
      expect(JSON.stringify(names) === JSON.stringify(['Claude Code', 'Claude Desktop', 'Codex', 'Grok Build', 'OpenCode']), at + 'sc-settings-agents rows are ' + JSON.stringify(names))
      expect(await line('Claude Desktop') === 'Adds Declar to Claude Desktop, for every chat', at + 'Claude Desktop reads “' + await line('Claude Desktop') + '”')
      expect(await line('OpenCode') === 'Adds Declar to OpenCode, for every project', at + 'OpenCode reads “' + await line('OpenCode') + '”')
      expect(await line('Codex') === 'Codex isn’t on ' + words.here + ' yet. Install it, then connect.' && await row('Codex').getByRole('link', { name: 'Install' }).count() === 1, at + 'sc-connect-agent-missing: Codex reads “' + await line('Codex') + '”')

      // Claude Desktop (sc-connect-claude-desktop, -done)
      await row('Claude Desktop').getByRole('button', { name: 'Connect', exact: true }).click()
      await row('Claude Desktop').getByText('Waiting for its first call').waitFor().catch(() => failures.push(at + 'Claude Desktop: no Waiting for its first call'))
      expect(await line('Claude Desktop') === 'Quit and reopen Claude Desktop, then ask it about your system', at + 'Claude Desktop waiting reads “' + await line('Claude Desktop') + '”')
      const config = JSON.parse(readFileSync(desktop, 'utf8')), script = join(home, '.local', 'bin', 'declar')
      expect(JSON.stringify(config.mcpServers.declar) === JSON.stringify({ command: script, args: ['mcp'] }), at + 'Claude Desktop config: ' + JSON.stringify(config.mcpServers.declar))
      expect(config.globalShortcut === 'Alt+Space' && config.mcpServers.notes?.command === '/usr/local/bin/notes', at + 'Claude Desktop lost its own settings or servers')
      await row('Claude Desktop').getByRole('button', { name: 'Set up by hand' }).click()
      const snippet = await row('Claude Desktop').locator('.xbody').innerText().catch(() => '')
      expect(snippet.includes('Or add this to ~/' + configPlace.join('/') + '/claude_desktop_config.json') && snippet.includes('"mcpServers"') && snippet.includes(script), at + 'Claude Desktop by hand: ' + JSON.stringify(snippet.slice(0, 160)))
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '-' + width + '.png', fullPage: true })
      await row('Claude Desktop').getByRole('button', { name: 'Set up by hand' }).click()
      // Its first call, as Claude Desktop announces itself
      const client = new Client({ name: 'claude-ai', version: '0' })
      await client.connect(new StdioClientTransport({ command: script, args: ['mcp', '--repo', system], env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH } }))
      await client.callTool({ name: 'read_entry', arguments: { kind: 'token', id: 'ink.primary' } })
      await row('Claude Desktop').getByText('Connected').waitFor({ timeout: 8000 }).catch(() => failures.push(at + 'Claude Desktop: not Connected after its first call'))
      expect(/^Last call .+: read_entry$/.test(await line('Claude Desktop')), at + 'sc-connect-claude-desktop-done reads “' + await line('Claude Desktop') + '”')

      // What it drafts opens with the Preview a change from Declar's own chat has; one token of the system keeps its large Now and
      // After (sc-agent-draft-preview, sc-agent-draft)
      const color = (id, value) => ({ kind: 'token', id, value: { type: 'color', value: hex(value), description: '' } })
      const drafted = async (title, changes) => { const said = await client.callTool({ name: 'propose_change', arguments: { title, rationale: 'Asked for in the chat.', changes } }); return JSON.parse(readFileSync(join(system, '.declar/system.json'), 'utf8')) && said.content.map(part => part.text).join(' ') }
      const look = await drafted('A purple brand', [color('action.primary', '#7C3AED'), color('ink.primary', '#1E1B4B')])
      const one = await drafted('A darker ink', [color('ink.primary', '#000000')])
      // One edit over the lines of both its tokens, as an agent writes a block
      const sheet = join(system, 'app.css'), block = (page, ink) => ':root {\n  --surface-page: ' + page + ';\n  --ink-primary: ' + ink + ';\n}\n', was = block('#FFFFFF', '#171717')
      writeFileSync(sheet, was)
      const lines = text => text.split('\n').slice(1, 3).join('\n')
      const wide = await drafted('A warm page', [color('surface.page', '#FFF7ED'), color('ink.primary', '#431407'), { kind: 'code', id: 'app.css', value: { edits: [{ line: 2, before: lines(was), after: lines(block('#FFF7ED', '#431407')) }] } }])
      await client.close()
      // An agent Declar has no mark for drafts under the name it gives (any MCP client can), and its change opens as any other
      const stranger = new Client({ name: 'some-editor', version: '1' })
      await stranger.connect(new StdioClientTransport({ command: script, args: ['mcp', '--repo', system], env: { ...process.env, HOME: home, DECLAR_DATA_DIR: data, PATH } }))
      const theirs = (await stranger.callTool({ name: 'propose_change', arguments: { title: 'A blue brand', rationale: 'Asked for in the chat.', changes: [color('action.primary', '#2563EB')] } })).content.map(part => part.text).join(' ')
      await stranger.close()
      const review = said => /#\/[^\s"')]+/.exec(said)?.[0] ?? ''
      const other = await browser.newPage({ viewport: page.viewportSize() })
      await other.goto(url + '/' + review(look)); await other.locator('.via').waitFor({ timeout: 8000 }).catch(() => failures.push(at + 'the draft didn’t open: ' + look.slice(0, 200)))
      expect(await other.locator('.d-cmp').count() === 1 && await other.locator('.cmp').count() === 0, at + 'an agent’s two colors: ' + await other.locator('.d-cmp').count() + ' previews, ' + await other.locator('.cmp').count() + ' swatch pairs')
      expect(/Now[\s\S]*After/.test(await other.locator('.d-cmp').innerText().catch(() => '')) && await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth), at + 'the preview of an agent’s draft doesn’t read Now and After, or runs off the screen')
      await other.goto(url + '/' + review(one)); await other.getByRole('heading', { name: 'A darker ink' }).first().waitFor({ timeout: 8000 }).catch(() => failures.push(at + 'the one-token draft didn’t open'))
      await other.waitForTimeout(300)
      expect(await other.locator('.cmp').count() === 1 && await other.locator('.d-cmp').count() === 0, at + 'an agent’s one token lost its large Now and After')
      await other.goto(url + '/' + review(theirs)); await other.getByRole('heading', { name: 'A blue brand' }).first().waitFor({ timeout: 8000 }).catch(() => failures.push(at + 'a change from an agent without a mark didn’t open: ' + theirs.slice(0, 200)))
      const via = (await other.locator('.via').innerText({ timeout: 2000 }).catch(() => '')).trim()
      expect(via.startsWith('some-editor ') && via.endsWith('It can’t apply or publish.') && await other.getByRole('button', { name: 'Apply change', exact: true }).count() > 0, at + 'a change from an agent without a mark reads “' + via + '”')
      if (process.env.SHOT) await other.screenshot({ path: process.env.SHOT + '-stranger-' + width + '.png' })
      // A refused Apply says why where the person is looking, also when the page is scrolled; the line back as it was, it applies
      await other.goto(url + '/' + review(wide)); await other.getByRole('heading', { name: 'A warm page' }).first().waitFor({ timeout: 8000 }).catch(() => failures.push(at + 'the draft with a stylesheet edit didn’t open: ' + wide.slice(0, 200)))
      await other.waitForTimeout(600)
      writeFileSync(sheet, was.replace('#171717', '#222222'))
      await other.locator('.via').scrollIntoViewIfNeeded()
      const apply = other.getByRole('button', { name: 'Apply change', exact: true }).first(), why = other.getByRole('alert').filter({ hasText: 'changed since this was drafted' })
      await apply.click(); await why.waitFor({ timeout: 5000 }).catch(() => failures.push(at + 'a refused Apply says nothing'))
      if (process.env.SHOT) await other.screenshot({ path: process.env.SHOT + '-refused-' + width + '.png' })
      const seen = await why.boundingBox().catch(() => null), tall = other.viewportSize().height
      expect(seen && seen.y >= 0 && seen.y + seen.height <= tall, at + 'why Apply was refused is off screen: ' + JSON.stringify(seen))
      writeFileSync(sheet, was); await apply.click()
      await other.getByText('Applied', { exact: true }).first().waitFor({ timeout: 8000 }).catch(() => failures.push(at + 'an edit over two lines Declar writes too didn’t apply'))
      expect(readFileSync(sheet, 'utf8').toLowerCase() === block('#fff7ed', '#431407'), at + 'the stylesheet after Apply: ' + readFileSync(sheet, 'utf8'))
      await other.close()

      // Right-click on a connected agent's row opens the same menu as its …, at the pointer (build questions 16 Dec 21:50)
      if (width >= 768) {
        const items = () => page.locator('.d-menu').last().evaluate(m => [...m.children].map(c => c.classList.contains('sep') ? '—' : c.innerText.replace(/\s+/g, ' ').trim()))
        await row('Claude Desktop').getByRole('button', { name: 'More' }).click(); const viaMore = await items(); await page.keyboard.press('Escape')
        const box = await row('Claude Desktop').locator('.ah').boundingBox()
        const x = Math.round(box.x + 60), y = Math.round(box.y + box.height / 2)
        await page.mouse.click(x, y, { button: 'right' })
        await page.waitForTimeout(350); const viaRight = await items(), where = await page.locator('.d-menu').last().boundingBox()
        expect(JSON.stringify(viaMore) === JSON.stringify(viaRight) && Math.abs(where.x - x) <= 1 && Math.abs(where.y - y) <= 1, at + 'right-click on an agent row: ' + JSON.stringify([viaMore, viaRight, where, x, y]))
        await page.keyboard.press('Escape')
      }

      // OpenCode: Connect, manage, disconnect (sc-connect-agent-manage, -disconnect)
      await row('OpenCode').getByRole('button', { name: 'Connect', exact: true }).click()
      await row('OpenCode').getByText('Waiting for its first call').waitFor().catch(() => failures.push(at + 'OpenCode: no Waiting for its first call'))
      const ocFile = join(home, '.config', 'opencode', 'opencode.json')
      const oc = existsSync(ocFile) ? JSON.parse(readFileSync(ocFile, 'utf8')) : {}
      expect(JSON.stringify(oc.mcp?.servers?.declar) === JSON.stringify({ type: 'local', command: [join(home, '.local', 'bin', 'declar'), 'mcp'] }), at + 'OpenCode settings: ' + JSON.stringify(oc))
      oc.theme = 'opencode'; writeFileSync(ocFile, JSON.stringify(oc, null, 2) + '\n')
      await row('OpenCode').getByRole('button', { name: 'Set up by hand' }).click()
      const manage = await row('OpenCode').locator('.xbody').innerText().catch(() => '')
      expect(manage.includes('Or run this once, from any folder') && manage.includes('opencode mcp add declar --global -- ~/.local/bin/declar mcp') && await row('OpenCode').locator('.xbody').getByRole('button', { name: 'Disconnect' }).count() === 1, at + 'sc-connect-agent-manage: ' + JSON.stringify(manage))
      await row('OpenCode').locator('.xbody').getByRole('button', { name: 'Disconnect' }).click()
      expect(await line('OpenCode') === 'Disconnect OpenCode? It stops reading your systems.', at + 'sc-connect-agent-disconnect reads “' + await line('OpenCode') + '”')
      await row('OpenCode').locator('.art').getByRole('button', { name: 'Disconnect' }).click()
      await row('OpenCode').getByRole('button', { name: 'Connect', exact: true }).waitFor().catch(() => failures.push(at + 'OpenCode: no Connect after Disconnect'))
      const left = JSON.parse(readFileSync(ocFile, 'utf8'))
      expect(!left.mcp?.servers?.declar && left.theme === 'opencode', at + 'OpenCode after Disconnect: ' + JSON.stringify(left))

      // Claude Code with a read-only settings file (sc-connect-agent-failed, -byhand)
      const claudeFile = join(home, '.claude.json'); writeFileSync(claudeFile, '{}\n'); chmodSync(claudeFile, 0o444)
      await row('Claude Code').getByRole('button', { name: 'Connect', exact: true }).click(); await page.waitForTimeout(800)
      expect(await line('Claude Code') === 'Couldn’t add Declar to ~/.claude.json: the file is read-only.' && await row('Claude Code').locator('.afail').count() === 1, at + 'sc-connect-agent-failed reads “' + await line('Claude Code') + '”')
      expect(await row('Claude Code').locator('.art').getByRole('button', { name: 'Connect', exact: true }).count() === 1, at + 'sc-connect-agent-failed: the row’s action isn’t Connect')
      await row('Claude Code').getByRole('button', { name: 'Set up by hand' }).click()
      const byhand = await row('Claude Code').locator('.xbody').innerText().catch(() => '')
      expect(byhand.includes('claude mcp add declar --scope user -- ~/.local/bin/declar mcp') && await line('Claude Code') === 'Couldn’t add Declar to ~/.claude.json: the file is read-only.', at + 'sc-connect-agent-byhand: ' + JSON.stringify(byhand) + ' / ' + await line('Claude Code'))
      chmodSync(claudeFile, 0o644)
    } catch (error) { failures.push(at + error.message.split('\n')[0]) }
    finally { await page.close() }
  }
} finally { await browser.close(); for (const server of servers) server.kill() }
if (failures.length) { console.error(failures.map(f => '✗ ' + f).join('\n')); process.exit(1) }
console.log('Outside agents at 1440 and 390: five agents; a draft’s colors open in the Preview; Claude Desktop connects by its config and the absolute path, then Connected on its first call; OpenCode connects and disconnects; missing, failed and by hand as drawn')
