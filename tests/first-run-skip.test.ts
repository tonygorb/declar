import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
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

test('a renamed project folder says it moved; one that stopped being a Git repo says that', () => {
  const path = join(root, 'app'), { id } = store.getRepo(path)
  assert.equal(store.resolveRepo(id).id, id)
  renameSync(path, path + '-new')
  assert.throws(() => store.resolveRepo(id), /This project’s folder moved. Open it from its new place./)
  mkdirSync(path)
  assert.throws(() => store.resolveRepo(id), /Choose an existing Git repository folder/)
  rmSync(path, { recursive: true }); renameSync(path + '-new', path)
  assert.equal(store.resolveRepo(id).id, id)
})

test('a project in the list whose folder is gone says it moved when its page opens it by path; any other missing folder does not', async () => {
  const path = join(root, 'listed')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path), app = await serve(undefined, 0, false)
  store.rememberRepo(repo)
  const open = (path: string) => fetch(app.url + '/api/workspace/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path }) }).then(r => r.json()).then(r => r.error)
  try {
    assert.equal(await open(repo.path), undefined)
    renameSync(repo.path, repo.path + '-new')
    assert.equal(await open(repo.path), 'This project’s folder moved. Open it from its new place.')
    assert.equal(await open(join(root, 'never-listed')), 'Choose an existing Git repository folder.')
    // Back at its place without Git: that is the other reason
    mkdirSync(repo.path)
    assert.equal(await open(repo.path), 'Choose an existing Git repository folder.')
  } finally { app.close() }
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

test('first run: a pasted ~ path is the home folder’s, and initials skip leading punctuation', async () => {
  const { homedir } = await import('node:os')
  const { initialOf } = await import('../shared/workspace.ts')
  assert.equal(initialOf('<Tom'), 'T')
  assert.equal(initialOf('  @ana'), 'A')
  assert.equal(initialOf('42 labs'), '4')
  assert.equal(initialOf('***'), '')
  // ~ alone and ~/… expand; a ~ inside a name does not
  assert.throws(() => store.getRepo('~/declar-no-such-folder-' + Date.now()), /Choose an existing Git repository folder/)
  // A home of the test's own, so nothing is made in the real one
  const home = process.env.HOME
  process.env.HOME = process.env.USERPROFILE = join(root, 'home')
  try {
    const inHome = join(homedir(), 'app')
    mkdirSync(inHome, { recursive: true })
    execFileSync('git', ['init', '-b', 'main'], { cwd: inHome, stdio: 'ignore' })
    assert.equal(store.getRepo('~/app').path, store.getRepo(inHome).path)
  } finally { process.env.HOME = home }
})

test('a model picked in the first run is kept only with OpenCode', () => {
  const base = { name: 'Tom', theme: 'system' as const }
  assert.equal(store.setProfile({ ...base, provider: 'opencode', model: 'ollama/qwen3-coder' }).model, 'ollama/qwen3-coder')
  assert.equal(store.setProfile({ ...base, provider: 'claude', model: 'ollama/qwen3-coder' }).model, undefined)
  assert.throws(() => store.setProfile({ ...base, provider: 'opencode', model: '--danger' }))
})

test('first run rows name the app’s stack from its package.json, and nothing when there is none', async () => {
  const { writeFileSync } = await import('node:fs')
  const { stackOf } = await import('../server/folders.ts')
  const app = join(root, 'stack-app'); mkdirSync(app)
  assert.equal(stackOf(app), undefined)
  writeFileSync(join(app, 'package.json'), JSON.stringify({ dependencies: { react: '19' }, devDependencies: { vite: '7' } }))
  assert.equal(stackOf(app), 'React and Vite')
  writeFileSync(join(app, 'package.json'), JSON.stringify({ dependencies: { next: '16', react: '19' } }))
  assert.equal(stackOf(app), 'Next.js')
  writeFileSync(join(app, 'package.json'), '{ not json')
  assert.equal(stackOf(app), undefined)
})
