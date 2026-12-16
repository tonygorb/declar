// A stand-in for the opencode CLI in tests: `opencode run --format json`, with the run's config read from
// OPENCODE_CONFIG_CONTENT (Declar's MCP server, its permissions) and each finished call written as a tool_use part.
import { connect, draftChanges, factsOf, record } from './fake-agent.mjs'

const args = process.argv.slice(2)
if (args[0] === 'mcp') { await (await import('./fake-mcp-config.mjs')).mcpConfig('opencode', args); process.exit(0) }
if (args[0] === '--version') { console.log('2.4.4'); process.exit(0) }
if (args[0] === 'models') { console.log(['opencode/big-pickle', 'openrouter/qwen/qwen3-coder', 'openrouter/deepseek/deepseek-v4', 'anthropic/claude-sonnet-5-5'].join('\n')); process.exit(0) }
record('opencode')
const out = (type, data) => console.log(JSON.stringify({ type, timestamp: Date.now(), sessionID: session, ...data }))
const session = args.includes('--session') ? args[args.indexOf('--session') + 1] : 'ses_' + Math.random().toString(36).slice(2)
const prompt = args.at(-1)
const config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT || '{}')
const declar = config.mcp?.servers?.declar
const allowed = (config.permissions || []).some(rule => rule.action === 'declar_*' && rule.effect === 'allow')
const facts = factsOf(prompt)
out('step_start', { part: { type: 'step-start' } })
if (!declar || !allowed || !facts.length) {
  out('text', { part: { type: 'text', text: 'A scripted OpenCode turn.' } })
  process.exit(0)
}
const server = await connect(declar.command[0], declar.command.slice(1), 'fake-opencode')
const use = async (tool, input) => {
  const output = await server.call(tool, input)
  out('tool_use', { part: { type: 'tool', id: tool, tool: 'declar_' + tool, state: { status: 'completed', input, output, title: tool } } })
  return JSON.parse(output)
}
await use('search_system', { query: 'color', kind: 'token' })
const draft = await use('propose_change', { title: 'Draft from ' + facts.length + (facts.length === 1 ? ' reference' : ' references'), rationale: 'Drafted from what each reference contains.', changes: draftChanges(facts) })
await server.close()
if (!draft.id) { out('error', { error: { type: 'unknown', message: JSON.stringify(draft) } }); process.exit(1) }
out('text', { part: { type: 'text', text: 'A draft, shown on the right as one change.' } })
out('step_finish', { part: { type: 'step-finish', reason: 'stop' } })
