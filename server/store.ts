import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { z } from 'zod'
import { applyChanges, emptySystem, makeProposal, validateSystem, type Proposal, type System } from '../shared/system.ts'
import { starterSystem } from '../shared/starter.ts'
import { defaultProfile, type Profile, type Repo, type Thread, type Workspace } from '../shared/workspace.ts'
import { formatLike } from './format.ts'

export const dataPath = resolve(process.env.DECLAR_DATA_DIR || join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'declar'))
export const systemFile = '.declar/system.json'
const digest = (data: string) => createHash('sha256').update(data).digest('hex')
const serialize = (data: unknown) => JSON.stringify(data, null, 2) + '\n'
export const gitSync = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000 }).trim()

export function getRepo(path: string): Repo {
  let root: string
  try { root = realpathSync(gitSync(resolve(path), 'rev-parse', '--show-toplevel')) }
  catch { throw new Error('Choose an existing Git repository folder.') }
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
    renameSync(temp, path)
  } finally { rmSync(temp, { force: true }) }
}

function withLock<T>(path: string, action: () => T): T {
  mkdirSync(dirname(path), { recursive: true })
  try { writeFileSync(path, String(process.pid), { mode: 0o600, flag: 'wx' }) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    let pid: number
    try { pid = Number(readFileSync(path, 'utf8')) } catch { throw new Error('The workspace is busy. Try again.') }
    if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('The workspace is busy. Try again.')
    try { process.kill(pid, 0) } catch (signalError) {
      if ((signalError as NodeJS.ErrnoException).code !== 'ESRCH') throw signalError
      // A crashed writer left the lock behind. Only remove the lock we inspected.
      if (Number(readFileSync(path, 'utf8')) === pid) rmSync(path)
      return withLock(path, action)
    }
    throw new Error('The workspace is busy. Try again.')
  }
  try { return action() } finally { rmSync(path, { force: true }) }
}

const settingsPath = join(dataPath, 'settings.json')
type Settings = { profile: Profile; recent: Repo[] }
const settings = () => read<Settings>(settingsPath, { profile: defaultProfile, recent: [] })

export function rememberRepo(repo: Repo) {
  withLock(join(dataPath, 'settings.lock'), () => {
    const value = settings()
    write(settingsPath, { ...value, recent: [repo, ...value.recent.filter(item => item.id !== repo.id)].slice(0, 12) })
  })
}

export const getSettings = settings
export function setProfile(input: unknown) {
  const profile = z.object({ name: z.string().trim().min(1).max(70), initials: z.string().trim().min(1).max(4), theme: z.enum(['system', 'light', 'dark']), provider: z.enum(['claude', 'codex']) }).parse(input)
  withLock(join(dataPath, 'settings.lock'), () => write(settingsPath, { ...settings(), profile }))
  return profile
}

function area(repo: Repo, file: string) { return join(dataPath, 'workspaces', repo.id, file) }
export function resolveRepo(id: string) {
  const repo = settings().recent.find(entry => entry.id === id)
  if (!repo) throw new Error('Open the workspace first.')
  const current = getRepo(repo.path)
  if (current.id !== id) throw new Error('The workspace moved. Open its new folder.')
  return current
}

function readSource(repo: Repo) {
  const path = join(repo.path, systemFile)
  try {
    const raw = readFileSync(path, 'utf8')
    return { system: validateSystem(JSON.parse(raw)), revision: digest(raw), initialized: true, raw }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { system: emptySystem(repo.name), revision: 'empty', initialized: false, raw: undefined }
    throw error
  }
}
export function readSystem(repo: Repo) {
  const { raw: _, ...source } = readSource(repo)
  return source
}

// The shipped starter file, so a new starter system is written exactly as Declar ships it.
function starterText() {
  try { return readFileSync(new URL('../.declar/system.json', import.meta.url), 'utf8') } catch { return undefined }
}

const proposals = (repo: Repo) => read<Proposal[]>(area(repo, 'proposals.json'), [])
export function workspace(repo: Repo): Workspace {
  const source = readSystem(repo)
  const history = proposals(repo).map(item => item.status === 'pending' && item.appliedRevision === source.revision ? { ...item, status: 'applied' as const } : item)
  return { repo, ...source, proposals: history }
}

function assertCanonicalPath(repo: Repo) {
  const dir = join(repo.path, '.declar')
  if (existsSync(dir) && realpathSync(dir) !== dir) throw new Error('The .declar folder must be inside this repository.')
}

export function initSystem(repo: Repo, input: unknown) {
  withLock(area(repo, 'system.lock'), () => {
    assertCanonicalPath(repo)
    if (readSystem(repo).initialized) throw new Error('This repo already has a design system.')
    const initial = z.object({ mode: z.enum(['blank', 'starter']), name: z.string().trim().max(120).optional() }).parse(input)
    const system = validateSystem({ ...(initial.mode === 'starter' ? starterSystem : emptySystem(repo.name)), ...(initial.name ? { name: initial.name } : {}) })
    writeText(join(repo.path, systemFile), formatLike(system, initial.mode === 'starter' ? starterText() : undefined))
  })
  return workspace(repo)
}

export function draftProposal(repo: Repo, input: unknown, author: string, base?: string) {
  return withLock(area(repo, 'system.lock'), () => {
    const source = readSystem(repo)
    if (!source.initialized) throw new Error('Create a design system first.')
    if (base && source.revision !== base) throw new Error('The system changed. Start a fresh proposal from the current revision.')
    const item = makeProposal(input, source.system, source.revision, author)
    write(area(repo, 'proposals.json'), [item, ...proposals(repo)])
    return item
  })
}

export function decideProposal(repo: Repo, id: string, decision: 'apply' | 'reject') {
  withLock(area(repo, 'system.lock'), () => {
    const source = workspace(repo)
    const item = source.proposals.find(p => p.id === id)
    if (!item || item.status !== 'pending') throw new Error('This proposal has already been reviewed or removed.')
    if (decision === 'reject') item.status = 'rejected'
    else {
      if (source.revision !== item.base) throw new Error('The system changed since this proposal. Draft a new proposal from the current revision.')
      assertCanonicalPath(repo)
      const updated: System = applyChanges(source.system, item.changes)
      // Keep the file's own layout so the diff, and the published PR, show only the approved changes.
      const text = formatLike(updated, readSource(repo).raw)
      item.appliedRevision = digest(text)
      // Record the intended revision before writing the system so an interrupted approval can be recognized.
      write(area(repo, 'proposals.json'), source.proposals)
      if (readSystem(repo).revision !== item.base) throw new Error('The system changed during approval.')
      writeText(join(repo.path, systemFile), text)
      item.status = 'applied'
    }
    write(area(repo, 'proposals.json'), source.proposals)
  })
  return workspace(repo)
}

export const threads = (repo: Repo) => read<Thread[]>(area(repo, 'threads.json'), [])
export function saveThread(repo: Repo, thread: Thread) {
  withLock(area(repo, 'threads.lock'), () => {
    write(area(repo, 'threads.json'), [thread, ...threads(repo).filter(item => item.id !== thread.id)].slice(0, 100))
  })
}

export const publicationState = (repo: Repo) => read<{ branch: string; repo: string; base: string; revision: string } | null>(area(repo, 'publication.json'), null)
export const savePublication = (repo: Repo, state: ReturnType<typeof publicationState>) => write(area(repo, 'publication.json'), state)
