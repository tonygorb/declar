import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

// Clone from GitHub (frame clone-github) runs on a scripted gh: no network, nothing created on GitHub
const root = realpathSync(mkdtempSync(join(tmpdir(), 'declar-clone-')))
process.env.PATH = fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + ':' + process.env.PATH
process.env.FAKE_GH_DIR = join(root, 'gh')
process.env.HOME = join(root, 'home')
process.env.DECLAR_DATA_DIR = join(root, 'data')
mkdirSync(join(root, 'home', 'Projects'), { recursive: true })
after(() => rmSync(root, { recursive: true, force: true }))
const { cloneRepo, clonePlace, githubRepos } = await import('../server/github.ts')

test('your repos, and the one already on this Mac says where it is', async () => {
  const here = join(root, 'home', 'Projects', 'app')
  mkdirSync(here)
  execFileSync('git', ['init', '-q'], { cwd: here })
  execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:tester/app.git'], { cwd: here })
  const found = await githubRepos()
  assert.equal(found.state, 'ready')
  assert.deepEqual(found.state === 'ready' && found.repos, [{ slug: 'tester/app', private: true, local: here }, { slug: 'tester/site', private: false }])
})

test('a clone goes to ~/Projects/<name>, or the next free name, and opens as a repo', async () => {
  assert.equal(clonePlace('tester/app').path, join(root, 'home', 'Projects', 'app-2'))
  const place = clonePlace('tester/site').path
  assert.equal(place, join(root, 'home', 'Projects', 'site'))
  const repo = await cloneRepo({ slug: 'tester/site', path: place })
  assert.equal(repo.name, 'site')
  assert.ok(existsSync(join(place, '.git')))
})

test('a folder with files, a bad name or no sign-in stops it', async () => {
  const full = join(root, 'full'); mkdirSync(full); writeFileSync(join(full, 'a.txt'), 'x')
  await assert.rejects(cloneRepo({ slug: 'tester/site', path: full }), /already has files/)
  await assert.rejects(cloneRepo({ slug: 'not a repo', path: join(root, 'x') }), /isn’t a GitHub repo/)
  writeFileSync(join(root, 'gh', 'signed-out'), '')
  assert.equal((await githubRepos()).state, 'signed-out')
  rmSync(join(root, 'gh', 'signed-out'))
})
