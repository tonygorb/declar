// What an import says it left out: names without a value in every mode, and a JavaScript tokens package only a Mac can read
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'

const root = mkdtempSync(join(tmpdir(), 'declar-left-out-'))
process.env.DECLAR_DATA_DIR = join(root, 'data')
const store = await import('../server/store.ts')
const adopt = await import('../server/adopt.ts')
after(() => rmSync(root, { recursive: true, force: true }))

let n = 0
function app(files: Record<string, string>) {
  const path = join(root, 'app' + n++)
  for (const [file, text] of Object.entries({ 'src/main.ts': Object.keys(files).filter(f => f.endsWith('.css')).map(f => "import './" + f.slice(4) + "'\n").join(''), ...files })) { mkdirSync(dirname(join(path, file)), { recursive: true }); writeFileSync(join(path, file), text) }
  execFileSync('git', ['init', '-qb', 'main'], { cwd: path })
  return store.getRepo(path)
}
const said = (files: Record<string, string>) => /as written\. (.*) It’s one change|tokens?\. (.* )?It’s one change/.exec(adopt.startImport(app(files)).summary)?.slice(1).find(Boolean)?.trim()

test('Names without a value in every mode are counted once, whichever theme has them', () => {
  assert.equal(said({ 'src/a.css': ':root { --page: #ffffff; --radius: 8px; }\n.dark { --page: #111111; }\n' }), undefined)
  assert.equal(said({ 'src/a.css': ':root { --page: #ffffff; }\n.dark { --page: #111111; --glow: #ff0000; }\n' }), '1 name doesn’t have a value in every mode, so I left it out.')
  assert.equal(said({ 'src/a.css': '.light { --page: #ffffff; --day: #ffee00; }\n.dark { --page: #111111; --glow: #ff0000; }\n' }), '2 names don’t have a value in every mode, so I left them out.')
  // Two stylesheets leave out the same name, and one name a stylesheet leaves out comes in from another
  const a = ':root { --page: #ffffff; --ink: #000000; }\n.dark { --page: #111111; --ink: #ffffff; --glow: #ff0000; --edge: #00ff00; }\n', b = ':root { --edge: #cccccc; }\n.dark { --edge: #333333; --glow: #ff0000; }\n'
  assert.equal(said({ 'src/a.css': a, 'src/b.css': b }), '1 name doesn’t have a value in every mode, so I left it out.')
})

test('Off a Mac, a tokens package says so before anything is installed, and a stylesheet beside it still comes in', () => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform')!
  Object.defineProperty(process, 'platform', { ...real, value: 'linux' })
  try {
    const pkg = JSON.stringify({ name: 'app', dependencies: { '@acme/tokens': '1.0.0' } }), installed = { 'node_modules/@acme/tokens/package.json': '{"name":"@acme/tokens","version":"1.0.0","main":"index.js"}', 'node_modules/@acme/tokens/index.js': 'exports.light = { ink: "#111111" }\n' }
    for (const files of [{ 'package.json': pkg }, { 'package.json': pkg, ...installed }] as Record<string, string>[]) {
      const repo = app(files)
      assert.deepEqual(adopt.scan(repo).js, { name: '@acme/tokens', state: 'mac' })
      assert.throws(() => adopt.startImport(repo), { message: 'Declar can read @acme/tokens only on a Mac.' })
    }
    for (const files of [{}, installed]) {
      const both = adopt.scan(app({ 'package.json': pkg, ...files, 'src/a.css': ':root { --page: #ffffff; }\n' }))
      assert.deepEqual([both.js, both.file], [{ name: '@acme/tokens', state: 'mac' }, 'src/a.css'])
    }
  } finally { Object.defineProperty(process, 'platform', real) }
})
