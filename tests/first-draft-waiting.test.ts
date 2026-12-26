import assert from 'node:assert/strict'
import { test } from 'node:test'
import { waitingFirst, type Workspace } from '../shared/workspace.ts'

type Item = Workspace['proposals'][number]
const agents = { id: 'a', status: 'pending', author: 'Claude Code', origin: { kind: 'agent', agent: 'Claude Code', calls: [] } } as unknown as Item

// sc-first-run-app-draft: the first run leaves out "How do you want to start?" only for a first system an agent drafted
test('an agent’s first draft waits only while the app has no system and nobody decided on it', () => {
  assert.equal(waitingFirst({ initialized: false, proposals: [agents] }), agents)
  assert.equal(waitingFirst({ initialized: false, proposals: [] }), undefined)
  assert.equal(waitingFirst({ initialized: true, proposals: [agents] }), undefined, 'the app has a system')
  assert.equal(waitingFirst({ initialized: false, proposals: [{ ...agents, status: 'rejected' }] }), undefined, 'rejected')
})
test('Declar’s own Import from code draft still asks how to start', () => {
  assert.equal(waitingFirst({ initialized: false, proposals: [{ ...agents, author: 'Declar', origin: undefined }] }), undefined)
})
