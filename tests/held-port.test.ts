// Test round 9 (Tess): port 3000 was held by another copy of the app, and Declar captured that one as hers. A port is this app only
// when the process holding it runs in this repo's folder; else this app starts on a free port.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { freePort, heldPort } from '../server/capture.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-held-'))
const running: ReturnType<typeof spawn>[] = []
after(() => { for (const child of running) child.kill(); rmSync(root, { recursive: true, force: true }) })
const serve = async (cwd: string) => {
  const port = await freePort()
  const child = spawn(process.execPath, ['-e', `require('http').createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<p>app</p>') }).listen(${port}, () => console.log('up'))`], { cwd, stdio: ['ignore', 'pipe', 'ignore'] })
  running.push(child)
  await new Promise(done => child.stdout!.once('data', done))
  return port
}

test('a held port is this app only when its process runs in this repo', { skip: process.platform === 'win32' && 'Windows has no lsof, so Declar can’t tell whose the port is' }, async () => {
  const mine = join(root, 'mine'), other = join(root, 'other')
  mkdirSync(join(mine, 'web'), { recursive: true }); mkdirSync(other)
  const repo = { id: 'x', name: 'mine', path: mine, branch: 'main' } as never
  const own = await serve(join(mine, 'web'))
  assert.deepEqual(await heldPort(repo, 'EADDRINUSE :' + own), { url: 'http://localhost:' + own + '/' })
  const theirs = await serve(other)
  const held = await heldPort(repo, 'Port ' + theirs + ' is in use')
  assert.ok(held && 'free' in held && held.free !== theirs, JSON.stringify(held))
  assert.equal(await heldPort(repo, 'exited with code 1'), undefined)
})
