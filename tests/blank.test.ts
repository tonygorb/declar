import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

// Start blank (D056): a system in its own folder, then an app's agent pointed at it. A fake home keeps the declar command out of ~.
const root = mkdtempSync(join(tmpdir(), 'declar-blank-'))
process.env.HOME = join(root, 'home')
process.env.DECLAR_DATA_DIR = join(root, 'data')
mkdirSync(process.env.HOME, { recursive: true })
const { createBlank } = await import('../server/blank.ts')
const agents = await import('../server/agents.ts')
const { threads } = await import('../server/store.ts')
after(() => rmSync(root, { recursive: true, force: true }))

test('A blank system gets its own Git folder, an empty system and Declar’s first turn', () => {
  const made = createBlank({ path: join(root, 'my-system') })
  assert.equal(made.initialized, true)
  assert.ok(existsSync(join(made.repo.path, '.git')))
  assert.deepEqual(Object.keys(made.system.tokens), [])
  const [first] = threads(made.repo)
  assert.match(first.messages[0].text, /^my-system is empty\./)
  assert.deepEqual(first.messages[0].next?.map(n => n.action), ['describe', 'references', 'connect-app'])
  assert.throws(() => createBlank({ path: join(root, 'my-system') }), /already has files/)
})

test('An app connects to the system: its settings go in the app, pointing at the system, and it can move or leave', () => {
  const system = createBlank({ path: join(root, 'kit') }).repo
  const app = join(root, 'studio')
  mkdirSync(join(app, '.declar'), { recursive: true }); writeFileSync(join(app, '.declar', 'system.json'), '{}')
  assert.equal(agents.agentsStatus(system, [], app).app?.ownSystem, true)
  const on = agents.connectAgent(system, 'cursor', [], app)
  assert.equal(on.agents.find(a => a.id === 'cursor')?.state, 'waiting')
  const config = JSON.parse(readFileSync(join(app, '.cursor', 'mcp.json'), 'utf8'))
  assert.deepEqual(config.mcpServers.declar.args, ['mcp', '--repo', system.path])
  assert.deepEqual(on.apps.map(a => [a.name, a.agent, a.found]), [['studio', 'cursor', true]])
  const moved = join(root, 'studio-2')
  renameSync(app, moved)
  assert.equal(agents.agentsStatus(system, []).apps[0].found, false)
  assert.equal(agents.moveApp(system, app, moved, []).apps[0].found, true)
  const off = agents.disconnectAgent(system, 'cursor', [], moved)
  assert.equal(off.apps.length, 0)
  assert.equal(existsSync(join(moved, '.cursor', 'mcp.json')), false)
})
