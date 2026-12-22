import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { declarSystem } from '../shared/declar-system.ts'

const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')

test('Declar’s own system names real components: each source file defines what its example uses', () => {
  for (const [id, component] of Object.entries(declarSystem.components)) {
    const text = read(component.source)
    const name = /^<([A-Z]\w*)/.exec(component.example)?.[1]
    if (name) assert.match(text, new RegExp('export (function|const) ' + name + '\\b'), id)
    else assert.ok(text.includes('.' + /className="([\w-]+)/.exec(component.example)![1]), id)
  }
})

test('Declar’s own system holds the tokens the app draws with that the Starter lacks', () => {
  for (const id of ['radius.10', 'radius.12', 'r.tile', 'type.dialog', 'destroy']) assert.ok(declarSystem.tokens[id], id)
})
