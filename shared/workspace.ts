import type { Proposal, System } from './system.ts'

// The agents Declar runs in its composer, each on its own sign-in (card 12 Dec 21:18). Cursor stays an outside agent.
export const providers = ['claude', 'codex', 'opencode', 'grok'] as const
export type Provider = typeof providers[number]
export const providerNames = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', grok: 'Grok Build' } as const satisfies Record<Provider, string>
// What each agent's own sign-in is, run in a terminal on the person's account
export const signInCommands = { claude: 'claude auth login', codex: 'codex login', opencode: 'opencode auth login', grok: 'grok login', github: 'gh auth login --web' } as const
export type Profile = { name: string; initials: string; theme: 'system' | 'light' | 'dark'; provider: Provider }
export const defaultProfile: Profile = { name: 'Local user', initials: 'LU', theme: 'system', provider: 'claude' }

export type Repo = { id: string; path: string; name: string; branch: string; opened?: string }
export type Workspace = { repo: Repo; initialized: boolean; system: System; revision: string; proposals: Proposal[]; remote?: string; library?: string }
// What a turn can carry beyond its text: the steps Declar took, one question the person decides, and the next steps offered under the reply.
export type TurnStep = { label: string; detail?: string; bad?: boolean }
export type TurnQuestion = { proposal: string; text: string; options: { value: string; label: string; note?: string }[]; answer?: string; index?: number; of?: number; id?: string }
export type TurnNext = { icon: string; label: string; action: string }
// A reference the person gave to start from: a link, or an image read in the browser (its size and measured palette; the picture is not kept).
export type Reference = { kind: 'link'; url: string } | { kind: 'image'; name: string; width: number; height: number; palette: { hex: string; share: number }[] }
export type ChatMessage = { role: 'user' | 'assistant'; text: string; proposals?: string[]; sources?: string[]; error?: boolean; steps?: TurnStep[]; question?: TurnQuestion; next?: TurnNext[]
  // An agent run's record: the steps it took ("see what I did") and how long it ran
  log?: TurnStep[]; seconds?: number }
export type Thread = { id: string; title: string; provider: Provider; session?: string; messages: ChatMessage[]; created: string; kind?: 'references' | 'library' | 'figma'; references?: Reference[]; facts?: unknown[] }
export type ComposerEvent =
  | { type: 'delta'; text: string }
  | { type: 'activity'; text: string }
  | { type: 'step'; step: TurnStep }
  | { type: 'proposal'; id: string }
  | { type: 'source'; key: string }
  | { type: 'session'; id: string }
  | { type: 'thread'; thread: Thread }
  | { type: 'error'; text: string }
export type ProviderState = { state: 'ready' | 'unavailable' | 'signed-out'; account?: string; avatar?: string }
export type Connections = Record<Provider, ProviderState> & { github: ProviderState }
export type Boot = { appRepo?: string; current: Repo; openError?: string; recent: Repo[]; profile: Profile; dataPath: string; version: string; onboarded?: boolean }
// What a project card needs: the repo, and a glimpse of its system in its own values.
export type Project = Repo & { title: string; initialized: boolean; colors: string[]; font?: string; pending: number; remote?: string }
