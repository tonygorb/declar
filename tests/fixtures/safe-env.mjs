// Every test and e2e starts here (npm test imports it; each scripts/e2e-*.mjs imports it first). It keeps a run from ever
// reaching a real gh or agent, a real HOME, a Terminal or a browser:
// - PATH keeps only folders that hold none of gh, claude, codex, opencode, grok or ollama, plus a folder with node in it.
//   The stand-ins (tests/fixtures/bin) are what a test adds in front.
// - HOME is a scratch folder (a test may point it at its own scratch folder).
// - DECLAR_OPEN_LOG is set, so Declar writes the pages it would open to a file and never opens Terminal or a browser.
// - The temporary folder is one inside that scratch folder, so everything a run makes there goes with it. The process that
//   made the scratch folder removes it when it passes. It stays after a failure or with DECLAR_KEEP_TEMP=1, and its path is printed.
import { accessSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const realTools = ['gh', 'claude', 'codex', 'opencode', 'grok', 'ollama']
export const standInBin = join(dirname(fileURLToPath(import.meta.url)), 'bin')
const windows = process.platform === 'win32', endings = windows ? ['.exe', '.cmd', '.bat', '.com'] : ['']
/** The tool a folder of PATH would run, if any */
const inFolder = (dir, tool) => endings.map(ending => join(dir, tool + ending)).find(file => { try { accessSync(file, constants.X_OK); return statSync(file).isFile() } catch { return false } })

/** The scratch folder, in the process that made it. One that inherited it leaves it alone */
let made
if (!process.env.DECLAR_SAFE_ENV) {
  const scratch = made = mkdtempSync(join(tmpdir(), 'declar-safe-'))
  // A short name: a socket's path can hold about 100 characters
  const temp = join(scratch, 't'); mkdirSync(temp)
  const nodeBin = join(scratch, 'node-bin')
  mkdirSync(nodeBin)
  // Windows makes links only for admins
  if (windows) copyFileSync(process.execPath, join(nodeBin, 'node.exe')); else symlinkSync(process.execPath, join(nodeBin, 'node'))
  const kept = (process.env.PATH || '').split(delimiter).filter(dir => dir && dir !== standInBin && !realTools.some(tool => existsSync(join(dir, tool)) || inFolder(dir, tool)))
  // A Linux may keep a real gh in /usr/bin, beside git and sh (GitHub's own machines do): then links to all but the real tools stand in
  const system = (process.env.PATH || '').split(delimiter).some(dir => ['/usr/bin', '/bin'].includes(dir) && !kept.includes(dir)) && join(scratch, 'system-bin')
  if (system) {
    mkdirSync(system)
    for (const name of readdirSync('/usr/bin')) if (!realTools.includes(name)) symlinkSync(join('/usr/bin', name), join(system, name))
  }
  process.env.PATH = [nodeBin, ...kept, ...system ? [system] : []].join(delimiter)
  process.env.HOME = join(scratch, 'home'); mkdirSync(process.env.HOME)
  // Windows finds a person's AppData through USERPROFILE, and Chrome closes at once where there is none
  if (windows) { process.env.USERPROFILE = process.env.HOME; for (const name of ['Local', 'Roaming']) mkdirSync(join(process.env.HOME, 'AppData', name), { recursive: true }) }
  process.env.DECLAR_OPEN_LOG = join(scratch, 'opened.txt')
  process.env.DECLAR_SAFE_ENV = scratch
  process.env.TMPDIR = temp
  if (windows) process.env.TEMP = process.env.TMP = temp
  assertStandIns(process.env.PATH, [])
}

/** Fails the run if any real tool resolves on this PATH outside the stand-in folders */
export function assertStandIns(path, allowed = [standInBin]) {
  for (const tool of realTools) {
    const found = path.split(delimiter).filter(Boolean).map(dir => inFolder(dir, tool)).find(Boolean)
    if (found && !allowed.includes(dirname(found))) throw new Error('Unsafe test PATH: ' + tool + ' resolves to ' + found + ', outside the stand-ins')
  }
  return path
}

// A run that ends, fails or is stopped takes the processes it started with it (stress run, 17 Dec: killed and failed runs
// left 28 Declar servers behind, and later runs reached them). Each spawn is tracked; on exit, a thrown error or SIGINT,
// SIGTERM or SIGHUP, the ones still running are killed. A SIGKILL can't be caught: scripts/e2e-run.mjs runs each script in
// its own process group and kills the group when the script ends.
if (!globalThis.__declarChildren) {
  const children = globalThis.__declarChildren = new Set()
  const childProcess = createRequire(import.meta.url)('node:child_process')
  const spawnReal = childProcess.spawn
  childProcess.spawn = function (...args) {
    const child = spawnReal.apply(this, args)
    children.add(child)
    child.once('exit', () => children.delete(child))
    return child
  }
  syncBuiltinESMExports()
  const stop = () => { for (const child of children) if (child.exitCode === null && child.signalCode === null) { try { child.kill('SIGKILL') } catch { /* already gone */ } } }
  process.on('exit', stop)
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.once(signal, () => { stop(); process.exit(code) })
}

// After the handler above, so nothing it started still writes there. Only the folder this process made
if (made) process.on('exit', code => {
  if (code || process.env.DECLAR_KEEP_TEMP) return console.log('Left for a look: ' + made)
  try { rmSync(made, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch (error) { console.log('Couldn\u2019t remove ' + made + ': ' + error.message) }
})
