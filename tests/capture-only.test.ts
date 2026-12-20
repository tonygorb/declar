// Journey sims round 1 (20 Dec, Decided overnight): an app whose system didn't come from Import from code has no import run, so
// Preview's Capture screens starts one that only captures: its own conversation, the same ask, nothing read again.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-capture-only-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const adopt = await import('../server/adopt.ts')
after(() => rmSync(root, { recursive: true, force: true }))

test('Capture screens on an app with no import run asks first in its own conversation, and proposes nothing', () => {
  const path = join(root, 'app')
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', path])
  writeFileSync(join(path, 'package.json'), JSON.stringify({ scripts: { dev: 'vite' } }))
  mkdirSync(join(path, 'node_modules'))
  writeFileSync(join(path, '.declar/system.json'), readFileSync(new URL('../.declar/system.json', import.meta.url)))
  const repo = store.getRepo(path)
  assert.equal(store.workspace(repo).app, true)
  assert.equal(adopt.importRun(repo) ?? undefined, undefined)
  const before = store.workspace(repo).proposals.length
  const run = adopt.captureAgain(repo)
  assert.equal(run.status, 'asking')
  assert.equal(run.ask, 'run')
  assert.equal(run.recapture, undefined)
  assert.equal(run.proposal, undefined)
  assert.equal(store.threads(repo).find(thread => thread.id === run.thread)?.title, 'Capture your screens')
  assert.equal(store.workspace(repo).proposals.length, before)
})

test('a folder no dev script runs is not an app, so Preview keeps the sample', () => {
  const path = join(root, 'plain')
  mkdirSync(join(path, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-q', path])
  writeFileSync(join(path, '.declar/system.json'), readFileSync(new URL('../.declar/system.json', import.meta.url)))
  assert.equal(store.workspace(store.getRepo(path)).app, undefined)
})
