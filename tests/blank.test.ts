import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, realpathSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'

// Start blank (D056): a system in its own folder, then an app's agent pointed at it. A fake home keeps the declar command out of ~.
const root = mkdtempSync(join(tmpdir(), 'declar-blank-'))
process.env.HOME = process.env.USERPROFILE = join(root, 'home')
process.env.DECLAR_DATA_DIR = join(root, 'data')
mkdirSync(process.env.HOME, { recursive: true })
// A fake `grok` that writes ./.grok/config.toml the way `grok mcp add --scope project` does
const bin = join(root, 'bin')
mkdirSync(bin, { recursive: true })
writeFileSync(join(bin, 'grok'), '#!/bin/sh\nf=.grok/config.toml\nif [ "$2" = add ]; then mkdir -p .grok; printf \'[mcp_servers.%s]\\ncommand = "%s"\\nargs = [\\n    "mcp",\\n    "--repo",\\n    "%s",\\n]\\n\' "$3" "$7" "${10}" >> "$f"; fi\nif [ "$2" = remove ]; then : > "$f"; fi\n')
chmodSync(join(bin, 'grok'), 0o755)
process.env.PATH = bin + delimiter + process.env.PATH
const { createBlank, createFolder } = await import('../server/blank.ts')
const agents = await import('../server/agents.ts')
const { threads } = await import('../server/store.ts')
after(() => rmSync(root, { recursive: true, force: true }))

test('A blank system gets its own Git folder, an empty system and Declar’s first turn', () => {
  const made = createBlank({ path: join(root, 'my-system') })
  assert.equal(made.initialized, true)
  assert.ok(existsSync(join(made.repo.path, '.git')))
  assert.deepEqual(Object.keys(made.system.tokens), [])
  const [first] = threads(made.repo)
  assert.match(first.messages[0].text, /^my-system is empty\./)
  assert.deepEqual(first.messages[0].next?.map(n => n.action), ['references', 'add-token:color', 'connect-app'])
  assert.throws(() => createBlank({ path: join(root, 'my-system') }), /already has files/)
})

test('An app connects to the system: its settings go in the app, pointing at the system, and it can move or leave', { skip: process.platform === 'win32' && 'its stand-in is a Mac and Linux shell script' }, () => {
  const system = createBlank({ path: join(root, 'kit') }).repo
  const app = join(root, 'studio')
  mkdirSync(join(app, '.declar'), { recursive: true }); writeFileSync(join(app, '.declar', 'system.json'), '{}')
  assert.equal(agents.agentsStatus(system, [], app).app?.ownSystem, true)
  const on = agents.connectAgent(system, 'grok', [], app)
  assert.equal(on.agents.find(a => a.id === 'grok')?.state, 'waiting')
  assert.ok(readFileSync(join(app, '.grok', 'config.toml'), 'utf8').includes('"' + system.path + '"'))
  assert.deepEqual(on.apps.map(a => [a.name, a.agent, a.found]), [['studio', 'grok', true]])
  const moved = join(root, 'studio-2')
  renameSync(app, moved)
  assert.equal(agents.agentsStatus(system, []).apps[0].found, false)
  assert.equal(agents.moveApp(system, app, moved, []).apps[0].found, true)
  const off = agents.disconnectAgent(system, 'grok', [], moved)
  assert.equal(off.apps.length, 0)
  assert.equal(existsSync(join(moved, '.grok', 'config.toml')), false)
})

test('Start from references drafts into a new folder: Git, no system yet, and no first turn', () => {
  const repo = createFolder({ path: join(root, 'home', 'Projects', 'refs') })
  assert.equal(repo.name, 'refs')
  assert.ok(existsSync(join(repo.path, '.git')))
  assert.ok(!existsSync(join(repo.path, '.declar')))
  assert.equal(threads(repo).length, 0)
  assert.throws(() => createFolder({ path: join(root, 'home', 'Projects', 'refs') }), /already has files/)
})

test('Start blank makes ~/Projects when it isn’t there yet (first-run stress test, 13 Dec)', () => {
  const home = process.env.HOME
  process.env.HOME = process.env.USERPROFILE = join(root, 'bare-home')
  mkdirSync(process.env.HOME, { recursive: true })
  try {
    assert.ok(!existsSync(join(process.env.HOME, 'Projects')))
    const made = createBlank({})
    assert.equal(made.repo.path, join(realpathSync.native(process.env.HOME), 'Projects', 'my-system'))
    assert.ok(existsSync(join(process.env.HOME, 'Projects')))
  } finally { process.env.HOME = process.env.USERPROFILE = home }
})

test('Start blank in an app’s own empty folder is the app’s: Use it in the agent, never Connect to an app (D155)', async () => {
  const { homeState } = await import('../server/home.ts'), { blankTurn } = await import('../shared/workspace.ts')
  const { getRepo, initSystem } = await import('../server/store.ts')
  const path = join(root, 'pawly')
  mkdirSync(path); execFileSync('git', ['init', '--quiet'], { cwd: path })
  const repo = getRepo(path)
  initSystem(repo, { mode: 'blank', name: 'pawly' })
  assert.deepEqual([homeState(repo).standalone, homeState(repo).outside], [false, false])
  const steps = (...rest: [boolean, { config?: string } | undefined, undefined, string | undefined]) => blankTurn('pawly', ...rest).next?.map(n => n.label)
  assert.deepEqual(steps(true, undefined, undefined, 'Claude Code'), ['Start from references', 'Add tokens', 'Use it in Claude Code'])
  assert.deepEqual(steps(true, undefined, undefined, undefined), ['Start from references', 'Add tokens'])
  assert.deepEqual(steps(true, {}, undefined, 'Claude Code'), ['Start from references', 'Add tokens'])
  assert.deepEqual(steps(false, undefined, undefined, 'Claude Code'), ['Start from references', 'Add tokens', 'Connect to an app'])
  // A folder Declar made for a system alone, and a clone that holds only a system, still meet their app
  assert.equal(homeState(getRepo(createBlank({ path: join(root, 'kit-2') }).repo.path)).standalone, true)
  const clone = join(root, 'cloned-kit')
  mkdirSync(join(clone, '.declar'), { recursive: true }); execFileSync('git', ['init', '--quiet'], { cwd: clone })
  writeFileSync(join(clone, '.declar', 'system.json'), readFileSync(join(path, '.declar', 'system.json')))
  assert.equal(homeState(getRepo(clone)).standalone, true)
})
