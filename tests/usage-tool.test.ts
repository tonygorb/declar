import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

// Agents read where a token or component is used, as the pages show it (usability recheck-92ad273, 1): read_entry returns the
// latest capture's screens with counts, in the first mode, with the capture's time and commit. A stand-in agent asks over MCP.
const root = mkdtempSync(join(tmpdir(), 'declar-usage-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
after(() => rmSync(root, { recursive: true, force: true }))

test('read_entry says which screens use a component or token, and from which capture', async () => {
  const path = join(root, 'app'); mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  const { system } = store.readSystem(repo)
  const [token] = Object.keys(system.tokens)
  const [componentId, component] = Object.entries(system.components)[0]
  const marks = (tokens: number, components: number) => ({ title: '', tokens: [{ key: token, count: tokens }], components: [{ name: component.name, count: components }] })
  store.writeData(repo, 'import.json', { thread: 't', started: '2026-12-14T09:00:00.000Z', status: 'done', folder: path, questions: [], changes: [], summary: '', captures: [
    { id: 'p0-light', name: 'Home', path: '/', mode: 'Light', status: 'done', file: 'a.png', marks: marks(4, 2), commit: 'abc1234', at: '2026-12-14T09:01:00.000Z' },
    { id: 'p1-light', name: 'Settings', path: '/settings', mode: 'Light', status: 'done', file: 'b.png', marks: marks(1, 1), commit: 'abc1234', at: '2026-12-14T09:02:00.000Z' },
    { id: 'p2-light', name: 'About', path: '/about', mode: 'Light', status: 'done', file: 'c.png', marks: marks(6, 0), commit: 'abc1234', at: '2026-12-14T09:01:30.000Z' },
    { id: 'p0-dark', name: 'Home', path: '/', mode: 'Dark', status: 'done', file: 'd.png', marks: marks(9, 9), commit: 'abc1234', at: '2026-12-14T09:03:00.000Z' }] })
  const client = new Client({ name: 'stand-in-agent', version: '0.1.0' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [resolve('server/cli.ts'), 'mcp', '--repo', path], env: { DECLAR_DATA_DIR: process.env.DECLAR_DATA_DIR! } }))
  try {
    const read = async (kind: string, id: string) => JSON.parse(((await client.callTool({ name: 'read_entry', arguments: { kind, id } })).content as { text: string }[])[0].text)
    const card = await read('component', componentId)
    assert.deepEqual(card.usage, { screens: [{ screen: 'Home', path: '/', count: 2 }, { screen: 'Settings', path: '/settings', count: 1 }], of: 3, mode: 'Light', captured: { at: '2026-12-14T09:02:00.000Z', commit: 'abc1234' } })
    assert.deepEqual((await read('token', token)).usage.screens.map((s: { screen: string; count: number }) => [s.screen, s.count]), [['Home', 4], ['Settings', 1], ['About', 6]])  // the app's screen order, not by count (sc-color-usage)
  } finally { await client.close() }
})
