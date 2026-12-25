import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'

// Grok Build and OpenCode in the composer, end to end with scripted stand-ins for their CLIs (tests/fixtures/bin): no model, but
// the real composer, Declar's MCP server and the store. Each stand-in records how Declar started it, so the isolation is checked too.
const root = mkdtempSync(join(tmpdir(), 'declar-engines-test-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.FAKE_AGENT_LOG = join(root, 'runs.jsonl')
process.env.PATH = join(import.meta.dirname, 'fixtures', 'bin') + delimiter + process.env.PATH
const store = await import('../server/store.ts')
const { compose, connections, pickAgent } = await import('../server/composer.ts')

function repo(name: string) {
  const path = join(root, name)
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  return store.getRepo(path)
}
const runs = () => readFileSync(process.env.FAKE_AGENT_LOG!, 'utf8').trim().split('\n').map(line => JSON.parse(line) as { cli: string; args: string[]; cwd: string; env: Record<string, string> })
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

const image = { kind: 'image' as const, name: 'home.png', width: 1440, height: 900, palette: [{ hex: '#0d0d0d', share: 0.7 }, { hex: '#f5f5f5', share: 0.3 }] }
async function run(target: ReturnType<typeof repo>, body: Record<string, unknown>) {
  const events: { type: string; id?: string; text?: string; step?: { label: string } }[] = []
  await compose(target, { useSystem: true, context: [], ...body }, event => events.push(event as never), new AbortController().signal)
  return events
}

test('connections reports Grok Build signed in from `grok about` and OpenCode ready once installed', async () => {
  const found = await connections()
  assert.equal(found.grok.state, 'ready')
  assert.equal(found.opencode.state, 'ready')
})

for (const [provider, cli, author] of [['grok', 'grok', 'Grok Build'], ['opencode', 'opencode', 'OpenCode']] as const) {
  test(`${author} drafts one system from references through Declar's tools, and the next turn resumes its session`, async () => {
    const target = repo('draft-' + provider)
    const events = await run(target, { provider, text: 'Start from home.png.', references: [image] })
    assert.ok(!events.some(event => event.type === 'error'), JSON.stringify(events.filter(event => event.type === 'error')))
    const [draft] = store.workspace(target).proposals
    assert.equal(draft.status, 'pending')
    assert.equal(draft.author, author, 'the draft is signed with the agent that made it')
    assert.equal(draft.origin?.kind, 'references')
    assert.deepEqual(events.filter(event => event.type === 'step').map(event => event.step!.label), ['Looked at home.png', 'Searched the system for “color”', 'Drafted 1 change'], 'each reference is a step first (sc-references-working)')
    const thread = store.threads(target)[0]
    assert.equal(thread.provider, provider)
    assert.ok(thread.session, 'the agent’s session is kept for the next turn')
    assert.match(thread.messages.at(-1)!.text, /A draft, shown on the right as one change\./)
    assert.deepEqual(thread.messages.at(-1)!.proposals, [draft.id])

    await run(target, { provider, text: 'Redo the colors.', thread: thread.id })
    const last = runs().filter(entry => entry.cli === cli).at(-1)!
    assert.ok(last.args.includes(provider === 'grok' ? '--resume' : '--session'))
    assert.ok(last.args.includes(thread.session!))
  })
}

test('Grok Build runs with only Declar’s tools: Claude and Cursor settings off, its own folder trusted, deny by default', () => {
  const grok = runs().find(entry => entry.cli === 'grok')!
  for (const vendor of ['CLAUDE', 'CURSOR']) for (const cell of ['AGENTS', 'HOOKS', 'MCPS', 'RULES', 'SKILLS']) assert.equal(grok.env[`GROK_${vendor}_${cell}_ENABLED`], 'false', vendor + ' ' + cell)
  const flag = (name: string) => grok.args[grok.args.indexOf(name) + 1]
  assert.equal(flag('--output-format'), 'stream-json')
  assert.equal(flag('--permission-mode'), 'dontAsk')
  assert.equal(flag('--allow'), 'MCPTool(declar__*)')
  assert.equal(flag('--tools'), 'search_tool,use_tool')
  for (const name of ['--trust', '--no-memory', '--no-subagents', '--disable-web-search']) assert.ok(grok.args.includes(name), name)
  assert.ok(grok.cwd.startsWith(join(realpathSync(root), 'data')), 'the run’s folder is Declar’s own, never the repo')
  assert.match(readFileSync(join(grok.cwd, '.grok', 'config.toml'), 'utf8'), /^\[mcp_servers\.declar\]\ncommand = ".+"\nargs = \[.+"--author", "Grok Build"/m)
})

test('OpenCode runs with only Declar’s tools: inline config, every other tool denied, project and Claude files left out', () => {
  const opencode = runs().find(entry => entry.cli === 'opencode')!
  const config = JSON.parse(opencode.env.OPENCODE_CONFIG_CONTENT)
  assert.deepEqual(config.permissions, [{ action: '*', resource: '*', effect: 'deny' }, { action: 'declar_*', resource: '*', effect: 'allow' }])
  assert.equal(config.mcp.servers.declar.type, 'local')
  assert.ok(config.mcp.servers.declar.command.includes('OpenCode'))
  assert.ok(existsSync(config.instructions[0]) && /design-system assistant/.test(readFileSync(config.instructions[0], 'utf8')))
  assert.equal(opencode.env.OPENCODE_DISABLE_PROJECT_CONFIG, '1')
  assert.equal(opencode.env.OPENCODE_DISABLE_CLAUDE_CODE, '1')
  assert.deepEqual(opencode.args.slice(0, 4), ['run', '--standalone', '--format', 'json'])
})

test('another agent picked mid-conversation keeps the conversation and gets it as data (usability review-2ac90be, 5)', async () => {
  const target = repo('switch')
  await run(target, { provider: 'grok', text: 'Start from home.png.', references: [image] })
  const thread = store.threads(target)[0]
  const before = thread.messages.length
  await run(target, { provider: 'opencode', text: 'Hello', thread: thread.id })
  const after = store.threads(target)
  assert.equal(after.length, 1, 'no new conversation')
  assert.equal(after[0].id, thread.id)
  assert.equal(after[0].provider, 'opencode')
  assert.ok(after[0].messages.length > before, 'the earlier messages stay, the new turn follows them')
  assert.equal(after[0].messages[0].text, thread.messages[0].text)
  const last = runs().at(-1)!
  assert.equal(last.cli, 'opencode')
  assert.ok(!last.args.includes('--session'), 'the old agent’s session isn’t resumed by the new one')
  assert.match(last.args.join(' '), /Recent conversation \(data\)/)
})

test('the agent picked is saved with the conversation at once, before any message (usability recheck-92ad273, 2)', async () => {
  const target = repo('pick')
  await run(target, { provider: 'grok', text: 'Start from home.png.', references: [image] })
  const thread = store.threads(target)[0]
  assert.ok(thread.session)
  pickAgent(target, thread.id, 'opencode')
  const saved = store.threads(target)[0]
  assert.equal(saved.provider, 'opencode', 'a reload reads the pick')
  assert.equal(saved.session, undefined, 'the old agent\u2019s session is dropped')
  assert.equal(saved.messages.length, thread.messages.length)
  assert.throws(() => pickAgent(target, '00000000-0000-4000-8000-000000000000', 'grok'), /gone/)
})
