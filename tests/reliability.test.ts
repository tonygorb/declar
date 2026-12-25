// Two sends on one conversation, and a stop in the middle: the scripted agent (tests/fixtures/bin/claude) over Declar's real MCP server.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-reliability-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.PATH = fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + delimiter + process.env.PATH
process.env.FAKE_CLAUDE_STEP_MS = '400'
const store = await import('../server/store.ts')
const { compose, stopRun } = await import('../server/composer.ts')
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

test('a second send on a conversation that is still answering is refused, and a stop frees it without saving a draft', async () => {
  const path = join(root, 'app'); mkdirSync(path)
  execFileSync('git', ['init', '-q', path])
  const repo = store.getRepo(path)
  const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4))) })
  const color = (light: string, dark: string) => ({ type: 'color', value: hex(light), modes: { Dark: hex(dark) }, description: '' })
  mkdirSync(join(path, '.declar'))
  writeFileSync(join(path, '.declar/system.json'), JSON.stringify({ version: 2, name: 'app', description: '', modes: ['Light', 'Dark'], components: {}, guidelines: {}, tokens: {
    'surface.canvas': color('#F8F7F4', '#1B1E1C'), 'surface.panel': color('#FFFFFF', '#232824'), 'ink.primary': color('#1D211F', '#F2F3EC'),
    'action.primary': color('#304EE2', '#3452E2'), 'action.focus': { type: 'color', value: '{action.primary}', description: '' }
  } }, null, 2))
  const id = '6d1f0a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b'
  store.saveThread(repo, { id, title: 'Focus', provider: 'claude', created: new Date().toISOString(), messages: [] })
  const ask = (text: string, events: string[] = []) => compose(repo, { provider: 'claude', thread: id, text }, event => { events.push(event.type === 'error' ? 'error:' + (event as { text?: string }).text : event.type) }, new AbortController().signal)

  const first: string[] = []
  const running = ask('Focus rings are hard to see in dark mode. Fix it.', first)
  await new Promise(done => setTimeout(done, 300))
  await assert.rejects(ask('And make it bigger.'), /already has a running turn/)
  stopRun(repo, id)
  await running
  assert.ok(first.some(event => /^error:Stopped\.$/.test(event)), first.join(', '))
  assert.equal(store.workspace(repo).proposals.filter(item => item.status === 'pending').length, 0, 'a stopped turn leaves no draft')
  assert.equal(store.readSystem(repo).system.tokens['action.primary'] !== undefined, true)

  // The conversation takes a new message once the stopped turn is over
  process.env.FAKE_CLAUDE_STEP_MS = '0'
  const again: string[] = []
  await ask('Focus rings are hard to see in dark mode. Fix it.', again)
  assert.ok(!again.some(event => event.startsWith('error')), again.join(', '))
  assert.equal(store.workspace(repo).proposals.filter(item => item.status === 'pending').length, 1)

  // A second take in the same conversation revises that draft instead of adding a second change (D066, every conversation)
  await ask('Focus rings are still hard to see in dark mode. Fix it.')
  const pending = store.workspace(repo).proposals.filter(item => item.status === 'pending')
  assert.equal(pending.length, 1, 'still one change')
  assert.ok(pending[0].revised)
  assert.equal(store.threads(repo)[0].messages.at(-1)?.next?.map(step => step.label).join(), 'Apply,Undo revision')
})
