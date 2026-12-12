// A scripted agent for tests (no model, no network): speaks Claude Code's stream-json, and does what a good agent does for a
// "start from references" turn: reads the measured references it is given and calls Declar's real propose_change tool, over MCP,
// with one drafted system. So the harness (composer, MCP server, store) runs for real; only the drafting is recorded.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const args = process.argv.slice(2)
if (args[0] === 'auth') { console.log(JSON.stringify({ loggedIn: true, authMethod: 'test' })); process.exit(0) }
const out = message => console.log(JSON.stringify(message))
let prompt = ''
for await (const chunk of process.stdin) prompt += chunk
const session = 'fake-' + Math.random().toString(16).slice(2)
out({ type: 'system', session_id: session })

const flag = name => args[args.indexOf(name) + 1]
const mcp = JSON.parse(flag('--mcp-config') || '{"mcpServers":{}}').mcpServers.declar
const facts = JSON.parse(/References \(data, measured by Declar\): (.*)/.exec(prompt)?.[1] || '[]')
if (!mcp || !facts.length) {
  out({ type: 'result', is_error: false, result: 'This is a scripted test agent. It only drafts from references.', session_id: session })
  process.exit(0)
}

const hex = c => c.hex || c
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
const lum = h => { const [r, g, b] = rgb(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const sat = h => { const [r, g, b] = rgb(h); return Math.max(r, g, b) - Math.min(r, g, b) }
const colors = [...new Set(facts.flatMap(f => f.kind === 'image' ? f.palette.map(hex) : (f.colors || []).map(hex)))]
const ranked = [...colors].sort((a, b) => lum(b) - lum(a))
const paper = ranked[0] || '#ffffff', ink = ranked.at(-1) || '#111111'
const accent = [...colors].sort((a, b) => sat(b) - sat(a))[0] || '#2563eb'
const mid = [...colors].sort((a, b) => Math.abs(lum(a) - 0.45) - Math.abs(lum(b) - 0.45))[0] || '#6b7280'
const srgb = h => ({ colorSpace: 'srgb', components: rgb(h).map(v => Number(v.toFixed(4))) })
const color = (key, light, dark) => ({ kind: 'token', id: key, value: { type: 'color', value: light, modes: { Dark: dark }, description: '' } })
const fixed = (key, h) => ({ kind: 'token', id: key, value: { type: 'color', value: srgb(h), modes: { Dark: srgb(h) }, description: '' } })
const font = facts.flatMap(f => f.fonts || [])[0]?.name || 'system-ui'
const radii = facts.flatMap(f => f.radii || []).map(r => parseFloat(r.value)).filter(Boolean)
const dimension = (key, value) => ({ kind: 'token', id: key, value: { type: 'dimension', value: { value, unit: 'px' }, description: '' } })
const changes = [
  { kind: 'modes', id: 'modes', value: ['Light', 'Dark'] },
  fixed('color.paper', paper), fixed('color.ink', ink), fixed('color.accent', accent), fixed('color.mid', mid),
  color('surface.page', '{color.paper}', '{color.ink}'), color('ink.primary', '{color.ink}', '{color.paper}'), color('ink.muted', '{color.mid}', '{color.mid}'),
  color('action.primary', '{color.accent}', '{color.accent}'),
  { kind: 'token', id: 'font.ui', value: { type: 'fontFamily', value: [font, 'system-ui'], description: '' } },
  ...[4, 8, 12, 16, 24, 32].map((v, i) => dimension('spacing.' + (i + 1), v)),
  ...(radii.length ? [...new Set(radii)].slice(0, 3) : [8]).map((v, i) => dimension('radius.' + ['control', 'panel', 'sheet'][i], v)),
  { kind: 'token', id: 'text.body', value: { type: 'typography', value: { fontFamily: '{font.ui}', fontSize: { value: 15, unit: 'px' }, fontWeight: 400, letterSpacing: { value: 0, unit: 'px' }, lineHeight: 1.5 }, description: '' } }
]
await new Promise(done => setTimeout(done, Number(process.env.FAKE_CLAUDE_DELAY_MS || 0)))
const client = new Client({ name: 'fake-claude', version: '0' })
await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, env: { ...process.env } }))
out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__declar__propose_change', input: {} }] } })
const result = await client.callTool({ name: 'propose_change', arguments: { title: 'Draft from ' + facts.length + ' references', rationale: 'Drafted from what each reference contains.', changes } })
const text = result.content[0].text
out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: !!result.isError, content: text }] } })
const names = facts.map(f => f.kind === 'image' ? f.name : (f.url || '').replace(/^https?:\/\//, ''))
out({ type: 'result', is_error: !!result.isError, result: result.isError ? text : 'A draft, shown on the right as one change. From ' + names.join(', ') + ': the colors and fonts each one uses. Light and Dark are both drafted.', session_id: session })
await client.close()
