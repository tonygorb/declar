// What differs between macOS, Windows and Linux when Declar starts another program, in one place.
import { spawn, spawnSync, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { accessSync, constants, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, sep, win32 } from 'node:path'

export const windows = process.platform === 'win32'

/** The path is inside the folder, with this system's own separator */
export const inside = (path: string, folder: string) => path.startsWith(folder + sep)

/** Where a command is on PATH. On Windows a command is a file with one of PATHEXT's endings (claude.exe, codex.cmd). */
export function which(tool: string, platform: string = process.platform, path = process.env.PATH || '') {
  const names = platform === 'win32' ? (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').map(ending => tool + ending.toLowerCase()) : [tool]
  for (const dir of path.split(delimiter)) for (const name of dir ? names : []) {
    const file = join(dir, name)
    try { if (!statSync(file).isFile()) continue; if (platform !== 'win32') accessSync(file, constants.X_OK); return file } catch { /* not here */ }
  }
  return undefined
}

/** The script (or .exe) an npm .cmd shim runs, relative to the shim: `"%dp0%\node_modules\@openai\codex\bin\codex.js" %*` */
export const shimTarget = (text: string) => [...text.matchAll(/%~?dp0%?\\([^"%\r\n]+)"/g)].map(match => match[1]).filter(path => !/(^|\\)node\.exe$/i.test(path)).at(-1)

/** How to start a command here. Node can't start a .cmd file without a shell, and a shell would read the person's own words as
 *  commands: so an npm shim's script runs directly, and any other .cmd runs only with plain arguments. */
export function launch(file: string, args: string[], platform: string = process.platform): { file: string; args: string[]; options: SpawnOptions } {
  if (platform !== 'win32') return { file, args, options: {} }
  const found = isAbsolute(file) || win32.isAbsolute(file) ? file : which(file, platform)
  if (!found || !/\.(cmd|bat)$/i.test(found)) return { file: found ?? file, args, options: { windowsHide: true } }
  const target = shimTarget(readFileSync(found, 'utf8'))
  if (target) {
    const script = join(dirname(found), ...target.split('\\'))
    return /\.exe$/i.test(script) ? { file: script, args, options: { windowsHide: true } } : { file: process.execPath, args: [script, ...args], options: { windowsHide: true } }
  }
  if (!args.every(arg => /^[\w@=:,./\\-]+$/.test(arg))) throw new Error('Declar can’t start ' + file + ' from ' + found + '.')
  return { file: ['"' + found + '"', ...args].join(' '), args: [], options: { shell: true, windowsHide: true } }
}

/** Ends a program and everything it started. Off Windows it must have been started detached, as its own group. */
export function stopTree(child: ChildProcess) {
  if (windows) { if (child.pid) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); return }
  try { if (child.pid) process.kill(-child.pid, 'SIGTERM') } catch { child.kill('SIGTERM') }
}

/** Starts a program that outlives this request; one that isn't there is no error (a Linux without xdg-open) */
export function startAside(file: string, args: string[], options: SpawnOptions = {}) {
  spawn(file, args, { stdio: 'ignore', detached: true, ...options }).on('error', () => undefined).unref()
}

/** Shows a folder, or a file in its folder, in Finder, File Explorer or the Linux file manager */
export function showInFiles(path: string, file = false) {
  if (process.platform === 'darwin') startAside('open', file ? ['-R', path] : [path])
  else if (windows) startAside('explorer.exe', file ? ['/select,"' + path + '"'] : ['"' + path + '"'], { windowsVerbatimArguments: true })
  else startAside('xdg-open', [file ? dirname(path) : path])
}

type Start = { file: string; args: string[]; options?: SpawnOptions }
const linuxTerminals: [string, string[]][] = [['x-terminal-emulator', ['-e']], ['gnome-terminal', ['--']], ['kgx', ['--']], ['konsole', ['-e']], ['xfce4-terminal', ['-x']], ['xterm', ['-e']]]
/** What opens a terminal window that runs a command, or undefined when this computer has none Declar can open (no desktop, WSL) */
export function terminalFor(command: string, platform: string = process.platform, find: (tool: string) => string | undefined = which, env: Record<string, string | undefined> = process.env): Start | undefined {
  if (platform === 'darwin') return { file: 'osascript', args: ['-e', `tell application "Terminal" to do script "${command}"`, '-e', 'tell application "Terminal" to activate'] }
  // `start` gives it a window of its own. RemoteSigned, for that window only: npm's own .ps1 shims don't run under Windows' default
  if (platform === 'win32') return { file: 'cmd.exe', args: [`/d /s /c "start "Declar" powershell -NoExit -ExecutionPolicy RemoteSigned -Command "${command}""`], options: { windowsVerbatimArguments: true, windowsHide: true } }
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return undefined
  const found = linuxTerminals.find(([tool]) => find(tool))
  return found && { file: found[0], args: [...found[1], 'bash', '-lc', command + '; exec bash'] }
}

/** Agents' installers put them in these folders, which a terminal opened before the install doesn't have on its PATH yet */
export function addAgentFolders() {
  const on = (process.env.PATH || '').split(delimiter)
  const missing = [join(homedir(), '.local', 'bin'), join(homedir(), '.opencode', 'bin')].filter(dir => !on.includes(dir))
  if (missing.length) process.env.PATH = [...on.filter(Boolean), ...missing].join(delimiter)
}
