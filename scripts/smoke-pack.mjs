// Checks the packed file as a stranger gets it, on Mac, Windows and Linux: installs it in an empty folder, then runs what the README
// says: --version, the three exports, the agent tools, and the app itself. No agent, no GitHub, no real home folder.
// Usage: npm pack, then node scripts/smoke-pack.mjs declarapp-0.1.0.tgz
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url)), pack = resolve(process.argv[2])
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'declar smoke-'))), home = join(temp, 'home'), app = join(temp, 'your-app')
// Removed when it passes. It stays after a failure or with DECLAR_KEEP_TEMP=1
process.on('exit', code => { if (code || process.env.DECLAR_KEEP_TEMP) console.log('Left for a look: ' + temp); else rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) })
mkdirSync(home); mkdirSync(app)
const env = { ...process.env, HOME: home, USERPROFILE: home, DECLAR_DATA_DIR: join(temp, 'data') }
writeFileSync(join(temp, 'package.json'), '{"private":true}')
execFileSync('npm', ['install', '--no-audit', '--no-fund', '"' + pack + '"'], { cwd: temp, stdio: 'inherit', shell: true })
execFileSync('git', ['init', '-q'], { cwd: app })
cpSync(join(root, '.declar'), join(app, '.declar'), { recursive: true })

const installed = join(temp, 'node_modules/declarapp'), cli = join(installed, 'dist-cli/cli.js')
const run = (...args) => execFileSync(process.execPath, [cli, ...args], { cwd: app, env, encoding: 'utf8' })
for (const file of ['guard.mjs', 'read.mjs']) assert.ok(existsSync(join(installed, 'dist-cli/sandbox', file)), 'the package is missing the JS tokens sandbox’s ' + file)
const version = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')).version
assert.equal(run('--version').trim(), version)
assert.match(run('export', 'css'), /^:root \{/)
assert.ok(Object.keys(JSON.parse(run('export', 'json'))).length > 3)
assert.match(run('export', 'md'), /^---/)

// Starts a command, sends it the lines it reads, and waits for what it should say
const starts = (args, ready, lines = []) => new Promise((done, fail) => {
  const child = spawn(process.execPath, [cli, ...args], { cwd: app, env, stdio: ['pipe', 'pipe', 'inherit'] })
  let text = ''
  const late = setTimeout(() => { child.kill(); fail(new Error('declarapp ' + args.join(' ') + ' said nothing useful in 30 seconds: ' + text)) }, 30000)
  child.stdout.on('data', chunk => { text += chunk; if (ready.test(text)) { clearTimeout(late); done({ child, text }) } })
  for (const line of lines) child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...line }) + '\n')
})
const agent = await starts(['mcp'], /"search_system"/, [
  { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '1' } } },
  { method: 'notifications/initialized' }, { id: 2, method: 'tools/list' }])
agent.child.kill()

const opened = await starts(['open', '--no-browser', '--port', '4599'], /Stop {5}Ctrl\+C/)
const page = await fetch('http://127.0.0.1:4599/'), html = await page.text(), script = /src="([^"]+\.js)"/.exec(html)?.[1]
assert.equal(page.status, 200)
assert.equal((await fetch(new URL(script, 'http://127.0.0.1:4599/'))).status, 200)
opened.child.kill()
console.log('Declar ' + version + ' installs and runs on ' + process.platform + ', Node ' + process.versions.node)
