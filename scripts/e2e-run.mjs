// Runs end-to-end scripts one at a time, each in its own process group, and kills that whole group when the script ends:
// passed, failed, stopped or out of time. A script killed outright can't clean up after itself, so the servers and
// browsers it started would live on and answer a later run (stress run, 17 Dec). Prints one line per script and exits 1
// if any failed.
//   node scripts/e2e-run.mjs                      every scripts/e2e-*.mjs
//   node scripts/e2e-run.mjs dialogs import       scripts/e2e-dialogs.mjs, scripts/e2e-import.mjs (or paths)
//   --timeout=600                                 seconds per script; a script still running then fails
// E2E_SIZE and the rest of the environment pass through.
import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const here = new URL('.', import.meta.url).pathname
const helpers = ['e2e-size.mjs', 'e2e-port.mjs', 'e2e-run.mjs']
const args = process.argv.slice(2)
const timeout = Number(args.find(arg => arg.startsWith('--timeout='))?.slice(10) ?? 600)
const named = args.filter(arg => !arg.startsWith('--'))
const scripts = named.length
  ? named.map(name => name.endsWith('.mjs') && existsSync(name) ? resolve(name) : join(here, 'e2e-' + name.replace(/^e2e-|\.mjs$/g, '') + '.mjs'))
  : readdirSync(here).filter(file => /^e2e-.*\.mjs$/.test(file) && !helpers.includes(file)).sort().map(file => join(here, file))

/** Signals the script's whole group; a group already gone is fine */
function signalGroup(pid, signal) { try { process.kill(-pid, signal) } catch { /* nothing left */ } }
const groupAlive = pid => { try { process.kill(-pid, 0); return true } catch { return false } }

let current, stopping = false
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, async () => {
  if (!current) process.exit(1)
  const pid = current; stopping = true
  // Asked first: the browser runs in a group of its own, and only the script can close it
  signalGroup(pid, 'SIGTERM')
  for (let i = 0; i < 30 && groupAlive(pid); i++) await new Promise(done => setTimeout(done, 100))
  signalGroup(pid, 'SIGKILL'); process.exit(1)
})

let failed = 0
for (const script of scripts) {
  const started = Date.now()
  const child = spawn(process.execPath, [script], { stdio: 'inherit', detached: true })
  current = child.pid
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; signalGroup(child.pid, 'SIGTERM'); setTimeout(() => signalGroup(child.pid, 'SIGKILL'), 2000).unref() }, timeout * 1000)
  const code = await new Promise(done => child.once('exit', (exitCode, signal) => done(exitCode ?? (signal ? 128 : 1))))
  clearTimeout(timer)
  // Whatever the script started and left running goes with it
  signalGroup(child.pid, 'SIGTERM')
  for (let i = 0; i < 20 && groupAlive(child.pid); i++) await new Promise(done => setTimeout(done, 100))
  signalGroup(child.pid, 'SIGKILL')
  if (stopping) break
  current = undefined
  const seconds = Math.round((Date.now() - started) / 1000)
  const name = script.startsWith(here) ? 'scripts/' + script.slice(here.length) : script
  if (timedOut) { failed++; console.log('FAILED (timeout, ' + seconds + 's): ' + name) }
  else if (code) { failed++; console.log('FAILED (exit ' + code + ', ' + seconds + 's): ' + name) }
  else console.log('PASSED (exit 0, ' + seconds + 's): ' + name)
}
process.exit(failed || stopping ? 1 : 0)
