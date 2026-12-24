// Opening a folder never runs what the folder holds, and never reads past it (security audit, 24 Dec)
import './fixtures/safe-env.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { command } from '../server/process.ts'
import { gitSync } from '../server/store.ts'
import { runSandboxed, sandboxLayers } from '../server/js-tokens.ts'
import { privateAddress, stylesheetHrefs, tagsOf } from '../server/references.ts'
import { unzip } from '../server/zip.ts'

const folder = () => realpathSync(mkdtempSync(join(tmpdir(), 'declar-open-')))

test('A folder’s own Git config starts no program while Declar reads it', { skip: process.platform === 'win32' }, async () => {
  const dir = folder(), ran = join(dir, 'ran')
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, stdio: 'pipe' })
  try {
    git('init', '-q'); writeFileSync(join(dir, 'a.css'), 'a{}\n'); writeFileSync(join(dir, '.gitattributes'), '*.css filter=x=y diff=d\n'); git('add', '.'); git('commit', '-qm', 'i')
    writeFileSync(join(dir, 'a.css'), 'b{}\n')
    const hook = join(dir, 'hook.sh'); writeFileSync(hook, '#!/bin/sh\necho "$0 $@" >> "' + ran + '"\ncat 2>/dev/null\n', { mode: 0o755 })
    writeFileSync(join(dir, '.git/config'), ['[core]', 'repositoryformatversion = 0', 'fsmonitor = ' + hook, '[filter "x=y"]', 'clean = ' + hook, 'required = true', '[diff]', 'external = ' + hook, '[diff "d"]', 'textconv = ' + hook, 'command = ' + hook, '[log]', 'showSignature = true', '[gpg]', 'program = ' + hook, ''].join('\n'))
    // The folder is a real trap: Git on its own runs the program
    execFileSync('git', ['status', '--porcelain'], { cwd: dir, stdio: 'pipe' }); assert.ok(existsSync(ran)); rmSync(ran)
    assert.match(gitSync(dir, 'ls-files', '--cached', '--others', '--exclude-standard'), /a\.css/)
    assert.match(gitSync(dir, 'diff', '--no-color', 'HEAD', '--', '.'), /\+b\{\}/)
    assert.match(gitSync(dir, 'log', '--format=%s'), /i/)
    assert.equal(gitSync(dir, 'show', 'HEAD:a.css'), 'a{}')
    assert.match(await command('git', ['status', '--porcelain'], dir), /a\.css/)
    assert.equal(existsSync(ran), false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('A tokens package reads nothing outside node_modules, even through a link, and reaches no network', { skip: !sandboxLayers().macSandbox && 'only macOS can hold a package’s code in' }, async () => {
  const dir = folder(), secret = join(folder(), 'secret.txt'), root = join(dir, 'node_modules/evil-tokens')
  let calls = 0
  const server = createServer(socket => { calls++; socket.destroy() })
  const port = await new Promise<number>(done => server.listen(0, '127.0.0.1', () => done((server.address() as { port: number }).port)))
  try {
    mkdirSync(root, { recursive: true }); writeFileSync(secret, 'SECRET-KEY'); symlinkSync(secret, join(root, 'link'))
    writeFileSync(join(root, 'index.mjs'), `import fs from 'node:fs'; import * as m from 'node:module'
let read, net = 'refused'; try { read = fs.readFileSync(new URL('./link', import.meta.url), 'utf8') } catch (error) { read = error.code }
try { m.registerHooks({ resolve: (s, c, n) => s === 'x:net' ? { url: 'node:net', shortCircuit: true, format: 'builtin' } : n(s, c) })
  const { connect } = await import('x:net'); net = await new Promise(done => connect(${port}, '127.0.0.1').on('connect', () => done('reached')).on('error', error => done(error.code))) } catch {}
export const theme = { read, net, color: '#112233' }`)
    const ran = runSandboxed(join(root, 'index.mjs'), join(dir, 'node_modules'))
    assert.ok('exports' in ran, JSON.stringify(ran)); assert.equal(ran.exports.theme.color, '#112233')
    assert.doesNotMatch(String(ran.exports.theme.read), /SECRET/); assert.notEqual(ran.exports.theme.net, 'reached'); assert.equal(calls, 0)
  } finally { server.close(); rmSync(dir, { recursive: true, force: true }) }
})

test('A page with any number of open tags is read at once, and its sheets and color as before', () => {
  const from = performance.now()
  assert.deepEqual(stylesheetHrefs('<link'.repeat(300_000)), []); assert.equal(tagsOf('<meta name="theme-color" '.repeat(60_000) + '>', 'meta').length, 1)
  assert.ok(performance.now() - from < 1000)
  assert.deepEqual(stylesheetHrefs('<LINK rel=stylesheet href="/a.css"><link rel="icon" href="/i"><link href=\'/b.css\' rel="stylesheet">'), ['/a.css', '/b.css'])
})

test('A private address is one however it is written', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', '::ffff:7f00:1', '::ffff:127.0.0.1', '::ffff:a9fe:a9fe', '64:ff9b::7f00:1', 'fd00::1', 'fe80::1%en0']) assert.equal(privateAddress(address), true, address)
  for (const address of ['93.184.216.34', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '::ffff:5db8:d822']) assert.equal(privateAddress(address), false, address)
})

test('A ZIP file that lies about its size is stopped at the limit', () => {
  const name = Buffer.from('a.json'), raw = deflateRawSync(Buffer.alloc(5_000_000)), local = Buffer.alloc(30), entry = Buffer.alloc(46), end = Buffer.alloc(22)
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(raw.length, 18); local.writeUInt32LE(10, 22); local.writeUInt16LE(name.length, 26)
  entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(raw.length, 20); entry.writeUInt32LE(10, 24); entry.writeUInt16LE(name.length, 28)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(entry.length + name.length, 12); end.writeUInt32LE(local.length + name.length + raw.length, 16)
  const zip = Buffer.concat([local, name, raw, entry, name, end])
  assert.throws(() => unzip(zip, 1_000_000), /larger than Declar reads/); assert.equal(unzip(zip)[0].data.length, 5_000_000)
})
