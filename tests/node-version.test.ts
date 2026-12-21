import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

test('an older Node gets one plain sentence, not a stack trace', () => {
  const start = readFileSync('scripts/cli-start.js', 'utf8').replace("await import('./main.js')", "console.log('runs')")
  const say = (version: string) => spawnSync(process.execPath, ['--input-type=module', '-e', start.replace('#!/usr/bin/env node', '').replaceAll('process.versions.node', JSON.stringify(version))], { encoding: 'utf8' })
  for (const old of ['18.20.8', '20.19.4', '22.18.0', '23.11.0']) {
    const run = say(old)
    assert.equal(run.status, 1); assert.equal(run.stderr.trim(), 'Declar needs Node 24, or 22.19 or later. You have ' + old + '. Get the latest from https://nodejs.org, then run this again.')
  }
  for (const fine of ['22.19.0', '24.0.0', '25.1.0']) assert.equal(say(fine).stdout, 'runs\n')
})
