// Journey sims round 1 (20 Dec, Decided overnight): an app whose system didn't come from Import from code has no import run, so
// Preview's Capture screens starts one that only captures: its own conversation, the same ask, nothing read again.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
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

// Test round 9 (Vera): Declar closed while it captured again, and Screens said "Finding your pages" for good
test('A capture a closed Declar left behind ends, and the screens there were come back; another open Declar’s is left alone', () => {
  const repo = store.getRepo(join(root, 'app'))
  const shown = [{ id: 'p0-light', name: 'Home', path: '/', mode: 'Light', status: 'done' as const, file: 'p0-light.png' }]
  const left = { ...adopt.importRun(repo)!, status: 'capturing' as const, captures: [], held: shown }
  store.writeData(repo, 'import.json', { ...left, pid: process.ppid })
  assert.equal(adopt.importRun(repo)!.status, 'capturing')
  // A program that got the number since: the run it left is old
  store.writeData(repo, 'import.json', { ...left, pid: process.ppid })
  const old = new Date(Date.now() - 30 * 60_000)
  utimesSync(join(root, 'data', 'workspaces', repo.id, 'import.json'), old, old)
  assert.equal(adopt.importRun(repo)!.status, 'stopped')
  // The number of a process that has ended
  const ended = Number(execFileSync(process.execPath, ['-p', 'process.pid']).toString())
  store.writeData(repo, 'import.json', { ...left, pid: ended })
  const run = adopt.importRun(repo)!
  assert.equal(run.status, 'stopped')
  assert.deepEqual(run.captures, shown)
  assert.match(run.summary, /Declar closed before it finished\. The screens from before are still here\.$/)
  assert.equal(adopt.importRun(repo)!.steps.length, run.steps.length)
})

test('Capture again pressed twice still asks to run the app, and an address where nothing answered isn’t opened again', () => {
  const repo = store.getRepo(join(root, 'app'))
  const base = { ...adopt.importRun(repo)!, status: 'done' as const, url: 'http://127.0.0.1:9/', finished: new Date().toISOString() }
  delete (base as { pid?: number }).pid
  store.writeData(repo, 'import.json', { ...base, steps: [{ text: 'Started npm run dev, as you allowed', value: ':9' }] })
  assert.deepEqual([adopt.captureAgain(repo).status, adopt.importRun(repo)!.ask], ['asking', 'run'])
  assert.deepEqual([adopt.captureAgain(repo).status, adopt.importRun(repo)!.ask], ['asking', 'run'])
  store.writeData(repo, 'import.json', { ...base, steps: [{ text: 'Using http://127.0.0.1:9, as you asked', value: ':9' }, { text: 'Couldn’t capture the pages', value: 'nothing answers at 127.0.0.1:9', bad: true }] })
  assert.deepEqual([adopt.captureAgain(repo).status, adopt.importRun(repo)!.ask], ['asking', 'run'])
})
