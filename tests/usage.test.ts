import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// Settings › Usage (D063): runs come from Declar's own threads, limits only from what each agent reports
const root = mkdtempSync(join(tmpdir(), 'declar-usage-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.CODEX_HOME = join(root, 'codex')
const { limitsOf, parseClaudeUsage, parseCodexLog, runsOf } = await import('../server/usage.ts')

test('Claude Code’s /usage lines become meters, each reset a time to show in the person’s own zone', () => {
  const now = Date.parse('2026-12-12T23:15:00Z')
  const meters = parseClaudeUsage('Current session: 4% used · resets 3am (Asia/Jerusalem)\nCurrent week (all models): 12% used · day 1 of 7 · resets Dec 19 at 12:59pm (Asia/Jerusalem)\nCurrent week (Fable): 0% used · resets whenever\nSomething else', now)
  assert.deepEqual(meters, [
    { label: 'Current session', pct: 4, resetsAt: '2026-12-13T01:00:00.000Z' },
    { label: 'Current week (all models)', pct: 12, resetsAt: '2026-12-19T10:59:00.000Z' },
    { label: 'Current week (Fable)', pct: 0, reset: 'Resets whenever' }
  ])
})

test('a Codex log gives its newest rate limits', () => {
  const line = (at: string, pct: number) => JSON.stringify({ timestamp: at, payload: { rate_limits: { primary: { used_percent: pct, window_minutes: 300, resets_at: 4102444800 } } } })
  assert.equal(parseCodexLog([line('a', 10), '{"other":1}', line('b', 30)].join('\n'))?.limits.primary?.used_percent, 30)
})

test('a Codex window that has reset since the last run reads as unused', async () => {
  const dir = join(root, 'codex', 'sessions', '2026', '12', '01')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'rollout.jsonl'), JSON.stringify({ timestamp: '2026-12-01T00:00:00Z', payload: { rate_limits: {
    primary: { used_percent: 39, window_minutes: 300, resets_at: 1000 }, secondary: { used_percent: 43, window_minutes: 10080, resets_at: 4102444800 } } } }))
  const limits = await limitsOf('codex')
  assert.deepEqual(limits.meters.map(m => [m.label, m.pct, !!m.resetsAt]), [['5h limit', 0, false], ['Weekly limit', 43, true]])
})

test('an agent that reports no limits shows none, never a guess', async () => {
  assert.deepEqual((await limitsOf('opencode')).meters, [])
})

test('runs: each timed answer is a run, titled by the thread first and then by what was asked', () => {
  const runs = runsOf([{
    project: { id: 'p', title: 'declar' },
    proposals: new Map([['c1', { title: 'Focus ring', status: 'pending', changes: 2 }]]),
    thread: { id: 't', title: 'Fix focus rings', provider: 'claude', created: '2026-12-01T10:00:00Z', messages: [
      { role: 'user', text: 'Focus rings are hard to see' },
      { role: 'assistant', text: 'Done', seconds: 7, at: '2026-12-01T10:00:07Z', proposals: ['c1'] },
      { role: 'user', text: 'Why that color?' },
      { role: 'assistant', text: 'Because…', seconds: 3, at: '2026-12-01T10:05:00Z' },
      { role: 'assistant', text: 'A note with no run' }
    ] }
  }])
  assert.deepEqual(runs.map(r => [r.title, r.kind, r.seconds]), [['Why that color?', 'Ask', 3], ['Fix focus rings', 'Fix', 7]])
  assert.deepEqual(runs[1].made, [{ id: 'c1', title: 'Focus ring', line: '2 changes', status: 'pending' }])
})

// A run's Steps are its log, with no status in a step: "Drafted 1 change", not "· pending"; Made shows the live status (23:05)
test('runs: a drafted step carries no status, and Made reads the change as it is now', () => {
  const runs = runsOf([{
    project: { id: 'p', title: 'declar' },
    proposals: new Map([['c1', { title: 'Focus ring', status: 'applied', changes: 1 }]]),
    thread: { id: 't', title: 'Fix focus rings', provider: 'claude', created: '2026-12-01T10:00:00Z', messages: [
      { role: 'user', text: 'Focus rings are hard to see' },
      { role: 'assistant', text: 'Done', seconds: 7, at: '2026-12-01T10:00:07Z', proposals: ['c1'], log: [{ label: 'Read .declar/system.json', detail: 'version 2' }, { label: 'Drafted 1 change', detail: 'pending' }] }
    ] }
  } as never])
  assert.deepEqual(runs[0].steps, [{ label: 'Read .declar/system.json', detail: 'version 2' }, { label: 'Drafted 1 change' }])
  assert.equal(runs[0].made[0].status, 'applied')
})
