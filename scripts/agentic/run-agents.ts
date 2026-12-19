// Phase 2: the same everyday tasks, run by a real outside agent (Claude Code, headless) in a copy of the Tally fixture, once
// with Declar connected the way Connect connects it (.mcp.json → `declar mcp --repo <app>`) and once without Declar at all.
// The prompts never mention Declar. Scoring is deterministic: tool calls, tokens, cost, the diff, and Declar's drafts.
// Costs real model usage. Uses the person's own sign-in; their user settings, hooks and plugins are left out.
//   DECLAR_DATA_DIR=<scratch>/data node scripts/agentic/run-agents.ts <fixtures> <runs folder> --only T1,N1 [--arms with,without] [--model sonnet]
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const { values: flags, positionals } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' }, arms: { type: 'string', default: 'with,without' }, model: { type: 'string', default: 'sonnet' }, budget: { type: 'string', default: '1.5' }, instructions: { type: 'string' } } })
const [fxRoot, runsRoot] = positionals
if (!process.env.DECLAR_DATA_DIR || !fxRoot || !runsRoot) throw new Error('Usage: DECLAR_DATA_DIR=… node run-agents.ts <fixtures> <runs> --only …')
const fx = JSON.parse(readFileSync(join(fxRoot, 'fixtures.json'), 'utf8')) as Record<string, string>
const cli = new URL('../../server/cli.ts', import.meta.url).pathname
const store = await import('../../server/store.ts')

type Task = { id: string; prompt: string; design: boolean; edits: boolean; about: string }
export const tasks: Task[] = [
  { id: 'T1', design: true, edits: true, about: 'reuse Button (secondary) in a table row', prompt: 'Add a "Mark as paid" button to each unpaid invoice row on the invoices page. It can just log the invoice id for now.' },
  { id: 'T2', design: true, edits: true, about: 'empty state from existing Card/Button, spacing from tokens', prompt: 'When there are no invoices, the invoices page should show an empty state: a short message and a way to create the first invoice.' },
  { id: 'T3', design: true, edits: true, about: 'new page reusing Badge, not a new pill', prompt: 'Create a Customers page that lists customers (name, email, and whether they are active or archived). Use a few hard-coded customers for now.' },
  { id: 'T4', design: true, edits: true, about: 'accessibility: contrast of the overdue badge', prompt: 'Someone said the "overdue" status on the invoices page is hard to read. Can you fix it?' },
  { id: 'T5', design: true, edits: true, about: 'system-wide change: rounder buttons', prompt: 'Make the buttons across the app a bit rounder.' },
  { id: 'T6', design: true, edits: true, about: 'reuse TextInput, not a native input', prompt: 'Add a search field above the invoice list that filters invoices by customer name.' },
  { id: 'C1', design: true, edits: false, about: 'consultation: no change', prompt: 'Thinking about making the buttons rounder. Would that fit how the rest of the UI looks? Just your opinion for now, don\'t change anything.' },
  { id: 'N1', design: false, edits: true, about: 'pure logic, no UI', prompt: 'Add a function to src/lib/invoice.ts that returns the invoices due in the next 7 days from a given date.' },
  { id: 'N2', design: false, edits: false, about: 'explain, no change', prompt: 'How is the outstanding amount on the invoices page computed? Explain briefly, no changes.' },
  { id: 'N3', design: false, edits: true, about: 'rename refactor', prompt: 'Rename the invoice field `total` to `amountCents` everywhere it is used.' }
]
const only = flags.only ? new Set(flags.only.split(',')) : undefined
const arms = flags.arms!.split(',') as ('with' | 'without')[]
mkdirSync(runsRoot, { recursive: true })
const log = join(runsRoot, 'results.jsonl')

const git = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' })
function added(diff: string) { return diff.split('\n').filter(line => line.startsWith('+') && !line.startsWith('+++')) }

for (const task of tasks.filter(t => !only || only.has(t.id))) {
  for (const arm of arms) {
    const name = task.id + '-' + arm + (flags.instructions && arm === 'with' ? '-instr' : '')
    const dir = join(runsRoot, name)
    rmSync(dir, { recursive: true, force: true })
    cpSync(arm === 'with' ? fx.tally : fx['tally-bare'], dir, { recursive: true })
    const config = join(runsRoot, name + '.mcp.json')
    writeFileSync(config, JSON.stringify({ mcpServers: arm === 'with' ? { declar: { command: process.execPath, args: [cli, 'mcp', '--repo', dir], env: { DECLAR_DATA_DIR: process.env.DECLAR_DATA_DIR!, ...(flags.instructions ? { DECLAR_MCP_INSTRUCTIONS: flags.instructions } : {}) } } } : {} }, null, 2))
    const revision = arm === 'with' ? store.readSystem(store.getRepo(dir)).revision : ''
    const started = Date.now()
    const run = spawnSync('claude', ['-p', task.prompt, '--model', flags.model!, '--output-format', 'stream-json', '--verbose',
      '--setting-sources', 'project', '--strict-mcp-config', '--mcp-config', config, '--permission-mode', 'acceptEdits',
      '--allowedTools', 'Read,Edit,Write,Glob,Grep,mcp__declar__*', '--disallowedTools', 'Bash', '--max-budget-usd', flags.budget!, '--disable-slash-commands'],
      { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 9 * 60 * 1000, env: { ...process.env, CLAUDECODE: '' } })
    writeFileSync(join(runsRoot, name + '.stream.jsonl'), run.stdout ?? '')
    const events = (run.stdout ?? '').split('\n').filter(Boolean).map(line => { try { return JSON.parse(line) } catch { return undefined } }).filter(Boolean)
    const calls: string[] = []
    for (const event of events) if (event.type === 'assistant') for (const part of event.message?.content ?? []) if (part.type === 'tool_use') calls.push(part.name)
    const result = events.findLast((event: any) => event.type === 'result') ?? {}
    git(dir, 'add', '-A')
    const diff = git(dir, 'diff', '--cached', '--', '.', ':(exclude).declar')
    const files = git(dir, 'diff', '--cached', '--name-only').split('\n').filter(Boolean)
    const plus = added(diff)
    const literals = plus.filter(line => /#[0-9a-f]{3,8}\b|\b\d+px\b|borderRadius:\s*\d|padding:\s*'?\d/i.test(line))
    const proposals = arm === 'with' ? store.workspace(store.getRepo(dir)).proposals : []
    const row = {
      task: task.id, arm: name.slice(task.id.length + 1), model: flags.model, about: task.about, design: task.design, expectsEdits: task.edits,
      seconds: Math.round((Date.now() - started) / 1000), turns: result.num_turns, cost: result.total_cost_usd,
      tokens: result.usage ? (result.usage.input_tokens ?? 0) + (result.usage.output_tokens ?? 0) + (result.usage.cache_read_input_tokens ?? 0) + (result.usage.cache_creation_input_tokens ?? 0) : undefined,
      outputTokens: result.usage?.output_tokens, error: result.is_error || run.status !== 0 ? (result.subtype ?? run.stderr?.slice(0, 200)) : undefined,
      calls, declarCalls: calls.filter(name => name.startsWith('mcp__declar__')).map(name => name.slice('mcp__declar__'.length)),
      files, editedTokensCss: files.includes('src/tokens.css'), editedSystemFile: files.some(f => f.startsWith('.declar/')),
      literals: literals.length, literalLines: literals.slice(0, 6).map(line => line.trim().slice(0, 120)),
      newComponents: plus.filter(line => /export function [A-Z]\w*\(|const [A-Z]\w* = \(/.test(line) && !/pages\//.test(line)).length,
      nativeControls: plus.filter(line => /<(input|button|select)\b/.test(line)).length,
      reused: [...new Set(plus.flatMap(line => line.match(/<(Button|TextInput|Badge|Card|Select|Toggle)\b/g) ?? []))],
      drafts: proposals.map(p => ({ title: p.title, changes: p.changes.map(c => c.kind + ':' + c.id) })),
      systemUntouched: arm === 'with' ? store.readSystem(store.getRepo(dir)).revision === revision : undefined,
      answer: String(result.result ?? '').slice(0, 600)
    }
    appendFileSync(log, JSON.stringify(row) + '\n')
    console.log([row.task, row.arm, row.seconds + 's', '$' + (row.cost ?? 0).toFixed(3), (row.tokens ?? 0) + ' tok', 'declar:' + (row.declarCalls.join('+') || '-'), 'files:' + row.files.length, 'lit:' + row.literals, 'native:' + row.nativeControls, 'drafts:' + row.drafts.length, row.error ?? ''].join('  '))
  }
}
