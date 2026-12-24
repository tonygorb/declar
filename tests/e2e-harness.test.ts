import './fixtures/safe-env.mjs'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
// @ts-expect-error a plain script module, no types
import { freePort } from '../scripts/e2e-port.mjs'

// The end-to-end runs' own cleanup (stress run, 17 Dec: killed and failed runs left 28 Declar servers behind on ports that
// later runs guessed, and their pages reached the old servers)
const root = fileURLToPath(new URL('..', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'declar-e2e-harness-'))
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
const run = (args: string[]) => new Promise<{ code: number; out: string }>(done =>
  execFile(process.execPath, args, { cwd: root, timeout: 30000 }, (error, stdout, stderr) => done({ code: error ? Number((error as { code?: number }).code ?? 1) : 0, out: stdout + stderr })))
const waitGone = async (pid: number) => { for (let i = 0; i < 50 && alive(pid); i++) await new Promise(done => setTimeout(done, 100)); return !alive(pid) }

/** A script that starts a long-lived child (a stand-in server), writes its pid, then ends as asked */
function script(name: string, end: string, safeEnv: boolean) {
  const file = join(scratch, name + '.mjs'), pidFile = join(scratch, name + '.pid')
  writeFileSync(file, (safeEnv ? "import '" + pathToFileURL(join(root, 'tests/fixtures/safe-env.mjs')) + "'\n" : '') +
    "import { spawn } from 'node:child_process'\nimport { writeFileSync } from 'node:fs'\n" +
    "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })\n" +
    'writeFileSync(' + JSON.stringify(pidFile) + ', String(child.pid))\n' + end + '\n')
  return { file, pid: () => Number(readFileSync(pidFile, 'utf8')) }
}

test('freePort gives a port nothing holds, which a server can take', async () => {
  const port = await freePort()
  assert.ok(Number.isInteger(port) && port > 0)
  await new Promise<void>((done, fail) => { const server = createServer(); server.once('error', fail); server.listen(port, '127.0.0.1', () => server.close(() => done())) })
})

test('A script that fails takes the servers it started with it (safe-env)', async () => {
  const s = script('throws', "throw new Error('a failed step')", true)
  const result = await run([s.file])
  assert.notEqual(result.code, 0)
  assert.ok(await waitGone(s.pid()), 'the child outlived the failed script')
})

test('A script out of time is stopped with everything it started, even without safe-env (e2e-run)', { skip: process.platform === 'win32' && 'Windows has no process groups; the end-to-end scripts run on a Mac' }, async () => {
  const s = script('hangs', 'setInterval(() => {}, 1000)', false)
  const result = await run([join(root, 'scripts/e2e-run.mjs'), '--timeout=2', s.file])
  assert.equal(result.code, 1)
  assert.match(result.out, /^FAILED \(timeout, \d+s\): .*hangs\.mjs$/m)
  assert.ok(await waitGone(s.pid()), 'the child outlived the timed-out script')
})

test('A script that passes leaves nothing running, and e2e-run says so (e2e-run)', async () => {
  const s = script('passes', 'child.unref()', false)
  const result = await run([join(root, 'scripts/e2e-run.mjs'), s.file])
  assert.equal(result.code, 0)
  assert.match(result.out, /^PASSED \(exit 0, \d+s\): .*passes\.mjs$/m)
  assert.ok(await waitGone(s.pid()), 'the child outlived the script')
})
