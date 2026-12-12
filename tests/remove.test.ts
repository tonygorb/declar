import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-remove-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { versionOf } = await import('../shared/workspace.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const draft = { title: 'Set button guidance', rationale: 'Clarify button actions.', changes: [{ kind: 'guideline', id: 'button-guidance', value: { name: 'Button guidance', body: 'Use visible button labels.' } }] }
function repo(name: string) {
  const path = join(root, name)
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  return store.getRepo(path)
}

// D065: Remove deletes Declar's own history for the project and never the repo; adding the folder again starts fresh
test('remove then add the same folder again starts fresh and leaves the repo alone', () => {
  const a = repo('app')
  store.rememberRepo(a)
  store.initSystem(a, { mode: 'starter' })
  const applied = store.draftProposal(a, draft, 'Tester')
  store.decideProposal(a, applied.id, 'apply')
  store.draftProposal(a, { ...draft, title: 'Still pending' }, 'Tester')
  store.saveThread(a, { id: '0f4c2c1e-6a8b-4f7e-9a51-3d2b8c7e1a90', title: 'Start from a.com', provider: 'claude', created: new Date().toISOString(), messages: [{ role: 'user', text: 'Start from a.com.' }] })
  const runtime = join(process.env.DECLAR_DATA_DIR!, 'runtime', 'claude-0f4c2c1e-6a8b-4f7e-9a51-3d2b8c7e1a90')
  mkdirSync(runtime, { recursive: true })
  const systemFile = join(a.path, '.declar', 'system.json')
  const before = readFileSync(systemFile, 'utf8')
  assert.equal(store.workspace(a).proposals.length, 2)
  assert.equal(store.threads(a).length, 1)

  store.forgetRepo(a.id)
  assert.ok(!store.projects().some(item => item.id === a.id))
  assert.ok(!existsSync(join(process.env.DECLAR_DATA_DIR!, 'workspaces', a.id)))
  assert.ok(!existsSync(runtime))
  assert.equal(readFileSync(systemFile, 'utf8'), before, 'the repo is never touched')

  const again = store.getRepo(a.path)
  store.rememberRepo(again)
  assert.equal(again.id, a.id)
  const fresh = store.workspace(again)
  assert.equal(fresh.proposals.length, 0)
  assert.equal(store.threads(again).length, 0)
  assert.ok(fresh.initialized, 'the system file is still there')
  assert.equal(versionOf(fresh.proposals), 1)
})

test('remove refuses anything but a project id', () => {
  assert.throws(() => store.forgetRepo('../settings'), /Not a project id/)
  writeFileSync(join(root, 'keep'), 'x')
  assert.ok(existsSync(join(root, 'keep')))
})
