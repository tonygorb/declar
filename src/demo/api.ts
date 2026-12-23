// The browser demo's server (D085): the routes the app calls on Declar Starter, answered in this browser with the same
// shared operations the local server uses (makeProposal, applyChanges, importTokens, Check's run). Everything that needs
// the Mac (publishing, connecting, cloning, Import from code, folders) opens "This runs on your Mac" instead.
import { appliedLine, checkReply, draftedLine, fixAllTurn, keepSizesTurn, retried, runCheckSteps, type CheckEvent, type CheckRun } from '../../shared/check-run.ts'
import { chosenLabel, codeValues, fixFor, matchNote, type Area } from '../../shared/check.ts'
import { typeScaleDraft } from '../../shared/code-tokens.ts'
import { describe, revertDraft } from '../../shared/changes.ts'
import { applyChanges, cardColors, importTokens, makeProposal, modesOf } from '../../shared/system.ts'
import type { ComposerEvent, Connections, Profile, Project, Provider, Thread } from '../../shared/workspace.ts'
import { MacOnly, macEvent } from './mac.ts'
import { composeTurn } from './script.ts'
import { demoRepo, readProfile, readState, saveProfile, saveState, type DemoState } from './store.ts'
/** What the last Check sent as a message replaced, for its Stop */
let checkBefore: { run: CheckRun | null; thread: string; messages: Thread['messages'] } | undefined

const onMac = (): never => { dispatchEvent(new CustomEvent(macEvent)); throw new MacOnly() }

const version = (state: DemoState) => 1 + state.workspace.proposals.filter(p => p.status === 'applied').length
const unavailable = { state: 'unavailable' as const }
// The tile color sc-demo-overview draws for Declar Starter
const project = (state: DemoState): Project => {
  const waiting = state.workspace.proposals.filter(p => p.status === 'pending')
  return { ...demoRepo, title: state.workspace.system.name, initialized: true, colors: cardColors(state.workspace.system), pending: waiting.length, ...(waiting[0] ? { latest: { id: waiting[0].id, title: waiting[0].title } } : {}) }
}

const scoped = /^\/api\/workspace\/([^/]+)(?:\/([a-z-]+))?$/
/** One request, as server/http.ts answers it */
export function demoRequest(path: string, payload?: unknown): unknown {
  const url = new URL(path, location.origin)
  const p = url.pathname, body = (payload ?? {}) as Record<string, unknown>
  const state = readState()
  if (p === '/api/boot') return { current: demoRepo, recent: [], profile: readProfile(), dataPath: 'In this browser', version: '0.1.0', onboarded: true }
  if (p === '/api/projects') return [project(state)]
  if (['/api/repos', '/api/library', '/api/runs', '/api/agents'].includes(p) && payload === undefined) return []
  if (p === '/api/connections') return { claude: unavailable, codex: unavailable, opencode: unavailable, grok: unavailable, github: unavailable } satisfies Connections
  if (p === '/api/profile' && payload) return saveProfile(payload as Profile)
  if (p === '/api/onboarded') return null
  if (p.startsWith('/api/usage/')) return { provider: p.slice(11) as Provider, meters: [] }
  const match = p.match(scoped)
  if (!match || match[1] !== demoRepo.id) return onMac()
  const action = match[2] ?? ''
  const ws = state.workspace
  if (!action && payload === undefined) return ws
  if (action === 'threads') return state.threads
  if (action === 'check' && payload === undefined) return state.check
  if (action === 'code') return codeValues([])
  if (action === 'code-context') return []
  if (action === 'stop') return null
  if (action === 'import') return importTokens(payload, ws.system.tokens, { modes: modesOf(ws.system) })
  if (action === 'draft') {
    const item = makeProposal(payload, ws.system, ws.revision, readProfile().name || 'You')
    saveState({ ...state, workspace: { ...ws, proposals: [item, ...ws.proposals] } })
    return item
  }
  if (action === 'decision') return decide(state, String(body.id), body.decision === 'apply' ? 'apply' : 'reject')
  // Stop on a Check sent as a message: the last results stay, and the turn reads "Stopped." (coordinator 16 Dec 12:45)
  if (action === 'check-stop') {
    const before = checkBefore; checkBefore = undefined
    const into = before && state.threads.find(t => t.id === before.thread)
    if (!before || !into) return { thread: null }
    state.check = before.run
    into.messages = [...before.messages, { role: 'user', text: 'Check the system.' }, { role: 'assistant', text: 'Stopped.', error: true }]
    saveState(state); return { thread: into }
  }
  if (action === 'check-keep') {
    const thread = state.threads.find(t => t.id === state.check?.thread)
    if (!thread) throw new Error('Run Check first.')
    thread.messages = [...thread.messages.map(m => m.next ? { ...m, next: undefined } : m), ...keepSizesTurn]
    saveState(state); return { ok: true }
  }
  if (action === 'check-fix-all') return fixAllDemo(state, typeof body.area === 'string' ? body.area as Area : undefined)
  if (action === 'check-fix') return fix(state, String(body.id), body.choice === 'disabled' || body.choice === 'readable' ? body.choice : undefined)
  if (action === 'revert') return revert(state, String(body.id))
  if (action === 'undo') {
    const item = ws.proposals.find(p => p.id === body.id)
    if (!item || item.status !== 'rejected') throw new Error('Only a rejected change can be brought back.')
    item.status = 'pending'; delete item.decided
    saveState(state)
    return ws
  }
  return onMac()
}

function decide(state: DemoState, id: string, decision: 'apply' | 'reject') {
  const ws = state.workspace
  const item = ws.proposals.find(p => p.id === id && p.status === 'pending')
  if (!item) throw new Error('This change has already been reviewed or removed. Go back to Changes for the latest.')
  if (decision === 'apply') {
    if (item.base !== ws.revision) throw new Error('The system changed since this was drafted. Reject it, then ask for it again.')
    ws.system = applyChanges(ws.system, item.changes)
    ws.revision = crypto.randomUUID()
  }
  item.status = decision === 'apply' ? 'applied' : 'rejected'
  // A Check fix: Declar says what happened in the conversation that ran Check (server/check.ts noteDecision)
  const finding = state.check?.fixes[id]
  const thread = finding && state.threads.find(t => t.id === state.check!.thread)
  if (finding && thread) thread.messages.push({ role: 'assistant', text: decision === 'reject' ? 'Rejected. Nothing changed.' : appliedLine(finding, version(state)) })
  saveState(state)
  return ws
}

function fix(state: DemoState, id: string, choice?: 'disabled' | 'readable') {
  const finding = state.check?.findings.find(f => f.id === id)
  if (!state.check || !finding) throw new Error('That finding is gone. The code or the system changed since Check ran.')
  const ws = state.workspace
  const draft = finding.kind === 'type-scale' ? typeScaleDraft(ws.system, []) : fixFor(ws.system, finding, choice)
  if (!draft) throw new Error('This finding has no change Declar can draft.')
  const proposal = makeProposal(draft, ws.system, ws.revision, 'Declar')
  ws.proposals = [proposal, ...ws.proposals]
  state.check.fixes = { ...state.check.fixes, [proposal.id]: finding }
  const thread = state.threads.find(t => t.id === state.check!.thread)
  if (thread) thread.messages.push({ role: 'user', text: chosenLabel(finding, choice) ?? draft.title }, { role: 'assistant', text: draftedLine(finding, draft.title, matchNote(ws.system, draft, finding)), proposals: [proposal.id] })
  saveState(state)
  return proposal
}

// D112 Fix all, as the server does it (server/check.ts fixAll)
function fixAllDemo(state: DemoState, area?: Area) {
  if (!state.check) throw new Error('Run Check first.')
  const ws = state.workspace
  const turn = fixAllTurn(state.check, ws.system, area)
  const proposal = turn.draft ? { ...makeProposal(turn.draft, ws.system, ws.revision, 'Declar'), origin: { kind: 'check' as const, thread: state.check.thread ?? '', ...turn.origin } } : undefined
  if (proposal) { ws.proposals = [proposal, ...ws.proposals]; state.check.fixAll = { proposal: proposal.id, findings: turn.fixed } }
  const thread = state.threads.find(t => t.id === state.check!.thread)
  if (thread) thread.messages.push({ role: 'user', text: turn.ask }, { role: 'assistant', text: turn.text, ...(proposal ? { proposals: [proposal.id] } : {}), ...(turn.next.length ? { next: turn.next } : {}) })
  saveState(state)
  return { proposal }
}

// Revert drafts the opposite of an applied change, reviewed like any other (D031, server/store.ts draftRevert)
function revert(state: DemoState, id: string) {
  const ws = state.workspace
  const item = ws.proposals.find(p => p.id === id)
  if (!item || item.status !== 'applied') throw new Error('Only an applied change can be reverted.')
  const open = ws.proposals.find(p => p.revertOf === id && p.status === 'pending')
  if (open) return open
  const made = { ...makeProposal(revertDraft(item), ws.system, ws.revision, 'Declar'), revertOf: id }
  ws.proposals = [made, ...ws.proposals]
  const thread = state.threads.find(t => t.messages.some(m => m.proposals?.includes(id)))
  if (thread) {
    const rows = describe(ws.system, made).filter(row => row.kind !== 'code')
    const names = rows.map(row => row.name)
    const text = 'Drafted the opposite change' + (names.length ? ' for ' + (names.length > 3 ? names.slice(0, 3).join(', ') + ' and ' + (names.length - 3) + ' more' : names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]) : '') + '. It waits for your review like any other.'
    thread.messages = [...thread.messages.map(m => m.next ? { ...m, next: undefined } : m), { role: 'user', text: 'Revert “' + item.title + '”.' }, { role: 'assistant', text, proposals: [made.id] }]
  }
  saveState(state)
  return made
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Stopped', 'AbortError')) }, { once: true })
})

/** A route that answers one JSON line at a time: Check's steps, and the composer */
export async function demoStream<T>(path: string, payload: unknown, apply: (event: T) => void, signal?: AbortSignal) {
  const match = new URL(path, location.origin).pathname.match(scoped)
  if (!match || match[1] !== demoRepo.id) return onMac()
  const body = (payload ?? {}) as Record<string, unknown>
  if (match[2] === 'check') return void await check(body.thread === true, body.retry === true, apply as (event: CheckEvent) => void)
  if (match[2] !== 'compose') return onMac()
  const state = readState()
  // Declar answers at a reading pace, as an agent streams; the steps and the draft are the real ones
  for (const event of composeTurn(state, { thread: typeof body.thread === 'string' ? body.thread : undefined, provider: (body.provider as Provider) || readProfile().provider, text: String(body.text ?? '') })) {
    await pause(event.type === 'delta' ? 24 : event.type === 'thread' ? 0 : 450, signal)
    if (event.type === 'proposal' || event.type === 'thread') saveState(state)
    ;(apply as (event: ComposerEvent) => void)(event)
  }
  saveState(state)
}

// Check, step by step on the demo's system: no app code, so only the system's own findings (server/check.ts steps)
async function check(thread: boolean, retry: boolean, tell: (event: CheckEvent) => void) {
  const state = readState()
  const { system, revision, proposals } = state.workspace
  const steps = runCheckSteps({ system, code: [], revision, version: version(state), proposals, previous: state.check }, { retry })
  for (let next = steps.next(); ; next = steps.next()) {
    if (!next.done) { tell(next.value); await tick(); continue }
    const run = next.value
    const reply = checkReply(run, thread && state.check?.thread && state.threads.some(t => t.id === state.check!.thread) ? state.check : undefined)
    const askedAgain = retried(state.check, revision, retry) && run.thread ? state.threads.find(t => t.id === run.thread) : undefined
    if (askedAgain) askedAgain.messages.push({ role: 'user', text: 'Try again.' }, reply)
    else if (thread) {
      // One "Check the system" conversation: each Check adds to it (design 16 Dec 12:30)
      const kept = state.threads.find(t => t.id === state.check?.thread) || state.threads.find(t => t.title === 'Check the system')
      if (kept) { kept.messages = [...kept.messages, { role: 'user', text: 'Check the system.' }, reply]; run.thread = kept.id }
      else {
      const made: Thread = { id: crypto.randomUUID(), title: 'Check the system', provider: readProfile().provider, created: run.at, messages: [{ role: 'user', text: 'Check the system.' }, reply] }
      state.threads = [made, ...state.threads]
      run.thread = made.id
      }
    }
    if (thread && !askedAgain) { const into = state.threads.find(t => t.id === run.thread); if (into) checkBefore = { run: state.check ?? null, thread: into.id, messages: into.messages.slice(0, -2) } }
    state.check = run
    saveState(state)
    tell({ type: 'done', run })
    return
  }
}
