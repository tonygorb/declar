import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { promisify } from 'node:util'
import { createInterface } from 'node:readline'
import { ghBin } from './gh.ts'

const exec = promisify(execFile)
export async function command(file: string, args: string[], cwd?: string, timeout = 10000) {
  // gh is the one Install gh put in Declar's folder when there is one (D115)
  return (await exec(file === 'gh' ? ghBin() : file, args, { cwd, timeout, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' })).stdout.trim()
}

export function closeProcess(child: ChildProcessWithoutNullStreams) {
  child.stdin.end()
  if (child.exitCode !== null || child.signalCode !== null) return
  child.kill('SIGTERM')
  const force = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL') }, 1200)
  force.unref()
  child.once('close', () => clearTimeout(force))
}

export function jsonProcess(file: string, args: string[], cwd: string, onMessage: (message: any) => void, onExit: (message?: string, code?: number | null) => void, env?: Record<string, string>) {
  const child = spawn(file, args, { cwd, stdio: 'pipe', ...(env ? { env: { ...process.env, ...env } } : {}) })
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
