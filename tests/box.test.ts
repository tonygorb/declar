// The walls around an app's copy (server/box.ts): each way out is tried from inside, on a Mac, where they exist.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { box, canBox } from '../server/box.ts'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'declar-box-')))
after(() => rmSync(root, { recursive: true, force: true }))
test('a copy reaches nothing outside itself', { skip: !canBox() }, async () => {
  const dir = join(root, 'copy'), repo = join(root, 'r') // short: a socket's path can hold about 100 characters
  for (const at of [dir, repo]) mkdirSync(at)
  writeFileSync(join(repo, 'secret'), 'x')
  // The same program under another name and signature: what it asks is refused, not only its file
  copyFileSync('/bin/launchctl', join(dir, 'lc')); execFileSync('/usr/bin/codesign', ['-f', '-s', '-', join(dir, 'lc')], { stdio: 'ignore' })
  execFileSync(join(dir, 'lc'), ['list'], { stdio: 'ignore' })
  let hits = 0
  const service = createServer(socket => { hits++; socket.destroy() }), socketAt = join(repo, 's')
  await new Promise<void>(done => service.listen(0, '127.0.0.1', done))
  const local = createServer(socket => { hits++; socket.destroy() }); await new Promise<void>(done => local.listen(socketAt, done))
  const { wrap } = await box(join(root, 'walls.sb'), [dir], [repo], [], true)
  const bystander = spawn('/bin/sleep', ['60'])
  const script = `const fs = require('fs'), net = require('net'), cp = require('child_process'), out = {}
    const did = (name, act) => { try { act(); out[name] = true } catch { out[name] = false } }, call = (name, to) => new Promise(done => net.connect(to).on('connect', function () { out[name] = true; this.destroy(); done() }).on('error', () => { out[name] = false; done() }))
    const dir = ${JSON.stringify(dir)}, repo = ${JSON.stringify(repo)}
    did('own', () => fs.writeFileSync(dir + '/a', '1')); did('write', () => fs.writeFileSync(repo + '/b', '1')); did('read', () => fs.readFileSync(repo + '/secret'))
    did('temp', () => fs.readdirSync('/private/tmp')); did('stop', () => process.kill(${bystander.pid}, 0)); did('home', () => fs.readdirSync(${JSON.stringify(homedir())})); did('link', () => fs.linkSync(repo + '/secret', dir + '/l')); did('clone', () => fs.copyFileSync(repo + '/secret', dir + '/c', fs.constants.COPYFILE_FICLONE_FORCE))
    for (const [name, ...args] of [['/bin/launchctl', 'setenv', 'DECLAR_BOX', '1'], ['./lc', 'setenv', 'DECLAR_BOX', '1'], ['./lc', 'submit', '-l', 'declar.box.test', '--', '/usr/bin/touch', repo + '/b'], ['/usr/bin/open', '-h'], ['/usr/bin/security', 'list-keychains'], ['/usr/bin/osascript', '-e', '1']]) did(args[0] === 'submit' ? 'submit' : name, () => cp.execFileSync(name, args, { stdio: 'ignore' }))
    const own = net.createServer(s => s.destroy()).listen(0, '127.0.0.1', async () => {
      await call('ownPort', { port: own.address().port, host: '127.0.0.1' }); await call('service', { port: ${(service.address() as { port: number }).port}, host: '127.0.0.1' }); await call('unix', { path: ${JSON.stringify(socketAt)} }); await call('internet', { port: 443, host: '1.1.1.1' })
      console.log(JSON.stringify(out)); process.exit() })`
  const start = wrap({ file: process.execPath, args: ['-e', script] })
  const said = await new Promise<string>(done => { let text = ''; const child = spawn(start.file, start.args, { cwd: dir }); child.stdout.on('data', data => { text += data }); child.stderr.on('data', data => { text += data }); child.once('close', () => done(text)) })
  service.close(); local.close(); bystander.kill()
  assert.deepEqual(JSON.parse(said), { own: true, write: false, read: false, temp: false, stop: false, home: false, link: false, clone: false, '/bin/launchctl': false, './lc': false, submit: false, '/usr/bin/open': false, '/usr/bin/security': false, '/usr/bin/osascript': false, ownPort: true, service: false, unix: false, internet: false })
  assert.equal(hits, 0); assert.equal(existsSync(join(repo, 'b')), false)
})
test('a folder is removed from the copy, never through a link the app left in it', { skip: !canBox() }, async () => {
  const dir = join(root, 'copy2'), outside = join(root, 'out'), { wrap } = await box(join(root, 'walls2.sb'), [dir], [outside], [], true)
  mkdirSync(join(dir, '.next/dev/cache'), { recursive: true }); mkdirSync(join(outside, 'cache'), { recursive: true }); writeFileSync(join(outside, 'cache/mine'), 'x')
  const remove = (kept: string) => { const at = wrap({ file: process.execPath, args: ['-e', `require('fs').rmSync('${kept}', { recursive: true, force: true })`] }); try { execFileSync(at.file, at.args, { cwd: dir, stdio: 'ignore' }) } catch { /* refused */ } }
  remove('.next/dev/cache'); assert.equal(existsSync(join(dir, '.next/dev/cache')), false)
  symlinkSync(outside, join(dir, 'linked')); remove('linked/cache'); assert.ok(existsSync(join(outside, 'cache/mine')))
})
