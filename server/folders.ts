// Finding repos on this computer, for New project and First run ("Repos on this Mac", "Choose another folder").
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { getRepo, proposalsOf, readSystem } from './store.ts'
import { versionOf, type Repo } from '../shared/workspace.ts'

// The folders developers keep repos in. Only their direct children are looked at, and only folders with a .git.
const roots = ['Projects', 'Desktop', 'Developer', 'code', 'Code', 'src', 'dev', 'repos', 'GitHub', join('Documents', 'GitHub')]

// A system file Declar can't read still counts as a system: New project must not offer to start it over
const held = (repo: Repo) => { try { return readSystem(repo).initialized ? { held: versionOf(proposalsOf(repo)) } : {} } catch { return { held: 1 } } }
/** A folder a way's dialog shows before the way completes: the repo and any system it holds. Read only, so choosing a folder
 *  and then Cancel leaves Projects as it was (build question 4, 13 Dec); the project is added when its way completes. */
export function folderInfo(path: string): Repo & { held?: number } {
  const repo = getRepo(path)
  return { ...repo, ...held(repo) }
}
/** The repos New project offers; held is the version of a system the repo already has (D065, sc-new-project-existing) */
export function localRepos(): (Repo & { modified: number; held?: number })[] {
  const found = new Map<string, Repo & { modified: number; held?: number }>()
  for (const root of roots.map(name => join(homedir(), name))) {
    let names: string[]
    try { names = readdirSync(root) } catch { continue }
    for (const name of names) {
      const path = join(root, name)
      if (name.startsWith('.') || !existsSync(join(path, '.git'))) continue
      try { const repo = getRepo(path); found.set(repo.id, { ...repo, modified: statSync(join(path, '.git')).mtimeMs, ...held(repo) }) } catch { /* not a readable repo */ }
    }
  }
  return [...found.values()].sort((a, b) => b.modified - a.modified).slice(0, 20)
}

// The system's own folder picker. macOS has one through AppleScript; elsewhere zenity, when it's installed.
const prompts = { repo: 'Choose a Git repository', system: 'Choose an empty folder for the system', app: 'Choose your app’s folder' }
export function chooseFolder(kind: keyof typeof prompts = 'repo'): Promise<string | undefined> {
  const prompt = prompts[kind]
  const [file, args] = process.platform === 'darwin'
    ? ['osascript', ['-e', 'POSIX path of (choose folder with prompt "' + prompt + '")']]
    : ['zenity', ['--file-selection', '--directory', '--title=' + prompt]]
  return new Promise(done => execFile(file, args, { timeout: 300_000 }, (error, stdout) => done(error ? undefined : stdout.trim().replace(/\/$/, '') || undefined)))
}
