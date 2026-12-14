import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { after, test } from 'node:test'

// "Review your app" data layer (design D103, research/app-review-loop.md): baselines, rejections, and commits since a capture
const root = mkdtempSync(join(tmpdir(), 'declar-review-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { captureDir } = await import('../server/capture.ts')
const { pixelsOf } = await import('../server/adopt.ts')
const review = await import('../server/review.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const path = join(root, 'repo')
mkdirSync(path)
const git = (...args: string[]) => execFileSync('git', args, { cwd: path, encoding: 'utf8' }).trim()
git('init', '-b', 'main'); git('config', 'user.email', 't@example.test'); git('config', 'user.name', 'Test')
writeFileSync(join(path, 'a.txt'), '1'); git('add', '.'); git('commit', '-m', 'First')
const repo = store.getRepo(path)

// A 1×1 PNG of one gray: two files with the same gray have the same fingerprint
function png(file: string, gray: number) {
  const chunk = (type: string, body: Buffer) => { const head = Buffer.alloc(8); head.writeUInt32BE(body.length); head.write(type, 4, 'latin1'); return Buffer.concat([head, body, Buffer.alloc(4)]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 0
  writeFileSync(join(captureDir(store.dataPath, repo), file), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.from([0, gray]))), chunk('IEND', Buffer.alloc(0))]))
  return pixelsOf(join(captureDir(store.dataPath, repo), file))!
}
const shot = (gray: number) => ({ path: '/', mode: 'Dark', status: 'done', file: 'p0-dark.png', commit: git('rev-parse', 'HEAD'), pixels: png('p0-dark.png', gray) })

test('a screen has no state until a person approves it, then carries approval while its pixels stay the same', () => {
  const first = shot(10)
  assert.equal(review.reviewState(review.readReview(repo), first), undefined)
  review.approveScreen(repo, first, 'Tom')
  const file = JSON.parse(readFileSync(join(path, review.reviewFile), 'utf8'))
  assert.deepEqual(Object.keys(file.screens[0]), ['path', 'mode', 'approved'])
  assert.equal(file.screens[0].approved.commit, first.commit)
  assert.ok(existsSync(review.baselineFile(repo, first)))
  assert.equal(review.reviewState(review.readReview(repo), shot(10)), 'approved')
  assert.equal(review.reviewState(review.readReview(repo), shot(20)), 'in-review')
})

test('a rejection keeps the baseline and its reason, and a new capture of other pixels is back in review', () => {
  const changed = shot(20)
  assert.throws(() => review.rejectScreen(repo, changed, '  '), /Say why/)
  review.rejectScreen(repo, changed, 'The hero art is too dark', { x: 0.5, y: 0.2 })
  const now = review.readReview(repo)
  assert.equal(review.reviewState(now, changed), 'rejected')
  assert.equal(now.screens[0].rejected!.note, 'The hero art is too dark')
  assert.ok(now.screens[0].approved)
  assert.equal(review.reviewState(now, shot(30)), 'in-review')
  review.approveScreen(repo, shot(30))
  assert.equal(review.readReview(repo).screens[0].rejected, undefined)
})

test('the commits since the last capture are counted and named, newest first', () => {
  const captured = shot(30)
  assert.equal(review.sinceCapture(repo, [captured]), undefined)
  writeFileSync(join(path, 'a.txt'), '2'); git('commit', '-am', 'Make the hero art follow Dark')
  writeFileSync(join(path, 'a.txt'), '3'); git('commit', '-am', 'Second change')
  const since = review.sinceCapture(repo, [captured])!
  assert.equal(since.count, 2)
  assert.deepEqual(since.commits.map(item => item.subject), ['Second change', 'Make the hero art follow Dark'])
  assert.equal(since.commits[0].short, git('rev-parse', '--short=7', 'HEAD'))
  assert.equal(review.sinceCapture(repo, [captured, { ...captured, commit: git('rev-parse', 'HEAD') }]), undefined)
  assert.equal(review.sinceCapture(repo, [{ ...captured, status: 'failed' }]), undefined)
})

test('an applied import approves every capture that has no state yet, and Screens reads each state by capture id', () => {
  const home = { ...shot(30), id: 'p0-dark' }
  const about = { id: 'p1-light', path: '/about', mode: 'Light', status: 'done', file: 'p1-light.png', commit: git('rev-parse', 'HEAD'), pixels: png('p1-light.png', 50) }
  review.rejectScreen(repo, home, 'Too dark')
  review.approveAll(repo, [home, about, { id: 'p2', path: '/x', mode: 'Light', status: 'failed' }])
  const read = review.reviewOf(repo, [home, about])
  assert.deepEqual(read.states, { 'p0-dark': 'rejected', 'p1-light': 'approved' })
  assert.equal(review.readReview(repo).screens.length, 2)
})
