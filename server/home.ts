// Connect to an app (D074 as revised 13 Dec 11:55, frames connect-app, connect-app-done, connect-app-cases, project-menu-blank):
// a system kept in a folder of its own (Start blank, references) meets its app. Move it into the app: Declar opens a pull
// request in the app's repo that adds .declar/system.json, and once it merges the project is the app's. Or keep it separate:
// the app's agent connects in Settings › Outside agents and reads the system from its own folder (server/agents.ts).
// Design answers (build questions, 13 Dec 12:45): while the pull request is open the line reads "Moving into <app> · pull request
// open"; closed, it goes back to "not used by an app yet"; Move in is off while the system has pending changes.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { shortPath } from '../shared/platform.ts'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { command } from './process.ts'
import { anyOutside, connectedApps, linkApp, linkFile, pinText } from './agents.ts'
import { reach, say, signedIn, slugOf } from './publish.ts'
import { repoFiles, scan } from './adopt.ts'
import { appTokens, draftMoveIn, runRolePass } from './merge.ts'
import { dropRepo, getRepo, proposalsOf, readData, readSystem, rememberRepo, systemFile, threads, wasStartedHere, workspace, writeData } from './store.ts'
import { versionOf, type FoundStyles, type Repo } from '../shared/workspace.ts'

const git = (cwd: string, ...args: string[]) => command('git', args, cwd, 45000)
const gh = (cwd: string, args: string[]) => command('gh', args, cwd, 45000)
const tilde = shortPath
const plural = (n: number, one: string, many = one + 's') => n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many)

// A plain move-in is a pull request Declar opens; a move into an app that has tokens is a pending change in the app's project
// (`proposal`, D077), and its pull request is the one Publish opens
export type Moving = { app: string; slug?: string; base?: string; branch?: string; number?: number; url?: string; thread?: string; proposal?: string }
export type HomeApp = ReturnType<typeof connectedApps>[number] & { update?: { number: number; url: string; version: number } }
export type HomeState = { standalone: boolean; /** An outside agent is set up on this computer */ outside: boolean; /** The app's code holds a look Declar can't read, while the system is empty; `config`: why its Tailwind config isn't read */ unread?: { config?: string }; /** What the app's stylesheet holds, while the system is empty */ styles?: FoundStyles; version: number; apps: HomeApp[]; moving?: { app: string; name: string; number?: number; url?: string; change?: { project: string; proposal: string } }; moveOff?: string; moved?: string }

const marker = 'standalone.json'
/** Start blank and references make the system's own folder: Declar marks it so the project menu offers Connect to an app. */
export const markStandalone = (repo: Repo) => writeData(repo, marker, { since: new Date().toISOString() })
/** Start blank or references made this folder for the system alone (its data carries the mark). */
export const madeStandalone = (repo: Repo) => !!readData<unknown>(repo, marker, null)
/** A system in a folder of its own: made by Declar, or a folder that holds only the system (and Git), such as a clone of one. An
 *  app's folder is the app's even while it's empty, so a system started in it is never one of these (D155). */
export function isStandalone(repo: Repo) {
  if (madeStandalone(repo)) return true
  if (wasStartedHere(repo)) return false
  try { return readdirSync(repo.path).every(name => ['.git', '.declar', '.DS_Store', 'README.md'].includes(name)) && existsSync(join(repo.path, systemFile)) } catch { return false }
}

const movingOf = (repo: Repo) => readData<Moving | null>(repo, 'moving.json', null)
/** The move-in's pull request: Declar's own, or the one Publish opened for the move-in change */
function movingPr(moving: Moving) {
  if (!moving.proposal) return { number: moving.number, url: moving.url }
  try { const published = proposalsOf(getRepo(moving.app)).find(item => item.id === moving.proposal)?.published; return published ? { number: published.number, url: published.url } : {} } catch { return {} }
}
const appsOf = (repo: Repo) => new Set(connectedApps(repo).map(app => app.path)).size

/** Why Move in is off, in the dialog's words, or nothing. */
function moveOff(repo: Repo) {
  const apps = appsOf(repo), name = workspace(repo).system.name || repo.name
  // sc-connect-app-cases: "Move is off: 2 apps use it."
  if (apps) return 'Move is off: ' + plural(apps, 'app') + ' use' + (apps === 1 ? 's' : '') + ' it.'
  if (workspace(repo).proposals.some(item => item.status === 'pending')) return 'Apply or reject ' + name + '’s pending changes first.'
  return undefined
}

/** An empty system in an app whose code Declar read and found nothing in: the empty page says so, not only that it's empty (22 Dec) */
function codeStyles(repo: Repo): Pick<HomeState, 'unread' | 'styles'> | undefined {
  if (Object.keys(readSystem(repo).system.tokens).length || !repoFiles(repo, ['*.css', '*.scss', '*.sass', '*.less', '*.tsx', '*.jsx', '*.vue', '*.svelte', '*.astro']).length) return undefined
  try { const found = scan(repo); return found.file && found.kind === 'css' && !found.unset ? { styles: { file: found.file, tokens: found.tokens, colorValues: found.colorValues, modes: found.modes } } : found.file || found.js ? undefined : { unread: found.tailwind ? { config: found.tailwind } : {} } } catch { return undefined }
}

export function homeState(repo: Repo): HomeState {
  const moving = movingOf(repo)
  const updates = updatesOf(repo)
  const apps = connectedApps(repo).map(app => { const u = updates.find(item => item.app === app.path); return u ? { ...app, update: { number: u.number, url: u.url, version: u.version } } : app })
  const alone = isStandalone(repo), styles = alone ? undefined : codeStyles(repo)
  return { standalone: alone, outside: anyOutside(), ...styles, version: versionOf(proposalsOf(repo)), apps, ...(moving ? { moving: { app: moving.app, name: basename(moving.app), ...movingPr(moving), ...(moving.proposal ? { change: { project: getRepo(moving.app).id, proposal: moving.proposal } } : {}) } } : {}), ...(moveOff(repo) ? { moveOff: moveOff(repo) } : {}) }
}

// One branch from the app's latest main with the given files, pushed, and a pull request on it (Move in, Update)
async function openPr(repo: Repo, app: Repo, files: Record<string, string>, title: string, body: string, prefix: string) {
  const name = workspace(repo).system.name || repo.name
  const slug = await slugOf(app)
  if (!slug) throw new Error(app.name + ' has no GitHub remote, so Declar can’t open a pull request in it. Add one as origin, or keep ' + name + ' separate.')
  const blocked = await signedIn(app)
  if (blocked) throw new Error(blocked.text.replace(' Your change stays saved here.', ''))
  const base = await reach(() => gh(app.path, ['repo', 'view', slug, '--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name']))
  if (!base) throw new Error('GitHub couldn’t find ' + slug + ' or its main branch.')
  await reach(() => git(app.path, 'fetch', '--no-tags', 'origin', 'refs/heads/' + base))
  const branch = 'declar/' + prefix + '-' + (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'system') + '-' + randomUUID().slice(0, 6)
  const temp = mkdtempSync(join(tmpdir(), 'declar-app-'))
  const checkout = join(temp, 'checkout')
  let created = false
  try {
    await git(app.path, '-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--detach', checkout, 'FETCH_HEAD')
    created = true
    for (const [path, text] of Object.entries(files)) { mkdirSync(join(checkout, path, '..'), { recursive: true }); writeFileSync(join(checkout, path), text) }
    const paths = Object.keys(files)
    await git(checkout, 'add', '--', ...paths)
    if (!(await git(checkout, 'diff', '--cached', '--name-only'))) throw new Error(base + ' in ' + app.name + ' already has this.')
    await git(checkout, '-c', 'core.hooksPath=/dev/null', 'commit', '-m', title, '--', ...paths)
    await reach(() => git(checkout, '-c', 'core.hooksPath=/dev/null', 'push', 'origin', 'HEAD:refs/heads/' + branch))
  } finally {
    if (created) await git(app.path, 'worktree', 'remove', '--force', checkout).catch(() => undefined)
    rmSync(temp, { recursive: true, force: true })
  }
  let url: string
  try { url = (await gh(app.path, ['pr', 'create', '--repo', slug, '--draft', '--base', base, '--head', branch, '--title', title, '--body', body])).split('\n').filter(Boolean).pop()! }
  catch { throw new Error('The branch ' + branch + ' is on GitHub, but the pull request wasn’t created. Try again.') }
  const number = Number(url.match(/\/pull\/(\d+)/)?.[1])
  if (!number) throw new Error('GitHub didn’t return the pull request’s number.')
  return { slug, base, branch, number, url }
}
// The app's checkout takes a merged pull request when it sits clean on main; otherwise it stays as it is
async function takeMerge(app: Repo, base: string) {
  try {
    if (app.branch === base && !(await git(app.path, 'status', '--porcelain'))) {
      await git(app.path, 'fetch', '--no-tags', 'origin', 'refs/heads/' + base)
      await git(app.path, 'merge', '--ff-only', 'FETCH_HEAD')
    }
  } catch { /* stays as it is */ }
}
const prState = (cwd: string, slug: string, number: number) => gh(cwd, ['pr', 'view', String(number), '--repo', slug, '--json', 'state']).then(out => JSON.parse(out).state as string).catch(() => undefined)

// ---------- Update (D076, D080): a pull request in a kept-separate app that moves its pin to the latest version. Nothing
// reaches the app until it merges. Declar exports no files into apps today, so the pin is the only file it changes.
export type AppUpdate = { app: string; slug: string; base: string; number: number; url: string; version: number }
const updatesOf = (repo: Repo) => readData<AppUpdate[]>(repo, 'updates.json', [])
export async function updateApp(repo: Repo, appPath: string) {
  if (!existsSync(appPath)) throw new Error('Declar can’t find ' + tilde(appPath) + '.')
  if (updatesOf(repo).some(u => u.app === appPath)) throw new Error('An update for ' + basename(appPath) + ' is already open.')
  const app = getRepo(appPath)
  const version = versionOf(proposalsOf(repo))
  const name = workspace(repo).system.name || repo.name
  const pr = await openPr(repo, app, { [linkFile]: pinText(repo, version) }, 'Use ' + name + ' version ' + version, 'Moves ' + linkFile + ' to ' + name + ' version ' + version + '. ' + app.name + '’s agent reads the new version once this merges.', 'update')
  writeData(repo, 'updates.json', [...updatesOf(repo), { app: appPath, slug: pr.slug, base: pr.base, number: pr.number, url: pr.url, version } satisfies AppUpdate])
  return updatesState(repo)
}
/** The open Update pull requests; merged or closed ones leave the list (merged: the app's checkout takes it when it can). */
export async function updatesState(repo: Repo) {
  const open: AppUpdate[] = []
  for (const update of updatesOf(repo)) {
    const state = existsSync(update.app) ? await prState(update.app, update.slug, update.number) : 'CLOSED'
    if (!state || state === 'OPEN') { open.push(update); continue }
    if (state === 'MERGED') await takeMerge(getRepo(update.app), update.base)
  }
  writeData(repo, 'updates.json', open)
  return open
}

/** What Connect to an app shows, after looking at the open pull requests on GitHub. moved: the app's project, once a move merged. */
export async function homeOf(repo: Repo): Promise<HomeState> {
  const move = await moveState(repo)
  await updatesState(repo)
  return { ...homeState(repo), ...(move.project ? { moved: move.project } : {}) }
}

/** The app picked in Connect to an app (16 Dec 16:10, 16:25): no GitHub remote turns Move off, an app with its own system asks
 *  before linking, and an app already linked says so */
export async function appCheck(repo: Repo, appPath: string) {
  if (!existsSync(appPath)) throw new Error('Declar can’t find ' + tilde(appPath) + '.')
  const app = getRepo(appPath)
  return { noRemote: !(await slugOf(app)), ownSystem: existsSync(join(app.path, systemFile)), linked: connectedApps(repo).some(item => item.path === app.path) }
}

/** Keep it separate (16 Dec 16:25, sc-connect-app-linked): Connect writes the app's .declar/link.json and Declar says so */
export function keepSeparate(repo: Repo, appPath: string, threadId?: string, anyway?: boolean) {
  if (!existsSync(appPath)) throw new Error('Declar can’t find ' + tilde(appPath) + '.')
  const app = getRepo(appPath)
  if (app.path === repo.path) throw new Error('Choose your app’s folder, not the system’s own.')
  const name = workspace(repo).system.name || repo.name
  if (connectedApps(repo).some(item => item.path === app.path)) throw new Error(app.name + ' already uses ' + name + '.')
  if (existsSync(join(app.path, systemFile)) && !anyway) throw new Error(app.name + ' has its own system.')
  const version = linkApp(repo, app.path)
  say(repo, threadId, [{ role: 'assistant', at: new Date().toISOString(), text: 'Linked ' + app.name + ' to ' + name + ', version ' + version + '. I wrote ' + linkFile + ' in ' + app.name + '; commit it so the link travels with the repo.' }], 'Connect ' + name + ' to ' + app.name)
  return homeState(repo)
}

/** Move it into <app>: a branch from the app's latest main that adds .declar/system.json, pushed, and a pull request on it. */
export async function moveIn(repo: Repo, appPath: string, threadId?: string) {
  const already = movingOf(repo)
  if (already) throw new Error(already.proposal ? 'The move into ' + basename(already.app) + ' is waiting as a change there.' : 'A pull request to move this system is already open.')
  const off = moveOff(repo)
  if (off) throw new Error(off)
  if (!existsSync(appPath)) throw new Error('Declar can’t find ' + tilde(appPath) + '.')
  const app = getRepo(appPath)
  if (app.path === repo.path) throw new Error('Choose your app’s folder, not the system’s own.')
  const name = workspace(repo).system.name || repo.name
  // An app that already has tokens (its system file, or variables in its CSS): one pending change in its project, with a choice
  // per matched pair; no pull request until Publish (D077)
  if (appTokens(app)) {
    const proposal = draftMoveIn(app, readSystem(repo).system, name, { path: repo.path })
    rememberRepo(app)
    writeData(repo, 'moving.json', { app: app.path, proposal: proposal.id } satisfies Moving)
    // Pass 3 runs once, in the background, with the person's agent; the change page shows it working
    void runRolePass(app, proposal.id).catch(() => undefined)
    return homeState(repo)
  }
  const title = 'Move ' + name + ' into ' + app.name
  const { slug, base, branch, number, url } = await openPr(repo, app, { [systemFile]: readFileSync(join(repo.path, systemFile), 'utf8') }, title,
    'Adds ' + systemFile + ', the design system ' + name + ', kept with Declar. After it merges, Declar keeps ' + name + ' here, next to ' + app.name + '’s code.', 'move')
  const thread = say(repo, threadId, [{ role: 'assistant', text: 'Opened pull request #' + number + ' in ' + app.name + ' that adds ' + systemFile + '. After it merges, this project is ' + app.name + '’s.', next: [{ icon: 'arrow-square-out', label: 'Open on GitHub', action: 'url:' + url }] }], title)
  writeData(repo, 'moving.json', { app: app.path, slug, base, branch, number, url, thread } satisfies Moving)
  return homeState(repo)
}

/** Looks at the move-in pull request. Merged: the app becomes the project, with this project's conversations, and the system's
 *  own folder leaves Projects (it stays on disk; New project can open it again). Closed: back to not used by an app yet. */
export async function moveState(repo: Repo): Promise<{ state?: 'open' | 'merged' | 'closed'; project?: string }> {
  const moving = movingOf(repo)
  if (!moving) return {}
  let state: string | undefined
  if (moving.proposal) {
    // The move-in change: rejected (or gone), the system is back to not used by an app; published, its pull request decides
    const change = existsSync(moving.app) ? proposalsOf(getRepo(moving.app)).find(item => item.id === moving.proposal) : undefined
    if (!change || change.status === 'rejected') { writeData(repo, 'moving.json', null); return { state: 'closed' } }
    if (!change.published) return { state: 'open' }
    const slug = await slugOf(getRepo(moving.app))
    state = change.published.state === 'merged' ? 'MERGED' : change.published.state === 'closed' ? 'CLOSED' : slug ? await prState(moving.app, slug, change.published.number) : undefined
    if (state === 'MERGED') moving.number = change.published.number
  } else state = await prState(moving.app, moving.slug!, moving.number!)
  if (!state || state === 'OPEN') return { state: 'open' }
  writeData(repo, 'moving.json', null)
  if (state !== 'MERGED') return { state: 'closed' }
  const app = getRepo(moving.app)
  if (moving.base) await takeMerge(app, moving.base)
  const talks = threads(repo)
  const theirs = readData<unknown[]>(app, 'threads.json', [])
  const name = readSystem(repo).system.name || repo.name
  const carried = talks.map(thread => thread.id === moving.thread
    ? { ...thread, messages: [...thread.messages.map(m => m.next ? { ...m, next: undefined } : m), { role: 'assistant' as const, at: new Date().toISOString(), text: 'PR #' + moving.number + ' was merged. ' + name + ' now lives in ' + app.name + ', next to its code.' }] }
    : thread)
  writeData(app, 'threads.json', [...carried, ...theirs])
  rememberRepo(app)
  // The system's own folder leaves Projects; its data stays, so opening the folder again from New project finds it as it was
  dropRepo(repo.id)
  return { state: 'merged', project: app.id }
}
