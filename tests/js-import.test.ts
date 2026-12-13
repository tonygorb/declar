// Import from code with a JavaScript tokens package (D097): the three states of sc-code-import-js, -install and -failed
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-js-import-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const { scan, startImport, stopImport } = await import('../server/adopt.ts')
after(() => rmSync(root, { recursive: true, force: true }))

const tokens = `
export const webLightTheme = { colorNeutralBackground1: '#ffffff', colorBrandBackground: '#0f6cbd', borderRadiusMedium: '4px', fontWeightSemibold: 600 }
export const webDarkTheme = { colorNeutralBackground1: '#292929', colorBrandBackground: '#115ea3', borderRadiusMedium: '4px', fontWeightSemibold: 600 }
export const teamsHighContrastTheme = { colorNeutralBackground1: '#000000', colorBrandBackground: '#1aebff', borderRadiusMedium: '4px', fontWeightSemibold: 600 }
`
function app(name: string, entry?: string) {
  const path = join(root, name)
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name, scripts: { dev: 'vite' }, dependencies: { '@fluentui/tokens': '1.0.0-alpha.25' } }))
  writeFileSync(join(path, 'package-lock.json'), '{}')
  if (entry !== undefined) {
    const dir = join(path, 'node_modules', '@fluentui', 'tokens')
    mkdirSync(join(dir, 'lib'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@fluentui/tokens', version: '1.0.0-alpha.25', type: 'module', main: 'lib/index.js' }))
    writeFileSync(join(dir, 'lib', 'index.js'), entry)
  }
  return store.getRepo(path)
}

test('Found: the sentence counts the tokens and the themes, and the import brings each theme in as a mode', () => {
  const repo = app('fluent-app', tokens)
  const found = scan(repo)
  assert.deepEqual(found.js, { name: '@fluentui/tokens', state: 'read' })
  assert.equal(found.summary, 'Found 4 tokens in @fluentui/tokens. Its 3 themes come in as modes.')
  const run = startImport(repo)
  assert.deepEqual(run.source.modes, ['webLightTheme', 'webDarkTheme', 'teamsHighContrastTheme'])
  assert.equal(run.steps[0].text, 'JavaScript · @fluentui/tokens · 3 themes')
  assert.equal(run.steps[0].value, '4 tokens')
  assert.ok(run.proposal)
  stopImport(repo)
})

test('Not installed: the sentence says so, Import asks to install it first, and nothing is drafted yet', () => {
  const repo = app('fluent-missing')
  const found = scan(repo)
  assert.deepEqual(found.js, { name: '@fluentui/tokens', state: 'missing' })
  assert.equal(found.summary, 'Found @fluentui/tokens, but it isn’t installed yet. Declar asks before installing it.')
  const run = startImport(repo)
  assert.equal(run.pending, '@fluentui/tokens')
  assert.equal(run.install, 'npm install')
  assert.equal(run.ask, 'run')
  assert.equal(run.proposal, undefined)
  stopImport(repo)
})

test('Can’t read: one plain reason, nothing from the package; other sources in the folder still come in', () => {
  const repo = app('fluent-broken', 'while (true) {}\nexport const webLightTheme = {}')
  const found = scan(repo)
  assert.deepEqual(found.js, { name: '@fluentui/tokens', state: 'failed', reason: 'it took too long to load' })
  assert.equal(found.file, undefined)
  writeFileSync(join(repo.path, 'app.css'), ':root { --brand: #0f6cbd; }')
  const again = scan(repo)
  assert.equal(again.js?.state, 'failed')
  assert.equal(again.file, 'app.css')
})
