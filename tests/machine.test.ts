import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

// The first run's look at this computer (build questions, "From the onboarding stress test", 13 Dec 12:25)
const root = mkdtempSync(join(tmpdir(), 'declar-machine-'))
process.env.HOME = process.env.USERPROFILE = join(root, 'home')
mkdirSync(process.env.HOME, { recursive: true })
process.env.DECLAR_DATA_DIR = join(root, 'data')
const bin = fileURLToPath(new URL('./fixtures/bin', import.meta.url))
process.env.PATH = bin + delimiter + process.env.PATH
const { modelsFor, versionsReady } = await import('../server/machine.ts')
const { createFolder } = await import('../server/blank.ts')
const { noToolsLine } = await import('../shared/workspace.ts')
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

test('a typed model matches only what OpenCode lists; a name it doesn’t list matches nothing', async () => {
  assert.deepEqual((await modelsFor('deepseek')).opencode, ['openrouter/deepseek/deepseek-v4'])
  assert.deepEqual((await modelsFor('Qwen')).opencode, ['openrouter/qwen/qwen3-coder'])
  assert.deepEqual(await modelsFor('zorblax'), { opencode: [], ollama: [], providers: [] })
  assert.deepEqual(await modelsFor('a'), { opencode: [], ollama: [], providers: [] }, 'one letter is not a name')
})

test('any model OpenCode can run matches, from the catalog OpenCode keeps on this computer (15 Dec 21:05)', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const dir = join(process.env.HOME!, '.local', 'share', 'opencode')
  mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(join(dir, 'opencode.db'))
  db.exec('CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL)')
  const body = JSON.stringify({
    google: { id: 'google', name: 'Google', models: { 'gemini-3-pro': { id: 'gemini-3-pro', name: 'Gemini 3 Pro' } } },
    moonshotai: { id: 'moonshotai', name: 'Moonshot AI', models: { 'kimi-k2': { id: 'kimi-k2', name: 'Kimi K2' } } }
  })
  db.prepare('INSERT INTO kv VALUES (?, ?, 0, 0)').run('models-dev:v4:catalog', JSON.stringify({ updatedAt: 0, digest: 'x', body }))
  db.close()
  const { forgetModels } = await import('../server/machine.ts'); forgetModels(); const fresh = modelsFor
  assert.deepEqual((await fresh('Gemini')).opencode, ['google/gemini-3-pro'])
  assert.deepEqual((await fresh('kimi')).opencode, ['moonshotai/kimi-k2'])
  assert.deepEqual((await fresh('Moonshot')).opencode, ['moonshotai/kimi-k2'], 'a provider’s name counts too')
  assert.deepEqual((await fresh('kimi')).providers, ['Moonshot AI'], 'the provider-key row names who carries it')
  assert.deepEqual((await fresh('zorblax')).opencode, [])
})

test('with no Git, Start blank says what is needed; on a Mac it never says Git', () => {
  const path = process.env.PATH
  process.env.PATH = bin
  try {
    assert.equal(versionsReady(), false)
    assert.throws(() => createFolder({ path: join(root, 'blank') }), (error: Error) => error.message === noToolsLine && /git/i.test(error.message) === (process.platform !== 'darwin'))
  } finally { process.env.PATH = path }
  assert.equal(versionsReady(), true)
})

test('when Git is there but fails, Start blank says so plainly and the technical error stays in the log', { skip: process.platform === 'win32' && 'its stand-in is a Mac and Linux shell script' }, async () => {
  const { chmodSync, writeFileSync } = await import('node:fs')
  const { noStartLine } = await import('../shared/workspace.ts')
  const fake = join(root, 'failing-git')
  mkdirSync(fake, { recursive: true })
  writeFileSync(join(fake, 'git'), '#!/bin/sh\nif [ "$1" = --version ]; then echo "git version 2.0"; exit 0; fi\necho "fatal: cannot mkdir .git" >&2; exit 128\n')
  chmodSync(join(fake, 'git'), 0o755)
  const path = process.env.PATH, logged: string[] = [], error = console.error
  process.env.PATH = fake + delimiter + path
  console.error = (...args: unknown[]) => { logged.push(args.join(' ')) }
  try {
    assert.throws(() => createFolder({ path: join(root, 'blank-2') }), (e: Error) => e.message === noStartLine)
    assert.match(logged.join('\n'), /fatal: cannot mkdir \.git/)
  } finally { process.env.PATH = path; console.error = error }
})
