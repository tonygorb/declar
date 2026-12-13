import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

// A fake home and data folder, and a fake `codex` that edits $CODEX_HOME/config.toml the way `codex mcp add` does
const root = mkdtempSync(join(tmpdir(), 'declar-agents-'))
process.env.HOME = join(root, 'home')
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.CODEX_HOME = join(root, 'home', '.codex')
const bin = join(root, 'bin')
mkdirSync(bin, { recursive: true }); mkdirSync(process.env.CODEX_HOME, { recursive: true })
writeFileSync(join(bin, 'codex'), `#!/bin/sh
f="$CODEX_HOME/config.toml"
if [ "$2" = add ]; then printf '[mcp_servers.%s]\\ncommand = "%s"\\nargs = ["mcp", "--repo", "%s"]\\n' "$3" "$5" "$8" >> "$f"; fi
if [ "$2" = remove ]; then : > "$f"; fi
`)
chmodSync(join(bin, 'codex'), 0o755)
// A fake `grok` that writes ./.grok/config.toml the way `grok mcp add --scope project` does (one value a line)
writeFileSync(join(bin, 'grok'), `#!/bin/sh
f=.grok/config.toml
if [ "$2" = add ]; then mkdir -p .grok; printf '[mcp_servers.%s]\\ncommand = "%s"\\nargs = [\\n    "mcp",\\n    "--repo",\\n    "%s",\\n]\\nenabled = true\\n' "$3" "$7" "\${10}" >> "$f"; fi
if [ "$2" = remove ]; then : > "$f"; fi
`)
chmodSync(join(bin, 'grok'), 0o755)
process.env.PATH = bin + ':' + process.env.PATH
const store = await import('../server/store.ts')
const agents = await import('../server/agents.ts')
const cli = fileURLToPath(new URL('../server/cli.ts', import.meta.url))
const tools = ['search_system', 'read_entry', 'export_system', 'propose_change', 'propose_token_import', 'measure_contrast', 'read_source', 'read_styles']

const path = join(root, 'app')
mkdirSync(path)
execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
const repo = store.getRepo(path)
store.initSystem(repo, { mode: 'starter' })
after(() => rmSync(root, { recursive: true, force: true }))
const state = (id: string) => agents.agentsStatus(repo, tools).agents.find(agent => agent.id === id)!

test('the declar command is a script with this Node’s absolute path', () => {
  assert.equal(agents.commandState().installed, false)
  agents.installCommand()
  const script = readFileSync(agents.commandPath(), 'utf8')
  assert.match(script, new RegExp('exec "' + process.execPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"'))
  assert.ok(script.includes(cli))
  assert.ok(statSync(agents.commandPath()).mode & 0o111)
  assert.equal(agents.commandState().installed, true)
})

test('Connect runs grok mcp add for Grok Build, and Disconnect takes the config out', () => {
  assert.equal(state('grok').state, 'off')
  assert.equal(state('grok').manual, 'grok mcp add declar --scope project \\\n  -- declar mcp --repo .')
  const plan = state('grok').steps.at(-1)!
  assert.ok(plan.kind === 'run' && plan.command === 'grok mcp add declar --scope project -- declar mcp --repo .')
  assert.equal(agents.connectAgent(repo, 'grok', tools).agents[2].state, 'waiting')
  assert.match(readFileSync(join(path, '.grok', 'config.toml'), 'utf8'), /\[mcp_servers\.declar\][\s\S]*"--repo",\s*"\."/)
  agents.disconnectAgent(repo, 'grok', tools)
  assert.equal(existsSync(join(path, '.grok')), false, 'an empty config and its folder go')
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

test('Declar’s own conversation is not an outside agent', async () => {
  const client = new Client({ name: 'claude-code', version: '1.0.0' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', '--repo', path, '--author', 'Claude Code'], env: { ...process.env } as Record<string, string> }))
  try { await client.callTool({ name: 'search_system', arguments: { query: 'x' } }) } finally { await client.close() }
  assert.equal(state('claude-code').recent, 0)
})

test('Claude Code gets .mcp.json and Codex gets its config, each as its own tool writes it', () => {
  assert.equal(agents.connectAgent(repo, 'claude-code', tools).agents[0].state, 'waiting')
  const claude = JSON.parse(readFileSync(join(path, '.mcp.json'), 'utf8')).mcpServers.declar
  assert.equal(claude.command, 'declar')
  assert.deepEqual(claude.args, ['mcp', '--repo', '.'])
  // By hand, as the design draws them (sc-connect-codex): run in the repo's folder
  assert.equal(state('claude-code').manual, 'claude mcp add declar --scope project \\\n  -- declar mcp --repo .')
  assert.equal(state('codex').manual, 'codex mcp add declar \\\n  -- declar mcp --repo "$PWD"')
  // Connect runs it with the repo's real path (on macOS the temp folder /var is a link to /private/var)
  const codexStep = state('codex').steps.at(-1)!
  assert.ok(codexStep.kind === 'run' && codexStep.command === `codex mcp add declar -- declar mcp --repo ${realpathSync(path)}`)
  assert.equal(agents.connectAgent(repo, 'codex', tools).agents[1].state, 'waiting')
  assert.match(readFileSync(join(process.env.CODEX_HOME!, 'config.toml'), 'utf8'), /\[mcp_servers\.declar\][\s\S]*"--repo", "[^"]+\/app"/)
  agents.disconnectAgent(repo, 'codex', tools)
  assert.equal(state('codex').state, 'off')
  agents.disconnectAgent(repo, 'claude-code', tools)
  assert.equal(existsSync(join(path, '.mcp.json')), false)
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
