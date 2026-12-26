// One Declar holds every project: a second run opens its folder in the Declar that is open, and the list has no limit
import assert from 'node:assert/strict'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'declar-one-'))), data = join(root, 'data')
process.env.DECLAR_DATA_DIR = data
const { getRepo, getSettings, listRepo, noteOpen, projects, rememberRepo, setOnboarded } = await import('../server/store.ts')
const { serve } = await import('../server/http.ts')
const cli = resolve('server/cli.ts'), servers: { close: () => void }[] = []
after(() => { for (const server of servers) server.close(); rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) })

const app = (name: string) => { const path = join(root, name); mkdirSync(path); execFileSync('git', ['init', '-q', '-b', 'main', path]); return path }
/** Runs the command in a folder until it ends; one that starts a Declar of its own never ends, so it is stopped, and its exit code is null */
async function run(cwd: string, args: string[], dataDir = data) {
  const log = join(root, 'opened-' + Math.random().toString(36).slice(2)); writeFileSync(log, '')
  const child: ChildProcess = spawn(process.execPath, [cli, 'open', ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, DECLAR_DATA_DIR: dataDir, DECLAR_OPEN_LOG: log } })
  let said = ''
  const took = (part: Buffer) => { said += part; if (/^Stop /m.test(said)) child.kill() }
  child.stdout!.on('data', took); child.stderr!.on('data', took)
  const [code] = await once(child, 'close')
  return { code, said: said.trim(), opened: readFileSync(log, 'utf8').trim() }
}
const listed = () => getSettings().recent.map(repo => repo.name)
const portOf = (url: string) => new URL(url).port

test('a second run opens its folder in the Declar that is open', { skip: !existsSync('dist-local/index.html') && 'needs npm run build:local' }, async () => {
  const first = getRepo(app('first')), open = await serve(first, 0, false, first.path), url = open.url
  servers.push(open)
  // Before the first questions are answered nothing joins the list, as when Declar starts there
  const second = app('second'), early = await run(second, ['--port', portOf(url)])
  assert.equal(early.code, 0, early.said); assert.equal(early.opened, url); assert.match(early.said, /Answer its first questions/); assert.deepEqual(listed(), [])

  setOnboarded()
  const id = getRepo(second).id, asked = await run(second, ['--port', portOf(url)])
  assert.equal(asked.code, 0, asked.said); assert.equal(asked.opened, url + '/#/p/' + id); assert.match(asked.said, /is already open\nProject {2}second\n/)
  assert.equal(((await (await fetch(url + '/api/projects')).json()) as { id: string }[])[0].id, id, 'the open Declar lists it')

  // With no port asked for, the Declar noted as open is found on whichever port it has
  noteOpen(url)
  const anywhere = await run(app('third'), [])
  assert.equal(anywhere.opened, url + '/#/p/' + getRepo(join(root, 'third')).id, anywhere.said); assert.deepEqual(listed(), ['third', 'second'])

  // A folder without Git adds nothing, and says why
  const plain = join(root, 'plain'); mkdirSync(plain)
  const none = await run(plain, ['--port', portOf(url)])
  assert.equal(none.code, 0); assert.equal(none.opened, url); assert.match(none.said, /This folder wasn’t added\. /); assert.equal(listed().length, 2)

  // Another data folder is another Declar, with its own projects: this folder isn't put in it
  const other = await run(second, ['--port', portOf(url)], join(root, 'other-data'))
  assert.equal(other.code, 1); assert.equal(other.opened, ''); assert.match(other.said, /^Another Declar is open at .+ with its own projects/)
  assert.equal(listed().length, 2)

  // A web page can't add a project: another site's request is refused, as before
  const page = await fetch(url + '/api/workspace/open', { method: 'POST', headers: { origin: 'http://example.com', 'content-type': 'application/json' }, body: JSON.stringify({ path: app('sent') }) })
  assert.equal(page.status, 403); assert.equal(listed().length, 2)
})

test('another program on the port is never taken for Declar', { skip: !existsSync('dist-local/index.html') && 'needs npm run build:local' }, async () => {
  const asks: string[] = []
  const other = createServer((req, res) => { asks.push(req.method + ' ' + req.url); res.end('{"hello":"there"}') })
  await new Promise<void>(done => other.listen(0, '127.0.0.1', done)); servers.push(other)
  const port = (other.address() as AddressInfo).port, taken = await run(app('fourth'), ['--port', String(port)])
  assert.equal(taken.code, 1); assert.equal(taken.opened, '')
  assert.equal(taken.said, 'Port ' + port + ' is in use. Stop the program that uses it, or pick another port with --port.')
  assert.deepEqual(asks, ['GET /api/boot'])
})

test('the project list keeps every project, not the 12 latest', () => {
  const before = listed().length
  for (let i = 1; i <= 14; i++) rememberRepo(getRepo(app('many-' + i)))
  assert.equal(listRepo(getRepo(app('from-agent'))), 'listed')
  assert.equal(listed().length, before + 15); assert.equal(listed().at(-1), 'from-agent')
  assert.equal(projects().length, before + 15)
  rememberRepo(getRepo(join(root, 'many-1')))
  assert.equal(listed()[0], 'many-1'); assert.equal(listed().length, before + 15, 'opening one again adds no second entry')
})
