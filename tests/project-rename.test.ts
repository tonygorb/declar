import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// A scratch home and data folder: the store reads them when it loads
const root = realpathSync(mkdtempSync(join(tmpdir(), 'declar-rename-')))
process.env.HOME = process.env.USERPROFILE = join(root, 'home')
process.env.DECLAR_DATA_DIR = join(root, 'data')

test('a rename in place sends the name alone, and the description and contrast stay as they are (sc-projects-rename)', async () => {
  const store = await import('../server/store.ts')
  const path = join(root, 'home', 'Projects', 'app')
  mkdirSync(path, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: path })
  const repo = store.getRepo(path)
  store.initSystem(repo, { mode: 'blank', name: 'app' })
  store.saveSettings(repo, { name: 'app', description: 'Kept.', contrast: 'AAA' })
  store.saveSettings(repo, { name: 'Declar UI' })
  const saved = JSON.parse(readFileSync(join(path, '.declar/system.json'), 'utf8'))
  assert.deepEqual([saved.name, saved.description, saved.contrast], ['Declar UI', 'Kept.', 'AAA'])
  assert.throws(() => store.saveSettings(repo, { name: '  ' }))
})
