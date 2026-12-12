import type { Proposal, System } from './system.ts'

export type Provider = 'claude' | 'codex'
export type Profile = { name: string; initials: string; theme: 'system' | 'light' | 'dark'; provider: Provider }
export const defaultProfile: Profile = { name: 'Local user', initials: 'LU', theme: 'system', provider: 'claude' }

export type Repo = { id: string; path: string; name: string; branch: string; opened?: string }
export type Workspace = { repo: Repo; initialized: boolean; system: System; revision: string; proposals: Proposal[]; remote?: string }
export type ChatMessage = { role: 'user' | 'assistant'; text: string; proposals?: string[]; sources?: string[]; error?: boolean }
export type Thread = { id: string; title: string; provider: Provider; session?: string; messages: ChatMessage[]; created: string }
export type ComposerEvent =
  | { type: 'delta'; text: string }
  | { type: 'activity'; text: string }
  | { type: 'proposal'; id: string }
  | { type: 'source'; key: string }
  | { type: 'session'; id: string }
  | { type: 'thread'; thread: Thread }
  | { type: 'error'; text: string }
export type ProviderState = { state: 'ready' | 'unavailable' | 'signed-out'; account?: string }
export type Connections = { claude: ProviderState; codex: ProviderState; github: ProviderState }
export type Boot = { appRepo?: string; current: Repo; recent: Repo[]; profile: Profile; dataPath: string; version: string; onboarded?: boolean; gitName?: string }
// What a project card needs: the repo, and a glimpse of its system in its own values.
export type Project = Repo & { title: string; initialized: boolean; colors: string[]; font?: string; pending: number; remote?: string }
