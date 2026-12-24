import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = mkdtempSync(join(tmpdir(), 'declar-states-'))
const cli = fileURLToPath(new URL('../server/cli.ts', import.meta.url))
const env = { ...process.env, HOME: join(root, 'home'), DECLAR_DATA_DIR: join(root, 'data') }
const children: ReturnType<typeof spawn>[] = []
after(() => { for (const child of children) child.kill(); rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) })

async function open(cwd: string, port: number) {
  const child = spawn(process.execPath, [cli, 'open', '--dev', '--no-browser', '--port', String(port)], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
  children.push(child)
  await new Promise<void>((done, fail) => { child.stdout!.on('data', data => { if (String(data).includes('Open     http://127.0.0.1:')) done() }); child.once('exit', code => fail(new Error('exited ' + code))) })
  return (path: string) => fetch('http://127.0.0.1:' + port + path).then(async res => ({ status: res.status, body: await res.json() as Record<string, any> }))
}

test('declar open in a folder that is not a Git repo still opens, says why, and looks again once it is one', async () => {
  const folder = join(root, 'plain')
  mkdirSync(folder, { recursive: true })
  const get = await open(folder, 4893)
  const first = await get('/api/boot')
  assert.match(first.body.openError, /Git repository/)
  assert.equal((await get('/api/projects')).status, 200)
  execFileSync('git', ['init', '-b', 'main'], { cwd: folder, stdio: 'ignore' })
  const second = await get('/api/boot')
  assert.equal(second.body.openError, undefined)
  assert.equal(second.body.current.name, 'plain')
})

test('an unreadable system file is reported as one sentence, by the workspace and by the page’s pulse', async () => {
  const folder = join(root, 'broken')
  mkdirSync(join(folder, '.declar'), { recursive: true })
  execFileSync('git', ['init', '-b', 'main'], { cwd: folder, stdio: 'ignore' })
  const get = await open(folder, 4894)
  const id = (await get('/api/boot')).body.current.id as string
  writeFileSync(join(folder, '.declar', 'system.json'), '{ "version": 2, ')
  const bad = await get('/api/workspace/' + id)
  assert.equal(bad.status, 400)
  assert.match(bad.body.error, /^\.declar\/system\.json isn’t valid JSON/)
  const pulse = await get('/api/workspace/' + id + '/pulse')
  assert.equal(pulse.status, 200)
  assert.match(pulse.body.problem, /isn’t valid JSON/)
  writeFileSync(join(folder, '.declar', 'system.json'), JSON.stringify({ version: 1, name: 'x', tokens: { bad: { type: 'color', value: 'nope' } }, components: {}, guidelines: {} }))
  assert.match((await get('/api/workspace/' + id + '/pulse')).body.problem, /^\.declar\/system\.json isn’t a valid system: tokens\.bad/)
  writeFileSync(join(folder, '.declar', 'system.json'), JSON.stringify({ version: 1, name: 'x', tokens: {}, components: {}, guidelines: {} }))
  const ok = await get('/api/workspace/' + id + '/pulse')
  assert.equal(ok.body.problem, undefined)
  assert.match(ok.body.revision, /^[a-f0-9]{64}$/)
})

// A Lovable or Bolt project downloaded as a zip is an app without Git (23 Dec): "isn't an app's project folder" was wrong there
test('an app folder without Git is told the one step it needs, and works after it', async () => {
  const folder = join(root, 'my-app')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'package.json'), '{}')
  const get = await open(folder, 4897)
  const first = await get('/api/boot')
  assert.equal(first.body.openError, 'my-app doesn’t use Git yet, and Declar needs it to keep versions. In a terminal, run git init in that folder, then choose it again.')
  execFileSync('git', ['init', '-b', 'main'], { cwd: folder, stdio: 'ignore' })
  assert.equal((await get('/api/boot')).body.current.name, 'my-app')
})
