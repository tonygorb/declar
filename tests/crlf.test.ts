// A Windows checkout: git writes CRLF into the working files and keeps LF in its history (core.autocrlf)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { renameEdits } from '../shared/merge.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-crlf-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.FAKE_GH_DIR = join(root, 'gh')
process.env.PATH = fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + delimiter + process.env.PATH
const store = await import('../server/store.ts')
const { previewPublish, updateFromMain } = await import('../server/publish.ts')
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const origin = 'https://github.com/declar-fixture/app.git'
const css = Array.from({ length: 60 }, (_, i) => i === 50 ? 'button:focus-visible { outline: 2px solid var(--blue); }' : '.rule-' + (i + 1) + ' { margin: 0; }').join('\n') + '\n'
const remote = join(root, 'remote.git')
mkdirSync(remote)
git(remote, 'init', '--bare', '-b', 'main')
function clone(name: string, ...options: string[]) {
  const path = join(root, name)
  git(root, 'clone', '-q', ...options, remote, path)
  git(path, 'config', 'user.name', 'Test user'); git(path, 'config', 'user.email', 'test@example.invalid')
  git(path, 'remote', 'set-url', 'origin', origin)
  git(path, 'config', 'url.' + remote + '.insteadOf', origin)
  return path
}
// main: the starter system and an app stylesheet
const seed = clone('seed')
git(seed, 'checkout', '-q', '-b', 'main')
mkdirSync(join(seed, '.declar')); mkdirSync(join(seed, 'src'))
writeFileSync(join(seed, '.declar/system.json'), readFileSync(new URL('../.declar/system.json', import.meta.url)))
writeFileSync(join(seed, 'src/styles.css'), css)
git(seed, 'add', '.'); git(seed, 'commit', '-q', '-m', 'Initial'); git(seed, 'push', '-q', 'origin', 'main')
const app = store.getRepo(clone('app', '--config', 'core.autocrlf=true'))
const other = clone('other')  // a teammate who pushes to main
const sheet = () => readFileSync(join(app.path, 'src/styles.css'), 'utf8')
const crlf = (text: string) => text.includes('\r\n') && !/[^\r]\n/.test(text)

test('a CRLF checkout has the same revision, applies a rename, and takes main’s other lines without a conflict', async () => {
  assert.ok(crlf(sheet()), 'the checkout is written with CRLF')
  const file = join(app.path, '.declar/system.json'), windows = readFileSync(file, 'utf8')
  const revision = store.readSystem(app).revision
  writeFileSync(file, windows.replace(/\r\n/g, '\n')); assert.equal(store.readSystem(app).revision, revision)
  writeFileSync(file, windows)

  const { changes } = renameEdits([{ path: 'src/styles.css', text: sheet() }], 'blue', 'brand')
  const draft = store.draftProposal(app, { title: 'Rename blue', rationale: 'r', changes }, 'Declar')
  store.decideProposal(app, draft.id, 'apply')
  assert.match(sheet(), /solid var\(--brand\); \}\r\n/)

  writeFileSync(join(other, 'src/styles.css'), css.replace('.rule-2 {', '.rule-2b {'))
  git(other, 'commit', '-q', '-am', 'Rename rule 2'); git(other, 'push', '-q', 'origin', 'main')
  const preview = await previewPublish(app)
  assert.equal(preview.behind, 1); assert.deepEqual(preview.conflict, [])
  await updateFromMain(app)
  assert.match(sheet(), /\.rule-2b \{/); assert.match(sheet(), /var\(--brand\)/)
  assert.ok(crlf(sheet()), 'the file keeps its own line ends')
})
