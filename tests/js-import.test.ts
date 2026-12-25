// Import from code with a JavaScript tokens package (D097): the three states of sc-code-import-js, -install and -failed
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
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

const macOnly = { skip: process.platform !== 'darwin' && 'JavaScript tokens are read on a Mac only' }
test('Found: the sentence counts the tokens and the themes, and the import brings each theme in as a mode', macOnly, () => {
  const repo = app('fluent-app', tokens)
  const found = scan(repo)
  assert.deepEqual(found.js, { name: '@fluentui/tokens', state: 'read' })
  assert.equal(found.summary, 'Found 4 tokens in @fluentui/tokens. Its 3 themes come in as modes.')
  const run = startImport(repo)
  assert.deepEqual(run.source.modes, ['webLightTheme', 'webDarkTheme', 'teamsHighContrastTheme'])
  assert.equal(run.steps[0].text, 'JavaScript · @fluentui/tokens 1.0.0-alpha.25 · 3 themes')
  assert.equal(run.steps[0].value, '4 tokens')
  assert.ok(run.proposal)
  stopImport(repo)
})

test('Not installed: the sentence says so, Import asks to install it first, and nothing is drafted yet', macOnly, () => {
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

test('Can’t read: one plain reason, nothing from the package; other sources in the folder still come in', macOnly, () => {
  const repo = app('fluent-broken', 'while (true) {}\nexport const webLightTheme = {}')
  const found = scan(repo)
  assert.deepEqual(found.js, { name: '@fluentui/tokens', state: 'failed', reason: 'it took too long to load' })
  assert.equal(found.file, undefined)
  writeFileSync(join(repo.path, 'app.css'), ':root { --brand: #0f6cbd; }')
  const again = scan(repo)
  assert.equal(again.js?.state, 'failed')
  assert.equal(again.file, 'app.css')
})

test('Fluent (@fluentui/tokens 1.0.0-alpha.25, trimmed): 7 themes x 459 tokens, the app’s themes first, one count everywhere', macOnly, async () => {
  const { cpSync } = await import('node:fs')
  const { readJsTokens } = await import('../server/js-tokens.ts')
  const { readSystem, decideProposal } = store
  const repo = app('fluent-real')
  cpSync(join(import.meta.dirname, 'fixtures', 'packages', 'fluentui-tokens'), join(repo.path, 'node_modules', '@fluentui', 'tokens'), { recursive: true })
  mkdirSync(join(repo.path, 'src'))
  writeFileSync(join(repo.path, 'src', 'theme.ts'), "// The app's themes\nexport { webLightTheme, webDarkTheme } from '@fluentui/tokens'\n")
  const read = readJsTokens(repo.path, '@fluentui/tokens', ['webLightTheme', 'webDarkTheme'])
  assert.ok(read.installed && !('error' in read), JSON.stringify(read))
  if (!read.installed || 'error' in read) return
  assert.deepEqual(read.modes, ['webLightTheme', 'webDarkTheme', 'teamsDarkTheme', 'teamsDarkV21Theme', 'teamsHighContrastTheme', 'teamsLightTheme', 'teamsLightV21Theme'])
  assert.equal(read.themeTokens, 459)
  assert.equal(read.partial, 0)
  const found = scan(repo)
  // 459 theme tokens, 17 text styles (typographyStyles), 8 z-index values only the CSS variable map has
  assert.equal(found.summary, 'Found 484 tokens in @fluentui/tokens. Its 7 themes come in as modes.')
  assert.equal(found.tokens, 484)
  assert.equal(found.file, 'src/theme.ts')
  const run = startImport(repo)
  assert.equal(run.steps[0].text, 'JavaScript · src/theme.ts, from @fluentui/tokens 1.0.0-alpha.25 · 7 themes')
  assert.equal(run.steps[0].value, '484 tokens')
  assert.match(run.summary, /^@fluentui\/tokens holds 366 colors and 118 other tokens, in 7 themes, 2 used by your app \(webLightTheme, webDarkTheme\)\./)
  stopImport(repo)
  const applied = decideProposal(repo, run.proposal!, 'apply').system
  assert.equal(Object.keys(applied.tokens).length + Object.keys(applied.unread ?? {}).length, 484)
  const { system } = readSystem(repo)
  const brand = system.tokens.colorBrandBackground
  assert.deepEqual((brand.value as { components: number[] }).components.map(n => Math.round(n * 255)), [0x0f, 0x6c, 0xbd])
  assert.equal(system.tokens.colorTransparentBackground.type, 'color')
  assert.equal(Object.values(system.tokens).filter(token => token.type === 'typography').length, 17)
  assert.equal((system.tokens['typographyStyles.body1'].value as { fontSize: string }).fontSize, '{fontSizeBase300}')
  assert.deepEqual(system.tokens.colorBrandBackground.extensions?.['org.declar.code'], { variable: '--colorBrandBackground' })
  // The round trip (D072 PRD section 2): every leaf the package exported, written back from the system, as the package wrote it
  const { jsRoundTrip } = await import('../server/js-tokens.ts')
  const trip = jsRoundTrip(read, system)
  assert.deepEqual({ differences: trip.differences, differing: trip.differing.slice(0, 5) }, { differences: 0, differing: [] })
  assert.ok(trip.values > 484, String(trip.values))
  // A text style's CSS writes its parts as the source did: the line height as its variable, no letter spacing added
  const { writeCss } = await import('../shared/system.ts')
  const css = writeCss(system)
  assert.match(css, /--typographyStyles-body1-line-height: var\(--lineHeightBase300\);/)
  assert.doesNotMatch(css, /--typographyStyles-body1-letter-spacing/)
})

test('Screens skipped before the install: nothing came in, with Install it; Install it installs (a stand-in npm) and drafts the import', macOnly, async () => {
  const { answerImport, importRun } = await import('../server/adopt.ts')
  const repo = app('fluent-skip')
  startImport(repo)
  const done = answerImport(repo, { choice: 'skip' })
  assert.equal(done.summary, 'Nothing came in from @fluentui/tokens: it isn’t installed yet.')
  const said = store.threads(repo).find(thread => thread.id === done.thread)!.messages.at(-1)!
  assert.deepEqual(said.next?.map(item => item.label), ['Install it'])
  const bin = join(root, 'bin-skip')
  mkdirSync(bin)
  const ready = join(root, 'ready-skip')
  mkdirSync(join(ready, 'lib'), { recursive: true })
  writeFileSync(join(ready, 'package.json'), JSON.stringify({ name: '@fluentui/tokens', version: '1.0.0', type: 'module', main: 'lib/index.js' }))
  writeFileSync(join(ready, 'lib', 'index.js'), tokens)
  writeFileSync(join(bin, 'npm'), '#!/bin/sh\nmkdir -p node_modules/@fluentui && cp -R ' + ready + ' node_modules/@fluentui/tokens\n', { mode: 0o755 })
  const path = process.env.PATH
  process.env.PATH = bin + delimiter + path
  try {
    answerImport(repo, { choice: 'install' })
    for (let i = 0; i < 50 && importRun(repo)?.status !== 'done'; i++) await new Promise(next => setTimeout(next, 100))
  } finally { process.env.PATH = path }
  const after = importRun(repo)!
  assert.equal(after.status, 'done')
  assert.ok(after.proposal, JSON.stringify(after.steps))
  assert.match(store.threads(repo).find(thread => thread.id === after.thread)!.messages.at(-1)!.text, /^@fluentui\/tokens holds 2 colors and 2 other tokens, in 3 themes\./)
})

test('No dev script: the install is asked alone, with the manager the lockfile names; no package.json is the one refusal', macOnly, () => {
  const path = join(root, 'fluent-yarn')
  mkdirSync(path)
  execFileSync('git', ['init', '-b', 'main'], { cwd: path, stdio: 'ignore' })
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: 'fluent-yarn', dependencies: { '@fluentui/tokens': '1.0.0-alpha.25' } }))
  writeFileSync(join(path, 'yarn.lock'), '')
  const repo = store.getRepo(path)
  const run = startImport(repo)
  assert.equal(run.install, 'yarn install')
  assert.equal(run.ask, 'run')
  assert.equal(run.command, undefined)
  stopImport(repo)
})

test('A kept source value only calls functions that compute a value: image-set(), src() and element() fall back to the token (security review of a1d281f)', async () => {
  const { cssValue, sourceParts, hexColor } = await import('../shared/system.ts')
  const value = hexColor('#ffffff')
  const kept = (text: string) => ({ type: 'color' as const, value, description: '', extensions: { 'org.declar.source': { $value: text, read: value } } })
  assert.equal(cssValue(kept('rgb(255 255 255)')), 'rgb(255 255 255)')
  for (const bad of ['image-set("https://x.test/a.png" 1x)', '-webkit-image-set("a.png" 1x)', 'src("a.png")', 'element(#a)', 'cross-fade(a, b)', 'var(--a, image("a.png"))'])
    assert.notEqual(cssValue(kept(bad)), bad, bad)
  const font = { type: 'typography' as const, value: { fontFamily: 'Segoe UI', fontSize: { value: 14, unit: 'px' } }, description: '' }
  const parts = sourceParts({ ...font, extensions: { 'org.declar.source': { $value: { fontFamily: '"Segoe UI", image-set("a.png" 1x)', fontSize: '14px' }, read: font.value } } } as never)
  assert.equal(parts?.fontFamily, undefined)
  assert.equal(parts?.fontSize, '14px')
})
