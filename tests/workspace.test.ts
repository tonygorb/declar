import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const root = mkdtempSync(join(tmpdir(), 'declar-test-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { serve } = await import('../server/http.ts')
const { previewPublish, publish } = await import('../server/publish.ts')

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
function repo(name: string) {
  const path = join(root, name)
  mkdirSync(path)
  git(path, 'init', '-b', 'main')
  return store.getRepo(path)
}
const draft = { title: 'Set button guidance', rationale: 'Clarify button actions.', changes: [{ kind: 'guideline', id: 'button-guidance', value: { name: 'Button guidance', body: 'Use visible button labels.' } }] }
after(() => rmSync(root, { recursive: true, force: true }))

test('workspaces isolate drafts, reject stale edits, and persist applied and rejected proposals', () => {
  const a = repo('one')
  const b = repo('two')
  store.initSystem(a, { mode: 'starter' })
  store.initSystem(b, { mode: 'blank' })
  const first = store.draftProposal(a, draft, 'Tester')
  const second = store.draftProposal(a, { ...draft, title: 'Alternative' }, 'Tester')
  assert.equal(store.workspace(b).proposals.length, 0)
  assert.equal(store.decideProposal(a, first.id, 'apply').system.guidelines['button-guidance'].name, 'Button guidance')
  assert.throws(() => store.decideProposal(a, second.id, 'apply'), /changed since/)
  assert.equal(store.decideProposal(a, second.id, 'reject').proposals[0].status, 'rejected')
})

test('loopback HTTP loads a workspace and denies foreign origins', async () => {
  const a = repo('http')
  const app = await serve(a, 0, false)
  try {
    const boot = await fetch(app.url + '/api/boot').then(r => r.json())
    assert.equal(boot.current.id, a.id)
    const initial = await fetch(app.url + '/api/workspace/' + a.id).then(r => r.json())
    assert.equal(initial.initialized, false)
    const request = await fetch(app.url + '/api/profile', { method: 'POST', headers: { Origin: 'https://example.invalid', 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(request.status, 403)
  } finally { app.close() }
})

test('external MCP can search, read and draft without applying changes', async () => {
  const a = repo('mcp')
  store.initSystem(a, { mode: 'starter' })
  const client = new Client({ name: 'declar-test', version: '0.1.0' })
  const transport = new StdioClientTransport({
    command: process.execPath, args: [resolve('server/cli.ts'), 'mcp', '--repo', a.path],
    env: { DECLAR_DATA_DIR: process.env.DECLAR_DATA_DIR! }
  })
  await client.connect(transport)
  try {
    const catalog = await client.listTools()
    assert.deepEqual(catalog.tools.map(tool => tool.name), ['search_system', 'read_entry', 'export_system', 'propose_change', 'measure_contrast', 'read_source', 'propose_token_import', 'read_styles', 'read_code_only', 'make_color_tokens', 'list_changes', 'revise_change', 'run_check', 'read_hand_written'])
    // An outside agent is told when to reach for Declar without being asked (agentic validation 17 Dec)
    assert.match(client.getInstructions() ?? '', /whenever a task touches UI/)
    const lookup = await client.callTool({ name: 'search_system', arguments: { query: 'button' } })
    assert.match(JSON.stringify(lookup), /button/)
    const proposal = await client.callTool({ name: 'propose_change', arguments: draft })
    assert.match(JSON.stringify(proposal), /pending/)
    assert.equal(store.workspace(a).proposals[0].title, draft.title)
    assert.equal(store.workspace(a).system.guidelines['button-guidance'], undefined)
    // It sees its draft waiting, revises it in place (one change, revised), and can't revise someone else's
    const id = JSON.parse((proposal as { content: { text: string }[] }).content[0].text).id
    const listed = JSON.parse((await client.callTool({ name: 'list_changes', arguments: {} }) as { content: { text: string }[] }).content[0].text)
    assert.equal(listed.changes[0].id, id)
    const revised = await client.callTool({ name: 'revise_change', arguments: { ...draft, id, rationale: 'Revised.' } })
    assert.match(JSON.stringify(revised), /pending/)
    assert.equal(store.workspace(a).proposals.filter(p => p.status === 'pending').length, 1)
    assert.equal(store.workspace(a).proposals[0].rationale, 'Revised.')
    const other = store.draftProposal(a, draft, 'Tom')
    const refused = await client.callTool({ name: 'revise_change', arguments: { ...draft, id: other.id } }) as { isError?: boolean; content: { text: string }[] }
    assert.ok(refused.isError && /Tom/.test(refused.content[0].text))
    const check = JSON.parse((await client.callTool({ name: 'run_check', arguments: {} }) as { content: { text: string }[] }).content[0].text)
    assert.equal(typeof check.total, 'number')
  } finally { await client.close() }
  // The move-in tools are Declar's own agent's only (it passes --author); an outside agent never sees them
  const own = new Client({ name: 'declar-test', version: '0.1.0' })
  await own.connect(new StdioClientTransport({ command: process.execPath, args: [resolve('server/cli.ts'), 'mcp', '--repo', a.path, '--author', 'Declar'], env: { DECLAR_DATA_DIR: process.env.DECLAR_DATA_DIR! } }))
  try {
    const names = (await own.listTools()).tools.map(tool => tool.name)
    assert.ok(['propose_pairs', 'read_rename_uses', 'propose_rename_edits'].every(name => names.includes(name)))
  } finally { await own.close() }
})

test('GitHub retry uses the pushed branch without touching unrelated staged edits', { skip: process.platform === 'win32' && 'its stand-in is a Mac and Linux shell script' }, async () => {
  const a = repo('publish')
  const remote = join(root, 'remote.git')
  mkdirSync(remote)
  git(remote, 'init', '--bare', '-b', 'main')
  git(a.path, 'config', 'user.name', 'Test user')
  git(a.path, 'config', 'user.email', 'test@example.invalid')
  writeFileSync(join(a.path, 'other.txt'), 'original')
  git(a.path, 'add', 'other.txt')
  git(a.path, 'commit', '-m', 'Initial commit')
  const origin = 'https://github.com/declar-fixture/test.git'
  git(a.path, 'remote', 'add', 'origin', origin)
  git(a.path, 'config', 'url.' + remote + '.insteadOf', origin)
  git(a.path, 'push', 'origin', 'main')
  writeFileSync(join(a.path, 'other.txt'), 'unrelated staged edit')
  git(a.path, 'add', 'other.txt')
  store.initSystem(a, { mode: 'starter' })
  const fixtures = join(root, 'bin')
  mkdirSync(fixtures)
  const priorPath = process.env.PATH
  // git remote get-url expands insteadOf. Present the public origin to Declar while using a local transport fixture.
  writeFileSync(join(fixtures, 'git'), '#!/bin/sh\ncase "$*" in "remote get-url origin"|"remote get-url --push origin") printf "%s\\n" "' + origin + '";; *) exec "$DECLAR_TEST_GIT" "$@";; esac\n', { mode: 0o755 })
  const failOnce = join(root, 'fail-once')
  writeFileSync(join(fixtures, 'gh'), '#!/bin/sh\ncase "$1 $2" in "api user") printf "tester\\n";; "repo view") printf "main\\n";; "pr list") :;; "pr create") if [ ! -e "$DECLAR_TEST_FAIL" ]; then touch "$DECLAR_TEST_FAIL"; exit 1; fi; printf "https://github.com/declar-fixture/test/pull/1\\n";; *) exit 1;; esac\n', { mode: 0o755 })
  process.env.DECLAR_TEST_GIT = execFileSync('which', ['git'], { encoding: 'utf8' }).trim()
  process.env.DECLAR_TEST_FAIL = failOnce
  process.env.PATH = fixtures + delimiter + priorPath
  try {
    const head = git(a.path, 'rev-parse', 'HEAD')
    const preview = await previewPublish(a)
    assert.equal(preview.blocked, undefined)
    assert.deepEqual(preview.files.map(file => file.path), [store.systemFile])
    await assert.rejects(publish(a, { title: 'Starter system', digest: preview.digest, mode: 'new' }), /pull request wasn’t created/)
    const retry = await previewPublish(a)
    assert.match((await publish(a, { title: 'Starter system', digest: retry.digest, mode: 'new' })).url, /pull\/1$/)
    const branches = git(remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/declar/')
    assert.equal(branches.split('\n').length, 1)
    assert.equal(git(remote, 'diff', '--name-only', 'main', branches), store.systemFile)
    assert.equal(git(a.path, 'rev-parse', 'HEAD'), head)
    assert.equal(git(a.path, 'diff', '--cached', '--name-only'), 'other.txt')
    assert.equal(readFileSync(join(a.path, 'other.txt'), 'utf8'), 'unrelated staged edit')
  } finally { process.env.PATH = priorPath }
})

test('composer stops a run and preserves the original prompt for retry', { skip: process.platform === 'win32' && 'its stand-in is a Mac and Linux shell script' }, async () => {
  const a = repo('composer')
  store.initSystem(a, { mode: 'starter' })
  const { compose, stopRun } = await import('../server/composer.ts')
  const bin = join(root, 'slow-bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 })
  const priorPath = process.env.PATH
  process.env.PATH = bin + delimiter + priorPath
  const seen: string[] = []
  try {
    await compose(a, { provider: 'claude', text: 'Find the button.' }, event => {
      seen.push(event.type)
      if (event.type === 'thread' && event.thread.messages.length === 1) setTimeout(() => stopRun(a, event.thread.id), 100)
    }, AbortSignal.timeout(3000))
    assert.deepEqual(seen, ['thread', 'error', 'thread'])
    const [thread] = store.threads(a)
    assert.equal(thread.messages[0].text, 'Find the button.')
    assert.equal(thread.messages[1].text, 'Stopped.')
    assert.equal(thread.messages[1].error, true)
  } finally { process.env.PATH = priorPath }
})

test('search_system returns import names and a catalog when nothing matches', async () => {
  const { summarize } = await import('../server/tools.ts')
  const { searchSystem } = await import('../shared/system.ts')
  const { starterSystem } = await import('../shared/starter.ts')
  const input = searchSystem(starterSystem, 'text field', 'component')[0]
  assert.deepEqual({ ...summarize(starterSystem, input) }, { id: 'input', kind: 'component', name: 'Text input', part: 'Components', state: 'in-system', import: 'TextInput', source: 'src/ui.tsx', description: starterSystem.components.input.description, example: '<TextInput label="Workspace name" />' })
  const shadow = summarize(starterSystem, searchSystem(starterSystem, 'card shadow', 'token')[0])
  assert.equal((shadow as { css?: string }).css, 'var(--elev-card)')
  // D118's agent entry: the part of the standard and the state
  assert.deepEqual([(shadow as { part?: string }).part, (shadow as { state?: string }).state], ['Elevation', 'in-system'])
})
