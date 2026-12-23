// What two looks at one page may differ in without the change being the reason (server/screen-proof.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withoutPort } from '../server/screen-proof.ts'

const rule = (port: number, rest = '/static/media/checked.1a2b.svg') => 'input::before { content: url("http://localhost:' + port + rest + '"); }'
const seen = (port: number, text: string) => withoutPort(text, 'http://localhost:' + port + '/')
test('the copy’s own address reads the same at every port, and nothing else does', () => {
  assert.equal(seen(55865, rule(55865)), seen(56407, rule(56407)))
  assert.notEqual(seen(55865, rule(55865)), seen(56407, rule(56407, '/static/media/other.3c4d.svg')), 'another file')
  assert.notEqual(seen(55865, rule(4000)), seen(56407, rule(4001)), 'another service')
  assert.notEqual(seen(5586, rule(55861)), seen(5640, rule(56401)), 'a port that only starts the same')
  assert.notEqual(seen(55865, 'url("https://cdn.example.com:55865/a.svg")'), seen(56407, 'url("https://cdn.example.com:56407/a.svg")'), 'another site')
})
