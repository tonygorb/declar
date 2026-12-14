import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

// An error is Declar's own line or the app's toast, never a browser dialog (build questions, 14 Dec 14:47)
test('the app never opens a browser alert, confirm or prompt', () => {
  const dir = new URL('../src/app/', import.meta.url)
  const found = readdirSync(dir).filter(name => /\.tsx?$/.test(name))
    .filter(name => /(^|[^\w.])(window\.)?(alert|confirm|prompt)\(/m.test(readFileSync(new URL(name, dir), 'utf8')))
  assert.deepEqual(found, [])
})
