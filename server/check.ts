// Check on a repo: runs the audit (shared/check.ts) on the system and the repo's code, remembers the last run, turns a
// finding into one pending change, and keeps the conversation that asked for it.
import { useItStep } from './agents.ts'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { resolve, sep } from 'node:path'
import { codeTokensDraft, typeScaleDraft, type CodeArea } from '../shared/code-tokens.ts'
import { chosenLabel, codeValues, fixFor, matchNote, missingSources, type Area, type CheckResult, type CheckStep, type CodeValues } from '../shared/check.ts'
import { appliedLine, checkedLine, checkReply, fixAllTurn, keepSizesTurn, runCheckSteps as runSteps, draftedLine, retried, type CheckEvent, type CheckRun } from '../shared/check-run.ts'
import { listed, versionOf, type Repo, type Thread } from '../shared/workspace.ts'
import { approveAll } from './review.ts'
import { afterImportApplied, answerImport, checked, importRun, markCleanup, sources } from './adopt.ts'
import { colorsNoName, nothingRepeats, paletteLeft, writesByHand } from './standard.ts'
import { sizesNoName } from './value-turn.ts'
import { draftProposal, getSettings, readData, readSystem, saveThread, threads, workspace, writeData } from './store.ts'

export type { CheckEvent, CheckRun } from '../shared/check-run.ts'
export type CheckOptions = { thread?: boolean; retry?: boolean; checkStep?: (step: CheckStep) => CheckResult }
const file = 'check.json'
const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)
// A run saved before D053 names the area "Radius"; it is "Radius and borders" now
const renamed = (area: string) => (area === 'Radius' ? 'Radius and borders' : area) as Area
export function lastCheck(repo: Repo) {
  const run = readData<CheckRun | null>(repo, file, null)
  return run && { ...run, clean: run.clean.map(renamed), findings: run.findings.map(f => ({ ...f, area: renamed(f.area) })) }
}

/** The last run for the page: the colors with no name are counted as the code and its cleanups stand now, because a cleanup that names
 *  nothing changes neither the system nor the code, and so starts no new Check */
export function shownCheck(repo: Repo) {
  const run = lastCheck(repo)
  return run && { ...run, typed: colorsNoName(repo), sizes: sizesNoName(repo) }
}

/** Check, step by step (shared/check-run.ts), on the repo's system and code; the run and its conversation are kept here */
function* steps(repo: Repo, options: CheckOptions): Generator<CheckEvent, CheckRun> {
  const { system, initialized, revision } = readSystem(repo)
  if (!initialized) throw new Error('Check reads the system file. Import from code or start a system first.')
  const previous = lastCheck(repo)
  const ws = workspace(repo)
  const run = yield* runSteps({ system, code: checked(repo), shadcn: existsSync(join(repo.path, 'components.json')), revision, version: versionOf(ws.proposals), proposals: ws.proposals, previous }, options)
  // A component whose source file is gone is a finding too (design answer, 14 Dec 09:45); a path outside the repo counts as gone
  run.findings.push(...missingSources(system, path => { const at = resolve(repo.path, path); return at.startsWith(resolve(repo.path) + sep) && existsSync(at) }))
  const palette = paletteLeft(repo)
  if (palette) run.palette = palette
  const typed = colorsNoName(repo)
  if (typed) run.typed = typed
  const sizes = sizesNoName(repo)
  if (sizes) run.sizes = sizes
  // Said against the last Check when it ran in the conversation this one goes into
  const inThread = !!options.thread && !!previous?.thread && threads(repo).some(t => t.id === previous.thread)
  // Its day shows once it is from an earlier one: "36 findings" from eight days before read as today's beside a new count (22 Dec)
  const reply = { ...checkReply(run, inThread ? previous : undefined), at: run.at }
  const asked = retried(previous, revision, options.retry) && run.thread ? threads(repo).find(t => t.id === run.thread) : undefined
  if (asked) saveThread(repo, { ...asked, messages: [...asked.messages, { role: 'user', text: 'Try again.' }, reply] })
  else if (options.thread) {
    // One "Check the system" conversation for the project: each Check adds its ask and answer to it (design 16 Dec 12:30)
    const kept = threads(repo).find(t => t.id === previous?.thread) || threads(repo).find(t => t.title === 'Check the system')
    if (kept) { saveThread(repo, { ...kept, messages: [...kept.messages, { role: 'user', text: 'Check the system.' }, reply] }); run.thread = kept.id }
    else {
    const thread: Thread = { id: randomUUID(), title: 'Check the system', provider: getSettings().profile.provider, created: run.at, messages: [{ role: 'user', text: 'Check the system.' }, reply] }
    saveThread(repo, thread)
    run.thread = thread.id
    }
  }
  if (options.thread && !asked) {
    const into = threads(repo).find(t => t.id === run.thread)
    if (into) asked_before.set(repo.path, { run: previous, thread: run.thread!, messages: into.messages.slice(0, -2) })
  }
  writeData(repo, file, run)
  return run
}
/** What a Check sent from the conversation replaced, so Stop can put it back (coordinator 16 Dec 12:45) */
const asked_before = new Map<string, { run: CheckRun | null; thread: string; messages: Thread['messages'] }>()
/** Stop on a Check sent as a message: the last results stay, and the turn reads "Stopped." as any stopped turn does */
export function stopCheck(repo: Repo) {
  const before = asked_before.get(repo.path)
  asked_before.delete(repo.path)
  const thread = before && threads(repo).find(t => t.id === before.thread)
  if (!before || !thread) return { thread: null }
  writeData(repo, file, before.run)
  const saved: Thread = { ...thread, messages: [...before.messages, { role: 'user', text: 'Check the system.' }, { role: 'assistant', text: 'Stopped.', error: true }] }
  saveThread(repo, saved)
  return { thread: saved }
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

/** Drafts the change a finding's action names, and says so in the conversation that ran Check. */
export function fixFinding(repo: Repo, id: string, choice?: 'disabled' | 'readable') {
  const run = runCheck(repo)
  const finding = run.findings.find(f => f.id === id)
  if (!finding) throw new Error('That finding is gone. The code or the system changed since Check ran.')
  const draft = finding.kind === 'type-scale' ? typeScaleDraft(readSystem(repo).system, sources(repo)) : fixFor(readSystem(repo).system, finding, choice)
  if (!draft) throw new Error('This finding has no change Declar can draft.')
  const proposal = draftProposal(repo, draft, 'Declar')
  run.fixes = { ...run.fixes, [proposal.id]: finding }
  writeData(repo, file, run)
  const thread = threads(repo).find(t => t.id === run.thread)
  if (thread) {
    const text = draftedLine(finding, draft.title, matchNote(readSystem(repo).system, draft, finding))
    thread.messages.push({ role: 'user', text: chosenLabel(finding, choice) ?? draft.title }, { role: 'assistant', text, proposals: [proposal.id] })
    saveThread(repo, thread)
  }
  return proposal
}

/** D112 Fix all: one change for every finding shown that has one fix; Declar asks about the rest (shared/check-run.ts) */
export function fixAll(repo: Repo, area?: Area) {
  const last = lastCheck(repo)
  if (!last) throw new Error('Run Check first.')
  // A run saved by an older version doesn't say where on its line each value stands, so the code is read again
  const run = last.findings.some(f => f.kind === 'hard-coded' && f.places?.some(p => !p.spans)) ? runCheck(repo) : last
  const turn = fixAllTurn(run, readSystem(repo).system, area)
  const proposal = turn.draft ? draftProposal(repo, turn.draft, 'Declar', undefined, { kind: 'check', thread: run.thread ?? '', ...turn.origin }) : undefined
  if (proposal) { run.fixAll = { proposal: proposal.id, findings: turn.fixed }; writeData(repo, file, run) }
  const thread = threads(repo).find(t => t.id === run.thread)
  if (thread) {
    thread.messages.push({ role: 'user', text: turn.ask }, { role: 'assistant', text: turn.text, ...(proposal ? { proposals: [proposal.id] } : {}), ...(turn.next.length ? { next: turn.next } : {}) })
    saveThread(repo, thread)
  }
  return { proposal }
}

/** Keep them for now: the answer goes into Check's conversation, and the question's buttons go (D108) */
export function keepSizes(repo: Repo) {
  const run = lastCheck(repo)
  const thread = run && threads(repo).find(t => t.id === run.thread)
  if (!thread) throw new Error('Run Check first.')
  saveThread(repo, { ...thread, messages: [...thread.messages.map(m => m.next ? { ...m, next: undefined } : m), ...keepSizesTurn] })
  return { ok: true }
}

/** After a change from Check or Import from code is applied or rejected, Declar says what happened in that thread. */
export function noteDecision(repo: Repo, id: string, decision: 'apply' | 'reject') {
  const run = lastCheck(repo)
  const imported = importRun(repo)
  const finding = run?.fixes[id]
  const typeScale = decision === 'apply' && imported?.proposal === id
  const threadId = finding ? run!.thread : imported?.proposal === id ? imported.thread : undefined
  const thread = threads(repo).find(t => t.id === threadId)
  // D103: an applied import's captures are the first Approved baseline (Chromatic's first build)
  if (typeScale && imported) try { approveAll(repo, imported.captures, getSettings().profile.name || undefined) } catch { /* a capture that can't be read stays without a state */ }
  if (!thread) { if (typeScale) afterImportApplied(repo); return }
  const ws = workspace(repo)
  // The same number the app shows and Publish names (versionOf): a first import into an empty system is version 1
  const version = versionOf(ws.proposals)
  let text: string
  if (decision === 'reject') text = 'Rejected. Nothing changed.'
  else if (finding) text = appliedLine(finding, version)
  else if (imported?.typeScale === id) text = 'Applied. The font sizes are tokens in Typography now, as version ' + version + '. Publishing opens a pull request.'
  else {
    const captures = listed(imported!.captures).filter(c => c.status === 'done')
    const findings = new Set(captures.flatMap(c => c.marks?.findings.map(f => f.id) ?? [])).size
    text = 'Applied, as version ' + version + '.' + (captures.length ? ' Screens shows where each token is used, with ' + plural(findings, 'finding') + ' across ' + plural(new Set(captures.map(c => c.path)).size, 'screen') + '.' : '') + ' Publishing opens a pull request.'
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

/** D100 (card 13 Dec 22:31): every applied import ends with a Check of the new version, in the import's own reply: one
 *  line, "Checked it: …", with See findings and Publish version N, or "Checked it: nothing to fix in your tokens and stylesheets." with Publish alone. */
export function checkAfterImport(repo: Repo, id: string) {
  const proposal = workspace(repo).proposals.find(item => item.id === id)
  if (!proposal || proposal.status !== 'applied') return
  const origin = proposal.origin as { kind?: string; thread?: string } | undefined
  const imported = importRun(repo)
  const threadId = imported?.proposal === id ? imported.thread : origin && ['figma', 'library', 'references'].includes(origin.kind ?? '') ? origin.thread : undefined
  // Apply closes an open "Before I capture your screens" (design answer, build questions 13 Dec 23:17): no open question sits
  // above an Applied reply; the reply offers Capture screens, which asks first like any capture
  const fromCode = imported?.proposal === id
  const closed = fromCode && imported.status === 'asking'
  if (closed) answerImport(repo, { choice: 'skip' })
  const thread = threadId && threads(repo).find(item => item.id === threadId)
  if (!thread) return
  let line: string, findings = 0
  try { const run = runCheck(repo); findings = run.findings.length; line = checkedLine(run.findings, run.modes, run.oracle) } catch { return }
  // D124: an app whose code writes its styles by hand gets the cleanup next, from Declar's agent (sc-clean-report). One where
  // nothing repeats hears so here (sc-clean-report-nothing)
  const first = fromCode && !imported.cleanup, due = first && writesByHand(repo), nothing = first && !due ? nothingRepeats(repo) : ''
  const version = versionOf(workspace(repo).proposals)
  const next = [...(findings ? [{ icon: 'list-checks', label: 'See findings', action: 'findings' }] : []), { icon: 'git-pull-request', label: 'Publish version ' + version, action: 'publish' },
    ...(closed ? [{ icon: 'app-window', label: 'Capture screens', action: 'capture' }] : []), ...(version === 1 ? useItStep(thread.provider) : [])]
  const messages = [...thread.messages]
  const last = messages.map(message => message.role).lastIndexOf('assistant')
  if (last < 0) return
  messages[last] = { ...messages[last], text: messages[last].text + '\n\n' + (nothing ? nothing + '\n\n' : '') + line, next }
  saveThread(repo, { ...thread, messages })
  if (due) markCleanup(repo, 'due')
}
