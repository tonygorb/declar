// Publish to a new GitHub repo (D073, frame publish-new-repo): a blank system's folder isn't on GitHub, so Publish creates the repo
// with your gh sign-in, Private unless you pick Public, and pushes version 1 on main. The scripted gh stands in for GitHub: its
// "repo create" makes a local bare repo, so nothing is created on GitHub.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-publish-new-'))
process.env.HOME = process.env.USERPROFILE = join(root, 'home')
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.FAKE_GH_DIR = join(root, 'gh')
process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 'Test user'
process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 'test@example.invalid'
mkdirSync(process.env.HOME, { recursive: true })
process.env.PATH = fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + delimiter + process.env.PATH
const store = await import('../server/store.ts')
const { createBlank } = await import('../server/blank.ts')
const publish = await import('../server/publish.ts')
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const ghState = () => JSON.parse(readFileSync(join(root, 'gh/state.json'), 'utf8'))

test('a blank system with no remote offers a new repo of yours, with its one file as version 1', async () => {
  const repo = store.getRepo(createBlank({ path: join(root, 'my-system') }).repo.path)
  const preview = await publish.previewPublish(repo)
  assert.equal(preview.blocked, undefined)
  assert.deepEqual(preview.newRepo, { owner: 'tester', name: 'my-system' })
  assert.deepEqual(preview.files.map(file => [file.path, file.what]), [['.declar/system.json', 'version 1']])
})

test('Create repo and publish makes it private by default and pushes main as version 1; later changes open pull requests', async () => {
  const repo = store.getRepo(join(root, 'my-system'))
  const preview = await publish.previewPublish(repo)
  const done = await publish.publishNewRepo(repo, { owner: 'tester', name: 'my-system', visibility: 'private', digest: preview.digest })
  assert.equal(done.slug, 'tester/my-system')
  assert.deepEqual(ghState().created, [{ slug: 'tester/my-system', private: true }])
  const remote = join(root, 'gh/remotes/tester/my-system.git')
  assert.equal(git(remote, 'ls-tree', '-r', '--name-only', 'main'), '.declar/system.json')
  assert.equal(git(remote, 'log', '--format=%s', 'main'), 'Version 1 of my-system')
  assert.equal(git(repo.path, 'branch', '--show-current'), 'main')
  assert.match(store.threads(repo).find(item => item.id === done.thread)!.messages.at(-1)!.text, /^Created tester\/my-system on GitHub, private, and pushed version 1 to main\./)
  // Now on GitHub: Publish is the usual draft pull request, with nothing to publish yet
  const after = await publish.previewPublish(repo)
  assert.equal(after.newRepo, undefined)
  assert.equal(after.slug, 'tester/my-system')
  assert.equal(after.blocked, undefined)
  assert.equal(after.files.length, 0)
})

test('Public is passed on, a taken name says so, and an app folder with no remote keeps No GitHub remote', async () => {
  const repo = store.getRepo(createBlank({ path: join(root, 'open-system') }).repo.path)
  const preview = await publish.previewPublish(repo)
  await publish.publishNewRepo(repo, { owner: 'tester', name: 'open-system', visibility: 'public', digest: preview.digest })
  assert.deepEqual(ghState().created.at(-1), { slug: 'tester/open-system', private: false })

  const again = store.getRepo(createBlank({ path: join(root, 'again') }).repo.path)
  const second = await publish.previewPublish(again)
  await assert.rejects(publish.publishNewRepo(again, { owner: 'tester', name: 'my-system', visibility: 'private', digest: second.digest }), /Name already exists/)
  await assert.rejects(publish.publishNewRepo(again, { owner: 'tester', name: 'bad name', visibility: 'private', digest: second.digest }), /A repo name can use/)

  const app = join(root, 'app')
  mkdirSync(app); git(app, 'init', '-q', '-b', 'main')
  writeFileSync(join(app, 'index.html'), '<p>app</p>\n')
  const appRepo = store.getRepo(app)
  const blocked = await publish.previewPublish(appRepo)
  assert.equal(blocked.newRepo, undefined)
  assert.equal(blocked.blocked?.reason, 'no-remote')
})

test('signed out of gh, it asks for the sign-in first', async () => {
  const repo = store.getRepo(createBlank({ path: join(root, 'signed-out') }).repo.path)
  writeFileSync(join(root, 'gh/signed-out'), '')
  const preview = await publish.previewPublish(repo)
  rmSync(join(root, 'gh/signed-out'))
  assert.equal(preview.newRepo, undefined)
  assert.equal(preview.blocked?.reason, 'signed-out')
})

test('an app’s repo with no remote gets the same dialog: create the repo, push main, then open the pull request (D115)', async () => {
  const app = join(root, 'shop')
  mkdirSync(join(app, '.declar'), { recursive: true }); git(app, 'init', '-q', '-b', 'main')
  writeFileSync(join(app, '.declar/system.json'), readFileSync(new URL('../.declar/system.json', import.meta.url)))
  writeFileSync(join(app, 'index.html'), '<p>shop</p>\n')
  git(app, 'add', '.'); git(app, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'Initial')
  const repo = store.getRepo(app)
  const draft = store.draftProposal(repo, { title: 'Focus ring in dark', rationale: 'In Dark it reads below 3.',
    changes: [{ kind: 'token', id: 'ring', value: { type: 'color', value: '{black.a8}', description: 'The ring around objects and focus.', modes: { Dark: '{white.a12}' } } }] }, 'Declar')
  store.decideProposal(repo, draft.id, 'apply')
  const preview = await publish.previewPublish(repo)
  assert.deepEqual(preview.newRepo, { owner: 'tester', name: 'shop', app: true })
  assert.deepEqual(preview.files.map(file => file.path), ['.declar/system.json'])
  const head = git(app, 'rev-parse', 'HEAD')
  const result = await publish.publishNewRepo(repo, { owner: 'tester', name: 'shop', visibility: 'private', digest: preview.digest })
  assert.deepEqual(ghState().created.at(-1), { slug: 'tester/shop', private: true })
  // main went up as it was; the change went out as a pull request, not a commit on main
  assert.equal(git(join(root, 'gh/remotes/tester/shop.git'), 'rev-parse', 'main'), head)
  assert.equal(git(app, 'rev-parse', 'HEAD'), head)
  const pr = ghState().prs.at(-1)
  assert.equal(result.url, pr.url)
  const said = store.threads(repo).find(thread => thread.id === result.thread)?.messages.at(-1)?.text
  assert.equal(said, 'Created tester/shop on GitHub, private, and pushed main. Opened draft pull request #' + pr.number + ' with 1 file: .declar/system.json. Nothing changes on main until you merge it.')
})
