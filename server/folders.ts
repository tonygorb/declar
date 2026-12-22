// Finding repos on this computer, for New project and First run ("Repos on this Mac", "Choose another folder").
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { which } from './platform.ts'
import { getRepo, proposalsOf, readSystem } from './store.ts'
import { versionOf, type Repo } from '../shared/workspace.ts'

// The folders developers keep repos in, and Documents/GitHub. Only their direct children are looked at, and only folders with a .git.
const roots = ['Projects', 'Desktop', 'Developer', 'code', 'src', 'dev', 'repos', 'GitHub']

/** Those folders as this computer spells them: on Linux ~/projects isn't ~/Projects */
function rootFolders(home = homedir()) {
  const wanted = new Set(roots.map(name => name.toLowerCase()))
  try { return [...readdirSync(home).filter(name => wanted.has(name.toLowerCase())).map(name => join(home, name)), join(home, 'Documents', 'GitHub')] } catch { return [] }
}
/** Where a new system or a clone goes: the Projects folder that is there, else ~/Projects */
export function projectsFolder(home = homedir()) {
  try { return join(home, readdirSync(home).find(name => name.toLowerCase() === 'projects') ?? 'Projects') } catch { return join(home, 'Projects') }
}

// A system file Declar can't read still counts as a system: New project must not offer to start it over
const held = (repo: Repo) => { try { return readSystem(repo).initialized ? { held: versionOf(proposalsOf(repo)) } : {} } catch { return { held: 1 } } }
/** A folder a way's dialog shows before the way completes: the repo and any system it holds. Read only, so choosing a folder
 *  and then Cancel leaves Projects as it was (build question 4, 13 Dec); the project is added when its way completes. */
export function folderInfo(path: string): Repo & { held?: number } {
  const repo = getRepo(path)
  return { ...repo, ...held(repo) }
}
// The app's stack, as the first run's rows name it (sc-first-run-repo: "~/Projects/declar · React and Vite"), from the
// package.json dependencies; nothing when there is no package.json or none of these
const frameworks: [string, string][] = [['next', 'Next.js'], ['nuxt', 'Nuxt'], ['@remix-run/react', 'Remix'], ['astro', 'Astro'], ['@sveltejs/kit', 'SvelteKit'], ['@angular/core', 'Angular'], ['vue', 'Vue'], ['svelte', 'Svelte'], ['solid-js', 'Solid'], ['react', 'React']]
export function stackOf(path: string) {
  let deps: Record<string, string>
  try { const pkg = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8')); deps = { ...pkg.dependencies, ...pkg.devDependencies } } catch { return undefined }
  const framework = frameworks.find(([name]) => name in deps)?.[1]
  const tool = 'vite' in deps && !['Nuxt', 'Remix', 'Astro', 'SvelteKit'].includes(framework ?? '') ? 'Vite' : undefined
  return [framework, tool].filter(Boolean).join(' and ') || undefined
}
/** The repos New project offers; held is the version of a system the repo already has (D065, sc-new-project-existing) */
type Local = Repo & { modified: number; held?: number; stack?: string }
/** The repos on this Mac, newest first: the folder menus show the first 20. */
export function localRepos(): Local[] { return repoIndex().slice(0, 20).map(({ origin: _, ...repo }) => repo) }
/** Every repo in the usual folders, with its origin's URL, newest first. Read from each folder's own .git files, with no git
 *  process, so a Mac with many repos never holds the server up (13 Dec: Clone from GitHub froze while git ran once per repo).
 *  A folder whose .git is a file (a worktree, a submodule) is read with git. */
export function repoIndex(): (Local & { origin?: string })[] {
  const found = new Map<string, Local & { origin?: string }>()
  for (const root of rootFolders()) {
    let names: string[]
    try { names = readdirSync(root) } catch { continue }
    for (const name of names) {
      const path = join(root, name)
      if (name.startsWith('.') || !existsSync(join(path, '.git'))) continue
      try { const repo = quickRepo(path); found.set(repo.id, { ...repo, modified: statSync(join(path, '.git')).mtimeMs, ...held(repo), stack: stackOf(repo.path) }) } catch { /* not a readable repo */ }
    }
  }
  return [...found.values()].sort((a, b) => b.modified - a.modified)
}
const digest = (data: string) => createHash('sha256').update(data).digest('hex')
function quickRepo(path: string): Repo & { origin?: string } {
  const dotgit = join(path, '.git')
  if (!statSync(dotgit).isDirectory()) return getRepo(path)
  const root = realpathSync(path), head = readFileSync(join(dotgit, 'HEAD'), 'utf8').trim()
  const branch = head.startsWith('ref: refs/heads/') ? head.slice('ref: refs/heads/'.length) : 'detached @ ' + head.slice(0, 7)
  let origin: string | undefined
  try { origin = readFileSync(join(dotgit, 'config'), 'utf8').match(/\[remote "origin"\]([^[]*)/)?.[1].match(/^\s*url\s*=\s*(.+?)\s*$/m)?.[1] } catch { /* no config */ }
  return { id: digest(root).slice(0, 24), name: basename(root), path: root, branch, ...(origin ? { origin } : {}) }
}

// The system's own folder picker: Finder's through AppleScript, Windows' through PowerShell, and on Linux zenity (GNOME) or
// kdialog (KDE), whichever is there.
const prompts = { repo: 'Choose a Git repository', system: 'Choose an empty folder for the system', app: 'Choose your app’s folder' }
export function folderPicker(prompt: string, platform: string = process.platform, find: (tool: string) => string | undefined = which): [string, string[]] | undefined {
  if (platform === 'darwin') return ['osascript', ['-e', 'POSIX path of (choose folder with prompt "' + prompt + '")']]
  // The prompt is Declar's own text; PowerShell reads ’ as a quote, so it is written as ’’. The answer is printed as UTF-8.
  if (platform === 'win32') return ['powershell.exe', ['-NoProfile', '-STA', '-Command', "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = '" + prompt.replace(/’/g, '’’') + "'; $top = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }; if ($d.ShowDialog($top) -eq 'OK') { $d.SelectedPath }"]]
  if (find('zenity')) return ['zenity', ['--file-selection', '--directory', '--title=' + prompt]]
  if (find('kdialog')) return ['kdialog', ['--title', prompt, '--getexistingdirectory', homedir()]]
  return undefined
}
export const noPicker = 'Declar can’t open a folder window here. Stop it, go to your app’s folder in a terminal, and run npx declarapp there.'
export function chooseFolder(kind: keyof typeof prompts = 'repo'): Promise<string | undefined> {
  const picker = folderPicker(prompts[kind])
  if (!picker) return Promise.reject(new Error(noPicker))
  return new Promise(done => execFile(...picker, { timeout: 300_000, windowsHide: true }, (error, stdout) => done(error ? undefined : stdout.trim().replace(/(?<=.)\/$/, '') || undefined)))
}
