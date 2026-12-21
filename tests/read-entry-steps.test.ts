import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-read-steps-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { systemTool } = await import('../server/tools.ts')
after(() => rmSync(root, { recursive: true, force: true }))

// Agent eval lookup (final4): "line" is black.a6 / white.a6, and the agent offered white.a40, guessed from black.a40. Reading a
// token now lists the steps that exist in each scale it points to.
test('reading an alias lists the steps that exist in its scales', () => {
  const path = join(root, 'app')
  mkdirSync(path, { recursive: true })
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'starter' })
  const { system } = store.readSystem(repo)
  const line = Object.entries(system.tokens).find(([, token]) => typeof token.value === 'string' && /^\{black\.a\d+\}$/.test(token.value as string))
  assert.ok(line, 'the starter has an alias to a black step')
  const result = systemTool(repo, 'read_entry', { id: line[0], kind: 'token' }, {}) as { steps?: Record<string, string[]> }
  assert.ok(result.steps?.black?.includes('black.a40'))
  for (const steps of Object.values(result.steps ?? {})) for (const id of steps) assert.ok(system.tokens[id], id + ' exists')
  if (result.steps?.white) assert.ok(!result.steps.white.includes('white.a40'))
})
