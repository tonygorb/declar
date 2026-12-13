import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-first-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { serve } = await import('../server/http.ts')
after(() => rmSync(root, { recursive: true, force: true }))

// D068: no first-run step is a gate
test('the folder Declar starts in becomes a project only once the first run is behind you', async () => {
  const path = join(root, 'app')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  const first = await serve(repo, 0, false)
  try {
    assert.equal((await fetch(first.url + '/api/boot').then(r => r.json())).current.id, repo.id, 'still offered as the best fit')
    assert.deepEqual(await fetch(first.url + '/api/projects').then(r => r.json()), [], 'skipping the repo leaves no project')
  } finally { first.close() }
  store.setOnboarded()
  const later = await serve(repo, 0, false)
  try { assert.deepEqual((await fetch(later.url + '/api/projects').then(r => r.json())).map((p: { id: string }) => p.id), [repo.id]) } finally { later.close() }
})

test('a skipped agent is remembered until one is picked', () => {
  assert.equal(store.setProfile({ name: 'Tom', theme: 'system', provider: 'claude', noAgent: true }).noAgent, true)
  assert.equal(store.getSettings().profile.noAgent, true)
  assert.equal(store.setProfile({ name: 'Tom', theme: 'system', provider: 'codex' }).noAgent, undefined)
})

test('the agent picked from the menu Send opened sends the message; other picks and a closed menu send nothing', async () => {
  const { sendsOnPick } = await import('../src/app/model.ts')
  assert.equal(sendsOnPick(true, { state: 'ready' }), true)
  assert.equal(sendsOnPick(false, { state: 'ready' }), false, 'a pick the person made on their own')
  assert.equal(sendsOnPick(true, { state: 'signed-out' }), false, 'an agent that is not signed in waits')
  assert.equal(sendsOnPick(true, undefined), false)
})
