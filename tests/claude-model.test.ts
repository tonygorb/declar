import './fixtures/safe-env.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claudeModelArgs } from '../server/composer.ts'

// card 17 Dec 09:23, "Use each agent's own default": Declar's Claude Code turns keep --setting-sources "" (no hooks or
// permissions from the person's files) but run on the model, and each model's saved effort, from ~/.claude/settings.json.
// A scratch HOME only; the real ~/.claude is never read here.
const home = (settings?: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'declar-claude-model-'))
  if (settings !== undefined) { mkdirSync(join(dir, '.claude')); writeFileSync(join(dir, '.claude', 'settings.json'), settings) }
  return dir
}

test('the model and per-model effort from the user settings go in as flag settings, nothing else', () => {
  const dir = home(JSON.stringify({ model: 'sonnet', modelSettings: { 'claude-sonnet-5-5': { effortLevel: 'low' } }, effortLevel: 'max', hooks: { Stop: [] }, permissions: { allow: ['Bash'] } }))
  const args = claudeModelArgs(dir)
  assert.equal(args[0], '--settings')
  assert.deepEqual(JSON.parse(args[1]), { model: 'sonnet', modelSettings: { 'claude-sonnet-5-5': { effortLevel: 'low' } } })
})

test('a model alone, or nothing usable, passes only what is there', () => {
  assert.deepEqual(JSON.parse(claudeModelArgs(home(JSON.stringify({ model: 'claude-opus-5-5' })))[1]), { model: 'claude-opus-5-5' })
  for (const settings of [undefined, '', '{ not json', '[]', '{"model": 5}', '{"theme": "dark"}']) assert.deepEqual(claudeModelArgs(home(settings)), [])
})
