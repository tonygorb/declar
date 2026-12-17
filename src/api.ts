import type { HomeState } from '../server/home.ts'
import { applyChanges, exportSystem, importTokens, modesOf, makeProposal, validateSystem, type Draft, type ExportFormat, type System } from '../shared/system.ts'
import { starterSystem } from '../shared/starter.ts'
import { defaultProfile, type Boot, type ComposerEvent, type Connections, type Profile, type Project, type Provider, type Repo, type Thread, type Workspace } from '../shared/workspace.ts'
import type { LibraryData, LibraryEntry } from '../server/library.ts'
import type { AgentId, AgentsStatus, agentsOverview } from '../server/agents.ts'
import type { Limits, Run } from '../server/usage.ts'
import type { GithubSetup } from '../server/gh.ts'

export const isPublic = import.meta.env.MODE === 'demo'
const sampleRepo = { id: 'example', path: 'declar/example', name: 'declar/example', branch: 'main' }
const scope = (repo: string) => '/api/workspace/' + repo
const exampleKey = 'declar-example-v1'
export const exampleProposal = '9f129aad-b13c-4213-8a4b-a5d1f31f175b'

function readBrowser<T>(key: string, defaultValue: T): T {
  try { const value = localStorage.getItem(key); return value ? JSON.parse(value) : defaultValue }
  catch { return defaultValue }
}

function sampleState(): Workspace {
  const revision = 'example-start'
  const proposal = makeProposal({
    title: 'Clarify destructive actions', rationale: 'A destructive action needs a different treatment from routine form actions.',
    changes: [{ kind: 'guideline', id: 'destructive-actions', value: { name: 'Destructive actions', body: 'Use a labeled destructive button for irreversible changes. Confirm the action with a dialog that names the item and explains what will happen.' } }]
  }, starterSystem, revision, 'Example agent')
  return { repo: sampleRepo, initialized: true, revision, system: structuredClone(starterSystem), proposals: [{ ...proposal, id: exampleProposal }] }
}

export const exampleThreads: Thread[] = [{
  id: 'example-thread', provider: 'claude', title: 'Review button usage', created: '2026-12-11',
  messages: [
    { role: 'user', text: 'Which button should I use for saving settings?' },
    { role: 'assistant', text: 'Use the **primary Button** for Save changes. If there’s a Cancel action, give it the secondary treatment.\n\nI also drafted a rule for destructive actions so that decision is available next time.', sources: ['component:button', 'guideline:action-hierarchy'], proposals: [exampleProposal] }
  ]
}]

export async function request<T>(path: string, payload?: unknown): Promise<T> {
  // The browser demo (D085) answers in this browser: one branch at the transport, so every screen goes through it
  if (isPublic) { const demo = await import('./demo/api.ts'); return demo.demoRequest(path, payload) as T }
  // A stopped server fails the fetch itself: say so in the app's words, not the browser's "Failed to fetch"
  const res = await fetch(path, payload === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
  }).catch(() => { throw new Error('The local Declar service is unavailable.') })
  if (!res.headers.get('content-type')?.includes('application/json')) throw new Error('The local Declar service is unavailable.')
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'This action did not complete.')
  return data
}

function saveExample(state: Workspace) { localStorage.setItem(exampleKey, JSON.stringify(state)); return state }
export const resetExample = () => saveExample(sampleState())
export const example = () => readBrowser(exampleKey, sampleState())
export const isExample = (repo: string) => repo === sampleRepo.id
// The local app's read-only example (no project yet); in the browser demo the same repo is live, served by src/demo
const local = (repo: string) => isExample(repo) && !isPublic

export const api = {
  boot: (): Promise<Boot> => request('/api/boot'),
  /** The font picker's families: Google Fonts, Fontshare, this Mac (server/fonts.ts) */
  fonts: (): Promise<{ google: string[]; fontshare: string[]; mac: string[]; load: boolean }> => request('/api/fonts'),
  workspace: (repo: string): Promise<Workspace> => local(repo) ? Promise.resolve(example()) : request(scope(repo)),
  open: (path: string) => request<Workspace>('/api/workspace/open', { path }),
  /** sc-library-duplicate-update: what Duplicate would update in a folder that holds an older release, or null */
  libraryUpdate: (id: string, path: string) => request<{ update: { from: string; to: string; changes: number; added: number; unchanged: number } | null }>('/api/library/' + id + '/update', { path }),
  /** A folder's repo, its system's version and what an import would find; adds no project */
  folder: (path: string) => request<Repo & { held?: number; scan: { file?: string; colors: number; tokens: number; modes: string[]; issues: string[]; summary?: string; files?: string[]; kind?: string; findings?: number; colorValues?: number; js?: { name: string; state: 'read' | 'missing' | 'failed'; reason?: string } } }>('/api/folder', { path }),
  // The local app lists only the person's own projects: no Declar Starter example (card 15 Dec 13:26, "Remove it entirely";
  // sc-projects, sc-states-2). In the browser demo, Starter is the live project the demo's own answer describes (D085)
  projects: (): Promise<Project[]> => request<Project[]>('/api/projects').then(list => isPublic ? list : list.filter(item => !isExample(item.id))),
  repos: (): Promise<(Repo & { modified: number; held?: number; stack?: string })[]> => request('/api/repos'),
  chooseFolder: (prompt?: 'repo' | 'system' | 'app') => request<{ path?: string }>('/api/choose-folder', { prompt }),
  // Clone from GitHub (frame clone-github)
  githubRepo: (q: string) => request<{ repo: { slug: string; private: boolean; local?: string; canPush?: boolean } | null }>('/api/github/repo?q=' + encodeURIComponent(q)),
  /** D115: Install gh, Connect GitHub and Open GitHub again, from Publish */
  githubSetup: (action?: 'install' | 'connect' | 'reopen') => action
    ? request<GithubSetup>('/api/github/setup', { action })
    : request<GithubSetup>('/api/github/setup'),
  githubOwners: () => request<{ state: 'ready'; login: string; owners: string[] } | { state: 'signed-out' | 'no-gh' | 'off' }>('/api/github/owners'),
  githubOwnerRepos: (owner: string, yours: boolean) => request<{ slug: string; private: boolean; local?: string }[]>('/api/github/owner-repos?owner=' + encodeURIComponent(owner) + (yours ? '&yours=1' : '')),
  githubRepos: () => request<{ state: 'ready'; login: string; repos: { slug: string; private: boolean; local?: string }[] } | { state: 'signed-out' | 'no-gh' | 'off' }>('/api/github/repos'),
  clonePlace: (slug: string, parent?: string) => request<{ path: string }>('/api/github/place?' + new URLSearchParams({ slug, ...(parent ? { parent } : {}) })),
  clone: (slug: string, path: string) => request<Repo>('/api/github/clone', { slug, path }),
  machine: () => request<{ versions: boolean }>('/api/machine'),
  installTools: () => request<{ opened: boolean }>('/api/install-tools', {}),
  models: (q: string) => request<{ opencode: string[]; ollama: string[]; providers?: string[] }>('/api/models?q=' + encodeURIComponent(q)),
  signIn: (tool: Provider | 'github', install?: boolean) => request<{ command: string; opened: boolean }>('/api/sign-in', { tool, ...(install ? { install } : {}) }),
  scan: (repo: string) => request<{ tailwind?: string; file?: string; colors: number; tokens: number; modes: string[]; issues: string[]; summary?: string; files?: string[]; kind?: string; findings?: number; colorValues?: number; js?: { name: string; state: 'read' | 'missing' | 'failed'; reason?: string } }>(scope(repo) + '/scan'),
  adopt: (repo: string) => request<Workspace['proposals'][number]>(scope(repo) + '/adopt', {}),
  forget: (id: string) => request('/api/forget', { id }),
  trash: (id: string) => request('/api/trash', { id }),
  restore: (id: string) => request('/api/restore', { id }),
  emptyTrash: () => request('/api/trash/empty', {}),
  // The browser demo has no Trash: it has one project and nothing to remove (D085)
  trashed: (): Promise<Project[]> => isPublic ? Promise.resolve([]) : request<Project[]>('/api/trash'),
  onboarded: () => request('/api/onboarded', {}),
  saveSettings: (repo: string, input: { name: string; description?: string; contrast?: 'AA' | 'AAA' }) => request<Workspace>(scope(repo) + '/settings', input),
  reveal: (repo: string) => request(scope(repo) + '/reveal', {}),
  /** Export into Downloads, and show it there (sc-export-done); not in the browser demo */
  saveExport: (name: string, text: string) => request<{ name: string; path: string }>('/api/export/save', { name, text }),
  revealExport: (name: string) => request('/api/export/reveal', { name }),
  init: (repo: string, mode: 'blank' | 'starter', name: string) => request<Workspace>(scope(repo) + '/init', { mode, name }),
  connections: (): Promise<Connections> => request('/api/connections'),
  profile: (profile: Profile): Promise<Profile> => request('/api/profile', profile),
  threads: (repo: string): Promise<Thread[]> => local(repo) ? Promise.resolve(exampleThreads) : request(scope(repo) + '/threads'),
  /** Save from the token panel: applied at once; `undo` puts it back (sc-entry-saved) */
  ownEdit: async (repo: string, input: Draft): Promise<{ version?: string; undo: Draft }> => {
    if (!local(repo)) return request(scope(repo) + '/own-edit', input)
    // The example in the browser keeps no versions: the edit is applied, and Undo applies the values from before
    const state = example()
    const item = makeProposal(input, state.system, state.revision, readBrowser('declar-profile', defaultProfile).name)
    state.system = applyChanges(state.system, item.changes); state.revision = crypto.randomUUID(); saveExample(state)
    return { undo: { title: 'Undo ' + item.title, rationale: 'Put back.', changes: item.changes.map((change, i) => ({ ...change, value: item.before[i] })) as Draft['changes'] } }
  },
  draft: async (repo: string, input: Draft) => {
    if (!local(repo)) return request<Workspace['proposals'][number]>(scope(repo) + '/draft', input)
    const state = example()
    const item = makeProposal(input, state.system, state.revision, readBrowser('declar-profile', defaultProfile).name)
    saveExample({ ...state, proposals: [item, ...state.proposals] })
    return item
  },
  // The Library: open systems shipped with the app. Duplicate makes one pending change (and its conversation) in a repo.
  library: (): Promise<LibraryEntry[]> => request('/api/library'),
  librarySystem: (id: string): Promise<LibraryData & { entry: LibraryEntry }> => request('/api/library/' + id),
  duplicateLibrary: (repo: string, id: string) => request<{ proposal: Workspace['proposals'][number]; thread: Thread }>(scope(repo) + '/library', { id }),
  answerLibrary: (repo: string, id: string, themes: 'all' | 'default') => request<Workspace['proposals'][number]>(scope(repo) + '/library-answer', { id, themes }),
  /** Keep current on a Replaces row, or its Undo (sc-library-replaces) */
  keepLibraryToken: (repo: string, id: string, token: string, keep: boolean) => request<Workspace['proposals'][number]>(scope(repo) + '/library-keep', { id, token, keep }),
  decision: async (repo: string, id: string, decision: 'apply' | 'reject', say?: string) => {
    if (!local(repo)) return request<Workspace>(scope(repo) + '/decision', { id, decision, ...(say ? { say } : {}) })
    const state = example()
    const item = state.proposals.find(proposal => proposal.id === id && proposal.status === 'pending')
    if (!item) throw new Error('This proposal has already been reviewed.')
    if (decision === 'apply') {
      if (item.base !== state.revision) throw new Error('The system changed. Draft a new proposal against the current revision.')
      state.system = applyChanges(state.system, item.changes)
      state.revision = crypto.randomUUID()
    }
    item.status = decision === 'apply' ? 'applied' : 'rejected'
    return saveExample(state)
  },
  import: (repo: string, data: unknown): Promise<ReturnType<typeof importTokens>> =>
    local(repo) ? Promise.resolve(importTokens(data, example().system.tokens, { modes: modesOf(example().system) })) : request(scope(repo) + '/import', data),
  export: (system: System, format: ExportFormat) => exportSystem[format](validateSystem(system)),
  previewPublish: (repo: string) => request<PublishPreview>(scope(repo) + '/publish'),
  publish: (repo: string, input: PublishPreview) => request<{ url: string }>(scope(repo) + '/publish', {
    revision: input.revision, head: input.head, base: input.base, slug: input.slug
  }),
  agents: (repo: string, app?: string): Promise<AgentsStatus> => request(scope(repo) + '/agents' + (app ? '?app=' + encodeURIComponent(app) : '')),
  agentsAppMove: (repo: string, from: string, to?: string): Promise<AgentsStatus> => request(scope(repo) + '/agents-app-move', { from, to }),
  pdf: (name: string, data: string) => request<{ id: string; pages: number; read: number }>('/api/pdf', { name, data }),
  blankPlace: (name?: string) => request<{ path: string; name: string }>('/api/blank' + (name ? '?name=' + encodeURIComponent(name) : '')),
  createFolder: (path?: string) => request<Repo>('/api/folder/new', { path }),
  createBlank: (path?: string) => request<Workspace>('/api/blank', { path }),
  runs: (): Promise<Run[]> => request('/api/runs'),
  limits: (provider: Provider): Promise<Limits> => request('/api/usage/' + provider, {}),
  github: (off: boolean): Promise<Connections> => request('/api/github', { off }),
  agentsOverview: (): Promise<ReturnType<typeof agentsOverview>> => request('/api/agents'),
  // D106: Outside agents in Settings, for every project on this Mac
  agentsGlobal: (): Promise<AgentsStatus> => request('/api/agents/global'),
  agentConnectGlobal: (agent: AgentId): Promise<AgentsStatus> => request('/api/agents/connect', { agent }),
  agentDisconnectGlobal: (agent: AgentId): Promise<AgentsStatus> => request('/api/agents/disconnect', { agent }),
  agentsLine: (repo: string): Promise<{ id: string }> => request(scope(repo) + '/agents-line', {}),
  agentsInstall: (repo: string): Promise<AgentsStatus> => request(scope(repo) + '/agents-install', {}),
  // Connect to an app (D074, D080): where the system lives, the move-in pull request, and each kept-separate app's pin
  home: (repo: string): Promise<HomeState> => request(scope(repo) + '/home'),
  appCheck: (repo: string, app: string): Promise<{ noRemote: boolean; ownSystem: boolean; linked: boolean }> => request(scope(repo) + '/app-check', { app }),
  keepSeparate: (repo: string, app: string, thread?: string, anyway?: boolean): Promise<HomeState> => request(scope(repo) + '/keep-separate', { app, thread, anyway }),
  appUnlink: (repo: string, app: string): Promise<HomeState> => request(scope(repo) + '/app-unlink', { app }),
  moveIn: (repo: string, app: string, thread?: string): Promise<HomeState> => request(scope(repo) + '/move-in', { app, thread }),
  // A choice on a move-in change (D077): Keep, Use or Not a pair for one pair, or Set all to with no pair
  movePick: (repo: string, proposal: string, pick: 'keep' | 'use' | 'unpair', pair?: string): Promise<Workspace> => request(scope(repo) + '/move-pick', { proposal, pick, pair }),
  appUpdate: (repo: string, app: string): Promise<HomeState> => request(scope(repo) + '/app-update', { app }),
  agentConnect: (repo: string, agent: AgentId, app?: string): Promise<AgentsStatus> => request(scope(repo) + '/agents-connect', { agent, app }),
  agentDisconnect: (repo: string, agent: AgentId, app?: string): Promise<AgentsStatus> => request(scope(repo) + '/agents-disconnect', { agent, app }),
  stop: (repo: string, thread: string) => request(scope(repo) + '/stop', { thread }),
  pickAgent: (repo: string, thread: string, provider: Provider): Promise<Thread> => local(repo) ? Promise.reject(new Error('local')) : request(scope(repo) + '/pick-agent', { thread, provider }),
  compose: (repo: string, payload: unknown, apply: (event: ComposerEvent) => void, signal: AbortSignal) => stream(scope(repo) + '/compose', payload, apply, signal, 'Could not start the agent.')
}

/** A POST whose answer comes one JSON line at a time (the composer, Check's steps) */
export async function stream<T>(path: string, payload: unknown, apply: (event: T) => void, signal?: AbortSignal, failed = 'This action did not complete.') {
  if (isPublic) { const demo = await import('./demo/api.ts'); return demo.demoStream(path, payload, apply, signal) }
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal })
  if (!res.ok || !res.body) throw new Error(failed)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    for (;;) {
      const result = await reader.read()
      if (result.done) break
      buffer += result.value
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) if (line.trim()) apply(JSON.parse(line))
    }
    if (buffer.trim()) apply(JSON.parse(buffer))
  } finally { reader.releaseLock() }
}

export type PublishPreview = { slug: string; base: string; head: string; revision: string; before: string; after: string; retry: boolean }

/** The repos on this computer, read once and kept (13 Dec): New project and Duplicate open with their folder row
 *  already final, instead of "Looking for repos…" swapping to a repo (and its lede and recommended way) half a second
 *  later. Each open reads again in the background for the next one. */
export type FoundRepo = Repo & { modified: number; held?: number }
let foundRepos: FoundRepo[] | undefined
let readingRepos: Promise<FoundRepo[]> | undefined
export const knownRepos = () => foundRepos
export function readRepos() {
  readingRepos ??= api.repos().then(list => { foundRepos = list; return list }).finally(() => { readingRepos = undefined })
  return readingRepos
}
