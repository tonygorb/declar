import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reason } from '../server/capture.ts'
import { here } from '../shared/platform.ts'

test('a dev server that stops says why in words: a taken port, or a package manager that could not load', () => {
  assert.equal(reason('Error: listen EADDRINUSE: address already in use :::4370'), 'EADDRINUSE :4370')
  // Journey sims round 5, F8: pnpm through corepack under a HOME it can't use
  assert.equal(reason("node:internal/modules/cjs/loader:1228\n  throw err;\nError: Cannot find module '/Users/maya/.cache/node/corepack/v1/pnpm/9.12.0/bin/pnpm.cjs'\n    at Module._resolveFilename"), 'the package manager couldn’t run on ' + here)
  // Anything else keeps its own last error line
  assert.equal(reason('ready\nError: Cannot find module \'./missing-page\''), "Error: Cannot find module './missing-page'")
})
