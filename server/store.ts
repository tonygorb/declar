import { createHash, randomUUID } from 'node:crypto'
import { resolveSecond } from '../shared/second.ts'
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { atEnd, replaceFile, windows } from './platform.ts'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { execFileSync } from 'node:child_process'
import { z } from 'zod'
import { applyChanges, wholeFile, beforeOf, cardColors, classEnd, cssName, emptySystem, type Change, makeProposal, modesOf, resolveToken, cssValue, validateSystem, type Proposal, themePath, type System, type Token, valueIn } from '../shared/system.ts'
import { editedLine, stuckLine } from '../shared/color-roles.ts'
import { starterSystem } from '../shared/starter.ts'
import { defaultProfile, initialOf, noGitLine, projectMarks, providers, versionOf, type MarkName, type Profile, type Project, type Repo, type Thread, type Workspace } from '../shared/workspace.ts'
import { formatLike } from './format.ts'
import { summary as editSummary, valueToText } from '../shared/edits.ts'
import { describe, reverseOne, revertDraft, summaryText } from '../shared/changes.ts'
import { mergeLineEdits, missedValues, syncAddedLines, writeBack, type Resolve } from '../shared/css-writeback.ts'
import { hasPair } from '../shared/css-tokens.ts'
import { loadedSheets, pageScheme } from './loaded.ts'
import { devScripts } from './capture.ts'
import { safeGit } from './git-safe.ts'
import { fadedTwice, tailwindConfigs, usesTailwind3 } from './tailwind.ts'
import { configBack, withEdits } from './tailwind-colors.ts'
import { goneNames, readsNames, usedStill } from './names-gone.ts'

export const dataPath = resolve(process.env.DECLAR_DATA_DIR || join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'declar'))
export const systemFile = '.declar/system.json'
const digest = (data: string) => createHash('sha256').update(data).digest('hex')
/** A system's revision: the same whether git wrote its lines with LF or CRLF */
const revisionOf = (data: string) => digest(data.replace(/\r\n/g, '\n'))
const serialize = (data: unknown) => JSON.stringify(data, null, 2) + '\n'
/** Installed packages are never the app's own files. An app without a .gitignore (6 of 69 public ones, 23 Dec) lists all of them,
 *  past the output Node holds by default: Declar then saw no app at all */
const ownFiles = (args: string[]) => !args.includes('ls-files') ? args : [...args, ...(args.includes('--') ? [] : ['--']), ':(exclude,glob)**/node_modules/**']
export const gitSync = (cwd: string, ...given: string[]) => { const { args, env } = safeGit(cwd, ownFiles(given)); return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000, maxBuffer: 64 * 1024 * 1024 }).trim() }

/** Declar's data folder is the person's alone: it holds their drafts, their pages' pictures and the files they dropped */
export function closeData() {
  mkdirSync(dataPath, { recursive: true, mode: 0o700 })
  try { chmodSync(dataPath, 0o700) } catch { /* a folder someone else owns stays as it is */ }
}

const moved = 'This project’s folder moved. Open it from its new place.'
export function getRepo(path: string): Repo {
  let root: string
  // A pasted ~/Projects/app is the home folder's, as in a terminal
  const folder = resolve(path.replace(/^~(?=[\\/]|$)/, homedir()))
  try { root = realpathSync(gitSync(folder, 'rev-parse', '--show-toplevel')) }
  // A project in the list whose folder is gone was renamed or moved, which isn't the same as a folder that isn't a Git repo.
  // An app's own folder without Git, such as a downloaded zip: it is the right folder, so the line says the one step missing
  catch { if (!existsSync(folder) && settings().recent.some(entry => entry.path === folder)) throw new Error(moved)
    throw new Error(existsSync(join(folder, 'package.json')) && !existsSync(join(folder, '.git')) ? noGitLine(basename(folder)) : 'Choose an existing Git repository folder.') }
  let branch: string
  try { branch = gitSync(root, 'symbolic-ref', '--quiet', '--short', 'HEAD') }
  catch { branch = 'detached @ ' + gitSync(root, 'rev-parse', '--short', 'HEAD') }
  return { id: digest(root).slice(0, 24), name: basename(root), path: root, branch }
}

function read<T>(path: string, fallback: T): T {
  try { return JSON.parse(readFileSync(path, 'utf8')) as T }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback; throw error }
}

function write(path: string, data: unknown) { writeText(path, serialize(data)) }
function writeText(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true })
  const temp = path + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temp, text, { mode: 0o600, flag: 'wx' })
    replaceFile(temp, path)
  } finally { rmSync(temp, { force: true }) }
}

// Another writer (a second agent, the app) holds the lock for a few milliseconds: wait for it briefly before saying busy
// (agentic validation 17 Dec, fix 3: two agents drafting at once got "busy" on 3 of 6 calls)
const pause = new Int32Array(new SharedArrayBuffer(4))
const held = new Set<string>()
function withLock<T>(path: string, action: () => T, waitUntil = Date.now() + 3000): T {
  mkdirSync(dirname(path), { recursive: true })
  try { writeFileSync(path, String(process.pid), { mode: 0o600, flag: 'wx' }) }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    // Windows says EPERM while the last holder's lock is still being deleted
    if (code !== 'EEXIST' && !(windows && (code === 'EPERM' || code === 'EACCES'))) throw error
    const busy = () => {
      if (Date.now() >= waitUntil) throw new Error('Declar is still saving. Try again in a moment.')
      Atomics.wait(pause, 0, 0, 20 + Math.random() * 30)
      return withLock(path, action, waitUntil)
    }
    let pid: number
    try { pid = Number(readFileSync(path, 'utf8')) } catch { return busy() }
    if (!Number.isSafeInteger(pid) || pid <= 0) return busy()
    // This process already holds it (a nested call): waiting would never end it
    if (pid === process.pid) throw new Error('Declar is still saving. Try again in a moment.')
    try { process.kill(pid, 0) } catch (signalError) {
      if ((signalError as NodeJS.ErrnoException).code !== 'ESRCH') throw signalError
      // A crashed writer left the lock behind. Only remove the lock we inspected.
      if (Number(readFileSync(path, 'utf8')) === pid) rmSync(path)
      return withLock(path, action, waitUntil)
    }
    return busy()
  }
  held.add(path)
  try { return action() } finally { held.delete(path); rmSync(path, { force: true }) }
}

const settingsPath = join(dataPath, 'settings.json')
type Trashed = Repo & { opened?: string; removedAt: string }
type Settings = { profile: Profile; recent: Repo[]; onboarded?: boolean; githubOff?: boolean; /** D099: removed projects, kept 30 days */ trash?: Trashed[]; /** sc-project-color: a picked color per project id */ marks?: Record<string, MarkName> }
// Before D063 an unnamed profile was saved as "Local user" (LU); that placeholder reads as no name yet
const settings = () => {
  const value = read<Settings>(settingsPath, { profile: defaultProfile, recent: [] })
  return value.profile.name === 'Local user' && value.profile.initials === 'LU' ? { ...value, profile: { ...value.profile, name: '', initials: '' } } : value
}

export function rememberRepo(repo: Repo) {
  withLock(join(dataPath, 'settings.lock'), () => {
    const value = settings()
    // Opening a folder that is in Trash takes it out again, with its history (D099)
    write(settingsPath, { ...value, recent: [{ ...repo, opened: new Date().toISOString() }, ...value.recent.filter(item => item.id !== repo.id)], trash: (value.trash ?? []).filter(item => item.id !== repo.id) })
  })
}

/** An outside agent drafted in this repo: it joins Declar's list, at the end, if it isn't there. One in Trash stays in Trash, and
 *  nothing joins before the first run is over (it asks which folder to open). */
export function listRepo(repo: Repo): 'listed' | 'trash' | undefined {
  const now = settings()
  if (!now.onboarded) return undefined
  if (now.recent.some(item => item.id === repo.id)) return 'listed'
  if (now.trash?.some(item => item.id === repo.id)) return 'trash'
  withLock(join(dataPath, 'settings.lock'), () => {
    const value = settings()
    if (!value.recent.some(item => item.id === repo.id)) write(settingsPath, { ...value, recent: [...value.recent, { ...repo, opened: new Date().toISOString() }] })
  })
  return 'listed'
}
/** Whether the person has this repo among their projects in Declar */
export const inList = (repo: Repo) => settings().recent.some(item => item.id === repo.id)
// The Declar that is open now, so an agent's reply can link to the change it drafted
const openPath = join(dataPath, 'open.json')
export const noteOpen = (url: string) => write(openPath, { url, pid: process.pid })
export function openAddress() {
  const at = read<{ url?: string; pid?: number }>(openPath, {})
  if (!at.url || !at.pid) return undefined
  try { process.kill(at.pid, 0); return at.url } catch { return undefined }
}

export const getSettings = settings
// Remove from Declar: the repo and its .declar folder stay on disk; only Declar's list forgets it.
/** Remove from Declar (D065): drops the project and deletes Declar's own history for it (conversations, pending changes,
 * Check results, captures, the agents' session folders), so adding the folder again starts fresh. The repo is never touched. */
export function forgetRepo(id: string) {
  if (!/^[a-f0-9]{24}$/.test(id)) throw new Error('Not a project id.')
  withLock(join(dataPath, 'settings.lock'), () => {
    const value = settings()
    write(settingsPath, { ...value, recent: value.recent.filter(item => item.id !== id), trash: (value.trash ?? []).filter(item => item.id !== id) })
  })
  const own = join(dataPath, 'workspaces', id)
  const talks = read<Thread[]>(join(own, 'threads.json'), [])
  for (const thread of talks) for (const provider of providers) rmSync(join(dataPath, 'runtime', provider + '-' + thread.id), { recursive: true, force: true })
  rmSync(own, { recursive: true, force: true })
  return settings().recent
}
// ---------- Trash (D099): Remove from Declar moves a project here at once (Undo in its toast); Declar keeps its history 30 days,
// then forgets it. Delete now forgets it at once. Only Declar's own data is ever deleted: never the folder or the repo.
export const trashDays = 30
const day = 24 * 60 * 60 * 1000
export const daysLeft = (removedAt: string, now = Date.now()) => Math.max(1, Math.ceil((Date.parse(removedAt) + trashDays * day - now) / day))
export function trashRepo(id: string) {
  if (!/^[a-f0-9]{24}$/.test(id)) throw new Error('Not a project id.')
  withLock(join(dataPath, 'settings.lock'), () => {
    const value = settings()
    const repo = value.recent.find(item => item.id === id)
    if (!repo) throw new Error('This project isn’t in Projects.')
    write(settingsPath, { ...value, recent: value.recent.filter(item => item.id !== id), trash: [{ ...repo, removedAt: new Date().toISOString() }, ...(value.trash ?? []).filter(item => item.id !== id)] })
  })
}
export function restoreRepo(id: string) {
  withLock(join(dataPath, 'settings.lock'), () => {
    const value = settings()
    const item = (value.trash ?? []).find(entry => entry.id === id)
    if (!item) throw new Error('This project isn’t in Trash.')
    const { removedAt: _removed, ...repo } = item
    write(settingsPath, { ...value, recent: [repo, ...value.recent.filter(entry => entry.id !== id)], trash: (value.trash ?? []).filter(entry => entry.id !== id) })
  })
}
/** Forgets what has been in Trash 30 days or more (on start, and whenever Trash is read) */
export function purgeTrash(now = Date.now()) {
  for (const item of settings().trash ?? []) if (now - Date.parse(item.removedAt) >= trashDays * day) forgetRepo(item.id)
}
export function emptyTrash() { for (const item of settings().trash ?? []) forgetRepo(item.id) }
/** Trash, soonest to go first, each as its Projects card */
export function trashed(now = Date.now()): Project[] {
  purgeTrash(now)
  // Trash keeps the newest first, so two removed in the same millisecond go in the order they were removed, then by folder
  const list = (settings().trash ?? []).map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.removedAt.localeCompare(b.item.removedAt) || b.index - a.index || a.item.path.localeCompare(b.item.path)).map(({ item }) => item)
  // Deleting forgets workspaces/<id>, apps.json with it, so the apps connected to the system stop getting it (build questions 16 Dec 21:30)
  const apps = (id: string) => [...new Set(readData<{ path: string }[]>({ id } as Repo, 'apps.json', []).map(link => basename(link.path)))]
  return list.map(item => ({ ...card(item), removedAt: item.removedAt, daysLeft: daysLeft(item.removedAt, now), apps: apps(item.id) }))
}
/** Drops a project from Projects and keeps Declar's data for it (a system that moved into its app, D074). */
export function dropRepo(id: string) {
  withLock(join(dataPath, 'settings.lock'), () => { const value = settings(); write(settingsPath, { ...value, recent: value.recent.filter(item => item.id !== id) }) })
}
export function setOnboarded() {
  withLock(join(dataPath, 'settings.lock'), () => write(settingsPath, { ...settings(), onboarded: true }))
}
// owner/name when origin is on GitHub, so Project settings can say where Publish goes.
export function remoteOf(repo: Repo) {
  try {
    const url = gitSync(repo.path, 'config', '--get', 'remote.origin.url')
    return url.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/)?.[1]
  } catch { return undefined }
}
/** Disconnect in Settings › Profile: Declar stops using GitHub (Publish waits) without signing gh out for anything else. */
export function setGithubOff(off: boolean) {
  withLock(join(dataPath, 'settings.lock'), () => write(settingsPath, { ...settings(), githubOff: off || undefined }))
}
export function setProfile(input: unknown) {
  const parsed = z.object({ name: z.string().trim().max(70), theme: z.enum(['system', 'light', 'dark']), provider: z.enum(providers),
    // A photo added on this computer, already cut to a small square in the browser
    photo: z.string().max(400_000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/).optional(), noAgent: z.boolean().optional(),
    // A model the agent runs, in OpenCode's provider/model form (First run 1b: ollama/qwen3-coder); kept only with OpenCode
    model: z.string().regex(/^[\w.-]+\/[\w.:/-]+$/).max(120).optional() }).parse(input)
  const profile: Profile = { ...parsed, noAgent: parsed.noAgent || undefined, model: parsed.provider === 'opencode' ? parsed.model : undefined, initials: initialOf(parsed.name) }
  withLock(join(dataPath, 'settings.lock'), () => write(settingsPath, { ...settings(), profile }))
  return profile
}

function area(repo: Repo, file: string) { return join(dataPath, 'workspaces', repo.id, file) }
export function resolveRepo(id: string) {
  const repo = settings().recent.find(entry => entry.id === id)
  if (!repo) throw new Error('Open a project first.')
  const current = getRepo(repo.path)
  if (current.id !== id) throw new Error(moved)
  return current
}

export function readSource(repo: Repo) {
  const path = join(repo.path, systemFile)
  try {
    const raw = readFileSync(path, 'utf8')
    const parsed = { system: validateSystem(JSON.parse(raw)), revision: revisionOf(raw), initialized: true, raw }
    const approved = approvedText(repo, raw)
    if (approved === undefined || approved === raw) return parsed
    // The file differs from what Declar last approved, and not through Git: keep serving the approved file, and put the edit
    // in Changes to review (fix 2, option A)
    const kept = { system: validateSystem(JSON.parse(approved)), revision: revisionOf(approved), initialized: true, raw: approved }
    return outsideEdit(repo, kept, parsed) ? kept : parsed
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { system: emptySystem(repo.name), revision: 'empty', initialized: false, raw: undefined }
    // The file is there but isn't a system: say so in one sentence, with what is wrong (the page offers Try again)
    if (error instanceof SyntaxError) throw new Error(systemFile + ' isn’t valid JSON: ' + error.message.replace(/\s+/g, ' ').slice(0, 160))
    if (error instanceof z.ZodError) throw new Error(systemFile + ' isn’t a valid system: ' + error.issues.slice(0, 2).map(issue => (issue.path.join('.') || 'file') + ' — ' + issue.message).join('; '))
    throw error
  }
}

// ---------- Edits made outside Declar (fix 2). Declar keeps, in its own data, the system file as it last approved it.
const approvedFile = (repo: Repo) => area(repo, 'approved-system.json')
/** Declar wrote or approved this file text: it is the approved system from now on */
function noteApproved(repo: Repo, raw: string) { try { writeText(approvedFile(repo), raw) } catch { /* a read-only data folder: the check stays off */ } }
/** The approved text, or undefined when the file on disk is the approved one. The first look, a file that matches the last
 *  commit (a pull, a merged pull request, a discarded edit) and a Library copy are approved as they are. */
const lf = (text: string) => text.replace(/\r\n/g, '\n')
function approvedText(repo: Repo, raw: string) {
  // Declar's own copies (a Library system's, in its data folder) are written by Declar alone
  if (resolve(repo.path).startsWith(dataPath + sep)) return undefined
  let approved: string
  try { approved = readFileSync(approvedFile(repo), 'utf8') } catch { noteApproved(repo, raw); return undefined }
  if (approved === raw) return undefined
  let committed: string | undefined
  try { const read = safeGit(repo.path, ['show', 'HEAD:' + systemFile]); committed = execFileSync('git', read.args, { cwd: repo.path, env: read.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }) } catch { committed = undefined }
  // Git for Windows checks files out with CRLF line ends: the same text all the same
  if (committed !== undefined && lf(committed) === lf(raw)) { noteApproved(repo, raw); return undefined }
  return approved
}
const keyed = [['tokens', 'token'], ['components', 'component'], ['guidelines', 'guideline'], ['groups', 'group'], ['unread', 'unread'], ['settings', 'setting']] as const
const whole = [['modes', 'modes'], ['order', 'order'], ['library', 'library'], ['contrastPairs', 'contrast-pairs']] as const
/** The edit as changes, entry by entry, for the change page to show (Apply writes the edited file itself, byte for byte) */
export function outsideChanges(before: System, after: System): Change[] {
  const changes: Change[] = []
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  for (const [field, kind] of keyed) {
    const a = (before[field] ?? {}) as Record<string, unknown>, b = (after[field] ?? {}) as Record<string, unknown>
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[id], b[id])) changes.push({ kind, id, value: Object.hasOwn(b, id) ? b[id] : null } as Change)
  }
  for (const [field, kind] of whole) if (!same(before[field], after[field])) changes.push({ kind, id: kind, value: after[field] ?? null } as Change)
  return changes
}
export const outsideTitle = 'Edited outside Declar'
/** The pending change for an edit made outside Declar, drafted or brought up to date with the file. False when the edit only
 *  reformats the file (nothing to review): that file is approved as it is. */
function outsideEdit(repo: Repo, kept: { system: System; revision: string }, edited: { system: System; raw: string }) {
  const changes = outsideChanges(kept.system, edited.system)
  const named = ['name', 'description', 'contrast'].filter(field => JSON.stringify(kept.system[field as keyof System] ?? null) !== JSON.stringify(edited.system[field as keyof System] ?? null))
  if (!changes.length && !named.length) { noteApproved(repo, edited.raw); return false }
  const save = () => {
    const all = proposals(repo)
    const open = all.find(item => item.status === 'pending' && item.outside)
    if (open?.outside?.raw === edited.raw) return
    const rationale = 'The system file changed on disk without a review in Declar' + (named.length ? ', including its ' + named.join(' and ') : '') + '. Apply keeps the edit. Reject puts the file back as it was approved.'
    const item: Proposal = changes.length
      ? { ...makeProposal({ title: outsideTitle, rationale, changes }, kept.system, kept.revision, 'Outside Declar'), outside: { raw: edited.raw } }
      : { id: randomUUID(), title: outsideTitle, rationale, changes: [], before: [], base: kept.revision, author: 'Outside Declar', created: new Date().toISOString(), status: 'pending', outside: { raw: edited.raw } }
    write(area(repo, 'proposals.json'), open ? all.map(p => p.id === open.id ? { ...item, id: open.id, created: open.created } : p) : [item, ...all])
  }
  const lock = area(repo, 'system.lock')
  try { held.has(lock) ? save() : withLock(lock, save) } catch { /* busy: the next look drafts it */ }
  return true
}
const pendingOutside = (repo: Repo) => proposals(repo).find(item => item.status === 'pending' && item.outside)
export function assertNoOutsideEdit(repo: Repo, id?: string) {
  const open = pendingOutside(repo)
  if (open && open.id !== id) throw new Error('The system file was edited outside Declar. Apply or reject “' + outsideTitle + '” in Changes first.')
}
/** Fails closed for anything that sends the file on: the file on disk must be the approved one, whether or not the edit's
 *  change could be saved yet (security review of fa14cb5) */
export function assertApprovedOnDisk(repo: Repo) {
  assertNoOutsideEdit(repo)
  let raw: string
  try { raw = readFileSync(join(repo.path, systemFile), 'utf8') } catch { return }
  if (approvedText(repo, raw) !== undefined) throw new Error('The system file was edited outside Declar. Apply or reject “' + outsideTitle + '” in Changes first.')
}
export function readSystem(repo: Repo) {
  const { raw: _, ...source } = readSource(repo)
  return source
}

// Versions a kept-separate app can pin (D080): Declar keeps each version's system file in its data, saved when it is applied
// and when an app pins it; the current version is always the file itself.
export function saveVersion(repo: Repo) {
  const { raw, initialized } = readSource(repo)
  if (!initialized || raw === undefined) return
  const n = versionOf(proposals(repo))
  writeText(area(repo, join('versions', n + '.json')), raw)
  return n
}
export function readVersion(repo: Repo, n: number) {
  const current = versionOf(proposals(repo))
  if (n === current) return readSystem(repo)
  const name = readSystem(repo).system.name || repo.name
  let raw: string
  try { raw = readFileSync(area(repo, join('versions', n + '.json')), 'utf8') } catch { throw new Error('Version ' + n + ' of ' + name + ' isn’t kept in Declar. Update the app to version ' + current + '.') }
  return { system: validateSystem(JSON.parse(raw)), revision: revisionOf(raw), initialized: true }
}

// The shipped starter file, so a new starter system is written exactly as Declar ships it.
function starterText() {
  try { return readFileSync(new URL('../library/starter.json', import.meta.url), 'utf8') } catch { return undefined }
}

const proposals = (repo: Repo) => read<Proposal[]>(area(repo, 'proposals.json'), [])
export function workspace(repo: Repo): Workspace {
  const source = readSystem(repo)
  const list = proposals(repo).map(item => item.status === 'pending' && item.appliedRevision === source.revision ? { ...item, status: 'applied' as const } : item)
  const history = list.some(item => item.missed) ? list.map(item => item.missed ? { ...item, missed: missedNow(repo, item, source.system, olderThan(list, item)) } : item) : list
  const published = publicationState(repo)
  // An app (a dev script runs it): Preview shows its own captured screens, never the sample (D118, sc-std-preview)
  const app = devScripts(repo).some(item => !item.storybook)
  return { repo, ...source, proposals: history, ...(published?.synced ? { synced: published.base } : {}), ...(app ? { app } : {}) }
}

function assertCanonicalPath(repo: Repo) {
  const dir = join(repo.path, '.declar')
  if (existsSync(dir) && realpathSync(dir) !== dir) throw new Error('The .declar folder must be inside this repository.')
}

/** Declar started this system in a folder the person opened, so the folder is their app's, even while it holds nothing else (D155).
 *  A folder Declar made for a system alone carries its own mark, which counts first (server/home.ts) */
const startedHere = 'started-here.json'
const noteStarted = (repo: Repo) => writeData(repo, startedHere, { since: new Date().toISOString() })
export const wasStartedHere = (repo: Repo) => !!readData<unknown>(repo, startedHere, null)
export function initSystem(repo: Repo, input: unknown) {
  withLock(area(repo, 'system.lock'), () => {
    assertCanonicalPath(repo)
    if (readSystem(repo).initialized) throw new Error('This repo already has a design system.')
    const initial = z.object({ mode: z.enum(['blank', 'starter']), name: z.string().trim().max(120).optional() }).parse(input)
    const system = validateSystem({ ...(initial.mode === 'starter' ? starterSystem : emptySystem(repo.name)), ...(initial.name ? { name: initial.name } : {}) })
    const text = formatLike(system, initial.mode === 'starter' ? starterText() : undefined)
    writeText(join(repo.path, systemFile), text)
    noteStarted(repo)
    noteApproved(repo, text)
  })
  return workspace(repo)
}

// ---------- D117: a token change reaches the app's own stylesheet (design sc-reach-apply-css)
const skipFolders = /(^|\/)(node_modules|dist|dist-local|build|out|vendor|\.next|\.nuxt|\.svelte-kit|coverage|tests?|__tests__|fixtures|__fixtures__|\.declar)\//
/** The app's stylesheets that declare custom properties: the files Import from code reads (server/adopt.ts read) */
function stylesheets(repo: Repo) {
  let files: string[]
  try { files = gitSync(repo.path, 'ls-files', '--cached', '--others', '--exclude-standard', '--', '*.css').split('\n').filter(Boolean) } catch { return [] }
  // A stylesheet the app doesn't load is another thing's (23 Dec: an image kit with a --ground of its own): never edited
  const loaded = loadedSheets(repo)
  return files.filter(file => !skipFolders.test(file) && (!loaded || loaded.has(file))).flatMap(path => { try { const text = readFileSync(join(repo.path, path), 'utf8'); return /--[\w-]+\s*:/.test(text) ? [{ path, text }] : [] } catch { return [] } })
}
const count = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
/** Each token's end value once the change is applied, for a line that can't point at the token's own target */
export const resolver = (system: System, changes: Change[]): Resolve => {
  const tokens = { ...system.tokens }
  for (const change of changes) if (change.kind === 'token') { if (change.value) tokens[change.id] = change.value as Token; else delete tokens[change.id] }
  return (key, mode) => { try { return resolveToken(tokens, key, mode).value } catch { return undefined } }
}
/** The proposal with the stylesheet lines that hold its tokens edited too, in the file's own notation: a code change per file,
 *  and the lines listed for the change page. Lines the proposal already edits itself stay as it drafted them. */
export function withStylesheets(repo: Repo, item: Proposal, system: System, origin = item.origin): Proposal {
  const out = stylesheetLines(repo, item, system, origin)
  const name = !item.outside && fadedTwice(repo, out.changes)
  if (name) throw new Error(name + ' can’t be see-through in this app. Its code adds the transparency itself, so the color would disappear from your screens. Pick a solid color.')
  return out
}
/** A change's lines in the app's Tailwind 3 config, for the colors that config or Tailwind itself holds (server/tailwind-colors.ts).
 *  Throws when the app has such a color and the change can't reach it: the system would say one color and the app show another. */
function configLines(repo: Repo, item: Pick<Proposal, 'changes' | 'before'>, system: System, origin?: Proposal['origin']) {
  // A renamed token is the one that left: its color is where it was
  const gone = new Map(item.changes.flatMap((change, i) => { const place = change.kind === 'token' && change.value === null && themePath(item.before[i] as Token); return place ? [[place, item.before[i] as Token] as const] : [] }))
  // A move can bring the app's own colors in and give one another value in the same change: the config still has the old one
  // So can a new color this change writes into the config itself, given another value by a follow-up
  const configs = tailwindConfigs(repo), adds = item.changes.some(change => change.kind === 'code' && change.value && configs.some(config => config.path === change.id))
  const moving = (change: Change) => (origin?.kind === 'move-in' || adds) && change.kind === 'token' && themePath(change.value as Token | null) ? { ...change.value as Token, value: null } as unknown as Token : null
  const before = item.changes.map((change, i) => item.before[i] ?? (change.kind === 'token' && gone.get(themePath(change.value as Token) ?? '') || moving(change)))
  // A color that follows another token changes with it, and the config holds its value, not the link
  const changes = [...item.changes], ids = new Set(changes.map(change => change.kind === 'token' ? change.id : '')), was = resolver(system, []), will = resolver(system, changes)
  const known = (resolve: Resolve, id: string, mode?: string) => { try { return JSON.stringify(resolve(id, mode)) } catch { return undefined } }
  for (const [id, token] of Object.entries(system.tokens)) if (!ids.has(id) && themePath(token) && [undefined, ...modesOf(system)].some(mode => known(was, id, mode) !== known(will, id, mode))) { changes.push({ kind: 'token', id, value: token }); before.push({ ...token, value: null } as unknown as Token) }
  const moved = changes.filter((change, i) => change.kind === 'token' && change.value && themePath(before[i] as Token | null))
  if (!moved.length) return undefined
  // A system kept apart from its app, or an app on another Tailwind now: no config here holds the color
  if (!configs.length || !usesTailwind3(repo)) return undefined
  if (configs.length > 1) throw new Error('This app has ' + configs.length + ' Tailwind configs, so Declar can’t tell which one holds ' + moved[0].id + '. Nothing was changed.')
  const config = configs[0], own = item.changes.find(change => change.kind === 'code' && change.id === config.path)
  const back = configBack(config, changes, before, modesOf(system).length ? modesOf(system) : ['Default'], will, own?.kind === 'code' ? own.value?.edits : [])
  // A color the config doesn't have yet has no value to list as changed
  const fresh = new Set(origin?.kind === 'move-in' ? [] : item.changes.flatMap((change, i) => change.kind === 'token' && !item.before[i] && !gone.has(themePath(change.value as Token | null) ?? '') ? [change.id] : []))
  return back && { path: config.path, ...back, rows: back.rows.filter(row => !fresh.has(row.token)) }
}
function stylesheetLines(repo: Repo, item: Proposal, system: System, origin?: Proposal['origin']): Proposal {
  if (item.outside || !item.changes.some(change => change.kind === 'token')) return item
  const sheets = stylesheets(repo)
  const { code, report } = writeBack(sheets, item.changes, item.before, modesOf(system), resolver(system, item.changes), sheets.some(sheet => hasPair(sheet.text)) ? pageScheme(repo) : '')
  const config = configLines(repo, item, system, origin)
  if (config) { code.push({ kind: 'code', id: config.path, value: { edits: config.edits } }); report.push({ path: config.path, rows: config.rows, left: [] }) }
  if (!code.length) return item
  const changes = [...item.changes], before = [...item.before], kept: NonNullable<Proposal['writeBack']> = []
  for (const [i, change] of code.entries()) {
    if (change.kind !== 'code' || !change.value) continue
    const own = changes.findIndex(other => other.kind === 'code' && other.id === change.id)
    // The config's edits already hold the ones the change made there itself
    if (config && change.id === config.path) {
      if (own >= 0) changes[own] = change; else { changes.push(change); before.push(null) }
      if (config.rows.length) kept.push(report[i])
      continue
    }
    const mine = own >= 0 ? (changes[own] as Extract<Change, { kind: 'code' }>).value?.edits ?? [] : []
    const edits = change.value.edits.filter(edit => !mine.some(other => other.line === edit.line))
    if (!edits.length) continue
    if (own >= 0) changes[own] = { kind: 'code', id: change.id, value: { edits: [...mine, ...edits].sort((a, b) => a.line - b.line) } }
    else { changes.push({ kind: 'code', id: change.id, value: { edits } }); before.push(null) }
    const rows = report[i].rows.filter(row => edits.some(edit => edit.line === row.line))
    kept.push({ ...report[i], rows })
  }
  if (!kept.length) return item
  const tokens = new Set(kept.flatMap(file => file.rows.map(row => row.token))).size
  const files = kept.map(file => file.path).join(' and ')
  const note = files + ' ' + (kept.length > 1 ? 'hold ' : 'holds ') + (tokens === 1 ? 'this token' : 'these ' + (count[tokens] ?? tokens) + ' tokens') + ', so the same lines change there, written the way the file writes them.'
  return { ...item, changes, before, writeBack: kept, rationale: item.rationale.includes(note) ? item.rationale : item.rationale.trimEnd() + ' ' + note }
}

/** The applied changes made before one, the newest first */
const olderThan = (list: Proposal[], item: Pick<Proposal, 'id'> & Partial<Proposal>) => { const at = (p: Partial<Proposal>) => p.decided ?? p.created ?? ''; return list.filter(p => p.id !== item.id && p.status === 'applied' && at(p) < at(item)).sort((a, b) => at(b).localeCompare(at(a))) }
/** The values of an applied change that the app's stylesheets still have as they were, while the system holds the change's own */
function missedNow(repo: Repo, item: Pick<Proposal, 'changes' | 'before'>, system: System, earlier: Proposal[] = []) {
  const holds = (change: Change, mode?: string) => { const token = change.kind === 'token' ? system.tokens[change.id] : undefined; return !!token && JSON.stringify(valueIn(token, mode)) === JSON.stringify(valueIn((change as { value: Token }).value, mode)) }
  if (!item.changes.some((change, i) => change.kind === 'token' && change.value && item.before[i])) return undefined
  // A value saved over one that didn't reach the stylesheet either: the line still has the one before that
  const before = item.changes.map((change, i) => {
    let was = item.before[i]
    for (const older of earlier) if (change.kind === 'token' && older.missed?.some(value => value.token === change.id)) was = older.before[older.changes.findIndex(other => other.kind === 'token' && other.id === change.id)] ?? was
    return was
  })
  const modes = modesOf(system), sheets = stylesheets(repo)
  const missed = missedValues(sheets, item.changes, before, modes, sheets.some(sheet => hasPair(sheet.text)) ? pageScheme(repo) : '', resolver(system, []))
    .filter(value => holds(item.changes.find(change => change.kind === 'token' && change.id === value.token)!, value.mode === (modes[0] ?? 'Default') ? undefined : value.mode))
  return missed.length ? missed : undefined
}

const waitsForCheck = (origin?: Proposal['origin']) => origin?.kind === 'color-roles' && origin.values?.state === 'ask'
export function draftProposal(repo: Repo, input: unknown, author: string, base?: string, origin?: Proposal['origin']) {
  return withLock(area(repo, 'system.lock'), () => {
    const source = readSystem(repo)
    // A repo without a system file can take a change too; applying it writes the file (Import from code, first run).
    if (base && source.revision !== base) throw new Error('The system changed in the meantime. Start again from the current version.')
    const item = { ...withStylesheets(repo, makeProposal(input, source.system, source.revision, author, waitsForCheck(origin)), source.system, origin), ...(origin ? { origin } : {}) }
    write(area(repo, 'proposals.json'), [item, ...proposals(repo)])
    return item
  })
}

// A pending change redrawn with new contents (Import from code, once a question is answered): same id, same base.
/** What a cleanup's check stands for: these changes and no others */
export const digestOf = (changes: Change[]) => createHash('sha256').update(JSON.stringify(changes)).digest('hex')
/** What an edit did to a checked cleanup's own lines: the values it names now, and no claim that they stayed the same */
function edited(item: Proposal): Proposal {
  const o = item.origin?.kind === 'color-roles' ? item.origin : undefined, valueOf = (changes: Change[]) => new Map(changes.flatMap(c => c.kind === 'token' && c.value ? [[c.id, cssValue(c.value as Token)] as const] : []))
  if (o?.values?.state !== 'edited') return item
  const was = valueOf(item.revised?.previous.changes ?? []), is = valueOf(item.changes), moved = o.values.moved || [...is].some(([id, value]) => was.has(id) && was.get(id) !== value)
  return { ...item, ...(moved ? { rationale: item.rationale.replace('them names, and the values stay the same.', 'them names.') } : {}),
    origin: { ...o, values: { ...o.values, ...(moved ? { moved: true as const } : {}), names: o.values.names.map(n => n.id && is.has(n.id) ? { ...n, value: is.get(n.id)! } : n) } } }
}
/** A checked cleanup whose changes were edited since says so, wherever the edit came from: its proof is for another change */
function stillChecked(item: Proposal): Proposal {
  const o = item.origin?.kind === 'color-roles' ? item.origin : undefined
  if (!o?.values || item.status !== 'pending') return item
  const { proof: _, stuck, ...values } = o.values, of = o.values.state === 'done' ? o.values.proof?.of : stuck
  if (o.values.state !== 'done' && !stuck || of === digestOf(item.changes)) return item
  return { ...item, origin: { ...o, values: { ...values, state: 'edited' } } }
}
/** from: the changes this was made from. When the change holds others by now, nothing is written */
export function reviseProposal(repo: Repo, id: string, input: unknown, origin?: Proposal['origin'], from?: Change[]) {
  return withLock(area(repo, 'system.lock'), () => {
    const list = proposals(repo)
    const index = list.findIndex(item => item.id === id)
    if (index < 0 || list[index].status !== 'pending') throw new Error('This change has already been reviewed.')
    if (from && digestOf(from) !== digestOf(list[index].changes)) throw new Error('This change was edited meanwhile.')
    const system = readSystem(repo).system
    const item = withStylesheets(repo, makeProposal(input, system, list[index].base, list[index].author, waitsForCheck(origin ?? list[index].origin)), system, origin ?? list[index].origin)
    list[index] = { ...item, id: list[index].id, created: list[index].created, base: list[index].base, ...(origin ?? list[index].origin ? { origin: origin ?? list[index].origin } : {}) }
    const o = list[index].origin
    // Only the check itself gives the changes it was made from: its proof is for exactly what is written here
    if (from && o?.kind === 'color-roles' && o.values?.proof) list[index].origin = { ...o, values: { ...o.values, proof: { ...o.values.proof, of: digestOf(list[index].changes) } } }
    list[index] = stillChecked(list[index])
    write(area(repo, 'proposals.json'), list)
    return list[index]
  })
}
// Declar's own records for a workspace (import runs, check runs), next to its proposals and threads; never in the repo.
export const readData = <T>(repo: Repo, file: string, fallback: T) => read<T>(area(repo, file), fallback)
export const writeData = (repo: Repo, file: string, data: unknown) => write(area(repo, file), data)
export const dataDir = (repo: Repo) => join(dataPath, 'workspaces', repo.id)

// The files a proposal's code changes edit, with their new text. Throws, before anything is written, when a line no longer
// reads as it did when the change was drafted, or the path leaves the repo.
export function codeEdits(repo: Repo, changes: Change[]) {
  settleStyles()
  /** Each file's new text; null takes it away */
  const out = new Map<string, string | null>()
  for (const change of changes) {
    if (change.kind !== 'code' || !change.value) continue
    if (!wholeFile(change.value)) throw new Error(change.id + ' isn’t a whole file added or taken away. Nothing was changed.')
    const path = resolve(repo.path, change.id)
    if (change.value.file === 'new') {
      // A new file goes in a folder that is really in this repo, and never over anything that is there. A link that leads nowhere
      // doesn't "exist", so each part of the path is looked at without following it
      const there = (at: string) => !!lstatSync(at, { throwIfNoEntry: false })
      let folder = dirname(path)
      while (!there(folder)) folder = dirname(folder)
      if (!path.startsWith(repo.path + sep) || !existsSync(folder) || realpathSync(folder) !== folder || folder !== repo.path && !folder.startsWith(repo.path + sep)) throw new Error(change.id + ' must be a file inside this repository.')
      if (there(path)) throw new Error(change.id + ' is there already. Nothing was changed.')
      out.set(path, change.value.edits[0].after)
      continue
    }
    if (!path.startsWith(repo.path + sep) || !existsSync(path) || realpathSync(path) !== path) throw new Error(change.id + ' must be a file inside this repository.')
    const text = out.get(path) ?? readFileSync(path, 'utf8')
    if (change.value.file === 'gone') {
      if (text.replace(/\r\n/g, '\n') !== change.value.edits[0].before.replace(/\r\n/g, '\n')) throw new Error(change.id + ' changed since it was added, so it stays. Take it out by hand.')
      out.set(path, null)
      continue
    }
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    const lines = text.split(/\r?\n/)
    // Last line first, so a line that becomes several (the variables a change defines) doesn't move the lines still to come
    for (const edit of [...change.value.edits].sort((a, b) => b.line - a.line)) {
      const was = edit.before.split('\n').length
      if (lines.slice(edit.line - 1, edit.line - 1 + was).join('\n') !== edit.before) throw new Error(change.id + ' line ' + edit.line + ' changed since this was drafted. Run Check again.')
      lines.splice(edit.line - 1, was, ...edit.after.split('\n'))
    }
    out.set(path, lines.join(eol))
  }
  return out
}
/** An undo finds its own lines again after someone added or took out others around them, like a menu item an agent put in above. Only when
 *  there is no doubt which they are: the file holds each text exactly as often as the change wrote it, so none of them is someone
 *  else's. Anything less stops the undo: a line edited since, or copied */
function whereNow(repo: Repo, changes: Change[]): Change[] {
  return changes.map(change => {
    if (change.kind !== 'code' || !change.value || change.value.file || changes.some(other => other !== change && other.kind === 'code' && other.id === change.id)) return change
    const path = resolve(repo.path, change.id)
    if (!path.startsWith(repo.path + sep) || !existsSync(path) || realpathSync(path) !== path) return change
    const lines = readFileSync(path, 'utf8').split(/\r?\n/), edits = change.value.edits
    const reads = (text: string[], at: number) => text.every((line, i) => lines[at + i] === line)
    if (edits.every(edit => reads(edit.before.split('\n'), edit.line - 1))) return change
    const now = new Map<typeof edits[number], number>()
    for (const before of new Set(edits.map(edit => edit.before))) {
      const ours = edits.filter(edit => edit.before === before).sort((a, b) => a.line - b.line), text = before.split('\n')
      const there = lines.flatMap((_, at) => reads(text, at) ? [at + 1] : [])
      if (there.length !== ours.length) throw new Error(change.id + ' was edited in the same place since, so undoing this could lose that edit. Nothing was changed. Remove that edit first, then undo.')
      ours.forEach((edit, i) => now.set(edit, there[i]))
    }
    const moved = edits.map(edit => ({ ...edit, line: now.get(edit)! })), order = [...moved].sort((a, b) => a.line - b.line)
    if (order.some((edit, i) => i > 0 && order[i - 1].line + order[i - 1].before.split('\n').length > edit.line)) throw new Error(change.id + ' was edited in the same place since, so undoing this could lose that edit. Nothing was changed. Remove that edit first, then undo.')
    return { ...change, value: { ...change.value, edits: moved } }
  })
}
/** A file isn't taken away while the code still uses it: a component made by a change, and used in new places since */
function stillUsed(repo: Repo, files: Map<string, string | null>) {
  const code = () => gitSync(repo.path, '-c', 'core.quotePath=false', 'ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter(file => /\.(?:[cm]?[jt]sx?|mdx?|vue|svelte|astro)$/.test(file)).map(file => join(repo.path, file))
  for (const [gone, now] of files) {
    if (now !== null || !/\.[jt]sx?$/.test(gone) || !existsSync(gone)) continue
    const names = [...readFileSync(gone, 'utf8').matchAll(/export (?:default )?(?:function|const) (\w+)/g)].map(m => m[1]), from = basename(gone).replace(/\.[jt]sx?$/, '')
    const imports = new RegExp('[\'"`][^\'"`\\n]*/' + from.replace(/[^\w]/g, '\\$&') + '(?:\\.[jt]sx?)?[\'"`]'), drawn = names.length ? new RegExp('<(?:' + names.join('|') + ')\\b') : undefined
    for (const path of new Set(code())) {
      if (files.get(path) === null || !existsSync(path)) continue
      const text = files.get(path) ?? readFileSync(path, 'utf8')
      if (imports.test(text) || files.has(path) && drawn?.test(text)) throw new Error(basename(path) + ' uses ' + (names[0] ?? basename(gone)) + ' now, so undoing this would break it. Remove it there first, then undo.')
    }
  }
}
class NameInUse extends Error {}
/** An undo doesn't take away a name the code still uses once it is done: bg-brand in a page written since (server/names-gone.ts) */
function namesStillUsed(repo: Repo, files: Map<string, string | null>) {
  const at = (path: string) => path.slice(repo.path.length + 1).split(sep).join('/')
  const edited = [...files].filter(([path]) => existsSync(path)), before = edited.map(([path]) => ({ path: at(path), text: readFileSync(path, 'utf8') }))
  const after = [...files].flatMap(([path, text]) => text === null ? [] : [{ path: at(path), text }]), changed = new Set([...files.keys()].map(at))
  const gone = goneNames(before, after, stylesheets(repo).filter(sheet => !changed.has(sheet.path)), usesTailwind3(repo))
  if (!gone.names.length && !gone.vars.length) return
  const list = gitSync(repo.path, '-c', 'core.quotePath=false', 'ls-files', '--cached', '--others', '--exclude-standard').split('\n')
    .filter(path => readsNames.test(path) && !changed.has(path) && !/(^|\/)(node_modules|dist|build|out|vendor|\.next|\.declar)\//.test(path))
  const rest = [...new Set(list)].flatMap(path => { try { return [{ path, text: readFileSync(join(repo.path, path), 'utf8') }] } catch { return [] } })
  const use = usedStill(gone, [...rest, ...after.filter(file => readsNames.test(file.path))])
  if (use) throw new NameInUse(use.path + ' uses ' + use.name + ' now, so undoing this would break it. Remove it there first, then undo.')
}
/** The line above and the line below each code edit, as the file reads now: before the edit while the change is pending or rejected,
 *  after it once applied (the change page's diff, design sc-change). One list per change, one entry per edit, in the edit's order. */
export function codeContext(repo: Repo, id: string) {
  const item = proposals(repo).find(candidate => candidate.id === id)
  if (!item) throw new Error('This change no longer exists.')
  const applied = item.status === 'applied'
  const files = new Map<string, string[]>()
  return item.changes.map(change => {
    if (change.kind !== 'code' || !change.value) return []
    const path = resolve(repo.path, change.id)
    if (!path.startsWith(repo.path + sep) || !existsSync(path) || realpathSync(path) !== path) return change.value.edits.map(() => ({}))
    const lines = files.get(path) ?? readFileSync(path, 'utf8').split(/\r?\n/)
    files.set(path, lines)
    // Once applied the file holds every earlier edit's new lines: later edits sit that much further down
    const sorted = [...change.value.edits].sort((a, b) => a.line - b.line)
    let shift = 0
    const found = new Map<typeof sorted[number], { above?: { a: number; b: number; text: string }; below?: { a: number; b: number; text: string } }>()
    for (const edit of sorted) {
      const was = edit.before.split('\n').length, now = edit.after.split('\n').length
      const top = (applied ? edit.line + shift : edit.line) - 1
      const span = applied ? now : was
      const above = top > 0 ? lines[top - 1] : undefined, below = lines[top + span]
      found.set(edit, { ...(above !== undefined ? { above: { a: edit.line - 1, b: edit.line - 1 + shift, text: above } } : {}), ...(below !== undefined ? { below: { a: edit.line + was, b: edit.line + now + shift, text: below } } : {}) })
      shift += now - was
    }
    return change.value.edits.map(edit => found.get(edit) ?? {})
  })
}
/** Next's dev server goes on with the old stylesheet when it changes together with many files, even after a restart: the new sizes were
 *  missing on screen each time (an app we tested on, Next 16.2.4, 23 Dec). Changed once more a moment later, it is read. So everything is written
 *  at once, the stylesheet with an empty line at its end, and that line goes 1.5 seconds later: stopped in between, the app is whole.
 *  Only where that server has run: .next/dev is its folder */
const nextDevRan = (path: string): boolean => { const dir = dirname(path); return dir !== path && (existsSync(join(dir, '.next/dev')) || !existsSync(join(dir, '.git')) && nextDevRan(dir)) }
/** The stylesheets whose empty line still waits, and what each must end as */
const waiting = new Map<string, { text: string; timer: NodeJS.Timeout }>()
/** Takes the empty line off now: on its time, and before Declar reads, writes, publishes or closes, so an Undo right after Apply gives
 *  back the very same file. A file someone else changed since is theirs: it stays as it is */
export function settleStyles() {
  for (const [path, { text, timer }] of waiting) {
    clearTimeout(timer); waiting.delete(path)
    try { if (readFileSync(path, 'utf8') === text + '\n') writeFileSync(path, text) } catch { /* gone or locked: the empty line does no harm */ }
  }
}
const again = (path: string, text: string) => { atEnd(settleStyles); waiting.set(path, { text, timer: setTimeout(settleStyles, 1500) }) }
/** Writes a change's files, all of them or none: when one can't be written, the ones before it go back as they were (23 Dec: a
 *  read-only file left an app half changed). null takes a file away; one that wasn't there is made, never over whatever took its place. `then` is what must hold with them, the system file: when it fails, they go back too */
export function putCode(files: Map<string, string | null>, then?: () => void) {
  settleStyles()
  const done: [string, Buffer | undefined][] = [], twice = new Set(files.size > 1 ? [...files].flatMap(([path, text]) => text !== null && path.endsWith('.css') && existsSync(path) && nextDevRan(path) ? [path] : []) : [])
  try {
    for (const [path, text] of files) {
      const was = existsSync(path) ? readFileSync(path) : undefined
      if (text === null) { rmSync(path); done.push([path, was]); continue }
      if (!was) mkdirSync(dirname(path), { recursive: true })
      // Listed first: a write that stops halfway, as on a full disk, is put back too
      if (was) { done.push([path, was]); writeFileSync(path, twice.has(path) ? text + '\n' : text) } else { writeFileSync(path, text, { flag: 'wx' }); done.push([path, undefined]) }
    }
    then?.()
    for (const path of twice) again(path, files.get(path)!)
  } catch (error) {
    for (const [path, was] of done.reverse()) try { if (was) { if (!existsSync(path) || !readFileSync(path).equals(was)) writeFileSync(path, was) } else rmSync(path, { force: true }) } catch { /* the reason below says what stopped it */ }
    const { code, path } = error as NodeJS.ErrnoException
    throw code && path ? new Error('Declar couldn’t write ' + basename(path) + (code === 'EACCES' || code === 'EPERM' ? ': it’s read-only' : code === 'ENOSPC' ? ': the disk is full' : '') + '. Nothing was changed.') : error
  }
}
function writeCode(repo: Repo, changes: Change[]) { putCode(codeEdits(repo, changes)) }
/** Changes a pending proposal in place (its origin, its changes), for the one question a Library duplicate asks. */
export function updateProposal(repo: Repo, id: string, revise: (item: Proposal) => Proposal) {
  return withLock(area(repo, 'system.lock'), () => {
    const all = proposals(repo)
    const index = all.findIndex(item => item.id === id)
    if (index < 0 || all[index].status !== 'pending') throw new Error('This change has already been reviewed or removed. Go back to Changes for the latest.')
    const was = all[index]
    all[index] = revise(was)
    // A revision that redraws the changes and keeps the old record (a contrast fix, a tidy) would leave Revert one short:
    // it can't undo a change it has no record of (journey sims round 2, Kai)
    if (all[index].changes !== was.changes && all[index].before === was.before) all[index] = { ...all[index], before: beforeOf(readSystem(repo).system, all[index].changes) }
    all[index] = stillChecked(all[index])
    write(area(repo, 'proposals.json'), all)
    return all[index]
  })
}
export const proposalsOf = proposals
/** Takes a draft away that no one reviewed: a component Declar couldn't prove, or parts the person keeps separate (D146) */
export function dropProposal(repo: Repo, id: string) {
  withLock(area(repo, 'system.lock'), () => write(area(repo, 'proposals.json'), proposals(repo).filter(item => item.id !== id || item.status !== 'pending')))
}

/** What a component change has to pass at Apply (server/part-turn.ts sets it; it reads this file, so it can't be imported here).
 *  Until it is set, none can be applied */
let partGate: (repo: Repo, item: Proposal) => void = () => { throw new Error('This can’t be checked here. Open it in Declar.') }
export const setPartGate = (gate: typeof partGate) => { partGate = gate }

export function decideProposal(repo: Repo, id: string, asked: 'apply' | 'reject') {
  withLock(area(repo, 'system.lock'), () => {
    const source = workspace(repo)
    const item = source.proposals.find(p => p.id === id)
    if (!item || item.status !== 'pending') throw new Error('This change has already been reviewed or removed. Go back to Changes for the latest.')
    // D126 K2 (sc-d126-k2-second-start): a second system applies as picked; Keep sets the new one aside, rejected
    const second = item.origin?.kind === 'references' ? item.origin.second : undefined
    if (asked === 'apply' && second && !second.pick) throw new Error('Choose one first: keep yours, replace it, or merge.')
    const decision = asked === 'apply' && second?.pick === 'keep' ? 'reject' : asked
    if (decision === 'apply' && second?.pick && second.pick !== 'keep') {
      item.changes = resolveSecond(source.system, item.changes, second.pick)
      item.before = beforeOf(source.system, item.changes)
    }
    // Before the branches below: a colors change can be code only, when its classes read tokens the system already has
    if (decision === 'apply' && item.origin?.kind === 'color-roles') {
      // Drafted before the cleanup kept to colors (23 Dec): it could also rewrite buttons, links and text sizes
      if ('copies' in item.origin) throw new Error('This cleanup was drafted by an older version that could also rewrite buttons and links. Reject it, then ask for a new one.')
      if (item.origin.questions.length) throw new Error('Answer the questions first.')
      if (item.origin.values?.state === 'ask') throw new Error('This hasn’t been checked in your app yet, so it can’t be applied.')
      if (item.origin.values?.state === 'edited' || stillChecked(item) !== item) throw new Error(item.origin.values?.stuck ? stuckLine : editedLine('Declar'))
      // A token whose value changed since would repaint the classes pointed at it
      assertNoOutsideEdit(repo)
      if (source.revision !== item.base) throw new Error('The system changed since this was drafted. Reject it, then ask for it again.')
    }
    if (decision === 'apply' && item.origin?.kind === 'part') partGate(repo, item)
    item.decided = new Date().toISOString()
    if (item.outside) {
      // An edit made outside Declar (fix 2): Apply approves the file as it was edited; Reject writes the approved one back
      const kept = readSource(repo)
      if (kept.revision !== item.base) throw new Error('The system changed since this edit. Reject it and make the edit again.')
      const text = decision === 'apply' ? item.outside.raw : kept.raw!
      validateSystem(JSON.parse(text))
      writeText(join(repo.path, systemFile), text)
      noteApproved(repo, text)
      item.status = decision === 'apply' ? 'applied' : 'rejected'
      if (decision === 'apply') item.appliedRevision = revisionOf(text)
    }
    else if (decision === 'reject') item.status = 'rejected'
    else if (item.changes.every(change => change.kind === 'code')) {
      // Code only (a Check fix): the system file stays as it is; every line is checked before any file is written.
      writeCode(repo, item.changes)
      item.status = 'applied'
    } else {
      if (item.origin?.kind === 'library' && !item.origin.themes) throw new Error('Answer the question first.')
      if (item.origin?.kind === 'figma') { const { asks, answers } = item.origin; if (asks.some(ask => !answers[ask])) throw new Error('Answer the questions first.') }
      assertNoOutsideEdit(repo)
      if (source.revision !== item.base) throw new Error('The system changed since this was drafted. Reject it, then ask for it again.')
      assertCanonicalPath(repo)
      const updated: System = applyChanges(source.system, item.changes)
      // Keep the file's own layout so the diff, and the published PR, show only the approved changes.
      const text = formatLike(updated, readSource(repo).raw)
      item.appliedRevision = revisionOf(text)
      // Record the intended revision before writing the system so an interrupted approval can be recognized.
      write(area(repo, 'proposals.json'), source.proposals)
      if (readSystem(repo).revision !== item.base) throw new Error('The system changed while Declar was applying this. None of your files were changed.')
      const edits = codeEdits(repo, item.changes)
      stillUsed(repo, edits)
      if (item.revertOf) namesStillUsed(repo, edits)
      putCode(edits, () => writeText(join(repo.path, systemFile), text))
      if (!source.initialized) noteStarted(repo)
      noteApproved(repo, text)
      item.missed = missedNow(repo, item, updated, olderThan(source.proposals, item))
      // Next's dev server, off right now, starts with the styles it kept when the stylesheet and other files changed together. Saving
      // the stylesheet as it is doesn't make it read it again; any change does (measured on 16.2.4)
      const files = item.changes.flatMap(change => change.kind === 'code' && change.value ? [change.id] : []), sheet = files.length > 1 ? files.find(file => file.endsWith('.css') && nextDevRan(join(repo.path, file))) : undefined
      if (sheet) item.stylesKept = sheet
      item.status = 'applied'
    }
    write(area(repo, 'proposals.json'), source.proposals)
    if (item.status === 'applied') saveVersion(repo)
  })
  return workspace(repo)
}

/** A person's own edit from the token panel (QA batch 1, 17 Dec; sc-entry-saved): applied at once, no review. Saves in a row,
 *  with no other change applied between, join one version by that person, so many quick tweaks are one version and one pull
 *  request; each token keeps the value from before the version, and a token back at that value leaves it. `undo` is the draft
 *  that puts this save back. */
/** A code change that adds or takes out lines, so the lines after it have other numbers once it is written */
const grows = (change: Change) => change.kind === 'code' && !!change.value?.edits.some(edit => edit.before.includes('\n') || edit.after.includes('\n'))
export function saveOwnEdit(repo: Repo, input: unknown, author: string) {
  return withLock(area(repo, 'system.lock'), () => {
    const source = workspace(repo)
    assertCanonicalPath(repo)
    // An edit made outside Declar waits in Changes; saving over it would lose it (fa14cb5)
    assertNoOutsideEdit(repo)
    const plain = makeProposal(input, source.system, source.revision, author)
    // D117: the app's stylesheet lines that hold these tokens are saved with them, as Apply writes them
    const item = withStylesheets(repo, plain, source.system)
    // Undo takes a line added to a Tailwind config out again, where giving the color its old value would leave the line behind
    const lines = item.changes.filter(change => change.kind === 'code' && !plain.changes.includes(change) && grows(change))
    const undo = { title: 'Undo ' + plain.title, rationale: 'Put back.', changes: [...plain.changes.map((change, i) => ({ ...change, value: plain.before[i] })) as Change[], ...lines.map(change => reverseOne(change, null))] }
    const all = proposals(repo)
    const at = (p: Proposal) => p.decided ?? p.created
    const latest = all.filter(p => p.status === 'applied' && p.base !== 'empty').sort((a, b) => at(b).localeCompare(at(a)))[0]
    const key = (change: Change) => change.kind + '|' + ('id' in change ? change.id : '')
    // A line added to a Tailwind config moves the ones after it, so the next save is a version of its own, unless it takes back
    // exactly what this one wrote
    const takesBack = (change: Change) => { const other = item.changes.find(next => key(next) === key(change)); return !!other && JSON.stringify(reverseOne(change, null).value) === JSON.stringify(other.value) }
    const joins = latest?.own && latest.author === author && !latest.published && !latest.changes.some(change => grows(change) && !takesBack(change)) && !item.changes.some(change => change.kind === 'code' && change.value?.edits.some(edit => edit.before.includes('\n')) && !latest.changes.some(other => key(other) === key(change) && takesBack(other)))
    const changes: Change[] = joins ? [...latest.changes] : [], before: Proposal['before'] = joins ? [...latest.before] : []
    item.changes.forEach((change, i) => {
      const index = changes.findIndex(other => key(other) === key(change))
      if (index < 0) { changes.push(change); before.push(item.before[i]); return }
      const earlier = changes[index]
      if (change.kind !== 'code' || earlier.kind !== 'code' || !change.value || !earlier.value) { changes[index] = change; return }
      if (takesBack(earlier)) { changes[index] = { kind: 'code', id: change.id, value: null }; return }
      // The same stylesheet again: each line keeps how it read before the version and takes its newest text; a line back as it was leaves it
      const lines = new Map(earlier.value.edits.map(edit => [edit.line, edit]))
      for (const edit of change.value.edits) { const was = lines.get(edit.line); lines.set(edit.line, { line: edit.line, before: was?.before ?? edit.before, after: edit.after }) }
      const edits = [...lines.values()].filter(edit => edit.before !== edit.after).sort((a, b) => a.line - b.line)
      changes[index] = { kind: 'code', id: change.id, value: edits.length ? { edits } : null }
    })
    // A token back at the value it had before the version leaves the version
    const kept = changes.map((change, i) => change.kind === 'code' ? !!change.value : JSON.stringify(change.value) !== JSON.stringify(before[i]))
    const version = { changes: changes.filter((_, i) => kept[i]), before: before.filter((_, i) => kept[i]) }
    const updated: System = applyChanges(source.system, item.changes)
    const text = formatLike(updated, readSource(repo).raw)
    // Every stylesheet line is checked before anything is written
    const code = codeEdits(repo, item.changes)
    const id = joins ? latest.id : item.id
    const rest = all.filter(p => p.id !== id)
    // A rename (13:35) names itself, and lists the code that still uses the old CSS name; Declar edits no app code
    const gone = item.changes.find((change, i) => change.kind === 'token' && change.value === null && item.before[i])
    const titled = gone && 'id' in gone
      ? { title: joins ? ownTitle(source.system, ...tokensOnly(version)).title : item.title, rationale: [plain.rationale + '\n' + codeUses(repo, gone.id, item.before[item.changes.indexOf(gone)] as Token), joins ? latest.rationale : ''].filter(Boolean).join('\n') }
      : ownTitle(source.system, ...tokensOnly(version))
    // The stylesheet lines the version holds, listed for its page (one entry per file, the newest reading of each line)
    const files = new Map<string, NonNullable<Proposal['writeBack']>[number]>()
    for (const report of [...(joins ? latest.writeBack ?? [] : []), ...(item.writeBack ?? [])]) {
      const was = files.get(report.path)
      // By its value, not its line: a light-dark() line holds two
      const key = (row: { line: number; variable: string; mode: string }) => [row.line, row.variable, row.mode].join(' ')
      const rows = new Map([...(was?.rows ?? []), ...report.rows].map(row => [key(row), row]))
      for (const [at, row] of rows) { const first = was?.rows.find(other => key(other) === at); if (first) rows.set(at, { ...row, now: first.now }) }
      files.set(report.path, { path: report.path, rows: [...rows.values()].filter(row => row.now !== row.after).sort((a, b) => a.line - b.line), left: report.left })
    }
    const writeBackRows = [...files.values()].filter(file => file.rows.length)
    const next: Proposal | undefined = version.changes.some(change => change.kind !== 'code') ? { ...(joins ? latest : item), ...titled, ...version, id, status: 'applied', own: true, decided: new Date().toISOString(), appliedRevision: digest(text), ...(writeBackRows.length ? { writeBack: writeBackRows } : { writeBack: undefined }) } : undefined
    putCode(code, () => writeText(join(repo.path, systemFile), text))
    const older = olderThan(all, { id: '', decided: new Date().toISOString() }).filter(p => p.id !== id)
    if (next) next.missed = missedNow(repo, next, updated, older)
    write(area(repo, 'proposals.json'), next ? [next, ...rest] : rest)
    // Declar wrote it: the approved file from now on (fa14cb5's outside-edit check)
    noteApproved(repo, text)
    if (next) saveVersion(repo)
    const missed = missedNow(repo, plain, updated, joins ? [latest, ...older] : older)
    return { version: next?.id, undo, ...(missed ? { missed } : {}) }
  })
}
/** Where the repo and the apps connected to it still write var(--<old name>) (13:35): "Code that still uses var(--x):
 *  src/app.css:3, src/Button.tsx:9", or that none does. Read with git grep, tracked and untracked files, no app file changed. */
function codeUses(repo: Repo, id: string, token?: Token) {
  // A color Tailwind 3 holds has no variable: its classes read it from the config, which still has it
  const end = classEnd(token)
  if (end) return 'Classes such as bg-' + end + ' still get their color from Tailwind, so the app looks the same.'
  const name = cssName(id), hits: string[] = []
  const folders = [repo.path, ...readData<{ path: string }[]>(repo, 'apps.json', []).map(link => link.path)]
  for (const folder of [...new Set(folders)]) {
    let found = ''
    try { found = gitSync(folder, 'grep', '-n', '-I', '--untracked', '-F', '-e', 'var(' + name + ')', '-e', 'var(' + name + ',', '-e', 'var(' + name + ' ', '--', '.', ':!.declar', ':!node_modules') } catch { continue }
    const where = folder === repo.path ? '' : basename(folder) + '/'
    for (const line of found.split('\n').filter(Boolean)) { const [file, at] = line.split(':'); hits.push(where + file + ':' + at) }
  }
  const shown = hits.slice(0, 20)
  return hits.length ? 'Code that still uses var(' + name + '): ' + shown.join(', ') + (hits.length > shown.length ? ' and ' + (hits.length - shown.length) + ' more' : '') + '.' : 'No code uses var(' + name + ').'
}
/** A version's changes and their earlier values without the stylesheet lines that go with them (D117) */
const tokensOnly = (version: { changes: Change[]; before: Proposal['before'] }): [Change[], Proposal['before']] => { const keep = version.changes.map(change => change.kind !== 'code'); return [version.changes.filter((_, i) => keep[i]), version.before.filter((_, i) => keep[i])] }
function ownTitle(system: System, changes: Change[], before: Proposal['before']) {
  const ids = changes.map(change => (change as { id?: string }).id ?? change.kind)
  const lines = changes.map((change, i) => change.kind === 'token' && before[i] && change.value ? editSummary(change.id, before[i] as Token, change.value as Token, system) : '').filter(Boolean)
  const rationale = lines.join('\n') || 'Edited ' + ids.join(', ') + '.'
  if (ids.length !== 1) return { title: ids[0] + ' and ' + (ids.length - 1) + ' more token' + (ids.length > 2 ? 's' : ''), rationale }
  // One token: its name, and the mode when only one mode changed (sc-entry-publish: "action.soft in Dark")
  const was = before[0] as Token | null, now = changes[0].value as Token | null
  const modes = modesOf(system)
  const moved = was && now && modes.length > 1 ? modes.filter(mode => valueToText(now, mode) !== valueToText(was, mode)) : []
  return { title: ids[0] + (moved.length === 1 ? ' in ' + moved[0] : ''), rationale }
}

// Undo a Reject (the folded card's Undo): the change is pending again, as it was drafted.
/** D066: a follow-up on a pending draft revises that draft instead of making a second change. The newer proposal is the whole
 *  revised draft (propose_change checks a draft as a whole: its modes, its aliases), so its changes take the draft's place under
 *  the draft's id and title; the newer proposal is dropped. */
/** keepTitle: a references draft keeps Declar's own title ("Draft from 3 references"); any other take brings its title, so a draft
 *  widened from the charts to the whole app no longer reads "Calmer chart colors" (test round 7, Maya, R7-13; caught by the eval
 *  "widened": the agent retitled it and the fold dropped the new title) */
export function foldIntoDraft(repo: Repo, draftId: string, newerId: string, keepTitle = false, add = false) {
  return withLock(area(repo, 'system.lock'), () => {
    const all = proposals(repo)
    const draft = all.find(item => item.id === draftId), newer = all.find(item => item.id === newerId)
    // A draft revised in place is its own newer take: nothing to fold, and nothing to drop
    if (draftId === newerId && draft?.status === 'pending') return draft
    if (!draft || draft.status !== 'pending' || !newer || newer.status !== 'pending') throw new Error('This draft has already been reviewed.')
    draft.revised = { at: new Date().toISOString(), previous: { title: draft.title, rationale: draft.rationale, changes: draft.changes, before: draft.before, writeBack: draft.writeBack, origin: draft.origin } }
    // D131 (test round 7, Maya): a follow-up in the conversation adds to the draft and never drops what it held. Her calm colors
    // were lost when "make tokens from the orange classes" took the draft's place whole
    if (add) {
      const { system } = readSystem(repo), takes = [draft, newer].map(take => ({ ...take }))
      Object.assign(draft, addToDraft(draft, newer, keepTitle))
      draft.changes = syncAddedLines(stylesheets(repo), draft.changes, modesOf(system), new Set(newer.changes.flatMap(change => change.kind === 'token' ? [change.id] : [])), resolver(system, draft.changes))
      Object.assign(draft, configOfBoth(repo, draft, takes, system))
      Object.assign(draft, edited(stillChecked(draft)))
      write(area(repo, 'proposals.json'), all.filter(item => item.id !== newerId))
      return draft
    }
    // The description follows the latest take, so it never disagrees with the rows (live re-test, 13 Dec)
    // A redraft is made on the current system, so it is no longer out of date (sc-change-redrafted)
    draft.changes = newer.changes; draft.before = newer.before; draft.rationale = newer.rationale; draft.base = newer.base
    if (!keepTitle && newer.title) draft.title = newer.title
    // The stylesheet lines it writes follow the take too: the page's Now/After table kept the first take's values (test round 6, Nia)
    draft.writeBack = newer.writeBack
    Object.assign(draft, edited(stillChecked(draft)))
    write(area(repo, 'proposals.json'), all.filter(item => item.id !== newerId))
    return draft
  })
}
/** The Tailwind config's edits once two takes are one draft: written again from the tokens the draft now holds, since two takes that
 *  each add a line at one place can't be merged as text. Lines a take wrote there by hand stay. */
function configOfBoth(repo: Repo, draft: Proposal, takes: Proposal[], system: System): Pick<Proposal, 'changes' | 'before' | 'writeBack'> {
  const configs = tailwindConfigs(repo), config = configs[0], same = { changes: draft.changes, before: draft.before, writeBack: draft.writeBack }
  const editsIn = (item: Pick<Proposal, 'changes'>) => { const own = item.changes.find(change => change.kind === 'code' && change.id === config.path); return own?.kind === 'code' ? own.value?.edits : undefined }
  const without = <T extends Pick<Proposal, 'changes' | 'before'>>(item: T): T => { const at = item.changes.findIndex(change => change.kind === 'code' && change.id === config.path); return at < 0 ? item : { ...item, changes: item.changes.filter((_, i) => i !== at), before: item.before.filter((_, i) => i !== at) } }
  if (configs.length !== 1 || !takes.some(editsIn)) return same
  // A take whose edits are only what its tokens write needs none of them kept
  const byHand = takes.filter(take => { const edits = editsIn(take); return edits && withEdits(config.text, edits) !== withEdits(config.text, configLines(repo, without(take), system, take.origin)?.edits ?? []) })
  if (byHand.length > 1) return same
  const bare = without(draft), base = byHand.length ? { ...bare, changes: [...bare.changes, { kind: 'code' as const, id: config.path, value: { edits: editsIn(byHand[0])! } }], before: [...bare.before, null] } : bare
  const back = configLines(repo, base, system, draft.origin)
  const rest = (draft.writeBack ?? []).filter(file => file.path !== config.path)
  if (!back) return { changes: base.changes, before: base.before, writeBack: rest.length ? rest : undefined }
  return { changes: [...bare.changes, { kind: 'code', id: back.path, value: { edits: back.edits } }], before: [...bare.before, null], writeBack: [...rest, { path: back.path, rows: back.rows, left: [] }] }
}
/** D131: the draft with the follow-up added. A token or file the follow-up drafts again takes its new value (a file's lines
 *  merge, the follow-up's line winning); everything else stays. A token drafted at the value it has now leaves the draft: that is
 *  how the person takes one out. The title stays unless the follow-up is a whole new take (it drafts everything the draft held). */
export function addToDraft(draft: Proposal, newer: Proposal, keepTitle = false): Pick<Proposal, 'title' | 'rationale' | 'changes' | 'before' | 'writeBack' | 'base' | 'origin' | 'revised'> {
  const key = (change: Change) => change.kind + ':' + change.id
  const fresh = new Map(newer.changes.map((change, i) => [key(change), i]))
  let changes: Change[] = [], before: Proposal['before'] = []
  const added: string[] = [], changed: string[] = [], kept: string[] = [], removed: string[] = []
  // A whole new take drafts again everything the draft held, at the same values or new ones (the eval "widened", R7-13: the
  // charts drafted again with the whole app's roles)
  let missed = 0
  draft.changes.forEach((change, i) => {
    const j = fresh.get(key(change))
    if (j === undefined) { changes.push(change); before.push(draft.before[i]); kept.push(change.id); missed++; return }
    fresh.delete(key(change))
    const next = newer.changes[j]
    if (change.kind === 'code' && next.kind === 'code' && change.value && next.value) {
      const held = new Map(change.value.edits.map(edit => [edit.line, edit])), lines = new Set(next.value.edits.map(edit => edit.line))
      changes.push({ kind: 'code', id: change.id, value: { edits: [...change.value.edits.filter(edit => !lines.has(edit.line)), ...next.value.edits.map(edit => { const was = held.get(edit.line); return was ? mergeLineEdits(was, edit) : edit })].sort((a, b) => a.line - b.line) } })
    // Where the code holds a color stays known when a follow-up gives only its new value
    } else changes.push(change.kind === 'token' && next.kind === 'token' && change.value && next.value && themePath(change.value as Token) && !themePath(next.value as Token) ? { ...next, value: { ...next.value as Token, extensions: { ...(next.value as Token).extensions, 'org.declar.code': (change.value as Token).extensions!['org.declar.code'] } } } as Change : next)
    before.push(newer.before[j])
    // A file both takes edit says nothing of its own: its lines follow the tokens and files named around it
    if (change.kind === 'code') return
    if (JSON.stringify(next) !== JSON.stringify(change)) changed.push(change.id); else kept.push(change.id)
  })
  for (const j of fresh.values()) { changes.push(newer.changes[j]); before.push(newer.before[j]); added.push(newer.changes[j].id) }
  const out = new Set(changes.flatMap((change, i) => change.kind === 'token' && JSON.stringify(change.value) === JSON.stringify(before[i]) ? [i] : []))
  for (const i of out) { removed.push(changes[i].id); for (const list of [added, changed, kept]) { const at = list.indexOf(changes[i].id); if (at >= 0) list.splice(at, 1) } }
  changes = changes.filter((_, i) => !out.has(i)); before = before.filter((_, i) => !out.has(i))
  // The stylesheet lines it lists merge the same way, by file and line
  const files = new Map<string, NonNullable<Proposal['writeBack']>[number]>()
  for (const file of [...(draft.writeBack ?? []), ...(newer.writeBack ?? [])]) {
    const was = files.get(file.path)
    files.set(file.path, was ? { path: file.path, rows: [...was.rows.filter(row => !file.rows.some(other => other.line === row.line && other.mode === row.mode && other.variable === row.variable)), ...file.rows].sort((a, b) => a.line - b.line), left: [...was.left.filter(row => !file.left.some(other => other.line === row.line)), ...file.left] } : file)
  }
  const whole = !missed && !removed.length
  return {
    // The agent names the whole change as it now stands, so its title shows; tokens made from classes name only their part (R7-13;
    // test round 9, Elif and Ravi: "now titled …" and the title never changed)
    title: !keepTitle && newer.title && (whole || newer.origin?.kind !== 'color-roles') ? newer.title : draft.title,
    // The latest take describes the whole change (the agent is told so), so the page never stacks explanations that disagree (test
    // round 9, Priya: five of them). Tokens made from classes add their own words: that tool only knows its part
    rationale: whole || newer.origin?.kind !== 'color-roles' ? newer.rationale : draft.rationale.trimEnd() + '\n\n' + newer.rationale,
    changes, before, writeBack: files.size ? [...files.values()] : undefined, base: newer.base,
    origin: draft.origin ?? newer.origin,
    revised: { ...draft.revised!, summary: { added, changed, kept, removed } }
  }
}
/** Undo revision (D066): the draft goes back to what it was before the last follow-up. */
export function undoRevision(repo: Repo, id: string) {
  withLock(area(repo, 'system.lock'), () => {
    const all = proposals(repo)
    const item = all.find(p => p.id === id)
    if (!item || item.status !== 'pending' || !item.revised) throw new Error('This draft has no revision to undo.')
    Object.assign(item, item.revised.previous)
    delete item.revised
    write(area(repo, 'proposals.json'), all)
  })
  const origin = proposals(repo).find(p => p.id === id)?.origin, o = origin?.kind === 'color-roles' ? origin : undefined, waits = o?.values?.state
  // Declar answers in the conversation like any next step (build questions, "Undo revision, and pending signs", 13 Dec 20:25):
  // the revision's reply stays as it was, and a new turn says what happened, with the draft reply's own next steps
  for (const thread of threads(repo)) {
    const last = thread.messages[thread.messages.length - 1]
    if (!last?.proposals?.includes(id) || !last.next?.some(step => step.action === 'undo-revision')) continue
    for (const message of thread.messages) if (message.next) message.next = undefined
    thread.messages.push({ role: 'user', text: 'Undo revision' }, {
      role: 'assistant', text: 'Undone. The draft is back to before the revision. Still one change, nothing applied.', proposals: [id], at: new Date().toISOString(),
      // A cleanup has no look to redo; one whose check doesn't count yet can't be applied
      next: waits === 'edited' ? [{ icon: 'check', label: 'Check again', action: 'part-check:' + id }] : waits === 'ask' ? [{ icon: 'sparkle', label: 'Review the cleanup', action: 'review:' + id }]
        : [{ icon: 'check', label: 'Apply', action: 'apply' }, ...(o?.clean ? [] : [{ icon: 'arrows-clockwise', label: 'Redo colors', action: 'ask:Redo the colors.' }, { icon: 'arrows-clockwise', label: 'Redo type', action: 'ask:Redo the type.' }])]
    })
    saveThread(repo, thread)
  }
  return workspace(repo)
}
export function undoReject(repo: Repo, id: string) {
  withLock(area(repo, 'system.lock'), () => {
    const all = proposals(repo)
    const item = all.find(p => p.id === id)
    if (!item || item.status !== 'rejected') throw new Error('Only a rejected change can be brought back.')
    item.status = 'pending'
    delete item.decided
    delete item.reason
    write(area(repo, 'proposals.json'), all)
  })
  return workspace(repo)
}
/** D132 (ah-reject-reason): the person's one line after Reject, kept on the rejected change for the Changes row and its page */
export function noteReason(repo: Repo, id: string, text: string) {
  withLock(area(repo, 'system.lock'), () => {
    const all = proposals(repo)
    const item = all.find(p => p.id === id)
    if (!item || item.status !== 'rejected') return
    item.reason = text.replace(/\s+/g, ' ').trim().slice(0, 200)
    write(area(repo, 'proposals.json'), all)
  })
}
/** D132 (ah-rule-guideline): Save as a rule saves at once, the tap is the yes. The rule is a guideline, added as an applied change
 *  (Changes shows it, Revert undoes it), and the conversation says so with the saved card and its Undo. */
/** A rule saved or undone touches only Guidelines, so a token draft made before it stays current: its base moves with it
 *  (test round 8, Ravi: Save as a rule turned his pending draft "Out of date") */
function keepDraftsCurrent(repo: Repo, from: string) {
  const to = readSystem(repo).revision
  if (to === from) return
  withLock(area(repo, 'system.lock'), () => {
    const list = proposals(repo)
    if (!list.some(item => item.status === 'pending' && item.base === from)) return
    write(area(repo, 'proposals.json'), list.map(item => item.status === 'pending' && item.base === from && !item.changes.some(change => change.kind === 'guideline') ? { ...item, base: to } : item))
  })
}
export function saveRule(repo: Repo, threadId: string, index: number, author: string) {
  const thread = threads(repo).find(t => t.id === threadId)
  const rule = thread?.messages[index]?.rule
  if (!thread || !rule || rule.state) throw new Error('This rule was already answered.')
  const started = Date.now()
  const taken = readSystem(repo).system.guidelines ?? {}
  const base = rule.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'rule'
  let id = base
  for (let n = 2; id in taken; n++) id = base + '-' + n
  const from = readSystem(repo).revision
  const draft = draftProposal(repo, { title: rule.name, rationale: rule.body, changes: [{ kind: 'guideline', id, value: { name: rule.name, body: rule.body } }] }, author)
  decideProposal(repo, draft.id, 'apply')
  keepDraftsCurrent(repo, from)
  const messages = thread.messages.map((m, i) => i === index ? { ...m, rule: { ...rule, state: 'saved' as const } } : m.next ? { ...m, next: undefined } : m)
  saveThread(repo, { ...thread, messages: [...messages, { role: 'user', text: 'Save as a rule' }, { role: 'assistant', text: 'Saved as a rule.', savedRule: { change: draft.id, name: rule.name }, seconds: Math.max(1, Math.round((Date.now() - started) / 1000)), at: new Date().toISOString() }] })
  return workspace(repo)
}
/** Not now (build questions, Loop 2): the offer's buttons go, nothing saved */
export function dismissRule(repo: Repo, threadId: string, index: number) {
  const thread = threads(repo).find(t => t.id === threadId)
  const rule = thread?.messages[index]?.rule
  if (!thread || !rule || rule.state) throw new Error('This rule was already answered.')
  saveThread(repo, { ...thread, messages: thread.messages.map((m, i) => i === index ? { ...m, rule: { ...rule, state: 'dismissed' as const } } : m) })
  return workspace(repo)
}
/** Undo on the saved card: the opposite change, applied at once as the rule was saved (ah-rules-outside: "Undo or Revert takes
 *  the rule out of Guidelines") */
export function undoRule(repo: Repo, threadId: string, index: number) {
  const thread = threads(repo).find(t => t.id === threadId)
  const saved = thread?.messages[index]?.savedRule
  if (!thread || !saved) throw new Error('This rule is gone.')
  const from = readSystem(repo).revision
  const revert = draftRevert(repo, saved.change, 'Declar')
  decideProposal(repo, revert.id, 'apply')
  keepDraftsCurrent(repo, from)
  const after = threads(repo).find(t => t.id === threadId) ?? thread
  saveThread(repo, { ...after, messages: [...after.messages, { role: 'assistant', text: 'Undone. The rule is out of Guidelines.', at: new Date().toISOString() }] })
  return workspace(repo)
}
// Revert drafts the opposite of an applied change, so it is reviewed like any other (D031).
export function draftRevert(repo: Repo, id: string, author: string, /** Applied at once by Undo: nothing to review, so the conversation gets no card */ quiet = false) {
  const item = workspace(repo).proposals.find(p => p.id === id)
  if (!item || item.status !== 'applied') throw new Error('Only an applied change can be reverted.')
  // A change recorded before updateProposal kept its record in step can be one short: say so instead of a schema error
  if (item.before.length !== item.changes.length) throw new Error('Declar has no record of what part of this change replaced, so it can’t draft the opposite change. Undo it by hand, or ask Declar to.')
  const open = proposals(repo).find(p => p.revertOf === id && p.status === 'pending')
  if (open) return open
  // Undone already: nothing left to revert (sc-change-reverted; journey sims round 5, Maya reverted one change twice)
  if (proposals(repo).some(p => p.revertOf === id && p.status === 'applied')) throw new Error('This change was already reverted.')
  let draft: Proposal
  try { const draftBack = revertDraft(item), back = { ...draftBack, changes: whereNow(repo, draftBack.changes as Change[]) }; const edits = codeEdits(repo, back.changes); stillUsed(repo, edits); namesStillUsed(repo, edits); draft = draftProposal(repo, back, author) } catch (error) {
    if (error instanceof NameInUse) throw error
    // A later change that touched the same place comes first; saying which one is the way out (test round 9, Kai: Revert did nothing)
    const touched = new Set(item.changes.map(change => change.kind + ':' + change.id)), at = (p: Proposal) => p.decided ?? p.created
    const later = proposals(repo).filter(p => p.status === 'applied' && p.id !== id && at(p) > at(item) && !proposals(repo).some(r => r.revertOf === p.id && r.status === 'applied') && !p.revertOf && p.changes.some(change => touched.has(change.kind + ':' + change.id)))
      .sort((a, b) => at(b).localeCompare(at(a)))[0]
    throw later ? new Error('“' + later.title + '” came after this and changed the same place. Revert that one first, then this.') : error
  }
  const revert = updateProposalAny(repo, draft.id, next => ({ ...next, revertOf: id }))
  if (quiet) return revert
  // The conversation that drafted the change gets the record: what was asked, and the opposite change as a card
  const thread = threads(repo).find(t => t.messages.some(m => m.proposals?.includes(id)))
  if (thread) {
    const rows = describe(readSystem(repo).system, revert).filter(row => row.kind !== 'code')
    const names = rows.map(row => row.name)
    const text = 'Drafted the opposite change' + (names.length ? ' for ' + (names.length > 3 ? names.slice(0, 3).join(', ') + ' and ' + (names.length - 3) + ' more' : names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]) : '') + '. It waits for your review like any other.'
    saveThread(repo, { ...thread, messages: [...thread.messages.map(m => m.next ? { ...m, next: undefined } : m), { role: 'user', text: 'Revert “' + item.title + '”.' }, { role: 'assistant', text, proposals: [revert.id] }] })
  }
  return revert
}
// Publish records the pull request a change went out in; a later look at GitHub marks it merged or closed.
export function markPublished(repo: Repo, ids: string[], published: NonNullable<Proposal['published']>) {
  withLock(area(repo, 'system.lock'), () => {
    const all = proposals(repo)
    for (const item of all) if (ids.includes(item.id)) item.published = published
    write(area(repo, 'proposals.json'), all)
  })
}
/** A line for the pull request's description on an applied change (sc-publish-update); the change itself stays as applied */
export function notePullRequest(repo: Repo, line: string) {
  return withLock(area(repo, 'system.lock'), () => {
    const all = proposals(repo)
    const latest = all.filter(item => item.status === 'applied').sort((a, b) => (b.decided ?? b.created).localeCompare(a.decided ?? a.created))[0]
    if (!latest) throw new Error('There is no applied change for the pull request yet. Apply a change first.')
    latest.prNotes = [...(latest.prNotes ?? []).filter(note => note !== line), line]
    write(area(repo, 'proposals.json'), all)
    return latest
  })
}
export function setPublishedState(repo: Repo, number: number, state: NonNullable<Proposal['published']>['state'], draft?: boolean) {
  withLock(area(repo, 'system.lock'), () => {
    const all = proposals(repo)
    for (const item of all) if (item.published?.number === number) item.published = { ...item.published, state, ...(draft === undefined ? {} : { draft }) }
    write(area(repo, 'proposals.json'), all)
  })
}
function updateProposalAny(repo: Repo, id: string, revise: (item: Proposal) => Proposal) {
  return withLock(area(repo, 'system.lock'), () => {
    const all = proposals(repo)
    const index = all.findIndex(item => item.id === id)
    all[index] = revise(all[index])
    write(area(repo, 'proposals.json'), all)
    return all[index]
  })
}

// Every project Declar knows, with what its card shows: the system's name, four of its colors and its font.
// A git worktree of a repo is the same project, not a second one: projects sharing one Git common dir show once, the checkout
// Declar was started in if it is one of them, else the main checkout (whose own .git is the common dir). Settings keep both.
const commons = new Map<string, string>()
export function commonDir(path: string) {
  if (!commons.has(path)) { try { commons.set(path, realpathSync(gitSync(path, 'rev-parse', '--path-format=absolute', '--git-common-dir'))) } catch { commons.set(path, path) } }
  return commons.get(path)!
}
export function distinctRepos<T extends { id: string; path: string }>(list: T[], prefer?: string): T[] {
  const groups = new Map<string, T[]>()
  for (const repo of list) { const key = commonDir(repo.path); groups.set(key, [...(groups.get(key) ?? []), repo]) }
  const keep = new Set([...groups].map(([key, same]) => (same.find(repo => repo.id === prefer) ?? same.find(repo => join(repo.path, '.git') === key) ?? same[0]).id))
  return list.filter(repo => keep.has(repo.id))
}
export function projects(prefer?: string): Project[] {
  return distinctRepos(settings().recent, prefer).map(card)
}
function card(repo: Repo & { opened?: string }): Project {
  try {
    const current = getRepo(repo.path)
    const { system, initialized } = readSystem(current)
    const shown = cardColors(system)
    const family = Object.entries(system.tokens).find(([, token]) => token.type === 'fontFamily')
    const font = family ? [family[1].value].flat()[0] as string : undefined
    const waiting = proposals(current).filter(item => item.status === 'pending')
    // A color no longer offered (Gray, round 2) reads as Default
    const mark = settings().marks?.[repo.id]
    const known = mark && mark in projectMarks ? mark : undefined
    return { ...current, opened: repo.opened, title: initialized ? system.name : current.name, initialized, colors: shown, ...(known ? { mark: known } : {}), font, pending: waiting.length, ...(waiting[0] ? { latest: { id: waiting[0].id, title: waiting[0].title } } : {}), remote: remoteOf(current) }
  } catch { return { ...repo, title: repo.name, initialized: false, colors: [], pending: 0 } }
}

// The project's color (sc-project-color): one of the named hues, or none for the system's own; saved on this computer only
export function setProjectMark(id: string, input: unknown) {
  const { mark } = z.object({ mark: z.enum(Object.keys(projectMarks) as [MarkName, ...MarkName[]]).nullable() }).parse(input)
  withLock(join(dataPath, 'settings.lock'), () => {
    const value = settings(), marks = { ...value.marks }
    if (mark) marks[id] = mark; else delete marks[id]
    write(settingsPath, { ...value, marks })
  })
  return { mark }
}

// Project settings: the system's name, description and contrast level, written to the repo's system file.
export function saveSettings(repo: Repo, input: unknown) {
  // A rename in place (sc-projects-rename) sends the name alone: the description and contrast stay as they are
  const next = z.object({ name: z.string().trim().min(1).max(120), description: z.string().trim().max(4000).optional(), contrast: z.enum(['AA', 'AAA']).optional() }).parse(input)
  withLock(area(repo, 'system.lock'), () => {
    assertCanonicalPath(repo)
    const source = readSource(repo)
    if (!source.initialized) throw new Error('Create a design system first.')
    const contrast = next.contrast ?? source.system.contrast ?? 'AA'
    const updated = validateSystem({ ...source.system, name: next.name, description: next.description ?? source.system.description, contrast: contrast === 'AA' ? undefined : contrast })
    assertNoOutsideEdit(repo)
    const text = formatLike(updated, source.raw)
    writeText(join(repo.path, systemFile), text)
    noteApproved(repo, text)
  })
  return workspace(repo)
}

// Declar's message about an import is written out again from its facts, so a saved one reads in today's words
export const threads = (repo: Repo) => read<Thread[]>(area(repo, 'threads.json'), []).map(thread => thread.messages.some(m => m.facts) ? { ...thread, messages: thread.messages.map(m => m.facts ? { ...m, text: summaryText(m.facts) } : m) } : thread)
export function saveThread(repo: Repo, thread: Thread) {
  withLock(area(repo, 'threads.lock'), () => {
    write(area(repo, 'threads.json'), [thread, ...threads(repo).filter(item => item.id !== thread.id)].slice(0, 100))
  })
}

/** Projects from builds before one Check conversation (658cdd3) kept a "Check the system" conversation for every Check.
 *  Each one that holds only one ask and its answer folds into the project's Check conversation, oldest first (coordinator
 *  16 Dec 13:01). keep: the conversation the last Check used, if any */
export function foldCheckThreads(repo: Repo, keep?: string) {
  const all = threads(repo).filter(t => t.title === 'Check the system')
  const lone = (t: Thread) => t.messages.length === 2 && t.messages[0].role === 'user' && t.messages[0].text === 'Check the system.' && t.messages[1].role === 'assistant' && !t.messages[1].proposals?.length
  const main = all.find(t => t.id === keep) ?? all.find(t => !lone(t)) ?? all[0]
  const loose = all.filter(t => t !== main && lone(t))
  if (!main || !loose.length) return
  const byTime = (a: Thread, b: Thread) => a.created.localeCompare(b.created)
  const before = loose.filter(t => t.created <= main.created).sort(byTime), after = loose.filter(t => t.created > main.created).sort(byTime)
  const folded: Thread = { ...main, created: before[0]?.created ?? main.created, messages: [...before.flatMap(t => t.messages), ...main.messages, ...after.flatMap(t => t.messages)] }
  const gone = new Set(loose.map(t => t.id))
  withLock(area(repo, 'threads.lock'), () => {
    write(area(repo, 'threads.json'), threads(repo).filter(t => !gone.has(t.id)).map(t => t.id === main.id ? folded : t))
  })
}

// Declar's last pull request: its branch, number and link, the conversation it was opened from, and whether it has merged
type Publication = { branch: string; repo: string; base: string; revision: string; number?: number; url?: string; thread?: string; merged?: boolean; /** Update from main matched the base after the merge (sc-publish-up-to-date) */ synced?: boolean }
export const publicationState = (repo: Repo) => read<Publication | null>(area(repo, 'publication.json'), null)
export const savePublication = (repo: Repo, state: ReturnType<typeof publicationState>) => write(area(repo, 'publication.json'), state)
