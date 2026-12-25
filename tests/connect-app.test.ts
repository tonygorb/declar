// Connect to an app (D074, D080): move a blank system into its app by a pull request, or keep it separate with the app pinned to
// a version that only an Update pull request moves. A local bare repo stands in for GitHub and the scripted gh for gh.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const root = mkdtempSync(join(tmpdir(), 'declar-connect-app-'))
process.env.HOME = process.env.USERPROFILE = join(root, 'home')
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.FAKE_GH_DIR = join(root, 'gh')
mkdirSync(process.env.HOME, { recursive: true })
const bin = join(root, 'bin')
mkdirSync(bin, { recursive: true })
writeFileSync(join(bin, 'grok'), '#!/bin/sh\nf=.grok/config.toml\nif [ "$2" = add ]; then mkdir -p .grok; printf \'[mcp_servers.%s]\\ncommand = "%s"\\nargs = [\\n    "mcp",\\n    "--repo",\\n    "%s",\\n]\\n\' "$3" "$7" "${10}" >> "$f"; fi\nif [ "$2" = remove ]; then : > "$f"; fi\n')
chmodSync(join(bin, 'grok'), 0o755)
process.env.PATH = bin + delimiter + fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + delimiter + process.env.PATH
const store = await import('../server/store.ts')
const { createBlank } = await import('../server/blank.ts')
const agents = await import('../server/agents.ts')
const home = await import('../server/home.ts')
const cli = fileURLToPath(new URL('../server/cli.ts', import.meta.url))
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const tools = ['search_system', 'read_entry', 'export_system', 'propose_change', 'propose_token_import', 'measure_contrast', 'read_source', 'read_styles']
const ghState = () => JSON.parse(readFileSync(join(root, 'gh/state.json'), 'utf8'))
const setPr = (number: number, state: string) => { const s = ghState(); s.prs.find((p: { number: number }) => p.number === number).state = state; writeFileSync(join(root, 'gh/state.json'), JSON.stringify(s)) }
// An app on "GitHub": a bare remote, and a checkout on main that names github.com as origin
function appOnGithub(name: string) {
  const remote = join(root, name + '.git')
  mkdirSync(remote); git(remote, 'init', '--bare', '-b', 'main')
  const path = join(root, name)
  git(root, 'clone', '-q', remote, path)
  git(path, 'config', 'user.name', 'Test user'); git(path, 'config', 'user.email', 'test@example.invalid')
  git(path, 'checkout', '-q', '-b', 'main')
  writeFileSync(join(path, 'package.json'), '{}\n')
  git(path, 'add', '.'); git(path, 'commit', '-q', '-m', 'Initial'); git(path, 'push', '-q', 'origin', 'main')
  const origin = 'https://github.com/tester/' + name + '.git'
  git(path, 'remote', 'set-url', 'origin', origin); git(path, 'config', 'url.' + remote + '.insteadOf', origin)
  return { path, remote }
}
const color = (id: string, value: string) => ({ title: 'Add ' + id, rationale: 'For the test.', changes: [{ kind: 'token', id, value: { type: 'color', value: { colorSpace: 'srgb', components: [0, 0, Number('0x' + value.slice(5)) / 255] } } }] })
const apply = (repo: ReturnType<typeof store.getRepo>, id: string, value: string) => store.decideProposal(repo, store.draftProposal(repo, color(id, value), 'Declar').id, 'apply')

test('Move it into an app opens one pull request that adds only the system file; closed goes back, merged makes the app the project', async () => {
  const sys = store.getRepo(createBlank({ path: join(root, 'my-system') }).repo.path)
  apply(sys, 'brand', '#112233')
  const studio = appOnGithub('studio')
  assert.equal(home.homeState(sys).standalone, true)
  // Pending changes turn Move in off (design answer, 13 Dec 12:45)
  const waiting = store.draftProposal(sys, color('accent', '#445566'), 'Declar')
  assert.equal(home.homeState(sys).moveOff, 'Apply or reject my-system’s pending changes first.')
  await assert.rejects(home.moveIn(sys, studio.path), /pending changes first/)
  store.decideProposal(sys, waiting.id, 'reject')

  const state = await home.moveIn(sys, studio.path)
  assert.equal(state.moving?.name, 'studio')
  assert.equal(state.moving?.number, 1)
  const branch = git(studio.remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/declar/')
  assert.match(branch, /^declar\/move-my-system-/)
  assert.deepEqual(git(studio.remote, 'diff', '--name-only', 'main', branch).split('\n'), ['.declar/system.json'])
  assert.equal(git(studio.remote, 'show', branch + ':.declar/system.json'), readFileSync(join(sys.path, '.declar/system.json'), 'utf8').trim())
  assert.equal(ghState().prs[0].title, 'Move my-system into studio')
  // Every pull request Declar opens is a draft, as Publish's are (design answer, 13 Dec)
  assert.equal(ghState().prs[0].isDraft, true)
  // Nothing in the app's checkout changes while the pull request is open
  assert.equal(existsSync(join(studio.path, '.declar/system.json')), false)
  assert.equal((await home.homeOf(sys)).moving?.number, 1)
  await assert.rejects(home.moveIn(sys, studio.path), /already open/)

  // Closed without merging: back to not used by an app yet
  setPr(1, 'CLOSED')
  assert.equal((await home.homeOf(sys)).moving, undefined)

  // Again, and merged: the app is the project, with the conversation; the system's folder leaves Projects and stays on disk
  await home.moveIn(sys, studio.path)
  const pr = ghState().prs[1]
  git(studio.remote, 'update-ref', 'refs/heads/main', pr.headRefName)
  setPr(pr.number, 'MERGED')
  const after = await home.homeOf(sys)
  const app = store.getRepo(studio.path)
  assert.equal(after.moved, app.id)
  assert.ok(store.projects().some(p => p.id === app.id))
  assert.ok(!store.projects().some(p => p.id === sys.id))
  assert.ok(existsSync(join(sys.path, '.declar/system.json')))
  assert.ok(store.readSystem(app).system.tokens.brand)
  assert.ok(store.threads(app).flatMap(t => t.messages).some(m => /was merged\. my-system now lives in studio, next to its code\./.test(m.text)))
})

test('Move in needs the app on GitHub', async () => {
  const sys = store.getRepo(createBlank({ path: join(root, 'solo-system') }).repo.path)
  const local = join(root, 'local-app')
  mkdirSync(local); git(local, 'init', '-q', '-b', 'main')
  await assert.rejects(home.moveIn(sys, local), /local-app has no GitHub remote, so Declar can’t open a pull request in it\. Add one as origin, or keep solo-system separate\./)
})

test('Keep it separate pins the app to a version; its agent reads only that version, and Update moves the pin by a pull request', async () => {
  const sys = store.getRepo(createBlank({ path: join(root, 'shared-system') }).repo.path)
  apply(sys, 'brand', '#112233')
  const shop = appOnGithub('shop')
  agents.connectAgent(sys, 'grok', tools, shop.path)
  assert.deepEqual(JSON.parse(readFileSync(join(shop.path, '.declar/link.json'), 'utf8')), { system: sys.path.replace(process.env.HOME!, '~'), version: 2 })
  // Another app connected: Move in is off
  assert.equal(home.homeState(sys).moveOff, 'Move is off: 1 app uses it.')
  apply(sys, 'accent', '#445566')
  const state = home.homeState(sys)
  assert.equal(state.version, 3)
  assert.equal(state.apps[0].pinned, 2)

  // The app's agent, started in the app's folder, reads version 2: no accent yet
  const ask = async (cwd: string) => {
    const client = new Client({ name: 'grok', version: '1.0.0' })
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', '--repo', sys.path], cwd, env: { ...process.env } as Record<string, string> }))
    try { return JSON.parse((await client.callTool({ name: 'search_system', arguments: { query: 'accent' } }) as { content: { text: string }[] }).content[0].text).matches.length } finally { await client.close() }
  }
  assert.equal(await ask(shop.path), 0)
  assert.equal(await ask(sys.path), 1)

  // Update: one pull request that changes only the pin
  await home.updateApp(sys, shop.path)
  const pr = ghState().prs.at(-1)
  assert.equal(pr.title, 'Use shared-system version 3')
  assert.equal(pr.isDraft, true)
  assert.deepEqual(git(shop.remote, 'diff', '--name-only', 'main', pr.headRefName).split('\n'), ['.declar/link.json'])
  assert.equal(JSON.parse(git(shop.remote, 'show', pr.headRefName + ':.declar/link.json')).version, 3)
  assert.equal((await home.homeOf(sys)).apps[0].update?.number, pr.number)
  await assert.rejects(home.updateApp(sys, shop.path), /already open/)
  // Not merged: the app still reads version 2. Closed: Update is offered again, still on 2
  assert.equal(await ask(shop.path), 0)
  setPr(pr.number, 'CLOSED')
  const closed = await home.homeOf(sys)
  assert.equal(closed.apps[0].update, undefined)
  assert.equal(closed.apps[0].pinned, 2)
})

test('Update merged: the app’s checkout takes the new pin; Disconnect removes the pin', async () => {
  const sys = store.getRepo(createBlank({ path: join(root, 'pin-system') }).repo.path)
  const blog = appOnGithub('blog')
  // The pin file is part of the app: committed, as the agent's settings are
  agents.connectAgent(sys, 'grok', tools, blog.path)
  git(blog.path, 'add', '.'); git(blog.path, 'commit', '-q', '-m', 'Connect'); git(blog.path, 'push', '-q', 'origin', 'main')
  apply(sys, 'brand', '#112233')
  await home.updateApp(sys, blog.path)
  const pr = ghState().prs.at(-1)
  git(blog.remote, 'update-ref', 'refs/heads/main', pr.headRefName)
  setPr(pr.number, 'MERGED')
  const merged = await home.homeOf(sys)
  assert.equal(merged.apps[0].update, undefined)
  assert.equal(merged.apps[0].pinned, 2)
  agents.disconnectAgent(sys, 'grok', tools, blog.path)
  assert.equal(existsSync(join(blog.path, '.declar/link.json')), false)
})

test('Keep it separate writes only the link file and Declar says so; no remote turns Move off; own system asks; linked twice says so (16 Dec 16:10, 16:25)', async () => {
  const sys = store.getRepo(createBlank({ path: join(root, 'linked-system') }).repo.path)
  const studio = join(root, 'apps', 'studio'); mkdirSync(studio, { recursive: true }); git(studio, 'init', '-q', '-b', 'main')
  // No GitHub remote: Move is off for this app (sc-connect-app-noremote)
  assert.deepEqual(await home.appCheck(sys, studio), { noRemote: true, ownSystem: false, linked: false })
  const thread = store.threads(sys)[0]?.id
  home.keepSeparate(sys, studio, thread)
  // Only .declar/link.json is written in the app, and no agent's settings (agents are global, D106)
  assert.deepEqual(JSON.parse(readFileSync(join(studio, '.declar/link.json'), 'utf8')), { system: sys.path.replace(process.env.HOME!, '~'), version: 1 })
  assert.equal(git(studio, 'status', '--porcelain', '--untracked-files=all'), '?? .declar/link.json')
  const said = store.threads(sys).find(t => t.messages.some(m => m.text.startsWith('Linked studio')))!.messages.at(-1)!
  assert.equal(said.text, 'Linked studio to linked-system, version 1. I wrote .declar/link.json in studio; commit it so the link travels with the repo.')
  assert.deepEqual(home.homeState(sys).apps.map(a => [a.name, a.agent, a.pinned]), [['studio', undefined, 1]])
  // The same app again: already uses it (sc-connect-app-cases)
  assert.equal((await home.appCheck(sys, studio)).linked, true)
  assert.throws(() => home.keepSeparate(sys, studio, thread), /^Error: studio already uses linked-system\.$/)
  // An app with its own system asks first; Connect anyway links it and leaves its system file as it is
  const own = join(root, 'own-app'); mkdirSync(join(own, '.declar'), { recursive: true }); git(own, 'init', '-q', '-b', 'main'); writeFileSync(join(own, '.declar/system.json'), '{}\n')
  assert.equal((await home.appCheck(sys, own)).ownSystem, true)
  assert.throws(() => home.keepSeparate(sys, own, thread), /own-app has its own system\./)
  home.keepSeparate(sys, own, thread, true)
  assert.equal(readFileSync(join(own, '.declar/system.json'), 'utf8'), '{}\n')
  // Disconnect removes the link file and nothing else
  agents.unlinkApp(sys, studio)
  assert.ok(!existsSync(join(studio, '.declar/link.json')))
  assert.deepEqual(home.homeState(sys).apps.map(a => a.name), ['own-app'])
})
