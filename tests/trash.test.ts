import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-trash-test-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
after(() => rmSync(root, { recursive: true, force: true }))
function repo(name: string) {
  const path = join(root, name)
  mkdirSync(path)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  const made = store.getRepo(path)
  store.rememberRepo(made)
  return made
}

test('Remove moves a project to Trash; Restore takes it back with its history; the folder is never touched (D099)', () => {
  const a = repo('a')
  store.saveThread(a, { id: crypto.randomUUID(), title: 'Talk', provider: 'claude', created: new Date().toISOString(), messages: [] })
  store.trashRepo(a.id)
  assert.equal(store.projects().some(p => p.id === a.id), false)
  const [inTrash] = store.trashed()
  assert.deepEqual([inTrash.id, inTrash.daysLeft], [a.id, 30])
  store.restoreRepo(a.id)
  assert.equal(store.projects().some(p => p.id === a.id), true)
  assert.equal(store.trashed().length, 0)
  assert.equal(store.threads(a).length, 1)
  assert.equal(existsSync(a.path), true)
})

test('Trash is soonest to go first; 30 days on, Declar forgets it; Delete now forgets at once; opening the folder takes it out', () => {
  const b = repo('b'), c = repo('c'), d = repo('d')
  store.trashRepo(b.id); store.trashRepo(c.id)
  const now = Date.now()
  assert.deepEqual(store.trashed(now).map(p => p.id), [b.id, c.id])
  assert.equal(store.trashed(now + 29.5 * 864e5)[0].daysLeft, 1)
  store.saveThread(b, { id: crypto.randomUUID(), title: 'Talk', provider: 'claude', created: new Date().toISOString(), messages: [] })
  assert.equal(store.trashed(now + 31 * 864e5).length, 0)
  assert.equal(existsSync(join(root, 'data', 'workspaces', b.id)), false)
  assert.equal(existsSync(b.path), true)
  store.trashRepo(d.id); store.forgetRepo(d.id)
  assert.equal(store.trashed().some(p => p.id === d.id), false)
  store.trashRepo(repo('e').id)
  const e = store.trashed()[0]
  store.rememberRepo(store.getRepo(e.path))
  assert.equal(store.trashed().length, 0)
})

test('A git worktree of a listed repo is not a second project: the main checkout shows, or the one Declar started in', () => {
  const main = repo('wt-main')
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'one'], { cwd: main.path })
  const tree = join(root, 'wt-main', '.claude', 'worktrees', 'beta')
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'beta', tree], { cwd: main.path })
  const beta = store.getRepo(tree)
  store.rememberRepo(beta)
  const other = repo('wt-other')
  assert.notEqual(beta.id, main.id)
  const ids = (prefer?: string) => store.projects(prefer).map(p => p.id).filter(id => [main.id, beta.id, other.id].includes(id)).sort()
  assert.deepEqual(ids(), [main.id, other.id].sort())
  // Declar started inside the worktree (the beta server) shows that checkout, once
  assert.deepEqual(ids(beta.id), [beta.id, other.id].sort())
})
