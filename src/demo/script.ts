// The browser demo's conversation (D085; design answers 1, 3 and 4, 13 Dec 17:15). Two prompts run: Check the system (the
// real Check, through the check route) and Make cards rounder (one pending change, r.object from {radius.14} to {radius.20},
// the same in Light and Dark). Anything else typed gets one fixed line and the two prompts as buttons.
import { yours } from '../../shared/platform.ts'
import { makeProposal, type Proposal } from '../../shared/system.ts'
import type { ChatMessage, ComposerEvent, Provider, Thread, TurnNext, TurnStep } from '../../shared/workspace.ts'
import type { DemoState } from './store.ts'

export const prompts = { check: 'Check the system', rounder: 'Make cards rounder' }
export const demoNext: TurnNext[] = [
  { icon: 'list-checks', label: prompts.check, action: 'check' },
  { icon: 'square', label: prompts.rounder, action: 'ask:' + prompts.rounder }
]
/** The demo's only conversation at start: Declar's line from sc-demo-overview and the two prompts */
export const opening: ChatMessage = { role: 'assistant', text: 'This is Declar Starter, an example system. In the demo I can run two things for you.', next: demoNext }
export const onlyThese = 'In the demo I can run these two. Run Declar on ' + yours + ' for the rest.'
const asked = (text: string, prompt: string) => text.trim().replace(/[.!]+$/, '').toLowerCase() === prompt.toLowerCase()
/** "Check the system", typed or picked, runs Check itself */
export const asksCheck = (text: string) => asked(text, prompts.check)

const rounder = { id: 'r.object', from: '{radius.14}', to: '{radius.20}' }
function rounderDraft(state: DemoState) {
  const { system, revision, proposals } = state.workspace
  const token = system.tokens[rounder.id]
  if (!token || token.value !== rounder.from) return undefined
  const changes = [{ kind: 'token' as const, id: rounder.id, value: { ...token, value: rounder.to } }]
  // Asking again opens the same change, as Check's fixes and code tokens do
  const open = proposals.find(p => p.status === 'pending' && p.base === revision && JSON.stringify(p.changes) === JSON.stringify(changes))
  if (open) return open
  const proposal: Proposal = makeProposal({ title: prompts.rounder, rationale: 'Cards round with r.object. It points to radius.20 (20px) instead of radius.14 (14px), the same in Light and Dark.', changes }, system, revision, 'Declar')
  state.workspace = { ...state.workspace, proposals: [proposal, ...proposals] }
  return proposal
}

/** One turn of the composer, as the server's composer tells it: the thread, what Declar does, the answer, the thread again */
export function* composeTurn(state: DemoState, input: { thread?: string; provider: Provider; text: string }): Generator<ComposerEvent> {
  const now = new Date().toISOString()
  const existing = input.thread ? state.threads.find(t => t.id === input.thread) : undefined
  const thread: Thread = existing ?? { id: crypto.randomUUID(), title: input.text.slice(0, 54), provider: input.provider, created: now, messages: [] }
  thread.messages.push({ role: 'user', text: input.text })
  state.threads = [thread, ...state.threads.filter(t => t.id !== thread.id)]
  yield { type: 'thread', thread: structuredClone(thread) }
  const answer: ChatMessage = { role: 'assistant', text: onlyThese, next: demoNext, seconds: 1, at: now }
  if (asked(input.text, prompts.rounder)) {
    const token = state.workspace.system.tokens[rounder.id]
    const log: TurnStep[] = []
    yield { type: 'activity', text: 'Using mcp__declar__read_entry' }
    log.push({ label: 'Read ' + rounder.id, detail: typeof token?.value === 'string' && /^\{.+\}$/.test(token.value) ? 'points to ' + token.value.slice(1, -1) : undefined })
    yield { type: 'step', step: log[0] }
    const proposal = rounderDraft(state)
    if (proposal) {
      yield { type: 'activity', text: 'Using mcp__declar__propose_change' }
      log.push({ label: 'Drafted 1 change', detail: 'pending' })
      yield { type: 'step', step: log[1] }
      yield { type: 'proposal', id: proposal.id }
      Object.assign(answer, { text: 'Drafted it as one change: r.object points to radius.20 (20px) instead of radius.14 (14px), the same in Light and Dark. It waits in Changes.', next: undefined, proposals: [proposal.id], log })
    } else Object.assign(answer, { text: 'Cards already use radius.20. Start over to try it again.', next: undefined, log })
  }
  for (const word of answer.text.split(/(?<= )/)) yield { type: 'delta', text: word }
  // Only the latest answer keeps its next steps
  for (const message of thread.messages) if (message.next) message.next = undefined
  thread.messages.push(answer)
  yield { type: 'thread', thread: structuredClone(thread) }
}
