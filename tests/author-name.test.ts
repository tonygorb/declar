import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorName } from '../src/app/model.ts'

test('Declar’s own agent reads as Declar; an outside agent keeps its name, also when it is Claude Code', () => {
  assert.equal(authorName({ author: 'Claude Code' }), 'Declar')
  assert.equal(authorName({ author: 'Codex' }), 'Declar')
  assert.equal(authorName({ author: 'Claude Code', origin: { kind: 'agent', agent: 'Claude Code', calls: [] } }), 'Claude Code')
  assert.equal(authorName({ author: 'Cursor', origin: { kind: 'agent', agent: 'Cursor', calls: [] } }), 'Cursor')
  assert.equal(authorName({ author: 'Tom' }), 'Tom')
})
