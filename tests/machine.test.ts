import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, test } from 'node:test'

// The first run's look at this computer (build questions, "From the onboarding stress test", 13 Dec 12:25)
const root = mkdtempSync(join(tmpdir(), 'declar-machine-'))
process.env.HOME = join(root, 'home')
mkdirSync(process.env.HOME, { recursive: true })
process.env.DECLAR_DATA_DIR = join(root, 'data')
const bin = fileURLToPath(new URL('./fixtures/bin', import.meta.url))
process.env.PATH = bin + ':' + process.env.PATH
const { modelsFor, versionsReady } = await import('../server/machine.ts')
const { createFolder } = await import('../server/blank.ts')
const { noToolsLine } = await import('../shared/workspace.ts')
after(() => rmSync(root, { recursive: true, force: true }))

test('a typed model matches only what OpenCode lists; a name it doesn’t list matches nothing', async () => {
  assert.deepEqual((await modelsFor('deepseek')).opencode, ['openrouter/deepseek/deepseek-v4'])
  assert.deepEqual((await modelsFor('Qwen')).opencode, ['openrouter/qwen/qwen3-coder'])
  assert.deepEqual(await modelsFor('zorblax'), { opencode: [], ollama: [] })
  assert.deepEqual(await modelsFor('a'), { opencode: [], ollama: [] }, 'one letter is not a name')
})

test('with no Git, Start blank says what is needed and never says Git', () => {
  const path = process.env.PATH
  process.env.PATH = bin
  try {
    assert.equal(versionsReady(), false)
    assert.throws(() => createFolder({ path: join(root, 'blank') }), (error: Error) => error.message === noToolsLine && !/git/i.test(error.message))
  } finally { process.env.PATH = path }
  assert.equal(versionsReady(), true)
})

test('when Git is there but fails, Start blank says so plainly and the technical error stays in the log', async () => {
  const { chmodSync, writeFileSync } = await import('node:fs')
  const { noStartLine } = await import('../shared/workspace.ts')
  const fake = join(root, 'failing-git')
  mkdirSync(fake, { recursive: true })
  writeFileSync(join(fake, 'git'), '#!/bin/sh\nif [ "$1" = --version ]; then echo "git version 2.0"; exit 0; fi\necho "fatal: cannot mkdir .git" >&2; exit 128\n')
  chmodSync(join(fake, 'git'), 0o755)
  const path = process.env.PATH, logged: string[] = [], error = console.error
  process.env.PATH = fake + ':' + path
  console.error = (...args: unknown[]) => { logged.push(args.join(' ')) }
  try {
    assert.throws(() => createFolder({ path: join(root, 'blank-2') }), (e: Error) => e.message === noStartLine)
    assert.match(logged.join('\n'), /fatal: cannot mkdir \.git/)
  } finally { process.env.PATH = path; console.error = error }
})
