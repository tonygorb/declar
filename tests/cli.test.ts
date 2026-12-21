import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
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
