import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

// The composer's harness: how a turn ends, and what Declar's tools tell an agent
const root = mkdtempSync(join(tmpdir(), 'declar-harness-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { stopped } = await import('../server/composer.ts')
const { systemTool, stepOf } = await import('../server/tools.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const path = join(root, 'repo')
mkdirSync(path)
execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
const repo = store.getRepo(path)
store.initSystem(repo, { mode: 'starter' })

test('a turn that runs past the limit says so; one the person stops reads Stopped.', async () => {
  const timed = AbortSignal.timeout(1)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.match(stopped(AbortSignal.any([new AbortController().signal, timed]), 'Codex'), /^Codex was still working after 3 minutes, so Declar stopped it\. Nothing was applied\./)
  const person = new AbortController()
  person.abort()
  assert.equal(stopped(person.signal, 'Codex'), 'Stopped.')
})

test('measure_contrast measures a border color as non-text (3 to 1) on every surface, in each mode', () => {
  const result = systemTool(repo, 'measure_contrast', { id: 'line.subtle' }, {}) as { need: number; modes: Record<string, { surfaces: { surface: string; ratio: number; pass: boolean }[]; lowest: number }> }
  assert.equal(result.need, 3)
  assert.deepEqual(Object.keys(result.modes), ['Light', 'Dark'])
  assert.ok(result.modes.Light.surfaces.length > 0)
  assert.ok(result.modes.Light.surfaces.every(item => item.pass === item.ratio >= 3))
  assert.match(stepOf('measure_contrast', { id: 'line.subtle' }, result)!.label, /^Measured line\.subtle on /)
})

test('measure_contrast still measures text at 4.5, and refuses a surface or a value that is not a color', () => {
  assert.equal((systemTool(repo, 'measure_contrast', { id: 'ink.muted' }, {}) as { need: number }).need, 4.5)
  assert.throws(() => systemTool(repo, 'measure_contrast', { id: 'surface.canvas' }, {}), /is a surface/)
  assert.throws(() => systemTool(repo, 'measure_contrast', { id: 'spacing.3' }, {}), /is not a color/)
})

test('read_source reads a component’s file from the repo, and never a file outside it', async () => {
  const { writeFileSync, symlinkSync } = await import('node:fs')
  mkdirSync(join(path, 'src'), { recursive: true })
  writeFileSync(join(path, 'src', 'ui.tsx'), 'export function Button() { return <button style={{ borderRadius: "var(--radius-control)" }} /> }\n')
  const read = systemTool(repo, 'read_source', { id: 'button' }, {}) as { file: string; text: string }
  assert.equal(read.file, 'src/ui.tsx')
  assert.match(read.text, /var\(--radius-control\)/)
  assert.deepEqual(stepOf('read_source', { id: 'button' }, read), { label: 'Read the code of button', detail: 'src/ui.tsx' })
  assert.throws(() => systemTool(repo, 'read_source', { id: 'nope' }, {}), /does not exist/)
  const file = join(path, '.declar', 'system.json')
  const { readFileSync } = await import('node:fs')
  const outside = join(root, 'secret.txt')
  writeFileSync(outside, 'secret')
  writeFileSync(join(path, '.env'), 'TOKEN=1')
  for (const source of ['../secret.txt', outside, 'src/link.tsx', 'https://example.com/ui.tsx', '.env', '.declar/system.json']) {
    if (source === 'src/link.tsx') symlinkSync(outside, join(path, 'src', 'link.tsx'))
    const data = JSON.parse(readFileSync(file, 'utf8'))
    data.components.button.source = source
    writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
    assert.throws(() => systemTool(repo, 'read_source', { id: 'button' }, {}), /isn’t|names no file/, source)
  }
})
