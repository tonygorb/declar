// Update from main when the applied system was never committed (an import, not yet published): its .declar folder goes into the
// stash with the file, and must come back. Local bare remote and the scripted gh; never reaches GitHub.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-update-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.FAKE_GH_DIR = join(root, 'gh')
process.env.PATH = fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + delimiter + process.env.PATH
const store = await import('../server/store.ts')
const { updateFromMain } = await import('../server/publish.ts')
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const origin = 'https://github.com/declar-fixture/fresh.git'
const remote = join(root, 'remote.git')
mkdirSync(remote); git(remote, 'init', '--bare', '-b', 'main')
function clone(name: string) {
  const path = join(root, name)
  git(root, 'clone', '-q', remote, path)
  git(path, 'config', 'user.name', 'Test user'); git(path, 'config', 'user.email', 'test@example.invalid')
  git(path, 'remote', 'set-url', 'origin', origin); git(path, 'config', 'url.' + remote + '.insteadOf', origin)
  return path
}
const seed = clone('seed')
git(seed, 'checkout', '-q', '-b', 'main')
mkdirSync(join(seed, 'src')); writeFileSync(join(seed, 'src/styles.css'), ':root { --bg: #fff; }\n')
git(seed, 'add', '.'); git(seed, 'commit', '-q', '-m', 'Initial'); git(seed, 'push', '-q', 'origin', 'main')

test('Update from main keeps an applied system that was never committed', async () => {
  const path = clone('app')
  mkdirSync(join(path, '.declar'))
  const system = readFileSync(new URL('../.declar/system.json', import.meta.url), 'utf8')
  writeFileSync(join(path, '.declar/system.json'), system)
  const repo = store.getRepo(path)
  // A teammate pushes to main
  const other = clone('other')
  writeFileSync(join(other, 'README.md'), 'Hello\n'); git(other, 'add', '.'); git(other, 'commit', '-q', '-m', 'Readme'); git(other, 'push', '-q', 'origin', 'main')
  const result = await updateFromMain(repo, undefined, true)
  assert.equal(result.pulled, 1)
  assert.ok(existsSync(join(path, 'README.md')))
  assert.equal(readFileSync(join(path, '.declar/system.json'), 'utf8'), system)
  assert.equal(git(path, 'stash', 'list'), '')
})
