// Check on a repo: runs the audit (shared/check.ts) on the system and the repo's code, remembers the last run, turns a
// finding into one pending change, and keeps the conversation that asked for it.
import { randomUUID } from 'node:crypto'
import { codeTokensDraft, typeScaleDraft, type CodeArea } from '../shared/code-tokens.ts'
import { applyChanges } from '../shared/system.ts'
import { check, checkSteps, codeValues, fixFor, joinSteps, unsteppedAreas, type Area, type CheckResult, type CheckStep, type CodeValues, type Finding } from '../shared/check.ts'
import type { Repo, Thread } from '../shared/workspace.ts'
import { afterImportApplied, importRun, sources } from './adopt.ts'
import { draftProposal, getSettings, readData, readSystem, saveThread, threads, workspace, writeData } from './store.ts'

export type CheckRun = CheckResult & { at: string; seconds: number; revision: string; version: number; thread?: string; fixes: Record<string, Finding>
  /** Steps that couldn't run: never counted as findings, never clean, each with its reason and a Try again that re-runs only it */
  failed?: { label: string; areas: Area[]; reason: string }[] }
export type CheckOptions = { thread?: boolean; retry?: boolean; checkStep?: (step: CheckStep) => CheckResult }
/** What the work stage hears while Check runs (sc-check-working): a step starts, ends, or fails; then the run. */
export type CheckEvent = { type: 'step'; label: string; state: 'n' | 'd' | 'e' } | { type: 'done'; run: CheckRun } | { type: 'error'; text: string }
const file = 'check.json'
const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many)
// A run saved before D053 names the area "Radius"; it is "Radius and borders" now
const renamed = (area: string) => (area === 'Radius' ? 'Radius and borders' : area) as Area
export function lastCheck(repo: Repo) {
  const run = readData<CheckRun | null>(repo, file, null)
  return run && { ...run, clean: run.clean.map(renamed), findings: run.findings.map(f => ({ ...f, area: renamed(f.area) })) }
}

/** Check, step by step: each step yields as it starts and as it ends, a failed step is reported and skipped, then the run. */
function* steps(repo: Repo, options: CheckOptions): Generator<CheckEvent, CheckRun> {
  const started = Date.now()
  const { system, initialized, revision } = readSystem(repo)
  if (!initialized) throw new Error('Check reads the system file. Import from code or start a system first.')
  const code = sources(repo)
  const previous = lastCheck(repo)
  // Try again re-runs only the steps that failed, on the same system; anything else is a whole run
  const retrying = options.retry && previous?.failed?.length && previous.revision === revision ? previous.failed.map(f => f.label) : undefined
  const runStep = options.checkStep ?? ((step: CheckStep) => check(system, code, { only: { areas: step.areas, mode: step.mode } }))
  const parts: CheckResult[] = []
  const failed: NonNullable<CheckRun['failed']> = []
  if (retrying && previous) {
    // The last run's findings stand, except the retried steps' own (for contrast in one mode, only that mode's pairs)
    const redo = checkSteps(system).filter(step => retrying.includes(step.label))
    const kept = previous.findings.flatMap(finding => {
      const step = redo.find(item => item.areas.includes(finding.area))
      if (!step) return [finding]
      if (finding.kind !== 'contrast' || step.mode === undefined) return []
      const pairs = finding.pairs!.filter(pair => !redo.some(item => item.mode === pair.mode))
      return pairs.length ? [{ ...finding, pairs }] : []
    })
    parts.push({ findings: kept, clean: [], files: previous.files, paths: previous.paths, tokens: previous.tokens, modes: previous.modes })
  }
  for (const step of checkSteps(system).filter(step => !retrying || retrying.includes(step.label))) {
    yield { type: 'step', label: step.label, state: 'n' }
    try { parts.push(runStep(step)); yield { type: 'step', label: step.label, state: 'd' } }
    catch (error) { failed.push({ label: step.label, areas: step.areas, reason: (error as Error).message || 'it stopped with no reason given' }); yield { type: 'step', label: step.label, state: 'e' } }
  }
  // Unused and duplicate tokens in the areas no step names
  if (!retrying) try { parts.push(check(system, code, { only: { areas: unsteppedAreas } })) } catch { /* nothing to show for them */ }
  const result = joinSteps(system, code, parts, failed.flatMap(f => f.areas))
  const ws = workspace(repo)
  // A contrast failure a pending change already fixes: the row says Review fix, and Declar says so
  for (const finding of result.findings) {
    if (finding.kind !== 'contrast') continue
    const fix = ws.proposals.find(p => p.status === 'pending' && p.changes.some(c => c.kind === 'token') && (() => { try { return !check(applyChanges(system, p.changes), code).findings.some(g => g.id === finding.id) } catch { return false } })())
    if (fix) finding.fixedBy = fix.id
  }
  const run: CheckRun = { ...result, ...(failed.length ? { failed } : {}), at: new Date().toISOString(), seconds: Math.max(1, Math.round((Date.now() - started) / 1000)), revision, version: 1 + ws.proposals.filter(p => p.status === 'applied').length, fixes: previous?.fixes ?? {}, thread: previous?.thread }
  const reply = { role: 'assistant' as const, text: answer(run), ...(failed.length ? { next: [{ icon: 'arrows-clockwise', label: 'Try again', action: 'check-retry' }] } : {}) }
  const asked = retrying && run.thread ? threads(repo).find(t => t.id === run.thread) : undefined
  if (asked) saveThread(repo, { ...asked, messages: [...asked.messages, { role: 'user', text: 'Try again.' }, reply] })
  else if (options.thread) {
    const thread: Thread = { id: randomUUID(), title: 'Check the system', provider: getSettings().profile.provider, created: run.at, messages: [{ role: 'user', text: 'Check the system.' }, reply] }
    saveThread(repo, thread)
    run.thread = thread.id
  }
  writeData(repo, file, run)
  return run
}
export function runCheck(repo: Repo, options: CheckOptions = {}): CheckRun {
  const run = steps(repo, options)
  for (let next = run.next(); ; next = run.next()) if (next.done) return next.value
}
/** The same run, telling the work stage as each step starts and ends (no pacing: the next step starts once the last one is told). */
export async function runCheckLive(repo: Repo, options: CheckOptions, tell: (event: CheckEvent) => void) {
  const run = steps(repo, options)
  for (let next = run.next(); ; next = run.next()) {
    if (next.done) { tell({ type: 'done', run: next.value }); return next.value }
    tell(next.value)
    await new Promise(resolve => setImmediate(resolve))
  }
}

// Declar's reply: how many, the kinds, and what the first action does. Nothing changes until a change is applied.
function answer(run: CheckRun) {
  // One sentence per step that couldn't run, after the findings (D042: its Try again is the next step under the reply)
  const couldnt = (run.failed ?? []).map(f => ' I couldn’t check ' + f.label + ': ' + f.reason.replace(/[.\s]+$/, '') + '.').join('')
  return (found(run) + couldnt).trim()
}
function found(run: CheckRun) {
  if (!run.findings.length) return 'No findings. ' + plural(run.tokens, 'token') + ' checked against ' + plural(run.files, 'file') + (run.modes.length > 1 ? ', in ' + run.modes.join(' and ') : '') + '.'
  const kinds = [
    [run.findings.filter(f => f.kind === 'contrast').length, 'contrast'],
    [run.findings.filter(f => f.kind === 'hard-coded').length, 'value written out where a token fits', 'values written out where a token fits'],
    [run.findings.filter(f => f.kind === 'type-scale').length, 'type scale to make', 'type scales to make'],
    [run.findings.filter(f => f.kind === 'duplicate').length, 'duplicate'],
    [run.findings.filter(f => f.kind === 'unused').length, 'group of unused tokens', 'groups of unused tokens']
  ].filter(([n]) => n) as [number, string, string?][]
  const first = run.findings.find(f => f.kind === 'hard-coded' && f.places)
  const fixed = run.findings.filter(f => f.fixedBy)
  return plural(run.findings.length, 'finding') + ', listed on the right: ' + kinds.map(([n, one, many]) => n + ' ' + (one === 'contrast' ? (n === 1 ? 'contrast failure' : 'contrast failures') : n === 1 ? one : many ?? one + 's')).join(', ') + '.'
    + (fixed.length ? ' ' + fixed.map(f => f.token + (f.pairs?.[0]?.mode ? ' in ' + [...new Set(f.pairs.map(p => p.mode))].join(' and ') : '')).join(' and ') + ' already ' + (fixed.length === 1 ? 'has a pending fix.' : 'have pending fixes.') : '')
    + (first ? ' “' + first.action + '” drafts one change for ' + (first.places!.length === 1 ? 'the one place.' : 'all ' + first.places!.length + ' places.') : '') + ' Nothing changes until you apply it.'
}

/** Drafts the change a finding's action names, and says so in the conversation that ran Check. */
export function fixFinding(repo: Repo, id: string) {
  const run = runCheck(repo)
  const finding = run.findings.find(f => f.id === id)
  if (!finding) throw new Error('That finding is gone. The code or the system changed since Check ran.')
  const draft = finding.kind === 'type-scale' ? typeScaleDraft(readSystem(repo).system, sources(repo)) : fixFor(readSystem(repo).system, finding)
  if (!draft) throw new Error('This finding has no change Declar can draft.')
  const proposal = draftProposal(repo, draft, 'Declar')
  run.fixes = { ...run.fixes, [proposal.id]: finding }
  writeData(repo, file, run)
  const thread = threads(repo).find(t => t.id === run.thread)
  if (thread) {
    const lines = finding.kind === 'hard-coded' ? finding.places?.length : 0
    const text = lines
      ? 'Drafted it: ' + (lines === 1 ? 'the place that writes ' : 'the ' + lines + ' places that write ') + finding.literal + ' would read ' + finding.token + '.' + (finding.sub.includes('Dark') ? '' : ' Nothing would look different; the values already match.') + (finding.left?.count ? ' I left ' + finding.left.count + ' other ' + finding.literal + ' values alone and say why on the right.' : '')
      : 'Drafted it: ' + draft.title.charAt(0).toLowerCase() + draft.title.slice(1) + '.'
    thread.messages.push({ role: 'user', text: finding.action ?? draft.title }, { role: 'assistant', text, proposals: [proposal.id] })
    saveThread(repo, thread)
  }
  return proposal
}

/** After a change from Check or Import from code is applied or rejected, Declar says what happened in that thread. */
export function noteDecision(repo: Repo, id: string, decision: 'apply' | 'reject') {
  const run = lastCheck(repo)
  const imported = importRun(repo)
  const finding = run?.fixes[id]
  const typeScale = decision === 'apply' && imported?.proposal === id
  const threadId = finding ? run!.thread : imported?.proposal === id ? imported.thread : undefined
  const thread = threads(repo).find(t => t.id === threadId)
  if (!thread) { if (typeScale) afterImportApplied(repo); return }
  const ws = workspace(repo)
  const version = 1 + ws.proposals.filter(p => p.status === 'applied').length
  let text: string
  if (decision === 'reject') text = 'Rejected. Nothing changed.'
  else if (finding?.kind === 'hard-coded' && finding.places) text = 'Applied. ' + (finding.places.length === 1 ? 'The place now reads ' : 'The ' + finding.places.length + ' places now read ') + finding.token + ', as version ' + version + '.' + (finding.sub.includes('follow the token') ? '' : ' Nothing looks different.') + ' Publishing opens it as a pull request.'
  else if (finding) text = 'Applied, as version ' + version + '.'
  else if (imported?.typeScale === id) text = 'Applied. The font sizes are tokens in Typography now, as version ' + version + '. Publishing opens a pull request.'
  else {
    const captures = imported!.captures.filter(c => c.status === 'done')
    const findings = new Set(captures.flatMap(c => c.marks?.findings.map(f => f.id) ?? [])).size
    text = 'Applied, as version ' + version + '.' + (captures.length ? ' Screens shows where each token is used, with ' + plural(findings, 'finding') + ' across ' + plural(captures.length, 'capture') + '.' : '') + ' Publishing opens a pull request.'
  }
  thread.messages.push({ role: 'assistant', text })
  saveThread(repo, thread)
  if (typeScale) afterImportApplied(repo)
}

/** What the repo's stylesheets write out for Elevation, Motion and Radius and borders (shared/check.ts codeValues), read from the same files Check reads. */
export const codeOf = (repo: Repo): CodeValues => codeValues(sources(repo))

/** "Make tokens from them" and "Draft motion tokens" (D055): the code's values as one pending change, tokens and the swapped lines together. Asking again opens the same change. */
export function draftCodeTokens(repo: Repo, area: CodeArea) {
  const { system, revision } = readSystem(repo)
  const draft = codeTokensDraft(area, system, sources(repo))
  const open = workspace(repo).proposals.find(p => p.status === 'pending' && p.base === revision && p.title === draft.title && JSON.stringify(p.changes) === JSON.stringify(draft.changes))
  return open ?? draftProposal(repo, draft, 'Declar')
}
