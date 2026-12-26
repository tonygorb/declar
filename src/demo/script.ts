// The browser demo's conversation (D150). Two examples run, both written ahead and both seen on the example's screens: Make the
// buttons blue (two new blues, and the button's fill, hover and text point to them) and Try a serif font (one token, which every
// text style uses). Anything else typed opens "This runs on your Mac".
import { yours } from '../../shared/platform.ts'
import { makeProposal, type Change, type Proposal, type System, type Token } from '../../shared/system.ts'
import type { ChatMessage, ComposerEvent, Provider, Thread, TurnNext, TurnStep } from '../../shared/workspace.ts'
import type { DemoState } from './store.ts'

const color = (r: number, g: number, b: number): Token => ({ type: 'color', description: '', value: { colorSpace: 'srgb', components: [r / 255, g / 255, b / 255] } })
type Example = { label: string; icon: string; does: string; did: string; read: string; changes: (system: System) => Change[]; made: (system: System) => boolean }
export const examples: Example[] = [
  {
    label: 'Make the buttons blue', icon: 'palette', does: 'The app’s main color turns blue: buttons, switches and the chart.', did: 'Buttons, switches and the chart are blue now.', read: 'Read the button’s colors',
    made: ({ tokens }) => !!tokens['blue.600'],
    changes: ({ tokens }) => {
      const at = (id: string, value: string) => ({ kind: 'token' as const, id, value: { ...tokens[id], value, modes: { ...tokens[id].modes, Dark: value } } })
      return [{ kind: 'token', id: 'blue.600', value: color(37, 99, 235) }, { kind: 'token', id: 'blue.700', value: color(29, 78, 216) },
        at('primary.fill', '{blue.600}'), at('primary.fill-hover', '{blue.700}'), at('on.primary', '{gray.0}')]
    }
  },
  {
    label: 'Try a serif font', icon: 'text-aa', does: 'Every text switches to a serif font.', did: 'Every text is in a serif font now, on every card.', read: 'Read the font every text uses',
    made: ({ tokens }) => (tokens.sans.value as string[])[0] === 'Georgia',
    changes: ({ tokens }) => [{ kind: 'token', id: 'sans', value: { ...tokens.sans, value: ['Georgia', 'ui-serif', 'serif'] } as Token }]
  }
]
export const demoNext: TurnNext[] = examples.map(({ icon, label }) => ({ icon, label, action: 'ask:' + label }))
const asked = (text: string) => examples.find(({ label }) => text.trim().replace(/[.!]+$/, '').toLowerCase() === label.toLowerCase())
/** A message with a written answer */
export const scripted = (text: string) => !!asked(text)
export const opening: ChatMessage = { role: 'assistant', text: 'This is an example app. Declar keeps an app’s design in one place: change it once, and every screen follows. Try one, and see it before you keep it.', next: demoNext }
/** What follows an applied change: the example not played yet, or the way to run it on your own app */
export const nextFor = (system: System): TurnNext[] => {
  const left = demoNext.filter((_, i) => !examples[i].made(system))
  return left.length ? left : [{ icon: 'download-simple', label: 'Run it on ' + yours, action: 'mac' }]
}
/** What the page and the conversation say once a change is applied */
export const didOf = (title: string) => examples.find(({ label }) => label === title)?.did
export const appliedText = (title: string) => 'Done. ' + (didOf(title) ?? 'The screens show it.') + ' You asked once, and it changed everywhere. In your own app, Publish sends it to your code as a pull request.'
/** The line under Preview's title: the last change kept, or what the page is */
export const previewLine = (proposals: Proposal[]) => {
  const last = proposals.filter(p => p.status === 'applied').sort((a, b) => (b.decided ?? b.created).localeCompare(a.decided ?? a.created))[0]
  return (last && didOf(last.title)) ?? 'An example app. Change its design once, and every screen follows.'
}
/** The same line for a system in the Library */
export const libraryOpening = ({ name, org }: { name: string; org: string }): ChatMessage => ({
  role: 'assistant',
  text: 'This is ' + org + (org.endsWith('s') ? '’ ' : '’s ') + name + ', read-only. Open any page to look around. To duplicate it, run Declar on ' + yours + '.'
})

function draft(state: DemoState, example: Example) {
  const { system, revision, proposals } = state.workspace
  if (example.made(system)) return undefined
  // Asking again opens the same change
  const open = proposals.find(p => p.status === 'pending' && p.base === revision && p.title === example.label)
  if (open) return open
  const proposal = makeProposal({ title: example.label, rationale: example.does, changes: example.changes(system) }, system, revision, 'Declar')
  state.workspace = { ...state.workspace, proposals: [proposal, ...proposals] }
  return proposal
}

/** One turn of the composer, as the server's composer tells it: the thread, what Declar does, the answer, the thread again */
export function* composeTurn(state: DemoState, input: { thread?: string; provider: Provider; text: string }): Generator<ComposerEvent> {
  const example = asked(input.text)!
  const now = new Date().toISOString()
  const existing = input.thread ? state.threads.find(t => t.id === input.thread) : undefined
  const thread: Thread = existing ?? { id: crypto.randomUUID(), title: input.text.slice(0, 54), provider: input.provider, created: now, messages: [] }
  thread.messages.push({ role: 'user', text: input.text })
  state.threads = [thread, ...state.threads.filter(t => t.id !== thread.id)]
  yield { type: 'thread', thread: structuredClone(thread) }
  const answer: ChatMessage = { role: 'assistant', text: '', seconds: 1, at: now }
  const log: TurnStep[] = []
  yield { type: 'activity', text: 'Using mcp__declar__read_entry' }
  log.push({ label: example.read })
  yield { type: 'step', step: log[0] }
  const proposal = draft(state, example)
  if (proposal) {
    yield { type: 'activity', text: 'Using mcp__declar__propose_change' }
    log.push({ label: 'Drafted 1 change', detail: 'pending' })
    yield { type: 'step', step: log[1] }
    yield { type: 'proposal', id: proposal.id }
    Object.assign(answer, { text: example.does + ' Compare Now and After, then apply it if you like it.', proposals: [proposal.id], log })
  } else Object.assign(answer, { text: example.did + ' Reload the page to start over.', next: nextFor(state.workspace.system), log })
  for (const word of answer.text.split(/(?<= )/)) yield { type: 'delta', text: word }
  // Only the latest answer keeps its next steps
  for (const message of thread.messages) if (message.next) message.next = undefined
  thread.messages.push(answer)
  yield { type: 'thread', thread: structuredClone(thread) }
}
