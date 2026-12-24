import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

// Rejections are worked first (design D103, sc-review-redo, sc-review-rejected; design answer 14 Dec 09:20): the draft is captured in
// a preview copy of the app, the screen is back In review, and a redo that couldn't run leaves it Rejected with the reason
const root = mkdtempSync(join(tmpdir(), 'declar-redo-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { captureDir, browser } = await import('../server/capture.ts')
const { importRun, update } = await import('../server/adopt.ts')
const review = await import('../server/review.ts')
const redo = await import('../server/redo.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const path = join(root, 'app')
mkdirSync(join(path, 'node_modules', 'left-pad'), { recursive: true })
const git = (...args: string[]) => execFileSync('git', args, { cwd: path, encoding: 'utf8' }).trim()
git('init', '-b', 'main'); git('config', 'user.email', 't@example.test'); git('config', 'user.name', 'Test')
// A dev script that listens on PORT and prints its address, as Vite and Next do
writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'app', scripts: { dev: 'node serve.mjs' } }))
writeFileSync(join(path, 'serve.mjs'), `import { createServer } from 'node:http'; import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
mkdirSync('node_modules/.vite', { recursive: true }); writeFileSync('node_modules/.vite/cache', 'x')
createServer((q, s) => { s.setHeader('content-type', q.url.endsWith('.css') ? 'text/css' : 'text/html'); s.end(readFileSync(q.url.endsWith('.css') ? 'styles.css' : 'index.html')) }).listen(process.env.PORT, () => console.log('ready at http://localhost:' + process.env.PORT + '/'))`)
writeFileSync(join(path, 'index.html'), '<!doctype html><link rel="stylesheet" href="/styles.css"><div class="card">Surface</div>')
writeFileSync(join(path, 'styles.css'), 'body { margin: 0; background: #fff }\n.card { width: 400px; height: 200px; background: #fff }\n')
writeFileSync(join(path, '.gitignore'), 'node_modules\n')
git('add', '.'); git('commit', '-m', 'First')
const repo = store.getRepo(path)
store.initSystem(repo, { mode: 'blank', name: 'App' })
const capture = { id: 'p0-light', name: 'Home', path: '/', mode: 'Light', status: 'done' as const, file: 'p0-light.png' }
store.writeData(repo, 'import.json', { thread: 't', started: new Date().toISOString(), status: 'done', steps: [], folder: path, captures: [capture], questions: [], changes: [], source: { file: 'styles.css', kind: 'css', tokens: 0, colors: 0, modes: [] } })

test('the draft is captured in a preview copy: the app is untouched and nothing is written into its node_modules', async t => {
  try { await (await browser(repo)).close() } catch (error) { t.skip('no Chrome, Edge or Playwright browser here: ' + String((error as Error).cause).replace(/\s+/g, ' ').slice(0, 900)); return }
  const proposal = store.draftProposal(repo, { title: 'Surface card stands apart', rationale: 'The card gets a darker fill.', changes: [{ kind: 'code', id: 'styles.css', value: { edits: [{ line: 2, before: '.card { width: 400px; height: 200px; background: #fff }', after: '.card { width: 400px; height: 200px; background: #304ee2 }' }] } }] }, 'agent')
  const shot = await redo.previewDraft(repo, importRun(repo)!, capture, proposal, new AbortController().signal)
  assert.match(readFileSync(join(path, 'styles.css'), 'utf8'), /background: #fff }/)  // the app is unchanged until Approve
  assert.deepEqual(readdirSync(join(path, 'node_modules')), ['left-pad'])  // the dev server's cache landed in the copy
  assert.ok(existsSync(join(captureDir(store.dataPath, repo), shot.file)) && shot.pixels)
  assert.equal(git('worktree', 'list').split('\n').length, 1)  // the copy is gone
  assert.ok(!readdirSync(join(store.dataPath, 'runtime')).some(name => name.startsWith('preview-')))
  assert.ok(!lstatSync(join(path, 'node_modules')).isSymbolicLink())
})

test('a pending redo puts a rejected screen back In review; a failed one keeps it Rejected with the reason and Try again', () => {
  const file = join(captureDir(store.dataPath, repo), 'p0-light.png')
  writeFileSync(file, readFileSync(join(captureDir(store.dataPath, repo), 'redo-p0-light.png')))
  const shot = { ...capture, pixels: 'a'.repeat(64) }
  review.approveScreen(repo, { ...shot, pixels: 'b'.repeat(64) })
  review.rejectScreen(repo, shot, 'The card disappears into the background.', { x: 0.2, y: 0.1 })
  const pending = store.draftProposal(repo, { title: 'Card', rationale: 'Darker.', changes: [{ kind: 'code', id: 'styles.css', value: { edits: [{ line: 1, before: 'body { margin: 0; background: #fff }', after: 'body { margin: 0; background: #eee }' }] } }] }, 'agent')
  assert.equal(review.reviewOf(repo, [{ ...shot, redo: { proposal: pending.id } }], [pending.id]).states[shot.id], 'in-review')
  assert.equal(review.reviewOf(repo, [{ ...shot, redo: { proposal: pending.id } }], []).states[shot.id], 'rejected')  // its draft was rejected or applied
  const rejected = review.reviewOf(repo, [{ ...shot, redo: { failed: 'Claude Code needs you to sign in' } }], [pending.id])
  assert.equal(rejected.states[shot.id], 'rejected')
  assert.deepEqual(rejected.notes[shot.id].spot, { x: 0.2, y: 0.1 })
  const answer = { text: 'partial', next: undefined, error: true, proposals: ['x'] } as Parameters<typeof redo.failRedo>[2]
  redo.failRedo(repo, shot.id, answer, 'Claude Code needs you to sign in.\nRun claude')
  assert.equal(answer.text, 'I couldn’t redo Home: Claude Code needs you to sign in. Sign in and try again, or fix it in your code and capture again.')
  assert.equal(answer.bare, true)  // the reply alone, no run line (sc-review-rejected)
  assert.deepEqual(answer.next, [{ icon: 'arrow-counter-clockwise', label: 'Try again', action: 'redo:p0-light' }])
  assert.equal(importRun(repo)!.captures[0].redo?.failed, 'Claude Code needs you to sign in')
  // What changes: the line above, the line it replaces, its new line, the line below
  assert.deepEqual(redo.draftFiles(repo, store.proposalsOf(repo).find(item => item.title === 'Surface card stands apart')!)[0], { path: 'styles.css', added: 1, removed: 1, note: 'line 2 · Surface card stands apart', lines: [
    { a: 1, b: 1, mark: ' ', text: 'body { margin: 0; background: #fff }' },
    { a: 2, mark: '-', text: '.card { width: 400px; height: 200px; background: #fff }' },
    { b: 2, mark: '+', text: '.card { width: 400px; height: 200px; background: #304ee2 }' }] })
  update(repo, shot.id, { redo: undefined })
})

test('Add screen keeps the page as a path and refuses one already on Screens or an address that is not a page', async () => {
  const { addScreen } = await import('../server/adopt.ts')
  store.writeData(repo, 'import.json', { ...importRun(repo)!, url: 'http://localhost:4370/' })
  assert.throws(() => addScreen(repo, 'http://localhost:9999/'), /already on Screens/)  // "/" in Light: Home, whatever the port
  assert.throws(() => addScreen(repo, 'mailto:someone'), /Enter the page’s address, like http:\/\/localhost:4370\/settings/)
})

test('the redo reply says "Fixing your rejection first." once, never sends the person to Changes, and says the app is unchanged', () => {
  assert.equal(redo.redoReply('Fixing your rejection first. Fixing your rejection first. I drafted one line in app.css. Review it in Changes.', true),
    'Fixing your rejection first. I drafted one line in app.css. I captured it in a copy of your app, so your app is unchanged until you approve.')
  assert.equal(redo.redoReply('Fixing your rejection first. I drafted one line.', false), 'Fixing your rejection first. I drafted one line.')
})

test('D104: a page with no baseline is New; an approved page the capture did not reach is Not found, once every page is captured', () => {
  const pixels = 'a'.repeat(64)
  writeFileSync(join(path, '.declar', 'review.json'), JSON.stringify({ version: 1, screens: [
    { path: '/', mode: 'Light', approved: { pixels, at: '2026-12-14T00:00:00Z' } },
    { path: '/old-page', mode: 'Light', approved: { pixels, at: '2026-12-14T00:00:00Z' } },
    { path: '/old-page', mode: 'Dark', approved: { pixels, at: '2026-12-14T00:00:00Z' } }] }))
  const captures = [{ id: 'p0-light', path: '/', mode: 'Light', status: 'done', pixels }, { id: 'p1-light', path: '/new', mode: 'Light', status: 'done', pixels: 'b'.repeat(64) }]
  const info = review.reviewOf({ path }, captures)
  assert.deepEqual(info.states, { 'p0-light': 'approved', 'p1-light': 'new' })
  assert.deepEqual(info.gone, [{ path: '/old-page', mode: 'Light', name: 'Old page' }, { path: '/old-page', mode: 'Dark', name: 'Old page, Dark' }])
  assert.deepEqual(review.reviewOf({ path }, [...captures, { id: 'p2-light', path: '/x', mode: 'Light', status: 'waiting' }]).gone, [])
})

test('Approve all keeps every In review and New capture as the baseline and drops the Not found screens; Rejected stays', () => {
  const pixels = 'a'.repeat(64)
  writeFileSync(join(path, '.declar', 'review.json'), JSON.stringify({ version: 1, screens: [
    { path: '/', mode: 'Light', approved: { pixels: 'b'.repeat(64), at: '2026-12-14T00:00:00Z' } },
    { path: '/about', mode: 'Light', rejected: { pixels, at: '2026-12-14T00:00:00Z', note: 'Too small.' } },
    { path: '/old-page', mode: 'Light', approved: { pixels, at: '2026-12-14T00:00:00Z' } }] }))
  const captures = [{ ...capture, pixels }, { ...capture, id: 'p1-light', path: '/about', pixels }, { ...capture, id: 'p2-light', path: '/new', pixels }]
  review.approveWaiting(repo, captures)
  const after = review.reviewOf(repo, captures)
  assert.deepEqual(after.states, { 'p0-light': 'approved', 'p1-light': 'rejected', 'p2-light': 'approved' })
  assert.deepEqual(after.gone, [])
})

test('the redo answer ends with its two captions (design answer 14 Dec 13:25); none, and the captions are the mode alone', () => {
  assert.deepEqual(redo.captionsOf('Fixing your rejection first. I drafted one line.\nBefore: the Surface card blends in · After: the Surface card stands apart.'),
    { text: 'Fixing your rejection first. I drafted one line.', before: 'the Surface card blends in', after: 'the Surface card stands apart' })
  assert.deepEqual(redo.captionsOf('Fixing your rejection first. I drafted one line.'), { text: 'Fixing your rejection first. I drafted one line.' })
  assert.match(redo.redoBrief({ name: 'Home', path: '/', mode: 'Dark' } as never, 'Too dark.'), /Before: .* · After: /)
})

test('Remove from Screens takes the page off in every mode with no confirm; Undo puts it back as it was (sc-app-screen-menu)', async () => {
  const { removeScreen, restoreScreen } = await import('../server/adopt.ts')
  const before = importRun(repo)!
  const first = before.captures[0]
  store.writeData(repo, 'import.json', { ...before, captures: [...before.captures, { ...first, id: 'p0-dark', name: first.name + ', Dark', mode: 'Dark' }] })
  const { name, path: page, run } = removeScreen(repo, 'p0-dark')
  assert.equal(name, first.name)
  assert.ok(!run.captures.some(c => c.path === page))
  assert.equal(run.removed?.[0].captures.length, 2)
  assert.equal(restoreScreen(repo, page).captures.filter(c => c.path === page).length, 2)
  assert.equal(importRun(repo)!.removed?.length, 0)
  store.writeData(repo, 'import.json', before)
})
