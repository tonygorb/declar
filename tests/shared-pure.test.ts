import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

// shared/ runs in the browser, in the demo and on the server, so it may import only its own files, the starter's system, Declar's own and
// packages that run in a browser (D135: a hosted Declar would run on the same files)
const root = new URL('../shared/', import.meta.url)
const allowed = ['zod', '@babel/parser', '../library/starter.json', '../.declar/system.json']

test('shared/ imports nothing from Node, the server or the app', () => {
  const files = readdirSync(root).filter(file => file.endsWith('.ts'))
  assert.ok(files.length > 5)
  for (const file of files) for (const { fileName } of ts.preProcessFile(readFileSync(new URL(file, root), 'utf8')).importedFiles)
    assert.ok(allowed.includes(fileName) || /^\.\/[^/]+$/.test(fileName), 'shared/' + file + ' imports ' + fileName)
})
