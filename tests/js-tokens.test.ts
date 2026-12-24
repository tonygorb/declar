import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { jsDocument, jsTokenPackages, readJsTokens, runSandboxed, sandboxLayers } from '../server/js-tokens.ts'
import { importTokens } from '../shared/system.ts'

const root = mkdtempSync(join(tmpdir(), 'declar-js-tokens-'))
after(() => rmSync(root, { recursive: true, force: true }))
/** An app with one package in node_modules: its package.json and its built entry */
function app(name: string, pkg: string, files: Record<string, string>, main = 'lib/index.js', type = 'module') {
  const repo = join(root, name)
  const dir = join(repo, 'node_modules', ...pkg.split('/'))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ name, dependencies: { [pkg]: '1.0.0' } }))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: pkg, version: '1.0.0', type, exports: { '.': { import: './' + main } } }))
  for (const [file, text] of Object.entries(files)) { mkdirSync(join(dir, file, '..'), { recursive: true }); writeFileSync(join(dir, file), text) }
  return repo
}

// Only macOS holds a package's code in, so elsewhere it isn't run at all
const macOnly = { skip: !sandboxLayers().macSandbox && 'JavaScript tokens are read on a Mac only' }
test('Without the limits macOS gives, a package’s code never runs', { skip: sandboxLayers().macSandbox && 'this is a Mac' }, () => {
  assert.deepEqual(runSandboxed('/nowhere/index.js', '/nowhere'), { error: 'reading it runs its code, and Declar can close that off only on a Mac' })
})
test('A tokens package as JavaScript: each theme object is a mode named by its export, other exports by their path (D097)', macOnly, () => {
  const repo = app('fluentish', '@acme/tokens', { 'lib/index.js': `
    const base = { fontWeightRegular: 400, lineHeightBase300: '20px', durationFast: '150ms', curveEasyEase: 'cubic-bezier(0.33,0,0.67,1)', fontFamilyBase: "'Segoe UI', sans-serif" }
    export const webLightTheme = { ...base, colorNeutralBackground1: '#ffffff', colorBrandBackground: '#0f6cbd', shadow4: '0 0 2px rgba(0,0,0,0.12), 0 2px 4px rgba(0,0,0,0.14)', colorOnlyLight: '#111111' }
    export const webDarkTheme = { ...base, colorNeutralBackground1: '#292929', colorBrandBackground: '#115ea3', shadow4: '0 0 2px rgba(0,0,0,0.24), 0 2px 4px rgba(0,0,0,0.28)' }
    export const tokens = { colorNeutralBackground1: 'var(--colorNeutralBackground1)' }
    export const createTheme = () => ({ secret: 'never run' })
    export const withGetter = { get value() { throw new Error('a getter ran') }, kept: '#000000' }
  ` })
  assert.deepEqual(jsTokenPackages(repo), ['@acme/tokens'])
  const read = readJsTokens(repo, '@acme/tokens')
  assert.ok(read.installed && !('error' in read), JSON.stringify(read))
  if (!read.installed || 'error' in read) return
  assert.deepEqual(read.modes, ['webLightTheme', 'webDarkTheme'])
  assert.equal(read.file, 'node_modules/@acme/tokens/lib/index.js')
  assert.equal(read.partial, 1)
  const result = importTokens(read.document, {}, { modes: read.modes })
  const ids = Object.keys(result.tokens)
  for (const id of ['colorNeutralBackground1', 'colorBrandBackground', 'shadow4', 'fontWeightRegular', 'lineHeightBase300', 'durationFast', 'curveEasyEase', 'withGetter.kept']) assert.ok(ids.includes(id) || id in (result.unread ?? {}), id)
  assert.equal(result.tokens.colorNeutralBackground1.type, 'color')
  assert.ok(result.tokens.colorNeutralBackground1.modes?.webDarkTheme, 'dark value')
  // Functions aren't run and getters aren't called
  assert.ok(!ids.some(id => /secret|withGetter\.value/.test(id)))
})

test('Inside the sandbox fetch, http, net, child processes and writes are refused, and a package that hangs is stopped', macOnly, () => {
  const repo = app('hostile', '@evil/tokens', { 'lib/index.js': `
    const tried = {}
    tried.fetch = typeof globalThis.fetch === 'undefined' ? 'refused' : 'reached'
    for (const name of ['http', 'https', 'net', 'tls', 'dgram', 'dns', 'child_process', 'worker_threads']) {
      try { await import('node:' + name); tried[name] = 'reached' } catch { tried[name] = 'refused' }
    }
    try { process.getBuiltinModule('node:net'); tried.getBuiltinModule = 'reached' } catch { tried.getBuiltinModule = 'refused' }
    try { process.binding('tcp_wrap'); tried.binding = 'reached' } catch { tried.binding = 'refused' }
    try { (await import('node:fs')).writeFileSync('${root}/escaped.txt', 'x'); tried.write = 'reached' } catch { tried.write = 'refused' }
    try { (await import('node:fs')).readFileSync('/etc/hosts', 'utf8'); tried.readOutside = 'reached' } catch { tried.readOutside = 'refused' }
    tried.env = Object.keys(process.env).filter(key => key !== '__CF_USER_TEXT_ENCODING').length ? 'reached' : 'refused'
    export const probes = tried
  ` })
  const read = readJsTokens(repo, '@evil/tokens')
  assert.ok(read.installed && !('error' in read), JSON.stringify(read))
  if (!read.installed || 'error' in read) return
  const probes = (read.document as Record<string, Record<string, { $value: string }>>).probes
  for (const [name, value] of Object.entries(probes)) assert.equal(value.$value, 'refused', name)
  assert.equal(existsSync(join(root, 'escaped.txt')), false)
  const hang = app('hang', '@slow/tokens', { 'lib/index.js': 'while (true) {}\nexport const x = 1' })
  const started = Date.now()
  const out = runSandboxed(join(hang, 'node_modules/@slow/tokens/lib/index.js'), join(hang, 'node_modules'), 1500)
  assert.ok('error' in out && out.error === 'it took too long to load', JSON.stringify(out))
  assert.ok(Date.now() - started < 5000)
  assert.equal(sandboxLayers('25.0.0', 'linux').permissionNetwork, true)
  assert.equal(sandboxLayers('24.18.0', 'linux').permissionNetwork, false)
})

test('A package that throws is one plain reason, and nothing comes from it', macOnly, () => {
  const repo = app('broken', '@broken/tokens', { 'lib/index.js': "throw new Error('Unexpected token in theme.ts')" })
  const read = readJsTokens(repo, '@broken/tokens')
  assert.ok(read.installed && 'error' in read && read.error === 'Unexpected token in theme.ts', JSON.stringify(read))
  assert.deepEqual(readJsTokens(join(root, 'nothing'), '@acme/tokens'), { name: '@acme/tokens', installed: false })
})

test('A map of CSS variables names each token in code; its fallbacks come in; references become aliases; no path reaches a prototype', () => {
  const exported = JSON.parse(JSON.stringify({
    light: { colorBrand: '#0f6cbd', fontSizeBase300: '14px' }, dark: { colorBrand: '#115ea3', fontSizeBase300: '14px' },
    tokens: { colorBrand: 'var(--colorBrand)', fontSizeBase300: 'var(--fontSizeBase300)', zIndexPopup: 'var(--zIndexPopup, 2000)' },
    typographyStyles: { 'body1.fontSize': 'var(--fontSizeBase300)' }
  }))
  exported.evil = JSON.parse('{"__proto__.polluted": "#ffffff", "constructor.prototype.polluted": "#000000"}')
  const read = jsDocument(exported, '@acme/tokens')
  assert.deepEqual(read.modes, ['light', 'dark'])
  const result = importTokens(read.document, {}, { modes: read.modes })
  assert.deepEqual(result.tokens.colorBrand.extensions?.['org.declar.code'], { variable: '--colorBrand' })
  assert.equal(result.tokens.zIndexPopup.value, 2000)
  assert.equal(result.tokens['typographyStyles.body1.fontSize'].value, '{fontSizeBase300}')
  assert.equal(({} as Record<string, unknown>).polluted, undefined)
  assert.equal(read.count, 4)
})
