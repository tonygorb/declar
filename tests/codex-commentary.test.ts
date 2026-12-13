import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codexText } from '../server/composer.ts'

// card (13 Dec 08:43): Codex's lead-in shows only as the status line; the saved reply starts with the answer
test('Codex commentary goes to the status line, the answer to the reply', () => {
  const said = { items: new Map() }
  const events = [
    codexText(said, 'item/started', { item: { type: 'agentMessage', id: 'a', phase: 'commentary', text: '' } }, false),
    codexText(said, 'item/agentMessage/delta', { itemId: 'a', delta: 'I’ll check which shadow token ' }, false),
    codexText(said, 'item/agentMessage/delta', { itemId: 'a', delta: 'the approved Card uses.' }, false),
    codexText(said, 'item/completed', { item: { type: 'agentMessage', id: 'a', phase: 'commentary', text: 'I’ll check which shadow token the approved Card uses.' } }, false),
    codexText(said, 'item/started', { item: { type: 'agentMessage', id: 'b', phase: 'final_answer', text: '' } }, false),
    codexText(said, 'item/agentMessage/delta', { itemId: 'b', delta: 'Card uses `shadow.sm`.' }, false),
    codexText(said, 'item/completed', { item: { type: 'agentMessage', id: 'b', phase: 'final_answer', text: 'Card uses `shadow.sm`.' } }, true)
  ].filter(Boolean)
  assert.deepEqual(events, [
    { type: 'activity', text: 'I’ll check which shadow token the approved Card uses.' },
    { type: 'delta', text: 'Card uses `shadow.sm`.' }
  ])
})

test('a Codex message with no phase stays in the reply', () => {
  const said = { items: new Map() }
  codexText(said, 'item/started', { item: { type: 'agentMessage', id: 'a', phase: null, text: '' } }, false)
  assert.deepEqual(codexText(said, 'item/agentMessage/delta', { itemId: 'a', delta: 'Hi' }, false), { type: 'delta', text: 'Hi' })
  assert.deepEqual(codexText({ items: new Map() }, 'item/completed', { item: { type: 'agentMessage', id: 'x', text: 'Whole' } }, false), { type: 'delta', text: 'Whole' })
})

test('two answer messages in one Codex turn are two paragraphs', () => {
  const said = { items: new Map() }
  codexText(said, 'item/started', { item: { type: 'agentMessage', id: 'a', phase: null, text: '' } }, false)
  assert.deepEqual(codexText(said, 'item/agentMessage/delta', { itemId: 'a', delta: 'One.' }, false), { type: 'delta', text: 'One.' })
  codexText(said, 'item/started', { item: { type: 'agentMessage', id: 'b', phase: null, text: '' } }, true)
  assert.deepEqual(codexText(said, 'item/agentMessage/delta', { itemId: 'b', delta: 'Two.' }, true), { type: 'delta', text: '\n\nTwo.' })
})
