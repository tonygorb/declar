// A comment that holds "/*" ends at its first "*/", and the rule after it is dropped without a word (17 Dec: the token panel's
// labels-on-top rule never applied because its comment quoted the design's /*tl*/ marker). No stylesheet in the app nests one.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const sheets = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? sheets(join(dir, entry.name)) : entry.name.endsWith('.css') ? [join(dir, entry.name)] : [])

test('no stylesheet opens a comment inside a comment', () => {
  const nested: string[] = []
  for (const file of sheets(fileURLToPath(new URL('../src', import.meta.url)))) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(/\/\*([\s\S]*?)\*\//g)) if (match[1].includes('/*')) nested.push(file.split('/src/')[1] + ':' + text.slice(0, match.index).split('\n').length)
  }
  assert.deepEqual(nested, [])
})
