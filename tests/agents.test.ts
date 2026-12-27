import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

// A fake home and data folder, and a fake `codex` that edits $CODEX_HOME/config.toml the way `codex mcp add` does
const root = mkdtempSync(join(tmpdir(), 'declar-agents-'))
process.env.HOME = process.env.USERPROFILE = join(root, 'home')
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.CODEX_HOME = join(root, 'home', '.codex')
const bin = join(root, 'bin')
mkdirSync(bin, { recursive: true }); mkdirSync(process.env.CODEX_HOME, { recursive: true })
writeFileSync(join(bin, 'codex'), `#!/bin/sh
f="$CODEX_HOME/config.toml"
if [ "$2" = add ] && [ -n "$8" ]; then printf '[mcp_servers.%s]\\ncommand = "%s"\\nargs = ["mcp", "--repo", "%s"]\\n' "$3" "$5" "$8" >> "$f"
elif [ "$2" = add ]; then printf '[mcp_servers.%s]\\ncommand = "%s"\\nargs = ["mcp"]\\n' "$3" "$5" >> "$f"; fi
if [ "$2" = remove ]; then : > "$f"; fi
`)
chmodSync(join(bin, 'codex'), 0o755)
// The stand-in claude and grok (tests/fixtures/bin) write their settings under this fake home, never a real one (D106)
process.env.PATH = join(process.env.HOME, '.local', 'bin') + delimiter + bin + delimiter + fileURLToPath(new URL('./fixtures/bin', import.meta.url)) + delimiter + process.env.PATH
const store = await import('../server/store.ts')
const agents = await import('../server/agents.ts')
const cli = fileURLToPath(new URL('../server/cli.ts', import.meta.url))
const tools = ['search_system', 'read_entry', 'export_system', 'propose_change', 'propose_token_import', 'measure_contrast', 'read_source', 'read_styles', 'read_code_only', 'make_color_tokens', 'list_changes', 'revise_change', 'run_check', 'read_hand_written']

const path = join(root, 'app')
mkdirSync(path)
execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
const repo = store.getRepo(path)
store.initSystem(repo, { mode: 'starter' })
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))
const state = (id: string) => agents.agentsStatus(repo, tools).agents.find(agent => agent.id === id)!

test('the declar command is a script with this Node’s absolute path', { skip: process.platform === 'win32' && 'Windows writes its own command, tried in platform.test.ts' }, () => {
  assert.equal(agents.commandState().installed, false)
  agents.installCommand()
  const script = readFileSync(agents.commandPath(), 'utf8')
  assert.match(script, new RegExp('exec "' + process.execPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"'))
  assert.ok(script.includes(cli))
  assert.ok(statSync(agents.commandPath()).mode & 0o111)
  assert.equal(agents.commandState().installed, true)
})

test('Connect runs grok mcp add in its user scope, for every project (D106), and Disconnect takes it out', { skip: process.platform === 'win32' && 'Windows writes its own command, tried in platform.test.ts' }, () => {
  assert.equal(state('grok').state, 'off')
  assert.equal(state('grok').how, 'Adds Declar to Grok Build, for every project')
  assert.equal(state('grok').manual, 'grok mcp add declar \\\n  -- ~/.local/bin/declar mcp')
  const plan = state('grok').steps.at(-1)!
  assert.ok(plan.kind === 'run' && plan.command === 'grok mcp add declar -- ~/.local/bin/declar mcp')
  assert.equal(agents.connectAgent(repo, 'grok', tools).agents.find(a => a.id === 'grok')!.state, 'waiting')
  const file = join(process.env.HOME!, '.grok', 'config.toml')
  assert.match(readFileSync(file, 'utf8'), /\[mcp_servers\.declar\][\s\S]*"mcp",\s*\]/)
  assert.doesNotMatch(readFileSync(file, 'utf8'), /--repo/)
  assert.equal(existsSync(join(path, '.grok')), false, 'nothing is written into the repo')
  agents.disconnectAgent(repo, 'grok', tools)
  assert.equal(state('grok').state, 'off')
})

test('an outside agent’s call connects it, and its proposal is a pending change by that agent', async () => {
  agents.connectAgent(repo, 'grok', tools)
  assert.equal(state('grok').state, 'waiting')
  const client = new Client({ name: 'grok', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', '--repo', path], env: { ...process.env } as Record<string, string> }))
  try {
    const listed = await client.listTools()
    assert.deepEqual(listed.tools.map(tool => tool.name).sort(), [...tools].sort())
    const id = Object.keys(store.workspace(repo).system.tokens)[0]
    await client.callTool({ name: 'search_system', arguments: { query: 'primary' } })
    await client.callTool({ name: 'read_entry', arguments: { id, kind: 'token' } })
    const made = await client.callTool({ name: 'propose_change', arguments: { title: 'Add a note', rationale: 'Say what buttons do.', changes: [{ kind: 'guideline', id: 'note', value: { name: 'Note', body: 'Label every button.' } }] } })
    assert.ok(!made.isError)
    const [proposal] = store.workspace(repo).proposals
    assert.equal(proposal.status, 'pending')
    assert.equal(proposal.author, 'Grok Build')
    assert.deepEqual(proposal.origin, { kind: 'agent', agent: 'Grok Build', calls: ['searched the system', 'read ' + id] })
    // It can't apply or publish: no tool does, and the system is unchanged
    assert.equal(store.workspace(repo).system.guidelines.note, undefined)
  } finally { await client.close() }
  const now = state('grok')
  assert.equal(now.state, 'connected')
  assert.equal(now.last?.tool, 'propose_change')
  assert.equal(now.recent, 3)
  assert.equal(agents.agentsOverview(tools).length, 0, 'Settings lists projects Declar has opened')
  store.rememberRepo(repo)
  assert.deepEqual(agents.agentsOverview(tools).map(row => [row.id, row.projects[0].state]), [['grok', 'connected']])
  // Another agent's calls count for that agent only
  agents.disconnectAgent(repo, 'grok', tools)
  assert.equal(state('grok').state, 'off')
})

test('a first search with no query lists the system, as its description says: Claude Code leaves an empty one out', async () => {
  const client = new Client({ name: 'any-agent', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', '--repo', path], env: { ...process.env } as Record<string, string> }))
  try {
    const search = (await client.listTools()).tools.find(tool => tool.name === 'search_system')!
    assert.ok(!search.inputSchema.required?.includes('query'), 'the schema an agent reads says query can be left out')
    const read = async (args?: Record<string, unknown>) => {
      const answer = await client.callTool({ name: 'search_system', ...(args ? { arguments: args } : {}) }) as { isError?: boolean; content: { text: string }[] }
      assert.ok(!answer.isError, answer.content[0].text)
      return JSON.parse(answer.content[0].text)
    }
    assert.deepEqual(await read({}), await read({ query: '' }))
    assert.deepEqual(await read({ kind: 'token' }), await read({ query: '', kind: 'token' }))
    assert.ok((await read({})).matches.length > 0)
  } finally { await client.close() }
})

test('Declar’s own conversation is not an outside agent', async () => {
  const client = new Client({ name: 'claude-code', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', '--repo', path, '--author', 'Claude Code'], env: { ...process.env } as Record<string, string> }))
  try { await client.callTool({ name: 'search_system', arguments: { query: 'x' } }) } finally { await client.close() }
  assert.equal(state('claude-code').recent, 0)
})

test('Claude Code and Codex get Declar in their user settings, each as its own tool writes it, and no repo is touched (D106)', { skip: process.platform === 'win32' && 'Windows writes its own command, tried in platform.test.ts' }, () => {
  assert.equal(agents.connectAgent(repo, 'claude-code', tools).agents[0].state, 'waiting')
  const claude = JSON.parse(readFileSync(join(process.env.HOME!, '.claude.json'), 'utf8')).mcpServers.declar
  // The script's full path: an agent opened from the Dock has no ~/.local/bin in its PATH, so a bare `declar` never starts
  const script = join(process.env.HOME!, '.local', 'bin', 'declar')
  assert.equal(claude.command, script)
  assert.deepEqual(claude.args, ['mcp'])
  assert.equal(state('claude-code').how, 'Start a new chat in Claude Code, then ask it about your system')
  assert.equal(existsSync(join(path, '.mcp.json')), false)
  assert.equal(state('claude-code').manual, 'claude mcp add declar --scope user \\\n  -- ~/.local/bin/declar mcp')
  // Codex has one global entry, with no --repo: it reads the folder Codex works in (D083)
  assert.equal(state('codex').manual, 'codex mcp add declar \\\n  -- ~/.local/bin/declar mcp')
  const codexStep = state('codex').steps.at(-1)!
  assert.ok(codexStep.kind === 'run' && codexStep.command === 'codex mcp add declar -- ~/.local/bin/declar mcp')
  assert.equal(agents.connectAgent(repo, 'codex', tools).agents.find(a => a.id === 'codex')!.state, 'waiting')
  // Codex asks before every MCP call: Connect approves Declar's read-only tools; proposing still asks (card 17 Dec 11:52)
  const codexConfig = readFileSync(join(process.env.CODEX_HOME!, 'config.toml'), 'utf8')
  assert.ok(codexConfig.startsWith('[mcp_servers.declar]\ncommand = "' + script + '"\nargs = ["mcp"]\n\n[mcp_servers.declar.tools.search_system]\napproval_mode = "approve"\n'))
  assert.deepEqual([...codexConfig.matchAll(/\[mcp_servers\.declar\.tools\.(\w+)\]/g)].map(m => m[1]), agents.readOnlyTools)
  assert.ok(!/propose_change|revise_change|propose_token_import/.test(codexConfig))
  agents.disconnectAgent(repo, 'codex', tools)
  assert.equal(state('codex').state, 'off')
  assert.ok(!readFileSync(join(process.env.CODEX_HOME!, 'config.toml'), 'utf8').includes('mcp_servers.declar'), 'its approvals go with it')
  agents.disconnectAgent(repo, 'claude-code', tools)
  assert.equal(JSON.parse(readFileSync(join(process.env.HOME!, '.claude.json'), 'utf8')).mcpServers.declar, undefined)
  assert.equal(state('claude-code').state, 'off')
})

test('the AGENTS.md line is a change you review; Declar never writes the file itself', () => {
  assert.equal(state('grok').state, 'off')
  assert.equal(agents.agentsStatus(repo, tools).agentsMd.state, 'none')
  assert.throws(() => agents.draftAgentsLine(repo), /no AGENTS\.md/)
  writeFileSync(join(path, 'AGENTS.md'), '# Agents\n\n- Run the tests.\n')
  assert.equal(agents.agentsStatus(repo, tools).agentsMd.state, 'offer')
  const { id } = agents.draftAgentsLine(repo)
  assert.equal(readFileSync(join(path, 'AGENTS.md'), 'utf8'), '# Agents\n\n- Run the tests.\n', 'drafting writes nothing')
  assert.deepEqual(agents.agentsStatus(repo, tools).agentsMd, { state: 'drafted', proposal: id })
  assert.equal(agents.draftAgentsLine(repo).id, id, 'a second ask returns the waiting change')
  store.decideProposal(repo, id, 'apply')
  const text = readFileSync(join(path, 'AGENTS.md'), 'utf8')
  assert.match(text, /- Run the tests\.\n- Use Declar’s MCP server/)
  assert.ok(text.endsWith('.\n'), 'the file still ends with a newline')
  assert.equal(agents.agentsStatus(repo, tools).agentsMd.state, 'has')
})

// D083: `declar mcp` with no --repo, run by Codex's one global entry, serves the folder the agent works in
async function callIn(cwd: string, name = 'search_system', input: Record<string, unknown> = { query: 'color' }) {
  const client = new Client({ name: 'codex-mcp-client', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp'], cwd, env: { ...process.env } as Record<string, string> }))
  try { return { ...await client.callTool({ name, arguments: input }) as { isError?: boolean; content: { text: string }[] }, told: client.getInstructions() ?? '' } } finally { await client.close() }
}

test('declar mcp with no --repo serves the system of the folder it runs in, from any folder inside the repo', async () => {
  mkdirSync(join(path, 'src', 'deep'), { recursive: true })
  for (const at of [path, join(path, 'src', 'deep')]) {
    const result = await callIn(at)
    assert.ok(!result.isError, result.content[0].text)
  }
  assert.equal(agents.servedFrom(realpathSync(join(path, 'src'))).hasOwnProperty('repo'), true)
})

test('declar mcp with no --repo says plainly when the folder has no system, naming the folder', async () => {
  const bare = join(root, 'bare'); mkdirSync(bare)
  execFileSync('git', ['init', '-b', 'main'], { cwd: bare, stdio: 'ignore' })
  const result = await callIn(bare)
  assert.equal(result.isError, true)
  assert.match(result.content[0].text, /^There’s no Declar system in .*bare yet\. Once the person has said yes to starting one, draft it with propose_change\.$/)
  const loose = join(root, 'loose'); mkdirSync(loose)
  assert.match((await callIn(loose)).content[0].text, /^Declar has nothing to read in .*loose: it isn’t in a Git repo\.$/)
})

test('a folder without Git gets the same offer, and git init in the same chat is enough to draft', async () => {
  const app = join(root, 'no-git'); mkdirSync(app)
  const client = new Client({ name: 'codex-mcp-client', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp'], cwd: app, env: { ...process.env } as Record<string, string> }))
  try {
    const told = client.getInstructions() ?? ''
    for (const word of ['Before you build any UI here', 'Want me to start a design system in Declar?', 'End your turn with that question', 'build nothing until they answer', 'If they say no', 'isn’t about UI']) assert.ok(told.slice(0, 512).includes(word), word)
    // Codex shows its agent about 250 characters: the question and the stop must be whole in them, wherever the folder is
    assert.ok(told.slice(0, 235).includes('End your turn with that question'))
    assert.match(told, /After a yes: first list what this folder holds.* If it is empty or holds only this app, run git init in it\./)
    const draft = async () => await client.callTool({ name: 'propose_change', arguments: firstDraft('No Git') }) as { isError?: boolean; content: { text: string }[] }
    const before = await draft()
    assert.equal(before.isError, true)
    assert.match(before.content[0].text, /it isn’t in a Git repo\.$/)
    execFileSync('git', ['init', '-b', 'main'], { cwd: app, stdio: 'ignore' })
    const after = await draft()
    assert.ok(!after.isError, after.content[0].text)
    assert.equal(store.proposalsOf(store.getRepo(app))[0].title, 'No Git')
    const reads = async () => await client.callTool({ name: 'search_system', arguments: { query: 'brand' } }) as { isError?: boolean; content: { text: string }[] }
    assert.match((await reads()).content[0].text, /“No Git” is the first one, and it is waiting for the person’s review\./)
    // The person applies it, and the same chat goes on with the system
    store.decideProposal(store.getRepo(app), store.proposalsOf(store.getRepo(app))[0].id, 'apply')
    const read = await reads()
    assert.ok(!read.isError, read.content[0].text)
    assert.match(read.content[0].text, /color\.brand/)
  } finally { await client.close() }
})

test('Git never starts in a folder that holds more than this app', async () => {
  const home = join(root, 'shared-home'), at = (...names: string[]) => { const path = join(home, ...names); mkdirSync(path, { recursive: true }); return path }
  const shared = (path: string) => agents.sharedFolder(path, home)
  at(); assert.ok(shared(home)); assert.ok(shared(root)); assert.ok(shared(resolve('/')))
  assert.ok(shared(at('Projects'))); assert.ok(shared(at('Desktop')))
  // Its own: empty, an app with folders and packages of its own, plain files
  assert.ok(!shared(at('Projects', 'new-app')))
  const app = at('Projects', 'app'); writeFileSync(join(app, 'package.json'), '{}'); at('Projects', 'app', 'src'); writeFileSync(join(at('Projects', 'app', 'web'), 'package.json'), '{}')
  assert.ok(!shared(app))
  // Not its own: it holds a repo, an app, or is a folder inside an app
  const clients = at('clients'); at('clients', 'one', '.git'); assert.ok(shared(clients))
  const mixed = at('mixed'); writeFileSync(join(at('mixed', 'shop'), 'package.json'), '{}'); assert.ok(shared(mixed))
  assert.ok(shared(join(app, 'src')))
  // The agent is told so, and nothing is drafted there even after a git init
  const client = new Client({ name: 'claude-code', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp'], cwd: mixed, env: { ...process.env } as Record<string, string> }))
  try {
    const told = client.getInstructions() ?? ''
    assert.match(told, /After a yes: never run git init in this folder, because it holds more than this app\./)
    assert.doesNotMatch(told, /run git init in it\./)
    execFileSync('git', ['init', '-b', 'main'], { cwd: mixed, stdio: 'ignore' })
    const drafted = await client.callTool({ name: 'propose_change', arguments: firstDraft('Mixed') }) as { isError?: boolean; content: { text: string }[] }
    assert.equal(drafted.isError, true)
    assert.match(drafted.content[0].text, /start a new chat in a folder of the app’s own\.$/)
    assert.equal(store.proposalsOf(store.getRepo(mixed)).length, 0)
  } finally { await client.close() }
  // A .git that Git can't read is never a reason to start one
  const broken = at('broken'); at('broken', '.git')
  assert.deepEqual(Object.keys(agents.servedFrom(broken)), ['reason'])
})

const firstDraft = (title = 'Pawly’s colors') => ({ title, rationale: 'The first system.', changes: [{ kind: 'token', id: 'color.brand', value: { type: 'color', value: { colorSpace: 'srgb', components: [0.9, 0.4, 0.2] } } }] })
test('a connected agent drafts the first system in a repo with none, and the person applies it (D155)', async () => {
  const app = join(root, 'pawly'); mkdirSync(app)
  execFileSync('git', ['init', '-b', 'main'], { cwd: app, stdio: 'ignore' })
  const repo = store.getRepo(app)
  // Not one of the person's projects: the agent offers once when UI work starts, and what it needs for that comes first
  const { told } = await callIn(app)
  for (const word of ['Before you build any UI here', 'ask the person once', 'Want me to start a design system in Declar?', 'End your turn with that question', 'build nothing until they answer', 'If they say no', 'isn’t about UI']) assert.ok(told.slice(0, 512).includes(word), word)
  store.rememberRepo(repo)
  const drafted = await callIn(app, 'propose_change', firstDraft())
  assert.ok(!drafted.isError, drafted.content[0].text)
  assert.match(drafted.told, /pawly yet\. The person has this folder in Declar, so when a task touches UI, draft its design system first\./)
  assert.equal(existsSync(join(app, '.declar')), false, 'nothing is written into the app before Apply')
  const [item] = store.proposalsOf(repo)
  assert.equal(item.origin?.kind, 'agent')
  // A second first draft could never be applied, so the agent revises the one that waits
  const second = await callIn(app, 'propose_change', firstDraft('Pawly’s type'))
  assert.equal(second.isError, true)
  assert.match(second.content[0].text, /^Not drafted\. “Pawly’s colors” is already waiting .* revise_change/)
  const revised = await callIn(app, 'revise_change', { id: item.id, ...firstDraft('Pawly’s colors and sizes') })
  assert.ok(!revised.isError, revised.content[0].text)
  store.decideProposal(repo, item.id, 'apply')
  assert.ok(existsSync(join(app, '.declar', 'system.json')))
  const { isStandalone } = await import('../server/home.ts')
  assert.equal(isStandalone(repo), false, 'an app’s own folder is the app’s, even with only the system in it')
  const after = await callIn(app)
  assert.ok(!after.isError)
  assert.match(after.told, /^Declar holds this repo’s design system/)
})

test('an agent points to Import from code when the app already holds styles, until the person rejects the import (D155)', async () => {
  const app = join(root, 'styled'); mkdirSync(app)
  execFileSync('git', ['init', '-b', 'main'], { cwd: app, stdio: 'ignore' })
  writeFileSync(join(app, 'app.css'), ':root {\n  --color-brand: #e4572e;\n  --color-ink: #111111;\n}\n')
  const repo = store.getRepo(app)
  const refused = await callIn(app, 'propose_change', firstDraft())
  assert.equal(refused.isError, true)
  assert.match(refused.content[0].text, /^Not drafted\. app\.css already holds this app’s styles\. .*Import from code/)
  assert.equal(store.proposalsOf(repo).length, 0)
  store.decideProposal(repo, store.draftProposal(repo, firstDraft('Import'), 'Declar').id, 'reject')
  assert.ok(!(await callIn(app, 'propose_change', firstDraft())).isError)
})

test('a folder whose .declar/link.json pins a system reads that system at the pinned version (D080)', () => {
  const app = join(root, 'pinned'); mkdirSync(join(app, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-b', 'main'], { cwd: app, stdio: 'ignore' })
  writeFileSync(join(app, '.declar', 'link.json'), agents.pinText(repo, 3))
  // A link.json alone (a clone can carry one) reads nothing: the system must have connected this folder itself
  const unlinked = agents.servedFrom(realpathSync(app))
  assert.ok('reason' in unlinked && /hasn’t connected this folder/.test(unlinked.reason))
  agents.connectAgent(repo, 'codex', tools, app)
  writeFileSync(join(app, '.declar', 'link.json'), agents.pinText(repo, 3))
  const served = agents.servedFrom(realpathSync(app))
  assert.ok('repo' in served && served.repo.path === repo.path && served.pin === 3)
  agents.disconnectAgent(repo, 'codex', tools, app)
  mkdirSync(join(app, '.declar'), { recursive: true })
  writeFileSync(join(app, '.declar', 'link.json'), JSON.stringify({ system: join(root, 'gone'), version: 1 }))
  const missing = agents.servedFrom(realpathSync(app))
  assert.ok('reason' in missing && /can’t find it there/.test(missing.reason))
})

test('an old Codex entry pinned to one repo asks to be set up again by hand (D083)', { skip: process.platform === 'win32' && 'Windows writes its own command, tried in platform.test.ts' }, () => {
  const file = join(process.env.CODEX_HOME!, 'config.toml')
  writeFileSync(file, '[mcp_servers.declar]\ncommand = "declar"\nargs = ["mcp", "--repo", "' + join(process.env.HOME!, 'old') + '"]\n')
  const codex = state('codex')
  assert.equal(codex.configured, false)
  assert.equal(codex.other, 'Set up for ~/old only. Set it up again so it reads the folder Codex works in.')
  assert.equal(codex.manual, 'codex mcp add declar \\\n  -- ~/.local/bin/declar mcp')
  writeFileSync(file, '')
})

test('Outside agents lists Claude Desktop under Claude Code and OpenCode after Grok Build (4.10)', () => {
  assert.deepEqual(agents.agentsStatus(undefined, tools).agents.map(a => a.name), ['Claude Code', 'Claude Desktop', 'Codex', 'Grok Build', 'OpenCode'])
  assert.equal(agents.agentOf('claude-ai'), 'claude-desktop')
  assert.equal(agents.agentOf('claude-code'), 'claude-code')
  assert.equal(agents.agentOf('opencode'), 'opencode')
})

test('Claude Desktop: Connect merges Declar, by the declar script’s absolute path, into its config; Disconnect cuts out only that (16 Dec 16:35)', { skip: process.platform === 'win32' && 'Windows writes its own command, tried in platform.test.ts' }, () => {
  const file = agents.desktopConfig()
  const before = '{\n  "globalShortcut": "Alt+Space",\n  "mcpServers": {\n    "notes": { "command": "/usr/local/bin/notes", "args": [] }\n  }\n}\n'
  mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, before)
  try {
    const off = agents.agentsStatus(undefined, tools).agents.find(a => a.id === 'claude-desktop')!
    assert.equal(off.how, 'Adds Declar to Claude Desktop, for every chat')
    assert.equal(off.lang, 'json')
    assert.equal(off.label, 'Or add this to ' + file.replace(process.env.HOME!, '~'))
    assert.deepEqual(JSON.parse(off.manual), { mcpServers: { declar: { command: join(process.env.HOME!, '.local', 'bin', 'declar'), args: ['mcp'] } } })
    const waiting = agents.connectAgent(undefined, 'claude-desktop', tools).agents.find(a => a.id === 'claude-desktop')!
    assert.equal(waiting.state, 'waiting')
    // It reads its config only at launch (sc-connect-claude-desktop)
    assert.equal(waiting.how, 'Quit and reopen Claude Desktop, then ask it about your system')
    const after = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(after.globalShortcut, 'Alt+Space')
    assert.deepEqual(after.mcpServers.notes, { command: '/usr/local/bin/notes', args: [] })
    assert.deepEqual(after.mcpServers.declar, { command: join(process.env.HOME!, '.local', 'bin', 'declar'), args: ['mcp'] })
    assert.ok(existsSync(join(process.env.HOME!, '.local', 'bin', 'declar')), 'the script it names is installed')
    agents.disconnectAgent(undefined, 'claude-desktop', tools)
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), JSON.parse(before))
    assert.equal(agents.agentsStatus(undefined, tools).agents.find(a => a.id === 'claude-desktop')!.state, 'off')
    // A read-only file: the same failure line as the others
    chmodSync(file, 0o444)
    assert.throws(() => agents.connectAgent(undefined, 'claude-desktop', tools), { message: 'Couldn’t add Declar to ' + file.replace(process.env.HOME!, '~') + ': the file is read-only.' })
  } finally { chmodSync(file, 0o644); rmSync(join(process.env.HOME!, 'Library'), { recursive: true, force: true }) }
})

test('OpenCode: Connect runs opencode mcp add --global; Disconnect cuts Declar’s entry out of its settings, comments and all else kept', { skip: process.platform === 'win32' && 'Windows writes its own command, tried in platform.test.ts' }, () => {
  const off = agents.agentsStatus(undefined, tools).agents.find(a => a.id === 'opencode')!
  assert.equal(off.how, 'Adds Declar to OpenCode, for every project')
  assert.equal(off.manual, 'opencode mcp add declar --global \\\n  -- ~/.local/bin/declar mcp')
  assert.equal(agents.connectAgent(undefined, 'opencode', tools).agents.find(a => a.id === 'opencode')!.state, 'waiting')
  const file = join(process.env.HOME!, '.config', 'opencode', 'opencode.json')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).mcp.servers.declar, { type: 'local', command: [join(process.env.HOME!, '.local', 'bin', 'declar'), 'mcp'] })
  agents.disconnectAgent(undefined, 'opencode', tools)
  assert.equal(agents.agentsStatus(undefined, tools).agents.find(a => a.id === 'opencode')!.state, 'off')
  // Settings with comments (opencode.jsonc): only Declar's entry goes
  rmSync(file)
  const jsonc = join(process.env.HOME!, '.config', 'opencode', 'opencode.jsonc')
  const own = '{\n  // my servers\n  "mcp": {\n    "servers": {\n      "notes": { "type": "local", "command": ["notes"] },\n      "declar": { "type": "local", "command": ["declar", "mcp"] }, /* Declar */\n    },\n  },\n}\n'
  writeFileSync(jsonc, own)
  assert.equal(agents.agentsStatus(undefined, tools).agents.find(a => a.id === 'opencode')!.state, 'waiting')
  agents.disconnectAgent(undefined, 'opencode', tools)
  assert.equal(readFileSync(jsonc, 'utf8'), '{\n  // my servers\n  "mcp": {\n    "servers": {\n      "notes": { "type": "local", "command": ["notes"] }, /* Declar */\n    },\n  },\n}\n')
  rmSync(join(process.env.HOME!, '.config', 'opencode'), { recursive: true })
})

test('a settings file Declar can’t write fails before anything is written, in the words the design draws (sc-connect-agent-cases)', { skip: process.platform === 'win32' && 'Windows writes its own command, tried in platform.test.ts' }, () => {
  const file = join(process.env.HOME!, '.claude.json')
  writeFileSync(file, '{}\n'); chmodSync(file, 0o444)
  try {
    assert.throws(() => agents.connectAgent(repo, 'claude-code', tools), { message: 'Couldn’t add Declar to ~/.claude.json: the file is read-only.' })
    assert.equal(readFileSync(file, 'utf8'), '{}\n', 'nothing half-written')
  } finally { chmodSync(file, 0o644); rmSync(file) }
})

test('In an app’s folder (Connect an app), Disconnect cuts out only Declar’s entry: every other entry stays byte for byte; a file that held only Declar goes', () => {
  const mcp = join(path, '.mcp.json')
  // Hand-formatted on purpose: odd spacing, a one-line entry, a key after mcpServers, a string with braces and a quote
  const others = `{
  "mcpServers": {
    "figma":   { "command": "figma-mcp", "args": ["--port","3845"] },
    "declar": {
      "command": "declar",
      "args": ["mcp", "--repo", "."]
    },
    "notes": {"command": "notes", "env": {"X": "a } \\" {"}}
  },
  "other": true
}
`
  writeFileSync(mcp, others)
  agents.disconnectAgent(repo, 'claude-code', tools, path)
  assert.equal(readFileSync(mcp, 'utf8'), others.replace(`
    "declar": {
      "command": "declar",
      "args": ["mcp", "--repo", "."]
    },`, ''))
  // Declar first, and Declar last
  writeFileSync(mcp, '{"mcpServers":{"declar":{"command":"declar"},"a":{"command":"a"}}}')
  agents.disconnectAgent(repo, 'claude-code', tools, path)
  assert.equal(readFileSync(mcp, 'utf8'), '{"mcpServers":{"a":{"command":"a"}}}')
  writeFileSync(mcp, '{"mcpServers":{"a":{"command":"a"}, "declar":{"command":"declar"}}}')
  agents.disconnectAgent(repo, 'claude-code', tools, path)
  assert.equal(readFileSync(mcp, 'utf8'), '{"mcpServers":{"a":{"command":"a"}}}')
  // Only Declar: the file goes
  writeFileSync(mcp, '{\n  "mcpServers": {\n    "declar": { "command": "declar" }\n  }\n}\n')
  agents.disconnectAgent(repo, 'claude-code', tools, path)
  assert.equal(existsSync(mcp), false)

  const grok = join(path, '.grok', 'config.toml')
  mkdirSync(join(path, '.grok'), { recursive: true })
  const before = '# my settings\n[mcp_servers.figma]\ncommand = "figma"\n\n'
  const ours = '[mcp_servers.declar]\ncommand = "declar"\nargs = [\n    "mcp",\n    "--repo",\n    ".",\n]\nenabled = true\n\n[mcp_servers.declar.env]\nA = "1"\n'
  const after = '[mcp_servers.notes]\ncommand = "notes"\n'
  writeFileSync(grok, before + ours + after)
  agents.disconnectAgent(repo, 'grok', tools, path)
  assert.equal(readFileSync(grok, 'utf8'), before + after)
  writeFileSync(grok, ours)
  agents.disconnectAgent(repo, 'grok', tools, path)
  assert.equal(existsSync(grok), false)
})
