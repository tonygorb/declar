// Publish end to end against a local bare repo as GitHub's remote and the scripted gh (tests/fixtures/bin/gh). Never reaches GitHub.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import type { Token } from '../shared/system.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-publish-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.FAKE_GH_DIR = join(root, 'gh')
process.env.PATH = fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + delimiter + process.env.PATH
const store = await import('../server/store.ts')
const { previewPublish, publish, tokensLine, updateFromMain, updateFromMainInThread, pullRequestState, markReady } = await import('../server/publish.ts')
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const origin = 'https://github.com/declar-fixture/app.git'
const css = Array.from({ length: 60 }, (_, i) => i === 50 ? 'button:focus-visible { outline: 2px solid var(--blue); }' : '.rule-' + (i + 1) + ' { margin: 0; }').join('\n') + '\n'
const remote = join(root, 'remote.git')
mkdirSync(remote)
git(remote, 'init', '--bare', '-b', 'main')
function clone(name: string) {
  const path = join(root, name)
  git(root, 'clone', '-q', remote, path)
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
const app = store.getRepo(clone('app'))
const other = clone('other')  // a teammate who pushes to main

const calls = () => readFileSync(join(root, 'gh/calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line) as string[])
const focus = {
  title: 'Focus ring in dark', rationale: 'Keyboard users follow the ring; in Dark it reads below 3.',
  changes: [
    { kind: 'token', id: 'ring', value: { type: 'color', value: '{black.a8}', description: 'The ring around objects and focus.', modes: { Dark: '{white.a12}' } } },
    { kind: 'code', id: 'src/styles.css', value: { edits: [{ line: 51, before: 'button:focus-visible { outline: 2px solid var(--blue); }', after: 'button:focus-visible { outline: 2px solid var(--ring); }' }] } }
  ]
}

test('More than two tokens are a count on the system file, with the modes they change', () => {
  const color = (hex: string, dark?: string) => ({ type: 'color', value: hex, ...(dark ? { modes: { Dark: dark } } : {}) }) as unknown as Token
  const system = { modes: ['Light', 'Dark'] }
  const added = Object.fromEntries(['a', 'b', 'c'].map(id => [id, { before: null, after: color('#000000', '#FFFFFF') }]))
  const radius = { before: null, after: { type: 'dimension', value: { value: 8, unit: 'px' } } as unknown as Token }
  assert.equal(tokensLine(system, new Map(Object.entries({ ...added, radius }))), '3 colors and radius, Light and Dark')
  // Only what changes: a mode left as it is isn't named, a removed token is counted apart, one that ends as it began isn't there
  const darker = { before: color('#000000', '#FFFFFF'), after: color('#000000', '#EEEEEE') }
  assert.equal(tokensLine(system, new Map(Object.entries({ x: darker, y: darker, gone: { before: color('#111111'), after: null }, back: { before: null, after: null } }))), '2 colors, Dark, 1 token removed')
  assert.equal(tokensLine({}, new Map(Object.entries(added)), 12), '3 colors, 12 kept as written')
})

test('Publish opens one draft pull request with the system file and the code the change edits', async () => {
  const draft = store.draftProposal(app, focus, 'Declar')
  store.decideProposal(app, draft.id, 'apply')
  const preview = await previewPublish(app)
  assert.equal(preview.blocked, undefined)
  assert.equal(preview.slug, 'declar-fixture/app')
  assert.equal(preview.behind, 0)
  assert.equal(preview.title, 'Focus ring in dark')
  assert.deepEqual(preview.files.map(file => [file.path, file.what]), [['.declar/system.json', 'ring in Dark → white.a12'], ['src/styles.css', 'line 51']])
  const line = preview.files[1].diff.filter(d => d.mark !== ' ')
  assert.deepEqual(line, [{ a: 51, mark: '-', text: 'button:focus-visible { outline: 2px solid var(--blue); }' }, { b: 51, mark: '+', text: 'button:focus-visible { outline: 2px solid var(--ring); }' }])
  const thread = store.threads(app)[0]?.id
  const result = await publish(app, { title: 'Focus ring in dark (edited)', digest: preview.digest, mode: 'new', thread })
  assert.equal(result.number, 1)
  const branch = git(remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/declar/')
  assert.match(branch, /^declar\/focus-ring-in-dark-edited-/)
  assert.deepEqual(git(remote, 'diff', '--name-only', 'main', branch).split('\n'), ['.declar/system.json', 'src/styles.css'])
  assert.equal(git(remote, 'log', '-1', '--format=%s', branch), 'Focus ring in dark (edited)')
  const create = calls().find(args => args[0] === 'pr' && args[1] === 'create')!
  assert.ok(create.includes('--draft'))
  assert.equal(create[create.indexOf('--title') + 1], 'Focus ring in dark (edited)')
  // The change reads Published · PR #1; the conversation has the record and the next steps
  assert.deepEqual(store.workspace(app).proposals[0].published, { number: 1, url: 'https://github.com/declar-fixture/app/pull/1', state: 'open', branch, draft: true, took: 0 })
  const said = store.threads(app).find(item => item.id === result.thread)!.messages.at(-1)!
  assert.match(said.text, /^Opened draft pull request #1 with 2 files: \.declar\/system\.json and src\/styles\.css, line 51\./)
  assert.ok((said.seconds ?? 0) >= 1)
  assert.deepEqual(said.next?.map(n => n.action), ['url:https://github.com/declar-fixture/app/pull/1', 'ready:1'])
  await markReady(app, 1)
  assert.deepEqual(calls().at(-1), ['pr', 'ready', '1', '--repo', 'declar-fixture/app'])
  // D129: the change page reads ready for review once it is
  assert.equal(store.workspace(app).proposals[0].published?.draft, false)
  // Nothing left to publish until another change is applied
  assert.deepEqual((await previewPublish(app)).files, [])
})

test('a second change while the pull request is open updates it instead of opening another', async () => {
  const draft = store.draftProposal(app, { title: 'Quieter muted text', rationale: 'Muted text reads too strong.', changes: [{ kind: 'guideline', id: 'muted-text', value: { name: 'Muted text', body: 'Use ink.muted for supporting text only.' } }] }, 'Declar')
  store.decideProposal(app, draft.id, 'apply')
  const preview = await previewPublish(app)
  assert.equal(preview.open?.number, 1)
  assert.deepEqual(preview.files.map(file => file.path), ['.declar/system.json'])
  const result = await publish(app, { title: preview.title, digest: preview.digest, mode: 'update' })
  assert.equal(result.updated, true)
  assert.equal(result.number, 1)
  assert.equal(calls().filter(args => args[1] === 'create').length, 1)
  assert.equal(git(remote, 'rev-list', '--count', 'main..' + preview.open!.branch), '2')
  // Reverting the focus change puts styles.css back as main has it, but the open pull request still edits line 51:
  // Update #1 measures against its branch, so the code edit goes back out
  const first = store.workspace(app).proposals.find(item => item.title === 'Focus ring in dark')!
  const revert = store.draftRevert(app, first.id, 'You')
  store.decideProposal(app, revert.id, 'apply')
  const again = await previewPublish(app)
  assert.ok(!again.files.some(file => file.path === 'src/styles.css'))
  assert.deepEqual(again.openFiles?.map(file => file.path), ['.declar/system.json', 'src/styles.css'])
  await publish(app, { title: again.title, digest: again.digest, mode: 'update' })
  assert.equal(git(remote, 'diff', '--name-only', 'main', again.open!.branch), '.declar/system.json')
  // Undone, it reads Reverted and can't be reverted again (sc-change-reverted; journey sims round 5, Maya reverted it twice)
  const { statusOf, revertedBy } = await import('../shared/changes.ts')
  const all = store.workspace(app).proposals, undone = all.find(item => item.id === first.id)!
  assert.equal(revertedBy(all, undone)?.id, revert.id)
  assert.match(statusOf(all, undone).label, /^Reverted in version \d+$/)
  assert.throws(() => store.draftRevert(app, first.id, 'You'), /already reverted/)
  // Revert the revert so the next test starts from the focus change applied
  store.decideProposal(app, store.draftRevert(app, revert.id, 'You').id, 'apply')
  const back = await previewPublish(app)
  await publish(app, { title: back.title, digest: back.digest, mode: 'update' })
  assert.deepEqual(git(remote, 'diff', '--name-only', 'main', back.open!.branch).split('\n'), ['.declar/system.json', 'src/styles.css'])
})

test('a line asked for in the pull request updates only its description (sc-publish-update): no commit, the body gains it', async () => {
  const { systemTool } = await import('../server/tools.ts')
  const branch = (await previewPublish(app)).open!.branch, tip = git(remote, 'rev-parse', branch)
  systemTool(app, 'note_pull_request', { text: 'Font sizes: left for later, no tokens yet.' }, {})
  const preview = await previewPublish(app)
  assert.deepEqual(preview.notes, ['Font sizes: left for later, no tokens yet'])
  assert.deepEqual(preview.openFiles, [])
  await publish(app, { title: preview.title, digest: preview.digest, mode: 'update' })
  assert.equal(git(remote, 'rev-parse', branch), tip)
  const edit = calls().filter(args => args[1] === 'edit').at(-1)!
  assert.match(edit[edit.indexOf('--body') + 1], /\n- Font sizes: left for later, no tokens yet$/)
  assert.equal((await previewPublish(app)).notes, undefined)
})
test('when main moves, Publish brings it in first; a conflict stops it and changes nothing', async () => {
  // PR #1 merged; Declar says so in the conversation it was published from
  // A look that began while it was open, and whose answer arrives after the merge was recorded, must not open it again
  const file = join(root, 'gh/state.json'), read = () => JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ ...read(), slowView: 4000 }))
  const early = pullRequestState(app)
  while (read().slowView) await new Promise(done => setTimeout(done, 20))
  const state = read()
  state.prs[0].state = 'MERGED'
  writeFileSync(join(root, 'gh/state.json'), JSON.stringify(state))
  git(other, 'pull', '-q', 'origin', 'main')
  writeFileSync(join(other, 'src/styles.css'), css.replace('.rule-2 {', '.rule-2b {'))
  git(other, 'commit', '-q', '-am', 'Rename rule 2'); git(other, 'push', '-q', 'origin', 'main')
  assert.deepEqual(await pullRequestState(app), { state: 'merged' })
  assert.deepEqual(await early, { state: 'done' })
  assert.ok(store.workspace(app).proposals.every(item => item.published?.state === 'merged'))
  const merged = store.threads(app).flatMap(t => t.messages).find(m => /^PR #1 was merged\./.test(m.text))!
  assert.match(merged.text, /main has 1 new commit, and it touches src\/styles\.css\. Bring it in before you publish again\?/)
  assert.equal(merged.next?.[0].action, 'update-main')
  // A note Declar posts on its own shows when it came (sc-after-pr: "just now"); a publish shows how long it took ("9s")
  assert.ok(merged.at && merged.seconds === undefined)

  // A new change, then main moves under it on another line of the same file: one tap updates and publishes
  const edit = store.draftProposal(app, { title: 'Rule 10 spacing', rationale: 'Use the token.', changes: [{ kind: 'code', id: 'src/styles.css', value: { edits: [{ line: 10, before: '.rule-10 { margin: 0; }', after: '.rule-10 { margin: var(--space-1); }' }] } }] }, 'Declar')
  store.decideProposal(app, edit.id, 'apply')
  writeFileSync(join(other, 'src/styles.css'), readFileSync(join(other, 'src/styles.css'), 'utf8').replace('.rule-40 {', '.rule-40b {'))
  git(other, 'commit', '-q', '-am', 'Rename rule 40'); git(other, 'push', '-q', 'origin', 'main')
  const behind = await previewPublish(app)
  assert.equal(behind.behind, 2)
  assert.deepEqual(behind.touching, ['src/styles.css'])
  assert.deepEqual(behind.conflict, [])
  await assert.rejects(publish(app, { title: behind.title, digest: behind.digest, mode: 'new' }), /Update from main first/)
  const result = await publish(app, { title: behind.title, digest: behind.digest, mode: 'new', update: true })
  assert.equal(result.number, 2)
  assert.equal(git(app.path, 'rev-parse', 'HEAD'), git(remote, 'rev-parse', 'main'))
  const text = readFileSync(join(app.path, 'src/styles.css'), 'utf8')
  assert.match(text, /\.rule-2b \{/); assert.match(text, /\.rule-40b \{/); assert.match(text, /\.rule-10 \{ margin: var\(--space-1\); \}/)

  // main edits the very line a new change edits: Update from main stops and leaves the repo as it was
  const clash = store.draftProposal(app, { title: 'Rule 20', rationale: 'r', changes: [{ kind: 'code', id: 'src/styles.css', value: { edits: [{ line: 20, before: '.rule-20 { margin: 0; }', after: '.rule-20 { margin: 4px; }' }] } }] }, 'Declar')
  store.decideProposal(app, clash.id, 'apply')
  writeFileSync(join(other, 'src/styles.css'), readFileSync(join(other, 'src/styles.css'), 'utf8').replace('.rule-20 { margin: 0; }', '.rule-20 { margin: 8px; }'))
  git(other, 'commit', '-q', '-am', 'Rule 20'); git(other, 'push', '-q', 'origin', 'main')
  const head = git(app.path, 'rev-parse', 'HEAD'), before = readFileSync(join(app.path, 'src/styles.css'), 'utf8')
  assert.deepEqual((await previewPublish(app)).conflict, ['src/styles.css'])
  await assert.rejects(updateFromMain(app), /main changed src\/styles\.css on the same lines\. Nothing was merged\./)
  assert.equal(git(app.path, 'rev-parse', 'HEAD'), head)
  assert.equal(readFileSync(join(app.path, 'src/styles.css'), 'utf8'), before)

  // Asked for in the conversation, a failed update says why in Declar's error line with its next step, never an alert, and
  // changes nothing (build questions, 14 Dec 14:47): the conflict, GitHub out of reach, anything else
  const said = async () => { const r = await updateFromMainInThread(app); const m = store.threads(app).find(t => t.id === r.thread)!.messages.at(-1)!; return { r, m } }
  const conflict = await said()
  assert.equal(conflict.m.text, 'main changed the same lines as your change in src/styles.css, so nothing was merged.')
  assert.ok(conflict.m.error && conflict.m.failed)
  assert.deepEqual(conflict.m.next?.map(n => n.label), ['Open on GitHub'])
  assert.match(conflict.m.next![0].action, /^url:https:\/\/github\.com\/declar-fixture\/app\/compare\//)
  git(app.path, 'config', '--unset', 'url.' + remote + '.insteadOf')
  try {
    git(app.path, 'config', 'url.http://127.0.0.1:1/app.git.insteadOf', origin)
    const offline = await said()
    assert.equal(offline.m.text, 'Couldn’t reach GitHub, so nothing was updated.')
    assert.deepEqual(offline.m.next?.map(n => n.action), ['update-main'])
    git(app.path, 'config', '--unset', 'url.http://127.0.0.1:1/app.git.insteadOf')
    git(app.path, 'config', 'url.' + join(root, 'nowhere.git') + '.insteadOf', origin)
    const other = await said()
    assert.ok(other.m.failed && other.m.text.length > 0 && !other.m.text.includes('\n') && other.m.text !== offline.m.text)
    assert.deepEqual(other.m.next?.map(n => n.label), ['Try again'])
    git(app.path, 'config', '--unset', 'url.' + join(root, 'nowhere.git') + '.insteadOf')
  } finally { git(app.path, 'config', 'url.' + remote + '.insteadOf', origin) }
  assert.equal(git(app.path, 'rev-parse', 'HEAD'), head)
  assert.equal(readFileSync(join(app.path, 'src/styles.css'), 'utf8'), before)
})

test('Publish says why it can’t: no GitHub remote, gh not installed, not signed in', { skip: process.platform === 'win32' && 'it links to git, which Windows allows only an admin' }, async () => {
  const local = join(root, 'local')
  mkdirSync(local); git(local, 'init', '-q', '-b', 'main')
  store.initSystem(store.getRepo(local), { mode: 'starter' })
  assert.equal((await previewPublish(store.getRepo(local))).blocked?.reason, 'no-remote')
  writeFileSync(join(root, 'gh/signed-out'), '')
  try { assert.equal((await previewPublish(app)).blocked?.reason, 'signed-out') } finally { rmSync(join(root, 'gh/signed-out')) }
  const bare = join(root, 'only-git'); mkdirSync(bare)
  symlinkSync(execFileSync('which', ['git'], { encoding: 'utf8' }).trim(), join(bare, 'git'))
  const path = process.env.PATH
  process.env.PATH = bare
  try { assert.equal((await previewPublish(app)).blocked?.reason, 'no-gh') } finally { process.env.PATH = path }
})

test('Reject can be undone; Revert drafts the opposite change, which applies like any other', () => {
  const local = join(root, 'revert')
  mkdirSync(local); git(local, 'init', '-q', '-b', 'main')
  const repo = store.getRepo(local)
  store.initSystem(repo, { mode: 'starter' })
  const token = focus.changes[0]
  const one = store.draftProposal(repo, { ...focus, changes: [token] }, 'Declar')
  store.decideProposal(repo, one.id, 'reject')
  assert.equal(store.undoReject(repo, one.id).proposals.find(p => p.id === one.id)?.status, 'pending')
  const before = store.workspace(repo).system.tokens['ring']
  store.decideProposal(repo, one.id, 'apply')
  const revert = store.draftRevert(repo, one.id, 'You')
  assert.equal(revert.revertOf, one.id)
  assert.equal(revert.title, 'Revert: Focus ring in dark')
  assert.equal(store.draftRevert(repo, one.id, 'You').id, revert.id)  // one open revert per change
  store.decideProposal(repo, revert.id, 'apply')
  assert.deepEqual(store.workspace(repo).system.tokens['ring'], before)
  assert.ok(existsSync(join(local, '.declar/system.json')))
})

test('D129: a branch with its own commits, while main moved on, publishes from where it is and takes them along', async () => {
  const path = clone('devapp')
  const dev = store.getRepo(path)
  git(path, 'checkout', '-q', '-b', 'dev')
  writeFileSync(join(path, 'notes.md'), 'dev work\n'); git(path, 'add', 'notes.md'); git(path, 'commit', '-q', '-m', 'Dev work')
  git(other, 'pull', '-q', 'origin', 'main')
  writeFileSync(join(other, 'README.md'), 'moved on\n'); git(other, 'add', 'README.md'); git(other, 'commit', '-q', '-m', 'Main moves'); git(other, 'push', '-q', 'origin', 'main')
  const draft = store.draftProposal(dev, { title: 'Dev change', rationale: 'From dev.', changes: [{ kind: 'guideline', id: 'dev-note', value: { name: 'Dev note', body: 'Written on dev.' } }] }, 'Declar')
  store.decideProposal(dev, draft.id, 'apply')
  const preview = await previewPublish(dev)
  assert.equal(preview.blocked, undefined)
  assert.equal(preview.from, 'dev')
  assert.equal(preview.ahead, 1)
  const result = await publish(dev, { title: preview.title, digest: preview.digest, mode: 'new' })
  const branch = store.workspace(dev).proposals.find(item => item.id === draft.id)!.published!.branch!
  assert.ok(result.number > 0)
  assert.ok(git(remote, 'diff', '--name-only', 'main...' + branch).split('\n').includes('notes.md'))
})

test('D134: Leave them out publishes from main with only the change\u2019s files, and refuses a file the branch also edits', async () => {
  const path = clone('devapp2')
  const dev = store.getRepo(path)
  git(path, 'checkout', '-q', '-b', 'dev')
  writeFileSync(join(path, 'notes.md'), 'dev work\n'); git(path, 'add', 'notes.md'); git(path, 'commit', '-q', '-m', 'Dev work')
  const draft = store.draftProposal(dev, { title: 'Dev change kept apart', rationale: 'From dev.', changes: [{ kind: 'guideline', id: 'dev-apart', value: { name: 'Dev apart', body: 'Written on dev.' } }] }, 'Declar')
  store.decideProposal(dev, draft.id, 'apply')
  const preview = await previewPublish(dev)
  assert.equal(preview.from, 'dev')
  await publish(dev, { title: preview.title, digest: preview.digest, mode: 'new', leaveOut: true })
  const branch = store.workspace(dev).proposals.find(item => item.id === draft.id)!.published!.branch!
  const files = git(remote, 'diff', '--name-only', 'main...' + branch).split('\n')
  assert.ok(!files.includes('notes.md'))
  assert.deepEqual(files, preview.files.map(file => file.path))
  // The change remembers what stayed out, for Declar's words after Publish and for the agent (test round 9, Mo)
  assert.equal(store.workspace(dev).proposals.find(item => item.id === draft.id)?.published?.left?.from, 'dev')
  // A commit on dev that edits the system file too: leaving it out would carry its lines, so Publish says so
  git(path, 'add', '.declar/system.json'); git(path, 'commit', '-q', '-m', 'Dev edits the system')
  const next = store.draftProposal(dev, { title: 'Second dev change', rationale: 'From dev.', changes: [{ kind: 'guideline', id: 'dev-second', value: { name: 'Dev second', body: 'Also on dev.' } }] }, 'Declar')
  store.decideProposal(dev, next.id, 'apply')
  const again = await previewPublish(dev)
  await assert.rejects(publish(dev, { title: again.title, digest: again.digest, mode: 'new', leaveOut: true }), /dev’s commits also edit \.declar\/system\.json/)
})
