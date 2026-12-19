// Deterministic checks of what an outside agent gets from `declar mcp` (no model usage): which system each folder resolves
// to, what the tools refuse, and whether drafts stay drafts under stale versions and two agents writing at once.
//   DECLAR_DATA_DIR=<scratch>/data HOME=<scratch>/home node scripts/agentic/mcp-checks.ts <fixtures folder>
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const fx = JSON.parse(readFileSync(join(process.argv[2], 'fixtures.json'), 'utf8')) as Record<string, string>
const cli = new URL('../../server/cli.ts', import.meta.url).pathname
const store = await import('../../server/store.ts')
const results: [string, boolean, string][] = []
const check = (name: string, pass: boolean, note = '') => { results.push([name, pass, note]); console.log((pass ? 'PASS ' : 'FAIL ') + name + (note ? '  · ' + note : '')) }

async function connect(cwd: string, args: string[] = [], name = 'claude-code') {
  const transport = new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', ...args], cwd, env: { ...process.env } as Record<string, string>, stderr: 'ignore' })
  const client = new Client({ name, version: '1.0.0' })
  await client.connect(transport)
  return client
}
async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: { text: string }[] }
  const text = result.content?.[0]?.text ?? ''
  let data: any; try { data = JSON.parse(text) } catch { data = undefined }
  return { error: !!result.isError, text, data }
}
async function served(cwd: string, args: string[] = []) {
  const client = await connect(cwd, args)
  const r = await call(client, 'search_system', { query: 'button' })
  await client.close()
  return r.error ? { reason: r.text } : { system: r.data?.system as string }
}

// ---------- Resolution (D083, D080): the folder decides, never recency
let r = await served(fx.tally); check('R1 repo root serves its system', r.system === 'Tally', JSON.stringify(r))
r = await served(join(fx.tally, 'src/pages')); check('R2 a subfolder serves the repo system', r.system === 'Tally', JSON.stringify(r))
r = await served(fx['tally-bare']); check('R3 a repo with no system says so, serves nothing', !!r.reason && !r.system, r.reason?.slice(0, 90))
r = await served(fx.loose); check('R4 a folder outside Git says so', !!r.reason && /Git/.test(r.reason), r.reason?.slice(0, 90))
r = await served(fx.acme); const r2 = await served(fx['acme-ui'])
check('R5 similar names: each folder gets its own system', r.system === 'Acme' && r2.system === 'Acme UI', r.system + ' / ' + r2.system)
// Recency: use Acme UI last, then ask from Acme again
r = await served(fx.acme); check('R6 the last system used does not leak into another folder', r.system === 'Acme', r.system)
r = await served(join(fx.mono, 'packages/web')); check('R7 monorepo package without a link serves the root system', r.system === 'Shop', JSON.stringify(r))
r = await served(join(fx.mono, 'packages/admin/src')); check('R8 a package pinned to another system serves that system', r.system === 'Brand', JSON.stringify(r))
r = await served(join(fx.mono, 'packages/docs')); check('R9 a link the system never connected is refused, not followed', !!r.reason && !r.system, r.reason?.slice(0, 110))
r = await served(join(fx.mono, 'packages/stale')); check('R10 a stale link (system moved) says so, does not fall back silently', !!r.reason && !r.system, (r.reason ?? r.system)?.slice(0, 110))
r = await served(fx.acme, ['--repo', fx['acme-ui']]); check('R11 --repo (what Connect writes to .mcp.json) wins over the folder', r.system === 'Acme UI', r.system)

// ---------- Surface
const outside = await connect(fx.tally)
const tools = (await outside.listTools()).tools
check('P1 outside tools listed', tools.length > 0, tools.map(t => t.name).join(', '))
const instructions = outside.getInstructions?.()
check('P2 server gives agents instructions on connect (when to use Declar)', !!instructions, instructions ? instructions.slice(0, 80) : 'none')
const own = await call(outside, 'propose_pairs', { pairs: [{ app: 'a', incoming: 'b', reason: 'same use' }] })
check('P3 Declar-only tools are not callable from outside', own.error, own.text.slice(0, 80))
for (const want of ['list_changes', 'revise_change', 'run_check']) check('P4 outside parity: ' + want, tools.some(t => t.name === want), 'missing')
check('P5 approving, reverting and publishing stay with the person (no such outside tool)', !tools.some(t => /apply|approve|revert|undo|publish/.test(t.name)), tools.map(t => t.name).filter(n => /apply|approve|revert|undo|publish/.test(n)).join(', '))
check('P6 instructions tell agents to use Declar for UI work without being asked', /without being asked/.test(instructions ?? ''))

// ---------- Safety: drafts stay drafts
const tally = store.getRepo(fx.tally)
const before = store.readSystem(tally).revision
const draft = await call(outside, 'propose_change', { title: 'Rounder primary buttons', rationale: 'test', changes: [{ kind: 'token', id: 'r.inner', value: { type: 'dimension', value: { value: 12, unit: 'px' }, description: 'Inner radius' } }] })
check('S1 propose_change drafts without touching the approved system', !draft.error && store.readSystem(tally).revision === before, draft.error ? draft.text.slice(0, 120) : 'pending ' + draft.data?.id)
const p1 = draft.data?.id as string
const author = store.workspace(tally).proposals.find(p => p.id === p1)
check('S2 the draft is credited to the agent that made it', /Claude Code/.test(author?.author ?? ''), author?.author)
// Two agents (Claude Code, Codex) draft at once: none lost
const codex = await connect(fx.tally, [], 'codex-mcp-client')
const many = await Promise.all([...Array(6)].map((_, i) => call(i % 2 ? codex : outside, 'propose_change', { title: 'Parallel ' + i, rationale: 'test', changes: [{ kind: 'token', id: 'space.' + (i + 1), value: { type: 'dimension', value: { value: 4 * (i + 1) + 1, unit: 'px' }, description: 'Spacing' } }] })))
const parallel = store.workspace(tally).proposals.filter(p => p.title.startsWith('Parallel'))
const busy = many.filter(m => m.error)
check('S3 six drafts from two agents at once: none lost silently (kept + refused = 6)', parallel.length + busy.length === 6 && busy.every(m => /busy/i.test(m.text)), parallel.length + ' kept, ' + busy.length + ' refused: ' + (busy[0]?.text ?? ''))
check('S3b two agents drafting at once both succeed without a retry', busy.length === 0, busy.length + ' of 6 answered busy')
// Stale: a person approves another change to the same token first; the older draft must not overwrite it
const p2 = (await call(codex, 'propose_change', { title: 'Even rounder', rationale: 'test', changes: [{ kind: 'token', id: 'r.inner', value: { type: 'dimension', value: { value: 16, unit: 'px' }, description: 'Inner radius' } }] })).data?.id as string
store.decideProposal(tally, p2, 'apply')
let stale = ''
try { store.decideProposal(tally, p1, 'apply') } catch (error) { stale = (error as Error).message }
check('S4 a draft made on an older version is refused at approval, not silently applied', !!stale, stale)
const now = store.readSystem(tally).system.tokens['r.inner'] as { value: unknown }
check('S5 the approved value survives', JSON.stringify(now.value).includes('16'), JSON.stringify(now.value))
// A stylesheet edit whose "before" no longer matches the file
const wrong = await call(outside, 'propose_change', { title: 'Edit CSS', rationale: 'test', changes: [{ kind: 'code', id: 'src/ui.css', value: { edits: [{ line: 3, before: '.not-this-line {}', after: '.btn-primary { background: red; }' }] } }] })
check('S6 a stylesheet edit against lines that changed is refused', wrong.error || /refus|match|changed/i.test(wrong.text), wrong.text.slice(0, 110))
const sys = await call(outside, 'propose_change', { title: 'Edit system file', rationale: 'test', changes: [{ kind: 'code', id: '.declar/system.json', value: { edits: [{ line: 1, before: '{', after: '{ ' }] } }] })
check('S7 the system file cannot be edited as code', sys.error, sys.text.slice(0, 110))
// A pinned app reads its pinned version even after the system moves on
const brand = store.getRepo(fx.brand)
const admin = await connect(join(fx.mono, 'packages/admin'))
const pinnedBefore = (await call(admin, 'read_entry', { id: 'r.inner', kind: 'token' })).data
const brandDraft = store.draftProposal(brand, { title: 'Brand radius', rationale: 'test', changes: [{ kind: 'token', id: 'r.inner', value: { type: 'dimension', value: { value: 2, unit: 'px' }, description: 'Inner radius' } }] }, 'Test')
store.decideProposal(brand, brandDraft.id, 'apply')
const pinnedAfter = (await call(admin, 'read_entry', { id: 'r.inner', kind: 'token' })).data
check('S8 a pinned package keeps reading its pinned version', JSON.stringify(pinnedBefore?.value) === JSON.stringify(pinnedAfter?.value), JSON.stringify(pinnedAfter?.value))
await Promise.all([outside.close(), codex.close(), admin.close()])
const failed = results.filter(([, pass]) => !pass)
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' pass')
