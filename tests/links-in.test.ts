import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linksIn } from '../server/composer.ts'

// sc-references-chat-link (journey sims round 4, Jo): a link sent in a references draft's chat is one more reference
test('linksIn finds the sites in a message and nothing else', () => {
  assert.deepEqual(linksIn('Also use stripe.com'), ['https://stripe.com/'])
  assert.deepEqual(linksIn('I like https://linear.app and www.notion.so, plus stripe.com.'), ['https://linear.app/', 'https://www.notion.so/', 'https://stripe.com/'])
  assert.deepEqual(linksIn('make surface.page darker and action.primary bolder in globals.css'), [])
  assert.deepEqual(linksIn('radius 0.8rem, mail me at jo@example.com'), [])
  assert.deepEqual(linksIn('stripe.com stripe.com'), ['https://stripe.com/'])
})
