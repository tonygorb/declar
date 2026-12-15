// A stand-in for the grok CLI (Grok Build) in tests: answers `about` as signed in and runs one headless turn in stream-json,
// with Declar's server taken from the folder's .grok/config.toml and called through use_tool, as Grok's deferred MCP tools are.
import { existsSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { connect, draftChanges, factsOf, record } from './fake-agent.mjs'

const args = process.argv.slice(2)
if (args[0] === 'mcp') { await (await import('./fake-mcp-config.mjs')).mcpConfig('grok', args); process.exit(0) }
if (args[0] === 'about') { console.log('About Grok Build\n\nCLI Version         2.0.9\nUser Email          test@example.com'); process.exit(0) }
record('grok')
const out = message => console.log(JSON.stringify(message))
let prompt = ''
for await (const chunk of process.stdin) prompt += chunk
const resumed = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : undefined
const session = resumed || randomUUID()
out({ type: 'system', subtype: 'init', apiKeySource: 'login', cwd: process.cwd(), session_id: session, model: 'grok-test', permissionMode: 'default' })
const config = existsSync('.grok/config.toml') ? readFileSync('.grok/config.toml', 'utf8') : ''
const command = /^command = (".*")$/m.exec(config)?.[1], list = /^args = \[(.*)\]$/m.exec(config)?.[1]
const facts = factsOf(prompt)
if (!command || !facts.length) {
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'A scripted Grok Build turn.' }] }, session_id: session })
  out({ type: 'result', subtype: 'success', is_error: false, result: 'A scripted Grok Build turn.', session_id: session })
  process.exit(0)
}
const server = await connect(JSON.parse(command), JSON.parse('[' + list + ']'), 'fake-grok')
let n = 0
const use = async (tool, input) => {
  const call_id = 'call-' + ++n, fn = { name: 'use_tool', arguments: JSON.stringify({ tool_name: 'declar__' + tool, tool_input: input }) }
  out({ type: 'tool_call', subtype: 'started', call_id, tool_call: { function: fn }, session_id: session })
  const text = await server.call(tool, input)
  out({ type: 'tool_call', subtype: 'completed', call_id, tool_call: { function: { ...fn, result: { success: { type: 'MCP', tool_name: tool, server_name: 'declar', output: { OkayOutput: text } } } } }, session_id: session })
  return JSON.parse(text)
}
out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Reading the system first.' }] }, session_id: session, timestamp_ms: Date.now() })
await use('search_system', { query: 'color', kind: 'token' })
const draft = await use('propose_change', { title: 'Draft from ' + facts.length + (facts.length === 1 ? ' reference' : ' references'), rationale: 'Drafted from what each reference contains.', changes: draftChanges(facts) })
await server.close()
const said = 'A draft, shown on the right as one change.'
out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: said }] }, session_id: session })
out({ type: 'result', subtype: 'success', is_error: !draft.id, result: draft.id ? 'Reading the system first.' + said : JSON.stringify(draft), session_id: session })
