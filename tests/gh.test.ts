// D115: Install gh downloads GitHub's own release into Declar's folder with its checksum checked, and Connect GitHub runs gh's
// browser sign-in with no Terminal. Everything here is a stand-in: a local release server, the scripted gh, a scratch HOME and
// data folder, and DECLAR_OPEN_LOG instead of a browser. Nothing reaches GitHub or touches a real gh.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-gh-'))
process.env.HOME = process.env.USERPROFILE = join(root, 'home')
process.env.DECLAR_DATA_DIR = join(root, 'data')
process.env.FAKE_GH_DIR = join(root, 'fake-gh')
process.env.DECLAR_OPEN_LOG = join(root, 'opened.txt')
mkdirSync(process.env.HOME, { recursive: true })
const fixtures = fileURLToPath(new URL('./fixtures', import.meta.url))
process.env.PATH = join(fixtures, 'bin') + delimiter + process.env.PATH
const gh = await import('../server/gh.ts')
after(() => rmSync(root, { recursive: true, force: true }))
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const os = { darwin: 'macOS', linux: 'linux', win32: 'windows' }[process.platform as 'darwin']
const cpu = { arm64: 'arm64', x64: 'amd64' }[process.arch as 'arm64']

test('picks this computer’s archive and the checksums file from GitHub’s asset names', () => {
  const assets = ['gh_2.63.0_checksums.txt', 'gh_2.63.0_linux_amd64.tar.gz', 'gh_2.63.0_linux_arm64.tar.gz', 'gh_2.63.0_macOS_arm64.zip', 'gh_2.63.0_macOS_amd64.zip',
    'gh_2.63.0_windows_amd64.zip', 'gh_2.63.0_linux_amd64.deb', 'gh_2.63.0_macOS_universal.pkg'].map(name => ({ name, browser_download_url: 'https://x/' + name }))
  assert.equal(gh.ghAsset(assets, 'darwin', 'arm64')?.archive.name, 'gh_2.63.0_macOS_arm64.zip')
  assert.equal(gh.ghAsset(assets, 'linux', 'x64')?.archive.name, 'gh_2.63.0_linux_amd64.tar.gz')
  assert.equal(gh.ghAsset(assets, 'win32', 'x64')?.archive.name, 'gh_2.63.0_windows_amd64.zip')
  assert.equal(gh.ghAsset(assets, 'darwin', 'arm64')?.sums.name, 'gh_2.63.0_checksums.txt')
  assert.equal(gh.ghAsset(assets, 'freebsd', 'x64'), undefined)
  assert.equal(gh.ghAsset(assets.filter(a => !a.name.includes('checksums')), 'darwin', 'arm64'), undefined)
})

test('keeps a download only when its SHA-256 is the one listed for that exact name', () => {
  const bytes = Buffer.from('the archive'), other = Buffer.from('something else')
  const sums = sha(other) + '  gh_2.63.0_linux_amd64.tar.gz.sig\n' + sha(bytes) + '  gh_2.63.0_linux_amd64.tar.gz\n'
  assert.equal(gh.checksumMatches(bytes, sums, 'gh_2.63.0_linux_amd64.tar.gz'), true)
  assert.equal(gh.checksumMatches(other, sums, 'gh_2.63.0_linux_amd64.tar.gz'), false)
  assert.equal(gh.checksumMatches(bytes, sums, 'gh_2.63.0_macOS_arm64.zip'), false)
  assert.equal(gh.checksumMatches(bytes, sha(bytes).toUpperCase() + ' *gh_2.63.0_linux_amd64.tar.gz', 'gh_2.63.0_linux_amd64.tar.gz'), true)
  assert.equal(gh.checksumMatches(bytes, 'not-a-hash  gh_2.63.0_linux_amd64.tar.gz', 'gh_2.63.0_linux_amd64.tar.gz'), false)
})

test('takes gh only from where GitHub’s release puts it, as a plain file inside the unpacked folder', () => {
  const exe = process.platform === 'win32' ? 'gh.exe' : 'gh', dir = join(root, 'unpacked'), name = 'gh_2.63.0_linux_amd64.tar.gz'
  mkdirSync(join(dir, 'gh_2.63.0_linux_amd64', 'bin'), { recursive: true })
  assert.equal(gh.binaryIn(dir, name), undefined)
  writeFileSync(join(dir, 'gh_2.63.0_linux_amd64', 'bin', exe), '#!/bin/sh\n')
  assert.equal(gh.binaryIn(dir, name), join(dir, 'gh_2.63.0_linux_amd64', 'bin', exe))
  assert.equal(gh.binaryIn(dir, '../gh_2.63.0_linux_amd64.tar.gz'), undefined)
  // A link out of the folder is refused
  const out = join(root, 'linked'), outside = join(root, 'outside-gh')
  writeFileSync(outside, '#!/bin/sh\n'); mkdirSync(join(out, 'gh_2.63.0_linux_amd64', 'bin'), { recursive: true })
  symlinkSync(outside, join(out, 'gh_2.63.0_linux_amd64', 'bin', exe))
  assert.equal(gh.binaryIn(out, name), undefined)
})

test('installs the release into Declar’s folder, and refuses one whose checksum doesn’t match', { skip: process.platform === 'win32' && 'Windows has no zip command' }, async () => {
  assert.ok(os && cpu, 'a platform GitHub ships gh for')
  const top = 'gh_9.9.9_' + os + '_' + cpu, archive = top + (os === 'linux' ? '.tar.gz' : '.zip')
  const build = join(root, 'release')
  mkdirSync(join(build, top, 'bin'), { recursive: true })
  writeFileSync(join(build, top, 'bin', 'gh'), '#!/bin/sh\necho stand-in gh\n'); chmodSync(join(build, top, 'bin', 'gh'), 0o755)
  if (archive.endsWith('.zip')) execFileSync('zip', ['-qr', archive, top], { cwd: build })
  else execFileSync('tar', ['-czf', archive, top], { cwd: build })
  const bytes = readFileSync(join(build, archive))
  let sums = sha(bytes) + '  ' + archive + '\n'
  const server = createServer((req, res) => {
    const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port
    if (req.url === '/release.json') return res.end(JSON.stringify({ assets: [{ name: archive, browser_download_url: base + '/' + archive }, { name: 'gh_9.9.9_checksums.txt', browser_download_url: base + '/sums' }] }))
    if (req.url === '/' + archive) return res.end(bytes)
    if (req.url === '/sums') return res.end(sums)
    res.statusCode = 404; res.end()
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  process.env.DECLAR_GH_RELEASES = 'http://127.0.0.1:' + (server.address() as { port: number }).port + '/release.json'
  try {
    const place = join(root, 'declar-data')
    assert.equal(await gh.installGh(place), gh.installedGh(place))
    assert.equal(execFileSync(gh.installedGh(place), { encoding: 'utf8' }).trim(), 'stand-in gh')
    assert.deepEqual(existsSync(join(place, 'tmp')) ? execFileSync('ls', [join(place, 'tmp')], { encoding: 'utf8' }).trim() : '', '')
    sums = sha(Buffer.from('tampered')) + '  ' + archive + '\n'
    const fresh = join(root, 'declar-data-2')
    await assert.rejects(gh.installGh(fresh), /didn’t match GitHub’s checksum/)
    assert.equal(existsSync(gh.installedGh(fresh)), false)
  } finally { server.close(); delete process.env.DECLAR_GH_RELEASES }
})

test('Connect GitHub runs gh’s browser sign-in: the code, the page opened, then signed in by itself', { skip: process.platform === 'win32' && 'its stand-in is a command file, and the real gh is a program' }, async () => {
  mkdirSync(process.env.FAKE_GH_DIR!, { recursive: true })
  writeFileSync(join(process.env.FAKE_GH_DIR!, 'signed-out'), '')
  gh.signInGh()
  const wait = async (until: () => boolean) => { for (let i = 0; i < 100 && !until(); i++) await new Promise(done => setTimeout(done, 50)) }
  await wait(() => !!gh.githubSetup().code)
  assert.deepEqual(gh.githubSetup(), { step: 'signing-in', code: 'WDJB-MJHT', copied: true, url: 'https://github.com/login/device' })
  assert.equal(readFileSync(process.env.DECLAR_OPEN_LOG!, 'utf8'), 'https://github.com/login/device\n')
  gh.reopenSignIn()
  assert.equal(readFileSync(process.env.DECLAR_OPEN_LOG!, 'utf8').split('\n').filter(Boolean).length, 2)
  const calls = readFileSync(join(process.env.FAKE_GH_DIR!, 'calls.jsonl'), 'utf8')
  assert.match(calls, /\["auth","login","--web","--clipboard","--git-protocol","https","--hostname","github.com"\]/)
  writeFileSync(join(process.env.FAKE_GH_DIR!, 'approve'), '')
  await wait(() => gh.githubSetup().step === 'done')
  assert.equal(gh.githubSetup().step, 'done')
  assert.equal(existsSync(join(process.env.FAKE_GH_DIR!, 'signed-out')), false)
})
