// GitHub's gh for Publish (D115): Install gh puts GitHub's own release in Declar's folder (checksum checked, no Homebrew, no
// admin), and Connect GitHub runs gh's own browser sign-in with no Terminal. Declar never sees the token: gh keeps it.
import { spawn, execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { promisify } from 'node:util'
import { dataPath, setGithubOff, getSettings } from './store.ts'

const run = promisify(execFile)
const exe = process.platform === 'win32' ? 'gh.exe' : 'gh'

/** Where Install gh keeps it: Declar's own folder, never a system path */
export const installedGh = (root = dataPath) => join(root, 'bin', exe)
/** The gh Declar runs: the one it installed, else the one on PATH */
export const ghBin = () => existsSync(installedGh()) ? installedGh() : 'gh'

type Asset = { name: string; browser_download_url: string }

/** The release archive for this computer, from GitHub's own asset names (gh_2.63.0_macOS_arm64.zip, gh_2.63.0_linux_amd64.tar.gz) */
export function ghAsset(assets: Asset[], platform: string = process.platform, arch: string = process.arch) {
  const os = { darwin: 'macOS', linux: 'linux', win32: 'windows' }[platform]
  const cpu = { arm64: 'arm64', x64: 'amd64' }[arch]
  if (!os || !cpu) return undefined
  const archive = assets.find(asset => new RegExp('^gh_[\\d.]+_' + os + '_' + cpu + '\\.(zip|tar\\.gz)$').test(asset.name))
  const sums = assets.find(asset => /^gh_[\d.]+_checksums\.txt$/.test(asset.name))
  return archive && sums ? { archive, sums } : undefined
}

/** True when the archive's SHA-256 is the one GitHub's checksums file lists for that exact name */
export function checksumMatches(bytes: Buffer, sums: string, name: string) {
  const listed = sums.split(/\r?\n/).map(line => line.trim().split(/\s+\*?/)).find(([, file]) => file === name)?.[0]?.toLowerCase()
  return !!listed && /^[0-9a-f]{64}$/.test(listed) && createHash('sha256').update(bytes).digest('hex') === listed
}

/** The gh binary inside an unpacked release: <dir>/<archive name>/bin/gh, or <dir>/bin/gh when the archive has no folder of its
 *  own; a plain file that stays inside dir (no link out) */
export function binaryIn(dir: string, archive: string) {
  const top = archive.replace(/\.(zip|tar\.gz)$/, '')
  if (!/^gh_[\d.]+_\w+_\w+$/.test(top)) return undefined
  const path = [join(dir, top, 'bin', exe), join(dir, 'bin', exe)].find(file => existsSync(file))
  if (!path || !lstatSync(path).isFile()) return undefined
  const root = realpathSync(dir) + sep
  return realpathSync(path).startsWith(root) ? path : undefined
}

const fetchBytes = async (url: string) => {
  const response = await fetch(url, { headers: { 'User-Agent': 'declar', Accept: 'application/octet-stream' }, redirect: 'follow' })
  if (!response.ok) throw new Error(url.replace(/\?.*$/, '') + ' answered ' + response.status)
  return Buffer.from(await response.arrayBuffer())
}

/** Downloads GitHub's latest gh release into Declar's folder. DECLAR_GH_RELEASES points it at a stand-in in tests. */
export async function installGh(root = dataPath) {
  const api = process.env.DECLAR_GH_RELEASES || 'https://api.github.com/repos/cli/cli/releases/latest'
  const release = JSON.parse((await fetchBytes(api)).toString('utf8')) as { assets?: Asset[] }
  const asset = ghAsset(release.assets ?? [])
  if (!asset) throw new Error('GitHub has no gh release for this computer (' + process.platform + ', ' + process.arch + ').')
  const [bytes, sums] = await Promise.all([fetchBytes(asset.archive.browser_download_url), fetchBytes(asset.sums.browser_download_url)])
  if (!checksumMatches(bytes, sums.toString('utf8'), asset.archive.name)) throw new Error('The download didn’t match GitHub’s checksum, so Declar didn’t keep it.')
  mkdirSync(join(root, 'tmp'), { recursive: true })
  const dir = mkdtempSync(join(root, 'tmp', 'gh-'))
  try {
    const file = join(dir, asset.archive.name)
    writeFileSync(file, bytes)
    const unpacked = join(dir, 'out')
    mkdirSync(unpacked)
    // Windows has no unzip, but its own tar reads zip files
    if (process.platform === 'win32') await run(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', file, '-C', unpacked], { timeout: 120000 })
    else if (asset.archive.name.endsWith('.zip')) await run('unzip', ['-q', file, '-d', unpacked], { timeout: 120000 })
    else await run('tar', ['-xzf', file, '-C', unpacked], { timeout: 120000 })
    const binary = binaryIn(unpacked, asset.archive.name)
    if (!binary) throw new Error('The gh release didn’t have gh where GitHub puts it.')
    mkdirSync(join(root, 'bin'), { recursive: true })
    copyFileSync(binary, installedGh(root))
    chmodSync(installedGh(root), 0o755)
    return installedGh(root)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

/** Opens a page in the browser. DECLAR_OPEN_LOG writes it to a file instead, so tests never open one. */
export function openUrl(url: string) {
  if (!/^https:\/\/\S+$/.test(url)) return
  if (process.env.DECLAR_OPEN_LOG) { appendFileSync(process.env.DECLAR_OPEN_LOG, url + '\n'); return }
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]]
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => undefined).unref()
}

export type GithubSetup = { step: 'idle' | 'installing' | 'signing-in' | 'done' | 'failed'; code?: string; /** gh put the code on the clipboard; a Linux without a clipboard tool can't */ copied?: boolean; url?: string; error?: string }
let setup: GithubSetup = { step: 'idle' }
export const githubSetup = () => setup

/** gh's device sign-in with no TTY: it prints the one-time code and the page, then waits (sc-publish-blocked-signin) */
export function signInGh() {
  if (setup.step === 'signing-in' || setup.step === 'installing') return setup
  if (getSettings().githubOff) setGithubOff(false)
  setup = { step: 'signing-in' }
  const child = spawn(ghBin(), ['auth', 'login', '--web', '--clipboard', '--git-protocol', 'https', '--hostname', 'github.com'], { stdio: 'pipe' })
  let said = ''
  const read = (data: Buffer) => {
    said = (said + data.toString()).slice(-4000)
    const code = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(said)?.[1]
    const url = /(https:\/\/\S+\/login\/device)\b/.exec(said)?.[1]
    if (code && !setup.code) setup = { ...setup, code }
    if (!setup.copied && /copied to clipboard/i.test(said)) setup = { ...setup, copied: true }
    if (url && !setup.url) { setup = { ...setup, url }; openUrl(url); child.stdin.write('\n') }
  }
  child.stdout.on('data', read); child.stderr.on('data', read)
  child.stdin.on('error', () => undefined)
  child.once('error', error => { setup = { step: 'failed', error: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'gh isn’t on this computer.' : error.message } })
  child.once('close', code => { if (setup.step === 'signing-in') setup = code === 0 ? { step: 'done' } : { step: 'failed', error: said.trim().split('\n').at(-1) || 'gh stopped before you signed in.' } })
  return setup
}

/** Install gh, then straight on to the sign-in (sc-publish-gh-installing) */
export function installThenSignIn() {
  if (setup.step === 'signing-in' || setup.step === 'installing') return setup
  setup = { step: 'installing' }
  installGh().then(() => { setup = { step: 'idle' }; signInGh() }, error => { setup = { step: 'failed', error: 'Couldn’t install gh: ' + (error as Error).message } })
  return setup
}

/** Open GitHub again: the same sign-in page, while gh still waits */
export function reopenSignIn() {
  if (setup.step === 'signing-in' && setup.url) openUrl(setup.url)
  return setup
}
