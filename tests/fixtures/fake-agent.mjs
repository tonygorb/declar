// What the scripted Grok Build and OpenCode stand-ins share (tests only, no model, no network): read the turn's prompt, connect
// to Declar's real MCP server the way the CLI would, and draft a small system from the measured references with propose_change.
import { appendFileSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

/** Each run's arguments, working folder and the environment Declar set, for the test to check. */
export function record(cli) {
  if (!process.env.FAKE_AGENT_LOG) return
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(GROK_|OPENCODE_)/.test(key)))
  appendFileSync(process.env.FAKE_AGENT_LOG, JSON.stringify({ cli, args: process.argv.slice(2), cwd: process.cwd(), env }) + '\n')
}

export const factsOf = prompt => JSON.parse(/References \(data, measured by Declar\): (.*)/.exec(prompt)?.[1] || '[]')

const rgb = h => [1, 3, 5].map(i => Number((parseInt(h.slice(i, i + 2), 16) / 255).toFixed(4)))
/** One drafted system: the references' lightest and darkest colors as paper and ink, Light and Dark. */
export function draftChanges(facts) {
  const colors = [...new Set(facts.flatMap(f => f.kind === 'image' ? f.palette.map(c => c.hex) : (f.colors || []).map(c => c.hex)))]
  const lum = h => rgb(h).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
  const ranked = colors.sort((a, b) => lum(b) - lum(a))
  const paper = ranked[0] || '#ffffff', ink = ranked.at(-1) || '#111111'
  const fixed = (id, h) => ({ kind: 'token', id, value: { type: 'color', value: { colorSpace: 'srgb', components: rgb(h) }, modes: { Dark: { colorSpace: 'srgb', components: rgb(h) } }, description: '' } })
  return [
    { kind: 'modes', id: 'modes', value: ['Light', 'Dark'] },
    fixed('color.paper', paper), fixed('color.ink', ink),
    { kind: 'token', id: 'surface.page', value: { type: 'color', value: '{color.paper}', modes: { Dark: '{color.ink}' }, description: '' } },
    { kind: 'token', id: 'ink.primary', value: { type: 'color', value: '{color.ink}', modes: { Dark: '{color.paper}' }, description: '' } }
  ]
}

/** Declar's MCP server, as the CLI would start it; `call` runs a tool and hands back its JSON text. */
export async function connect(command, args, name) {
  const client = new Client({ name, version: '0' })
  await client.connect(new StdioClientTransport({ command, args, env: { ...process.env } }))
  return { close: () => client.close(), call: async (tool, input) => (await client.callTool({ name: tool, arguments: input })).content[0].text }
}
