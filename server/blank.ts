// Start blank (D056): a design system before its app. Declar keeps it in a folder of its own (~/Projects/my-system by default),
// under Git that Declar runs itself; the folder holds only the system file, so it forces no stack on the app that uses it later.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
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

/** Makes the folder (or uses an empty one the person chose), starts Git in it, writes an empty system and opens it. */
export function createBlank(input: { path?: string }) {
  const path = resolve(input.path || blankPlace().path)
  if (!empty(path)) throw new Error(basename(path) + ' already has files in it. Choose an empty folder, or a new one.')
  if (!existsSync(dirname(path))) throw new Error('Declar can’t find ' + dirname(path) + '.')
  mkdirSync(path, { recursive: true })
  const git = spawnSync('git', ['init', '--quiet'], { cwd: path, encoding: 'utf8' })
  if (git.status !== 0) throw new Error((git.stderr || 'Git couldn’t start in this folder.').trim())
  const repo = getRepo(path)
  rememberRepo(repo)
  initSystem(repo, { mode: 'blank', name: repo.name })
  // Declar's first turn in the new system (sc-blank-overview): what it is, that it is tied to no stack, and the three ways on
  const name = repo.name
  saveThread(repo, {
    id: randomUUID(), title: 'About ' + name, provider: getSettings().profile.provider, created: new Date().toISOString(),
    messages: [{
      role: 'assistant',
      text: `${name} is empty. Describe the look you want and I’ll draft it as one change, or add tokens yourself in any area.\n\nIt isn’t tied to any stack. When you start an app, connect its agent to ${name} and it builds with these tokens in whatever the app uses.`,
      next: [{ icon: 'sparkle', label: 'Describe the look', action: 'describe' }, { icon: 'images', label: 'Start from references', action: 'references' }, { icon: 'app-window', label: 'Connect an app', action: 'connect-app' }]
    }]
  })
  return workspace(repo)
}
