// Settings › Usage (sc-settings-usage, -runs, -run; D063): Declar's own runs, and each agent's plan limits as the agent
// reports them. Nothing here is estimated: a limit Declar can't read from the agent is not shown.
import { execFile } from 'node:child_process'
import { launch } from './platform.ts'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Provider, Thread } from '../shared/workspace.ts'
import { projects, threads, workspace } from './store.ts'

const run = promisify(execFile)

// ---------- Runs: every agent run Declar made (a composer turn records how long it took), newest first
export type RunKind = 'Fix' | 'Import' | 'Ask'
export type Run = {
  id: string; project: { id: string; title: string }; title: string; kind: RunKind; provider: Provider; seconds: number; at: string
  asked: string; steps: { label: string; detail?: string; bad?: boolean }[]; made: { id: string; title: string; line: string; status: string }[]
}
const short = (text: string) => { const line = text.trim().split('\n')[0]; return line.length > 64 ? line.slice(0, 63).trimEnd() + '…' : line }

export function runsOf(list: { project: { id: string; title: string }; thread: Thread; proposals: Map<string, { title: string; status: string; changes: number }> }[]): Run[] {
  const out: Run[] = []
  for (const { project, thread, proposals } of list) {
    let first = true
    thread.messages.forEach((message, index) => {
      if (message.role !== 'assistant' || !message.seconds) return
      const asked = [...thread.messages.slice(0, index)].reverse().find(m => m.role === 'user')?.text ?? ''
      const made = (message.proposals ?? []).flatMap(id => { const p = proposals.get(id); return p ? [{ id, title: p.title, line: p.changes === 1 ? '1 change' : p.changes + ' changes', status: p.status }] : [] })
      out.push({
        // Steps are the run's log, with no status in a step ("Drafted 1 change", 23:05): Made shows the live status
        id: thread.id + ':' + index, project, title: first ? thread.title : short(asked) || thread.title,
        kind: thread.kind ? 'Import' : made.length ? 'Fix' : 'Ask', provider: thread.provider, seconds: message.seconds,
        at: message.at ?? thread.created, asked, steps: (message.log ?? []).map(({ detail, ...step }) => detail === 'pending' ? step : { ...step, detail }), made
      })
      first = false
    })
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

export function allRuns(): Run[] {
  return runsOf(projects().flatMap(project => {
    try {
      const proposals = new Map(workspace(project).proposals.map(p => [p.id, { title: p.title, status: p.status, changes: p.changes.length }]))
      return threads(project).map(thread => ({ project: { id: project.id, title: project.title || project.name }, thread, proposals }))
    } catch { return [] }
  }))
}

// ---------- Plan limits, read from the agent itself
export type Meter = { label: string; pct: number; reset?: string; resetsAt?: string }
export type Limits = { provider: Provider; meters: Meter[]; updated?: string; error?: string }

/** Claude Code's own /usage, run without a session (`claude -p /usage` answers locally and spends nothing). */
export function parseClaudeUsage(text: string, now = Date.now()): Meter[] {
  return text.split('\n').flatMap(line => {
    const m = /^\s*(Current [^:]+):\s*(\d+(?:\.\d+)?)% used(?:.*?·\s*resets\s+(.+?))?\s*$/i.exec(line)
    if (!m) return []
    if (!m[3]) return [{ label: m[1], pct: Number(m[2]) }]
    // The reset as a time, so the window shows it in the frame's format in the person's own time zone; as printed if it won't parse
    const at = resetAt(m[3], now)
    return [{ label: m[1], pct: Number(m[2]), ...(at ? { resetsAt: at } : { reset: 'Resets ' + m[3].replace(/\s*\([^)]*\)\s*$/, '') }) }]
  })
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** The UTC offset of an IANA zone at a moment, in minutes. */
function offsetIn(zone: string, ms: number) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    .formatToParts(new Date(ms)).map(p => [p.type, p.value]))
  return (Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute) - Math.floor(ms / 60_000) * 60_000) / 60_000
}
/** "Dec 19 at 12:59pm (Asia/Jerusalem)" or "3am (Asia/Jerusalem)": the next such moment after now, as an ISO time. */
export function resetAt(text: string, now = Date.now()): string | undefined {
  const m = /^(?:([A-Za-z]{3})[a-z]*\s+(\d{1,2})\s+at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*(?:\(([^)]+)\))?$/i.exec(text.trim())
  if (!m) return undefined
  const zone = m[6] || Intl.DateTimeFormat().resolvedOptions().timeZone
  try { offsetIn(zone, now) } catch { return undefined }
  const hour = (+m[3] % 12) + (m[5].toLowerCase() === 'pm' ? 12 : 0), minute = +(m[4] ?? 0)
  const month = m[1] ? MONTHS.indexOf(m[1].toLowerCase()) : -1
  if (m[1] && month < 0) return undefined
  const local = (y: number, mo: number, d: number) => { const guess = Date.UTC(y, mo, d, hour, minute); return guess - offsetIn(zone, guess - offsetIn(zone, guess) * 60_000) * 60_000 }
  const today = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(new Date(now))
  const part = (type: string) => +today.find(p => p.type === type)!.value
  let at = m[1] ? local(part('year'), month, +m[2]) : local(part('year'), part('month') - 1, part('day'))
  if (at < now - 60_000) at = m[1] ? local(part('year') + 1, month, +m[2]) : at + 86_400_000
  return new Date(at).toISOString()
}
async function claudeLimits(): Promise<Limits> {
  // In an empty folder with no settings, hooks, MCP servers or tools, so no project's configuration runs (as the composer does)
  const cwd = mkdtempSync(join(tmpdir(), 'declar-usage-'))
  let stdout: string
  try {
    const start = launch('claude', ['-p', '/usage', '--output-format', 'json', '--setting-sources', '', '--strict-mcp-config', '--tools', ''])
    stdout = (await run(start.file, start.args, { ...start.options, encoding: 'utf8', cwd, timeout: 45_000, maxBuffer: 4 << 20 } as { encoding: 'utf8' })).stdout
  } finally { rmSync(cwd, { recursive: true, force: true }) }
  const meters = parseClaudeUsage(String(JSON.parse(stdout).result ?? ''))
  return { provider: 'claude', meters, updated: new Date().toISOString(), ...(meters.length ? {} : { error: 'Claude Code didn’t report its limits.' }) }
}

/** Codex writes its rate limits into each session's log as it works; the newest one is what /status shows. */
export function parseCodexLog(text: string) {
  let found: { at: string; limits: { primary?: { used_percent: number; window_minutes: number; resets_at: number }; secondary?: { used_percent: number; window_minutes: number; resets_at: number } } } | undefined
  for (const line of text.split('\n')) {
    if (!line.includes('"rate_limits"')) continue
    try {
      const event = JSON.parse(line)
      const limits = event?.payload?.rate_limits ?? event?.payload?.info?.rate_limits
      if (limits?.primary || limits?.secondary) found = { at: event.timestamp, limits }
    } catch { /* a line that isn't one event */ }
  }
  return found
}
function codexLimits(): Limits {
  const home = process.env.CODEX_HOME || join(homedir(), '.codex')
  const files: { path: string; time: number }[] = []
  const walk = (dir: string, depth: number) => {
    let names: string[] = []
    try { names = readdirSync(dir) } catch { return }
    for (const name of names) {
      const path = join(dir, name)
      if (name.endsWith('.jsonl')) { try { files.push({ path, time: statSync(path).mtimeMs }) } catch { /* gone */ } }
      else if (depth < 3 && /^\d+$/.test(name)) walk(path, depth + 1)
    }
  }
  walk(join(home, 'sessions'), 0)
  for (const file of files.sort((a, b) => b.time - a.time).slice(0, 8)) {
    const found = parseCodexLog(readFileSync(file.path, 'utf8'))
    if (!found) continue
    // Every Codex run writes a session log, so the newest log holds the newest numbers: a window that has reset since then has
    // had no use, and its next window starts with the next run
    const meter = (label: string, value?: { used_percent: number; resets_at: number }) => !value ? []
      : value.resets_at * 1000 <= Date.now() ? [{ label, pct: 0, reset: 'Starts with your next Codex run' }]
        : [{ label, pct: value.used_percent, resetsAt: new Date(value.resets_at * 1000).toISOString() }]
    return { provider: 'codex', meters: [...meter('5h limit', found.limits.primary), ...meter('Weekly limit', found.limits.secondary)], updated: found.at }
  }
  return { provider: 'codex', meters: [], error: 'Codex hasn’t reported its limits on this computer yet. They show after its next run.' }
}

export async function limitsOf(provider: Provider): Promise<Limits> {
  try {
    if (provider === 'claude') return await claudeLimits()
    if (provider === 'codex') return codexLimits()
  } catch (error) {
    return { provider, meters: [], error: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'It isn’t installed on this computer.' : 'Couldn’t read its limits. Try Refresh.' }
  }
  return { provider, meters: [] }
}
