import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'

const cli = (...args: string[]) => spawnSync(process.execPath, ['server/cli.ts', ...args], { encoding: 'utf8' })

test('--help and -h print the usage, --version the version (beta sweep, 21 Dec)', () => {
  for (const flag of ['--help', '-h', 'help']) assert.match(cli(flag).stdout, /^Usage: npx declarapp /)
  assert.match(cli('--version').stdout, /^\d+\.\d+\.\d+\n$/)
})

test('an unknown option or command says so in plain words', () => {
  assert.equal(cli('--bogus').stderr.trim(), 'Unknown option --bogus. Run npx declarapp --help for the options.')
  assert.equal(cli('frob').stderr.trim(), 'Unknown command. Run npx declarapp --help for the commands.')
})

test('open writes the page to DECLAR_OPEN_LOG and starts no browser, though --no-browser is missing', async () => {
  const root = mkdtempSync(join(tmpdir(), 'declar-open-')), bin = join(root, 'bin'), log = join(root, 'opened.txt'), started = join(root, 'started')
  // Stand-ins for the browser, so a failure here opens no page either
  mkdirSync(bin)
  for (const name of ['open', 'xdg-open']) writeFileSync(join(bin, name), '#!/bin/sh\necho "$1" > "' + started + '"\n', { mode: 0o755 })
  const child = spawn(process.execPath, ['server/cli.ts', 'open', '--dev', '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, DECLAR_DATA_DIR: join(root, 'data'), DECLAR_OPEN_LOG: log, PATH: bin + delimiter + process.env.PATH } })
  const gone = once(child, 'exit')
  try {
    let said = ''
    child.stdout.on('data', part => { said += part })
    for (let i = 0; i < 300 && !existsSync(log) && !existsSync(started) && child.exitCode === null; i++) await new Promise(done => setTimeout(done, 100))
    assert.equal(existsSync(started), false)
    assert.equal(readFileSync(log, 'utf8').trim(), /^Open +(\S+)$/m.exec(said)?.[1])
  } finally { child.kill(); await gone; rmSync(root, { recursive: true, force: true }) }
})
