// Check on a repo: runs the audit (shared/check.ts) on the system and the repo's code, remembers the last run, turns a
// finding into one pending change, and keeps the conversation that asked for it.
import { randomUUID } from 'node:crypto'
import { check, fixFor, type CheckResult, type Finding } from '../shared/check.ts'
import type { Repo, Thread } from '../shared/workspace.ts'
import { sources } from './adopt.ts'
import { draftProposal, getSettings, readData, readSystem, saveThread, threads, workspace, writeData } from './store.ts'

export type CheckRun = CheckResult & { at: string; seconds: number; revision: string; version: number; thread?: string; fixes: Record<string, Finding> }
const file = 'check.json'
const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many)
export const lastCheck = (repo: Repo) => readData<CheckRun | null>(repo, file, null)

export function runCheck(repo: Repo, options: { thread?: boolean } = {}): CheckRun {
  const started = Date.now()
  const { system, initialized, revision } = readSystem(repo)
  if (!initialized) throw new Error('Check reads the system file. Import from code or start a system first.')
  const result = check(system, sources(repo))
  const ws = workspace(repo)
  const previous = lastCheck(repo)
  const run: CheckRun = { ...result, at: new Date().toISOString(), seconds: Math.max(1, Math.round((Date.now() - started) / 1000)), revision, version: 1 + ws.proposals.filter(p => p.status === 'applied').length, fixes: previous?.fixes ?? {}, thread: previous?.thread }
  if (options.thread) {
    const thread: Thread = { id: randomUUID(), title: 'Check the system', provider: getSettings().profile.provider, created: run.at, messages: [{ role: 'user', text: 'Check the system.' }, { role: 'assistant', text: answer(run) }] }
    saveThread(repo, thread)
    run.thread = thread.id
  }
  writeData(repo, file, run)
  return run
}

// Declar's reply: how many, the kinds, and what the first action does. Nothing changes until a change is applied.
function answer(run: CheckRun) {
  if (!run.findings.length) return 'No findings. ' + plural(run.tokens, 'token') + ' checked against ' + plural(run.files, 'file') + (run.modes.length > 1 ? ', in ' + run.modes.join(' and ') : '') + '.'
  const kinds = [
    [run.findings.filter(f => f.kind === 'contrast').length, 'contrast'],
    [run.findings.filter(f => f.kind === 'hard-coded').length, 'value written out where a token fits', 'values written out where a token fits'],
    [run.findings.filter(f => f.kind === 'duplicate').length, 'duplicate'],
    [run.findings.filter(f => f.kind === 'unused').length, 'group of unused tokens', 'groups of unused tokens']
  ].filter(([n]) => n) as [number, string, string?][]
  const first = run.findings.find(f => f.kind === 'hard-coded' && f.places)
  return plural(run.findings.length, 'finding') + ', listed on the right: ' + kinds.map(([n, one, many]) => n + ' ' + (one === 'contrast' ? (n === 1 ? 'contrast failure' : 'contrast failures') : n === 1 ? one : many ?? one + 's')).join(', ') + '.'
    + (first ? ' “' + first.action + '” drafts one change for all ' + first.places!.length + ' places.' : '') + ' Nothing changes until you apply it.'
}

/** Drafts the change a finding's action names, and says so in the conversation that ran Check. */
export function fixFinding(repo: Repo, id: string) {
  const run = runCheck(repo)
  const finding = run.findings.find(f => f.id === id)
  if (!finding) throw new Error('That finding is gone. The code or the system changed since Check ran.')
  const draft = fixFor(readSystem(repo).system, finding)
  if (!draft) throw new Error('This finding has no change Declar can draft.')
  const proposal = draftProposal(repo, draft, 'Declar')
  run.fixes = { ...run.fixes, [proposal.id]: finding }
  writeData(repo, file, run)
  const thread = threads(repo).find(t => t.id === run.thread)
  if (thread) {
    const lines = finding.places?.length
    const text = lines
      ? 'Drafted it: the ' + plural(lines, 'place') + ' that write ' + finding.literal + ' would read ' + finding.token + '.' + (finding.sub.includes('Dark') ? '' : ' Nothing would look different; the values already match.') + (finding.left?.count ? ' I left ' + finding.left.count + ' other ' + finding.literal + ' values alone and say why on the right.' : '')
      : 'Drafted it: ' + draft.title.charAt(0).toLowerCase() + draft.title.slice(1) + '.'
    thread.messages.push({ role: 'user', text: finding.action ?? draft.title }, { role: 'assistant', text, proposals: [proposal.id] })
    saveThread(repo, thread)
  }
  return proposal
}
