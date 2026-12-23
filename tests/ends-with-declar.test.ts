import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = mkdtempSync(join(tmpdir(), 'declar-ends-'))
after(() => rmSync(root, { recursive: true, force: true }))
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
const until = async (ok: () => boolean) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(done => setTimeout(done, 100)); return ok() }

// 23 Dec: closing Declar in the middle of an import left the app's server running, out of sight
for (const [how, signal, code] of [['Ctrl+C', 'SIGINT', 130], ['a kill', 'SIGTERM', 143], ['a closed terminal', 'SIGHUP', 129], ['its own exit', undefined, 0]] as const) {
  test('an app Declar started ends when Declar is closed by ' + how, { skip: process.platform === 'win32' }, async () => {
    const app = join(root, how.replace(/\W/g, '')), pidFile = join(app, 'pid')
    mkdirSync(app)
    writeFileSync(join(app, 'package.json'), JSON.stringify({ scripts: { dev: 'node server.mjs' } }))
    writeFileSync(join(app, 'server.mjs'), "import http from 'node:http'; import fs from 'node:fs'\nconst s = http.createServer((q, r) => r.end('ok')).listen(0, '127.0.0.1', () => { fs.writeFileSync('pid', String(process.pid)); console.log('http://localhost:' + s.address().port) })\n")
    writeFileSync(join(app, 'declar.mjs'), `import { devScript, startApp } from ${JSON.stringify(new URL('../server/capture.ts', import.meta.url).href)}
const repo = { id: 'x', name: 'x', path: ${JSON.stringify(app)}, branch: 'main' }
// What the browser an import opens does: it hears the signal and doesn't leave
for (const s of ['SIGTERM', 'SIGHUP']) process.on(s, () => {})
process.stdout.isTTY = true
await startApp(repo, devScript(repo), new AbortController().signal)
${signal ? "console.log('up'); setInterval(() => {}, 1000)" : 'process.exit(0)'}\n`)
    const declar = spawn(process.execPath, [join(app, 'declar.mjs')], { cwd: fileURLToPath(new URL('..', import.meta.url)), env: { ...process.env, DECLAR_DATA_DIR: join(root, 'data') }, stdio: ['ignore', 'pipe', 'inherit'] })
    const ended = new Promise<number | null>(done => declar.once('exit', done))
    if (signal) { await new Promise(done => declar.stdout.once('data', done)); declar.kill(signal) }
    assert.equal(await ended, code, 'Declar itself closes')
    const pid = Number(readFileSync(pidFile, 'utf8'))
    assert.ok(await until(() => !alive(pid)), 'the app’s server is gone')
  })
}

test('started with nohup, Declar outlives its terminal', { skip: process.platform === 'win32' }, () => {
  const script = `import { endsWithDeclar } from ${JSON.stringify(new URL('../server/platform.ts', import.meta.url).href)}
import { spawn } from 'node:child_process'
endsWithDeclar(spawn(process.execPath, ['-e', ''], { detached: true }))
console.log(process.listenerCount('SIGHUP'), process.listenerCount('SIGTERM'))`
  assert.equal(execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' }).trim(), '0 1')
})
