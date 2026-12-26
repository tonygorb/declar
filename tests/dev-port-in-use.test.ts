// 22 Dec: Declar capturing its own project ran its dev script, which found the port taken and named the address of the Declar already
// open there. Declar took that address for the app it had started
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-port-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const { getRepo } = await import('../server/store.ts')
const { startApp } = await import('../server/capture.ts')
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

test('An address named by a dev script that found its port taken is not the app it started', async () => {
  const other = createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end('<p>Another program</p>') })
  await new Promise<void>(done => other.listen(0, '127.0.0.1', done))
  const port = (other.address() as AddressInfo).port
  try {
    const path = join(root, 'app')
    mkdirSync(path)
    execFileSync('git', ['init', '-q', path])
    writeFileSync(join(path, 'package.json'), JSON.stringify({ scripts: { dev: 'node dev.js' } }))
    writeFileSync(join(path, 'dev.js'), 'console.error("Port ' + port + ' is in use, so the app may already be open at http://127.0.0.1:' + port + '. Stop the other one."); setTimeout(() => process.exit(1), 1500)')
    await assert.rejects(startApp(getRepo(path), { manager: 'npm', script: 'dev', command: 'npm run dev', line: 'node dev.js' }, new AbortController().signal, 20000), new RegExp('Port ' + port + ' is in use'))
    writeFileSync(join(path, 'dev.js'), 'console.error("Port ' + port + ' is in use, see http://127.0.0.1:' + port + '"); setInterval(() => {}, 1000)')
    await assert.rejects(startApp(getRepo(path), { manager: 'npm', script: 'dev', command: 'npm run dev', line: 'node dev.js' }, new AbortController().signal, 3000), new RegExp('Port ' + port + ' is in use'))
    // A script that moves to another port by itself still opens there
    writeFileSync(join(path, 'dev.js'), 'console.log("Port 1 is in use, trying another one...\\n  Local: http://127.0.0.1:' + port + '/"); setInterval(() => {}, 1000)')
    const app = await startApp(getRepo(path), { manager: 'npm', script: 'dev', command: 'npm run dev', line: 'node dev.js' }, new AbortController().signal, 20000)
    assert.equal(app.url, 'http://127.0.0.1:' + port + '/')
    app.stop()
  } finally { other.close() }
})

// react-scripts 5 says its address only when nothing in the app has a warning (WebpackDevServerUtils.js)
test('Create React App with warnings is opened on the port it was given', { skip: process.platform === 'win32' && 'its stand-in is a Mac and Linux shell script' }, async () => {
  const path = join(root, 'cra'), dev = { manager: 'npm' as const, script: 'start', command: 'npm run start', line: 'react-scripts start' }
  mkdirSync(join(path, 'node_modules/.bin'), { recursive: true }); execFileSync('git', ['init', '-q', path])
  writeFileSync(join(path, 'package.json'), JSON.stringify({ scripts: { start: 'react-scripts start' } }))
  writeFileSync(join(path, 'node_modules/.bin/react-scripts'), `#!/usr/bin/env node\nrequire('http').createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end('<p>App</p>') }).listen(process.env.PORT, () => console.log('Compiled with warnings.\\n\\nwebpack compiled with 1 warning'))\n`, { mode: 0o755 })
  const free = createServer(); await new Promise<void>(done => free.listen(0, '127.0.0.1', done))
  const port = (free.address() as AddressInfo).port; await new Promise(done => free.close(done))
  const app = await startApp(getRepo(path), dev, new AbortController().signal, 20000, { PORT: String(port) })
  assert.equal(app.url, 'http://localhost:' + port)
  app.stop()
})
