import { lastPart, onMac } from './platform.ts'
import type { Proposal, System } from './system.ts'
import type { SummaryFacts } from './changes.ts'

// The agents Declar runs in its composer, each on its own sign-in (card 12 Dec 21:18). Cursor stays an outside agent.
export const providers = ['claude', 'codex', 'opencode', 'grok'] as const
export type Provider = typeof providers[number]
export const providerNames = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', grok: 'Grok Build' } as const satisfies Record<Provider, string>
// What each agent's own sign-in is, run in a terminal on the person's account
export const signInCommands = { claude: 'claude auth login', codex: 'codex login', opencode: 'opencode auth login', grok: 'grok login', github: 'gh auth login --web' } as const
/** Each agent's official install command (build questions 15 Dec 18:05, A2; checked against each one's docs that day) */
export const installCommands = {
  claude: 'curl -fsSL https://claude.ai/install.sh | bash', codex: 'npm install -g @openai/codex',
  opencode: 'curl -fsSL https://opencode.ai/v2/install | bash', grok: 'curl -fsSL https://x.ai/cli/unified/install.sh | bash'
} as const
/** The same on Windows, in PowerShell (code.claude.com/docs/en/setup, opencode.ai/docs, docs.grok.com/build/overview; read 22 Dec) */
const windowsInstalls = {
  claude: 'irm https://claude.ai/install.ps1 | iex', codex: installCommands.codex,
  opencode: 'npm install -g @opencode/cli', grok: 'irm https://x.ai/cli/unified/install.ps1 | iex'
} as const
// Where those installers put the agent. The terminal that ran one doesn't look there until it is opened again
const fresh = 'PATH=$HOME/.local/bin:$HOME/.opencode/bin:$PATH '
/** What Terminal runs for an agent: its sign-in, after its install when it isn't on this computer yet */
export const terminalCommand = (tool: keyof typeof signInCommands, install = false, platform = 'darwin') =>
  // Windows' own PowerShell has no &&
  (install && tool in installCommands ? platform === 'win32' ? windowsInstalls[tool as keyof typeof installCommands] + '; ' : installCommands[tool as keyof typeof installCommands] + ' && ' + (tool === 'codex' ? '' : fresh) : '') + signInCommands[tool]
// The name is Declar's own, asked in the first run and kept on this computer (D063); the photo is one the person added here.
// GitHub is optional: it brings only its photo (when none is added here) and Publish.
// noAgent: the agent question was skipped in the first run (D068); Declar asks for one the first time a message is sent
// model: the model the agent runs (OpenCode's provider/model), when one was picked for it (First run 1b)
export type Profile = { name: string; initials: string; theme: 'system' | 'light' | 'dark'; provider: Provider; photo?: string; noAgent?: boolean; model?: string }
export const defaultProfile: Profile = { name: '', initials: '', theme: 'system', provider: 'claude' }
/** The initial an avatar shows until a photo is added (D063): the name's first letter. */
export const initialOf = (name: string) => [...name.trim()].find(c => /[\p{L}\p{N}]/u.test(c))?.toUpperCase() ?? ''

export type Repo = { id: string; path: string; name: string; branch: string; opened?: string }
export type Workspace = { repo: Repo; initialized: boolean; system: System; revision: string; proposals: Proposal[]; remote?: string; library?: string; /** The base branch this copy matched when Update from main brought Declar's merged pull request in (sc-publish-up-to-date) */ synced?: string
  /** The repo is an app a dev script runs, so Preview shows its own screens (D118) */ app?: boolean }
// What a turn can carry beyond its text: the steps Declar took, one question the person decides, and the next steps offered under the reply.
export type TurnStep = { label: string; detail?: string; bad?: boolean }
export type TurnQuestion = { proposal: string; text: string; options: { value: string; label: string; note?: string }[]; answer?: string; index?: number; of?: number; id?: string }
export type TurnNext = { icon: string; label: string; action: string }
// A reference the person gave to start from: a link, or an image read in the browser (its size and measured palette; the picture is not kept).
/** What you dropped or pasted in the first run, shown in your message with its kind's mark in place of the words (design
 *  components.py attach(), 15 Dec 19:19): a Figma file, a link, an image, a PDF */
export type Shown = { kind: 'figma' | 'link' | 'image' | 'pdf'; name: string }
export type Reference = { kind: 'link'; url: string } | { kind: 'image'; name: string; width: number; height: number; palette: { hex: string; share: number }[] }
  /** A PDF: its first pages rendered on this Mac (server/pdf.ts) and measured like a picture (build questions 15 Dec 18:45) */
  | { kind: 'pdf'; name: string; id: string; pages: number; read: number; palette: { hex: string; share: number }[] }
export type ChatMessage = { role: 'user' | 'assistant'; text: string; attached?: string[]; items?: Shown[]; proposals?: string[]; sources?: string[]; error?: boolean; /** An error Declar can name: the text is its error line (Update from main) */ failed?: boolean; steps?: TurnStep[]; question?: TurnQuestion; next?: TurnNext[]
  // An agent run's record: the steps it took ("see what I did") and how long it ran
  log?: TurnStep[]; seconds?: number; at?: string
  /** A rejection sent to Declar (sc-review-redo): the screen it names leads the message as a Rejected status */ rejected?: string
  /** A redo that couldn't run: the reply alone, with no run line (sc-review-rejected) */ bare?: boolean
  /** A redo's draft, captured in a preview copy: its card's footer (sc-review-redo) */ preview?: string
  /** The run line's verb when it isn't "Done": "Captured 8 screens in 38s" (sc-review-changed); its steps ran the app */ done?: string
  /** Declar's message about an import, written out again from these when read (shared/changes.ts summaryText) */ facts?: SummaryFacts
  /** D132 (ah-rule-offer): a rule Declar offers to save as a guideline; saved or dismissed once the person picks (Not now: the
   *  buttons go, nothing saved) */ rule?: { name: string; body: string; state?: 'saved' | 'dismissed' }
  /** D132 (ah-rule-guideline): "Saved as a rule.", with the applied change that added the guideline, for its Undo */ savedRule?: { change: string; name: string } }
export type Thread = { id: string; title: string; provider: Provider; session?: string; messages: ChatMessage[]; created: string; kind?: 'references' | 'library' | 'figma' | 'move-in' | 'described'; references?: Reference[]; facts?: unknown[]
  /** D126 K2: a references conversation started on a project that had a system: its drafts ask keep, replace or merge */
  second?: true }
export type ComposerEvent =
  | { type: 'delta'; text: string }
  | { type: 'activity'; text: string }
  | { type: 'step'; step: TurnStep }
  | { type: 'proposal'; id: string }
  | { type: 'source'; key: string }
  | { type: 'session'; id: string }
  | { type: 'thread'; thread: Thread }
  | { type: 'error'; text: string }
  /** D132: Declar's agent offers a rule (offer_rule) */
  | { type: 'rule'; name: string; body: string }
export type ProviderState = { state: 'ready' | 'unavailable' | 'signed-out'; account?: string; avatar?: string; off?: boolean }
export type Connections = Record<Provider, ProviderState> & { github: ProviderState }
/** An app's folder that Git doesn't keep yet, such as a downloaded zip: what to do, wherever the folder was chosen */
export const noGitLine = (folder: string) => `${folder} doesn’t use Git yet, and Declar needs it to keep versions. In a terminal, run git init in that folder, then choose it again.`
export const isNoGitLine = (message = '') => message.endsWith(noGitLine(''))
export type Boot = { appRepo?: string; current: Repo; openError?: string; recent: Repo[]; profile: Profile; dataPath: string; version: string; onboarded?: boolean; favicons?: string }
// What a project card needs: the repo, and a glimpse of its system in its own values.
/** pending: how many changes wait for review, drafts included; latest: the newest of them, for Home's line (D095) */
// The project's color, picked in Project settings (sc-project-color): the system's own color unless one of these is picked.
// Kept per person in Declar's settings, never in the repo. Values are the design's --mark-* hues and --red-600.
// sc-project-color round 2 (20 Dec 22:59): no Gray, Default (the system's own color, gray without one) covers it
export const projectMarks = { Blue: '#2563EB', Teal: '#0891B2', Green: '#16A34A', Orange: '#EA580C', Purple: '#9333EA', Red: '#CF2F36' } as const
export type MarkName = keyof typeof projectMarks
export type Project = Repo & { title: string; initialized: boolean; colors: string[]; /** The picked color's name, when one is picked */ mark?: MarkName; font?: string; pending: number; latest?: { id: string; title: string }; remote?: string
  /** In Trash (D099): when it was removed and how many days Declar still keeps it */ removedAt?: string; daysLeft?: number
  /** In Trash: the apps connected to its system (apps.json), by folder name, which Delete now cuts off (sc-remove-project-connected) */ apps?: string[] }

/** A system's version as Declar counts it: 1, plus one for each change applied on top of a system file (D065: "Has a system · version N") */
export const versionOf = (proposals: { status: string; base: string }[]) => Math.max(1, 1 + proposals.filter(item => item.status === 'applied' && item.base !== 'empty').length)

/** The first system an outside agent drafted, waiting for review in an app that has none yet (sc-first-run-app-draft) */
export const waitingFirst = (workspace: Pick<Workspace, 'initialized' | 'proposals'>) => workspace.initialized ? undefined : workspace.proposals.find(item => item.status === 'pending' && item.origin?.kind === 'agent')

/** Said where versions can't be kept yet, in the first run and Start blank. Never "Git" (D056; build questions 13 Dec 12:25). */
export const noToolsLine = onMac ? 'Declar needs Apple’s command line tools to keep versions. Install them, then come back.'
  : 'Declar needs Git to keep versions. Install it from git-scm.com, then come back.'
/** Start blank, when Git is there but fails in the chosen folder (build questions, onboarding copy follow-ups, 13 Dec). The
 *  technical error goes to the server's log only; New project offers Choose another folder with it. */
/** Declar's first turn in an empty system (sc-blank-overview, D056 as redone on #172-#175): one sentence, and every way to
 *  start sits here only, never on the page as well */
/** The step that sets Declar up in the agent the person already codes with (D136, D155) */
export const useItIn = (name: string) => ({ icon: 'plugs-connected', label: 'Use it in ' + name, action: 'outside-agents' })
/** A blank system's first turn; one inside an app has nothing to connect, so it ends with `useIn`, the agent in the composer,
 *  while no outside agent is set up (sc-blank-overview-app, sc-blank-overview-app-connect) */
/** `unread`: the app's code holds a look Declar can't read, so an empty system says why it is (sc-blank-overview-unread) */
/** `styles`: its stylesheet holds a look nobody imported yet, or an import was rejected: never "empty" (sc-import-rejected) */
export type FoundStyles = { file: string; tokens: number; colorValues?: number; modes: string[] }
export const holds = (found: FoundStyles) => found.file + ' holds ' + (found.colorValues ? found.colorValues.toLocaleString('en-US') + (found.colorValues === 1 ? ' color' : ' colors') : found.tokens.toLocaleString('en-US') + (found.tokens === 1 ? ' token' : ' tokens')) + (found.modes.length > 1 ? ' and a ' + found.modes.slice(1).join(' and ') + ' theme' : '')
export const blankTurn = (name: string, inApp = false, unread?: { config?: string }, styles?: FoundStyles, useIn?: string): ChatMessage => styles ? {
  role: 'assistant',
  text: `${name} has no system yet, but ${holds(styles)}. Import them, or tell me the look you want and I’ll draft it as one change.`,
  next: [{ icon: 'code', label: 'Import from code', action: 'import-code' }, { icon: 'images', label: 'Start from references', action: 'references' }, { icon: 'plus', label: 'Add tokens', action: 'add-token:color' }]
} : ({
  role: 'assistant',
  text: `${unread ? unread.config ? `I can’t read ${name}’s colors yet: ${unread.config}.` : `I found no colors, sizes or fonts I can read in ${name}. I read variables in stylesheets, colors in a Tailwind config and tokens files, but not styles written inside scripts or HTML pages yet.` : `${name} is empty.`} Tell me the look you want and I’ll draft it as one change, or start another way.`,
  next: [{ icon: 'images', label: 'Start from references', action: 'references' }, { icon: 'plus', label: 'Add tokens', action: 'add-token:color' }, ...(!inApp ? [{ icon: 'app-window', label: 'Connect to an app', action: 'connect-app' }] : useIn && !unread ? [useItIn(useIn)] : [])]
})
export const noStartLine = 'Declar couldn’t start keeping versions in this folder.'

/** The folder name a sidebar row adds when two projects share a title (and only then), as "Declar Starter · beta" (design answer,
 *  13 Dec: a repo and its worktree both hold a system named Declar Starter). */
export function clashingFolders(projects: { id: string; title: string; path: string }[]) {
  const count = new Map<string, number>()
  for (const project of projects) count.set(project.title, (count.get(project.title) ?? 0) + 1)
  return new Map(projects.filter(project => (count.get(project.title) ?? 0) > 1).map(project => [project.id, lastPart(project.path)]))
}

/** Which agents receive the pictures themselves (image spike, overnight decision 56): Claude Code as streamed image blocks, Codex as
 *  localImage input, OpenCode as --file. Grok Build's CLI has no image input, so it gets Declar's measurements only. */
export const seesImages = (provider: Provider) => provider !== 'grok'

/** The captures Screens lists, counts and reviews: each page once, and the first page's Dark. Every other page's Dark (beside) is
 *  for the page's own Light and Dark switch (sc-app-screen) and the component cards; it joins the list only when it failed */
export const listed = <C extends { beside?: boolean; status: string; error?: string }>(captures: C[]) => captures.filter(c => !c.beside || (c.status === 'failed' && c.error !== 'Stopped'))
