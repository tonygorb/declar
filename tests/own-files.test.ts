import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-own-files-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
after(() => rmSync(root, { recursive: true, force: true }))
const store = await import('../server/store.ts')

// a public app, a public Lovable app with no .gitignore: after npm install, 34,839 of its 34,911 listed files were packages
test('installed packages are never listed as the app’s files, tracked or not', () => {
  const path = join(root, 'app')
  for (const folder of ['src', 'node_modules/one', 'packages/ui/node_modules/two', 'packages/ui/src']) { mkdirSync(join(path, folder), { recursive: true }); writeFileSync(join(path, folder, 'index.tsx'), 'export {}') }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: path, stdio: 'ignore' })
  git('init', '-b', 'main')
  const listed = () => [store.gitSync(path, 'ls-files', '--cached', '--others', '--exclude-standard'), store.gitSync(path, 'ls-files', '--cached', '--others', '--exclude-standard', '--', '*.tsx')].map(out => out.split('\n').sort())
  const own = ['packages/ui/src/index.tsx', 'src/index.tsx']
  assert.deepEqual(listed(), [own, own])
  git('add', '-A')
  assert.deepEqual(listed(), [own, own])
})
