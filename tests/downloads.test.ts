import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { freeName, revealDownload, saveDownload } from '../server/downloads.ts'

// sc-export-done: Export saves into Downloads under its own name and never overwrites a file already there
test('an export saves into the folder under its own name, and a repeat gets " (1)" as Chrome names it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'declar-downloads-'))
  assert.deepEqual(saveDownload('declar.resolver.json', '{"a":1}', dir), { name: 'declar.resolver.json', path: join(dir, 'declar.resolver.json') })
  assert.equal(saveDownload('declar.resolver.json', '{"a":2}', dir).name, 'declar.resolver (1).json')
  assert.equal(saveDownload('declar.resolver.json', '{"a":3}', dir).name, 'declar.resolver (2).json')
  assert.equal(readFileSync(join(dir, 'declar.resolver.json'), 'utf8'), '{"a":1}')
  assert.equal(freeName(dir, 'tokens'), 'tokens')
  writeFileSync(join(dir, 'tokens'), '')
  assert.equal(freeName(dir, 'tokens'), 'tokens (1)')
})

test('an export name never reaches outside the folder, and Show in Finder only shows files saved there', () => {
  const dir = mkdtempSync(join(tmpdir(), 'declar-downloads-'))
  assert.equal(saveDownload('../../evil.json', '{}', dir).path, join(dir, 'evil.json'))
  assert.throws(() => saveDownload('.hidden', '{}', dir))
  assert.throws(() => revealDownload('missing.json', dir), /isn’t in Downloads/)
})
