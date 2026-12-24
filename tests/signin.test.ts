import './fixtures/safe-env.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { ownState } from '../server/adopt.ts'

test('a sign-in keeps only what the app itself stored', () => {
  const cookie = (domain: string) => ({ name: 'a', value: 'b', domain }), at = (origin: string) => ({ origin, localStorage: [] })
  const kept = ownState({ cookies: ['localhost', '.google.com', 'accounts.google.com', 'github.com', 'evil-localhost'].map(cookie), origins: ['http://localhost:3000', 'https://accounts.google.com'].map(at) }, 'localhost')
  assert.deepEqual(kept.cookies.map(c => c.domain), ['localhost'])
  assert.deepEqual(kept.origins.map(o => o.origin), ['http://localhost:3000'])
  assert.deepEqual(ownState({ cookies: ['.example.test', 'app.example.test', 'other.example.test', 'ample.test'].map(cookie), origins: [] }, 'app.example.test').cookies.map(c => c.domain), ['.example.test', 'app.example.test'])
})
