import assert from 'node:assert/strict'
import { test } from 'node:test'
import { underPage } from '../src/app/model.ts'

test('On a phone, what Declar places on the right is under Page; other sentences keep their words', () => {
  assert.equal(underPage('It’s one change on the right. Review it, then apply it.'), 'It’s one change under Page. Review it, then apply it.')
  assert.equal(underPage('7 findings, listed on the right: 3 contrast.'), '7 findings, listed under Page: 3 contrast.')
  assert.equal(underPage('One change fixes all 9, open on the right.'), 'One change fixes all 9, open under Page.')
  assert.equal(underPage('They’re side by side on the right.'), 'They’re side by side under Page.')
  assert.equal(underPage('The icon sits on the right of the label.'), 'The icon sits on the right of the label.')
  assert.equal(underPage('I moved the menu so it opens on the right.'), 'I moved the menu so it opens on the right.')
})
