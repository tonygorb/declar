import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { promisify } from 'node:util'
import { createInterface } from 'node:readline'
import { ghBin } from './gh.ts'
import { launch, stopTree, windows } from './platform.ts'

const exec = promisify(execFile)
// Git reaches GitHub on the person's own sign-in. When Git holds none (a fresh Linux has nowhere to keep one), gh's is asked last:
// gh sets this up only when it signs in inside a terminal, and Declar's sign-in has none.
const reaches = new Set(['fetch', 'push'])
export const gitCommand = (args: string[]) => { let i = 0; while (args[i] === '-c') i += 2; return args[i] }
export const withGh = (bin = ghBin()) => ['-c', 'credential.https://github.com.helper=!"' + bin.replace(/\\/g, '/') + '" auth git-credential']
export async function command(file: string, args: string[], cwd?: string, timeout = 10000) {
  // gh is the one Install gh put in Declar's folder when there is one (D115)
  const start = launch(file === 'gh' ? ghBin() : file, file === 'git' && reaches.has(gitCommand(args)) ? [...withGh(), ...args] : args)
  return (await exec(start.file, start.args, { ...start.options, cwd, timeout, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' } as { encoding: 'utf8' })).stdout.trim()
}

export function closeProcess(child: ChildProcessWithoutNullStreams) {
  child.stdin.end()
  if (child.exitCode !== null || child.signalCode !== null) return
  // Windows has no SIGTERM: closing its input ends it, and whatever is still running after that goes with what it started
  if (!windows) child.kill('SIGTERM')
  const force = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) windows ? stopTree(child) : child.kill('SIGKILL') }, 1200)
  force.unref()
  child.once('close', () => clearTimeout(force))
}

export function jsonProcess(file: string, args: string[], cwd: string, onMessage: (message: any) => void, onExit: (message?: string, code?: number | null) => void, env?: Record<string, string>) {
  const start = launch(file, args)
  const child = spawn(start.file, start.args, { ...start.options, cwd, stdio: 'pipe', ...(env ? { env: { ...process.env, ...env } } : {}) }) as ChildProcessWithoutNullStreams
  let errorOutput = ''
  child.stdin.on('error', () => {})
  child.stderr.on('data', data => { errorOutput = (errorOutput + data.toString()).slice(-2000) })
  const reader = createInterface({ input: child.stdout })
  reader.on('line', line => {
    let message
    try { message = JSON.parse(line) } catch { return }
    onMessage(message)
  })
  child.once('error', (error: NodeJS.ErrnoException) => onExit(error.code === 'ENOENT' ? file + ' is not installed.' : error.message))
  child.once('close', code => onExit(code === 0 ? undefined : errorOutput.trim() || file + ' exited before finishing.', code))
  return child
}
