// Start blank (D056): a design system before its app. Declar keeps it in a folder of its own (~/Projects/my-system by default),
// under Git that Declar runs itself; the folder holds only the system file, so it forces no stack on the app that uses it later.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { noStartLine, noToolsLine } from '../shared/workspace.ts'
import { versionsReady } from './machine.ts'
import { markStandalone } from './home.ts'
import { getRepo, getSettings, initSystem, rememberRepo, saveThread, workspace } from './store.ts'

const projectsDir = () => join(homedir(), 'Projects')
const empty = (path: string) => !existsSync(path) || readdirSync(path).filter(name => name !== '.DS_Store').length === 0

/** Where a new blank system goes when the person doesn't choose: ~/Projects/my-system, or the first free my-system-N. */
export function blankPlace() {
  for (let n = 1; n < 100; n++) {
    const path = join(projectsDir(), n === 1 ? 'my-system' : 'my-system-' + n)
    if (empty(path)) return { path, name: basename(path) }
  }
  throw new Error('Choose a folder for the new system.')
}

/** Makes the folder (or uses an empty one the person chose) and starts Git in it. Start from references drafts into it. */
export function createFolder(input: { path?: string }) {
  const path = resolve(input.path || blankPlace().path)
  if (!empty(path)) throw new Error(basename(path) + ' already has files in it. Choose an empty folder, or a new one.')
  // ~/Projects, the default's parent, is made when it isn't there yet; a folder the person chose must have a parent that is
  if (dirname(path) !== projectsDir() && !existsSync(dirname(path))) throw new Error('Declar can’t find ' + dirname(path) + '.')
  mkdirSync(path, { recursive: true })
  const git = spawnSync('git', ['init', '--quiet'], { cwd: path, encoding: 'utf8' })
  // No Git on this computer (on a Mac, Apple's command line tools aren't installed): say what is needed, never blame the folder
  if (git.error || git.status !== 0) {
    if (!versionsReady()) throw new Error(noToolsLine)
    console.error('Start blank: git init failed in ' + path + ': ' + (git.stderr || git.error?.message || 'status ' + git.status).trim())
    throw new Error(noStartLine)
  }
  const repo = getRepo(path)
  rememberRepo(repo)
  markStandalone(repo)
  return repo
}

/** Makes the folder, starts Git in it, writes an empty system and opens it. */
export function createBlank(input: { path?: string }) {
  const repo = createFolder(input)
  initSystem(repo, { mode: 'blank', name: repo.name })
  // Declar's first turn in the new system (sc-blank-overview, D056 as redone on #172-#175): one sentence, and every way to
  // start sits here only, never on the page as well
  const name = repo.name
  saveThread(repo, {
    id: randomUUID(), title: 'About ' + name, provider: getSettings().profile.provider, created: new Date().toISOString(),
    messages: [{
      role: 'assistant',
      text: `${name} is empty. Tell me the look you want and I’ll draft it as one change, or start another way.`,
      next: [{ icon: 'images', label: 'Start from references', action: 'references' }, { icon: 'plus', label: 'Add tokens', action: 'add-token:color' }, { icon: 'app-window', label: 'Connect to an app', action: 'connect-app' }]
    }]
  })
  return workspace(repo)
}
