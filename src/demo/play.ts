// The browser demo's two examples (D150), played in this page with the shared operations the app itself uses (makeProposal,
// applyChanges). No agent, no account and no server: the answers are written here. What a visitor does lives in this page's
// memory, so a reload starts over.
import { describe, revertDraft } from '../../shared/changes.ts'
import { applyChanges, makeProposal } from '../../shared/system.ts'
import type { ComposerEvent, Provider } from '../../shared/workspace.ts'
import { appliedText, composeTurn, nextFor, scripted } from './script.ts'
import { readProfile, readState, saveState, type DemoState } from './store.ts'

/** What an example's own buttons ask for. Anything else is `undefined`: it needs the computer. */
export function play(action: string, body: Record<string, unknown>): unknown {
  const state = readState(), ws = state.workspace
  if (action === 'stop') return null
  if (action === 'decision') return decide(state, String(body.id), body.decision === 'apply' ? 'apply' : 'reject')
  if (action === 'revert') return revert(state, String(body.id))
  if (action === 'undo') {
    const item = ws.proposals.find(p => p.id === body.id)
    if (!item || item.status !== 'rejected') throw new Error('Only a rejected change can be brought back.')
    item.status = 'pending'; delete item.decided
    saveState(state)
    return ws
  }
  return undefined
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
  // Declar says what happened in the conversation the change came from, and offers what is left to try
  const from = state.threads.find(t => t.messages.some(m => m.proposals?.includes(id)))
  if (from) from.messages.push({ role: 'assistant', text: decision === 'apply' ? appliedText(item.title) : 'Rejected. Nothing changed.', next: nextFor(ws.system) })
  saveState(state)
  return ws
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

const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Stopped', 'AbortError')) }, { once: true })
})

/** The routes that answer one line at a time: the scripted turn. False for anything else. */
export async function playStream<T>(action: string, body: Record<string, unknown>, apply: (event: T) => void, signal?: AbortSignal): Promise<boolean> {
  if (action !== 'compose' || !scripted(String(body.text ?? ''))) return false
  const state = readState()
  // At a reading pace, as an agent answers; the steps and the change are real ones
  for (const event of composeTurn(state, { thread: typeof body.thread === 'string' ? body.thread : undefined, provider: (body.provider as Provider) || readProfile().provider, text: String(body.text) })) {
    await pause(event.type === 'delta' ? 24 : event.type === 'thread' ? 0 : 450, signal)
    if (event.type === 'proposal' || event.type === 'thread') saveState(state)
    ;(apply as (event: ComposerEvent) => void)(event)
  }
  saveState(state)
  return true
}
