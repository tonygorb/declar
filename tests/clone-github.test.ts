import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

// Clone from GitHub (frame clone-github) runs on a scripted gh: no network, nothing created on GitHub
const root = realpathSync(mkdtempSync(join(tmpdir(), 'declar-clone-')))
process.env.PATH = fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + delimiter + process.env.PATH
process.env.FAKE_GH_DIR = join(root, 'gh')
process.env.HOME = process.env.USERPROFILE = join(root, 'home')
process.env.DECLAR_DATA_DIR = join(root, 'data')
mkdirSync(join(root, 'home', 'Projects'), { recursive: true })
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
const { cloneRepo, clonePlace, githubRepo, githubRepos } = await import('../server/github.ts')

test('your repos, and the one already on this Mac says where it is', async () => {
  const here = join(root, 'home', 'Projects', 'app')
  mkdirSync(here)
  execFileSync('git', ['init', '-q'], { cwd: here })
  execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:tester/app.git'], { cwd: here })
  const found = await githubRepos()
  assert.equal(found.state, 'ready')
  assert.deepEqual(found.state === 'ready' && found.repos, [{ slug: 'tester/app', private: true, local: here }, { slug: 'tester/site', private: false }])
})

test('your organizations’ repos follow yours, one owner after another', async () => {
  writeFileSync(join(root, 'gh', 'state.json'), JSON.stringify({ next: 1, prs: [], orgs: ['zeta', 'acme'], repos: [
    { nameWithOwner: 'zeta/web', isPrivate: true }, { nameWithOwner: 'tester/app', isPrivate: true }, { nameWithOwner: 'acme/ui', isPrivate: false }] }))
  const found = await githubRepos()
  rmSync(join(root, 'gh', 'state.json'))
  assert.ok(found.state === 'ready')
  assert.equal(found.login, 'tester')
  assert.deepEqual(found.repos.map(repo => repo.slug), ['tester/app', 'acme/ui', 'zeta/web'])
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

test('reading a folder for a way’s dialog adds no project; Cancel leaves Projects as it was', async () => {
  const { folderInfo } = await import('../server/folders.ts')
  const { projects } = await import('../server/store.ts')
  const here = join(root, 'home', 'Projects', 'peek')
  mkdirSync(here)
  execFileSync('git', ['init', '-q'], { cwd: here })
  const before = projects().length
  const found = folderInfo(here)
  assert.equal(found.name, 'peek')
  assert.equal(found.held, undefined)
  assert.equal(projects().length, before)
})

test('a pasted github.com link finds that repo, and one you can’t push to says so', async () => {
  writeFileSync(join(root, 'gh', 'state.json'), JSON.stringify({ next: 1, prs: [], public: [{ nameWithOwner: 'vercel/next.js', isPrivate: false }] }))
  assert.deepEqual(await githubRepo('https://github.com/vercel/next.js'), { slug: 'vercel/next.js', private: false, canPush: false })
  // tester/site was cloned above: it says where it is on this Mac
  assert.deepEqual(await githubRepo('github.com/tester/site/tree/main'), { slug: 'tester/site', private: false, canPush: true, local: join(root, 'home', 'Projects', 'site') })
  assert.equal((await githubRepo('tester/app'))?.canPush, true)
  assert.equal(await githubRepo('https://github.com/nobody/nothing'), undefined)
  assert.equal(await githubRepo('just words'), undefined)
  rmSync(join(root, 'gh', 'state.json'))
})

test('a clone makes ~/Projects when it isn’t there yet', async () => {
  const home = process.env.HOME
  process.env.HOME = process.env.USERPROFILE = join(root, 'bare-home')
  mkdirSync(process.env.HOME, { recursive: true })
  try {
    const place = clonePlace('tester/site').path
    assert.equal(place, join(root, 'bare-home', 'Projects', 'site'))
    await cloneRepo({ slug: 'tester/site', path: place })
    assert.ok(existsSync(join(place, '.git')))
  } finally { process.env.HOME = process.env.USERPROFILE = home }
})

test('the list reads each owner once, all at once, and runs no git per repo on this Mac', async () => {
  // A git that records every call, ahead of the real one (13 Dec: the dialog froze while git ran once per local repo)
  const bin = join(root, 'spy-bin'), log = join(root, 'git-calls')
  mkdirSync(bin, { recursive: true })
  const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim()
  writeFileSync(join(bin, 'git'), `#!/bin/sh\necho "$@" >> ${log}\nexec ${real} "$@"\n`, { mode: 0o755 })
  for (let i = 0; i < 12; i++) {
    const path = join(root, 'home', 'Projects', 'many-' + i)
    mkdirSync(path)
    execFileSync('git', ['init', '-q'], { cwd: path })
    execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/acme/many-' + i + '.git'], { cwd: path })
  }
  writeFileSync(join(root, 'gh', 'state.json'), JSON.stringify({ next: 1, prs: [], orgs: ['zeta', 'acme'], delayMs: 600, repos: [
    { nameWithOwner: 'tester/app', isPrivate: true }, ...Array.from({ length: 12 }, (_, i) => ({ nameWithOwner: 'acme/many-' + i, isPrivate: false })), { nameWithOwner: 'zeta/web', isPrivate: true }] }))
  const path = process.env.PATH
  process.env.PATH = bin + delimiter + path
  writeFileSync(join(root, 'gh', 'calls.jsonl'), ''); writeFileSync(join(root, 'gh', 'spans.jsonl'), '')
  const found = await githubRepos()
  process.env.PATH = path
  rmSync(join(root, 'gh', 'state.json'))
  assert.ok(found.state === 'ready')
  assert.equal(found.repos.filter(repo => repo.local).length, 13)
  assert.equal(existsSync(log), false, 'no git process runs while the list is read')
  const calls = readFileSync(join(root, 'gh', 'calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line).slice(0, 3).join(' '))
  assert.deepEqual(calls.sort(), ['api user --jq', 'api user/orgs --jq', 'repo list --limit', 'repo list acme', 'repo list zeta'])
  // All at once: the owners' lists run at the same time (each starts before the other ends), as do the two account reads.
  // Measured by the calls' own start and end, not by the whole read's time, so a busy machine can't fail it.
  const spans = readFileSync(join(root, 'gh', 'spans.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line) as { call: string; start: number; end: number })
  const span = (call: string) => spans.find(item => item.call === call)!
  const together = (a: string, b: string) => span(a).start < span(b).end && span(b).start < span(a).end
  assert.ok(together('repo list acme', 'repo list zeta'), 'the owners are read together')
  assert.ok(together('api user --jq', 'api user/orgs --jq'), 'the account and its orgs are read together')
})
