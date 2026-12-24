import './fixtures/safe-env.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { ownState, sameApp, unnamed } from '../server/adopt.ts'

test('a sign-in keeps only what the app itself stored', () => {
  const cookie = (domain: string) => ({ name: 'a', value: 'b', domain }), at = (origin: string) => ({ origin, localStorage: [] })
  const kept = ownState({ cookies: ['localhost', '.google.com', 'accounts.google.com', 'github.com', 'evil-localhost'].map(cookie), origins: ['http://localhost:3000', 'http://localhost:4000', 'https://accounts.google.com'].map(at) }, 'http://localhost:3000')
  assert.deepEqual(kept.cookies.map(c => c.domain), ['localhost'])
  assert.deepEqual(kept.origins.map(o => o.origin), ['http://localhost:3000'])
  assert.deepEqual(ownState({ cookies: ['.example.test', 'app.example.test', 'other.example.test', 'ample.test'].map(cookie), origins: [] }, 'https://app.example.test').cookies.map(c => c.domain), ['.example.test', 'app.example.test'])
})

test('a sign-in is used for the app it was made in, and no other on this computer', () => {
  const own = { origin: 'http://localhost:3000', own: true }, given = { origin: 'http://localhost:3000', own: false }
  assert.equal(sameApp(own, 'http://localhost:3004/', true), true)
  assert.equal(sameApp(own, 'http://localhost:3004/', false), false)
  assert.equal(sameApp(given, 'http://localhost:3004/', true), false)
  assert.equal(sameApp(given, 'http://localhost:3000/app', false), true)
  assert.equal(sameApp(own, 'http://127.0.0.1:3000/', true), false)
})

test('a component React records under another name, or none, is known as such', () => {
  assert.equal(unnamed('const Form = FormProvider\n\ntype A = {}', 'Form'), true)
  assert.equal(unnamed('const Dialog = DialogPrimitive.Root\n', 'Dialog'), true)
  assert.equal(unnamed('const Card = React.forwardRef<HTMLDivElement, Props>((props, ref) => <div />)\n', 'Card'), true)
  assert.equal(unnamed('const Card = React.forwardRef<HTMLDivElement, Props>((props, ref) => <div />)\nCard.displayName = "Card"', 'Card'), false)
  assert.equal(unnamed('const Card = memo(function Card() { return <div /> })', 'Card'), false)
  assert.equal(unnamed('export const Card = (props: Props) => <div />', 'Card'), false)
  assert.equal(unnamed('export function Card() { return <div /> }', 'Card'), false)
})
